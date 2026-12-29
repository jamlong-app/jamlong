//! A hand-written model, broken in different ways and moved around.

use serde_json::{Value, json};
use sim_compiler::{Compiled, compile_text};
use sim_core::program::{Choice, Kind, Order, Program, Sampler, Step, Workers};
use sim_core::time::SimTime;
use sim_schema::diagnostics::Severity;

const MODEL: &str = include_str!("../../sim-schema/fixtures/v1/model.json");
const LAYOUT: &str = include_str!("../../sim-schema/fixtures/v1/layout.json");

/// Compiles the model after changing the value at `path`. `None` removes it.
fn compile_with(model: &[(&str, Option<Value>)], layout: &[(&str, Option<Value>)]) -> Compiled {
    let edit = |text: &str, changes: &[(&str, Option<Value>)]| {
        let mut document: Value = serde_json::from_str(text).unwrap();
        for (path, value) in changes {
            let (parent, key) = path.rsplit_once('/').unwrap();
            let parent = document.pointer_mut(parent).unwrap().as_object_mut();
            match value {
                Some(value) => parent.unwrap().insert(key.to_owned(), value.clone()),
                None => parent.unwrap().remove(key),
            };
        }
        document.to_string()
    };
    compile_text(&edit(MODEL, model), &edit(LAYOUT, layout))
}

fn program(compiled: Compiled) -> Program {
    let problems = compiled.diagnostics;
    compiled.program.unwrap_or_else(|| panic!("{problems:#?}"))
}

fn length_of(program: &Program, link: &str) -> f64 {
    program.links.iter().find(|l| l.id == link).unwrap().length
}

#[test]
fn what_makes_orders_at_once_has_a_limit() {
    let path = "/blocks/orders/settings/atATime";
    let of = |count: u64| {
        let compiled = compile_with(&[(path, Some(json!(count)))], &[]);
        let found = compiled.diagnostics.into_iter();
        let found = found.map(|d| (d.severity, d.element, d.setting, d.message));
        found.collect::<Vec<_>>()
    };
    let element = || Some("orders".to_owned());
    let setting = || Some("atATime".to_owned());
    assert_eq!(of(10_000), []);
    let message = "Orders makes 10,001 entities at once, which can be slow".to_owned();
    let warning = (Severity::Warning, element(), setting(), message);
    assert_eq!(of(10_001), [warning]);
    let message = "This can be at most 100,000".to_owned();
    let error = (Severity::Error, element(), setting(), message);
    assert_eq!(of(4_000_000_000), [error]);
}

#[test]
fn the_hand_written_model_compiles() {
    let compiled = compile_text(MODEL, LAYOUT);
    assert_eq!(compiled.diagnostics, []);
    let program = program(compiled);
    assert_eq!(program.start, SimTime(8 * 3600 * 1_000_000_000));
    assert_eq!(program.length, program.start);
    assert_eq!(program.pools.len(), 1);
    let packing = program.blocks.iter().find(|b| b.id == "packing").unwrap();
    let Kind::Service {
        time,
        setup,
        workers,
        ..
    } = &packing.kind
    else {
        panic!("{packing:?}")
    };
    assert_eq!(*time, Sampler::Constant(240.0));
    assert_eq!(*setup, 30.0);
    assert_eq!(
        *workers,
        Workers::FromPool {
            pool: 0,
            per_entity: 2
        }
    );
    // 60 ft at 1 m/s.
    let belt = program.links.iter().find(|l| l.id == "l3").unwrap();
    assert_eq!(belt.length, 18.288);
    assert_eq!(belt.travel, SimTime(18_288_000_000));
}

