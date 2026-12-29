//! Functions of a model: a diagram or a script that others use gives the same
//! run in every combination.

use super::*;
use sim_compiler::logic::describe_function;
use sim_core::program::Program;
use sim_schema::model::SharedFunction;

fn function(name: &str, inputs: &[&str], logic: &Value) -> Value {
    json!({"name": name, "inputs": inputs, "logic": logic})
}

fn with(logic: &Value, functions: &Value) -> Value {
    let mut model = model(logic);
    model["functions"] = functions.clone();
    model
}

fn describe_one(model: &Value, id: &str) -> Description<Vec<sim_schema::model::LogicStep>> {
    let document = load_model(&model.to_string()).unwrap();
    let function: SharedFunction = document.functions[id].clone();
    describe_function(&document, id, &function)
}

/// Every diagram of the model as the script that it becomes.
fn as_scripts(model: &Value, of_desk: bool, of_functions: bool) -> Value {
    let mut next = model.clone();
    if of_desk {
        let document = load_model(&model.to_string()).unwrap();
        let logic = document.blocks["desk"].logic.clone().unwrap();
        let there = describe(&document, "desk", &logic).unwrap();
        assert_eq!(there.problems, [], "{there:?}");
        let script = there.script.expect("nothing takes time");
        let back = serde_json::from_value(json!({"script": script})).unwrap();
        let back = describe(&document, "desk", &back).unwrap();
        assert_eq!((back.why, back.steps), (None, there.steps), "{script}");
        next["blocks"]["desk"]["logic"] = json!({"script": script});
    }
    if of_functions {
        for id in model["functions"].as_object().unwrap().keys() {
            let there = describe_one(model, id);
            assert_eq!(there.problems, [], "{there:?}");
            let script = there.script.expect("functions take no time");
            next["functions"][id]["logic"] = json!({"script": script});
            let back = describe_one(&next, id);
            assert_eq!((back.why, back.steps), (None, there.steps), "{script}");
            assert_eq!(back.problems, [], "{script}");
        }
    }
    next
}

/// The hash, after checking that diagrams and scripts do the same.
#[track_caller]
fn same_in_every_form(model: &Value) -> Option<(u64, Report)> {
    let all: Vec<_> = [(false, false), (true, false), (false, true), (true, true)]
        .into_iter()
        .map(|(desk, functions)| run(&as_scripts(model, desk, functions)))
        .collect();
    let mut good = all.iter().flatten();
    let first = good.next()?;
    for other in good {
        assert_eq!(first, other, "{model:#}");
    }
    for why in all.iter().filter_map(|it| it.as_ref().err()) {
        // See `a_diagram_stops_where_a_number_is_missing`.
        assert!(why.contains(NO_NUMBER), "{why}\n{model:#}");
    }
    Some(first.clone())
}

fn walk() -> Value {
    json!({
        "f1": function("walk_time", &["lines", "pace"], &json!({"steps": [
            {"do": "if", "test": "entity.high_priority", "yes": [{"do": "set", "what": "pace", "to": "pace * 2"}]},
            {"do": "if", "test": "lines > 10",
                "yes": [{"do": "count", "name": "Long walk"}, {"do": "give", "value": "10 * pace"}],
                "no": [{"do": "give", "value": "lines * pace"}]},
        ]})),
        "f2": function("note", &[], &json!({"steps": [
            {"do": "record", "name": "Walk", "value": "walk_time(entity.lines, 2)"},
        ]})),
    })
}

/// The first two lines of a function stand for themselves, so a wrong number of
/// lines would show here.
#[test]
fn a_function_does_what_its_steps_do_in_place() {
    let used = json!({"steps": {
        "on_arrive": [{"do": "call", "function": "note"}],
        "on_start": [{"do": "set", "what": "entity.work_time",
            "to": "1 + walk_time(entity.lines, 3) * 2"}],
    }});
    let (hash, report) = same_in_every_form(&with(&used, &walk())).unwrap();
    // By hand: the same steps where the functions stand.
    let on = |pace: u32, to: Value| {
        let pace = json!([{"do": "set", "what": "pace", "to": pace.to_string()},
            {"do": "if", "test": "entity.high_priority", "yes": [{"do": "set", "what": "pace", "to": "pace * 2"}]}]);
        let mut steps = pace.as_array().unwrap().clone();
        let last = |lines: &str| {
            let mut to = to.clone();
            for value in to.as_object_mut().unwrap().values_mut() {
                *value = value.as_str().unwrap().replace("LINES", lines).into();
            }
            to
        };
        steps.push(json!({"do": "if", "test": "entity.lines > 10",
            "yes": [{"do": "count", "name": "Long walk"}, last("10")], "no": [last("entity.lines")]}));
        Value::from(steps)
    };
    let by_hand = json!({"steps": {
        "on_arrive": on(2, json!({"do": "record", "name": "Walk", "value": "LINES * pace"})),
        "on_start": on(3, json!({"do": "set", "what": "entity.work_time", "to": "1 + LINES * pace * 2"})),
    }});
    assert_eq!(run(&model(&by_hand)).unwrap(), (hash, report.clone()));
    let desk = report.blocks.iter().find(|it| it.id == "desk").unwrap();
    let names: Vec<_> = desk.tallies.iter().map(|it| it.name.as_str()).collect();
    assert_eq!(names, ["Long walk", "Walk"]);
    assert!(desk.tallies[0].count > 100);
}

