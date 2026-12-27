//! WASM bridge. Keep it thin: logic belongs in the engine crates.

pub mod script_probe;

use wasm_bindgen::prelude::wasm_bindgen;

/// Runs by itself when the module loads, before any other export.
#[wasm_bindgen(start)]
pub fn start() {
    sim_script::init_runtime();
}

/// Hash of the built-in self-check, as 16 hexadecimal digits.
#[wasm_bindgen(js_name = selfCheckHash)]
#[must_use]
pub fn self_check_hash() -> String {
    format!("{:016x}", sim_core::self_check::hash())
}
