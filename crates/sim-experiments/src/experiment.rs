//! Compares variants of a model. Every scenario gets the same random numbers,
//! so what differs between two runs with the same number is the change itself.
//!
//! Hosts run [`Prepared::run`] for each scenario and replication, in any order
//! and on any worker. [`evaluate`] puts the outcomes together.

use crate::{Kpi, busy_workers, prepare, share_that_ends};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sim_core::engine::{Report, RunError, RunKey, Shows, Simulation};
use sim_core::program::Program;
use sim_core::time::SimTime;
use sim_schema::diagnostics::{Diagnostic, Severity};
use sim_schema::experiments::{ExperimentsDocument, Factor};
use sim_schema::tests::TestsDocument;
pub use sim_schema::tests::{Measure, What};
use sim_schema::units::Dimension;
use sim_stats::{Observations, confidence_interval, quantile, runs_needed, warm_up};
use std::collections::{BTreeMap, BTreeSet};

/// Moments at which the entities in the model are counted, after the start.
const SAMPLES: u64 = 240;
const CONFIDENCE: f64 = 0.95;
/// Of the mean, on each side: how narrow an interval should be.
const PRECISION: f64 = 0.05;

/// If a run has no number for it, nothing happened.
fn counts(what: What) -> bool {
    matches!(
        what,
        What::Left | What::Lost | What::TypeLeft | What::GaveUp | What::Delivered | What::Count
    )
}

/// What one run gave.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Outcome {
    pub values: Vec<(Measure, f64)>,
    /// Entities in the model at even steps, warm-up included.
    pub inside: Vec<u32>,
}

/// A scenario that is ready to run.
pub struct Prepared {
    program: Program,
    seed: u64,
    warm_up: SimTime,
}

/// The model with the changes of a scenario. Number 0 is the model as it is.
pub fn scenario_model(
    model: &str,
    experiments: &ExperimentsDocument,
    number: usize,
) -> Result<String, Vec<Diagnostic>> {
    let Some(at) = number.checked_sub(1) else {
        return Ok(model.to_owned());
    };
    let fail = |message: String| vec![Diagnostic::error(None, None, message)];
    let mut model: Value = serde_json::from_str(model).map_err(|e| fail(e.to_string()))?;
    let scenario = (experiments.scenarios.get(at))
        .ok_or_else(|| fail(format!("There is no scenario {number}")))?;
    for factor in &experiments.factors {
        let Some(value) = scenario.values.get(&factor.id) else {
            continue;
        };
        // What several objects use is in a list of its own.
        if let Some(it) = definition_in(&mut model, factor) {
            it.insert(factor.key.clone(), value.clone());
            continue;
        }
        let floor = match &factor.subsystem {
            Some(id) => (model.get_mut("subsystems")).and_then(|all| all.get_mut(id)),
            None => Some(&mut model),
        };
        let settings = (floor.and_then(|floor| floor.get_mut("blocks")))
            .and_then(|blocks| blocks.get_mut(&factor.block))
            .and_then(|block| block.get_mut("settings"))
            .and_then(Value::as_object_mut);
        let Some(settings) = settings else {
            let message = "The experiment changes an object that is not there any more".to_owned();
            return Err(vec![Diagnostic::error(None, Some(&factor.key), message)]);
        };
        let is_copy = settings.get("kind").is_some_and(|k| k == "subsystem");
        let place = if is_copy {
            let values = settings.entry("values").or_insert_with(|| json!({}));
            values.as_object_mut()
        } else {
            Some(settings)
        };
        if let Some(place) = place {
            place.insert(factor.key.clone(), value.clone());
        }
    }
    Ok(model.to_string())
}

fn definition_in<'a>(
    model: &'a mut Value,
    factor: &Factor,
) -> Option<&'a mut serde_json::Map<String, Value>> {
    let lists: &[&str] = match factor.key.as_str() {
        "value" => &["parameters"],
        "hours" => &["schedules", "arrivalRates"],
        _ => return None,
    };
    let list = (lists.iter()).find(|&&list| model[list].get(&factor.block).is_some())?;
    model[*list][&factor.block].as_object_mut()
}

