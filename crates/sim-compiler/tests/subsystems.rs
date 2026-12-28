//! Copies of subsystems become plain blocks.

use serde_json::{Value, json};
use sim_compiler::{Compiled, compile_text, compile_text_up_to};
use sim_core::engine::{RunKey, Simulation};
use sim_core::program::{Kind, Program, Workers};

/// `@jamlong/document` reads the same file, so both measure the same lengths.
const FIXTURE: &str = include_str!("../fixtures/subsystems.json");

fn fixture(part: &str) -> Value {
    serde_json::from_str::<Value>(FIXTURE).unwrap()[part].clone()
}

/// Two packing tables behind each other. The second has a helper from a crew.
fn model() -> Value {
    fixture("model")
}

fn compile_with(changes: &[(&str, Value)]) -> Compiled {
    let mut model = model();
    for (path, value) in changes {
        let (parent, key) = path.rsplit_once('/').unwrap();
        model.pointer_mut(parent).unwrap()[key] = value.clone();
    }
    compile_text(&model.to_string(), &fixture("layout").to_string())
}

fn program_with(changes: &[(&str, Value)]) -> Program {
    let compiled = compile_with(changes);
    compiled
        .program
        .unwrap_or_else(|| panic!("{:?}", compiled.diagnostics))
}

/// Element, setting and part of the message of the first problem.
fn first(changes: &[(&str, Value)]) -> (String, String, String) {
    let compiled = compile_with(changes);
    assert!(compiled.program.is_none(), "it should not compile");
    let problem = compiled.diagnostics[0].clone();
    let text = |it: Option<String>| it.unwrap_or_default();
    (
        text(problem.element),
        text(problem.setting),
        problem.message,
    )
}

fn workers(program: &Program, id: &str) -> Workers {
    let block = program.blocks.iter().find(|b| b.id == id).unwrap();
    let Kind::Service { workers, .. } = &block.kind else {
        panic!("{id} is no Service")
    };
    *workers
}

#[test]
fn each_copy_has_its_own_blocks_and_values() {
    let program = program_with(&[]);
    let ids: Vec<_> = program.blocks.iter().map(|b| b.id.as_str()).collect();
    assert_eq!(
        ids,
        [
            "a/bad", "a/check", "a/door", "a/good", "a/work", //
            "b/bad", "b/check", "b/door", "b/good", "b/work", "in", "out"
        ]
    );
    assert_eq!(workers(&program, "a/work"), Workers::Own(3));
    // The crew is on the floor outside.
    let pool = Workers::FromPool {
        pool: 0,
        per_entity: 1,
    };
    assert_eq!(workers(&program, "b/work"), pool);
}

#[test]
fn links_go_to_the_right_door_and_are_as_long_as_drawn() {
    let program = program_with(&[]);
    let link = |id: &str| program.links.iter().find(|l| l.id == id).unwrap();
    let name = |at: u32| program.blocks[at as usize].id.as_str();
    let ends = |id| (name(link(id).from), name(link(id).to));
    assert_eq!(ends("l1"), ("in", "a/door"));
    assert_eq!(ends("l2"), ("a/good", "b/door"));
    assert_eq!(ends("l3"), ("a/bad", "out"));
    assert_eq!(ends("a/k4"), ("a/check", "a/good"));

    // A Subsystem is 6 m wide and 3 m long. Its two ways out are at 1 m and 2 m,
    // and the entrance of the second table, 8 m long, is at 4 m.
    let length = |id| link(id).length;
    let lengths = fixture("lengths");
    for (id, metres) in lengths.as_object().unwrap() {
        assert!((length(id) - metres.as_f64().unwrap()).abs() < 1e-9, "{id}");
    }
    assert!((length("l2") - 5.0).abs() < 1e-12);
    // Inside, from the door to the Service: 3 m wide, and the middle of both.
    assert!((length("a/k1") - 7.0).abs() < 1e-12);
}