#[test]
fn a_script_can_do_more_than_a_diagram_and_still_serve_one() {
    let functions = json!({
        "f1": function("digits", &["n"], &json!({"script":
            "  if n < 10 then return 1 end\n  return 1 + digits(n // 10)\n"})),
        "f2": function("speak", &["n"], &json!({"script":
            "  for i = 1, n do count(\"Loud\") end\n  entity.high_priority = true"})),
    });
    let used = json!({"steps": {
        "on_arrive": [{"do": "call", "function": "speak", "values": ["digits(entity.number)"]}],
    }});
    let model = with(&used, &functions);
    let one = describe_one(&model, "f1");
    assert_eq!((one.problems, one.steps), (vec![], None));
    assert!(one.why.unwrap().contains("digits uses itself"));
    let (_, report) = run(&model).unwrap();
    let (_, other) = run(&as_scripts(&model, true, false)).unwrap();
    assert_eq!(report, other);
    let desk = report.blocks.iter().find(|it| it.id == "desk").unwrap();
    let n = desk.entered;
    assert!((100..1000).contains(&n), "{n}");
    // 9 orders with one digit, 90 with two, and the others with three.
    assert_eq!(desk.tallies[0].count, 9 + 90 * 2 + (n - 99) * 3);
}

/// Where a mistake is, and what it says.
#[test]
fn problems_of_functions_name_the_function() {
    let steps = |steps: Value| json!({"steps": steps});
    let give = |value: &str| json!({"do": "give", "value": value});
    let count = json!({"do": "count", "name": "A"});
    let ask = |yes: Value, no: Value| json!({"do": "if", "test": "entity.high_priority", "yes": yes, "no": no});
    let cases = [
        (
            function("", &[], &steps(json!([]))),
            "name",
            None,
            "needs a name",
        ),
        (
            function("walk time", &[], &steps(json!([]))),
            "name",
            None,
            "cannot be the name",
        ),
        (
            function("print", &[], &steps(json!([]))),
            "name",
            None,
            "already means",
        ),
        (
            function("table", &[], &steps(json!([]))),
            "name",
            None,
            "already means",
        ),
        (
            function("on_start", &[], &steps(json!([]))),
            "name",
            None,
            "already means",
        ),
        (
            function("other", &[], &steps(json!([]))),
            "name",
            None,
            "two functions",
        ),
        (
            function("one", &["a", "a"], &steps(json!([]))),
            "inputs",
            None,
            "two arguments",
        ),
        (
            function("one", &["other"], &steps(json!([]))),
            "inputs",
            None,
            "already means",
        ),
        (
            function("one", &["1"], &steps(json!([]))),
            "inputs",
            None,
            "name of an argument",
        ),
        (
            function("one", &[], &steps(json!([count, give("b + 1")]))),
            "logic",
            Some(2),
            "b is not known",
        ),
        (
            function("one", &[], &steps(json!([give("1"), count]))),
            "logic",
            Some(2),
            "never runs",
        ),
        (
            function(
                "one",
                &[],
                &steps(json!([ask(json!([give("1")]), json!([]))])),
            ),
            "logic",
            None,
            "no value is given back",
        ),
        (
            function(
                "one",
                &[],
                &steps(json!([ask(json!([give("1")]), json!([give("true")]))])),
            ),
            "logic",
            Some(3),
            "gives a number back at another place, and yes or no here",
        ),
        (
            function("one", &[], &steps(json!([{"do": "wait", "time": "1"}]))),
            "logic",
            Some(1),
            "takes no time",
        ),
        (
            function(
                "one",
                &[],
                &steps(json!([{"do": "call", "function": "two"}])),
            ),
            "logic",
            Some(1),
            "There is no function two",
        ),
        (
            function(
                "one",
                &[],
                &steps(json!([{"do": "call", "function": "one"}])),
            ),
            "logic",
            Some(1),
            "uses itself",
        ),
        (
            function(
                "one",
                &["a"],
                &steps(json!([{"do": "call", "function": "one"}])),
            ),
            "logic",
            Some(1),
            "uses itself",
        ),
        (
            function("one", &[], &json!({"script": "local a = 1\nlocal b = = 2"})),
            "logic",
            Some(2),
            "Expected identifier",
        ),
        (
            function("one", &[], &json!({"script": "\n\nentity.size = 1"})),
            "logic",
            Some(3),
            "There is no entity.size",
        ),
        (
            function(
                "one",
                &[],
                &json!({"script": "if entity.high_priority then"}),
            ),
            "logic",
            Some(2),
            "Expected",
        ),
    ];
    let other = function(
        "other",
        &["n"],
        &json!({"steps": [{"do": "give", "value": "n"}]}),
    );
    for (function, setting, line, text) in cases {
        let functions = json!({"f1": function, "f2": other});
        let found = compile_text(&with(&Value::Null, &functions).to_string(), LAYOUT);
        assert!(found.program.is_none(), "{text}");
        let problem = found.diagnostics.iter().find(|d| d.message.contains(text));
        let problem = problem.unwrap_or_else(|| panic!("{text}: {:?}", found.diagnostics));
        assert_eq!(problem.element.as_deref(), Some("f1"), "{text}");
        assert_eq!(problem.setting.as_deref(), Some(setting), "{text}");
        assert_eq!(problem.line, line, "{text}");
    }
}

