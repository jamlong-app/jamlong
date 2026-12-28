//! Vehicles that serve links.

use serde_json::{Value, json};
use sim_compiler::{Compiled, compile_text};
use sim_core::program::{Fleet, Kind, Program};
use sim_schema::diagnostics::Severity;

/// A source at (0, 0) and a sink 20 m to the right. The home of the vehicles is
/// at (10, 10).
fn compile(fleet: &Value, floor: &Value, more: impl Fn(&mut Value, &mut Value)) -> Compiled {
    let mut settings = json!({ "kind": "fleet" });
    let given = fleet.as_object().unwrap().clone();
    settings.as_object_mut().unwrap().extend(given);
    let mut model = json!({
        "schemaVersion": 1,
        "name": "Forklifts",
        "blocks": {
            "in": { "name": "In", "settings": { "kind": "source" } },
            "out": { "name": "Out", "settings": { "kind": "sink" } },
            "trucks": { "name": "Forklifts", "settings": settings },
        },
        "connections": {
            "l": { "from": "in", "to": "out", "movedBy": "trucks", "maxMoving": 1 },
        },
    });
    let node = json!({ "x": 0, "y": 0 });
    let mut layout = json!({
        "schemaVersion": 1,
        "blocks": {
            "in": { "x": 0, "y": 0, "outNode": node },
            "out": { "x": 20, "y": 0, "inNode": node },
            "trucks": { "x": 8, "y": 9, "width": 4, "length": 2 },
        },
        "connections": {},
        "floor": floor,
    });
    more(&mut model, &mut layout);
    compile_text(&model.to_string(), &layout.to_string())
}

fn plain(fleet: &Value) -> Compiled {
    compile(fleet, &json!({}), |_, _| {})
}

fn fleet_of(program: &Program) -> &Fleet {
    let mut all = program.blocks.iter().filter_map(|block| match &block.kind {
        Kind::Fleet(fleet) => Some(fleet),
        _ => None,
    });
    all.next().unwrap()
}

/// The first error: where it is, and what it says.
fn problem(compiled: &Compiled) -> (String, String, String) {
    let mut all = compiled.diagnostics.iter();
    let first = all.find(|it| it.severity == Severity::Error).unwrap();
    let of = |it: &Option<String>| it.clone().unwrap_or_default();
    (
        of(&first.element),
        of(&first.setting),
        first.message.clone(),
    )
}

#[test]
fn a_link_takes_the_speed_of_its_fleet() {
    let loaded = json!({ "loadedSpeed": { "value": 4, "unit": "m/s" } });
    let program = plain(&loaded).program.unwrap();
    let link = &program.links[0];
    assert_eq!(link.travel.as_seconds(), 5.0);
    assert_eq!(link.max_moving, None, "the vehicles are the limit");
    let ride = link.ride.unwrap();
    assert_eq!((ride.pick_up, ride.put_down), (1, 2));
    let fleet = fleet_of(&program);
    assert_eq!(fleet.stops, [(10.0, 10.0), (0.0, 0.0), (20.0, 0.0)]);
    let corner = 200f64.sqrt();
    assert_eq!(
        fleet.distances,
        [0.0, corner, corner, corner, 0.0, 20.0, corner, 20.0, 0.0]
    );
    let pool = &program.pools[fleet.pool as usize];
    assert_eq!(
        (pool.id.as_str(), pool.size, pool.workers),
        ("trucks", 2, false)
    );
}

/// One aisle in front, from left to right if it is one way.
fn aisle(one_way: bool) -> Value {
    json!({
        "points": { "a": { "x": -5, "y": 6 }, "b": { "x": 25, "y": 6 } },
        "paths": { "p": { "from": "a", "to": "b", "oneWay": one_way } },
    })
}

#[test]
fn empty_vehicles_use_the_paths() {
    let program = compile(&json!({}), &aisle(true), |_, _| {});
    // Nobody can drive back from the right to the left.
    let (element, setting, message) = problem(&program);
    assert_eq!((element.as_str(), setting.as_str()), ("trucks", "drives"));
    assert!(message.contains("do not lead"), "{message}");

    let program = compile(&json!({}), &aisle(false), |_, _| {});
    let program = program.program.unwrap();
    let fleet = fleet_of(&program);
    assert_eq!(fleet.distance(0, 1), 4.0 + 10.0 + 6.0);
    assert_eq!(fleet.distance(2, 1), 6.0 + 20.0 + 6.0);
    // The link itself is still as it is drawn.
    assert_eq!(program.links[0].length, 20.0);

    let straight = json!({ "drives": "straight" });
    let program = compile(&straight, &aisle(true), |_, _| {}).program.unwrap();
    assert_eq!(fleet_of(&program).distance(2, 1), 20.0);
}

#[test]
fn a_fleet_that_is_off_leaves_its_links_as_they_were() {
    let compiled = compile(&json!({}), &json!({}), |model, _| {
        model["blocks"]["trucks"]["off"] = true.into();
    });
    let program = compiled.program.unwrap();
    let link = &program.links[0];
    assert_eq!((link.ride, link.max_moving), (None, Some(1)));
    assert!((link.travel.as_seconds() - 20.0 / 1.2).abs() < 1e-8);
}

