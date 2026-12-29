//! Logic of users: diagrams and scripts give the same run, and timed steps the
//! same as the blocks that they stand for.

use proptest::prelude::*;
use serde_json::{Value, json};
use sim_compiler::compile_text;
use sim_compiler::logic::{Description, describe, keys};
use sim_core::engine::{Report, RunKey, Simulation};
use sim_schema::diagnostics::{Diagnostic, Severity};
use sim_schema::load::load_model;

#[path = "logic/functions.rs"]
mod functions;
#[path = "logic/states.rs"]
mod states;

const KEY: RunKey = RunKey {
    seed: 42,
    replication: 0,
};

/// Orders go through a desk with logic to one of three tables.
fn model(logic: &Value) -> Value {
    let table = |workers: u32| {
        json!({"kind": "service", "workers": workers, "maxFinished": 3,
            "time": {"from": "exponential", "mean": {"value": 6, "unit": "min"}}})
    };
    let block = |name: &str, settings: Value| json!({"name": name, "settings": settings});
    let link = |from: &str, to: &str, metres: u32, exit: u32| {
        json!({"from": from, "to": to, "exitOrder": exit,
            "distance": {"mode": "typed", "length": {"value": metres, "unit": "m"}}})
    };
    let mut desk = block(
        "Desk",
        json!({"kind": "service", "workers": 2,
        "time": {"from": "uniform", "min": {"value": 1, "unit": "min"}, "max": {"value": 3, "unit": "min"}}}),
    );
    desk["logic"] = logic.clone();
    json!({
        "schemaVersion": 1, "name": "Desk", "run": {"start": "22:00", "stop": "06:00"},
        "attributes": {
            "a1": {"name": "Lines", "measures": "number"},
            "a2": {"name": "Gewicht in kg", "measures": "number"},
            "a3": {"name": "น้ำหนัก", "measures": "number"},
        },
        "entityTypes": {
            "t1": {"name": "Big", "color": "#2f6db5", "values": {
                "a1": {"from": "uniform", "min": {"value": 1, "unit": ""}, "max": {"value": 20, "unit": ""}}}},
            "t2": {"name": "Small", "color": "#2f6db5"},
        },
        "blocks": {
            "in": block("Orders", json!({"kind": "source", "rushShare": 30, "entityType": "t1",
                "every": {"from": "exponential", "mean": {"value": 2, "unit": "min"}}})),
            "desk": desk,
            "one": block("Table 1", table(1)),
            "two": block("Table 2", table(2)),
            "three": block("Table 3", table(1)),
            "out": block("Out", json!({"kind": "sink"})),
        },
        "connections": {
            "l1": link("in", "desk", 5, 0),
            "l2": link("desk", "one", 30, 0),
            "l3": link("desk", "two", 20, 1),
            "l4": link("desk", "three", 10, 2),
            "l5": link("one", "out", 1, 0),
            "l6": link("two", "out", 1, 0),
            "l7": link("three", "out", 1, 0),
        },
    })
}

const LAYOUT: &str = r#"{"schemaVersion": 1, "blocks": {}, "connections": {}}"#;

fn problems(logic: &Value) -> Vec<Diagnostic> {
    compile_text(&model(logic).to_string(), LAYOUT).diagnostics
}

/// Hash and report of a day, or the error that ended it.
fn run(model: &Value) -> Result<(u64, Report), String> {
    let compiled = compile_text(&model.to_string(), LAYOUT);
    let program = compiled
        .program
        .unwrap_or_else(|| panic!("{:?}", compiled.diagnostics));
    let mut run = Simulation::new(program, KEY);
    run.run_to_end().map_err(|e| e.message)?;
    Ok((run.trace_hash(), run.report()))
}

fn both_views(logic: &Value) -> Description {
    let model = load_model(&model(logic).to_string()).unwrap();
    let logic = serde_json::from_value(logic.clone()).unwrap();
    describe(&model, "desk", &logic).unwrap()
}