#[test]
fn whoever_uses_a_function_wrongly_hears_about_it() {
    let functions = json!({
        "f1": function("plain", &["n"], &json!({"steps": [{"do": "give", "value": "n"}]})),
        "f2": function("quiet", &[], &json!({"steps": [{"do": "count", "name": "A"}]})),
        "f3": function("far", &[], &json!({"steps": [
            {"do": "count", "name": "A"}, {"do": "send", "to": "4"}]})),
        "f4": function("work", &[], &json!({"steps": [{"do": "give", "value": "entity.work_time"}]})),
    });
    let set = |to: &str| json!({"do": "set", "what": "entity.lines", "to": to});
    for (step, text) in [
        (set("plain()"), "plain takes 1 value: n"),
        (set("quiet(1)"), "quiet takes no values. Write quiet()"),
        (set("plain(entity.high_priority)"), "This must be a number"),
        (set("quiet()"), "gives no value back"),
        (
            set("work()"),
            "work, step 1: entity.work_time is only known before work starts",
        ),
        (
            json!({"do": "call", "function": "far"}),
            "far, step 2: There is no exit 4",
        ),
        (json!({"do": "call", "function": ""}), "Choose a function"),
        (
            json!({"do": "call", "function": "gone"}),
            "There is no function gone",
        ),
        (json!({"do": "give", "value": "1"}), "Only a function"),
        (
            json!({"do": "set", "what": "plain", "to": "1"}),
            "plain already means",
        ),
    ] {
        let used = json!({"steps": {"on_finish": [{"do": "count", "name": "A"}, step]}});
        let found = compile_text(&with(&used, &functions).to_string(), LAYOUT).diagnostics;
        assert_eq!(found.len(), 1, "{text}: {found:?}");
        assert!(found[0].message.contains(text), "{text}: {found:?}");
        assert_eq!(
            (found[0].element.as_deref(), found[0].line),
            (Some("desk"), Some(2))
        );
    }
}

/// Each uses the next one twice, so the steps would double 40 times.
#[test]
fn functions_that_grow_without_end_are_refused() {
    let mut functions = json!({});
    for i in 0..40 {
        let next = json!({"do": "call", "function": format!("f{}", i + 1)});
        let body = if i == 39 {
            json!([])
        } else {
            json!([next, next])
        };
        functions[format!("x{i}")] = function(&format!("f{i}"), &[], &json!({"steps": body}));
    }
    let used = json!({"steps": {"on_finish": [{"do": "call", "function": "f0"}]}});
    let found = compile_text(&with(&used, &functions).to_string(), LAYOUT);
    assert!(found.program.is_none());
    let is_ours = |d: &Diagnostic| d.element.as_deref() == Some("desk");
    let ours = found.diagnostics.iter().find(|d| is_ours(d)).unwrap();
    assert!(ours.message.contains("Too many functions"), "{ours:?}");
}