#[test]
fn every_broken_variant_names_its_element() {
    let set = |path: &'static str, value: Value| (path, Some(value));
    let minutes = |value: f64| json!({ "value": value, "unit": "min" });
    let variants = [
        (set("/connections/l1/to", json!("gone")), "l1", "to"),
        (set("/connections/l4/from", json!("dock")), "l4", "from"),
        (set("/connections/l1/to", json!("crew")), "l1", "to"),
        (set("/connections/l2/speed", minutes(1.0)), "l2", "speed"),
        (
            set(
                "/connections/l2/speed",
                json!({ "value": 0, "unit": "m/s" }),
            ),
            "l2",
            "speed",
        ),
        (set("/blocks/crew/settings/size", json!(0)), "crew", "size"),
        (
            set("/blocks/crew/settings/size", json!(1)),
            "packing",
            "perOrder",
        ),
        (
            set("/blocks/packing/settings/pool", json!("dock")),
            "packing",
            "pool",
        ),
        (("/blocks/crew", None), "packing", "pool"),
        (("/parameters/pack-time", None), "packing", "time"),
        (
            set(
                "/blocks/orders/settings/every/mean",
                json!({ "value": 5, "unit": "m" }),
            ),
            "orders",
            "every",
        ),
        (
            set("/blocks/orders/settings/every/mean", minutes(-5.0)),
            "orders",
            "every",
        ),
        (
            set("/blocks/orders/settings/rushShare", json!(120)),
            "orders",
            "rushShare",
        ),
        (
            set("/blocks/drying/settings/time/min", minutes(20.0)),
            "drying",
            "time",
        ),
    ];
    for (change, element, setting) in variants {
        let name = format!("{change:?}");
        let compiled = compile_with(&[change], &[]);
        assert_eq!(compiled.program, None, "{name}");
        let blamed = compiled.diagnostics.iter().any(|d| {
            d.severity == Severity::Error
                && d.element.as_deref() == Some(element)
                && d.setting.as_deref() == Some(setting)
        });
        assert!(blamed, "{name}: {:#?}", compiled.diagnostics);
    }
}

#[test]
fn problems_with_the_flow_name_their_element() {
    // Without its exit, drying is a dead end, and nothing reaches the dock.
    let compiled = compile_with(&[("/connections/l4", None)], &[]);
    let found: Vec<_> = compiled
        .diagnostics
        .iter()
        .map(|d| (d.element.as_deref().unwrap(), d.severity))
        .collect();
    assert_eq!(
        found,
        [("dock", Severity::Warning), ("drying", Severity::Error)]
    );
    // An unknown place is no reason to guess a length.
    let compiled = compile_with(&[], &[("/blocks/dock", None)]);
    assert_eq!(compiled.diagnostics[0].element.as_deref(), Some("l4"));
    let compiled = compile_with(&[("/blocks/orders", None), ("/connections/l1", None)], &[]);
    assert!(compiled.diagnostics.iter().any(|d| d.element.is_none()));
}

#[test]
fn moving_a_block_a_node_or_a_turning_point_changes_the_length() {
    let before = program(compile_text(MODEL, LAYOUT));
    for (path, value, links) in [
        ("/blocks/buffer/x", json!(14.0), ["l1", "l2"].as_slice()),
        (
            "/blocks/packing/inNode",
            json!({ "x": 0.0, "y": 1.0 }),
            &["l2"],
        ),
        (
            "/connections/l2/turns",
            json!([{ "x": 20.0, "y": 9.0 }]),
            &["l2"],
        ),
        ("/connections/l2/line", json!("grid"), &["l2"]),
        ("/blocks/drying/width", json!(9.0), &["l4"]),
        ("/connections/l4/laneWidth", json!(3.0), &[]),
        // Its distance is typed, so no drawing changes it.
        (
            "/blocks/packing/outNode",
            json!({ "x": 9.0, "y": 0.0 }),
            &[],
        ),
    ] {
        let after = program(compile_with(&[], &[(path, Some(value))]));
        for link in ["l1", "l2", "l3", "l4"] {
            let changed = length_of(&before, link) != length_of(&after, link);
            assert_eq!(changed, links.contains(&link), "{path} {link}");
        }
    }
}

#[test]
fn a_block_that_is_off_lets_entities_through() {
    let off = [("/blocks/packing/off", Some(json!(true)))];
    let compiled = program(compile_with(&off, &[]));
    let packing = compiled.blocks.iter().find(|b| b.id == "packing").unwrap();
    assert_eq!(packing.kind, Kind::PassThrough);
    assert_eq!(packing.exits.len(), 1);
}

