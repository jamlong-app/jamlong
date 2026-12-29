//! What a model costs, against amounts worked out by hand.

use serde_json::{Value, json};
use sim_compiler::compile_text;
use sim_core::engine::{Report, RunKey, Simulation};
use sim_core::program::Program;
use sim_core::time::SimTime;
use sim_schema::diagnostics::{Diagnostic, Severity};
use sim_stats::{CostParts, CostReport, CostRow};

const LAYOUT: &str = r#"{"schemaVersion": 4, "blocks": {}, "connections": {}}"#;

fn link(from: &str, to: &str, metres: f64) -> Value {
    let length = json!({"value": metres, "unit": "m"});
    json!({
        "from": from, "to": to, "speed": {"value": 1, "unit": "m/s"},
        "distance": {"mode": "typed", "length": length},
    })
}

/// 4 orders, one every 10 min from 00:10. The first link takes 1 min, so they
/// are at the queue after 11, 21, 31 and 41 min. One worker takes 30 min for
/// each, and begins after 11, 41, 71 and 101 min. One order may wait at the desk,
/// so the queue holds them for 0, 0, 10 and 30 min. The day has 8 hours.
fn line() -> Value {
    let mut to_queue = link("in", "wait", 60.0);
    to_queue["costs"] = json!({"eachOrder": {"amount": "0.25"}});
    json!({
        "schemaVersion": 4, "name": "By hand", "run": {"start": "00:00", "stop": "08:00"},
        "currency": "eur",
        "currencies": {
            "eur": {"name": "EUR", "sign": "€"},
            "usd": {"name": "USD", "sign": "$", "worth": 0.5},
        },
        "blocks": {
            "in": {
                "name": "In",
                "settings": {"kind": "source", "every": "10 min", "stopAfter": 4},
                "costs": {"eachOrder": {"amount": "2"}},
            },
            "wait": {
                "name": "Wait", "settings": {"kind": "queue"},
                "costs": {"orderHour": {"amount": "6"}},
            },
            "desk": {
                "name": "Desk",
                "settings": {"kind": "service", "time": "30 min", "maxWaiting": 1},
                "costs": {"workerHour": {"amount": "12"}, "eachOrder": {"amount": "1.50"}},
            },
            "out": {
                "name": "Out", "settings": {"kind": "sink"},
                "costs": {"eachOrder": {"amount": "3"}},
            },
        },
        "connections": {
            "l1": to_queue, "l2": link("wait", "desk", 0.0), "l3": link("desk", "out", 0.0),
        },
    })
}

fn compile(model: &Value) -> (Option<Program>, Vec<Diagnostic>) {
    let found = compile_text(&model.to_string(), LAYOUT);
    (found.program, found.diagnostics)
}

#[track_caller]
fn begin(model: &Value) -> Simulation {
    let (program, problems) = compile(model);
    let program = program.unwrap_or_else(|| panic!("{problems:#?}"));
    assert_eq!(problems, []);
    let key = RunKey {
        seed: 1,
        replication: 0,
    };
    Simulation::new(program, key)
}

#[track_caller]
fn run(model: &Value) -> Report {
    let mut run = begin(model);
    run.run_to_end().unwrap();
    run.report()
}

#[track_caller]
fn costs(model: &Value) -> CostReport {
    run(model).costs.expect("something costs money")
}

#[track_caller]
fn row<'a>(costs: &'a CostReport, id: &str) -> &'a CostRow {
    let found = costs.rows.iter().find(|it| it.id == id);
    found.unwrap_or_else(|| panic!("no {id} in {costs:#?}"))
}

#[track_caller]
fn same(found: CostParts, [work, idle, orders, keep]: [f64; 4]) {
    let near = |a: f64, b: f64| (a - b).abs() < 1e-9;
    let is_same = near(found.work, work)
        && near(found.idle, idle)
        && near(found.orders, orders)
        && near(found.keep, keep);
    assert!(is_same, "{found:?} is not {:?}", [work, idle, orders, keep]);
}

#[track_caller]
fn near(found: f64, wanted: f64) {
    assert!((found - wanted).abs() < 1e-9, "{found} is not {wanted}");
}

