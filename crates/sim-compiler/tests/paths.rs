//! Links that follow the paths of the floor.

use serde_json::{Value, json};
use sim_compiler::{Compiled, compile_text};

/// A source at (0, 0) and a sink 20 m to the right, with an aisle in front.
fn compile(floor: &Value, line: &str) -> Compiled {
    let model = json!({
        "schemaVersion": 1,
        "name": "Aisle",
        "blocks": {
            "in": { "name": "In", "settings": { "kind": "source" } },
            "out": { "name": "Out", "settings": { "kind": "sink" } },
        },
        "connections": { "l": { "from": "in", "to": "out" } },
    });
    let node = json!({ "x": 0, "y": 0 });
    let layout = json!({
        "schemaVersion": 1,
        "blocks": {
            "in": { "x": 0, "y": 0, "outNode": node },
            "out": { "x": 20, "y": 0, "inNode": node },
        },
        "connections": { "l": { "line": line } },
        "floor": floor,
    });
    compile_text(&model.to_string(), &layout.to_string())
}

fn aisle(one_way: bool) -> Value {
    json!({
        "points": { "a": { "x": 25, "y": 6 }, "b": { "x": -5, "y": 6 } },
        "paths": { "p": { "from": "a", "to": "b", "oneWay": one_way } },
    })
}

#[test]
fn a_link_is_as_long_as_its_way_over_the_paths() {
    let length = |line| compile(&aisle(false), line).program.unwrap().links[0].length;
    assert_eq!(length("straight"), 20.0);
    assert_eq!(length("paths"), 6.0 + 20.0 + 6.0);
}

#[test]
fn says_which_link_has_no_way() {
    let problem = |floor: &Value| {
        let compiled = compile(floor, "paths");
        assert!(compiled.program.is_none(), "it should not compile");
        let first = compiled.diagnostics[0].clone();
        assert_eq!(first.element.as_deref(), Some("l"));
        assert_eq!(first.setting.as_deref(), Some("line"));
        first.message
    };
    assert!(problem(&json!({})).contains("there are none"));
    assert!(problem(&aisle(true)).contains("do not lead"));
}
