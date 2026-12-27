//! Every route from a script to a maths function must reach the pinned `libm`.

use sim_script::{Limits, ScriptHost, Value};

fn new_host() -> ScriptHost {
    let limits = Limits {
        memory_bytes: 8 << 20,
        interrupt_checks: 1_000_000,
    };
    ScriptHost::new(limits, &[]).unwrap()
}

fn number(host: &ScriptHost, source: &str, x: f64, y: f64) -> f64 {
    let script = host.compile("test", source).unwrap();
    let args = [Value::Number(x), Value::Number(y)];
    match host.call(&script, &args).unwrap() {
        Value::Number(n) => n,
        other => panic!("{other:?}"),
    }
}

type Maths = fn(f64, f64) -> f64;

#[test]
fn scripts_use_the_pinned_functions() {
    let functions: [(&str, Maths); 16] = [
        ("math.acos(x)", |x, _| libm::acos(x)),
        ("math.asin(x)", |x, _| libm::asin(x)),
        ("math.atan(x)", |x, _| libm::atan(x)),
        ("math.atan2(x, y)", libm::atan2),
        ("math.cos(x)", |x, _| libm::cos(x)),
        ("math.cosh(x)", |x, _| libm::cosh(x)),
        ("math.exp(x)", |x, _| libm::exp(x)),
        ("math.log(x)", |x, _| libm::log(x)),
        ("math.log(x, 2)", |x, _| libm::log2(x)),
        ("math.log10(x)", |x, _| libm::log10(x)),
        ("math.pow(x, y)", libm::pow),
        ("math.sin(x)", |x, _| libm::sin(x)),
        ("math.sinh(x)", |x, _| libm::sinh(x)),
        ("math.tan(x)", |x, _| libm::tan(x)),
        ("math.tanh(x)", |x, _| libm::tanh(x)),
        ("x ^ y", libm::pow),
    ];
    let host = new_host();
    for (source, expected) in functions {
        for i in 1..200 {
            let x = f64::from(i) / 200.0;
            let y = f64::from(i % 17) * 0.37;
            // As a fast built-in, as a plain function, and worked out by the compiler.
            let fast = format!("local x, y = ... return {source}");
            let plain = format!(
                "local x, y = ... local m = {{f = function() return {source} end}} return select(2, pcall(m.f))"
            );
            let constant = format!("local x, y = {x:?}, {y:?} return {source}");
            for script in [fast, plain, constant] {
                let actual = number(&host, &script, x, y);
                assert_eq!(
                    actual.to_bits(),
                    expected(x, y).to_bits(),
                    "{source} {x} {y}"
                );
            }
        }
    }
}