/// The script that a diagram becomes, after checking that both do the same.
#[track_caller]
fn same_as_script(steps: &Value) -> String {
    let logic = json!({"steps": steps});
    let there = both_views(&logic);
    assert_eq!(there.problems, [], "{there:?}");
    let script = there.script.expect("nothing takes time");
    let back = both_views(&json!({"script": script}));
    assert_eq!(back.problems, [], "{script}");
    assert_eq!(back.why, None, "{script}");
    assert!(!back.has_comments);
    assert_eq!(back.steps, there.steps, "{script}");
    let ours = run(&model(&logic));
    let theirs = run(&model(&json!({"script": script})));
    match (ours, theirs) {
        (Ok(ours), Ok(theirs)) => assert_eq!(ours, theirs, "{script}"),
        // Both stop at the same moment; only the words may differ.
        (Err(_), Err(_)) => {}
        // A diagram stops at the step, see `a_diagram_stops_where_a_number_is_missing`.
        (Err(why), Ok(_)) if why.contains(NO_NUMBER) => {}
        (ours, theirs) => panic!("{ours:?}\n{theirs:?}\n{script}"),
    }
    script
}

const NO_NUMBER: &str = "gives no number";

/// Found by `any_diagram_and_its_script_give_the_same_run`: a script lost the sign.
#[test]
fn zero_keeps_its_sign() {
    same_as_script(&json!({
        "on_arrive": [{"do": "set", "what": "order.lines", "to": "0"}],
        "on_start": [{"do": "set", "what": "order.lines", "to": "- order.lines"}],
        "on_finish": [{
            "do": "if",
            "test": "1 // order.lines < 0",
            "yes": [{"do": "count", "name": "Below"}],
            "no": [{"do": "count", "name": "Above"}],
        }],
    }));
}

/// A diagram names the step that divides by 0. A script may put something else
/// in its place before the hook ends, because only then its order is read.
#[test]
fn a_diagram_stops_where_a_number_is_missing() {
    let set = |to: &str| json!({"do": "set", "what": "order.lines", "to": to});
    let logic = json!({"steps": {"on_finish": [set("0 / 0"), set("1")]}});
    let script = both_views(&logic).script.expect("nothing takes time");
    let why = run(&model(&logic)).expect_err("0 / 0");
    assert!(why.contains(NO_NUMBER), "{why}");
    run(&model(&json!({"script": script}))).expect("it is 1 in the end");
    // Without the second step, the script stops too.
    let logic = json!({"steps": {"on_finish": [set("0 / 0")]}});
    let script = both_views(&logic).script.expect("nothing takes time");
    run(&model(&json!({"script": script}))).expect_err("0 / 0");
}

/// "Send rush orders to the shortest queue, otherwise the nearest."
#[test]
fn rush_orders_take_the_shortest_queue_and_others_the_nearest() {
    let steps = json!({"on_finish": [{"do": "if", "test": "order.rush",
        "yes": [{"do": "send", "to": "\"shortest\""}],
        "no": [{"do": "send", "to": "\"nearest\""}]}]});
    let script = same_as_script(&steps);
    let expected = "-- After work is done\n\
        function on_finish(order)\n  if order.rush then\n    send_to(\"shortest\")\n  \
        else\n    send_to(\"nearest\")\n  end\nend\n";
    assert!(script.ends_with(expected), "{script}");
    let (_, report) = run(&model(&json!({"steps": steps}))).unwrap();
    let entered = |id: &str| report.blocks.iter().find(|b| b.id == id).unwrap().entered;
    // The third table is the nearest: it gets the 70% that are in no rush, and
    // hardly any others, because its line is the longest.
    let share = entered("three") as f64 / report.created as f64;
    assert!((0.65..0.9).contains(&share), "{share}");
    assert!(entered("one") > 0);
}