/// The same model written out by hand. A block that is off is a plain way
/// through, like a door.
fn drawn_out() -> Program {
    let metres = |n: f64| json!({ "mode": "typed", "length": { "value": n, "unit": "m" } });
    let whole = model();
    let table = &whole["subsystems"]["table"];
    let mut flat = whole.clone();
    flat.as_object_mut().unwrap().remove("subsystems");
    for copy in ["a", "b"] {
        flat["blocks"].as_object_mut().unwrap().remove(copy);
        for (id, block) in table["blocks"].as_object().unwrap() {
            let mut block = block.clone();
            if ["door", "good", "bad"].contains(&id.as_str()) {
                block["off"] = true.into();
                block["settings"] = json!({ "kind": "delay" });
            }
            flat["blocks"][format!("{copy}/{id}")] = block;
        }
        for (id, link) in table["connections"].as_object().unwrap() {
            let mut link = link.clone();
            for end in ["from", "to"] {
                link[end] = format!("{copy}/{}", link[end].as_str().unwrap()).into();
            }
            if id == "k1" {
                link["distance"] = metres(7.0);
            }
            flat["connections"][format!("{copy}/{id}")] = link;
        }
    }
    flat["blocks"]["a/work"]["settings"]["workers"] = 3.into();
    flat["blocks"]["b/work"]["settings"]["pool"] = "crew".into();
    let grouped = program_with(&[]);
    for (id, from, to) in [
        ("l1", "in", "a/door"),
        ("l2", "a/good", "b/door"),
        ("l3", "a/bad", "out"),
        ("l4", "b/good", "out"),
        ("l5", "b/bad", "out"),
    ] {
        let length = grouped.links.iter().find(|l| l.id == id).unwrap().length;
        flat["connections"][id] = json!({ "from": from, "to": to, "distance": metres(length) });
    }
    let compiled = compile_text(&flat.to_string(), r#"{ "schemaVersion": 1 }"#);
    compiled
        .program
        .unwrap_or_else(|| panic!("{:?}", compiled.diagnostics))
}

#[test]
fn it_runs_like_the_same_model_drawn_out() {
    let report = |program: &Program| {
        let key = RunKey {
            seed: 7,
            replication: 0,
        };
        let mut run = Simulation::new(program.clone(), key);
        run.run_to_end().unwrap();
        run.report()
    };
    let grouped = report(&program_with(&[]));
    assert_eq!(grouped, report(&drawn_out()));
    let done = |id: &str| grouped.blocks.iter().find(|b| b.id == id).unwrap().left;
    assert!(done("a/work") > 50 && done("b/work") > 50 && done("a/bad") > 0);
}

#[test]
fn subsystems_can_contain_others() {
    let hall = json!({
        "name": "Hall",
        "settings": { "h1": { "name": "Packers", "block": "t", "key": "s1" },
                      "h2": { "name": "Helpers", "block": "t", "key": "s2" } },
        "blocks": {
            "t": { "name": "Table", "settings": { "kind": "subsystem", "of": "table" } },
            "i": { "name": "In", "settings": { "kind": "wayIn" } },
            "o": { "name": "Out", "settings": { "kind": "wayOut" } },
        },
        "connections": {
            "m1": { "from": "i", "to": "t", "distance": { "mode": "typed", "length": { "value": 1, "unit": "m" } } },
            "m2": { "from": "t", "fromWay": "good", "to": "o", "distance": { "mode": "typed", "length": { "value": 1, "unit": "m" } } },
            "m3": { "from": "t", "fromWay": "bad", "to": "o", "distance": { "mode": "typed", "length": { "value": 1, "unit": "m" } } },
        },
    });
    let hall_copy = json!({ "kind": "subsystem", "of": "hall", "values": { "h1": 5, "h2": null } });
    let program = program_with(&[
        ("/subsystems/hall", hall.clone()),
        ("/blocks/b/settings", hall_copy),
        ("/connections/l2/toWay", json!("i")),
        ("/connections/l4/fromWay", json!("o")),
        (
            "/connections/l5",
            json!({ "from": "b", "to": "out", "name": "again" }),
        ),
    ]);
    assert_eq!(workers(&program, "b/t/work"), Workers::Own(5));

    // A pool from outside passes through both.
    let hall_copy = json!({ "kind": "subsystem", "of": "hall", "values": { "h2": "crew" } });
    let program = program_with(&[
        ("/subsystems/hall", hall),
        ("/blocks/b/settings", hall_copy),
        ("/connections/l2/toWay", json!("i")),
        ("/connections/l4/fromWay", json!("o")),
        ("/connections/l5", json!({ "from": "b", "to": "out" })),
    ]);
    assert!(matches!(
        workers(&program, "b/t/work"),
        Workers::FromPool { pool: 0, .. }
    ));
}

#[test]
fn problems_are_told_where_they_can_be_solved() {
    let (element, setting, message) = first(&[(
        "/subsystems/table/blocks/work/settings",
        json!({ "kind": "subsystem", "of": "table" }),
    )]);
    assert_eq!((&*element, &*setting), ("a/work", "of"));
    assert!(message.contains("contains itself"), "{message}");

    let (element, setting, _) = first(&[("/blocks/a/settings/of", json!("gone"))]);
    assert_eq!((&*element, &*setting), ("a", "of"));

    let (element, setting, message) = first(&[("/connections/l2/fromWay", json!("gone"))]);
    assert_eq!((&*element, &*setting), ("l2", "from"));
    assert!(message.contains("way out of First"), "{message}");

    let (element, _, message) = first(&[("/blocks/a/settings/values/s1", json!("many"))]);
    assert_eq!(element, "a/work");
    assert!(message.contains("from outside"), "{message}");

    let way = json!({ "name": "Way in", "settings": { "kind": "wayIn" } });
    let (element, ..) = first(&[("/blocks/way", way)]);
    assert_eq!(element, "way");

    // Nothing takes the bad orders of the first table away.
    let compiled = compile_with(&[("/connections/l3/from", json!("b"))]);
    let problem = &compiled.diagnostics[0];
    assert_eq!(problem.element.as_deref(), Some("a"));
    assert!(
        problem.message.contains("First (Bad)"),
        "{}",
        problem.message
    );
}

#[test]
fn a_copy_that_is_off_is_a_straight_way_through() {
    let program = program_with(&[("/blocks/a/off", json!(true))]);
    let ids: Vec<_> = program.blocks.iter().map(|b| b.id.as_str()).collect();
    assert!(ids.contains(&"a") && !ids.contains(&"a/work"));
    let a = program.blocks.iter().find(|b| b.id == "a").unwrap();
    assert_eq!((&a.kind, a.exits.len()), (&Kind::PassThrough, 2));
}

/// Levels of `copies` copies each. The innermost holds one Queue, or nothing.
fn nested(levels: usize, copies: usize, holds: &str) -> String {
    let floor = |of: usize| -> String {
        let copy = |i: usize| {
            format!(r#""c{i}":{{"name":"C{i}","settings":{{"kind":"subsystem","of":"s{of}"}}}}"#)
        };
        (0..copies).map(copy).collect::<Vec<_>>().join(",")
    };
    let subsystems: Vec<String> = (0..levels)
        .map(|level| {
            let blocks = match level {
                0 => holds.to_owned(),
                _ => floor(level - 1),
            };
            format!(r#""s{level}":{{"name":"S{level}","blocks":{{{blocks}}},"connections":{{}}}}"#)
        })
        .collect();
    format!(
        r#"{{"schemaVersion":1,"name":"N","run":{{"start":"08:00","stop":"09:00"}},"blocks":{{{}}},"connections":{{}},"subsystems":{{{}}}}}"#,
        floor(levels - 1),
        subsystems.join(",")
    )
}

#[test]
fn copies_that_multiply_are_refused_at_once() {
    let queue = r#""q":{"name":"Q","settings":{"kind":"queue"}}"#;
    for holds in [queue, ""] {
        let model = nested(12, 10, holds);
        let found = compile_text_up_to(&model, r#"{"schemaVersion":1}"#, 20_000);
        assert!(found.program.is_none());
        assert_eq!(found.diagnostics.len(), 1, "{:?}", found.diagnostics);
        assert_eq!(
            found.diagnostics[0].message,
            "This model has more than 20,000 objects, the most there can be"
        );
    }
    let small = nested(2, 10, queue);
    let found = compile_text_up_to(&small, r#"{"schemaVersion":1}"#, 210);
    assert!(
        !found
            .diagnostics
            .iter()
            .any(|d| d.message.contains("more than"))
    );
    let found = compile_text_up_to(&small, r#"{"schemaVersion":1}"#, 209);
    assert!(
        found.diagnostics[0]
            .message
            .contains("more than 209 objects")
    );
}
