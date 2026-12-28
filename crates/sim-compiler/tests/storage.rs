//! Storages, and the objects that fill and empty them.

use serde_json::{Value, json};
use sim_compiler::{Compiled, compile_text};
use sim_core::program::{Kind, Program, Retrieve, Step, Storage, Wants};
use sim_schema::diagnostics::Severity;

/// Orders are put away, and others ask for them. `more` changes the model.
fn compile(more: impl Fn(&mut Value)) -> Compiled {
    let mut model = json!({
        "schemaVersion": 1,
        "name": "Rack",
        "entityTypes": {
            "a": { "name": "A", "color": "#0a7" },
            "b": { "name": "B", "color": "#a07" },
        },
        "blocks": {
            "trucks": { "name": "Trucks", "settings": { "kind": "source" } },
            "in": { "name": "Put away", "settings": { "kind": "store", "storage": "rack" } },
            "rack": { "name": "Rack", "settings": { "kind": "storage" } },
            "shops": { "name": "Shops", "settings": { "kind": "source" } },
            "pick": { "name": "Pick", "settings": { "kind": "retrieve", "storage": "rack" } },
            "out": { "name": "Out", "settings": { "kind": "sink" } },
        },
        "connections": {
            "l1": { "from": "trucks", "to": "in", "distance": { "mode": "typed", "length": { "value": 0, "unit": "m" } } },
            "l2": { "from": "shops", "to": "pick", "distance": { "mode": "typed", "length": { "value": 0, "unit": "m" } } },
            "l3": { "from": "pick", "to": "out", "distance": { "mode": "typed", "length": { "value": 0, "unit": "m" } } },
        },
    });
    more(&mut model);
    let layout = json!({ "schemaVersion": 1, "blocks": {}, "connections": {} });
    compile_text(&model.to_string(), &layout.to_string())
}

fn set(model: &mut Value, block: &str, given: &Value) {
    let settings = model["blocks"][block]["settings"].as_object_mut().unwrap();
    settings.extend(given.as_object().unwrap().clone());
}

/// Where each problem is, and what it says.
fn problems(compiled: &Compiled, severity: Severity) -> Vec<(String, String, String)> {
    let of = |it: &Option<String>| it.clone().unwrap_or_default();
    let all = compiled.diagnostics.iter();
    all.filter(|it| it.severity == severity)
        .map(|it| (of(&it.element), of(&it.setting), it.message.clone()))
        .collect()
}

/// The only error after a change of the settings of one block.
fn error(block: &str, given: &Value) -> (String, String) {
    let compiled = compile(|model| set(model, block, given));
    let all = problems(&compiled, Severity::Error);
    let [(element, setting, message)] = &all[..] else {
        panic!("{all:?}")
    };
    assert_eq!(element, block);
    (setting.clone(), message.clone())
}

fn storage_of(program: &Program) -> (usize, Storage) {
    let mut all = program.blocks.iter().enumerate();
    all.find_map(|(i, block)| match block.kind {
        Kind::Storage(storage) => Some((i, storage)),
        _ => None,
    })
    .unwrap()
}

fn step_of(program: &Program, id: &str) -> Step {
    let block = program.blocks.iter().find(|block| block.id == id).unwrap();
    match block.kind {
        Kind::Step { step, .. } => step,
        _ => panic!("{id} is no step"),
    }
}

#[test]
fn everything_arrives_in_the_program() {
    let compiled = compile(|model| {
        set(
            model,
            "rack",
            &json!({
                "sides": "one", "bays": 6, "levels": 3, "placeWidth": { "value": 120, "unit": "cm" },
                "levelHeight": { "value": 2, "unit": "m" }, "stock": 5, "stockType": "b",
                "machines": 2, "speed": { "value": 7.2, "unit": "km/h" }, "liftSpeed": { "value": 0.4, "unit": "m/s" },
                "lifts": "standing",
            }),
        );
        set(
            model,
            "pick",
            &json!({ "wants": "type", "entityType": "b", "goesOn": "stored", "maxFinished": 2 }),
        );
    });
    assert_eq!(problems(&compiled, Severity::Error), []);
    let program = compiled.program.unwrap();
    let (at, storage) = storage_of(&program);
    assert_eq!((storage.sides, storage.bays, storage.levels), (1, 6, 3));
    assert_eq!((storage.width, storage.height), (1.2, 2.0));
    assert_eq!((storage.stock, storage.stock_of), (5, Some(1)));
    let machines = storage.machines.unwrap();
    assert_eq!(
        (machines.count, machines.across, machines.up),
        (2, 2.0, 0.4)
    );
    assert!(!machines.lifts_while_moving);
    // Its places are counted by a pool of its own.
    let pool = &program.pools[storage.pool as usize];
    assert_eq!((pool.id.as_str(), pool.size), ("rack", 18));
    let storage = at as u32;
    assert_eq!(step_of(&program, "in"), Step::Store { storage });
    assert_eq!(
        step_of(&program, "pick"),
        Step::Retrieve(Retrieve {
            storage,
            wants: Wants::Type(1),
            by_itself: false,
            gives_stored: true,
            max_finished: Some(2),
        })
    );
}