#[test]
fn everything_that_a_script_can_do_is_the_same_as_steps() {
    let script = same_as_script(&json!({
        "on_arrive": [
            {"do": "set", "what": "order.lines", "to": "math.floor(order.lines) + 1"},
            {"do": "set", "what": "order.gewicht_in_kg", "to": "order.lines * uniform(0.5, 2)"},
            {"do": "set", "what": "order[\"น้ำหนัก\"]", "to": "triangular(1, 2, 9) % 3"},
            {"do": "set", "what": "late", "to": "time_of_day() < hours(6) and order.type == \"Big\""},
            {"do": "if", "test": "late or math.random() < 0.1", "yes": [
                {"do": "set", "what": "order.rush", "to": "not order.rush"},
                {"do": "count", "name": "Turned \"around\""},
                {"do": "set", "what": "late", "to": "false"}]},
        ],
        "on_start": [
            {"do": "set", "what": "order.work_time",
             "to": "order.work_time / 2 + minutes(0.1) * order.lines + exponential(seconds(9))"},
            {"do": "record", "name": "Wait", "value": "order.age"},
        ],
        "on_finish": [
            {"do": "if", "test": "waiting_at(1) + 1 < waiting_at(2)", "yes": [{"do": "send", "to": "1"}],
             "no": [{"do": "if", "test": "distance_to(3) > 5 and order.number % 2 == 0",
                "yes": [{"do": "send", "to": "math.random(2, 3)"}],
                "no": [{"do": "print", "value": "order.age"}]}]},
        ],
    }));
    assert!(script.contains("local late = "), "{script}");
    assert!(script.contains("  elseif distance_to"), "{script}");
    assert!(script.contains("\n    late = false"), "{script}");
}

fn number() -> impl Strategy<Value = String> {
    let leaf = prop_oneof![
        (0u32..40).prop_map(|n| n.to_string()),
        (0u32..400).prop_map(|n| format!("{}", f64::from(n) / 16.0)),
        Just("order.age".to_owned()),
        Just("order.lines".to_owned()),
        Just("order.number".to_owned()),
        Just("order[\"น้ำหนัก\"]".to_owned()),
        Just("math.random()".to_owned()),
        Just("exponential(3)".to_owned()),
        Just("waiting_at(2)".to_owned()),
        Just("time_of_day()".to_owned()),
    ];
    leaf.prop_recursive(3, 12, 3, |inner| {
        let two = (inner.clone(), inner.clone());
        prop_oneof![
            (
                two.clone(),
                prop::sample::select(vec!["+", "-", "*", "%", "//", "/"])
            )
                .prop_map(|((a, b), op)| format!("{a} {op} {b}")),
            (two.clone(), prop::sample::select(vec!["+", "-", "*"]))
                .prop_map(|((a, b), op)| format!("({a} {op} {b})")),
            inner.clone().prop_map(|a| format!("- {a}")),
            (two, prop::sample::select(vec!["min", "max"]))
                .prop_map(|((a, b), f)| format!("math.{f}({a}, {b})")),
            (
                inner,
                prop::sample::select(vec!["floor", "ceil", "round", "abs", "sqrt"])
            )
                .prop_map(|(a, f)| format!("math.{f}({a})")),
        ]
    })
}

fn test() -> impl Strategy<Value = String> {
    let signs = vec!["<", "<=", ">", ">=", "==", "~="];
    let leaf = prop_oneof![
        Just("order.rush".to_owned()),
        Just("order.type ~= \"Small\"".to_owned()),
        (number(), number(), prop::sample::select(signs))
            .prop_map(|(a, b, sign)| format!("{a} {sign} {b}")),
    ];
    leaf.prop_recursive(2, 6, 2, |inner| {
        prop_oneof![
            (
                inner.clone(),
                inner.clone(),
                prop::sample::select(vec!["and", "or"])
            )
                .prop_map(|(a, b, op)| format!("{a} {op} {b}")),
            inner.prop_map(|a| format!("not ({a})")),
        ]
    })
}

