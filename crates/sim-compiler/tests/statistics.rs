//! What a model measures under names of its own, and groups of objects, against
//! results worked out by hand.

use serde_json::{Value, json};
use sim_compiler::compile_text;
use sim_core::engine::{Report, RunKey, Simulation};
use sim_core::time::SimTime;
use sim_schema::diagnostics::{Diagnostic, Severity};
use sim_stats::Overview;

const LAYOUT: &str = r#"{"schemaVersion": 4, "blocks": {}, "connections": {}}"#;

fn link(from: &str, to: &str) -> Value {
    let length = json!({"value": 0, "unit": "m"});
    json!({"from": from, "to": to, "distance": {"mode": "typed", "length": length}})
}

/// Four orders come at once each hour from 01:00 to 03:00. A desk takes 10 min
/// for each, so they wait 0, 10, 20 and 30 min. Then a press with two places
/// takes 30 min. The day ends at 04:00, when nobody is there.
fn model() -> Value {
    json!({
        "schemaVersion": 4, "name": "Shop", "run": {"start": "00:00", "stop": "04:00"},
        "entityTypes": {
            "t1": {"name": "Rush", "color": "#aa0000"},
            "t2": {"name": "Plain", "color": "#0000aa"},
        },
        "blocks": {
            "in": {"name": "Orders", "settings": {"kind": "source", "every": "1 h", "atATime": 4}},
            "desk": {"name": "Desk", "settings": {"kind": "service", "time": "10 min"}},
            "press": {"name": "Press", "settings": {"kind": "service", "time": "30 min", "workers": 2}},
            "out": {"name": "Out", "settings": {"kind": "sink"}},
        },
        "connections": {
            "l1": link("in", "desk"), "l2": link("desk", "press"), "l3": link("press", "out"),
        },
        "groups": {"g1": {"name": "Tables", "items": ["desk", "press"]}},
    })
}

fn compile(model: &Value) -> (Option<sim_core::program::Program>, Vec<Diagnostic>) {
    let found = compile_text(&model.to_string(), LAYOUT);
    (found.program, found.diagnostics)
}

#[track_caller]
fn run(model: &Value) -> Report {
    let (program, problems) = compile(model);
    let program = program.unwrap_or_else(|| panic!("{problems:#?}"));
    let mut run = Simulation::new(
        program,
        RunKey {
            seed: 1,
            replication: 0,
        },
    );
    run.run_to_end().unwrap();
    run.report()
}

/// With one statistic for each of these.
fn with(mut model: Value, all: &[Value]) -> Value {
    for (i, measures) in all.iter().enumerate() {
        let id = format!("s{i:02}");
        model["statistics"][&id] = json!({"name": format!("S{i}"), "measures": measures});
    }
    model
}

#[track_caller]
fn found(model: &Value) -> Vec<Overview> {
    let (_, problems) = compile(model);
    assert_eq!(problems, []);
    run(model)
        .statistics
        .into_iter()
        .map(|it| it.found)
        .collect()
}

/// Averages, in minutes.
fn minutes(all: &[Overview]) -> Vec<f64> {
    let round = |it: f64| (it / 60.0 * 1e6).round() / 1e6;
    all.iter().map(|it| round(it.average.unwrap())).collect()
}

