//! Runs a model many times and sums up the results. It does not decide where the
//! runs happen: each host spreads the replications over its own threads or workers.

mod watched;

pub use watched::{SAMPLES, Watched};

use serde::Serialize;
use sim_compiler::compile_text;
use sim_core::engine::{BlockReport, PoolReport, Report, RunKey, Simulation, TypeReport};
use sim_core::program::Program;
use sim_schema::diagnostics::{Diagnostic, Severity};
use sim_stats::{Observations, confidence_interval};

/// Results across replications, the same in every host.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub seed: u64,
    pub replications: u64,
    /// Entities created and gone, per run.
    pub created: Kpi,
    pub left: Kpi,
    /// Those that became a part of another one. Absent if none did.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub used: Option<Kpi>,
    /// Those that waited too long and left without a Sink. Absent if none did.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lost: Option<Kpi>,
    /// In seconds.
    pub time_in_system: Kpi,
    /// The longest line at any one block.
    pub most_waiting: Kpi,
    /// Share of the time of all workers, from 0 to 1. Absent without any.
    pub utilisation: Option<Kpi>,
    pub blocks: Vec<BlockSummary>,
    pub pools: Vec<PoolSummary>,
    /// Each Downtime. Absent without any.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub outages: Vec<OutageSummary>,
    /// Absent without any.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub types: Vec<TypeSummary>,
}

/// Results of one Downtime.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutageSummary {
    pub id: String,
    /// How often it began.
    pub count: Kpi,
    /// Its share of the time, from 0 to 1.
    pub down: Kpi,
}

/// Results of the entities of one type.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypeSummary {
    pub id: String,
    pub created: Kpi,
    pub left: Kpi,
    /// In seconds.
    pub time_in_system: Kpi,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockSummary {
    pub id: String,
    pub entered: Kpi,
    pub left: Kpi,
    pub average_waiting: Kpi,
    pub most_waiting: Kpi,
    /// In seconds.
    pub waiting_time: Kpi,
    /// Those that waited too long. Absent if none did.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gave_up: Option<Kpi>,
    /// Seconds since the Start timer. Only for a Stop timer that measured.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timed: Option<Kpi>,
    /// From 0 to 1. Absent for blocks without their own workers.
    pub utilisation: Option<Kpi>,
    /// Average number of finished entities that keep a worker or a place.
    pub blocked: Kpi,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolSummary {
    pub id: String,
    pub in_use: Kpi,
    pub utilisation: Kpi,
}

/// A result with its 95% confidence interval across replications.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Kpi {
    /// Absent if no run had anything to measure.
    pub mean: Option<f64>,
    /// Absent with fewer than two runs.
    pub half_width: Option<f64>,
}

impl Kpi {
    fn new(runs: impl Iterator<Item = Option<f64>>) -> Self {
        let all: Observations = runs.flatten().collect();
        Self {
            mean: all.mean(),
            half_width: confidence_interval(&all, 0.95).map(|i| i.half_width),
        }
    }
}

/// Checks and compiles a model. Without an error there is a program, and the
/// second part holds the warnings.
pub fn prepare(model: &str, layout: &str) -> Result<(Program, Vec<Diagnostic>), Vec<Diagnostic>> {
    let compiled = compile_text(model, layout);
    match compiled.program {
        Some(program) => Ok((program, compiled.diagnostics)),
        None => Err(compiled.diagnostics),
    }
}

/// One line per problem, for people.
#[must_use]
pub fn describe(problems: &[Diagnostic]) -> String {
    let line = |d: &Diagnostic| {
        let severity = match d.severity {
            Severity::Error => "error",
            Severity::Warning => "warning",
        };
        let place = [&d.element, &d.setting].into_iter().flatten();
        let place = place.map(String::as_str).collect::<Vec<_>>().join(", ");
        match place.as_str() {
            "" => format!("{severity}: {}\n", d.message),
            _ => format!("{severity} at {place}: {}\n", d.message),
        }
    };
    problems.iter().map(line).collect()
}

/// Runs one replication from start to end.
pub fn replicate(program: &Program, seed: u64, replication: u64) -> Result<Report, String> {
    let mut run = Simulation::new(program.clone(), RunKey { seed, replication });
    run.run_to_end()
        .map_err(|e| format!("{} ({})", e.message, e.elements.join(", ")))?;
    Ok(run.report())
}