#[test]
fn every_kind_of_cost_by_hand() {
    let found = costs(&line());
    same(row(&found, "in").parts, [0.0, 0.0, 8.0, 0.0]);
    same(row(&found, "l1").parts, [0.0, 0.0, 1.0, 0.0]);
    same(row(&found, "wait").parts, [0.0, 0.0, 0.0, 4.0]);
    // 2 h at work and 6 h without work, and four times 1.50.
    same(row(&found, "desk").parts, [24.0, 72.0, 6.0, 0.0]);
    same(row(&found, "out").parts, [0.0, 0.0, 12.0, 0.0]);
    near(found.all().total(), 127.0);
    assert_eq!(found.each(), Some(31.75));
    // The orders themselves cost everything but the idle time.
    let own = found.types.iter().flat_map(|it| &it.at);
    near(own.map(|it| it.1.total()).sum(), 55.0);
}

#[test]
fn grows_with_time() {
    let mut half = begin(&line());
    // After 56 min the worker has worked for 45 min.
    half.run_for(SimTime::from_seconds(56.0 * 60.0).unwrap(), u64::MAX)
        .unwrap();
    let found = half.report().costs.unwrap();
    same(row(&found, "desk").parts, [9.0, 2.2, 3.0, 0.0]);
    // The fourth order has been in the queue since 41 min, and the third since
    // 31 min until it could go to the desk at 41 min.
    near(row(&found, "wait").parts.keep, 2.5);

    let found = costs(&line());
    assert_eq!(found.growth.len(), 9);
    near(found.growth[1].0, 3600.0);
    near(found.growth[8].1.total(), 127.0);
    near(found.growth[8].1.total() - found.growth[7].1.total(), 12.0);
    // The pieces in which it runs change nothing.
    let mut pieces = begin(&line());
    for i in 1..=77 {
        let time = SimTime::from_seconds(f64::from(i) * 400.0).unwrap();
        pieces.run_for(time, u64::MAX).unwrap();
    }
    pieces.run_to_end().unwrap();
    assert_eq!(pieces.report().costs.unwrap(), found);
}

#[test]
fn a_warm_up_leaves_out_what_was_before() {
    let mut run = begin(&line());
    let hour = SimTime::from_seconds(3600.0).unwrap();
    run.run_for(hour, u64::MAX).unwrap();
    run.restart_statistics();
    run.run_to_end().unwrap();
    let found = run.report().costs.unwrap();
    // 49 min of work until 60 min, and 71 min after it. The third and the fourth
    // order come after that, and the fourth is in the queue until 71 min.
    same(row(&found, "desk").parts, [14.2, 69.8, 3.0, 0.0]);
    near(row(&found, "wait").parts.keep, 1.1);
    assert!(!found.rows.is_empty() && found.finished == 3);
    assert_eq!(found.growth[0], (3600.0, CostParts::default()));
}

#[test]
fn workers_are_paid_for_all_hours_or_only_at_work() {
    let desk = |change: &dyn Fn(&mut Value)| {
        let mut model = line();
        change(&mut model);
        let found = costs(&model);
        row(&found, "desk").parts
    };
    let at_work = desk(&|m| m["blocks"]["desk"]["costs"]["paid"] = json!("atWork"));
    same(at_work, [24.0, 0.0, 6.0, 0.0]);
    // Two workers are there for 16 hours together.
    let two = desk(&|m| m["blocks"]["desk"]["settings"]["workers"] = json!(2));
    same(two, [24.0, 14.0 * 12.0, 6.0, 0.0]);
    // A shift until 01:00. The order that was begun at 41 min is finished at 71
    // min, and so long the worker is paid.
    let shift = desk(&|m| {
        let days = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
        let hours = json!([{"days": days, "times": [
            {"from": "00:00", "level": 1}, {"from": "01:00", "level": 0},
        ]}]);
        m["schedules"] = json!({"s": {"name": "Short", "hours": hours}});
        m["blocks"]["desk"]["settings"]["schedule"] = json!("s");
    });
    same(shift, [12.0, 2.2, 3.0, 0.0]);
    // Blocked workers have nothing to do. Every trip on from the desk takes 60
    // min and only one can be on its way, so the second order is held until 101
    // min. Nothing changes for the time at work.
    let blocked = desk(&|m| {
        m["connections"]["l3"] = link("desk", "out", 3600.0);
        m["connections"]["l3"]["maxMoving"] = json!(1);
        m["blocks"]["desk"]["settings"]["maxFinished"] = json!(0);
    });
    same(blocked, [24.0, 72.0, 6.0, 0.0]);
}