fn steps(sends: bool) -> impl Strategy<Value = Value> {
    let set = |what: &'static str| {
        number().prop_map(move |to| json!({"do": "set", "what": what, "to": to}))
    };
    let send = prop::sample::select(vec!["1", "2", "\"shortest\"", "\"nearest\""]);
    let leaf = prop_oneof![
        set("order.lines"),
        set("order[\"น้ำหนัก\"]"),
        set("help"),
        test().prop_map(|to| json!({"do": "set", "what": "order.rush", "to": to})),
        number().prop_map(|value| json!({"do": "record", "name": "R", "value": value})),
        Just(json!({"do": "count", "name": "C"})),
        send.prop_map(move |to| if sends {
            json!({"do": "send", "to": to})
        } else {
            json!({"do": "count", "name": "D"})
        }),
    ];
    let one = leaf.prop_recursive(3, 12, 3, |inner| {
        let list = || prop::collection::vec(inner.clone(), 0..3);
        (test(), list(), list()).prop_map(|(test, yes, no)| {
            let mut step = json!({"do": "if", "test": test, "yes": yes, "no": no});
            if yes_and_no_are_empty(&step) {
                step["yes"] = json!([{"do": "count", "name": "Y"}]);
            }
            step
        })
    });
    prop::collection::vec(one, 0..4).prop_map(Value::from)
}

fn yes_and_no_are_empty(step: &Value) -> bool {
    step["yes"] == json!([]) && step["no"] == json!([])
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(150))]
    /// Whatever people draw, its script reads back as the same diagram, and both
    /// give the same day, to the last bit.
    #[test]
    fn any_diagram_and_its_script_give_the_same_run(
        (arrive, start, finish) in (steps(true), steps(false), steps(true))
    ) {
        let mut all = json!({});
        for (hook, steps) in [("on_arrive", arrive), ("on_start", start), ("on_finish", finish)] {
            if steps != json!([]) {
                all[hook] = steps;
            }
        }
        same_as_script(&all);
    }

    /// No text makes the reader fail in another way than with a message.
    #[test]
    fn any_text_gets_an_answer(text in "(order|\\.|rush|if|then|end|function|on_arrive|\\(|\\)|=|\"|[ -~]|\\n|é){0,40}") {
        let _ = both_views(&json!({"script": text}));
        let _ = problems(&json!({"steps": {"on_arrive": [{"do": "set", "what": text, "to": text}]}}));
    }
}

/// A queue whose steps take a packer, wait and give the packer back.
fn packing(time: &Value, wait: &str, in_steps: bool) -> Value {
    let mut model = model(&Value::Null);
    let blocks = &mut model["blocks"];
    blocks["crew"] = json!({"name": "Packers", "settings": {"kind": "resourcePool", "size": 3}});
    blocks["desk"] = if in_steps {
        json!({"name": "Desk", "settings": {"kind": "queue"}, "logic": {"steps": {"on_arrive": [
            {"do": "seize", "pool": "crew"},
            {"do": "wait", "time": wait},
            {"do": "release", "pool": "crew"}]}}})
    } else {
        json!({"name": "Desk", "settings": {"kind": "service", "pool": "crew", "time": time}})
    };
    blocks["in"]["settings"]["rushShare"] = 0.into();
    for id in ["one", "two", "three"] {
        blocks[id]["settings"] = json!({"kind": "queue"});
    }
    model["run"] = json!({"start": "08:00", "stop": "08:00"});
    model
}

#[test]
fn seize_wait_and_release_do_the_work_of_a_service() {
    let time = json!({"from": "constant", "value": {"value": 5.5, "unit": "min"}});
    let (hash, service) = run(&packing(&time, "", false)).unwrap();
    let (other, steps) = run(&packing(&time, "minutes(5.5)", true)).unwrap();
    assert!(service.left > 600, "{}", service.left);
    assert_ne!(hash, other, "other events, but the same results");
    assert_eq!(service.time_in_system, steps.time_in_system);
    assert_eq!((service.created, service.left), (steps.created, steps.left));
    assert_eq!(service.pools, steps.pools);
}