impl Prepared {
    pub fn new(
        model: &str,
        layout: &str,
        experiments: &ExperimentsDocument,
        number: usize,
    ) -> Result<Self, Vec<Diagnostic>> {
        let model = scenario_model(model, experiments, number)?;
        let (program, _) = prepare(&model, layout)?;
        let fail = |message: &str| {
            let message = message.to_owned();
            vec![Diagnostic::error(None, Some("warmUp"), message)]
        };
        let warm_up = match experiments.warm_up {
            None => SimTime(0),
            Some(time) if time.unit.dimension() != Dimension::Time => {
                return Err(fail("The time to leave out needs a unit of time"));
            }
            Some(time) => SimTime::from_seconds(time.in_base_units())
                .ok_or_else(|| fail("The time to leave out cannot be negative"))?,
        };
        if warm_up >= program.length {
            return Err(fail("The time to leave out is as long as the whole run"));
        }
        Ok(Self {
            program,
            seed: experiments.seed.into(),
            warm_up,
        })
    }

    /// Runs one replication from start to end.
    pub fn run(&self, replication: u64) -> Result<Outcome, Diagnostic> {
        let mut run = self.begin(replication);
        loop {
            if let Some(outcome) = run.go_on(u64::MAX)? {
                return Ok(outcome);
            }
        }
    }

    /// One replication that has not run yet, to run in pieces.
    #[must_use]
    pub fn begin(&self, replication: u64) -> Running {
        let key = RunKey {
            seed: self.seed,
            replication,
        };
        let run = Simulation::new(self.program.clone(), key);
        Running {
            inside: vec![run.inside()],
            run,
            warm_up: Some(self.warm_up).filter(|&it| it > SimTime(0)),
        }
    }
}

/// A replication that is on its way.
pub struct Running {
    run: Simulation,
    /// At each sample so far.
    inside: Vec<u32>,
    /// Until it is over.
    warm_up: Option<SimTime>,
}

impl Running {
    /// Goes on for about this much work, see [`Simulation::run_for`]. Gives the
    /// outcome at the end. It does not depend on the pieces.
    pub fn go_on(&mut self, most: u64) -> Result<Option<Outcome>, Diagnostic> {
        let is_done = self.run_for(most).map_err(|e| Diagnostic {
            severity: Severity::Error,
            element: e.elements.first().cloned(),
            setting: e.line.map(|_| "logic".to_owned()),
            line: e.line,
            message: e.message,
        })?;
        Ok(is_done.then(|| Outcome {
            values: values(&self.run.report()),
            inside: std::mem::take(&mut self.inside),
        }))
    }

    fn run_for(&mut self, most: u64) -> Result<bool, RunError> {
        let enough = self.run.work().saturating_add(most);
        let run_to = |run: &mut Simulation, time| {
            let left = enough.saturating_sub(run.work());
            run.run_for(time, left)
        };
        let length = u128::from(self.run.program().length.0);
        while self.inside.len() as u64 <= SAMPLES {
            let time = length * self.inside.len() as u128 / u128::from(SAMPLES);
            let time = SimTime(time as u64);
            if let Some(warm_up) = self.warm_up.filter(|&it| it <= time) {
                if !run_to(&mut self.run, warm_up)? {
                    return Ok(false);
                }
                self.run.restart_statistics();
                self.warm_up = None;
            }
            if !run_to(&mut self.run, time)? {
                return Ok(false);
            }
            self.inside.push(self.run.inside());
        }
        run_to(&mut self.run, SimTime(u64::MAX))
    }
}

