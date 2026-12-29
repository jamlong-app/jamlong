//! Attributes of every kind, inputs, variables and tables: what logic, settings
//! and Sources make of them, against results worked out by hand.

use serde_json::{Value, json};
use sim_compiler::logic::describe;
use sim_compiler::{Compiled, compile_text};
use sim_core::engine::{Report, RunKey, Simulation};
use sim_schema::diagnostics::Severity;
use sim_schema::load::load_model;

const KEY: RunKey = RunKey {
    seed: 7,
    replication: 0,
};
const LAYOUT: &str = r#"{"schemaVersion": 4, "blocks": {}, "connections": {}}"#;

/// An order comes each minute from 08:01 to 09:00, so there are 60. A desk
/// without a queue takes 30 s for each.
fn model(steps: &Value) -> Value {
    json!({
        "schemaVersion": 4, "name": "Shop", "run": {"start": "08:00", "stop": "09:00:35"},
        "parameters": {
            "p1": {"name": "Order size", "value": {"value": 12, "unit": ""}},
            "p2": {"name": "Walk time", "value": {"value": 2, "unit": "min"}},
        },
        "attributes": {
            "a1": {"name": "Lines", "measures": "number", "default": "3"},
            "a2": {"name": "Fragile", "measures": "yesNo", "default": "yes"},
            "a3": {"name": "Size", "measures": "choice", "choices": ["S", "M", "L"], "default": "M"},
            "a4": {"name": "Product", "measures": "text"},
            "a5": {"name": "Due", "measures": "time"},
        },
        "variables": {
            "v1": {"name": "stock", "measures": "number", "start": "10"},
            "v2": {"name": "open", "measures": "yesNo", "start": "yes"},
            "v3": {"name": "last", "measures": "text", "start": "nothing"},
            "v4": {"name": "shelf", "measures": "choice", "choices": ["left", "right"], "start": "left"},
        },
        "tables": {
            "d1": {"name": "products", "columns": [
                {"id": "c1", "name": "name", "holds": "text", "key": true, "required": true},
                {"id": "c2", "name": "pick_time", "holds": "time"},
                {"id": "c3", "name": "pieces", "holds": "whole"},
                {"id": "c4", "name": "heavy", "holds": "yesNo"},
                {"id": "c5", "name": "zone", "holds": "text"},
            ], "rows": [
                ["Chair", "40 s", "2", "yes", "A"],
                ["Lamp", "0.5 min", "5", "no", "B"],
                ["Rug", "", "1", "", ""],
            ]},
            "d2": {"name": "levels", "columns": [
                {"id": "c1", "name": "level", "holds": "number", "key": true},
                {"id": "c2", "name": "price", "holds": "number"},
            ], "rows": [["1", "10"], ["2.5", "20"]]},
        },
        "blocks": {
            "in": {"name": "Orders", "settings": {"kind": "source", "every": "1 min"}},
            "desk": {"name": "Desk", "settings": {"kind": "service", "time": "30 s"},
                "logic": {"steps": {"on_arrive": steps}}},
            "out": {"name": "Out", "settings": {"kind": "sink"}},
        },
        "connections": {
            "l1": {"from": "in", "to": "desk", "distance": {"mode": "typed", "length": {"value": 0, "unit": "m"}}},
            "l2": {"from": "desk", "to": "out", "distance": {"mode": "typed", "length": {"value": 0, "unit": "m"}}},
        },
    })
}

fn compiled(model: &Value) -> Compiled {
    compile_text(&model.to_string(), LAYOUT)
}

fn run(model: &Value) -> Result<(u64, Report), String> {
    let compiled = compiled(model);
    let program = (compiled.program).unwrap_or_else(|| panic!("{:#?}", compiled.diagnostics));
    let mut run = Simulation::new(program, KEY);
    run.run_to_end().map_err(|e| e.message)?;
    Ok((run.trace_hash(), run.report()))
}

