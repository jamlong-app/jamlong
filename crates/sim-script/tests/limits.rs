use sim_script::{ErrorKind, HostFunction, Limits, ScriptError, ScriptHost, Value};

fn host() -> ScriptHost {
    let limits = Limits {
        memory_bytes: 8 << 20,
        interrupt_checks: 1_000_000,
    };
    let functions = [HostFunction::new("double", |args| match args {
        [Value::Number(n)] => Ok(Value::Number(n * 2.0)),
        _ => Err("double needs one number".to_owned()),
    })];
    ScriptHost::new(limits, &functions).unwrap()
}

fn run(host: &ScriptHost, source: &str) -> Result<Value, ScriptError> {
    let script = host.compile("test", source)?;
    host.call(&script, &[])
}

#[track_caller]
fn fails_then_recovers(source: &str, kind: ErrorKind) -> String {
    let host = host();
    for _ in 0..3 {
        let error = run(&host, source).unwrap_err();
        assert_eq!(error.kind, kind, "{error}");
        assert_eq!(run(&host, "return 6 * 7"), Ok(Value::Number(42.0)));
    }
    run(&host, source).unwrap_err().message
}

#[test]
fn passes_values_both_ways() {
    let host = host();
    let script = host.compile("test", "local x = ...; return x").unwrap();
    for value in [
        Value::Nil,
        Value::Bool(true),
        Value::Number(0.1),
        Value::Text("กล่อง".to_owned()),
    ] {
        assert_eq!(host.call(&script, std::slice::from_ref(&value)), Ok(value));
    }
    assert_eq!(run(&host, "return double(4)"), Ok(Value::Number(8.0)));
}

#[test]
fn errors_name_the_script_and_line() {
    assert_eq!(
        fails_then_recovers("local a = 1\nerror('boom')", ErrorKind::Runtime),
        "test:2: boom"
    );
    assert!(fails_then_recovers("local =", ErrorKind::Syntax).starts_with("test:1:"));
    let message = fails_then_recovers("double('x')", ErrorKind::Runtime);
    assert!(message.contains("double needs one number"), "{message}");
    fails_then_recovers("return {}", ErrorKind::Runtime);
}

#[test]
fn time_limit_stops_scripts() {
    fails_then_recovers("while true do end", ErrorKind::TimeLimit);
    fails_then_recovers(
        "while true do pcall(function() while true do end end) end",
        ErrorKind::TimeLimit,
    );
    fails_then_recovers(
        "pcall(function() while true do end end) return 1",
        ErrorKind::TimeLimit,
    );
    fails_then_recovers(
        "return string.find(string.rep('a', 200000), '.-.-.-.-b')",
        ErrorKind::TimeLimit,
    );
}

#[test]
fn memory_limit_stops_scripts() {
    fails_then_recovers(
        "local t = {} while true do t[#t + 1] = string.rep('x', 1000) .. #t end",
        ErrorKind::MemoryLimit,
    );
    fails_then_recovers("return #string.rep('x', 1e9)", ErrorKind::MemoryLimit);
}

#[test]
fn a_caught_memory_error_leaves_room_for_the_next_script() {
    let host = host();
    let greedy = "return (pcall(function()
        local t = {} while true do t[#t + 1] = string.rep('x', 1000) .. #t end
    end))";
    for _ in 0..3 {
        assert_eq!(run(&host, greedy), Ok(Value::Bool(false)));
        assert_eq!(
            run(&host, "return #string.rep('x', 1e6)"),
            Ok(Value::Number(1e6))
        );
    }
}

#[test]
fn deep_nesting_is_a_normal_error() {
    fails_then_recovers(
        "local function f() return f() + 1 end return f()",
        ErrorKind::Runtime,
    );
    for depth in [200, 100_000] {
        for (open, close) in [("(", ")"), ("{", "}"), ("if x then ", " end"), ("- ", "")] {
            let source = format!("return {}1{}", open.repeat(depth), close.repeat(depth));
            fails_then_recovers(&source, ErrorKind::Syntax);
        }
    }
    let reasonable = format!("return {}1{}", "(".repeat(30), ")".repeat(30));
    assert_eq!(run(&host(), &reasonable), Ok(Value::Number(1.0)));
    // Chains need little stack, so they may be longer.
    let chain = format!("return #({}'a')", "'a' .. ".repeat(90));
    assert_eq!(run(&host(), &chain), Ok(Value::Number(91.0)));
}

