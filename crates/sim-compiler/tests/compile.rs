//! A hand-written model, broken in different ways and moved around.

use serde_json::{Value, json};
use sim_compiler::{Compiled, compile_text};
use sim_core::program::{Kind, Program, Sampler, Workers};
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