/// The steps as a script, which must read back as the same steps.
#[track_caller]
fn script(model: &Value) -> String {
    let document = load_model(&model.to_string()).unwrap();
    let logic = document.blocks["desk"].logic.clone().unwrap();
    let there = describe(&document, "desk", &logic).unwrap();
    assert_eq!(there.problems, []);
    let script = there.script.expect("nothing takes time");
    let back = serde_json::from_value(json!({"script": script})).unwrap();
    let back = describe(&document, "desk", &back).unwrap();
    assert_eq!((back.problems, back.why), (vec![], None), "{script}");
    assert_eq!(back.steps, there.steps, "{script}");
    script
}

/// What the desk counted and recorded: a name, how often, and the average.
/// Checks that a script gives the same.
#[track_caller]
fn tallies(steps: &Value) -> Vec<(String, u64, f64)> {
    let mut model = model(steps);
    let script = script(&model);
    let ours = run(&model).unwrap();
    model["blocks"]["desk"]["logic"] = json!({"script": script});
    let theirs = run(&model).unwrap();
    assert_eq!(ours, theirs, "{script}");
    let desk = ours.1.blocks.into_iter().find(|it| it.id == "desk");
    (desk.unwrap().tallies.into_iter())
        .map(|it| (it.name, it.count, it.values.mean().unwrap_or(0.0)))
        .collect()
}

/// The message of the only mistake in these steps.
#[track_caller]
fn mistake(steps: &Value) -> String {
    let all = compiled(&model(steps)).diagnostics;
    let mut errors = all.into_iter().filter(|it| it.severity == Severity::Error);
    let first = errors.next().expect("there is a mistake");
    assert_eq!(errors.next(), None);
    assert_eq!(first.element.as_deref(), Some("desk"));
    first.message
}

fn set(what: &str, to: &str) -> Value {
    json!({"do": "set", "what": what, "to": to})
}

fn when(test: &str, yes: &Value, no: &Value) -> Value {
    json!({"do": "if", "test": test, "yes": yes, "no": no})
}

fn count(name: &str) -> Value {
    json!({"do": "count", "name": name})
}

fn record(name: &str, value: &str) -> Value {
    json!({"do": "record", "name": name, "value": value})
}

#[test]
fn orders_without_a_type_have_the_defaults() {
    let all = tallies(&json!([
        record("lines", "entity.lines"),
        when("entity.fragile", &json!([count("fragile")]), &json!([])),
        when(
            "entity.size == \"M\"",
            &json!([count("M")]),
            &json!([count("other")])
        ),
        when(
            "entity.product == \"\"",
            &json!([count("no product")]),
            &json!([])
        ),
    ]));
    assert_eq!(
        all,
        [
            ("M".into(), 60, 0.0),
            ("fragile".into(), 60, 0.0),
            ("lines".into(), 60, 3.0),
            ("no product".into(), 60, 0.0),
        ]
    );
}

#[test]
fn a_type_sets_what_it_wants_and_takes_the_defaults_for_the_rest() {
    let mut model = model(&json!([
        record("lines", "entity.lines"),
        when("entity.fragile", &json!([count("fragile")]), &json!([])),
        when("entity.size == \"L\"", &json!([count("L")]), &json!([])),
        when(
            "entity.product == \"Rug\"",
            &json!([count("rug")]),
            &json!([])
        ),
    ]));
    model["entityTypes"] = json!({"t1": {"name": "Big", "color": "#2f6db5",
        "values": {"a2": "no", "a3": "L", "a4": "Rug"}}});
    model["blocks"]["in"]["settings"]["entityType"] = json!("t1");
    let (_, report) = run(&model).unwrap();
    let desk = report.blocks.iter().find(|it| it.id == "desk").unwrap();
    let all: Vec<_> = (desk.tallies.iter())
        .map(|it| (it.name.as_str(), it.count))
        .collect();
    assert_eq!(all, [("L", 60), ("lines", 60), ("rug", 60)]);
}