/// Erlang C: with 3 packers at 91.7% load, orders wait 18.8 minutes on average.
#[test]
fn a_flow_with_chance_matches_queueing_theory() {
    let (arrivals, mean, servers) = (1.0 / 2.0, 5.5, 3.0_f64);
    let load: f64 = arrivals * mean;
    let last = (load * load * load) / 6.0 / (1.0 - load / servers);
    let waits = last / (1.0 + load + load * load / 2.0 + last);
    let expected = (waits / (servers / mean - arrivals) + mean) * 60.0;
    let mut model = packing(&Value::Null, "exponential(minutes(5.5))", true);
    // Links take time as well: 5 m, 10 m and 1 m at 1.2 m/s.
    let walk = 16.0 / 1.2;
    model["connections"]["l2"]["distance"] = model["connections"]["l4"]["distance"].clone();
    model["connections"]["l3"]["distance"] = model["connections"]["l4"]["distance"].clone();
    let program = compile_text(&model.to_string(), LAYOUT).program.unwrap();
    let mut program = program;
    program.length = sim_core::time::SimTime::from_seconds(86400.0 * 400.0).unwrap();
    // Side by side, because each of them takes seconds.
    let means: Vec<f64> = std::thread::scope(|scope| {
        let all: Vec<_> = (0..10)
            .map(|replication| {
                let program = program.clone();
                scope.spawn(move || {
                    let mut run = Simulation::new(program, RunKey { replication, ..KEY });
                    run.run_to_end().unwrap();
                    run.report().time_in_system.mean().unwrap() - walk
                })
            })
            .collect();
        all.into_iter().map(|it| it.join().unwrap()).collect()
    });
    let mean = means.iter().sum::<f64>() / 10.0;
    let spread = means.iter().map(|m| (m - mean) * (m - mean)).sum::<f64>() / 9.0;
    let error = (spread / 10.0).sqrt();
    assert!(
        (mean - expected).abs() < 4.0 * error,
        "{mean} ± {error}, not {expected}"
    );
    assert!(error < expected * 0.02);
}

#[test]
fn problems_name_the_step_or_the_line() {
    let step = |step: Value| json!({"steps": {"on_finish": [{"do": "count", "name": "A"}, step]}});
    let set = |what: &str, to: &str| step(json!({"do": "set", "what": what, "to": to}));
    let cases = [
        (set("order.size", "1"), "There is no order.size"),
        (set("order.age", "1"), "can be read but not changed"),
        (
            set("order.lines", "true"),
            "This must be a number, but it is yes or no",
        ),
        (set("order.lines", ""), "Enter a value"),
        (set("order.lines", "1 +"), "Expected a value"),
        (set("order.lines", "2 ^ 3"), "Multiply instead"),
        (set("order.work_time", "1"), "only known before work starts"),
        (set("order.lines", "foo"), "foo is not known here"),
        (set("order.lines", "waiting_at(4)"), "There is no exit 4"),
        (
            step(json!({"do": "send", "to": "4"})),
            "This object has 3 links",
        ),
        (
            step(json!({"do": "wait", "time": "1"})),
            "No time can pass here",
        ),
        (
            step(json!({"do": "release", "pool": null})),
            "Choose a Resource pool",
        ),
        (step(json!({"do": "count", "name": " "})), "Enter a name"),
        (
            step(
                json!({"do": "if", "test": "order.type == \"X\"", "yes": [{"do": "count", "name": "A"}]}),
            ),
            "There is no type",
        ),
        (
            json!({"script": "\nfunction on_finish(order)\n order.size = 1 end"}),
            "There is no order.size",
        ),
        (
            json!({"script": "\n\nfunction on_leave(order) end"}),
            "This object has no on_leave",
        ),
        (
            json!({"script": "\n\nx = 1"}),
            "Only order can be changed here",
        ),
        (
            json!({"script": "\nfunction on_finish(order)\n if order.rush the end end"}),
            "Expected 'then'",
        ),
    ];
    for (logic, text) in cases {
        let found = problems(&logic);
        let problem = found.iter().find(|d| d.message.contains(text));
        let problem = problem.unwrap_or_else(|| panic!("{text}: {found:?}"));
        assert_eq!(problem.severity, Severity::Error);
        assert_eq!(problem.element.as_deref(), Some("desk"));
        assert_eq!(problem.setting.as_deref(), Some("logic"));
        let line = if logic.get("steps").is_some() { 2 } else { 3 };
        assert_eq!(problem.line, Some(line), "{text}");
    }
}

