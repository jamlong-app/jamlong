//! One run that the studio watches and controls.

use serde_json::json;
use sim_compiler::compile_text;
use sim_core::engine::{RunError, RunKey, Simulation};
use sim_core::time::SimTime;
use sim_experiments::{prepare, summarise, to_json};
use wasm_bindgen::prelude::wasm_bindgen;

/// Problems of a model, as a JSON list of `Diagnostic`.
#[wasm_bindgen(js_name = checkModel)]
#[must_use]
pub fn check_model(model: &str, layout: &str) -> String {
    json!(compile_text(model, layout).diagnostics).to_string()
}

#[wasm_bindgen]
pub struct StudioRun {
    simulation: Simulation,
    seed: u64,
}

#[wasm_bindgen]
impl StudioRun {
    /// Fails with a JSON list of `Diagnostic`.
    #[wasm_bindgen(constructor)]
    pub fn new(model: &str, layout: &str, seed: u32) -> Result<StudioRun, String> {
        let (program, _) = prepare(model, layout).map_err(|p| json!(p).to_string())?;
        let key = RunKey {
            seed: seed.into(),
            replication: 0,
        };
        Ok(Self {
            simulation: Simulation::new(program, key),
            seed: key.seed,
        })
    }

    /// IDs in the order of [`Self::live`].
    #[must_use]
    pub fn ids(&self) -> String {
        let program = self.simulation.program();
        json!({
            "blocks": program.blocks.iter().map(|b| &b.id).collect::<Vec<_>>(),
            "links": program.links.iter().map(|l| &l.id).collect::<Vec<_>>(),
            "pools": program.pools.iter().map(|p| &p.id).collect::<Vec<_>>(),
        })
        .to_string()
    }

    /// Seconds since the start.
    #[must_use]
    pub fn now(&self) -> f64 {
        self.simulation.now().as_seconds()
    }

    #[must_use]
    pub fn length(&self) -> f64 {
        self.simulation.program().length.as_seconds()
    }

    /// Runs to a time in seconds. Fails with a JSON list of `Diagnostic`.
    #[wasm_bindgen(js_name = runUntil)]
    pub fn run_until(&mut self, seconds: f64) -> Result<(), String> {
        let time = SimTime::from_seconds(seconds.max(0.0)).unwrap_or(SimTime(u64::MAX));
        self.simulation.run_until(time).map_err(|e| problem(&e))
    }

    /// Runs one event. False at the end.
    pub fn step(&mut self) -> Result<bool, String> {
        self.simulation.step().map_err(|e| problem(&e))
    }

    /// For each block: waiting, working, blocked, finished, passed. Then the
    /// number on each link, and the workers in use of each pool.
    #[must_use]
    pub fn live(&self) -> Vec<u32> {
        let blocks = self.simulation.live_blocks().flat_map(|b| {
            let passed = u32::try_from(b.passed).unwrap_or(u32::MAX);
            [b.waiting, b.working, b.blocked, b.finished, passed]
        });
        blocks
            .chain(self.simulation.live_links())
            .chain(self.simulation.live_pools())
            .collect()
    }

    /// The same JSON as `jamlong run --json` with one replication, up to now.
    #[must_use]
    pub fn report(&self) -> String {
        to_json(&summarise(self.seed, &[self.simulation.report()]))
    }
}

fn problem(error: &RunError) -> String {
    json!([{
        "severity": "error",
        "element": error.elements.first(),
        "message": error.message,
    }])
    .to_string()
}