/// Stock goes 9, 8 ... 3, and is 10 again in the seventh. So 60 orders fill it
/// 8 times, and what they leave in stock is 7 + 6 + 5 ... in turn.
#[test]
fn a_variable_keeps_its_value_from_order_to_order() {
    let all = tallies(&json!([
        set("stock", "stock - 1"),
        when(
            "stock <= 3",
            &json!([set("stock", "10"), count("filled")]),
            &json!([])
        ),
        record("stock", "stock"),
    ]));
    // Eight rounds of 9 + 8 + 7 + 6 + 5 + 4 + 10 = 49, and then 9, 8, 7, 6.
    let average = f64::from(8 * 49 + 30) / 60.0;
    assert_eq!(all[0], ("filled".into(), 8, 0.0));
    assert_eq!((all[1].0.as_str(), all[1].1), ("stock", 60));
    assert!((all[1].2 - average).abs() < 1e-12, "{all:?}");
}

#[test]
fn variables_hold_every_kind() {
    let all = tallies(&json!([
        when("last == \"nothing\"", &json!([count("first")]), &json!([])),
        when("open", &json!([count("open")]), &json!([count("closed")])),
        when(
            "shelf == \"left\"",
            &json!([set("shelf", "\"right\"")]),
            &json!([set("shelf", "\"left\""), count("left")])
        ),
        set("open", "not open"),
        set("entity.product", "\"Lamp\""),
        set("last", "entity.product"),
        set("name", "last"),
        when(
            "name ~= entity.product",
            &json!([count("never")]),
            &json!([])
        ),
    ]));
    let counts: Vec<_> = all.iter().map(|it| (it.0.as_str(), it.1)).collect();
    assert_eq!(
        counts,
        [("closed", 30), ("first", 1), ("left", 30), ("open", 30)]
    );
}

#[test]
fn logic_knows_inputs_and_looks_rows_up() {
    let all = tallies(&json!([
        record("size", "order_size + walk_time"),
        record("same", "p1"),
        set("entity.product", "\"Chair\""),
        record(
            "chair",
            "products[entity.product].pick_time * products[entity.product].pieces"
        ),
        when(
            "products[entity.product].heavy",
            &json!([count("heavy")]),
            &json!([])
        ),
        when(
            "products[\"Lamp\"].zone == \"B\"",
            &json!([count("zone")]),
            &json!([])
        ),
        // Empty cells are 0, no and an empty text.
        record("rug", "products[\"Rug\"].pick_time"),
        when(
            "products[\"Rug\"].heavy",
            &json!([count("never")]),
            &json!([])
        ),
        record("price", "levels[entity.lines - 0.5].price"),
    ]));
    assert_eq!(
        all,
        [
            ("chair".into(), 60, 80.0),
            ("heavy".into(), 60, 0.0),
            ("price".into(), 60, 20.0),
            ("rug".into(), 60, 0.0),
            ("same".into(), 60, 12.0),
            ("size".into(), 60, 132.0),
            ("zone".into(), 60, 0.0),
        ]
    );
}

#[test]
fn a_text_can_come_from_the_name_of_a_type() {
    let mut model = model(&json!([
        set("entity.product", "entity.type"),
        when(
            "entity.product == \"Big\"",
            &json!([count("big")]),
            &json!([])
        ),
    ]));
    model["entityTypes"] = json!({"t1": {"name": "Big", "color": "#2f6db5"}});
    model["blocks"]["in"]["settings"]["entityType"] = json!("t1");
    let ours = run(&model).unwrap();
    model["blocks"]["desk"]["logic"] = json!({"script": script(&model)});
    assert_eq!(run(&model).unwrap(), ours);
    let desk = ours.1.blocks.iter().find(|it| it.id == "desk").unwrap();
    assert_eq!(desk.tallies[0].count, 60);
}

