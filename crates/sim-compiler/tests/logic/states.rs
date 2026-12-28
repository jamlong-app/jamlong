//! States of a type: what runs in them gives the same run as steps and as a
//! script, and mistakes are found before a run.

use super::*;
use sim_compiler::logic::{Part, Parts, describe_part};
use sim_schema::model::FunctionLogic;

/// Orders of the type `t1` cool down while they wait. They may be warmed up
/// again, and those that were cold for long are thrown away at the end.
fn cooling() -> Value {
    let minutes = |n: f64| json!({"from": "constant", "value": {"value": n, "unit": "min"}});
    let states = json!({
        "good": {"name": "Good", "start": "hot", "arrows": [
            {"to": "bad", "when": {"kind": "test"}, "test": "order.lines <= 0"},
        ]},
        "hot": {"name": "Hot", "inside": "good", "color": "#c0392b",
            "leave": {"steps": [{"do": "count", "name": "cooled"}]},
            "arrows": [{"to": "cold", "when": {"kind": "after", "time": minutes(1.0)}}]},
        "cold": {"name": "Cold", "inside": "good",
            "enter": {"steps": [
                {"do": "set", "what": "loss", "to": "math.max(1, order.lines / 4)"},
                {"do": "if", "test": "order.rush", "yes": [{"do": "set", "what": "loss", "to": "loss + 1"}]},
                {"do": "set", "what": "order.lines", "to": "order.lines - loss"},
                {"do": "record", "name": "loss", "value": "loss"},
            ]},
            "arrows": [
                {"to": "good", "when": {"kind": "message", "text": "warm"},
                    "test": "order.lines > 3",
                    "steps": {"steps": [{"do": "count", "name": "warmed"}]}},
                {"to": "cold", "when": {"kind": "chance", "hourly": "20 + order.lines"}},
            ]},
        "bad": {"name": "Bad"},
    });
    let mut model = model(&json!({"steps": {
        "on_start": [{"do": "if", "test": "is_in(\"Good\") and order.state ~= \"Hot\"",
            "yes": [{"do": "message", "text": "warm"}]}],
    }}));
    model["entityTypes"]["t1"]["states"] = states;
    model["entityTypes"]["t1"]["start"] = json!("hot");
    model
}

fn found(model: &Value) -> Vec<Diagnostic> {
    compile_text(&model.to_string(), LAYOUT).diagnostics
}

#[test]
fn steps_and_scripts_in_states_give_the_same_run() {
    let with_steps = cooling();
    assert_eq!(found(&with_steps), []);
    let (hash, report) = run(&with_steps).unwrap();
    let by_id = |id: &str| report.states.iter().find(|it| it.id == id).unwrap();
    for id in ["good", "hot", "cold", "bad"] {
        assert!(by_id(id).entered > 20, "{id}: {:?}", by_id(id));
    }
    let tallies: Vec<_> = report.types[0].tallies.iter().map(|it| &it.name).collect();
    assert_eq!(tallies, ["cooled", "loss", "warmed"]);

    let document = load_model(&with_steps.to_string()).unwrap();
    let mut with_scripts = with_steps.clone();
    for part in Parts::of(&document) {
        if part.logic.is_empty() {
            continue;
        }
        let there = describe_part(&document, &part);
        assert_eq!(there.problems, []);
        let script = there.script.expect("states take no time");
        let logic = FunctionLogic::Script(script.clone());
        let again = Part {
            logic: &logic,
            ..part.clone()
        };
        let back = describe_part(&document, &again);
        assert_eq!((back.why, back.steps), (None, there.steps), "{script}");
        let mut place = &mut with_scripts["entityTypes"]["t1"]["states"][part.state];
        for name in part.setting.split('.') {
            place = match name.parse::<usize>() {
                Ok(at) => &mut place[at],
                Err(_) => &mut place[name],
            };
        }
        *place = json!({"script": script});
    }
    assert!(with_scripts.to_string().contains("script"));
    assert_eq!(found(&with_scripts), []);
    assert_eq!(run(&with_scripts).unwrap(), (hash, report.clone()));

    // The block, too.
    let logic = document.blocks["desk"].logic.clone().unwrap();
    let script = describe(&document, "desk", &logic).unwrap().script.unwrap();
    with_scripts["blocks"]["desk"]["logic"] = json!({"script": script});
    assert_eq!(run(&with_scripts).unwrap(), (hash, report));
}

