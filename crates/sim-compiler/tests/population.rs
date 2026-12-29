//! Populations of agents, with their states, steps and functions.

use serde_json::{Value, json};
use sim_compiler::logic::{Part, Parts, describe, describe_part};
use sim_compiler::{Compiled, compile_text};
use sim_core::engine::{Report, RunKey, Simulation};
use sim_core::program::{Contacts, Kind, Placed, Population, Sampler, Space};
use sim_schema::diagnostics::Severity;
use sim_schema::load::load_model;
use sim_schema::model::FunctionLogic;

/// People who tell each other something, and forget it. `more` changes the model.
fn town(more: impl Fn(&mut Value)) -> Value {
    let minutes = |n: f64| json!({"from": "constant", "value": {"value": n, "unit": "min"}});
    let mut model = json!({
        "schemaVersion": 1,
        "name": "Town",
        "entityTypes": {
            "person": { "name": "Person", "color": "#0a7", "start": "new", "states": {
                "new": { "name": "New", "arrows": [
                    { "to": "knows", "when": { "kind": "message", "text": "news" } },
                ] },
                "knows": { "name": "Knows", "arrows": [
                    { "to": "knows", "stay": true, "when": { "kind": "chance", "hourly": "30" },
                        "steps": { "steps": [{ "do": "message", "text": "news", "to": "contact" }] } },
                    { "to": "new", "when": { "kind": "after", "time": minutes(5.0) } },
                ] },
            } },
            "car": { "name": "Car", "color": "#a07", "start": "red", "states": { "red": { "name": "Red" } } },
        },
        "blocks": {
            "town": { "name": "Town", "settings": {
                "kind": "population", "entityType": "person", "count": 50, "others": 3, "otherState": "knows",
            } },
        },
        "connections": {},
    });
    more(&mut model);
    model
}

fn compile(model: &Value) -> Compiled {
    let layout = json!({ "schemaVersion": 1, "blocks": {}, "connections": {} });
    compile_text(&model.to_string(), &layout.to_string())
}

fn set(model: &mut Value, given: &Value) {
    let settings = model["blocks"]["town"]["settings"].as_object_mut().unwrap();
    settings.extend(given.as_object().unwrap().clone());
}

fn population(given: &Value) -> Population {
    let compiled = compile(&town(|model| set(model, given)));
    assert_eq!(compiled.diagnostics, []);
    match compiled.program.unwrap().blocks[0].kind {
        Kind::Population(it) => it,
        _ => panic!("it is the only block"),
    }
}

/// Where each problem is, and what it says.
fn problems(model: &Value, severity: Severity) -> Vec<(String, String, String)> {
    let of = |it: &Option<String>| it.clone().unwrap_or_default();
    let all = compile(model).diagnostics.into_iter();
    all.filter(|it| it.severity == severity)
        .map(|it| (of(&it.element), of(&it.setting), it.message))
        .collect()
}

/// The only error.
fn error(model: &Value) -> (String, String, String) {
    let all = problems(model, Severity::Error);
    let [one] = &all[..] else { panic!("{all:?}") };
    one.clone()
}

fn run(model: &Value) -> (u64, Report) {
    let compiled = compile(model);
    let program = compiled
        .program
        .unwrap_or_else(|| panic!("{:?}", compiled.diagnostics));
    let key = RunKey {
        seed: 1,
        replication: 0,
    };
    let mut simulation = Simulation::new(program, key);
    simulation.run_to_end().unwrap();
    (simulation.trace_hash(), simulation.report())
}