/// The work takes what is in the table, as many times as the variable says.
#[test]
fn settings_use_variables_and_tables() {
    for (time, seconds) in [
        ("products[\"Lamp\"].pick_time", 30.0),
        ("products[entity.product].pick_time", 40.0),
        ("products[last].pick_time + 1 s", 41.0),
        ("stock * 2 s", 20.0),
        ("levels[1].price * 1 s", 10.0),
        ("levels[entity.lines - 2].price * 1 s", 10.0),
    ] {
        let mut model = model(&json!([]));
        model["attributes"]["a4"]["default"] = json!("Chair");
        model["variables"]["v3"]["start"] = json!("Chair");
        model["blocks"]["desk"]["settings"]["time"] = json!(time);
        let (_, report) = run(&model).unwrap();
        // The last one comes at 09:00 and has 30 s.
        let desk = report.blocks.iter().find(|it| it.id == "desk").unwrap();
        let done = if seconds > 30.0 { 59 } else { 60 };
        assert_eq!(desk.left, done, "{time}");
        let work = report.time_in_system.mean().unwrap();
        assert!((work - seconds).abs() < 1e-9, "{time}: {work}");
    }
}

#[test]
fn mistakes_in_logic_are_explained() {
    for (steps, message) in [
        (
            json!([set("entity.size", "\"XL\"")]),
            "entity.size is never \"XL\", only \"S\", \"M\", \"L\"",
        ),
        (
            json!([set("shelf", "\"up\"")]),
            "shelf is never \"up\", only \"left\", \"right\"",
        ),
        (
            json!([when(
                "entity.size == \"XL\"",
                &json!([count("a")]),
                &json!([])
            )]),
            "entity.size is never \"XL\", only \"S\", \"M\", \"L\"",
        ),
        (
            json!([set("entity.lines", "\"many\"")]),
            "This must be a number, but it is a text",
        ),
        (
            json!([set("entity.fragile", "1")]),
            "This must be yes or no, but it is a number",
        ),
        (
            json!([set("stock", "open")]),
            "This must be a number, but it is yes or no",
        ),
        (
            json!([set("products", "1")]),
            "products already means something else",
        ),
        (
            json!([record("a", "products")]),
            "Say which row of products, such as products[entity.product]",
        ),
        (
            json!([record("a", "products[\"Sofa\"].pieces")]),
            "There is no row \"Sofa\" in products",
        ),
        (
            json!([record("a", "products[\"Rug\"].colour")]),
            "There is no column colour in products",
        ),
        (
            json!([record("a", "products[1].pieces")]),
            "This must be a text, but it is a number",
        ),
        (
            json!([record("a", "sofas[1].pieces")]),
            "There is no table sofas",
        ),
        (
            json!([record("a", "levels[3].price")]),
            "There is no row 3 in levels",
        ),
        (
            json!([record("a", "levels[1]")]),
            "Say which column of levels, such as levels[...].time",
        ),
    ] {
        assert_eq!(mistake(&steps), message);
    }
}

#[test]
fn a_run_stops_at_a_missing_row_and_at_a_value_that_is_no_choice() {
    let missing = json!([record("a", "products[entity.product].pieces")]);
    let wrong = json!([set("entity.size", "last")]);
    for (steps, message) in [
        (&missing, "There is no row \"\" in products"),
        (&wrong, "entity.size can only be \"S\", \"M\" or \"L\""),
    ] {
        let mut model = model(steps);
        assert_eq!(run(&model).unwrap_err(), message);
        model["blocks"]["desk"]["logic"] = json!({"script": script(&model)});
        assert_eq!(run(&model).unwrap_err(), message);
    }
}

#[test]
fn scripts_change_only_what_is_there() {
    for (body, message) in [
        ("sold = 1", "Only entity can be changed here"),
        ("math = 1", "Only entity can be changed here"),
        ("walk_time = 1", "Only entity can be changed here"),
        ("products.Chair = 1", "The table products cannot be changed"),
        (
            "products.Chair.pieces = 1",
            "Only entity can be changed here",
        ),
        (
            "local a = products.Chair.colour",
            "There is no column colour in products",
        ),
        ("local a = products[1]", "There is no row 1 in products"),
        ("stock = \"many\"", "stock must be a number"),
        ("open = nil", "open must be true or false"),
        ("entity.size = 3", "entity.size must be a text"),
        ("last = 3", "last must be a text"),
    ] {
        let mut model = model(&json!([]));
        // Inside something that no diagram can show, so that only a run finds it.
        let source =
            format!("function on_arrive(entity)\n  for i = 1, 1 do\n    {body}\n  end\nend");
        model["blocks"]["desk"]["logic"] = json!({ "script": source });
        let error = run(&model).unwrap_err();
        assert!(error.starts_with(message), "{body}: {error}");
    }
}