#[test]
fn says_what_is_wrong() {
    let wrong = |fleet: Value, setting: &str| {
        let (element, found, message) = problem(&plain(&fleet));
        assert_eq!((element.as_str(), found.as_str()), ("trucks", setting));
        message
    };
    wrong(json!({ "size": 0 }), "size");
    assert!(wrong(json!({ "size": 1001 }), "size").contains("at most 1000"));
    wrong(json!({ "speed": { "value": 0, "unit": "m/s" } }), "speed");
    wrong(
        json!({ "loadedSpeed": { "value": 0, "unit": "m/s" } }),
        "loadedSpeed",
    );
    wrong(
        json!({ "loadedSpeed": { "value": 1, "unit": "s" } }),
        "loadedSpeed",
    );
    let empty = json!({ "energy": "battery", "lasts": { "value": 0, "unit": "h" } });
    wrong(empty, "lasts");
    wrong(json!({ "chargeBelow": 101 }), "chargeBelow");
    wrong(json!({ "chargers": 0 }), "chargers");

    let link = |by: &str| {
        let compiled = compile(&json!({}), &json!({}), |model, _| {
            model["connections"]["l"]["movedBy"] = by.into();
        });
        let (element, setting, message) = problem(&compiled);
        assert_eq!((element.as_str(), setting.as_str()), ("l", "movedBy"));
        message
    };
    assert!(link("gone").contains("no longer exists"));
    assert!(link("in").contains("must be a Fleet"));

    let lost = |id: &str| {
        problem(&compile(&json!({}), &json!({}), |model, layout| {
            model["connections"]["l"]["distance"] =
                json!({ "mode": "typed", "length": { "value": 5, "unit": "m" } });
            layout["blocks"].as_object_mut().unwrap().remove(id);
        }))
    };
    assert_eq!(lost("trucks").0, "trucks");
    assert_eq!(lost("in").1, "movedBy");
}

#[test]
fn a_fleet_without_links_brings_a_warning() {
    let compiled = compile(&json!({}), &json!({}), |model, _| {
        let link = model["connections"]["l"].as_object_mut().unwrap();
        link.remove("movedBy");
    });
    assert!(compiled.program.is_some());
    let [warning] = &compiled.diagnostics[..] else {
        panic!("{:?}", compiled.diagnostics)
    };
    assert_eq!(warning.element.as_deref(), Some("trucks"));
    assert!(warning.message.contains("nothing to carry"));
}

/// Two copies of a hall with a fleet inside: each has its own vehicles, and the
/// way into the hall is a stop too.
#[test]
fn each_copy_of_a_subsystem_has_its_own_vehicles() {
    let node = json!({ "x": 0, "y": 0 });
    let model = json!({
        "schemaVersion": 1,
        "name": "Halls",
        "blocks": {
            "in": { "name": "In", "settings": { "kind": "source" } },
            "h1": { "name": "Hall 1", "settings": { "kind": "subsystem", "of": "hall" } },
            "h2": { "name": "Hall 2", "settings": { "kind": "subsystem", "of": "hall" } },
            "out": { "name": "Out", "settings": { "kind": "sink" } },
        },
        "connections": {
            "a": { "from": "in", "to": "h1" },
            "b": { "from": "h1", "to": "h2" },
            "c": { "from": "h2", "to": "out" },
        },
        "subsystems": { "hall": {
            "name": "Hall",
            "blocks": {
                "door": { "name": "Door", "settings": { "kind": "wayIn" } },
                "exit": { "name": "Exit", "settings": { "kind": "wayOut" } },
                "carts": { "name": "Carts", "settings": { "kind": "fleet" } },
            },
            "connections": { "l": { "from": "door", "to": "exit", "movedBy": "carts" } },
        } },
    });
    let place = |x: f64| json!({ "x": x, "y": 0, "inNode": node, "outNode": node });
    let layout = json!({
        "schemaVersion": 1,
        "blocks": { "in": place(0.0), "h1": place(10.0), "h2": place(20.0), "out": place(30.0) },
        "connections": {},
        "subsystems": { "hall": {
            "blocks": { "door": place(0.0), "exit": place(12.0), "carts": place(5.0) },
            "connections": {},
        } },
    });
    let compiled = compile_text(&model.to_string(), &layout.to_string());
    let program = compiled.program.expect("it compiles");
    let of = |id: &str| program.blocks.iter().position(|b| b.id == id).unwrap() as u32;
    let fleet_at = |id: &str| {
        let link = program.links.iter().find(|link| link.id == id).unwrap();
        link.ride.map(|ride| ride.fleet)
    };
    assert_eq!(fleet_at("h1/l"), Some(of("h1/carts")));
    assert_eq!(fleet_at("h2/l"), Some(of("h2/carts")));
    assert_eq!(fleet_at("a"), None);
    let Kind::Fleet(fleet) = &program.blocks[of("h2/carts") as usize].kind else {
        panic!("it is a Fleet")
    };
    assert_eq!(fleet.stops[1..], [(0.0, 0.0), (12.0, 0.0)]);
}