#[test]
fn errors_in_a_function_name_it() {
    let program = |logic: &Value, functions: &Value| -> Program {
        let compiled = compile_text(&with(logic, functions).to_string(), LAYOUT);
        compiled
            .program
            .unwrap_or_else(|| panic!("{:?}", compiled.diagnostics))
    };
    let steps = json!([{"do": "give", "value": "uniform(9, n)"}]);
    let script = "local a = {}\nlocal b = a.b + n\nreturn b";
    let of = |logic: Value| json!({"f": function("draw", &["n"], &logic)});
    let set = json!({"do": "set", "what": "entity.lines", "to": "draw(1)"});
    let diagram = json!({"steps": {"on_start": [{"do": "count", "name": "A"}, set]}});
    let code = json!({"script": "function on_start(entity)\n  entity.lines = draw(1)\nend"});
    let endless = "while true do end";
    let nothing = "count(\"A\")";
    for (logic, functions, line, text) in [
        (
            &diagram,
            of(json!({"steps": steps})),
            Some(2),
            "draw: uniform needs the lowest",
        ),
        (
            &diagram,
            of(json!({"script": script})),
            Some(2),
            "draw, line 2: Attempt to",
        ),
        (
            &diagram,
            of(json!({"script": endless})),
            Some(2),
            "draw, line 1: The script ran for too long",
        ),
        (
            &diagram,
            of(json!({"script": nothing})),
            Some(2),
            "draw gives no number back",
        ),
        (
            &code,
            of(json!({"script": script})),
            None,
            "draw, line 2: Attempt to",
        ),
        (
            &code,
            of(json!({"script": endless})),
            None,
            "draw, line 1: The script ran for too long",
        ),
        (
            &code,
            of(json!({"script": nothing})),
            None,
            "entity.lines must be a number",
        ),
    ] {
        let mut run = Simulation::new(program(logic, &functions), KEY);
        let error = run.run_to_end().unwrap_err();
        assert!(error.message.starts_with(text), "{text}: {error}");
        assert_eq!(error.elements, ["desk"]);
        assert_eq!(error.line, line, "{text}");
    }
}

/// A clock that counts how often somebody looks, so the numbers are known.
#[test]
fn the_time_of_logic_is_measured_without_changing_the_run() {
    let logic = json!({"steps": {
        "on_arrive": [{"do": "count", "name": "A"}],
        "on_finish": [{"do": "call", "function": "note"}],
    }});
    let model = with(&logic, &walk());
    let (hash, report) = run(&model).unwrap();
    let program = compile_text(&model.to_string(), LAYOUT).program.unwrap();
    let mut run = Simulation::new(program, KEY);
    let looks = std::cell::Cell::new(0.0);
    run.measure_logic(Box::new(move || {
        looks.set(looks.get() + 1.0);
        looks.get()
    }));
    run.run_to_end().unwrap();
    assert_eq!((run.trace_hash(), run.report()), (hash, report.clone()));
    let desk = report.blocks.iter().find(|it| it.id == "desk").unwrap();
    let times = run.logic_times();
    let hooks: Vec<_> = times.iter().map(|it| it.hook.name()).collect();
    assert_eq!(hooks, ["on_arrive", "on_finish"]);
    assert_eq!(times[0].runs, desk.entered);
    for it in times {
        // From one look to the next is 1.
        assert_eq!(it.time.to_bits(), (it.runs as f64).to_bits());
    }
}

/// Random steps for a function: `one` uses its inputs and `two`.
fn functions() -> impl Strategy<Value = Value> {
    let result = (number(), number(), test());
    (steps(false), steps(false), result).prop_map(|(one, two, (a, b, test))| {
        let mut body = one.as_array().unwrap().clone();
        body.push(json!({"do": "if", "test": test,
            "yes": [{"do": "give", "value": a}], "no": [{"do": "give", "value": b}]}));
        let body = Value::from(body).to_string();
        let body = (body.replace("entity.number", "first"))
            .replace("entity.age", "second")
            .replace("\"help\"", "\"first\"");
        json!({
            "f1": function("one", &["first", "second"], &json!({"steps": uses_two(&body)})),
            "f2": function("two", &["it"], &json!({"steps":
                serde_json::from_str::<Value>(&two.to_string().replace("entity.age", "it")).unwrap()})),
        })
    })
}

fn uses_two(steps: &str) -> Value {
    let call = json!({"do": "call", "function": "two", "values": ["entity.lines + 1"]}).to_string();
    let count = json!({"do": "count", "name": "C"}).to_string();
    serde_json::from_str(&steps.replace(&count, &call)).unwrap()
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(100))]
    #[test]
    fn any_functions_give_the_same_run_in_every_form(
        (arrive, finish, functions) in (steps(false), steps(true), functions())
    ) {
        let mut all = json!({"on_finish": [{"do": "record", "name": "R", "value": "one(1, 2)"}]});
        for (hook, steps) in [("on_arrive", arrive), ("on_start", finish)] {
            if steps != json!([]) {
                let steps = steps.to_string().replace("time_of_day()", "one(entity.lines, 2)");
                all[hook] = uses_two(&steps);
            }
        }
        same_in_every_form(&with(&json!({"steps": all}), &functions));
    }
}