#[test]
fn scripts_can_make_new_texts() {
    let mut model = model(&json!([]));
    let source = "function on_arrive(entity)\n  entity.product = \"P\" .. (entity.number % 4)\n  count(entity.product)\n  last = last .. \"\"\nend";
    model["blocks"]["desk"]["logic"] = json!({ "script": source });
    let (_, report) = run(&model).unwrap();
    let desk = report.blocks.iter().find(|it| it.id == "desk").unwrap();
    let counts: Vec<_> = desk.tallies.iter().map(|it| it.count).collect();
    assert_eq!(counts, [15; 4]);
}

#[test]
fn mistakes_in_definitions_name_their_place() {
    let cases = [
        ("/variables/v1/name", json!("in stock"), "v1", "name"),
        ("/variables/v1/name", json!("math"), "v1", "name"),
        ("/variables/v1/name", json!("walk_time"), "v1", "name"),
        ("/variables/v2/name", json!("stock"), "v2", "name"),
        ("/variables/v1/start", json!("stock + 1"), "v1", "start"),
        ("/variables/v1/start", json!("open + 1"), "v1", "start"),
        ("/variables/v2/start", json!("1"), "v2", "start"),
        ("/variables/v4/start", json!("up"), "v4", "start"),
        (
            "/variables/v4/choices",
            json!(["left", "left"]),
            "v4",
            "choices",
        ),
        ("/variables/v4/choices", json!([]), "v4", "choices"),
        ("/attributes/a1/default", json!("many"), "a1", "default"),
        ("/attributes/a2/default", json!("true"), "a2", "default"),
        ("/tables/d1/name", json!("stock"), "d1", "name"),
        (
            "/tables/d1/columns/1/name",
            json!("pick time"),
            "d1",
            "columns.c2",
        ),
        (
            "/tables/d1/columns/1/name",
            json!("name"),
            "d1",
            "columns.c2",
        ),
        ("/tables/d1/columns/1/key", json!(true), "d1", "columns.c2"),
        ("/tables/d1/rows/1/0", json!("Chair"), "d1", "rows.1.c1"),
        ("/tables/d1/rows/1/0", json!(""), "d1", "rows.1.c1"),
        ("/tables/d1/rows/1/1", json!("40"), "d1", "rows.1.c2"),
        ("/tables/d1/rows/1/2", json!("2.5"), "d1", "rows.1.c3"),
        ("/tables/d1/rows/1/3", json!("maybe"), "d1", "rows.1.c4"),
    ];
    for (path, value, element, setting) in cases {
        let mut model = model(&json!([]));
        let (parent, key) = path.rsplit_once('/').unwrap();
        let parent = model.pointer_mut(parent).unwrap();
        match parent {
            Value::Array(all) => all[key.parse::<usize>().unwrap()] = value.clone(),
            other => other[key] = value.clone(),
        }
        let compiled = compiled(&model);
        assert_eq!(compiled.program, None, "{path}: {value}");
        let is_blamed = compiled.diagnostics.iter().any(|it| {
            it.element.as_deref() == Some(element) && it.setting.as_deref() == Some(setting)
        });
        assert!(is_blamed, "{path}: {value}: {:#?}", compiled.diagnostics);
    }
}

