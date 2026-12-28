//! The parts of the domain packs, against results worked out by hand.

use serde_json::{Value, json};
use sim_core::engine::Report;
use sim_experiments::{describe, prepare, replicate};

const PACKS: [(&str, &str, &str); 2] = [
    (
        "warehousing",
        include_str!("../../../packages/domain-packs/warehousing/model.json"),
        include_str!("../../../packages/domain-packs/warehousing/layout.json"),
    ),
    (
        "manufacturing",
        include_str!("../../../packages/domain-packs/manufacturing/model.json"),
        include_str!("../../../packages/domain-packs/manufacturing/layout.json"),
    ),
];

fn minutes(value: f64) -> Value {
    json!({"from": "constant", "value": {"value": value, "unit": "min"}})
}

/// From minute 10 on, more than anybody can handle. That leaves 590 min.
fn plenty() -> Value {
    json!({"every": minutes(10.0), "atATime": 100})
}

/// In minutes, for those that left.
fn average(report: &Report) -> f64 {
    let seconds = report.time_in_system.mean().unwrap();
    (seconds / 60.0 * 1e6).round() / 1e6
}

/// Runs a part for ten hours with these values, orders from one Source for each
/// of its ways in, and a Sink.
fn run_part(id: &str, values: &Value, sources: &[(&str, Value)]) -> Report {
    let (_, model, layout) = PACKS.iter().find(|(of, ..)| id.starts_with(of)).unwrap();
    let [mut model, mut layout]: [Value; 2] =
        [model, layout].map(|it| serde_json::from_str(it).unwrap());
    let none = json!({"mode": "typed", "length": {"value": 0, "unit": "m"}});
    let has_out = model["subsystems"][id]["blocks"].get("out").is_some();
    let mut blocks = json!({
        "part": {"name": "Part", "settings": {"kind": "subsystem", "of": id, "values": values}},
    });
    let mut links = json!({});
    if has_out {
        blocks["end"] = json!({"name": "End", "settings": {"kind": "sink"}});
        links["z"] = json!({"from": "part", "fromWay": "out", "to": "end", "distance": none});
    }
    for (way, source) in sources {
        let mut settings = json!({"kind": "source"});
        for (key, value) in source.as_object().unwrap() {
            settings[key] = value.clone();
        }
        blocks[format!("s-{way}")] = json!({"name": way, "settings": settings});
        links[way] =
            json!({"from": format!("s-{way}"), "to": "part", "toWay": way, "distance": none});
    }
    model["run"] = json!({"start": "08:00", "stop": "18:00"});
    (model["blocks"], model["connections"]) = (blocks, links);
    (layout["blocks"], layout["connections"]) = (json!({}), json!({}));
    let (program, _) = prepare(&model.to_string(), &layout.to_string())
        .unwrap_or_else(|problems| panic!("{id}: {}", describe(&problems)));
    replicate(&program, 42, 0).unwrap()
}