#[test]
fn everything_arrives_in_the_program() {
    let found = population(&json!({
        "width": { "value": 0.2, "unit": "km" }, "length": { "value": 80, "unit": "m" }, "placed": "circle",
        "contacts": "smallWorld", "links": 6, "rewired": 25,
        "moves": "wander", "speed": { "value": 3.6, "unit": "km/h" },
        "every": { "from": "constant", "value": { "value": 1, "unit": "min" } }, "turns": "shuffled",
    }));
    // The states of cars come first, because "car" comes before "person".
    assert_eq!((found.of, found.count, found.others), (1, 50, Some((3, 1))));
    let area = Space::Area {
        width: 200.0,
        length: 80.0,
        placed: Placed::Circle,
    };
    assert_eq!(found.space, area);
    let contacts = Contacts::Ring {
        links: 6,
        rewired: 0.25,
    };
    assert_eq!((found.contacts, found.speed), (contacts, 1.0));
    assert_eq!(found.wander, Some(Sampler::Constant(0.0)));
    assert_eq!(found.every, Some(Sampler::Constant(60.0)));
    assert!(found.shuffled);

    let found = population(&json!({
        "space": "grid", "columns": 9, "rows": 7, "around": "four",
        // It has no meaning in a grid.
        "width": { "value": 0, "unit": "m" },
    }));
    let grid = Space::Grid {
        columns: 9,
        rows: 7,
        cell: 1.0,
    };
    let near = Contacts::Near {
        reach: 0.0,
        corners: false,
    };
    assert_eq!((found.space, found.contacts), (grid, near));
    assert_eq!((found.wander, found.every), (None, None));
}

#[test]
fn news_spreads() {
    let model = town(|model| set(model, &json!({ "contacts": "everyone" })));
    let (_, report) = run(&model);
    let knows = report.states.iter().find(|it| it.id == "knows").unwrap();
    assert!(knows.entered > 100, "{knows:?}");
    // It stays with everybody for exactly 5 minutes.
    assert_eq!(knows.time.mean(), Some(300.0));
    assert_eq!(report.created, 50);
}

#[test]
fn mistakes_name_their_place() {
    let metres = |value: f64| json!({ "value": value, "unit": "m" });
    let cases = [
        (
            json!({ "entityType": null, "others": null }),
            "entityType",
            "Choose the type",
        ),
        (
            json!({ "entityType": "gone", "others": null }),
            "entityType",
            "no longer exists",
        ),
        (
            json!({ "count": 2_000_000 }),
            "count",
            "at most 1,000,000 agents",
        ),
        (json!({ "others": 51 }), "others", "only 50 agents"),
        (
            json!({ "otherState": null }),
            "otherState",
            "Choose a state",
        ),
        (
            json!({ "otherState": "red" }),
            "otherState",
            "not a state of Person",
        ),
        (json!({ "width": metres(0.0) }), "width", "more than 0"),
        (json!({ "reach": metres(0.0) }), "reach", "more than 0"),
        (json!({ "speed": metres(1.0) }), "speed", "speed"),
        (
            json!({ "space": "grid", "columns": 7, "rows": 7 }),
            "count",
            "only 49 fit",
        ),
        (json!({ "space": "grid", "rows": 0 }), "rows", "at least 1"),
        (
            json!({ "space": "grid", "rows": 1_000_000 }),
            "columns",
            "at most 4,000,000 cells",
        ),
        (
            json!({ "contacts": "random", "links": 50 }),
            "links",
            "only 49 other agents",
        ),
        (
            json!({ "contacts": "random", "links": 200, "count": 100_000 }),
            "links",
            "at most 100",
        ),
        (
            json!({ "contacts": "ring", "links": 3 }),
            "links",
            "must be even",
        ),
        (
            json!({ "contacts": "smallWorld", "rewired": 101 }),
            "rewired",
            "percentage",
        ),
        (
            json!({ "every": { "from": "constant", "value": { "value": 0, "unit": "s" } } }),
            "every",
            "more than 0",
        ),
    ];
    for (given, setting, message) in cases {
        let (element, at, found) = error(&town(|model| set(model, &given)));
        assert_eq!(
            (element.as_str(), at.as_str()),
            ("town", setting),
            "{found}"
        );
        assert!(found.contains(message), "{found}");
    }
    let many = town(|model| set(model, &json!({ "count": 200_000 })));
    let warnings = problems(&many, Severity::Warning);
    assert_eq!(warnings.len(), 1);
    assert!(warnings[0].2.contains("200,000 agents"), "{warnings:?}");

    let off = town(|model| model["blocks"]["town"]["off"] = json!(true));
    let (.., message) = error(&off);
    assert!(message.contains("Population is turned off"), "{message}");
    let states = "/entityTypes/person/states";
    let stray = town(|model| {
        *model
            .pointer_mut(&format!("{states}/knows/arrows/0/to"))
            .unwrap() = json!("new");
    });
    let (element, setting, message) = error(&stray);
    assert_eq!(
        (element.as_str(), setting.as_str()),
        ("knows", "arrows.0.to")
    );
    assert!(message.contains("own state can stay"), "{message}");
}

