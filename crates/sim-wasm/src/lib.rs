//! WASM bridge. Keep it thin: logic belongs in the engine crates.

pub mod experiments;
pub mod script_probe;
pub mod studio;
pub mod throughput;

use sim_core::determinism;
use wasm_bindgen::prelude::wasm_bindgen;

/// Runs by itself when the module loads, before any other export.
#[wasm_bindgen(start)]
pub fn start() {
    sim_script::init_runtime();
}

/// Hash of the first events of the determinism model. The studio shows it.
#[wasm_bindgen(js_name = selfCheckHash)]
#[must_use]
pub fn self_check_hash() -> String {
    determinism::hashes(determinism::WINDOW).trim().to_owned()
}

/// See `sim_core::determinism::hashes`.
#[wasm_bindgen(js_name = determinismHashes)]
#[must_use]
pub fn determinism_hashes(events: u32) -> String {
    determinism::hashes(events.into())
}

/// See `sim_core::determinism::events_in_window`.
#[wasm_bindgen(js_name = determinismWindow)]
#[must_use]
pub fn determinism_window(window: u32) -> String {
    determinism::events_in_window(window.into())
}
