//! Replications for JavaScript.

use serde_json::json;
use sim_experiments::experiment::{self, Outcome, Prepared, Running, check, check_tests, evaluate};
use sim_experiments::{
    describe, load_experiments, load_tests, prepare, replicate, summarise, to_json,
};
use wasm_bindgen::prelude::wasm_bindgen;

/// Runs a model and returns the same JSON as `jamlong run --json`.
#[wasm_bindgen(js_name = runModel)]
pub fn run_model(
    model: &str,
    layout: &str,
    replications: u32,
    seed: u32,
) -> Result<String, String> {
    let (program, _) = prepare(model, layout).map_err(|p| describe(&p))?;
    let seed = seed.into();
    let reports = (0..replications)
        .map(|i| replicate(&program, seed, i.into()))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(to_json(&summarise(seed, &reports)))
}

/// One scenario of an experiment. Number 0 is the model as it is.
#[wasm_bindgen]
pub struct ScenarioRuns(Prepared);

#[wasm_bindgen]
impl ScenarioRuns {
    /// Fails with a JSON list of `Diagnostic`.
    #[wasm_bindgen(constructor)]
    pub fn new(
        model: &str,
        layout: &str,
        experiments: &str,
        number: usize,
    ) -> Result<ScenarioRuns, String> {
        let experiments = load_experiments(experiments).map_err(|p| json!(p).to_string())?;
        let made = Prepared::new(model, layout, &experiments, number);
        made.map(Self).map_err(|p| json!(p).to_string())
    }

    #[must_use]
    pub fn begin(&self, replication: u32) -> ScenarioRun {
        ScenarioRun(self.0.begin(replication.into()))
    }
}

/// One replication, which runs in pieces.
#[wasm_bindgen]
pub struct ScenarioRun(Running);

#[wasm_bindgen]
impl ScenarioRun {
    /// Goes on for about this much work. At the end it gives an `Outcome` as
    /// JSON. Fails with a JSON list of `Diagnostic`.
    #[wasm_bindgen(js_name = goOn)]
    pub fn go_on(&mut self, most: f64) -> Result<Option<String>, String> {
        let outcome = self.0.go_on(most as u64);
        let outcome = outcome.map_err(|p| json!([p]).to_string())?;
        Ok(outcome.map(|it| json!(it).to_string()))
    }
}

/// Problems of each scenario, as a JSON list of lists of `Diagnostic`.
#[wasm_bindgen(js_name = checkExperiment)]
#[must_use]
pub fn check_experiment(model: &str, layout: &str, experiments: &str) -> String {
    match load_experiments(experiments) {
        Ok(experiments) => json!(check(model, layout, &experiments)).to_string(),
        Err(problems) => json!([problems]).to_string(),
    }
}

/// `outcomes` is a JSON list for each scenario, in the order of the runs, with
/// null for those that are not done. `tests` is `tests.json`. Returns an `Evaluation` as JSON.
#[wasm_bindgen(js_name = evaluateExperiment)]
pub fn evaluate_experiment(
    experiments: &str,
    tests: &str,
    outcomes: &str,
) -> Result<String, String> {
    let experiments = load_experiments(experiments).map_err(|p| describe(&p))?;
    let outcomes: Vec<Vec<Option<Outcome>>> =
        serde_json::from_str(outcomes).map_err(|e| e.to_string())?;
    let tests = load_tests(tests).map_err(|p| describe(&p))?;
    let mut results = evaluate(&experiments, &outcomes);
    results.tests = check_tests(&tests, &experiments, &results);
    Ok(experiment::to_json(&results))
}