fn values(report: &Report) -> Vec<(Measure, f64)> {
    let mut all = Vec::new();
    let mut add = |what, element: Option<&String>, name: Option<&String>, value: Option<f64>| {
        let measure = Measure {
            what,
            element: element.cloned(),
            name: name.cloned(),
        };
        all.extend(value.map(|value| (measure, value)));
    };
    let most = (report.blocks.iter()).map(|b| f64::from(b.waiting.1));
    let whole = [
        (What::TimeInSystem, report.time_in_system.mean()),
        (What::Left, Some(report.left as f64)),
        (What::Lost, Some(report.lost as f64)),
        (What::MostWaiting, most.reduce(f64::max)),
        (What::Utilisation, busy_workers(report)),
    ];
    for (what, value) in whole {
        add(what, None, None, value);
    }
    for of in &report.types {
        add(What::TypeTime, Some(&of.id), None, of.time_in_system.mean());
        add(What::TypeLeft, Some(&of.id), None, Some(of.left as f64));
        for tally in &of.tallies {
            let name = Some(&tally.name);
            add(What::Count, Some(&of.id), name, Some(tally.count as f64));
            add(What::Recorded, Some(&of.id), name, tally.values.mean());
        }
    }
    for state in &report.states {
        let id = Some(&state.id);
        add(What::StateShare, id, None, share_that_ends(report, state));
        add(What::StateTime, id, None, state.time.mean());
        add(What::InState, id, None, Some(state.inside.0));
    }
    for block in &report.blocks {
        let id = Some(&block.id);
        if let Some((_, share)) = block.outage {
            add(What::Down, id, None, Some(share));
        }
        if let Some(fleet) = &block.fleet {
            add(What::VehicleWait, id, None, fleet.waited.mean());
            add(What::Delivered, id, None, Some(fleet.trips as f64));
            add(What::DrivenEmpty, id, None, Some(fleet.metres.0));
            if fleet.held_up.is_some() {
                add(What::HeldUp, id, None, fleet.held_up);
            }
        }
        if let Some(storage) = &block.storage {
            add(What::StayTime, id, None, storage.stays.mean());
            add(What::TakenOut, id, None, Some(storage.taken as f64));
            if let Some([idle, ..]) = storage.shares {
                add(What::MachineWait, id, None, storage.waited.mean());
                add(What::MachinesBusy, id, None, Some(1.0 - idle));
            }
        }
        if block.is_aside {
            continue;
        }
        // Where nobody ever waits, such as at a Source, there is nothing to say.
        if let Some(time) = block.waiting_time.mean() {
            add(What::WaitingTime, id, None, Some(time));
            add(What::AverageWaiting, id, None, Some(block.waiting.0));
        }
        add(What::BlockUtilisation, id, None, block.utilisation);
        add(What::GaveUp, id, None, Some(block.gave_up as f64));
        add(What::Timed, id, None, block.timed.mean());
        for tally in &block.tallies {
            let name = Some(&tally.name);
            add(What::Count, id, name, Some(tally.count as f64));
            add(What::Recorded, id, name, tally.values.mean());
        }
    }
    for it in &report.statistics {
        let id = Some(&it.id);
        let (average, most) = match it.shows {
            Shows::Time => (What::StatisticTime, What::StatisticMostTime),
            Shows::Share => (What::StatisticShare, What::StatisticMost),
            Shows::Number => (What::Statistic, What::StatisticMost),
            Shows::Money => (What::StatisticCost, What::StatisticMostCost),
        };
        add(average, id, None, it.found.average);
        add(most, id, None, it.found.below.map(|it| it[2]));
        add(What::StatisticWithin, id, None, it.found.within);
    }
    if let Some(costs) = &report.costs {
        let sum = costs.all();
        add(What::TotalCost, None, None, Some(sum.total()));
        add(What::CostPerOrder, None, None, costs.each());
        add(What::IdleCost, None, None, Some(sum.idle));
        for row in &costs.rows {
            add(What::CostAt, Some(&row.id), None, Some(row.parts.total()));
        }
    }
    for belt in &report.belts {
        add(What::OnBelt, Some(&belt.id), None, Some(belt.riding.0));
        add(What::BeltBlocked, Some(&belt.id), None, Some(belt.blocked));
    }
    for pool in &report.pools {
        let share = Some(pool.utilisation);
        add(What::PoolUtilisation, Some(&pool.id), None, share);
    }
    all
}

