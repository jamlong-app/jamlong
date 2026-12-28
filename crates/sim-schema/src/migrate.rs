//! Turns documents of an old version into the next one. The studio does the same
//! with what it opens, because it cannot wait for the engine (`upgrade.ts`).

use crate::names::{keys, reference, short};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

type Object = Map<String, Value>;

/// What the text of a value needs from its model.
#[derive(Default)]
struct Known {
    /// How formulas write each attribute, by its ID.
    attributes: BTreeMap<String, String>,
    /// The same for the parameters.
    parameters: BTreeMap<String, String>,
}

/// Values became functions as text: `{ "from": "exponential", "mean": ... }` is
/// `exponential(5 min)`. Entities in an arrival can vary as well.
pub fn to_2(root: &mut Object) {
    let known = Known::of(root);
    let shown = shown_counts(root);
    count_at(root, &shown);
    if let Some(Value::Object(all)) = root.get_mut("subsystems") {
        for floor in all.values_mut().filter_map(Value::as_object_mut) {
            count_at(floor, &shown);
        }
    }
    // Scenarios of an experiment. What a copy of a subsystem shows has a name
    // of its own there, which `sim-experiments` looks after.
    let factors: Vec<_> = (root.get("factors").and_then(Value::as_array).into_iter())
        .flatten()
        .filter(|it| it["key"] == "atATime")
        .filter_map(|it| Some(it["id"].as_str()?.to_owned()))
        .collect();
    if let Some(Value::Array(scenarios)) = root.get_mut("scenarios") {
        for values in scenarios.iter_mut().filter_map(|it| it.get_mut("values")) {
            for id in &factors {
                as_text(values.get_mut(id));
            }
        }
    }
    for value in root.values_mut() {
        rewrite(value, &known);
    }
}

fn as_text(value: Option<&mut Value>) {
    if let Some(value) = value
        && value.is_number()
    {
        *value = number(value).into();
    }
}

/// For each subsystem, which of the settings that it shows is a number of
/// entities. It may show what a subsystem inside it shows.
fn shown_counts(root: &Object) -> Vec<(String, String)> {
    let mut found: Vec<(String, String)> = Vec::new();
    let Some(Value::Object(all)) = root.get("subsystems") else {
        return found;
    };
    loop {
        let before = found.len();
        for (of, it) in all {
            let settings = it.get("settings").and_then(Value::as_object);
            for (id, shown) in settings.into_iter().flatten() {
                let block = &it["blocks"][shown["block"].as_str().unwrap_or("")]["settings"];
                let is_count = if block["kind"] == "subsystem" {
                    let (inside, key) = (block["of"].as_str(), shown["key"].as_str());
                    (found.iter()).any(|(of, id)| Some(&**of) == inside && Some(&**id) == key)
                } else {
                    block["kind"] == "source" && shown["key"] == "atATime"
                };
                let entry = (of.clone(), id.clone());
                if is_count && !found.contains(&entry) {
                    found.push(entry);
                }
            }
        }
        if found.len() == before {
            return found;
        }
    }
}

fn count_at(floor: &mut Object, shown: &[(String, String)]) {
    let Some(Value::Object(blocks)) = floor.get_mut("blocks") else {
        return;
    };
    for settings in blocks.values_mut().filter_map(|it| it.get_mut("settings")) {
        if settings["kind"] == "source" {
            as_text(settings.get_mut("atATime"));
        } else if settings["kind"] == "subsystem" {
            let of = settings["of"].as_str().unwrap_or("").to_owned();
            if let Some(values) = settings.get_mut("values") {
                for (_, id) in shown.iter().filter(|it| it.0 == of) {
                    as_text(values.get_mut(id));
                }
            }
        }
    }
}

impl Known {
    fn of(root: &Object) -> Self {
        let named = |list: &str| -> Vec<(String, Value)> {
            let all = root.get(list).and_then(Value::as_object);
            let mut all: Vec<_> = (all.into_iter().flatten())
                .map(|(id, it)| (id.clone(), it.clone()))
                .collect();
            all.sort_by(|a, b| a.0.cmp(&b.0));
            all
        };
        let attributes = named("attributes");
        let keys = keys(
            attributes
                .iter()
                .map(|it| it.1["name"].as_str().unwrap_or("")),
        );
        let attributes = attributes.into_iter().zip(keys);
        let parameters = named("parameters").into_iter().filter_map(|(id, it)| {
            let name = short(it["name"].as_str()?);
            // One that no formula can name is there with its value.
            Some((id, name.or_else(|| quantity(&it["value"]))?))
        });
        Self {
            attributes: attributes
                .map(|((id, _), key)| (id, reference(&key)))
                .collect(),
            parameters: parameters.collect(),
        }
    }

    /// Nothing if it is something else.
    fn text(&self, it: &Object) -> Option<String> {
        let part = |key: &str| quantity(it.get(key)?);
        let id = || it.get("id")?.as_str();
        match (it.get("from")?.as_str()?, it.len()) {
            ("constant", 2) => part("value"),
            ("exponential", 2) => Some(format!("exponential({})", part("mean")?)),
            ("uniform", 3) => Some(format!("uniform({}, {})", part("min")?, part("max")?)),
            ("triangular", 4) => {
                let (min, mode, max) = (part("min")?, part("mode")?, part("max")?);
                Some(format!("triangular({min}, {mode}, {max})"))
            }
            // An unknown one gets its message from the compiler.
            ("parameter", 2) => {
                let id = id()?;
                let lost = || short(id).unwrap_or_else(|| "parameter".into());
                Some(self.parameters.get(id).cloned().unwrap_or_else(lost))
            }
            ("attribute", 2 | 3) => {
                let id = id()?;
                let known = self.attributes.get(id).cloned();
                let name = known.unwrap_or_else(|| reference(id));
                match it.get("each") {
                    Some(each) if !each.is_null() => Some(format!("{name} * {}", quantity(each)?)),
                    _ => Some(name),
                }
            }
            _ => None,
        }
    }
}

/// `5 min`, from a number with its unit.
fn quantity(it: &Value) -> Option<String> {
    let it = it.as_object()?;
    let (value, unit) = (it.get("value")?, it.get("unit")?.as_str()?);
    let value = value.is_number().then(|| number(value))?;
    Some(format!("{value} {unit}").trim_end().to_owned())
}

/// As short as it can be: 5.0 is 5.
fn number(value: &Value) -> String {
    value
        .as_f64()
        .map_or_else(|| value.to_string(), |it| it.to_string())
}

fn rewrite(value: &mut Value, known: &Known) {
    match value {
        Value::Object(it) => {
            if let Some(text) = known.text(it) {
                *value = text.into();
            } else {
                it.values_mut().for_each(|it| rewrite(it, known));
            }
        }
        Value::Array(all) => all.iter_mut().for_each(|it| rewrite(it, known)),
        _ => {}
    }
}