#[test]
fn a_run_can_pass_midnight() {
    let night = [("/run", Some(json!({ "start": "22:00", "stop": "06:00" })))];
    let compiled = program(compile_with(&night, &[]));
    assert_eq!(compiled.length, SimTime(8 * 3600 * 1_000_000_000));
    let bad = [("/run", Some(json!({ "start": "8 am", "stop": "16:00" })))];
    let problem = &compile_with(&bad, &[]).diagnostics[0];
    assert_eq!(problem.setting.as_deref(), Some("start"));
}

#[test]
fn a_run_can_have_several_days() {
    let run = |more: Value| {
        let mut run = json!({ "start": "08:00", "stop": "16:00" });
        run.as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        compile_with(&[("/run", Some(run))], &[])
    };
    let hours = |more| program(run(more)).length.as_seconds() / 3600.0;
    assert_eq!(hours(json!({ "days": 1 })), 8.0);
    assert_eq!(hours(json!({ "days": 5 })), 4.0 * 24.0 + 8.0);
    // The number of the last day, also if the stop is earlier in the day.
    let night = json!({ "days": 2, "stop": "06:00", "date": "2028-02-29" });
    assert_eq!(hours(night), 22.0);
    let year = json!({ "days": 366, "start": "00:00", "stop": "24:00" });
    assert_eq!(hours(year), 366.0 * 24.0);

    for (more, setting) in [
        (json!({ "days": 0 }), "days"),
        (json!({ "days": 367 }), "days"),
        (json!({ "days": 1, "stop": "06:00" }), "stop"),
        (json!({ "date": "2026-02-29" }), "date"),
    ] {
        let problem = &run(more).diagnostics[0];
        assert_eq!(problem.setting.as_deref(), Some(setting));
    }
}

/// `blocks` as (id, kind, settings), and `links` as (from, to, number).
fn made_of(blocks: &[(&str, &str, Value)], links: &[(&str, &str, u32)]) -> Compiled {
    let mut model: Value = serde_json::from_str(MODEL).unwrap();
    let mut layout: Value = serde_json::from_str(LAYOUT).unwrap();
    let (mut all, mut places) = (json!({}), json!({}));
    for (i, (id, kind, settings)) in blocks.iter().enumerate() {
        let mut settings = settings.clone();
        settings["kind"] = json!(kind);
        all[id] = json!({ "name": id, "settings": settings });
        places[id] = json!({ "x": i * 10, "y": 0 });
    }
    let mut connections = json!({});
    for (from, to, order) in links {
        connections[format!("{from}-{to}")] = json!({
            "from": from, "to": to, "exitOrder": order, "entranceOrder": order,
            "distance": { "mode": "drawn" }, "speed": { "value": 1, "unit": "m/s" },
        });
    }
    (model["blocks"], model["connections"]) = (all, connections);
    (layout["blocks"], layout["connections"]) = (places, json!({}));
    compile_text(&model.to_string(), &layout.to_string())
}

#[test]
fn numbers_of_links_and_jumps_are_kept() {
    let none = || json!({});
    let compiled = program(made_of(
        &[
            ("a", "source", none()),
            ("b", "split", none()),
            ("c", "match", none()),
            ("d", "exit", json!({ "to": "e" })),
            ("e", "enter", none()),
            ("f", "sink", none()),
            ("crew", "resourcePool", none()),
            ("start", "zoneStart", json!({ "most": 2 })),
            ("stop", "zoneEnd", json!({ "start": "start" })),
        ],
        &[
            ("a", "start", 0),
            ("start", "b", 0),
            // The copies come first by ID, but not by number.
            ("b", "c", 2),
            ("b", "stop", 1),
            ("stop", "c", 3),
            ("c", "d", 2),
            ("c", "f", 1),
            ("e", "f", 0),
        ],
    ));
    let at = |id: &str| compiled.blocks.iter().position(|b| b.id == id).unwrap();
    let exits = |id: &str| -> Vec<&str> {
        let links = compiled.blocks[at(id)].exits.iter();
        let to = links.map(|&l| compiled.links[l as usize].to as usize);
        to.map(|to| compiled.blocks[to].id.as_str()).collect()
    };
    assert_eq!(exits("b"), ["stop", "c"]);
    assert_eq!(exits("c"), ["f", "d"]);
    assert_eq!(exits("d"), ["e"]);
    let entrance = |id: &str| compiled.links.iter().find(|l| l.id == id).unwrap().entrance;
    assert_eq!((entrance("b-c"), entrance("stop-c")), (0, 1));
    let jump = compiled.links.iter().find(|l| l.id == "d jump").unwrap();
    assert_eq!(jump.travel, SimTime(0));
    let pools: Vec<_> = compiled.pools.iter().map(|p| (p.size, p.workers)).collect();
    assert_eq!(pools, [(2, true), (2, false)]);
    for (id, step) in [
        ("start", Step::Seize { pool: 1, each: 1 }),
        ("stop", Step::Release { pool: 1 }),
    ] {
        let Kind::Step { step: found, .. } = compiled.blocks[at(id)].kind else {
            panic!("{id}")
        };
        assert_eq!(found, step);
    }
}