/// Results of an experiment, the same in every host.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Evaluation {
    pub seed: u32,
    pub scenarios: Vec<ScenarioResults>,
    pub measures: Vec<MeasureResults>,
    /// In the order of `tests.json`, see [`check_tests`].
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tests: Vec<TestResult>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    pub id: String,
    /// The average over all runs. Absent if there is no such number.
    pub mean: Option<f64>,
    /// Absent until all runs are done.
    pub passes: Option<bool>,
}

/// Compares the averages with what people expect.
#[must_use]
pub fn check_tests(
    tests: &TestsDocument,
    experiments: &ExperimentsDocument,
    results: &Evaluation,
) -> Vec<TestResult> {
    let check = |test: &sim_schema::tests::ModelTest| {
        let scenario = match &test.scenario {
            None => Some(0),
            Some(id) => (experiments.scenarios.iter())
                .position(|it| it.id == *id)
                .map(|at| at + 1),
        };
        let of = (results.measures.iter()).find(|it| it.measure == test.measure);
        let mean = scenario.and_then(|at| of?.scenarios.get(at)?.kpi.mean);
        let runs = scenario.and_then(|at| Some(results.scenarios.get(at)?.runs));
        let is_done = runs.is_none_or(|runs| runs >= experiments.replications as usize);
        let is_inside = mean.is_some_and(|mean| {
            test.min.is_none_or(|min| mean >= min) && test.max.is_none_or(|max| mean <= max)
        });
        TestResult {
            id: test.id.clone(),
            mean,
            passes: is_done.then_some(is_inside),
        }
    };
    tests.tests.iter().map(check).collect()
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioResults {
    /// Empty for the model as it is.
    pub name: String,
    /// Runs that are done.
    pub runs: usize,
    /// Average number of entities in the model at even steps, over all runs.
    pub inside: Vec<f64>,
    /// A share of the run that is better left out. Absent if it does not settle.
    pub warm_up: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasureResults {
    #[serde(flatten)]
    pub measure: Measure,
    /// In the order of the scenarios.
    pub scenarios: Vec<Spread>,
}

/// How one number came out over the runs of a scenario.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Spread {
    #[serde(flatten)]
    pub kpi: Kpi,
    /// Of each run, in order. Null if it is not done or had nothing to measure.
    pub values: Vec<Option<f64>>,
    /// Four of five runs lie between these two.
    pub low: Option<f64>,
    pub high: Option<f64>,
    /// How many runs it takes for an interval of 5% of the mean on each side.
    pub needed: Option<u64>,
    /// To the model as it is. Absent for that one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub difference: Option<Difference>,
}

/// Over pairs of runs with the same random numbers.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Difference {
    pub mean: f64,
    /// Wider than usual with several scenarios, so that all of them together are
    /// right in 95% of experiments (Bonferroni).
    pub half_width: f64,
    /// The interval does not hold 0.
    pub is_clear: bool,
    /// How many runs it would take to be clear, if the difference is this large.
    pub needed: Option<u64>,
}

