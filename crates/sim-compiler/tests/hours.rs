//! Schedules, downtime and the rules of a Service.

use serde_json::{Value, json};
use sim_compiler::{Compiled, compile_text};
use sim_core::program::{AtStop, Kind, Program, Sampler, Step, Stops};
use sim_schema::diagnostics::Severity;

/// A press with a schedule, breakdowns and a mechanic. Changes go by path.
fn compile_with(changes: &[(&str, Value)]) -> Compiled {
    let mut model = json!({
        "schemaVersion": 4,
        "name": "Press",
        "run": { "start": "10:00", "stop": "09:00" },
        "schedules": { "hours": { "name": "Shifts", "hours": [{ "times": [
            { "from": "14:00", "level": 3 },
            { "from": "06:00", "level": 2 },
            { "from": "22:00", "level": 0 },
        ] }] } },
        "arrivalRates": { "rate": { "name": "Parts", "hours": [{ "times": [
            { "from": "06:00", "level": 7.5 },
        ] }] } },
        "blocks": {
            "in": { "name": "Parts", "settings": { "kind": "source", "schedule": "rate" } },
            "press": { "name": "Press", "settings": {
                "kind": "service", "schedule": "hours", "atEnd": "goOn",
                "order": "rushFirst", "interrupts": "again", "setupWhen": "typeChanges",
            } },
            "gate": { "name": "Door", "settings": { "kind": "gate", "schedule": "hours" } },
            "out": { "name": "Out", "settings": { "kind": "sink" } },
            "crew": { "name": "Mechanics", "settings": { "kind": "resourcePool", "size": 2 } },
            "fails": { "name": "Breaks", "settings": {
                "kind": "downtime", "stops": "press", "counts": "working", "work": "again",
                "every": "exponential(60 min)",
                "lasts": "5 min",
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
    compile_text(&model.to_string(), r#"{ "schemaVersion": 4 }"#)
}

fn kind(program: &Program, id: &str) -> Kind {
    let found = program.blocks.iter().find(|b| b.id == id);
    found.unwrap().kind.clone()
}

/// The numbers of a schedule, by hours since the start.
fn steps_of(program: &Program, id: &str) -> Vec<(f64, f64)> {
    let Kind::Schedule(steps) = kind(program, id) else {
        panic!("no schedule")
    };
    let steps = steps.iter();
    steps.map(|it| (it.0.as_seconds() / 3600.0, it.1)).collect()
}

/// A run of five days from 8:00 to 16:00 has the same changes on each day.
#[test]
fn hours_come_back_every_day() {
    let run = json!({ "start": "08:00", "stop": "16:00", "days": 5 });
    let program = compile_with(&[("/run", run)]).program.unwrap();
    let steps = steps_of(&program, "hours");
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
    // The run is from 10:00 to 9:00 on the next day.
    let steps = steps_of(&program, "hours");
    assert_eq!(steps, [(0.0, 2.0), (4.0, 3.0), (12.0, 0.0), (20.0, 2.0)]);

    let Kind::Source(source) = kind(&program, "in") else {
        panic!("no source")
    };
    let rate = program.blocks.iter().position(|b| b.id == "rate").unwrap() as u32;
    assert_eq!(source.schedule, Some(rate));
    assert_eq!(steps_of(&program, "rate").first(), Some(&(0.0, 7.5)));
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
    let steps = steps_of(&compiled.program.unwrap(), "hours");
    let levels: Vec<_> = steps.iter().map(|s| s.1).collect();
    assert_eq!(levels, [0.0, 2.0]);
}

/// Two weeks from Monday 21/12/2026: weekdays and Saturdays differ, Christmas is
/// free, and on one Sunday somebody works.
#[test]
fn a_week_has_free_days_and_single_days() {
    let hours = json!([
        { "days": ["mon", "tue", "wed", "thu", "fri"], "times": [
            { "from": "08:00", "level": 2 }, { "from": "16:00", "level": 0 },
        ] },
        { "days": ["sat"], "times": [
            { "from": "09:00", "level": 1 }, { "from": "12:00", "level": 0 },
        ] },
    ]);
    let singles = json!([
        { "dates": ["2026-12-25", "2026-12-26"] },
        { "dates": ["2026-12-27"], "times": [
            { "from": "10:00", "level": 4 }, { "from": "11:00", "level": 0 },
        ] },
    ]);
    let run = json!({ "start": "08:00", "stop": "16:00", "days": 14, "date": "2026-12-21" });
    let program = compile_with(&[
        ("/run", run),
        ("/schedules/hours/hours", hours),
        ("/schedules/hours/singles", singles),
    ]);
    assert_eq!(program.diagnostics, []);
    let steps = steps_of(&program.program.unwrap(), "hours");
    let changes: Vec<_> = (steps.windows(2))
        .filter(|it| it[0].1 != it[1].1)
        .map(|it| (it[1].0 + 8.0, it[1].1))
        .collect();
    let mut expected = Vec::new();
    for day in 0..14_u32 {
        let work = match day {
            0..=3 | 7..=11 => Some((8.0, 2.0, 16.0)),
            6 => Some((10.0, 4.0, 11.0)),
            12 => Some((9.0, 1.0, 12.0)),
            _ => None,
        };
        if let Some((from, level, to)) = work {
            let midnight = 24.0 * f64::from(day);
            expected.extend([(midnight + from, level), (midnight + to, 0.0)]);
        }
    }
    // It begins with the first of them.
    assert_eq!(steps[0], (0.0, 2.0));
    assert_eq!(changes, expected[1..]);
}

/// The night shift of Friday goes on until Saturday morning, and then it is free.
#[test]
fn a_free_day_begins_when_the_night_ends() {
    let nights = |days: Value| {
        json!([{ "days": days, "times": [
            { "from": "22:00", "level": 3 }, { "from": "06:00", "level": 1 },
        ] }])
    };
    let run = json!({ "start": "20:00", "stop": "20:00", "days": 4, "date": "2026-01-09" });
    let days = json!(["mon", "tue", "wed", "thu", "fri"]);
    let changes = [("/run", run), ("/schedules/hours/hours", nights(days))];
    let program = compile_with(&changes).program.unwrap();
    let expected = [(0.0, 1.0), (2.0, 3.0), (10.0, 0.0), (58.0, 1.0)];
    assert_eq!(steps_of(&program, "hours"), expected);
}

/// A Downtime of an object that is off stops nothing.
#[test]
fn what_is_off_changes_nothing() {
    let compiled = compile_with(&[("/blocks/press/off", json!(true))]);
    let program = compiled.program.unwrap();
    assert_eq!(kind(&program, "fails"), Kind::PassThrough);
}

#[test]
fn mistakes_in_hours_name_the_element_and_the_setting() {
    let half = json!([{ "from": "08:00", "level": 1.5 }]);
    let variants = [
        ("/schedules/hours/hours", json!([]), "hours", "hours"),
        (
            "/schedules/hours/hours/0/times",
            json!([]),
            "hours",
            "hours",
        ),
        ("/schedules/hours/hours/0/days", json!([]), "hours", "hours"),
        (
            "/schedules/hours/hours/0/days",
            json!(["mon", "mon"]),
            "hours",
            "hours",
        ),
        (
            "/schedules/hours/singles",
            json!([{ "dates": ["25/12/2026"] }]),
            "hours",
            "singles",
        ),
        (
            "/schedules/hours/singles",
            json!([{ "dates": ["2026-12-25"] }, { "dates": ["2026-12-25"] }]),
            "hours",
            "singles",
        ),
        (
            "/schedules/hours/hours/0/times",
            half.clone(),
            "press",
            "schedule",
        ),
        (
            "/schedules/hours/hours/0/times/0/from",
            json!("25:00"),
            "hours",
            "hours",
        ),
        (
            "/schedules/hours/hours/0/times/0/from",
            json!("6:00"),
            "hours",
            "hours",
        ),
        (
            "/schedules/hours/hours/0/times/0/level",
            json!(-1),
            "hours",
            "hours",
        ),
        (
            "/blocks/press/settings/schedule",
            json!("gone"),
            "press",
            "schedule",
        ),
        (
            "/blocks/in/settings/schedule",
            json!("hours"),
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
            json!("0 min"),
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
    let compiled = compile_with(&[("/arrivalRates/rate/hours/0/times", half)]);
    assert_eq!(compiled.diagnostics, []);
}

#[test]
fn a_rate_without_orders_brings_a_warning() {
    let sunday = json!([{ "days": ["sun"], "times": [{ "from": "08:00", "level": 5 }] }]);
    let compiled = compile_with(&[("/arrivalRates/rate/hours", sunday)]);
    let message = "No entities arrive during the run at the rate Parts";
    assert_eq!(compiled.diagnostics.len(), 1);
    assert_eq!(compiled.diagnostics[0].message, message);
    assert!(compiled.program.is_some());
}

/// Also what follows them inside a subsystem finds the schedules of the model.
#[test]
fn copies_share_the_schedules_of_the_model() {
    let line = json!({ "line": { "name": "Line", "blocks": {
        "in": { "name": "In", "settings": { "kind": "wayIn" } },
        "work": { "name": "Work", "settings": { "kind": "service", "schedule": "hours" } },
        "out": { "name": "Out", "settings": { "kind": "wayOut" } },
    }, "connections": {
        "a": { "from": "in", "to": "work", "distance": { "mode": "typed", "length": { "value": 1, "unit": "m" } } },
        "b": { "from": "work", "to": "out", "distance": { "mode": "typed", "length": { "value": 1, "unit": "m" } } },
    } } });
    let copy = json!({ "name": "Copy", "settings": { "kind": "subsystem", "of": "line" } });
    let compiled = compile_with(&[
        ("/subsystems", line),
        ("/blocks/press", copy),
        ("/blocks/fails/settings/stops", json!("crew")),
        ("/blocks/fails/settings/counts", json!("always")),
        ("/blocks/fails/settings/pool", json!(null)),
    ]);
    let program = compiled.program.expect("it compiles");
    let hours = program.blocks.iter().position(|b| b.id == "hours").unwrap() as u32;
    let work = kind(&program, "press/work");
    assert_eq!(work.schedule(), Some(hours));
}

#[test]
fn two_things_cannot_have_the_same_id() {
    let rate = json!({ "name": "Rate", "hours": [{ "times": [] }] });
    let compiled = compile_with(&[("/arrivalRates/hours", rate)]);
    assert_eq!(compiled.program, None);
    assert_eq!(compiled.diagnostics[0].element.as_deref(), Some("hours"));
}