#[test]
fn errors_during_a_run_name_the_place_too() {
    let body = "local n = 0\nfunction on_finish(order)\n  n = n + 1\n  if n == 50 then\n    send_to(n)\n  end\nend";
    for (logic, text, line) in [
        (json!({"script": body}), "There is no exit 50", None),
        (
            json!({"script": "function on_start(order)\n  local x = {}\n  order.lines = x.y + 1\nend"}),
            "arithmetic",
            Some(3),
        ),
        (
            json!({"script": "function on_start(order)\n  while true do end\nend"}),
            "ran for too long",
            Some(2),
        ),
        (
            json!({"steps": {"on_start": [{"do": "set", "what": "order.lines", "to": "1 / 0"}]}}),
            "gives no number",
            Some(1),
        ),
        (
            json!({"steps": {"on_start": [{"do": "count", "name": "A"}, {"do": "set", "what": "order.work_time", "to": "0 - 1"}]}}),
            "0 or more",
            Some(2),
        ),
    ] {
        let program = compile_text(&model(&logic).to_string(), LAYOUT)
            .program
            .unwrap();
        let error = Simulation::new(program, KEY).run_to_end().unwrap_err();
        assert!(error.message.contains(text), "{error}");
        assert_eq!(error.elements, ["desk"]);
        assert_eq!(error.line, line, "{error}");
    }
}

#[test]
fn a_script_that_does_more_stays_a_script() {
    for (body, why) in [
        (
            "for i = 1, 3 do count(\"A\") end",
            "Line 2: \"for\" has no step",
        ),
        ("local t = {}", "Line 2: \"{\" has no meaning here"),
        ("order.lines = order.lines and 1 or 2", "must be yes or no"),
        ("print(\"a\" .. \"b\")", "cannot join texts"),
        ("count(\"A\", 1)", "count has no step"),
        ("return", "\"return\" has no step"),
    ] {
        let script = format!("function on_start(order)\n  {body}\nend");
        let found = both_views(&json!({"script": script}));
        assert_eq!(found.problems, [], "{body}");
        assert_eq!(found.steps, None);
        let given = found.why.unwrap();
        assert!(given.contains(why), "{body}: {given}");
    }
    let found = both_views(
        &json!({"script": "-- Mine\nfunction on_start(order)\n  order.lines += 2\nend"}),
    );
    assert!(found.has_comments);
    let steps = serde_json::to_value(found.steps).unwrap();
    assert_eq!(steps["on_start"][0]["to"], "order.lines + 2");
}

#[test]
fn attributes_have_names_that_formulas_can_use() {
    let mut model = model(&Value::Null);
    for (id, name) in [
        ("b1", "lines"),
        ("b2", "Age"),
        ("b3", "2nd check"),
        ("b4", "end"),
        ("b5", "lines"),
    ] {
        model["attributes"][id] = json!({"name": name, "measures": "number"});
    }
    let model = load_model(&model.to_string()).unwrap();
    let cases: Value = serde_json::from_str(include_str!("../fixtures/names.json")).unwrap();
    for case in cases.as_array().unwrap() {
        let mut model = model.clone();
        let attribute = model.attributes.values().next().unwrap().clone();
        let names = case["names"].as_array().unwrap().iter().enumerate();
        model.attributes = names
            .map(|(i, name)| {
                let mut one = attribute.clone();
                one.name = name.as_str().unwrap().into();
                (format!("x{i}"), one)
            })
            .collect();
        assert_eq!(json!(keys(&model)), case["keys"]);
    }
    assert_eq!(
        keys(&model),
        [
            "lines",
            "gewicht_in_kg",
            "น้ำหนัก",
            "lines 2",
            "Age",
            "2nd check",
            "end",
            "lines 3"
        ]
    );
}