/// `outcomes` has a list for each scenario, in the order of the replications,
/// with nothing for those that are not done.
#[must_use]
pub fn evaluate(
    experiments: &ExperimentsDocument,
    outcomes: &[Vec<Option<Outcome>>],
) -> Evaluation {
    let of_run = |outcome: &Outcome| outcome.values.iter().cloned().collect::<BTreeMap<_, _>>();
    let values: Vec<Vec<Option<BTreeMap<Measure, f64>>>> = (outcomes.iter())
        .map(|runs| runs.iter().map(|run| run.as_ref().map(of_run)).collect())
        .collect();
    let measures: BTreeSet<&Measure> = (values.iter().flatten().flatten())
        .flat_map(BTreeMap::keys)
        .collect();
    let names = (experiments.scenarios.iter()).map(|scenario| scenario.name.clone());
    let comparisons = outcomes.len().saturating_sub(1).max(1) as f64;
    let confidence = 1.0 - (1.0 - CONFIDENCE) / comparisons;

    let results = measures.into_iter().filter_map(|measure| {
        let columns: Vec<Vec<Option<f64>>> = (values.iter())
            .map(|runs| {
                let value = |run: &BTreeMap<Measure, f64>| {
                    let nothing = counts(measure.what).then_some(0.0);
                    run.get(measure).copied().or(nothing)
                };
                runs.iter().map(|run| value(run.as_ref()?)).collect()
            })
            .collect();
        // Nobody ever gave up, for example.
        let is_empty = (columns.iter().flatten().flatten()).all(|&v| v == 0.0);
        if is_empty && matches!(measure.what, What::Lost | What::GaveUp) {
            return None;
        }
        let first = columns.first()?.clone();
        let scenarios = (columns.into_iter().enumerate())
            .map(|(i, runs)| {
                let difference = (i > 0)
                    .then(|| compare(&first, &runs, confidence))
                    .flatten();
                spread(runs, difference)
            })
            .collect();
        Some(MeasureResults {
            measure: measure.clone(),
            scenarios,
        })
    });
    Evaluation {
        seed: experiments.seed,
        measures: results.collect(),
        tests: vec![],
        scenarios: (std::iter::once(String::new()).chain(names))
            .zip(outcomes)
            .map(|(name, runs)| {
                let done: Vec<&Outcome> = runs.iter().flatten().collect();
                let inside = average(&done);
                let settles = warm_up(&inside).filter(|_| !done.is_empty());
                ScenarioResults {
                    name,
                    runs: done.len(),
                    warm_up: settles.map(|at| at as f64 / SAMPLES as f64),
                    inside,
                }
            })
            .collect(),
    }
}

fn average(runs: &[&Outcome]) -> Vec<f64> {
    let samples = runs.first().map_or(0, |run| run.inside.len());
    let sum = |i: usize| -> u64 { runs.iter().map(|run| u64::from(run.inside[i])).sum() };
    (0..samples)
        .map(|i| sum(i) as f64 / runs.len() as f64)
        .collect()
}

fn spread(values: Vec<Option<f64>>, difference: Option<Difference>) -> Spread {
    let mut sorted: Vec<f64> = values.iter().flatten().copied().collect();
    let all: Observations = sorted.iter().copied().collect();
    sorted.sort_by(f64::total_cmp);
    let interval = confidence_interval(&all, CONFIDENCE);
    Spread {
        kpi: Kpi {
            mean: all.mean(),
            half_width: interval.map(|i| i.half_width),
        },
        low: quantile(&sorted, 0.1),
        high: quantile(&sorted, 0.9),
        needed: (all.mean()).and_then(|mean| runs_needed(&all, CONFIDENCE, mean.abs() * PRECISION)),
        values,
        difference,
    }
}

fn compare(first: &[Option<f64>], other: &[Option<f64>], confidence: f64) -> Option<Difference> {
    let pairs = first.iter().zip(other);
    let all: Observations = pairs.filter_map(|(a, b)| Some((*b)? - (*a)?)).collect();
    let interval = confidence_interval(&all, confidence)?;
    Some(Difference {
        mean: interval.mean,
        half_width: interval.half_width,
        is_clear: interval.mean.abs() > interval.half_width,
        needed: runs_needed(&all, confidence, interval.mean.abs()),
    })
}

/// The text that every host prints, so that outputs can be compared.
#[must_use]
pub fn to_json(results: &Evaluation) -> String {
    serde_json::to_string_pretty(results).expect("results are always valid JSON")
}

/// Problems of each scenario, the model as it is first.
#[must_use]
pub fn check(model: &str, layout: &str, experiments: &ExperimentsDocument) -> Vec<Vec<Diagnostic>> {
    (0..=experiments.scenarios.len())
        .map(|number| {
            let made = Prepared::new(model, layout, experiments, number);
            made.err().unwrap_or_default()
        })
        .collect()
}