#[test]
fn nested_calls_stop_at_the_same_depth_everywhere() {
    // Set in vendor/luau0-src.patch.
    let source = "local depth = 0
        local function f() depth += 1 pcall(f) end f()
        return depth";
    assert_eq!(run(&host(), source), Ok(Value::Number(29.0)));
    fails_then_recovers(
        "local function f() table.sort({2, 1}, function(a, b) f() return a < b end) end f()",
        ErrorKind::Runtime,
    );
}

#[test]
fn unsafe_globals_are_gone() {
    let host = host();
    for name in [
        "os",
        "debug",
        "require",
        "loadstring",
        "coroutine",
        "getfenv",
        "setfenv",
        "print",
        "collectgarbage",
        "gcinfo",
        "newproxy",
        "_G",
    ] {
        assert_eq!(
            run(&host, &format!("return type({name})")),
            Ok(Value::Text("nil".to_owned())),
            "{name}"
        );
    }
    run(&host, "math.floor = nil").unwrap_err();
    run(&host, "string.rep = nil").unwrap_err();
}

#[test]
fn bytecode_is_refused() {
    let host = host();
    assert!(host.compile("test", "\u{6}\u{3}abc").is_err());
}

#[test]
fn scripts_cannot_leave_globals_behind() {
    let message = fails_then_recovers("leak = 1", ErrorKind::Runtime);
    assert!(message.contains("readonly"), "{message}");
}

#[test]
fn a_record_has_fixed_fields_and_errors_know_their_line() {
    let host = host();
    let order = host.record("order", &["rush", "lines"]).unwrap();
    let source = "local seen = 0\nfunction on_arrive(order)\n  seen += 1\n  order.lines = order.lines * 2 + seen\nend";
    let found = host.functions(source, &["on_arrive", "on_leave"]).unwrap();
    assert!(found[1].is_none());
    let script = found[0].as_ref().unwrap();
    let mut values = [Value::Bool(true), Value::Number(4.0)];
    host.call_with_record(script, &order, &mut values).unwrap();
    assert_eq!(values, [Value::Bool(true), Value::Number(9.0)]);
    // What a script keeps for itself is there at the next call.
    host.call_with_record(script, &order, &mut values).unwrap();
    assert_eq!(values[1], Value::Number(20.0));

    let fails = |body: &str| {
        let source = format!("\nfunction on_arrive(order)\n{body}\nend");
        let found = host.functions(&source, &["on_arrive"])?;
        let mut values = [Value::Bool(true), Value::Number(4.0)];
        host.call_with_record(found[0].as_ref().unwrap(), &order, &mut values)
    };
    for (body, text) in [
        ("order.size = 1", "There is no order.size here"),
        ("local x = order.size", "There is no order.size here"),
        ("double('x')", "double needs one number"),
        ("local x = nil + 1", "arithmetic"),
        ("local = 1", "identifier"),
        ("while true do end", "ran for too long"),
        ("leak = 1", "readonly"),
    ] {
        let error = fails(body).unwrap_err();
        assert!(error.message.contains(text), "{error}");
        assert_eq!(error.line, Some(3), "{body}: {error}");
    }
}

#[test]
fn scripts_change_variables_but_not_constants_or_tables() {
    let mut host = host();
    host.constant("size", &Value::Number(4.0)).unwrap();
    let columns = ["pieces"];
    host.table("products", &columns, |key| match key {
        Value::Text(key) if key == "Lamp" => Ok(vec![Value::Number(5.0)]),
        _ => Err("There is no such row".to_owned()),
    })
    .unwrap();
    host.variables(&["stock"]).unwrap();
    let order = host.record("order", &["lines"]).unwrap();
    let run = |source: &str| {
        let source = format!("local order = ...; {source}");
        let script = host.compile("test", &source)?;
        let mut values = [Value::Number(1.0), Value::Number(10.0)];
        host.call_with_record(&script, &order, &mut values)?;
        Ok::<_, ScriptError>(values)
    };
    let source = "stock = stock - size; order.lines = products.Lamp.pieces";
    assert_eq!(
        run(source).unwrap(),
        [Value::Number(5.0), Value::Number(6.0)]
    );
    // Built-in functions work as before.
    assert_eq!(
        run("stock = math.floor(2.5)").unwrap()[1],
        Value::Number(2.0)
    );
    for wrong in [
        "size = 1",
        "math = 1",
        "sold = 1",
        "products = 1",
        "products.Lamp = 1",
        "products.Lamp.pieces = 1",
        "local a = products.Lamp.colour",
        "local a = products.Sofa",
        "getmetatable(products).__index = 1",
    ] {
        assert!(run(wrong).is_err(), "{wrong}");
        assert_eq!(run("").unwrap()[1], Value::Number(10.0));
    }
}
