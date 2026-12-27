//! Native half of the script checks. The browser half is `spikes/luau`.

use sim_wasm::script_probe::{ScriptChecks, ScriptProbe};

#[test]
fn checks_pass_natively() {
    let mut checks = ScriptChecks::new().unwrap();
    for index in 0..checks.count() {
        checks.run(index);
    }
    assert_eq!(checks.failures(), "");
}

#[test]
fn probe_calls_a_script() {
    let probe = ScriptProbe::new("local n, s = ... return s .. n").unwrap();
    assert_eq!(probe.call(1.0, "a").unwrap(), "a1");
    let probe = ScriptProbe::new("local n = ... return n * 2").unwrap();
    assert_eq!(probe.sum(10).unwrap(), 90.0);
}