#[test]
fn times_and_numbers_by_hand() {
    let mut model = with(
        model(),
        &[
            json!({"kind": "timeInModel"}),
            json!({"kind": "timeBetween", "from": "desk", "to": "press"}),
            json!({"kind": "timeWaiting", "at": "desk"}),
            json!({"kind": "timeWaiting", "at": "press"}),
            json!({"kind": "timeWaiting", "at": "g1"}),
            json!({"kind": "timeWaiting"}),
            json!({"kind": "timeAtWork", "at": "g1"}),
            json!({"kind": "ordersThere", "at": "desk"}),
            json!({"kind": "ordersThere", "at": "g1"}),
            json!({"kind": "workersBusy", "at": "desk"}),
            json!({"kind": "workersBusy"}),
        ],
    );
    model["statistics"]["s00"]["target"] = json!({"value": 50, "unit": "min"});
    let all = found(&model);
    // They leave the desk after 10, 20, 30 and 40 min. The press has 2 places,
    // so the third begins at 40 and the fourth at 50. They are done after 40,
    // 50, 70 and 80 min. The fourth of the first two hours is still in the
    // press when the next ones come, but not when those get there.
    // The last two of 03:00 would be done at 04:10 and 04:20.
    let done = [40.0, 50.0, 70.0, 80.0, 40.0, 50.0, 70.0, 80.0, 40.0, 50.0];
    let whole = all[0];
    assert_eq!(whole.count, 10);
    assert!((whole.average.unwrap() - done.iter().sum::<f64>() * 6.0).abs() < 1e-6);
    assert_eq!(
        (whole.smallest, whole.largest),
        (Some(2400.0), Some(4800.0))
    );
    assert_eq!(whole.below.unwrap()[0], 50.0 * 60.0);
    assert_eq!(whole.within, Some(0.6));

    // 0, 10, 20 and 30 at the desk. 0, 0, 10 and 10 at the press.
    let of = minutes(&all[1..7]);
    assert_eq!(of[0], 25.0);
    assert_eq!(of[1], 15.0);
    assert_eq!(of[2], 5.0);
    assert_eq!((of[3], of[4]), (10.0, 10.0));
    assert_eq!((all[1].count, all[4].count), (12, 24));
    // 12 times 10 min, and 10 times 30 min.
    assert_eq!(all[6].count, 22);
    assert!((of[5] - 420.0 / 22.0).abs() < 1e-5);

    // 4, 3, 2 and 1 orders for 10 min, in 3 of 24 parts each.
    let there = all[7];
    assert_eq!((there.count, there.average), (12, Some(300.0 / 240.0)));
    assert_eq!((there.smallest, there.largest), (Some(0.0), Some(4.0)));
    // Nobody for 120 of 240 min, one for 30, two for 30, three for 30.
    assert_eq!(there.below, Some([0.0, 4.0, 4.0]));
    // An order that goes from one to the other is always in the group.
    let inside = done.iter().sum::<f64>() + 60.0 + 60.0;
    assert!((all[8].average.unwrap() - inside / 240.0).abs() < 1e-9);
    assert_eq!(all[8].count, 24);

    assert_eq!(all[9].average, Some(0.5));
    // 120 min at the desk. At the press 10 times 30, then 20 and 10.
    assert!((all[10].average.unwrap() - 450.0 / 720.0).abs() < 1e-9);
    assert_eq!((all[10].count, all[10].below), (0, None));
}

#[test]
fn they_agree_with_what_the_objects_say_themselves() {
    let mut model = with(
        model(),
        &[
            json!({"kind": "timeWaiting", "at": "desk"}),
            json!({"kind": "timeWaiting", "at": "press"}),
            json!({"kind": "workersBusy", "at": "press"}),
            json!({"kind": "ordersThere", "at": "press"}),
        ],
    );
    model["blocks"]["in"]["settings"] = json!({"kind": "source", "every": "exponential(5 min)"});
    model["blocks"]["desk"]["settings"]["time"] = json!("exponential(4 min)");
    model["blocks"]["press"]["settings"]["time"] = json!("exponential(9 min)");
    model["blocks"]["desk"]["settings"]["patience"] = json!("30 min");
    model["run"]["stop"] = json!("23:00");
    let report = run(&model);
    let own = |id: &str| report.blocks.iter().find(|it| it.id == id).unwrap();
    let (desk, press) = (own("desk"), own("press"));
    let all: Vec<_> = report.statistics.iter().map(|it| it.found).collect();
    for (block, found) in [(desk, all[0]), (press, all[1])] {
        assert!(found.count > 100);
        assert_eq!(found.count, block.waiting_time.count());
        assert_eq!(found.average, block.waiting_time.mean());
        assert_eq!(found.largest, block.waiting_time.max());
    }
    assert_eq!(all[2].average, press.utilisation);
    let there = press.waiting.0 + press.working + press.blocked;
    assert!((all[3].average.unwrap() - there).abs() < 1e-9);
}

