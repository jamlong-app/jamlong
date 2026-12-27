use sim_script::{Limits, Random, ScriptHost, Value};

fn host() -> ScriptHost {
    let limits = Limits {
        memory_bytes: 8 << 20,
        interrupt_checks: 1_000_000,
    };
    ScriptHost::new(limits, &[]).unwrap()
}

fn fixed(bits: u64) -> Random {
    Box::new(move || bits)
}

fn draw(source: &str, bits: u64) -> Result<Value, String> {
    let host = host();
    let script = host.compile("test", source).unwrap();
    let (result, _) = host.call_with_random(&script, &[], fixed(bits));
    result.map_err(|e| e.message)
}

#[test]
fn covers_each_range_from_end_to_end() {
    let cases = [
        ("return math.random()", 0.0, 1.0 - f64::EPSILON / 2.0),
        ("return math.random(6)", 1.0, 6.0),
        ("return math.random(-3, 3)", -3.0, 3.0),
        ("return math.random(5, 5)", 5.0, 5.0),
    ];
    for (source, low, high) in cases {
        assert_eq!(draw(source, 0), Ok(Value::Number(low)), "{source}");
        assert_eq!(draw(source, u64::MAX), Ok(Value::Number(high)), "{source}");
    }
}

#[test]
fn rejects_bad_ranges() {
    for source in [
        "return math.random(0)",
        "return math.random(1.5)",
        "return math.random(3, 1)",
        "return math.random(0/0)",
        "return math.random(1, 1e300)",
    ] {
        assert!(draw(source, 0).unwrap_err().contains("math.random needs"));
    }
}

#[test]
fn the_source_keeps_its_place_between_calls() {
    let host = host();
    let script = host.compile("test", "return math.random(100)").unwrap();
    let mut count = 0;
    let mut random: Random = Box::new(move || {
        count += 1;
        count * (u64::MAX / 100)
    });
    for expected in [1.0, 2.0, 3.0] {
        let result;
        (result, random) = host.call_with_random(&script, &[], random);
        assert_eq!(result, Ok(Value::Number(expected)));
    }
}

#[test]
fn needs_a_source() {
    let host = host();
    let script = host.compile("test", "return math.random()").unwrap();
    let error = host.call(&script, &[]).unwrap_err();
    assert!(error.message.contains("not available"), "{error}");
    let seed = host.compile("test", "math.randomseed(1)").unwrap();
    host.call(&seed, &[]).unwrap_err();
}
