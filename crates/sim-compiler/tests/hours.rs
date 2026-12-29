//! Schedules, downtime and the rules of a Service.

use serde_json::{Value, json};
use sim_compiler::{Compiled, compile_text};
use sim_core::program::{AtStop, Kind, Program, Sampler, Step, Stops};
use sim_schema::diagnostics::Severity;

/// A press with a schedule, breakdowns and a mechanic. Changes go by path.
fn compile_with(changes: &[(&str, Value)]) -> Compiled {
    let minutes = |n: f64| json!({ "value": n, "unit": "min" });
    let mut model = json!({
        "schemaVersion": 1,
        "name": "Press",
        "run": { "start": "10:00", "stop": "09:00" },
        "blocks": {
            "in": { "name": "Parts", "settings": { "kind": "source", "schedule": "hours" } },
            "press": { "name": "Press", "settings": {
                "kind": "service", "schedule": "hours", "atEnd": "goOn",
                "order": "rushFirst", "interrupts": "again", "setupWhen": "typeChanges",
            } },
            "gate": { "name": "Door", "settings": { "kind": "gate", "schedule": "hours" } },
            "out": { "name": "Out", "settings": { "kind": "sink" } },
            "crew": { "name": "Mechanics", "settings": { "kind": "resourcePool", "size": 2 } },
            "hours": { "name": "Shifts", "settings": { "kind": "schedule", "times": [
                { "from": "14:00", "level": 3 },
                { "from": "06:00", "level": 2 },
                { "from": "22:00", "level": 0 },
            ] } },
            "fails": { "name": "Breaks", "settings": {
                "kind": "downtime", "stops": "press", "counts": "working", "work": "again",
                "every": { "from": "exponential", "mean": minutes(60.0) },
                "lasts": { "from": "constant", "value": minutes(5.0) },
                "pool": "crew", "crew": 2,
            } },
        },
        "connections": {
            "l1": { "from": "in", "to": "press" },
            "l2": { "from": "press", "to": "gate" },
            "l3": { "from": "gate", "to": "out" },
        },
    });
    for (path, value) in changes {
        let (parent, key) = path.rsplit_once('/').unwrap();
        model.pointer_mut(parent).unwrap()[key] = value.clone();
    }
    for link in ["l1", "l2", "l3"] {
        model["connections"][link]["distance"] =
            json!({ "mode": "typed", "length": { "value": 1, "unit": "m" } });
    }
    compile_text(&model.to_string(), r#"{ "schemaVersion": 1 }"#)
}

fn kind(program: &Program, id: &str) -> Kind {
    let found = program.blocks.iter().find(|b| b.id == id);
    found.unwrap().kind.clone()
}

/// A run of five days from 8:00 to 16:00 has the same changes on each day.
#[test]
fn hours_come_back_every_day() {
    let run = json!({ "start": "08:00", "stop": "16:00", "days": 5 });
    let program = compile_with(&[("/run", run)]).program.unwrap();
    let Kind::Schedule(steps) = kind(&program, "hours") else {
        panic!("no schedule")
    };
    let steps: Vec<_> = steps
        .iter()
        .map(|(at, level)| (at.as_seconds() / 3600.0, *level))
        .collect();
    let mut expected = vec![(0.0, 2.0), (6.0, 3.0)];
    for day in 0..4 {
        let midnight = 16.0 + 24.0 * f64::from(day);
        let next = [(-2.0, 0.0), (6.0, 2.0), (14.0, 3.0)];
        expected.extend(next.map(|(at, level)| (midnight + at, level)));
    }
    assert_eq!(steps, expected);
}

#[test]
fn hours_compile() {
    let compiled = compile_with(&[]);
    assert_eq!(compiled.diagnostics, []);
    let program = compiled.program.unwrap();
    let hours = program.blocks.iter().position(|b| b.id == "hours").unwrap() as u32;
    let Kind::Schedule(steps) = kind(&program, "hours") else {
        panic!("no schedule")
    };
    // The run is from 10:00 to 9:00 on the next day.
    let steps: Vec<_> = steps
        .iter()
        .map(|(at, level)| (at.as_seconds() / 3600.0, *level))
        .collect();
    assert_eq!(steps, [(0.0, 2.0), (4.0, 3.0), (12.0, 0.0), (20.0, 2.0)]);

    let Kind::Source(source) = kind(&program, "in") else {
        panic!("no source")
    };
    assert_eq!(source.schedule, Some(hours));
    assert_eq!(source.every, Sampler::Exponential { mean: 1.0 });
    let Kind::Service { rules, .. } = kind(&program, "press") else {
        panic!("no service")
    };
    assert_eq!(rules.schedule, Some(hours));
    assert!(rules.changeover);
    assert_eq!(rules.interrupts, Some(AtStop::Restart));
    assert_eq!(rules.at_end, AtStop::Resume);
    let Kind::Step { step, .. } = kind(&program, "gate") else {
        panic!("no gate")
    };
    assert_eq!(step, Step::OpenWhile { schedule: hours });
    let Kind::Downtime(fails) = kind(&program, "fails") else {
        panic!("no downtime")
    };
    let press = program.blocks.iter().position(|b| b.id == "press").unwrap() as u32;
    assert_eq!(fails.stops, Stops::Block(press));
    assert_eq!((fails.crew, fails.units), (Some((0, 2)), None));
    assert_eq!(fails.at_stop, AtStop::Restart);
    assert!(fails.while_working);
}

/// Before the first time of the day, the last one of the day before holds.
#[test]
fn a_day_begins_with_the_night_before() {
    let compiled = compile_with(&[
        ("/run/start", json!("05:00")),
        ("/run/stop", json!("07:00")),
    ]);
    let Kind::Schedule(steps) = kind(&compiled.program.unwrap(), "hours") else {
        panic!("no schedule")
    };
    let levels: Vec<_> = steps.iter().map(|s| s.1).collect();
    assert_eq!(levels, [0.0, 2.0]);
}

/// Whoever follows a Schedule that is off has its own number again.
#[test]
fn what_is_off_changes_nothing() {
    let compiled = compile_with(&[("/blocks/hours/off", json!(true))]);
    assert_eq!(compiled.diagnostics, []);
    let program = compiled.program.unwrap();
    assert!(program.blocks.iter().all(|b| b.kind.schedule().is_none()));
    let compiled = compile_with(&[("/blocks/press/off", json!(true))]);
    let program = compiled.program.unwrap();
    assert_eq!(kind(&program, "fails"), Kind::PassThrough);
}

#[test]
fn mistakes_in_hours_name_the_element_and_the_setting() {
    let half = json!([{ "from": "08:00", "level": 1.5 }]);
    let variants = [
        ("/blocks/hours/settings/times", json!([]), "hours", "times"),
        (
            "/blocks/hours/settings/times",
            half.clone(),
            "press",
            "schedule",
        ),
        (
            "/blocks/hours/settings/times/0/from",
            json!("25:00"),
            "hours",
            "times",
        ),
        (
            "/blocks/hours/settings/times/0/from",
            json!("6:00"),
            "hours",
            "times",
        ),
        (
            "/blocks/hours/settings/times/0/level",
            json!(-1),
            "hours",
            "times",
        ),
        (
            "/blocks/press/settings/schedule",
            json!("gone"),
            "press",
            "schedule",
        ),
        (
            "/blocks/in/settings/schedule",
            json!("crew"),
            "in",
            "schedule",
        ),
        (
            "/blocks/fails/settings/stops",
            json!(null),
            "fails",
            "stops",
        ),
        (
            "/blocks/fails/settings/stops",
            json!("gone"),
            "fails",
            "stops",
        ),
        (
            "/blocks/fails/settings/stops",
            json!("gate"),
            "fails",
            "stops",
        ),
        (
            "/blocks/fails/settings/stops",
            json!("crew"),
            "fails",
            "counts",
        ),
        ("/blocks/fails/settings/units", json!(0), "fails", "units"),
        ("/blocks/fails/settings/crew", json!(3), "fails", "crew"),
        (
            "/blocks/fails/settings/every",
            json!({ "from": "constant", "value": { "value": 0, "unit": "min" } }),
            "fails",
            "every",
        ),
    ];
    for (path, value, element, setting) in variants {
        let name = format!("{path}: {value}");
        let compiled = compile_with(&[(path, value)]);
        assert_eq!(compiled.program, None, "{name}");
        let blamed = compiled.diagnostics.iter().any(|d| {
            d.severity == Severity::Error
                && d.element.as_deref() == Some(element)
                && d.setting.as_deref() == Some(setting)
        });
        assert!(blamed, "{name}: {:#?}", compiled.diagnostics);
    }
    // Half an order in an hour is fine.
    let compiled = compile_with(&[
        ("/blocks/hours/settings/times", half),
        ("/blocks/press/settings/schedule", json!(null)),
    ]);
    assert_eq!(compiled.diagnostics, []);
}