/// A list of orders on the first two days of a run.
fn with_list() -> Value {
    let mut model = model(&json!([
        record("lines", "entity.lines"),
        record("time", "time_of_day()"),
        when("entity.size == \"L\"", &json!([count("L")]), &json!([])),
        when("entity.type == \"Big\"", &json!([count("big")]), &json!([])),
        when("entity.fragile", &json!([count("fragile")]), &json!([])),
        record("due", "entity.due"),
    ]));
    model["run"] = json!({"start": "08:00", "stop": "08:00", "days": 3, "date": "2026-12-28"});
    model["entityTypes"] =
        json!({"t1": {"name": "Big", "color": "#2f6db5", "values": {"a1": "7"}}});
    model["tables"]["d3"] = json!({"name": "orders", "columns": [
        {"id": "c1", "name": "arrived", "holds": "dateTime", "fills": "arrival"},
        {"id": "c2", "name": "kind", "holds": "text", "fills": "type"},
        {"id": "c3", "name": "lines", "holds": "whole", "fills": {"attribute": "a1"}},
        {"id": "c4", "name": "size", "holds": "text", "fills": {"attribute": "a3"}},
        {"id": "c5", "name": "fragile", "holds": "yesNo", "fills": {"attribute": "a2"}},
        {"id": "c6", "name": "due", "holds": "dateTime", "fills": {"attribute": "a5"}},
    ], "rows": [
        ["2026-12-29 10:00", "Big", "", "L", "no", ""],
        ["2026-12-28 09:00", "", "4", "", "", "2026-12-28 10:00"],
        ["2026-12-28 07:59", "", "100", "", "", ""],
        ["2026-12-28 09:00", "Big", "1", "", "", ""],
        ["2027-01-28 09:00", "", "100", "", "", ""],
    ]});
    model["blocks"]["in"]["settings"]["table"] = json!("d3");
    model
}

#[test]
fn a_source_takes_its_orders_from_a_table() {
    let model = with_list();
    let all = compiled(&model).diagnostics;
    let messages: Vec<_> = all.iter().map(|it| it.message.as_str()).collect();
    assert_eq!(
        messages,
        ["2 rows of orders do not arrive, because they are outside of the run"]
    );
    let (_, report) = run(&model).unwrap();
    assert_eq!(report.created, 3);
    let desk = report.blocks.iter().find(|it| it.id == "desk").unwrap();
    let all: Vec<_> = (desk.tallies.iter())
        .map(|it| (it.name.as_str(), it.count, it.values.mean().unwrap_or(0.0)))
        .collect();
    let hour = 3600.0;
    assert_eq!(
        all,
        [
            ("L", 1, 0.0),
            ("big", 2, 0.0),
            // Only the third one, an hour later than the run starts and one more.
            ("due", 3, 2.0 * hour / 3.0),
            ("fragile", 2, 0.0),
            ("lines", 3, (4.0 + 1.0 + 7.0) / 3.0),
            ("time", 3, (9.0 + 9.0 + 10.0) * hour / 3.0),
        ]
    );
}

#[test]
fn a_copy_runs_like_a_table_that_was_typed() {
    let typed = with_list();
    let mut copied = typed.clone();
    copied["databases"] = json!({"b1": {"name": "Shop", "system": "sqlite", "files": ["shop.db"]}});
    copied["tables"]["d3"]["copy"] = json!({
        "database": "b1", "table": "sales", "where": "lines > 0", "at": "2026-12-30 14:05",
    });
    assert_eq!(run(&typed).unwrap(), run(&copied).unwrap());
    // A model has no place for a password.
    copied["databases"]["b1"]["password"] = json!("secret");
    let problems = load_model(&copied.to_string()).unwrap_err();
    assert_eq!(problems[0].element.as_deref(), Some("b1"));
    assert!(problems[0].message.contains("password"));
}

#[test]
fn times_of_day_and_plain_times_arrive_as_well() {
    for (holds, rows, times) in [
        // The second one is before the start, so it comes on the next day.
        ("timeOfDay", ["08:30", "07:00"], [8.5, 7.0]),
        ("time", ["30 min", "2 h"], [8.5, 10.0]),
    ] {
        let mut model = with_list();
        model["tables"]["d3"] = json!({"name": "orders", "columns": [
            {"id": "c1", "name": "at", "holds": holds, "fills": "arrival"}],
            "rows": rows.map(|it| [it])});
        let (_, report) = run(&model).unwrap();
        let desk = report.blocks.iter().find(|it| it.id == "desk").unwrap();
        let time = desk.tallies.iter().find(|it| it.name == "time").unwrap();
        assert_eq!(
            time.values.mean(),
            Some((times[0] + times[1]) / 2.0 * 3600.0)
        );
    }
}