/// Orders take workers along from a pool.
fn with_pool(settings: &Value) -> Value {
    let mut model = line();
    let blocks = model["blocks"].as_object_mut().unwrap();
    blocks.remove("wait");
    blocks.remove("desk");
    for it in blocks.values_mut() {
        it.as_object_mut().unwrap().remove("costs");
    }
    blocks.insert(
        "crew".into(),
        json!({
            "name": "Crew", "settings": {"kind": "resourcePool", "size": 2},
            "costs": {"workerHour": {"amount": "10"}, "eachOrder": {"amount": "0.50"}},
        }),
    );
    let names = settings.as_object().unwrap().keys();
    let all: Vec<&str> = std::iter::once("in")
        .chain(names.map(String::as_str))
        .chain(["out"])
        .collect();
    model["connections"] = json!({});
    for (i, ends) in all.windows(2).enumerate() {
        model["connections"][format!("l{i}")] = link(ends[0], ends[1], 0.0);
    }
    for (id, it) in settings.as_object().unwrap() {
        model["blocks"][id] = json!({"name": id, "settings": it});
    }
    model
}

#[test]
fn a_pool_costs_what_its_workers_do_anywhere() {
    // Each of the four takes both for 15 min.
    let seized = with_pool(&json!({
        "a": {"kind": "seize", "pool": "crew", "perOrder": 2},
        "b": {"kind": "delay", "time": "15 min"},
        "c": {"kind": "release", "pool": "crew"},
    }));
    let served = with_pool(&json!({
        "a": {"kind": "service", "pool": "crew", "perOrder": 2, "time": "15 min"},
    }));
    for model in [seized, served] {
        let found = costs(&model);
        same(row(&found, "crew").parts, [20.0, 140.0, 4.0, 0.0]);
        // All of that work was for the orders.
        same(found.types[0].at[0].1, [20.0, 0.0, 4.0, 0.0]);
        assert_eq!(found.finished, 4);
    }
}

#[test]
fn a_repair_costs_its_stop_and_its_crew() {
    let mut model = line();
    model["blocks"]["stop"] = json!({
        "name": "Stop",
        "settings": {
            "kind": "downtime", "stops": "desk", "every": "3 h", "lasts": "30 min",
            "pool": "crew", "crew": 1,
        },
        "costs": {"eachOrder": {"amount": "50"}},
    });
    model["blocks"]["crew"] = json!({
        "name": "Crew", "settings": {"kind": "resourcePool", "size": 1},
        "costs": {"workerHour": {"amount": "10"}, "paid": "atWork"},
    });
    let found = costs(&model);
    // It stops at 3:00 and at 6:30.
    same(row(&found, "stop").parts, [0.0, 0.0, 100.0, 0.0]);
    same(row(&found, "crew").parts, [10.0, 0.0, 0.0, 0.0]);
    // Nobody at the desk goes home because of it.
    same(row(&found, "desk").parts, [24.0, 72.0, 6.0, 0.0]);
}

#[test]
fn a_load_shares_its_cost_and_parts_hand_theirs_on() {
    let mut model = line();
    model["blocks"]["pack"] = json!({
        "name": "Pack", "settings": {"kind": "batch", "size": 2},
        "costs": {"eachOrder": {"amount": "8"}},
    });
    model["blocks"]["open"] = json!({"name": "Open", "settings": {"kind": "unbatch"}});
    model["connections"]["l3"] = link("desk", "pack", 0.0);
    model["connections"]["l4"] = link("pack", "open", 1800.0);
    model["connections"]["l4"]["costs"] = json!({"orderHour": {"amount": "4"}});
    model["connections"]["l5"] = link("open", "out", 0.0);
    let found = costs(&model);
    // Two loads, each half an hour on its way.
    same(row(&found, "pack").parts, [0.0, 0.0, 16.0, 0.0]);
    same(row(&found, "l4").parts, [0.0, 0.0, 0.0, 4.0]);
    let own: f64 = found.types[0].at.iter().map(|it| it.1.total()).sum();
    near(own, found.all().total() - found.all().idle);
    assert_eq!(found.finished, 4);

    // Each of the four gets a part, with what that has cost.
    let mut joined = line();
    joined["blocks"]["parts"] = json!({
        "name": "Parts",
        "settings": {"kind": "source", "every": "10 min", "stopAfter": 4},
        "costs": {"eachOrder": {"amount": "5"}},
    });
    joined["blocks"]["join"] = json!({"name": "Join", "settings": {"kind": "combine"}});
    joined["connections"]["l3"] = link("desk", "join", 0.0);
    joined["connections"]["l4"] = link("join", "out", 0.0);
    joined["connections"]["p1"] = link("parts", "join", 0.0);
    joined["connections"]["p1"]["entranceOrder"] = json!(1);
    let found = costs(&joined);
    assert_eq!(found.finished, 4);
    near(found.all().total(), 147.0);
    let own: f64 = found.types[0].at.iter().map(|it| it.1.total()).sum();
    near(own, 75.0);
}