/// Nobody comes into a state whose only arrow begins there.
#[test]
fn a_state_that_nobody_reaches_brings_a_warning() {
    let lonely = town(|model| {
        set(model, &json!({ "others": null }));
        let states = &mut model["entityTypes"]["person"]["states"];
        states["new"]["arrows"] = json!([]);
    });
    let warnings = problems(&lonely, Severity::Warning);
    let about: Vec<_> = warnings
        .iter()
        .filter(|it| it.2.contains("No arrow leads"))
        .collect();
    assert_eq!(about.len(), 1, "{warnings:?}");
    let begins = town(|model| {
        let states = &mut model["entityTypes"]["person"]["states"];
        states["new"]["arrows"] = json!([]);
        states["knows"]["arrows"][0]["steps"] = json!({ "steps": [] });
    });
    assert_eq!(problems(&begins, Severity::Warning), []);
}

/// What only agents can do is refused where there are none, and what changes by
/// itself where nobody looks again.
#[test]
fn others_matter_only_to_agents() {
    let test = |formula: &str| {
        let formula = formula.to_owned();
        town(move |model| {
            let arrow = json!({ "to": "knows", "when": { "kind": "test" }, "test": formula });
            let arrows = &mut model["entityTypes"]["person"]["states"]["new"]["arrows"];
            arrows.as_array_mut().unwrap().push(arrow);
        })
    };
    let every = json!({ "every": { "from": "constant", "value": { "value": 1, "unit": "s" } } });
    for (formula, message) in [
        (
            "contacts_in(\"Knows\") > 1",
            "Choose in the Population how often all act",
        ),
        ("agents() > 1", "Choose in the Population how often all act"),
        ("order.age > 60", "as time goes by"),
        ("math.random() < 0.5", "nothing looks at it again"),
    ] {
        let mut model = test(formula);
        let (element, setting, found) = error(&model);
        assert_eq!(
            (element.as_str(), setting.as_str()),
            ("new", "arrows.1.test")
        );
        assert!(found.contains(message), "{found}");
        set(&mut model, &every);
        assert_eq!(problems(&model, Severity::Error), [], "{formula}");
    }
    for (formula, message) in [
        ("contacts_in(\"Gone\") > 1", "There is no state \"Gone\""),
        ("contacts_in() > 1", "needs the name of a state"),
        ("contacts(2) > 1", "takes no values"),
    ] {
        let mut model = test(formula);
        set(&mut model, &every);
        let (.., found) = error(&model);
        assert!(found.contains(message), "{found}");
    }

    // The same type without a population.
    let nobody = town(|model| {
        set(model, &json!({ "entityType": "car", "others": null }));
        let arrow = json!({ "to": "new", "when": { "kind": "arrives" } });
        let arrows = &mut model["entityTypes"]["person"]["states"]["new"]["arrows"];
        arrows.as_array_mut().unwrap().push(arrow);
    });
    let all = problems(&nobody, Severity::Error);
    let found: Vec<_> = all
        .iter()
        .map(|it| (it.0.as_str(), it.1.as_str()))
        .collect();
    assert_eq!(
        found,
        [("knows", "arrows.0.steps"), ("new", "arrows.1.when")],
        "{all:?}"
    );
    assert!(
        all.iter()
            .all(|it| it.2.contains("Only agents of a Population")),
        "{all:?}"
    );

    let far = town(|model| {
        model["blocks"]["town"]["logic"] = json!({ "steps": { "on_act": [
            { "do": "move", "to": "near" }, { "do": "send", "to": "1" },
        ] } });
    });
    let all = problems(&far, Severity::Error);
    assert_eq!(all.len(), 2, "{all:?}");
    assert!(all[0].2.contains("how many metres"), "{all:?}");
    assert!(all[1].2.contains("do not go to exits"), "{all:?}");
}

