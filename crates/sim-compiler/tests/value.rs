//! Values that vary: what their text means, and what is wrong with it.

use serde_json::json;
use sim_compiler::compile_text;
use sim_compiler::value::{Description, Wanted, describe};
use sim_core::math;
use sim_core::program::{Kind, Program, Sampler};
use sim_schema::load::load_model;
use sim_schema::model::ModelDocument;
use sim_schema::units::Dimension;

fn model() -> ModelDocument {
    let text = json!({
        "schemaVersion": 4,
        "name": "Values",
        "attributes": {
            "a1": { "name": "Lines", "measures": "number" },
            "a2": { "name": "Work", "measures": "time" },
        },
        "parameters": {
            "p1": { "name": "Pack time", "value": { "value": 4, "unit": "min" } },
        },
    });
    load_model(&text.to_string()).unwrap()
}

fn time(text: &str) -> Description {
    let wanted = Wanted {
        dimension: Dimension::Time,
        asks_order: true,
    };
    describe(&model(), text, wanted, false)
}

fn count(text: &str) -> Description {
    let wanted = Wanted {
        dimension: Dimension::Number,
        asks_order: false,
    };
    describe(&model(), text, wanted, true)
}

#[track_caller]
fn near(found: f64, wanted: f64) {
    assert!(
        (found / wanted - 1.0).abs() < 0.01,
        "{found} is not {wanted}"
    );
}

#[test]
fn right_values_have_no_problem() {
    for text in [
        "5 min",
        "0 s",
        "1.5 h",
        "2 * 3 min + 10 s",
        "exponential(5 min)",
        "lognormal(5 min, 150 s)",
        "values(2 min, 30, 5 min, 70)",
        "1 min + exponential(4 min)",
        "math.max(1 min, normal(5 min, 2 min))",
        "entity.lines * 30 s",
        "entity.work + 1 min",
        "entity.lines * exponential(30 s)",
        "pack_time",
        "uniform(pack_time, 2 * pack_time)",
    ] {
        assert_eq!(time(text).problem, None, "{text}");
    }
    for text in [
        "1",
        "12",
        "math.random(1, 5)",
        "poisson(4)",
        "values(1, 2, 3, 1)",
    ] {
        assert_eq!(count(text).problem, None, "{text}");
    }
}

#[test]
fn wrong_values_say_what_to_do() {
    let problem = |it: Description| it.problem.unwrap_or_default();
    for text in [
        "5",
        "5 m",
        "exponential(5)",
        "entity.lines",
        "2 min * 3 min",
    ] {
        assert!(!problem(time(text)).is_empty(), "{text}");
    }
    assert!(problem(time("5")).contains("5 min"));
    for text in [
        "",
        "exponential(",
        "expo(5 min)",
        "uniform(5 min, 2 min)",
        "erlang(5 min, 2.5)",
        "lognormal(5 min)",
        "values(2 min)",
        "5 min + 3 m",
        "0 min - 5 min",
        "1 min / 0",
        "entity.nothing * 1 min",
        "nothing",
        "print(5)",
    ] {
        assert!(!problem(time(text)).is_empty(), "{text}");
    }
    for text in ["0", "2.5", "3 min", "poisson(0)", "entity.lines"] {
        assert!(!problem(count(text)).is_empty(), "{text}");
    }
}

#[test]
fn a_description_has_the_numbers_of_theory() {
    let of = |text: &str| time(text).spread.unwrap();
    let it = of("exponential(5 min)");
    near(it.average, 300.0);
    near(it.half, 300.0 * math::ln(2.0));
    near(it.most, 300.0 * math::ln(20.0));
    assert!(it.is_smooth && !it.is_estimate);
    let it = of("values(2 min, 30, 5 min, 70)");
    near(it.average, 0.3 * 120.0 + 0.7 * 300.0);
    assert!(!it.is_smooth);
    assert_eq!(it.points.len(), 2);
    // One that goes below 0 is drawn again. A longer formula stops at 0.
    let it = of("normal(1 min, 1 min)");
    near(it.below, 0.1587);
    assert!(it.is_redrawn);
    let it = of("normal(1 min, 1 min) * 2");
    assert!(it.is_estimate && !it.is_redrawn && it.below > 0.1);
    let it = of("1 min + exponential(4 min)");
    assert!(it.is_estimate && (it.average / 300.0 - 1.0).abs() < 0.05);

    let it = count("math.random(1, 5)").spread.unwrap();
    near(it.average, 3.0);
    assert_eq!(it.points.len(), 5);
    for constant in ["5 min", "2 * 3 min", "pack_time"] {
        assert_eq!(time(constant).spread, None, "{constant}");
    }
    assert_eq!(time("entity.lines * 30 s").spread, None);
}

/// A Source and a Service with these values.
fn compile(every: &str, size: &str, work: &str) -> Program {
    let model = json!({
        "schemaVersion": 4,
        "name": "Values",
        "run": { "start": "08:00", "stop": "16:00" },
        "attributes": { "a1": { "name": "Lines", "measures": "number" } },
        "blocks": {
            "in": { "name": "In", "settings": {
                "kind": "source", "every": every, "atATime": size,
            } },
            "work": { "name": "Work", "settings": { "kind": "service", "time": work } },
            "out": { "name": "Out", "settings": { "kind": "sink" } },
        },
        "connections": {
            "l1": { "from": "in", "to": "work" },
            "l2": { "from": "work", "to": "out" },
        },
    });
    let layout = json!({
        "schemaVersion": 4,
        "blocks": {
            "in": { "x": 0, "y": 0 }, "work": { "x": 20, "y": 0 }, "out": { "x": 40, "y": 0 },
        },
    });
    let compiled = compile_text(&model.to_string(), &layout.to_string());
    compiled
        .program
        .unwrap_or_else(|| panic!("{:?}", compiled.diagnostics))
}

/// What the engine already drew by itself stays as it was, so that models keep
/// their results.
#[test]
fn simple_functions_have_their_own_sampler() {
    let program = compile("exponential(5 min)", "3", "entity.lines * 30 s");
    for block in &program.blocks {
        match &block.kind {
            Kind::Source(source) => {
                assert_eq!(source.every, Sampler::Exponential { mean: 300.0 });
                assert_eq!(source.at_a_time, Sampler::Constant(3.0));
            }
            Kind::Service { time, .. } => {
                let (attribute, times) = (0, 30.0);
                assert_eq!(*time, Sampler::Attribute { attribute, times });
            }
            _ => {}
        }
    }
    assert!(program.formulas.is_empty());
}

#[test]
fn longer_functions_become_formulas() {
    let program = compile(
        "1 min + exponential(4 min)",
        "math.random(1, 5)",
        "gamma(1 min, 20 s)",
    );
    assert_eq!(program.formulas.len(), 3);
}