/// Takes away what `path` points to, or puts `value` there. Every mistake is
/// tied to its place.
#[test]
fn mistakes_name_their_place() {
    let cases = [
        ("start", json!("gone"), "t1", "start", "no longer exists"),
        ("start", Value::Null, "t1", "start", "Choose the state"),
        ("states/hot/name", json!(" "), "hot", "name", "needs a name"),
        (
            "states/hot/name",
            json!("Cold"),
            "cold",
            "name",
            "two states",
        ),
        (
            "states/hot/inside",
            json!("gone"),
            "hot",
            "inside",
            "no longer exists",
        ),
        (
            "states/good/inside",
            json!("cold"),
            "good",
            "inside",
            "inside of itself",
        ),
        (
            "states/good/start",
            Value::Null,
            "good",
            "start",
            "comes first",
        ),
        (
            "states/good/start",
            json!("bad"),
            "good",
            "start",
            "not inside",
        ),
        (
            "states/hot/arrows/0/to",
            json!("gone"),
            "hot",
            "arrows.0.to",
            "no longer",
        ),
        (
            "states/good/arrows/0/test",
            Value::Null,
            "good",
            "arrows.0.test",
            "Say when",
        ),
        (
            "states/good/arrows/0/test",
            json!("order.lines"),
            "good",
            "arrows.0.test",
            "must be yes or no",
        ),
        (
            "states/good/arrows/0/test",
            json!("order.age > 60"),
            "good",
            "arrows.0.test",
            "goes after a time",
        ),
        (
            "states/cold/arrows/1/when/hourly",
            json!("math.random()"),
            "cold",
            "arrows.1.when",
            "nothing looks at it again",
        ),
        (
            "states/cold/arrows/0/when/text",
            json!(""),
            "cold",
            "arrows.0.when",
            "Enter the message",
        ),
        (
            "states/hot/leave/steps/0",
            json!({"do": "wait", "time": "60"}),
            "hot",
            "leave",
            "take no time",
        ),
        (
            "states/hot/leave/steps/0",
            json!({"do": "send", "to": "1"}),
            "hot",
            "leave",
            "no exits",
        ),
        (
            "states/hot/leave",
            json!({"script": "order.liness = 3"}),
            "hot",
            "leave",
            "There is no order.liness",
        ),
        (
            "states/cold/arrows/0/steps",
            json!({"script": "count("}),
            "cold",
            "arrows.0.steps",
            "",
        ),
    ];
    for (path, value, element, setting, message) in cases {
        let mut model = cooling();
        let (outer, last) = path.rsplit_once('/').unwrap_or(("", path));
        let outer = if outer.is_empty() {
            "/entityTypes/t1".to_owned()
        } else {
            format!("/entityTypes/t1/{outer}")
        };
        let place = model.pointer_mut(&outer).expect(path);
        match (last.parse::<usize>(), value) {
            (Ok(at), value) => place[at] = value,
            (_, Value::Null) => drop(place.as_object_mut().unwrap().remove(last)),
            (_, value) => place[last] = value,
        }
        let all = found(&model);
        let fits = |it: &&Diagnostic| {
            it.element.as_deref() == Some(element)
                && it.setting.as_deref() == Some(setting)
                && it.message.contains(message)
        };
        assert!(all.iter().any(|it| fits(&it)), "{path}: {all:#?}");
        assert!(compile_text(&model.to_string(), LAYOUT).program.is_none());
    }
}

#[test]
fn what_looks_wrong_brings_a_warning() {
    let mut model = cooling();
    model["entityTypes"]["t1"]["states"]["lost"] = json!({"name": "Lost"});
    let desk = &mut model["blocks"]["desk"]["logic"]["steps"]["on_start"];
    desk[0]["yes"][0]["text"] = json!("wram");
    let all = found(&model);
    let text: Vec<_> = (all.iter())
        .map(|it| (it.severity, it.element.as_deref().unwrap(), &*it.message))
        .collect();
    assert_eq!(
        text,
        [
            (
                Severity::Warning,
                "desk",
                "No arrow between states waits for \"wram\""
            ),
            (
                Severity::Warning,
                "lost",
                "No arrow leads to Lost, so no order comes into it"
            ),
        ]
    );
    let wrong = |test: &str| {
        let steps = json!([{"do": "if", "test": test, "yes": [{"do": "count", "name": "x"}]}]);
        let mut model = cooling();
        model["blocks"]["desk"]["logic"] = json!({"steps": {"on_start": steps}});
        found(&model)[0].message.clone()
    };
    let names = "There is no state \"Warm\", only \"Bad\", \"Cold\", \"Good\", \"Hot\"";
    assert_eq!(wrong("order.state == \"Warm\""), names);
    assert_eq!(wrong("is_in(\"Warm\")"), names);
    assert_eq!(
        wrong("is_in(order.lines)"),
        "is_in needs the name of a state, such as is_in(\"Ready\")"
    );
}

#[test]
fn select_sends_a_state_to_its_first_exit() {
    let mut model = cooling();
    model["blocks"]["desk"] = json!({"name": "Desk",
        "settings": {"kind": "select", "rule": "state", "state": "good"}});
    // They wait until some are bad.
    model["blocks"]["one"]["settings"] = json!({"kind": "delay",
        "time": {"from": "uniform", "min": {"value": 0, "unit": "min"}, "max": {"value": 60, "unit": "min"}}});
    model["blocks"]["again"] = model["blocks"]["desk"].clone();
    model["connections"]["l5"]["to"] = json!("again");
    let link = |to: &str, exit: u32| {
        json!({"from": "again", "to": to, "exitOrder": exit,
            "distance": {"mode": "typed", "length": {"value": 1, "unit": "m"}}})
    };
    model["blocks"]["bin"] = json!({"name": "Bin", "settings": {"kind": "sink"}});
    model["connections"]["l8"] = link("out", 0);
    model["connections"]["l9"] = link("bin", 1);
    assert_eq!(
        found(&model)
            .iter()
            .filter(|it| it.severity == Severity::Error)
            .count(),
        0
    );
    let (_, report) = run(&model).unwrap();
    let left = |id: &str| report.blocks.iter().find(|it| it.id == id).unwrap().left;
    let ended = |id: &str| report.states.iter().find(|it| it.id == id).unwrap().ended;
    assert!(ended("bad") > 20 && ended("good") > 20);
    assert_eq!((left("out"), left("bin")), (ended("good"), ended("bad")));

    model["blocks"]["again"]["settings"]["state"] = json!("gone");
    let all = found(&model);
    assert!(all.iter().any(|it| it.setting.as_deref() == Some("state")));
}