#[test]
fn packs_are_complete_and_need_no_script() {
    for (pack, model, layout) in PACKS {
        let (program, warnings) = prepare(model, layout).unwrap_or_else(|p| panic!("{p:?}"));
        assert!(warnings.is_empty(), "{pack}: {}", describe(&warnings));
        let [model, layout]: [Value; 2] =
            [model, layout].map(|it| serde_json::from_str(it).unwrap());
        assert!(
            !model.to_string().contains(r#""logic""#),
            "{pack} has logic"
        );
        let floor = model["blocks"].as_object().unwrap();
        for (id, part) in model["subsystems"].as_object().unwrap() {
            assert!(id.starts_with(&format!("{pack}-")), "{id}");
            assert!(
                part["notes"].as_str().is_some_and(|it| it.len() > 20),
                "{id}"
            );
            assert!(
                floor.values().any(|it| it["settings"]["of"] == **id),
                "{id}"
            );
            let places = &layout["subsystems"][id]["blocks"];
            for block in part["blocks"].as_object().unwrap().keys() {
                assert!(places.get(block).is_some(), "{id} has no place for {block}");
            }
            // Everything that it shows can be set, and is set in the part. Only
            // the type of its orders is not, since a pack has no types.
            for (key, shown) in part["settings"].as_object().unwrap() {
                let of = &part["blocks"][shown["block"].as_str().unwrap()]["settings"];
                let name = shown["key"].as_str().unwrap();
                let is_set = of.get(name).is_some() || name == "entityType";
                assert!(is_set, "{id}: {key}");
            }
        }
        for replication in 0..20 {
            let report = replicate(&program, 7, replication).unwrap();
            assert!(report.left > 0);
            let gone = report.left + report.used + report.lost + report.inside;
            assert_eq!(report.created, gone, "{pack}, {replication}");
        }
    }
}

/// Two doors finish two pallets each 4 min. The check needs 3 min for each, so
/// it goes on without a pause from minute 4 to minute 34. The average of 7, 10,
/// …, 34 is 20.5 min.
#[test]
fn a_receiving_dock_unloads_and_checks() {
    let values = json!({
        "every": minutes(60.0), "pallets": 10, "doors": 2, "unload": minutes(4.0),
        "checkers": 1, "check": minutes(3.0),
    });
    let report = run_part("warehousing-receivingDock", &values, &[]);
    assert_eq!(average(&report), 20.5);
    assert_eq!(report.left, report.created - report.inside);
}

/// Orders at minute 65, 75, …, 115 wait for the wave at 120. One picker finishes
/// them at 125, 130, …, 150, which makes 285 min for all six. The first wave has
/// only five of them, and 200 min. Nine waves are through before minute 600.
#[test]
fn waves_start_together() {
    let values = json!({
        "every": {"value": 60, "unit": "min"}, "pickers": 1, "time": minutes(5.0),
    });
    let orders = json!({"every": minutes(10.0), "startAfter": {"value": 5, "unit": "min"}});
    let report = run_part("warehousing-wavePicking", &values, &[("in", orders)]);
    assert_eq!(report.left, 5 + 8 * 6);
    let expected: f64 = (200.0 + 8.0 * 285.0) / 53.0;
    assert!((average(&report) - expected).abs() < 1e-6);
}

/// The tour begins with the sixth order, 25 min after the first, takes 20 min,
/// and sorting takes 1 min for each. Order j waits 46 - 4j min: 36 on average.
#[test]
fn a_tour_takes_several_orders() {
    let values = json!({
        "orders": 6, "pickers": 1, "tour": minutes(20.0), "sorters": 1, "sort": minutes(1.0),
    });
    let orders = json!({"every": minutes(5.0)});
    let report = run_part("warehousing-batchPicking", &values, &[("in", orders)]);
    assert_eq!(average(&report), 36.0);
}

/// Two packers finish two orders each 4 min, and the scales need half a
/// minute. Of 590 min, the last pair that is through leaves the packers after 588.
#[test]
fn packing_is_as_fast_as_its_packers() {
    let values = json!({
        "packers": 2, "time": minutes(4.0), "scales": 1, "weigh": minutes(0.5),
    });
    let report = run_part("warehousing-packing", &values, &[("in", plenty())]);
    assert_eq!(report.left, 2 * 147);
}

/// Each door loads 16 trucks in 590 min, if one takes 35.
#[test]
fn a_shipping_dock_sends_full_trucks() {
    let values = json!({"orders": 20, "doors": 2, "time": minutes(35.0)});
    let report = run_part("warehousing-shippingDock", &values, &[("in", plenty())]);
    assert_eq!(report.left, 2 * 16 * 20);
}

/// A machine that works for 100 min and is repaired for 20 works 500 of 590
/// min. At 7 min for each part, that makes 71.
#[test]
fn a_workstation_loses_the_time_of_its_repairs() {
    let values = json!({
        "time": minutes(7.0), "machines": 1, "runs": minutes(100.0), "repair": minutes(20.0),
        "setup": {"value": 0, "unit": "min"},
    });
    let report = run_part("manufacturing-workstation", &values, &[("in", plenty())]);
    assert_eq!(report.left, 71);
}

/// One machine makes a part each 6.5 min. With many, the operator is what
/// limits them: 1.5 min of work for each part.
#[test]
fn an_operator_limits_how_many_machines_help() {
    let made = |machines: u32| {
        let values = json!({
            "machines": machines, "operators": 1,
            "load": minutes(1.0), "runs": minutes(5.0), "unload": minutes(0.5),
        });
        let source = [("in", plenty())];
        run_part("manufacturing-operatedMachine", &values, &source).left
    };
    assert_eq!(made(1), 90);
    let most = made(6);
    assert!((385..=393).contains(&most), "{most}");
    assert!(made(3) > 2 * 90);
}

/// Two people with 6 min of work for each part finish one each 3 min.
#[test]
fn people_in_a_cell_are_always_busy() {
    let values = json!({
        "people": 2, "most": 4,
        "first": minutes(2.0), "second": minutes(3.0), "third": minutes(1.0),
    });
    let report = run_part("manufacturing-workCell", &values, &[("in", plenty())]);
    assert!((190..=196).contains(&report.left), "{}", report.left);
}

/// If every second part is good, each is inspected twice on average.
#[test]
fn parts_are_inspected_until_they_are_good() {
    let values = json!({
        "good": 50, "inspectors": 1, "time": minutes(0.1), "repairers": 50, "repair": minutes(1.0),
    });
    let parts = json!({"every": minutes(0.3)});
    let report = run_part("manufacturing-inspection", &values, &[("in", parts)]);
    let inspected = report.blocks.iter().find(|it| it.id == "part/inspect");
    let times = inspected.unwrap().entered as f64 / report.left as f64;
    // Of 2,000 parts, with a standard error of 0.03.
    assert!((1.9..2.1).contains(&times), "{times}");
}

/// One worker builds 84 products in 590 min, if one takes 7, out of 3 parts each.
/// The parts of the next one are in it already.
#[test]
fn an_assembly_uses_up_its_parts() {
    let values = json!({"parts": 3, "workers": 1, "time": minutes(7.0)});
    let all = [("base", plenty()), ("parts", plenty())];
    let report = run_part("manufacturing-assemblyStation", &values, &all);
    assert_eq!(report.left, 84);
    assert_eq!(report.used, 3 * 85);
}