#[test]
fn problems_name_the_setting() {
    let says = |block, given: Value, setting: &str, part: &str| {
        let (at, message) = error(block, &given);
        assert_eq!(at, setting, "{message}");
        assert!(message.contains(part), "{message}");
    };
    says("rack", json!({ "bays": 0 }), "bays", "at least 1");
    says(
        "rack",
        json!({ "bays": 4_000_000_000_u32, "levels": 5 }),
        "bays",
        "at most 20,000 places",
    );
    says(
        "rack",
        json!({ "stock": 81 }),
        "stock",
        "Only 80 fit into its places",
    );
    says(
        "rack",
        json!({ "speed": { "value": 0, "unit": "m/s" } }),
        "speed",
        "more than 0",
    );
    says(
        "rack",
        json!({ "levelHeight": { "value": 2, "unit": "s" } }),
        "levelHeight",
        "needs",
    );
    says(
        "rack",
        json!({ "stockType": "c" }),
        "stockType",
        "no longer exists",
    );
    says(
        "rack",
        json!({ "machines": 101 }),
        "machines",
        "at most 100",
    );
    says(
        "in",
        json!({ "storage": null }),
        "storage",
        "Choose the Storage",
    );
    says(
        "in",
        json!({ "storage": "pick" }),
        "storage",
        "must be a Storage",
    );
    says(
        "pick",
        json!({ "wants": "type" }),
        "entityType",
        "Choose a type",
    );
    says(
        "pick",
        json!({ "maxFinished": 0 }),
        "maxFinished",
        "at least 1",
    );
}

#[test]
fn one_that_takes_out_by_itself_needs_a_limit_and_no_link() {
    let by_itself = |more: Value| {
        compile(move |model| {
            set(model, "pick", &json!({ "when": "byItself" }));
            set(model, "pick", &more);
            model["connections"].as_object_mut().unwrap().remove("l2");
            model["blocks"].as_object_mut().unwrap().remove("shops");
        })
    };
    let fine = by_itself(json!({}));
    assert_eq!(fine.diagnostics, []);
    let settings = |compiled: &Compiled| -> Vec<String> {
        let all = problems(compiled, Severity::Error);
        all.into_iter().map(|(_, setting, _)| setting).collect()
    };
    assert_eq!(
        settings(&by_itself(json!({ "maxFinished": null }))),
        ["maxFinished"]
    );
    assert_eq!(
        settings(&by_itself(json!({ "wants": "sameType" }))),
        ["wants"]
    );
    // With the link from the shops, which nobody would ever look at.
    assert_eq!(error("pick", &json!({ "when": "byItself" })).0, "when");
}

/// A model without a Source can begin with what is in stock.
#[test]
fn stock_is_enough_to_begin() {
    let compiled = compile(|model| {
        set(model, "rack", &json!({ "stock": 10 }));
        set(model, "pick", &json!({ "when": "byItself" }));
        model["connections"] = json!({ "l3": { "from": "pick", "to": "out", "distance": { "mode": "typed", "length": { "value": 0, "unit": "m" } } } });
        let blocks = model["blocks"].as_object_mut().unwrap();
        for id in ["trucks", "shops", "in"] {
            blocks.remove(id);
        }
    });
    assert_eq!(compiled.diagnostics, []);
}

#[test]
fn a_storage_that_nobody_fills_or_empties_is_a_warning() {
    let without = |id: &str| {
        let compiled = compile(|model| {
            model["blocks"].as_object_mut().unwrap().remove(id);
            let links = model["connections"].as_object_mut().unwrap();
            links.retain(|_, link| link["from"] != id && link["to"] != id);
        });
        let warnings = problems(&compiled, Severity::Warning);
        let of_rack = warnings.into_iter().filter(|(at, ..)| at == "rack");
        of_rack.map(|(.., message)| message).collect::<Vec<_>>()
    };
    assert_eq!(
        without("in"),
        ["Nothing comes into Rack. Choose it in a Store"]
    );
    assert_eq!(
        without("pick"),
        ["Nothing leaves Rack. Choose it in a Retrieve"]
    );
}

/// Turned off, it would hold up everybody who wants to go there.
#[test]
fn a_store_stays_and_a_storage_must_be_on() {
    let off = |id: &str| compile(|model| model["blocks"][id]["off"] = json!(true));
    let program = off("in").program.unwrap();
    assert!(matches!(step_of(&program, "in"), Step::Store { .. }));
    let compiled = off("rack");
    let all = problems(&compiled, Severity::Error);
    let at: Vec<_> = all
        .iter()
        .map(|it| (it.0.as_str(), it.2.as_str()))
        .collect();
    let message = "Rack is turned off";
    assert_eq!(at, [("in", message), ("pick", message)]);
}