/// Steps become a script and come back, and both give the same run.
#[test]
fn steps_and_scripts_of_agents_give_the_same_run() {
    let all_they_can = json!({ "steps": {
        "on_create": [{ "do": "set", "what": "order.bold", "to": "math.random(1, 9)" }],
        "on_act": [
            { "do": "if", "test": "contacts() > 3 and order.bold > 4", "yes": [
                { "do": "move", "to": "near", "within": "2 * order.bold" },
            ], "no": [
                { "do": "if", "test": "is_in(\"Knows\")", "yes": [{ "do": "move", "to": "nowhere" }],
                    "no": [{ "do": "move", "to": "anywhere" }] },
            ] },
            { "do": "if", "test": "contacts_in(\"Knows\") > 0", "yes": [
                { "do": "message", "text": "news", "to": "contacts" },
                { "do": "message", "text": "news", "to": "anyone" },
                { "do": "message", "text": "news" },
            ] },
            { "do": "if", "test": "agents_in(\"Knows\") < agents() / 2", "yes": [{ "do": "create" }],
                "no": [{ "do": "remove" }] },
        ],
    } });
    let model = town(|model| {
        set(
            model,
            &json!({ "every": { "from": "constant", "value": { "value": 5, "unit": "min" } } }),
        );
        model["attributes"] = json!({ "bold": { "name": "Bold", "measures": "number" } });
        model["blocks"]["town"]["logic"] = all_they_can.clone();
    });
    assert_eq!(compile(&model).diagnostics, []);
    let (hash, report) = run(&model);
    assert!(report.created > 100 && report.left > 50, "{report:?}");

    let document = load_model(&model.to_string()).unwrap();
    let logic = document.blocks["town"].logic.clone().unwrap();
    let there = describe(&document, "town", &logic).unwrap();
    let script = there.script.expect("agents take no time");
    assert!(
        script.starts_with("-- When an agent begins\nfunction on_create(order)"),
        "{script}"
    );
    assert!(
        script.contains("message(\"news\", \"contacts\")"),
        "{script}"
    );
    assert!(
        script.contains("move_to(\"near\", 2 * order.bold)"),
        "{script}"
    );
    let mut scripted = model.clone();
    scripted["blocks"]["town"]["logic"] = json!({ "script": script });
    let back = load_model(&scripted.to_string()).unwrap();
    let logic = back.blocks["town"].logic.clone().unwrap();
    let back = describe(&back, "town", &logic).unwrap();
    assert_eq!((back.why, back.has_comments), (None, false));
    assert_eq!(json!({ "steps": back.steps }), all_they_can);
    assert_eq!(run(&scripted), (hash, report.clone()));

    // And the steps of an arrow.
    let parts = Parts::of(&document);
    let part = parts.iter().find(|it| !it.logic.is_empty()).unwrap();
    let there = describe_part(&document, part);
    let logic = FunctionLogic::Script(there.script.unwrap());
    let back = describe_part(
        &document,
        &Part {
            logic: &logic,
            ..part.clone()
        },
    );
    assert_eq!((back.problems, back.steps), (vec![], there.steps));
    let place = "/entityTypes/person/states/knows/arrows/0/steps";
    *scripted.pointer_mut(place).unwrap() = serde_json::to_value(&logic).unwrap();
    assert_eq!(run(&scripted), (hash, report));
}