/// `reports` in order of replication, whatever order they finished in.
#[must_use]
pub fn summarise(seed: u64, reports: &[Report]) -> Summary {
    let all = |value: &dyn Fn(&Report) -> Option<f64>| Kpi::new(reports.iter().map(value));
    let (blocks, pools, types) = reports.first().map_or((&[][..], &[][..], &[][..]), |r| {
        (&r.blocks, &r.pools, &r.types)
    });
    Summary {
        seed,
        replications: reports.len() as u64,
        created: all(&|r| Some(r.created as f64)),
        left: all(&|r| Some(r.left as f64)),
        used: (reports.iter().any(|r| r.used > 0)).then(|| all(&|r| Some(r.used as f64))),
        lost: (reports.iter().any(|r| r.lost > 0)).then(|| all(&|r| Some(r.lost as f64))),
        time_in_system: all(&|r| r.time_in_system.mean()),
        most_waiting: all(&|r| {
            r.blocks
                .iter()
                .map(|b| f64::from(b.waiting.1))
                .reduce(f64::max)
        }),
        utilisation: (reports.iter().any(|r| busy_workers(r).is_some()))
            .then(|| all(&busy_workers)),
        blocks: (blocks.iter().enumerate())
            .filter(|(_, block)| !block.is_aside)
            .map(|(i, block)| {
                let of = |value: &dyn Fn(&BlockReport) -> Option<f64>| {
                    all(&|r: &Report| value(&r.blocks[i]))
                };
                BlockSummary {
                    id: block.id.clone(),
                    entered: of(&|b| Some(b.entered as f64)),
                    left: of(&|b| Some(b.left as f64)),
                    average_waiting: of(&|b| Some(b.waiting.0)),
                    most_waiting: of(&|b| Some(b.waiting.1.into())),
                    waiting_time: of(&|b| b.waiting_time.mean()),
                    gave_up: (reports.iter())
                        .any(|r| r.blocks[i].gave_up > 0)
                        .then(|| of(&|b| Some(b.gave_up as f64))),
                    timed: (reports.iter())
                        .any(|r| r.blocks[i].timed.mean().is_some())
                        .then(|| of(&|b| b.timed.mean())),
                    utilisation: block.utilisation.map(|_| of(&|b| b.utilisation)),
                    blocked: of(&|b| Some(b.blocked)),
                }
            })
            .collect(),
        pools: (pools.iter().enumerate())
            .map(|(i, pool)| {
                let of = |value: &dyn Fn(&PoolReport) -> f64| {
                    all(&|r: &Report| Some(value(&r.pools[i])))
                };
                PoolSummary {
                    id: pool.id.clone(),
                    in_use: of(&|p| p.in_use),
                    utilisation: of(&|p| p.utilisation),
                }
            })
            .collect(),
        outages: (blocks.iter().enumerate())
            .filter(|(_, block)| block.outage.is_some())
            .map(|(i, block)| OutageSummary {
                id: block.id.clone(),
                count: all(&|r| r.blocks[i].outage.map(|o| o.0 as f64)),
                down: all(&|r| r.blocks[i].outage.map(|o| o.1)),
            })
            .collect(),
        types: (types.iter().enumerate())
            .map(|(i, entity_type)| {
                let of = |value: &dyn Fn(&TypeReport) -> Option<f64>| {
                    all(&|r: &Report| value(&r.types[i]))
                };
                TypeSummary {
                    id: entity_type.id.clone(),
                    created: of(&|t| Some(t.created as f64)),
                    left: of(&|t| Some(t.left as f64)),
                    time_in_system: of(&|t| t.time_in_system.mean()),
                }
            })
            .collect(),
    }
}

/// The text that every host prints, so that outputs can be compared.
#[must_use]
pub fn to_json(summary: &Summary) -> String {
    serde_json::to_string_pretty(summary).expect("a summary is always valid JSON")
}

/// Workers in use as a share of all, over blocks with their own and pools.
fn busy_workers(report: &Report) -> Option<f64> {
    let own = report
        .blocks
        .iter()
        .filter_map(|b| Some((b.working, b.workers?)));
    let pools = (report.pools.iter())
        .filter(|p| p.workers)
        .map(|p| (p.in_use, p.size));
    let (busy, all) = own
        .chain(pools)
        .fold((0.0, 0.0), |(busy, all), (b, count)| {
            (busy + b, all + count)
        });
    (all > 0.0).then_some(busy / all)
}