#[test]
fn only_orders_of_one_type() {
    let mut model = with(
        model(),
        &[
            json!({"kind": "timeInModel"}),
            json!({"kind": "ordersThere", "at": "desk"}),
            json!({"kind": "timeWaiting", "at": "desk"}),
        ],
    );
    model["blocks"]["rush"] = json!({"name": "Rush orders", "settings":
        {"kind": "source", "every": "1 h", "startAfter": {"value": 30, "unit": "min"}, "entityType": "t1"}});
    model["blocks"]["in"]["settings"]["entityType"] = json!("t2");
    model["connections"]["l4"] = link("rush", "desk");
    for i in 0..3 {
        model["statistics"][format!("s0{i}")]["of"] = json!("t1");
    }
    let all = found(&model);
    // They come at 1:30, 2:30 and 3:30, when the desk works for the last one of
    // the others for 10 more minutes.
    assert_eq!(all[2].count, 3);
    assert_eq!(minutes(&all[2..]), [10.0]);
    assert_eq!(all[1].count, 3);
    assert_eq!(all[1].largest, Some(1.0));
    assert!((all[1].average.unwrap() - 3.0 * 20.0 / 240.0).abs() < 1e-9);
}

#[test]
fn a_time_between_is_measured_once_for_each_order() {
    // Every order goes around once more: desk, press, desk, press, out.
    let mut model = with(
        model(),
        &[
            json!({"kind": "timeBetween", "from": "desk", "to": "press"}),
            json!({"kind": "timeBetween", "from": "desk", "to": "out"}),
        ],
    );
    model["attributes"]["a1"] = json!({"name": "Rounds", "measures": "number"});
    model["blocks"]["in"]["settings"] =
        json!({"kind": "source", "every": "1 h", "entityType": "t2"});
    // Those of the second round take the first exit.
    model["blocks"]["again"] = json!({"name": "Again",
    "settings": {"kind": "select", "rule": "attribute", "attribute": "a1", "atLeast": {"value": 2, "unit": ""}},
    "logic": {"steps": {"on_arrive": [
        {"do": "set", "what": "entity.rounds", "to": "entity.rounds + 1"},
    ]}}});
    model["connections"]["l3"] = link("press", "again");
    model["connections"]["l4"] = link("again", "out");
    model["connections"]["l5"] = link("again", "desk");
    let all = found(&model);
    // 10 min, and the second round does not count.
    assert_eq!((all[0].count, minutes(&all[..1])), (3, vec![10.0]));
    // From the first visit on: 10 + 30 + 10 + 30, for those of 1:00 and 2:00.
    assert_eq!((all[1].count, minutes(&all[1..])), (2, vec![80.0]));
}

#[test]
fn times_go_on_inside_a_load() {
    let mut model = with(
        model(),
        &[json!({"kind": "timeBetween", "from": "desk", "to": "press"})],
    );
    model["blocks"]["pack"] = json!({"name": "Pack", "settings": {"kind": "batch", "size": 4}});
    model["connections"]["l2"] = link("desk", "pack");
    model["connections"]["l4"] = link("pack", "press");
    let all = found(&model);
    // All four come to the press after 40 min, in one load.
    assert_eq!((all[0].count, minutes(&all)), (12, vec![40.0]));
}

#[test]
fn formulas_use_other_statistics_and_what_logic_counts() {
    let mut model = with(
        model(),
        &[
            // Before the one that it uses.
            json!({"kind": "formula", "formula": "average(\"S1\") / 2 + 1 min"}),
            json!({"kind": "formula", "formula": "average(\"S2\")"}),
            json!({"kind": "timeWaiting", "at": "desk"}),
            json!({"kind": "formula", "formula": "entities(\"Big\") / entities(\"S2\")"}),
            json!({"kind": "formula", "formula": "largest(\"Lines\") - smallest(\"Lines\")"}),
            json!({"kind": "formula", "formula": "within(\"S2\") * 100"}),
            json!({"kind": "formula", "formula": "average(\"S7\")"}),
            json!({"kind": "timeWaiting", "at": "nobody"}),
        ],
    );
    model["blocks"]["nobody"] =
        json!({"name": "Nobody", "settings": {"kind": "service", "time": "1 min"}});
    model["connections"]["l8"] = link("nobody", "out");
    model["statistics"]["s02"]["target"] = json!({"value": 20, "unit": "min"});
    model["blocks"]["desk"]["logic"] = json!({"steps": {"on_arrive": [
        {"do": "if", "test": "time_of_day() < 7200", "yes": [{"do": "count", "name": "Big"}], "no": []},
        {"do": "record", "name": "Lines", "value": "time_of_day()"},
    ]}});
    let (program, problems) = compile(&model);
    let errors: Vec<_> = problems
        .iter()
        .filter(|it| it.severity == Severity::Error)
        .collect();
    assert!(program.is_some(), "{errors:#?}");
    let all: Vec<_> = run(&model)
        .statistics
        .into_iter()
        .map(|it| it.found.average)
        .collect();
    // 15 min / 2 + 1 min.
    assert_eq!(all[0], Some(510.0));
    assert_eq!(all[1], Some(900.0));
    assert_eq!(all[3], Some(4.0 / 12.0));
    // At 1, 2 and 3 o'clock.
    assert_eq!(all[4], Some(7200.0));
    assert_eq!(all[5], Some(75.0));
    // Nobody was measured, so there is no result, which is not 0.
    assert_eq!((all[6], all[7]), (None, None));
}

