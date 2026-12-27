//! The throughput model for JavaScript, used by `spikes/throughput` (milestone 0.5).

use sim_core::throughput::{DELAY_SCRIPT, ENTITIES, Model, WARM_UP};
use wasm_bindgen::prelude::wasm_bindgen;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = performance)]
    fn now() -> f64;
}

/// The script that computes the same delays as the native model.
#[wasm_bindgen(js_name = throughputScript)]
#[must_use]
pub fn throughput_script() -> String {
    DELAY_SCRIPT.to_owned()
}

#[wasm_bindgen]
pub struct ThroughputModel {
    model: Model,
    /// Events between two looks at the clock.
    batch: u32,
}

#[wasm_bindgen]
impl ThroughputModel {
    /// Without a script, delays are computed in Rust.
    #[wasm_bindgen(constructor)]
    #[must_use]
    pub fn new(script: Option<String>) -> Self {
        Self {
            model: Model::new(script.as_deref()),
            batch: 1,
        }
    }

    /// Fills the model, so that later events are typical.
    #[wasm_bindgen(js_name = warmUp)]
    pub fn warm_up(&mut self) {
        self.model.run(WARM_UP);
    }

    pub fn run(&mut self, events: u32) {
        self.model.run(events.into());
    }

    /// Runs for about this long and returns the number of events.
    ///
    /// The batch adapts to the model. A fixed one would either look at the clock
    /// too often, or overrun by seconds when every event runs a slow script.
    pub fn step(&mut self, budget_ms: f64) -> u32 {
        let end = now() + budget_ms;
        let mut events = 0;
        let mut before = now();
        loop {
            self.model.run(self.batch.into());
            events += self.batch;
            let after = now();
            if after - before < budget_ms / 16.0 {
                self.batch = (self.batch * 2).min(4096);
            } else if after - before > budget_ms / 4.0 {
                self.batch = (self.batch / 2).max(1);
            }
            if after >= end {
                return events;
            }
            before = after;
        }
    }

    /// Entities in the model now.
    #[wasm_bindgen(getter)]
    #[must_use]
    pub fn inside(&self) -> usize {
        self.model.inside()
    }

    /// How many should be inside once it is full.
    #[wasm_bindgen(getter, js_name = expectedInside)]
    #[must_use]
    pub fn expected_inside(&self) -> usize {
        ENTITIES
    }

    #[wasm_bindgen(getter, js_name = traceHash)]
    #[must_use]
    pub fn trace_hash(&self) -> String {
        format!("{:016x}", self.model.trace_hash())
    }
}