#[test]
fn a_vehicle_works_from_the_call_to_the_delivery() {
    let mut model = line();
    model["blocks"]["cars"] = json!({
        "name": "Cars",
        "settings": {
            "kind": "fleet", "size": 1, "speed": {"value": 1, "unit": "m/s"},
            "load": "1 min", "unload": "2 min",
        },
        "costs": {"workerHour": {"amount": "60"}, "eachOrder": {"amount": "1"}, "paid": "atWork"},
    });
    model["connections"]["l3"]["movedBy"] = json!("cars");
    let layout = json!({
        "schemaVersion": 4, "connections": {},
        "blocks": {
            "in": {"x": 0, "y": 0}, "wait": {"x": 0, "y": 0}, "desk": {"x": 0, "y": 0},
            "out": {"x": 0, "y": 0}, "cars": {"x": 0, "y": 0},
        },
    });
    let found = compile_text(&model.to_string(), &layout.to_string());
    let program = found
        .program
        .unwrap_or_else(|| panic!("{:#?}", found.diagnostics));
    let key = RunKey {
        seed: 1,
        replication: 0,
    };
    let mut run = Simulation::new(program, key);
    run.run_to_end().unwrap();
    let report = run.report();
    let found = report.costs.unwrap();
    let cars = row(&found, "cars").parts;
    assert_eq!((cars.idle, cars.orders), (0.0, 4.0));
    // The way without a load depends on where the nodes are.
    let busy = report.pools[0].in_use * 8.0 * 60.0;
    near(cars.work, busy);
    assert!(cars.work >= 4.0 * 3.0, "{cars:?}");
    let own = found.types[0]
        .at
        .iter()
        .find(|it| found.rows[it.0].id == "cars");
    near(own.unwrap().1.work, cars.work);
}

#[test]
fn a_place_in_a_storage_costs_as_long_as_it_is_taken() {
    let mut model = line();
    model["blocks"]["racks"] = json!({
        "name": "Racks",
        "settings": {"kind": "storage"},
        "costs": {"orderHour": {"amount": "1"}, "eachOrder": {"amount": "2"}},
    });
    model["blocks"]["put"] = json!({
        "name": "Put", "settings": {"kind": "store", "storage": "racks"},
        "costs": {"eachOrder": {"amount": "0.10"}},
    });
    model["connections"]["l3"] = link("desk", "put", 0.0);
    model["blocks"].as_object_mut().unwrap().remove("out");
    // Nothing takes them out again, which is only a warning.
    let (program, _) = compile(&model);
    let key = RunKey {
        seed: 1,
        replication: 0,
    };
    let mut run = Simulation::new(program.unwrap(), key);
    run.run_to_end().unwrap();
    let report = run.report();
    let found = report.costs.unwrap();
    let racks = row(&found, "racks").parts;
    assert_eq!(racks.orders, 8.0);
    near(row(&found, "put").parts.orders, 0.4);
    // The desk is done after 41, 71, 101 and 131 min. From when a machine has put
    // them away, they stay until 480 min. The storage counts by itself: a place
    // is in use from when a machine sets out, which then works for so long.
    let storage = report.blocks.iter().find_map(|it| it.storage.as_ref());
    let storage = storage.unwrap();
    let busy = 1.0 - storage.shares.unwrap()[0];
    near(racks.keep, (storage.used.0 - busy) * 8.0);
    assert!((26.2..1576.0 / 60.0).contains(&racks.keep), "{racks:?}");
}

#[test]
fn amounts_can_depend_on_the_order_and_on_inputs() {
    let mut model = line();
    model["parameters"] = json!({
        "p1": {"name": "wage", "value": {"value": 8, "unit": ""}},
    });
    model["attributes"] = json!({
        "a1": {"name": "Lines", "measures": "number", "default": "4"},
    });
    model["blocks"]["desk"]["costs"] = json!({
        "workerHour": {"amount": "wage * 1.5"},
        "eachOrder": {"amount": "entity.lines * 0.2 + 0.7"},
    });
    let found = costs(&model);
    same(row(&found, "desk").parts, [24.0, 72.0, 6.0, 0.0]);
}