#[test]
fn a_warm_up_is_forgotten() {
    let model = with(
        model(),
        &[
            json!({"kind": "timeWaiting", "at": "desk"}),
            json!({"kind": "ordersThere", "at": "desk"}),
        ],
    );
    // It ends right after 1:20, when the third of the first four begins.
    let (program, _) = compile(&model);
    let key = RunKey {
        seed: 1,
        replication: 0,
    };
    let mut run = Simulation::new(program.unwrap(), key);
    run.run_until(SimTime(80 * 60 * 1_000_000_000 + 1)).unwrap();
    run.restart_statistics();
    run.run_to_end().unwrap();
    let all: Vec<_> = (run.report().statistics.into_iter())
        .map(|it| it.found)
        .collect();
    // The fourth waited 30 min, and then 0, 10, 20 and 30 twice.
    assert_eq!(all[0].count, 9);
    assert!((all[0].average.unwrap() - 150.0 / 9.0 * 60.0).abs() < 1e-6);
    // Two are there and eight come. The two take 10 and 20 min, and the others
    // 100 for each four.
    assert_eq!(all[1].count, 10);
    assert!((all[1].average.unwrap() - 230.0 / 160.0).abs() < 1e-9);
}

#[test]
fn mistakes_are_only_warnings() {
    let mut model = with(
        model(),
        &[
            json!({"kind": "timeBetween", "from": "desk"}),
            json!({"kind": "timeWaiting", "at": "out"}),
            json!({"kind": "timeWaiting", "at": "gone"}),
            json!({"kind": "formula", "formula": "average(\"S4\")"}),
            json!({"kind": "formula", "formula": "average(\"S3\")"}),
            json!({"kind": "formula", "formula": "average(\"What\")"}),
            json!({"kind": "formula", "formula": "within(\"S7\")"}),
            json!({"kind": "timeInModel"}),
            json!({"kind": "formula", "formula": "largest(\"S9\")"}),
            json!({"kind": "workersBusy"}),
            json!({"kind": "formula", "formula": "average(\"S7\") + 3"}),
            json!({"kind": "formula", "formula": "average(4)"}),
            json!({"kind": "timeInModel"}),
            json!({"kind": "timeInModel"}),
            json!({"kind": "ordersThere", "at": "g2"}),
            json!({"kind": "formula", "formula": "average(\"S7\") * uniform(0, 1)"}),
        ],
    );
    model["groups"]["g2"] = json!({"name": "Nothing", "items": []});
    model["statistics"]["s12"]["of"] = json!("gone");
    model["statistics"]["s13"]["name"] = json!("S12");
    let (program, problems) = compile(&model);
    let program = program.expect("a run needs none of them");
    assert_eq!(program.statistics.len(), 16);
    let said: Vec<_> = problems
        .iter()
        .map(|it| {
            assert_eq!(it.severity, Severity::Warning, "{it:?}");
            let (element, setting) = (it.element.as_deref(), it.setting.as_deref());
            format!("{} {}: {}", element.unwrap(), setting.unwrap(), it.message)
        })
        .collect();
    assert_eq!(
        said,
        [
            "s00 to: Choose an object",
            "s01 at: This cannot be measured at Out",
            "s02 at: The object that it measures no longer exists",
            "s12 of: The type that it measures no longer exists",
            "s13 name: There are two statistics with the name S12",
            "s14 at: The group Nothing is empty",
            "s04 formula: It uses itself",
            "s03 formula: Something is wrong with S4",
            "s05 formula: There is no statistic \"What\"",
            "s06 formula: S7 has no target",
            "s08 formula: Use average(\"S9\")",
            "s10 formula: A time and a number do not go together. Give both the same kind of unit",
            "s11 formula: average needs a statistic, such as average(\"Time to finish\")",
            "s15 formula: A statistic cannot depend on chance",
        ]
    );
}

