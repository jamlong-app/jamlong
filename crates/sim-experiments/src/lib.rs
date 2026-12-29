//! Runs a model many times and sums up the results. It does not decide where the
//! runs happen: each host spreads the replications over its own threads or workers.

mod costs;
pub mod experiment;
mod timing;
mod watched;

pub use costs::{CostReports, CostSummary, RunCosts, bridge, cost_reports, currency_of};
pub use timing::{LogicPart, Timing, time_logic};
pub use watched::{SAMPLES, Watched};

pub use sim_core::engine::Limits;
pub use sim_schema::experiments::ExperimentsDocument;
pub use sim_schema::load::{load_experiments, load_tests};
pub use sim_schema::tests::TestsDocument;

use serde::Serialize;
use sim_compiler::compile_text;
use sim_core::engine::{
    BeltReport, BlockReport, FleetReport, Phase, PoolReport, Report, RunError, RunKey, Shows,
    Simulation, StateReport, StorageReport, TypeReport,
};
use sim_core::program::Program;
use sim_schema::diagnostics::{Diagnostic, Severity};
use sim_stats::{Observations, Overview, confidence_interval};
use std::collections::BTreeSet;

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
    /// Each Fleet. Absent without any.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fleets: Vec<FleetSummary>,
    /// Each Storage. Absent without any.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub storages: Vec<StorageSummary>,
    /// Each conveyor. Absent without any.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub belts: Vec<BeltSummary>,
    /// Absent without any.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub types: Vec<TypeSummary>,
    /// Each state of each type. Absent without any.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub states: Vec<StateSummary>,
    /// What logic counted and recorded. Absent without any.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tallies: Vec<TallySummary>,
    /// What the model measures under names of its own. Absent without any.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub statistics: Vec<StatisticSummary>,
    /// Absent if nothing in the model costs anything.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub costs: Option<CostSummary>,
}

/// Results of one statistic of the model.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatisticSummary {
    pub id: String,
    /// What the numbers are: seconds, a number, a share from 0 to 1, or money.
    pub shows: &'static str,
    /// The result, if it is a share or a formula. All that follows is absent then.
    pub average: Kpi,
    /// How many were measured.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orders: Option<Kpi>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub smallest: Option<Kpi>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub largest: Option<Kpi>,
    /// Half, 90% and 95% stay below these.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub below: Option<[Kpi; 3]>,
    /// The share that stays within the target, from 0 to 1. Absent without one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub within: Option<Kpi>,
}

/// Results of one state. One with others inside counts all that are in them.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StateSummary {
    pub id: String,
    /// The type that has it.
    pub of: String,
    pub entered: Kpi,
    /// Average and largest number in it.
    pub average: Kpi,
    pub most: Kpi,
    /// Seconds of each stay.
    pub time: Kpi,
    /// Of those that left at a Sink, the share that was in it, from 0 to 1.
    pub share: Kpi,
}

/// One name that the logic of a block, or of the states of a type, counted or
/// recorded.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TallySummary {
    /// Or the type.
    pub block: String,
    pub name: String,
    pub count: Kpi,
    /// The average of each run. Absent if it was only counted.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<Kpi>,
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

/// Results of the vehicles of one Fleet.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FleetSummary {
    pub id: String,
    /// Entities that were delivered.
    pub trips: Kpi,
    /// Seconds from when an entity was ready until its vehicle came.
    pub waiting_time: Kpi,
    /// Metres that all vehicles drove together, without and with a load.
    pub empty_distance: Kpi,
    pub loaded_distance: Kpi,
    /// Shares of the time of all vehicles, from 0 to 1. Together they are 1.
    pub idle: Kpi,
    pub empty: Kpi,
    /// They load or unload.
    pub handling: Kpi,
    pub loaded: Kpi,
    /// Also while they wait for a charger.
    pub charging: Kpi,
    /// They wait on their way until others are out of it. Absent if they pass
    /// each other.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub held_up: Option<Kpi>,
}

/// Results of one Storage.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageSummary {
    pub id: String,
    /// Places in use, on average and at most.
    pub average: Kpi,
    pub most: Kpi,
    /// Entities that were put away, and that were taken out.
    pub stored: Kpi,
    pub taken: Kpi,
    /// Seconds in a place, of those that were taken out.
    pub stay_time: Kpi,
    /// Absent if nobody has to move them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub machines: Option<MachineSummary>,
}

