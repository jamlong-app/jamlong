//! Links that are conveyors.

use serde_json::{Value, json};
use sim_compiler::{Compiled, compile_text};
use sim_core::time::SimTime;

/// A source and a sink, `length` metres apart, with a conveyor at 0.5 m/s.
fn compile(length: f64, belt: &Value, more: &Value) -> Compiled {
    let mut link = json!({
        "from": "in", "to": "out", "maxMoving": 1,
        "speed": { "value": 0.5, "unit": "m/s" },
        "belt": belt,
    });
    let given = more.as_object().unwrap().clone();
    link.as_object_mut().unwrap().extend(given);
    let model = json!({
        "schemaVersion": 1,
        "name": "Conveyor",
        "blocks": {
            "in": { "name": "In", "settings": { "kind": "source" } },
            "out": { "name": "Out", "settings": { "kind": "sink" } },
            "trucks": { "name": "Forklifts", "settings": { "kind": "fleet" } },
        },
        "connections": { "l": link },
    });
    let node = json!({ "x": 0, "y": 0 });
    let layout = json!({
        "schemaVersion": 1,
        "blocks": {
            "in": { "x": 0, "y": 0, "outNode": node },
            "out": { "x": length, "y": 0, "inNode": node },
            "trucks": { "x": 5, "y": 5 },
        },
    });
    compile_text(&model.to_string(), &layout.to_string())
}

fn about(compiled: &Compiled) -> Vec<(Option<&str>, &str)> {
    let link = |it: &&sim_schema::diagnostics::Diagnostic| it.element.as_deref() == Some("l");
    let all = compiled.diagnostics.iter().filter(link);
    all.map(|it| (it.setting.as_deref(), it.message.as_str()))
        .collect()
}

#[test]
fn a_conveyor_holds_what_has_room() {
    // 8 m for 0.6 m each: 13, and 0.2 m are left.
    let compiled = compile(8.0, &json!({}), &json!({}));
    let link = &compiled.program.unwrap().links[0];
    let belt = link.belt.unwrap();
    assert_eq!((belt.places, belt.closes_up), (13, true));
    assert_eq!(belt.pitch, SimTime(1_200_000_000));
    // Its front has 7.4 m to go.
    assert_eq!(link.travel, SimTime(14_800_000_000));
    assert_eq!(link.length, 8.0);
    assert_eq!(link.max_moving, None, "room is the limit");
}

/// 0.1 is a little more than a tenth.
#[test]
fn rounding_takes_no_place_away() {
    for (length, room, places) in [(0.3, 0.1, 3), (4.9, 0.7, 7), (1.1, 0.1, 11), (6.0, 0.6, 10)] {
        let room = json!({ "room": { "value": room, "unit": "m" }, "whenBlocked": "stop" });
        let belt = compile(length, &room, &json!({})).program.unwrap().links[0].belt;
        assert_eq!(
            belt.map(|it| (it.places, it.closes_up)),
            Some((places, false)),
            "{length}"
        );
    }
}

#[test]
fn problems_are_said_at_the_link() {
    let short = compile(0.5, &json!({}), &json!({}));
    let message = "This conveyor is shorter than the room of one entity";
    assert_eq!(about(&short), [(Some("room"), message)]);
    let link = &short.program.unwrap().links[0];
    assert_eq!((link.travel, link.belt.unwrap().places), (SimTime(0), 1));

    let none = json!({ "room": { "value": 0, "unit": "m" } });
    let message = "Each entity needs some room on a conveyor";
    assert_eq!(
        about(&compile(8.0, &none, &json!({}))),
        [(Some("room"), message)]
    );

    let both = compile(8.0, &json!({}), &json!({ "movedBy": "trucks" }));
    let message = "A Fleet cannot carry entities over a conveyor";
    assert_eq!(about(&both), [(Some("movedBy"), message)]);
}

/// Inside a subsystem, a conveyor is one for each copy.
#[test]
fn a_copy_has_conveyors_of_its_own() {
    let model = json!({
        "schemaVersion": 1,
        "name": "Conveyor",
        "blocks": {
            "in": { "name": "In", "settings": { "kind": "source" } },
            "a": { "name": "A", "settings": { "kind": "subsystem", "of": "s" } },
            "out": { "name": "Out", "settings": { "kind": "sink" } },
        },
        "connections": {
            "l": { "from": "in", "to": "a", "toWay": "enter" },
            "m": { "from": "a", "to": "out", "fromWay": "leave" },
        },
        "subsystems": { "s": {
            "name": "S",
            "blocks": {
                "enter": { "name": "Enter", "settings": { "kind": "wayIn" } },
                "leave": { "name": "Leave", "settings": { "kind": "wayOut" } },
            },
            "connections": { "k": { "from": "enter", "to": "leave", "belt": {} } },
        } },
    });
    let place = |x: u32| json!({ "x": x, "y": 0 });
    let layout = json!({
        "schemaVersion": 1,
        "blocks": { "in": place(0), "a": place(20), "out": place(40) },
        "subsystems": { "s": { "blocks": { "enter": place(0), "leave": place(20) } } },
    });
    let program = compile_text(&model.to_string(), &layout.to_string())
        .program
        .unwrap();
    let belts: Vec<_> = program
        .links
        .iter()
        .filter(|it| it.belt.is_some())
        .collect();
    assert_eq!(belts.len(), 1);
    assert_eq!(belts[0].id, "a/k");
}