#[test]
fn a_group_stops_as_one() {
    let mut model = model();
    // At 1:15 for 30 min. Both finish what they do.
    model["blocks"]["lunch"] = json!({"name": "Lunch", "settings":
        {"kind": "downtime", "stops": "g1", "every": "75 min", "lasts": "30 min", "work": "finish"}});
    model["run"]["stop"] = json!("01:59");
    let report = run(&model);
    // The desk is done with the second one at 1:20 and goes on at 1:45. The
    // press began with the first at 1:10 and is done at 1:40.
    let desk = report.blocks.iter().find(|it| it.id == "desk").unwrap();
    let press = report.blocks.iter().find(|it| it.id == "press").unwrap();
    assert_eq!((desk.left, press.left), (3, 1));
    // The second one waited at the press from 1:20 to 1:45, and the third is
    // there at 1:55.
    assert_eq!(press.waiting_time.max(), Some(25.0 * 60.0));

    // Stopping them one by one is the same.
    let grouped = report;
    model["blocks"]["lunch"]["settings"]["stops"] = json!("desk");
    model["blocks"]["lunch2"] = model["blocks"]["lunch"].clone();
    model["blocks"]["lunch2"]["settings"]["stops"] = json!("press");
    let alone = run(&model);
    let blocks = |it: &Report| {
        it.blocks
            .iter()
            .filter(|it| !it.id.starts_with("lunch"))
            .cloned()
            .collect::<Vec<_>>()
    };
    assert_eq!(blocks(&grouped), blocks(&alone));
}

#[test]
fn a_jump_to_a_group_goes_to_the_shortest_line() {
    let mut model = model();
    model["blocks"]["exit"] = json!({"name": "Exit", "settings": {"kind": "exit", "to": "g3"}});
    model["groups"]["g3"] = json!({"name": "Doors", "items": ["door1", "door2"]});
    model["connections"] = json!({"l1": link("in", "exit")});
    for (i, desk) in [(1, "desk"), (2, "press")] {
        let door = format!("door{i}");
        model["blocks"][&door] = json!({"name": door, "settings": {"kind": "enter"}});
        model["connections"][format!("a{i}")] = link(&door, desk);
        model["connections"][format!("b{i}")] = link(desk, "out");
    }
    model["blocks"]["press"]["settings"] = json!({"kind": "service", "time": "10 min"});
    let report = run(&model);
    let entered = |id: &str| report.blocks.iter().find(|it| it.id == id).unwrap().entered;
    assert_eq!(entered("door1") + entered("door2"), 12);
    assert!(entered("door2") > 0, "both take some");

    model["groups"]["g3"]["items"] = json!([]);
    let (program, problems) = compile(&model);
    assert!(program.is_none());
    assert!(
        problems
            .iter()
            .any(|it| it.message == "The group Doors is empty"),
        "{problems:#?}"
    );
}

/// They only look: what is measured changes neither the events nor the draws.
#[test]
fn statistics_do_not_change_a_run() {
    let mut plain = model();
    plain["blocks"]["in"]["settings"]["every"] = json!("exponential(10 min)");
    plain["blocks"]["desk"]["settings"]["time"] = json!("lognormal(3 min, 2 min)");
    let measured = with(
        plain.clone(),
        &[
            json!({"kind": "timeInModel"}),
            json!({"kind": "timeBetween", "from": "desk", "to": "out"}),
            json!({"kind": "timeWaiting", "at": "g1"}),
            json!({"kind": "timeAtWork"}),
            json!({"kind": "ordersThere", "at": "press"}),
            json!({"kind": "workersBusy"}),
            json!({"kind": "formula", "formula": "average(\"S0\") / 2"}),
        ],
    );
    let hash = |model: &Value| {
        let key = RunKey {
            seed: 3,
            replication: 0,
        };
        let mut run = Simulation::new(compile(model).0.unwrap(), key);
        run.run_to_end().unwrap();
        run.trace_hash()
    };
    assert_eq!(hash(&plain), hash(&measured));
}