#[test]
fn objects_that_need_another_one_say_so() {
    for (kind, settings, setting) in [
        ("exit", json!({}), Some("to")),
        ("seize", json!({}), Some("pool")),
        (
            "seize",
            json!({ "pool": "crew", "perOrder": 3 }),
            Some("perOrder"),
        ),
        ("release", json!({ "pool": "gone" }), Some("pool")),
        ("stopTimer", json!({ "start": "crew" }), Some("start")),
        ("zoneEnd", json!({}), Some("start")),
        ("batch", json!({ "size": 0 }), Some("size")),
        ("unbatch", json!({ "maxWaiting": 0 }), Some("maxWaiting")),
        (
            "gate",
            json!({ "open": { "value": 0, "unit": "min" } }),
            Some("open"),
        ),
        (
            "select",
            json!({ "rule": "chance", "share": 101 }),
            Some("share"),
        ),
        ("combine", json!({}), None),
        ("match", json!({}), None),
        ("assemble", json!({}), None),
        ("pickUp", json!({}), None),
    ] {
        let mut links = vec![("a", "b", 0)];
        links.extend((kind != "exit").then_some(("b", "c", 0)));
        let compiled = made_of(
            &[
                ("a", "source", json!({})),
                ("b", kind, settings),
                ("c", "sink", json!({})),
                ("crew", "resourcePool", json!({})),
            ],
            &links,
        );
        assert_eq!(compiled.program, None, "{kind}");
        let mut problems = compiled.diagnostics.iter();
        let blamed = problems.any(|d| {
            d.severity == Severity::Error
                && d.element.as_deref() == Some("b")
                && d.setting.as_deref() == setting
        });
        assert!(blamed, "{kind}: {:#?}", compiled.diagnostics);
    }
}

/// Two types with a number of lines, and a time that depends on it.
fn with_types(changes: &[(&str, Option<Value>)]) -> Compiled {
    let mut all = vec![
        (
            "/attributes",
            Some(json!({
                "due": { "name": "Due", "measures": "time" },
                "lines": { "name": "Lines", "measures": "number" },
            })),
        ),
        (
            "/entityTypes",
            Some(json!({
                "big": { "name": "Big", "color": "#2b6cab", "values": {
                    "lines": { "from": "constant", "value": { "value": 12, "unit": "" } },
                    "due": { "from": "constant", "value": { "value": 2, "unit": "h" } },
                } },
                "small": { "name": "Small", "color": "#38804a" },
            })),
        ),
        ("/blocks/orders/settings/entityType", Some(json!("small"))),
        (
            "/blocks/packing/settings/time",
            Some(
                json!({ "from": "attribute", "id": "lines", "each": { "value": 0.5, "unit": "min" } }),
            ),
        ),
        ("/blocks/packing/settings/order", Some(json!("lowestFirst"))),
        ("/blocks/packing/settings/orderBy", Some(json!("due"))),
        (
            "/blocks/packing/settings/patience",
            Some(json!({ "from": "attribute", "id": "due" })),
        ),
    ];
    all.extend_from_slice(changes);
    compile_with(&all, &[])
}

