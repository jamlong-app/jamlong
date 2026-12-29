//! Vehicles that serve links.

use proptest::prelude::*;
use serde_json::{Value, json};
use sim_compiler::{Compiled, compile_text};
use sim_core::engine::{RunKey, Simulation};
use sim_core::program::{Fleet, Kind, Program};
use sim_schema::diagnostics::{Diagnostic, Severity};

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

/// A Select holds one order at its exits. With a Queue behind it, all can call.
#[test]
fn a_line_behind_one_call_brings_a_warning() {
    let compiled = |kind: &str| {
        compile(&json!({}), &json!({}), |model, layout| {
            model["blocks"]["last"] = json!({ "name": "Last", "settings": { "kind": kind } });
            model["connections"]["first"] = json!({ "from": "in", "to": "last" });
            model["connections"]["l"]["from"] = "last".into();
            layout["blocks"]["last"] = json!({ "x": 4, "y": 0 });
        })
    };
    let found = compiled("select").diagnostics;
    let [warning] = &found[..] else {
        panic!("{found:?}")
    };
    assert_eq!(warning.severity, Severity::Warning);
    assert_eq!(warning.element.as_deref(), Some("l"));
    assert_eq!(warning.setting.as_deref(), Some("movedBy"));
    assert!(warning.message.contains("Only one entity at a time"));
    for kind in ["queue", "service", "delay"] {
        assert_eq!(compiled(kind).diagnostics, [], "{kind}");
    }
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

/* Vehicles that keep apart */

const APART: &str = "keepApart";

fn on_paths(_: &mut Value, layout: &mut Value) {
    layout["connections"]["l"] = json!({ "line": "paths" });
}

fn run(compiled: Compiled) -> Simulation {
    let program = compiled.program.expect("it compiles");
    let key = RunKey {
        seed: 42,
        replication: 0,
    };
    let mut run = Simulation::new(program, key);
    run.run_to_end().unwrap();
    run
}

/// Nobody is in its way, so its trips take exactly as long, to the nanosecond.
#[test]
fn one_vehicle_alone_does_not_notice_the_others() {
    for battery in ["endless", "battery"] {
        let [pass, apart] = ["pass", APART].map(|meet| {
            let fleet = json!({
                "size": 1, "meet": meet, "whenFree": "goBack", "energy": battery,
                "lasts": { "value": 7, "unit": "min" },
            });
            run(compile(&fleet, &aisle(false), on_paths))
        });
        let [pass_report, mut apart_report] = [&pass, &apart].map(Simulation::report);
        let fleet = apart_report
            .blocks
            .iter_mut()
            .find_map(|it| it.fleet.as_mut());
        assert_eq!(fleet.unwrap().held_up.take(), Some(0.0));
        assert!(pass_report.left > 20, "{}", pass_report.left);
        assert_eq!(pass_report, apart_report);
        // It takes a leg for each section.
        assert!(apart.events() > 2 * pass.events());
    }
}

/// With two vehicles in a narrow aisle, one has to wait for the other. If they
/// could pass each other, they would do more.
#[test]
fn a_narrow_aisle_costs_time() {
    let floor = |narrow: bool| {
        let mut floor = aisle(false);
        floor["paths"]["p"]["narrow"] = narrow.into();
        floor
    };
    // Mostly on their way, or one could always load while the other drives.
    let quick = json!({ "from": "constant", "value": { "value": 2, "unit": "s" } });
    let fleet = |size: u32, meet: &str| json!({ "size": size, "meet": meet, "load": quick, "unload": quick });
    let trips = |size, meet, narrow| {
        let compiled = compile(&fleet(size, meet), &floor(narrow), |model, layout| {
            on_paths(model, layout);
            model["blocks"]["in"]["settings"]["every"] =
                json!({ "from": "constant", "value": { "value": 5, "unit": "s" } });
        });
        let report = run(compiled).report();
        let fleet = report.blocks.iter().find_map(|it| it.fleet).unwrap();
        (fleet.trips, fleet.held_up.unwrap_or(0.0))
    };
    let (one, _) = trips(1, APART, true);
    let (wide, waits) = trips(2, APART, false);
    let (narrow, longer) = trips(2, APART, true);
    assert_eq!(trips(2, "pass", true).0, wide);
    // Each direction has its own lane. Only at the beginning, both leave at once.
    assert!(waits < 0.001, "{waits}");
    assert!(one < narrow && narrow < wide, "{one} {narrow} {wide}");
    assert!(longer > 0.1);
}

/// Loads go straight, so only empty vehicles use the narrow aisle, and all in
/// one direction. Another link between the same places does follow the paths.
#[test]
fn a_straight_link_is_beside_the_aisle() {
    let mut floor = aisle(false);
    floor["paths"]["p"]["narrow"] = true.into();
    let quick = json!({ "from": "constant", "value": { "value": 2, "unit": "s" } });
    let fleet = json!({ "size": 3, "meet": APART, "load": quick, "unload": quick });
    let held_up = |line: &str| {
        let compiled = compile(&fleet, &floor, |model, layout| {
            model["blocks"]["in"]["settings"]["every"] =
                json!({ "from": "constant", "value": { "value": 5, "unit": "s" } });
            model["blocks"]["other"] = json!({
                "name": "Other",
                "settings": { "kind": "source", "stopAfter": 1 },
            });
            layout["blocks"]["other"] = layout["blocks"]["in"].clone();
            model["connections"]["l2"] =
                json!({ "from": "other", "to": "out", "movedBy": "trucks" });
            layout["connections"]["l"] = json!({ "line": line });
            layout["connections"]["l2"] = json!({ "line": "paths" });
        });
        let report = run(compiled).report();
        report
            .blocks
            .iter()
            .find_map(|it| it.fleet?.held_up)
            .unwrap()
    };
    let (straight, paths) = (held_up("straight"), held_up("paths"));
    assert!(straight < 0.05 && paths > 0.2, "{straight} {paths}");
}

#[test]
fn says_what_is_wrong_with_keeping_apart() {
    let fleet = json!({ "meet": APART });
    let (element, setting, message) = problem(&plain(&fleet));
    assert_eq!((element.as_str(), setting.as_str()), ("trucks", "meet"));
    assert!(message.contains("only keep apart on paths"), "{message}");
    // Without paths on their way, nobody meets.
    let straight = json!({ "meet": APART, "drives": "straight" });
    assert!(plain(&straight).program.is_some());

    let room = |value: f64, unit: &str| {
        let room = json!({ "value": value, "unit": unit });
        let fleet = json!({ "meet": APART, "room": room });
        let (_, setting, message) = problem(&compile(&fleet, &aisle(false), on_paths));
        assert_eq!(setting, "room");
        message
    };
    room(0.0, "m");
    room(3.0, "s");
    assert!(room(0.0001, "m").contains("too long"));

    // A straight link does not lead over the paths.
    let compiled = compile(&fleet, &aisle(false), |_, _| {});
    let [warning] = &compiled.diagnostics[..] else {
        panic!("{:?}", compiled.diagnostics)
    };
    assert_eq!(warning.element.as_deref(), Some("l"));
    assert_eq!(warning.setting.as_deref(), Some("line"));
    let program = compiled.program.unwrap();
    assert!(!program.links[0].ride.unwrap().on_paths);
}

/// Each copy of a hall has roads of its own, and takes the room from outside.
#[test]
fn each_copy_of_a_subsystem_has_its_own_roads() {
    let node = json!({ "x": 0, "y": 0 });
    let hall = |values: Value| {
        let settings = json!({ "kind": "subsystem", "of": "hall", "values": values });
        json!({ "name": "Hall", "settings": settings })
    };
    let wide = json!({ "room": { "value": 6, "unit": "m" } });
    let carts = json!({ "kind": "fleet", "meet": APART });
    let model = json!({
        "schemaVersion": 1,
        "name": "Halls",
        "blocks": {
            "in": { "name": "In", "settings": { "kind": "source" } },
            "h1": hall(json!({})),
            "h2": hall(wide),
            "out": { "name": "Out", "settings": { "kind": "sink" } },
        },
        "connections": {
            "a": { "from": "in", "to": "h1" },
            "b": { "from": "h1", "to": "h2" },
            "c": { "from": "h2", "to": "out" },
        },
        "subsystems": { "hall": {
            "name": "Hall",
            "settings": { "room": { "name": "Room", "block": "carts", "key": "room" } },
            "blocks": {
                "door": { "name": "Door", "settings": { "kind": "wayIn" } },
                "exit": { "name": "Exit", "settings": { "kind": "wayOut" } },
                "carts": { "name": "Carts", "settings": carts },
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
            "connections": { "l": { "line": "paths" } },
            "floor": {
                "points": { "a": { "x": 0, "y": 2 }, "b": { "x": 12, "y": 2 } },
                "paths": { "p": { "from": "a", "to": "b" } },
            },
        } },
    });
    let compiled = compile_text(&model.to_string(), &layout.to_string());
    // Only that one order at a time waits at the door for a cart.
    let expected = |it: &Diagnostic| it.setting.as_deref() == Some("movedBy");
    assert!(compiled.diagnostics.iter().all(expected));
    let roads = compiled.program.unwrap().roads;
    let lanes: Vec<_> = (roads.lanes.iter())
        .map(|it| (it.first, it.sections, it.section))
        .collect();
    assert_eq!(lanes, [(0, 4, 3.0), (4, 4, 3.0), (8, 2, 6.0), (10, 2, 6.0)]);
}

/// Places on a floor of streets with a square of 12 m between them.
type Town = (Vec<(bool, bool, bool)>, Vec<(u8, u8, u8, u8)>, u32, u8);

fn town() -> impl Strategy<Value = Town> {
    let street = (prop::bool::weighted(0.85), any::<bool>(), any::<bool>());
    let trip = (0u8..13, 0u8..13, 0u8..13, 0u8..13);
    (
        prop::collection::vec(street, 12),
        prop::collection::vec(trip, 1..5),
        1u32..14,
        2u8..5,
    )
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(300))]

    /// On any floor, a run ends as it should, or says that vehicles are stuck.
    /// Then some of them are.
    #[test]
    fn whole_models_run_or_say_who_is_stuck((streets, trips, size, room) in town()) {
        let mut points = json!({});
        let mut paths = json!({});
        let mut add = |i: usize, from: String, to: String| {
            let (is_there, narrow, _) = streets[i];
            if is_there {
                paths[i.to_string()] = json!({ "from": from, "to": to, "narrow": narrow });
            }
        };
        for x in 0..3 {
            for y in 0..3 {
                points[format!("{x}{y}")] = json!({ "x": x * 6, "y": y * 6 });
                if x < 2 {
                    add(x * 3 + y, format!("{x}{y}"), format!("{}{y}", x + 1));
                }
                if y < 2 {
                    add(6 + y * 3 + x, format!("{x}{y}"), format!("{x}{}", y + 1));
                }
            }
        }
        let floor = json!({ "points": points, "paths": paths });
        let fleet = json!({
            "size": size, "meet": APART, "room": { "value": room, "unit": "m" },
            "whenFree": "goBack",
        });
        let node = json!({ "x": 0, "y": 0 });
        let compiled = compile(&fleet, &floor, |model, layout| {
            on_paths(model, layout);
            for (i, (x0, y0, x1, y1)) in trips.iter().enumerate() {
                let (from, to) = (format!("from{i}"), format!("to{i}"));
                let every = json!({ "from": "exponential", "mean": { "value": 20, "unit": "s" } });
                model["blocks"][&from] =
                    json!({ "name": "In", "settings": { "kind": "source", "every": every } });
                model["blocks"][&to] = json!({ "name": "Out", "settings": { "kind": "sink" } });
                let link = format!("l{i}");
                model["connections"][&link] =
                    json!({ "from": from, "to": to, "movedBy": "trucks" });
                layout["connections"][&link] = json!({ "line": "paths" });
                layout["blocks"][&from] = json!({ "x": x0, "y": y0, "outNode": node });
                layout["blocks"][&to] = json!({ "x": x1, "y": y1, "inNode": node });
            }
        });
        let Some(program) = compiled.program else {
            let (_, setting, message) = problem(&compiled);
            let is_lost = message.contains("do not lead") || message.contains("No path leads");
            prop_assert!(is_lost || setting == "meet", "{}", message);
            return Ok(());
        };
        let key = RunKey { seed: 1, replication: 0 };
        let mut run = Simulation::new(program, key);
        let end = run.run_to_end();
        let stuck = run.vehicles().filter(|it| it.is_stuck).count();
        match end {
            Ok(()) => prop_assert_eq!(stuck, 0),
            Err(error) => {
                prop_assert!(error.message.contains("in each other's way"), "{}", error);
                prop_assert_eq!(error.elements, ["trucks"]);
                prop_assert!(stuck > 1);
            }
        }
    }
}