#[test]
fn amounts_are_converted_to_the_currency_of_the_model() {
    let mut model = line();
    model["attributes"] = json!({
        "a1": {"name": "Lines", "measures": "number", "default": "4"},
    });
    model["blocks"]["out"]["costs"]["eachOrder"] = json!({"amount": "3", "currency": "usd"});
    model["blocks"]["in"]["costs"]["eachOrder"] =
        json!({"amount": "entity.lines", "currency": "usd"});
    model["blocks"]["desk"]["costs"]["budget"] = json!({"amount": "180", "currency": "usd"});
    let found = costs(&model);
    near(row(&found, "out").parts.orders, 6.0);
    near(row(&found, "in").parts.orders, 8.0);
    assert_eq!(row(&found, "desk").budget, Some(90.0));
}

#[test]
fn costs_never_change_a_run() {
    let mut without = line();
    for list in ["blocks", "connections"] {
        for it in without[list].as_object_mut().unwrap().values_mut() {
            it.as_object_mut().unwrap().remove("costs");
        }
    }
    let (mut a, mut b) = (begin(&line()), begin(&without));
    a.run_to_end().unwrap();
    b.run_to_end().unwrap();
    assert_eq!(a.trace_hash(), b.trace_hash());
    let with = a.report();
    let without = b.report();
    assert_eq!(without.costs, None);
    assert_eq!(
        Report {
            costs: None,
            ..with
        },
        without
    );
}

#[test]
fn a_mistake_is_a_warning_and_costs_nothing() {
    let problem = |amount: Value, field: &str| -> String {
        let mut model = line();
        model["blocks"]["desk"]["costs"][field] = amount;
        let (program, problems) = compile(&model);
        assert!(program.is_some(), "{problems:#?}");
        let [found] = &problems[..] else {
            panic!("{problems:#?}")
        };
        assert_eq!(found.severity, Severity::Warning);
        assert_eq!(found.element.as_deref(), Some("desk"));
        assert_eq!(found.setting, Some(format!("costs.{field}")));
        found.message.clone()
    };
    let amount = |text: &str| json!({"amount": text});
    let found = [
        problem(amount("5 min"), "eachOrder"),
        problem(amount("uniform(1, 2)"), "eachOrder"),
        problem(amount("pay"), "workerHour"),
        problem(amount("entity.lines"), "workerHour"),
        problem(json!({"amount": "1", "currency": "x"}), "budget"),
    ];
    assert_eq!(
        found,
        [
            "This needs an amount without a unit, such as 12.50",
            "An amount cannot vary by chance",
            "\"pay\" is not known here",
            "This cannot depend on an attribute of the entity",
            "The currency of this no longer exists",
        ]
    );
    let mut model = line();
    let usd = model["currencies"]["usd"].as_object_mut().unwrap();
    usd.remove("worth");
    // Nobody uses it, so nobody has to know.
    assert_eq!(compile(&model).1, []);
    model["blocks"]["out"]["costs"]["eachOrder"]["currency"] = json!("usd");
    let (_, problems) = compile(&model);
    assert_eq!(problems.len(), 1);
    assert_eq!(
        problems[0].message,
        "Say what 1 USD is worth, under Currencies"
    );
}

#[test]
fn statistics_measure_costs() {
    let mut model = line();
    model["groups"] = json!({"g": {"name": "Both", "items": ["desk", "wait"]}});
    model["statistics"] = json!({
        "s1": {"name": "All", "measures": {"kind": "cost"}},
        "s2": {"name": "Two", "measures": {"kind": "cost", "at": "g"}},
        "s3": {"name": "Trips", "measures": {"kind": "cost", "at": "l1"}},
        "s4": {
            "name": "Each", "measures": {"kind": "costOfOrder"},
            "target": {"value": 13, "unit": ""},
        },
        "s5": {
            "name": "Share",
            "measures": {"kind": "formula", "formula": "total(\"Two\") / total(\"All\")"},
        },
        "s6": {
            "name": "Half",
            "measures": {"kind": "formula", "formula": "average(\"Each\") * 2"},
        },
    });
    let found = run(&model).statistics;
    let averages: Vec<f64> = found.iter().map(|it| it.found.average.unwrap()).collect();
    near(averages[0], 127.0);
    near(averages[1], 106.0);
    near(averages[2], 1.0);
    // 12.75 for each, and 1 and 3 for the wait of the last two.
    near(averages[3], 13.75);
    assert_eq!(found[3].found.within, Some(0.5));
    near(averages[4], 106.0 / 127.0);
    near(averages[5], 27.5);
    let shows: Vec<_> = found.iter().map(|it| format!("{:?}", it.shows)).collect();
    assert_eq!(
        shows,
        ["Money", "Money", "Money", "Money", "Number", "Money"]
    );
}