#[test]
fn types_and_attributes_compile() {
    let compiled = with_types(&[]);
    assert_eq!(compiled.diagnostics, []);
    let program = program(compiled);
    assert_eq!(program.attributes, ["due", "lines"]);
    let fixed = Sampler::Constant;
    assert_eq!(program.types[0].values, [fixed(7200.0), fixed(12.0)]);
    // What a type says nothing about is 0.
    assert_eq!(program.types[1].values, [fixed(0.0), fixed(0.0)]);
    let find = |id: &str| &program.blocks.iter().find(|b| b.id == id).unwrap().kind;
    let Kind::Source(source) = find("orders") else {
        panic!("orders is a Source")
    };
    assert_eq!(source.of, Some(1));
    let Kind::Service { time, waiting, .. } = find("packing") else {
        panic!("packing is a Service")
    };
    let attribute = |attribute, times| Sampler::Attribute { attribute, times };
    assert_eq!(*time, attribute(1, 30.0));
    assert_eq!(waiting.order, Order::LowestFirst(0));
    let patience = waiting.patience.unwrap();
    assert_eq!((patience.time, patience.to), (attribute(0, 1.0), None));

    let select = json!({
        "kind": "select", "rule": "attribute", "attribute": "due",
        "atLeast": { "value": 1, "unit": "h" },
    });
    let compiled = with_types(&[("/blocks/drying/settings", Some(select))]);
    let program = self::program(compiled);
    let drying = program.blocks.iter().find(|b| b.id == "drying").unwrap();
    let Kind::Step { step, .. } = drying.kind else {
        panic!("a Select is a step")
    };
    let choice = Choice::AtLeast {
        attribute: 0,
        value: 3600.0,
    };
    assert_eq!(step, Step::Select(choice));
}

#[test]
fn wrong_types_and_attributes_name_their_element() {
    let number =
        |value: f64| json!({ "from": "constant", "value": { "value": value, "unit": "" } });
    let lines = json!({ "from": "attribute", "id": "lines" });
    let variants = [
        (
            "/entityTypes/big/values/lines",
            json!(lines),
            "big",
            "lines",
        ),
        ("/entityTypes/big/values/due", number(3.0), "big", "due"),
        ("/entityTypes/big/values/gone", number(3.0), "big", "gone"),
        (
            "/attributes/lines/measures",
            json!("choice"),
            "lines",
            "choices",
        ),
        (
            "/blocks/orders/settings/entityType",
            json!("gone"),
            "orders",
            "entityType",
        ),
        (
            "/blocks/orders/settings/every",
            json!(lines),
            "orders",
            "every",
        ),
        (
            "/blocks/packing/settings/time/id",
            json!("gone"),
            "packing",
            "time",
        ),
        // A time cannot be multiplied, and a number has to be.
        (
            "/blocks/packing/settings/time/id",
            json!("due"),
            "packing",
            "time",
        ),
        (
            "/blocks/packing/settings/time",
            json!(lines),
            "packing",
            "time",
        ),
        (
            "/blocks/packing/settings/orderBy",
            json!("gone"),
            "packing",
            "orderBy",
        ),
        (
            "/blocks/packing/settings/orderBy",
            json!(null),
            "packing",
            "orderBy",
        ),
        (
            "/blocks/packing/settings/givesUpTo",
            json!("dock"),
            "packing",
            "givesUpTo",
        ),
        (
            "/blocks/drying/settings",
            json!({ "kind": "select", "rule": "type" }),
            "drying",
            "entityType",
        ),
        (
            "/blocks/drying/settings",
            json!({ "kind": "select", "rule": "attribute", "attribute": "due" }),
            "drying",
            "atLeast",
        ),
    ];
    for (path, value, element, setting) in variants {
        let name = format!("{path}: {value}");
        let compiled = with_types(&[(path, Some(value))]);
        assert_eq!(compiled.program, None, "{name}");
        let blamed = compiled.diagnostics.iter().any(|d| {
            d.severity == Severity::Error
                && d.element.as_deref() == Some(element)
                && d.setting.as_deref() == Some(setting)
        });
        assert!(blamed, "{name}: {:#?}", compiled.diagnostics);
    }
    let compiled = with_types(&[("/blocks/orders/settings/entityType", None)]);
    let warned = compiled
        .diagnostics
        .iter()
        .any(|d| d.message.contains("no type"));
    assert!(warned && compiled.program.is_some());
}