#[test]
fn a_list_stops_after_as_many_as_it_should() {
    let mut model = with_list();
    model["blocks"]["in"]["settings"]["stopAfter"] = json!(2);
    assert_eq!(run(&model).unwrap().1.created, 2);
}

#[test]
fn a_list_needs_what_fits() {
    let cases = [
        ("/blocks/in/settings/table", json!("gone"), "in", "table"),
        ("/tables/d3/columns/0/fills", json!(null), "in", "table"),
        (
            "/tables/d3/columns/0/holds",
            json!("text"),
            "d3",
            "columns.c1",
        ),
        (
            "/tables/d3/columns/2/fills",
            json!({"attribute": "a2"}),
            "d3",
            "columns.c3",
        ),
        (
            "/tables/d3/columns/2/fills",
            json!({"attribute": "gone"}),
            "d3",
            "columns.c3",
        ),
        ("/tables/d3/rows/1/0", json!(""), "d3", "rows.1.c1"),
        ("/tables/d3/rows/0/1", json!("Huge"), "d3", "rows.0.c2"),
        ("/tables/d3/rows/0/3", json!("XL"), "d3", "rows.0.c4"),
    ];
    for (path, value, element, setting) in cases {
        let mut model = with_list();
        *model.pointer_mut(path).unwrap() = value.clone();
        let compiled = compiled(&model);
        assert_eq!(compiled.program, None, "{path}: {value}");
        let is_blamed = compiled.diagnostics.iter().any(|it| {
            it.element.as_deref() == Some(element) && it.setting.as_deref() == Some(setting)
        });
        assert!(is_blamed, "{path}: {value}: {:#?}", compiled.diagnostics);
    }
}

/// Four orders with 3 lines each make one load with 12 lines, and a load is of a
/// size only if all in it are.
#[test]
fn a_load_adds_numbers_and_keeps_what_is_the_same() {
    let mut model = model(&json!([]));
    model["blocks"]["desk"] = json!({"name": "Pack", "settings": {"kind": "batch", "size": 4}});
    model["blocks"]["in"]["logic"] = json!({"steps": {"on_create": [
        when("entity.number % 4 == 1", &json!([set("entity.size", "\"S\"")]), &json!([])),
        set("entity.product", "\"Rug\""),
        set("entity.fragile", "entity.number % 4 == 0"),
    ]}});
    model["blocks"]["out"] = json!({"name": "Look", "settings": {"kind": "delay", "time": "0 s"},
    "logic": {"steps": {"on_arrive": [
        record("lines", "entity.lines"),
        when("entity.size == \"\" or entity.size == \"M\"", &json!([count("no size")]), &json!([])),
        when("entity.product == \"Rug\"", &json!([count("rug")]), &json!([])),
        when("entity.fragile", &json!([count("fragile")]), &json!([])),
    ]}}});
    model["blocks"]["end"] = json!({"name": "End", "settings": {"kind": "sink"}});
    model["connections"]["l3"] = json!({"from": "out", "to": "end", "distance": {"mode": "typed", "length": {"value": 0, "unit": "m"}}});
    let (_, report) = run(&model).unwrap();
    let look = report.blocks.iter().find(|it| it.id == "out").unwrap();
    let all: Vec<_> = (look.tallies.iter())
        .map(|it| (it.name.as_str(), it.count, it.values.mean().unwrap_or(0.0)))
        .collect();
    assert_eq!(
        all,
        [
            ("fragile", 15, 0.0),
            ("lines", 15, 12.0),
            ("no size", 15, 0.0),
            ("rug", 15, 0.0)
        ]
    );
}