/// Results of the machines of one Storage.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MachineSummary {
    /// Seconds until one came.
    pub waiting_time: Kpi,
    /// Shares of the time of all machines, from 0 to 1. Together they are 1.
    pub idle: Kpi,
    pub empty: Kpi,
    /// They pick up or put down.
    pub handling: Kpi,
    pub loaded: Kpi,
}

/// Results of one conveyor.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BeltSummary {
    /// Of the link.
    pub id: String,
    pub trips: Kpi,
    /// How many were on it, on average and at most.
    pub average: Kpi,
    pub most: Kpi,
    /// Share of the time that the first one had to wait at the end, from 0 to 1.
    pub blocked: Kpi,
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
            _ if d.line.is_some() => {
                let line = d.line.unwrap_or_default();
                format!("{severity} at {place} {line}: {}\n", d.message)
            }
            _ => format!("{severity} at {place}: {}\n", d.message),
        }
    };
    problems.iter().map(line).collect()
}

/// Runs one replication from start to end.
pub fn replicate(program: &Program, seed: u64, replication: u64) -> Result<Report, String> {
    let mut run = Simulation::new(program.clone(), RunKey { seed, replication });
    run.run_to_end().map_err(|e| explain(&e))?;
    Ok(run.report())
}

/// Why a run could not go on, and where.
#[must_use]
pub fn explain(error: &RunError) -> String {
    let line = (error.line).map_or(String::new(), |line| format!(", logic {line}"));
    format!("{} ({}{line})", error.message, error.elements.join(", "))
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
            // Those who wait for a vehicle still stand in the line of a block.
            (r.blocks.iter().filter(|b| !b.is_aside))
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
        fleets: (blocks.iter().enumerate())
            .filter(|(_, block)| block.fleet.is_some())
            .map(|(i, block)| {
                let of = |value: &dyn Fn(&FleetReport) -> Option<f64>| {
                    all(&|r| r.blocks[i].fleet.as_ref().and_then(value))
                };
                let share = |phase: Phase| of(&|f| Some(f.shares[phase as usize]));
                FleetSummary {
                    id: block.id.clone(),
                    trips: of(&|f| Some(f.trips as f64)),
                    waiting_time: of(&|f| f.waited.mean()),
                    empty_distance: of(&|f| Some(f.metres.0)),
                    loaded_distance: of(&|f| Some(f.metres.1)),
                    idle: share(Phase::Idle),
                    empty: share(Phase::Empty),
                    handling: share(Phase::Handling),
                    loaded: share(Phase::Loaded),
                    charging: share(Phase::Charging),
                    held_up: (block.fleet.and_then(|it| it.held_up)).map(|_| of(&|f| f.held_up)),
                }
            })
            .collect(),
        storages: (blocks.iter().enumerate())
            .filter_map(|(i, block)| Some((i, &block.id, block.storage?)))
            .map(|(i, id, first)| {
                let of = |value: &dyn Fn(&StorageReport) -> Option<f64>| {
                    all(&|r| r.blocks[i].storage.as_ref().and_then(value))
                };
                let share = |at: usize| of(&|s| s.shares.map(|shares| shares[at]));
                StorageSummary {
                    id: id.clone(),
                    average: of(&|s| Some(s.used.0)),
                    most: of(&|s| Some(s.used.1.into())),
                    stored: of(&|s| Some(s.stored as f64)),
                    taken: of(&|s| Some(s.taken as f64)),
                    stay_time: of(&|s| s.stays.mean()),
                    machines: first.shares.map(|_| MachineSummary {
                        waiting_time: of(&|s| s.waited.mean()),
                        idle: share(0),
                        empty: share(1),
                        handling: share(2),
                        loaded: share(3),
                    }),
                }
            })
            .collect(),
        belts: (reports[0].belts.iter().enumerate())
            .map(|(i, belt)| {
                let of = |value: &dyn Fn(&BeltReport) -> f64| all(&|r| Some(value(&r.belts[i])));
                BeltSummary {
                    id: belt.id.clone(),
                    trips: of(&|b| b.trips as f64),
                    average: of(&|b| b.riding.0),
                    most: of(&|b| b.riding.1.into()),
                    blocked: of(&|b| b.blocked),
                }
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
        states: (reports[0].states.iter().enumerate())
            .map(|(i, state)| {
                let of = |value: &dyn Fn(&StateReport) -> Option<f64>| {
                    all(&|r: &Report| value(&r.states[i]))
                };
                StateSummary {
                    id: state.id.clone(),
                    of: state.of.clone(),
                    entered: of(&|s| Some(s.entered as f64)),
                    average: of(&|s| Some(s.inside.0)),
                    most: of(&|s| Some(s.inside.1.into())),
                    time: of(&|s| s.time.mean()),
                    share: all(&|r: &Report| share_that_ends(r, &r.states[i])),
                }
            })
            .collect(),
        tallies: tallies(reports),
        statistics: statistics(reports),
        costs: costs::summary(reports),
    }
}

/// Of the entities of its type that left at a Sink, how many were in a state.
fn share_that_ends(report: &Report, state: &StateReport) -> Option<f64> {
    let of = report.types.iter().find(|it| it.id == state.of)?;
    (of.left > 0).then_some(state.ended as f64 / of.left as f64)
}

/// A run in which a name never came up counted it 0 times.
fn tallies(reports: &[Report]) -> Vec<TallySummary> {
    // Blocks first, and then types.
    let of = |r: &Report, i: usize| match i.checked_sub(r.blocks.len()) {
        Some(i) => r.types[i].tallies.clone(),
        None => r.blocks[i].tallies.clone(),
    };
    let count = reports[0].blocks.len() + reports[0].types.len();
    let names: BTreeSet<(usize, String)> = (reports.iter())
        .flat_map(|r| (0..count).flat_map(move |i| of(r, i).into_iter().map(move |t| (i, t.name))))
        .collect();
    let summary = |(i, name): (usize, String)| {
        let found = |r: &Report| of(r, i).into_iter().find(|t| t.name == name);
        let count = |r: &Report| Some(found(r).map_or(0.0, |t| t.count as f64));
        let value = |r: &Report| found(r).and_then(|t| t.values.mean());
        let (blocks, types) = (&reports[0].blocks, &reports[0].types);
        TallySummary {
            block: match i.checked_sub(blocks.len()) {
                Some(i) => types[i].id.clone(),
                None => blocks[i].id.clone(),
            },
            count: Kpi::new(reports.iter().map(count)),
            value: (reports.iter().any(|r| value(r).is_some()))
                .then(|| Kpi::new(reports.iter().map(value))),
            name,
        }
    };
    names.into_iter().map(summary).collect()
}

fn statistics(reports: &[Report]) -> Vec<StatisticSummary> {
    let Some(first) = reports.first() else {
        return Vec::new();
    };
    (first.statistics.iter().enumerate())
        .map(|(i, statistic)| {
            let of = |value: &dyn Fn(&Overview) -> Option<f64>| {
                Kpi::new(reports.iter().map(|r| value(&r.statistics[i].found)))
            };
            let any = |value: &dyn Fn(&Overview) -> Option<f64>| {
                let mut all = reports.iter();
                (all.any(|r| value(&r.statistics[i].found).is_some())).then(|| of(value))
            };
            let is_many = any(&|it| it.smallest).is_some();
            let below = |at: usize| of(&|it| it.below.map(|it| it[at]));
            StatisticSummary {
                id: statistic.id.clone(),
                shows: match statistic.shows {
                    Shows::Time => "time",
                    Shows::Number => "number",
                    Shows::Share => "share",
                    Shows::Money => "money",
                },
                average: of(&|it| it.average),
                orders: is_many.then(|| of(&|it| Some(it.count as f64))),
                smallest: any(&|it| it.smallest),
                largest: any(&|it| it.largest),
                below: is_many.then(|| [below(0), below(1), below(2)]),
                within: any(&|it| it.within),
            }
        })
        .collect()
}

/// The text that every host prints, so that outputs can be compared.
#[must_use]
pub fn to_json(results: &impl Serialize) -> String {
    serde_json::to_string_pretty(results).expect("results are always valid JSON")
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
