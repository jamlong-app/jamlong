//! Replications for JavaScript.

use sim_experiments::{describe, prepare, replicate, summarise, to_json};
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
