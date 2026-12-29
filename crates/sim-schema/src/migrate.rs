//! Turns documents of an old version into the next one. The studio does the same
//! with what it opens, because it cannot wait for the engine (`upgrade.ts`).

use crate::names::{field, keys_beside, short};
use serde_json::{Map, Value, json};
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
        let names = (attributes.iter()).map(|it| it.1["name"].as_str().unwrap_or(""));
        let keys = keys_beside("rush", names);
        let attributes = attributes.into_iter().zip(keys);
        let parameters = named("parameters").into_iter().filter_map(|(id, it)| {
            let name = short(it["name"].as_str()?);
            // One that no formula can name is there with its value.
            Some((id, name.or_else(|| quantity(&it["value"]))?))
        });
        Self {
            attributes: attributes.map(|((id, _), key)| (id, order(&key))).collect(),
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
                let name = known.unwrap_or_else(|| order(id));
                match it.get("each") {
                    Some(each) if !each.is_null() => Some(format!("{name} * {}", quantity(each)?)),
                    _ => Some(name),
                }
            }
            _ => None,
        }
    }
}

/// An attribute, as formulas had it before version 4.
fn order(key: &str) -> String {
    format!("order{}", field(key))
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

/// A schedule was a block on the floor. Now the model has them in two lists:
/// working hours, and the arrival rates that Sources follow.
pub fn to_3(root: &mut Object) {
    let hours = Hours::of(root);
    if hours.found.is_empty() {
        return;
    }
    for floor in std::iter::once(None).chain(subsystem_ids(root).into_iter().map(Some)) {
        let Some(it) = floor_of(root, floor.as_deref()) else {
            continue;
        };
        let place = floor.as_deref().unwrap_or("");
        if let Some(Value::Object(shown)) = it.get_mut("settings") {
            shown.retain(|_, it| !hours.is_schedule(place, &it["block"]));
        }
        let Some(Value::Object(blocks)) = it.get_mut("blocks") else {
            continue;
        };
        blocks.retain(|id, _| !hours.found.contains_key(&(place.to_owned(), id.clone())));
        for settings in blocks.values_mut().filter_map(|it| it.get_mut("settings")) {
            if settings["kind"] == "subsystem" {
                let of = settings["of"].as_str().unwrap_or("").to_owned();
                let Some(Value::Object(values)) = settings.get_mut("values") else {
                    continue;
                };
                values.retain(|id, _| hours.shown.get(&(of.clone(), id.clone())) != Some(&None));
                for (id, value) in values.iter_mut() {
                    if let Some(Some(follower)) = hours.shown.get(&(of.clone(), id.clone())) {
                        let named = hours.named(place, value, *follower);
                        *value = named.unwrap_or_else(|| value.clone());
                    }
                }
            } else if let Some(follower) = Follower::of(settings)
                && let Some(named) = hours.named(place, &settings["schedule"], follower)
            {
                settings["schedule"] = named;
            }
        }
    }
    for (list, all) in [("schedules", hours.shifts), ("arrivalRates", hours.rates)] {
        if !all.is_empty() {
            root.insert(list.to_owned(), Value::Object(all));
        }
    }
}

fn subsystem_ids(root: &Object) -> Vec<String> {
    let all = root.get("subsystems").and_then(Value::as_object);
    let mut all: Vec<_> = all.into_iter().flatten().map(|it| it.0.clone()).collect();
    all.sort();
    all
}

fn floor_of<'a>(root: &'a mut Object, id: Option<&str>) -> Option<&'a mut Object> {
    match id {
        None => Some(root),
        Some(id) => root.get_mut("subsystems")?.get_mut(id)?.as_object_mut(),
    }
}

/// What a block takes from a schedule.
#[derive(Clone, Copy, PartialEq)]
enum Follower {
    Source,
    Other,
}

impl Follower {
    fn of(settings: &Value) -> Option<Self> {
        match settings["kind"].as_str()? {
            "source" => Some(Self::Source),
            "service" | "resourcePool" | "gate" => Some(Self::Other),
            _ => None,
        }
    }
}

/// The schedules of all floors. The floor of the model has an empty name.
#[derive(Default)]
struct Hours {
    /// By floor and ID: the new IDs as a schedule and as an arrival rate. None if
    /// it was turned off, so that nothing follows it.
    found: BTreeMap<(String, String), Option<(String, String)>>,
    /// By subsystem and shown setting: who follows the schedule that it names.
    /// None if it is the list of times of a schedule inside.
    shown: BTreeMap<(String, String), Option<Follower>>,
    shifts: Object,
    rates: Object,
}

impl Hours {
    fn of(root: &Object) -> Self {
        let mut it = Self::default();
        let floors: Vec<(String, &Object)> = std::iter::once((String::new(), root))
            .chain(subsystem_ids(root).into_iter().filter_map(|id| {
                let floor = root["subsystems"][&id].as_object()?;
                Some((id, floor))
            }))
            .collect();
        let blocks = |floor: &Object| -> Vec<(String, Value)> {
            let all = floor.get("blocks").and_then(Value::as_object);
            let mut all: Vec<_> = (all.into_iter().flatten())
                .map(|(id, it)| (id.clone(), it.clone()))
                .collect();
            all.sort_by(|a, b| a.0.cmp(&b.0));
            all
        };
        it.find_shown(&floors);
        // Who follows each of them.
        let mut followed: Vec<(String, String, Follower)> = Vec::new();
        for (place, floor) in &floors {
            for (_, block) in blocks(floor) {
                let settings = &block["settings"];
                if let (Some(follower), Some(id)) =
                    (Follower::of(settings), settings["schedule"].as_str())
                {
                    followed.push((place.clone(), id.to_owned(), follower));
                }
                let of = settings["of"].as_str().unwrap_or("");
                let values = settings["values"].as_object();
                for (id, value) in values.into_iter().flatten() {
                    let shown = it.shown.get(&(of.to_owned(), id.clone()));
                    if let (Some(Some(follower)), Some(id)) = (shown, value.as_str()) {
                        followed.push((place.clone(), id.to_owned(), *follower));
                    }
                }
            }
        }
        // IDs of the model must differ from each other.
        let is_schedule = |block: &Value| block["settings"]["kind"] == "schedule";
        let mut taken: Vec<String> = (blocks(root).into_iter())
            .filter(|(_, block)| !is_schedule(block))
            .map(|(id, _)| id)
            .collect();
        for list in [
            "connections",
            "attributes",
            "entityTypes",
            "functions",
            "parameters",
        ] {
            let all = root.get(list).and_then(Value::as_object);
            taken.extend(all.into_iter().flatten().map(|it| it.0.clone()));
        }
        let mut free = |id: &str| {
            let name = (1..)
                .map(|n| {
                    if n == 1 {
                        id.to_owned()
                    } else {
                        format!("{id}-{n}")
                    }
                })
                .find(|id| !taken.contains(id))
                .expect("there is no end of numbers");
            taken.push(name.clone());
            name
        };
        for (place, floor) in &floors {
            for (id, block) in blocks(floor) {
                if !is_schedule(&block) {
                    continue;
                }
                let has = |who| followed.contains(&(place.clone(), id.clone(), who));
                let (rate, other) = (has(Follower::Source), has(Follower::Other));
                let mut hours = Object::new();
                for key in ["name", "notes"] {
                    if let Some(value) = block.get(key) {
                        hours.insert(key.to_owned(), value.clone());
                    }
                }
                let times = block["settings"].get("times").cloned();
                let usual = || json!([{ "from": "08:00", "level": 2.0 }, { "from": "12:00", "level": 1.0 }, { "from": "13:00", "level": 2.0 }]);
                let times = times.unwrap_or_else(usual);
                hours.insert("hours".to_owned(), json!([{ "times": times }]));
                let hours = Value::Object(hours);
                let mut ids = (String::new(), String::new());
                if other || !rate {
                    ids.0 = free(&id);
                    it.shifts.insert(ids.0.clone(), hours.clone());
                }
                if rate {
                    ids.1 = free(&if other {
                        format!("{id}-rate")
                    } else {
                        id.clone()
                    });
                    it.rates.insert(ids.1.clone(), hours);
                }
                let is_off = block["off"] == true;
                (it.found).insert((place.clone(), id), (!is_off).then_some(ids));
            }
        }
        it
    }

    /// A subsystem can show what another one inside it shows.
    fn find_shown(&mut self, floors: &[(String, &Object)]) {
        loop {
            let before = self.shown.len();
            for (of, floor) in floors {
                let settings = floor.get("settings").and_then(Value::as_object);
                for (id, shown) in settings.into_iter().flatten() {
                    let key = shown["key"].as_str().unwrap_or("");
                    let block = shown["block"].as_str().unwrap_or("");
                    let Some(block) = floor.get("blocks").and_then(|it| it.get(block)) else {
                        continue;
                    };
                    let inside = &block["settings"];
                    let what = if inside["kind"] == "schedule" {
                        Some(None)
                    } else if inside["kind"] == "subsystem" {
                        let of = inside["of"].as_str().unwrap_or("").to_owned();
                        self.shown.get(&(of, key.to_owned())).copied()
                    } else {
                        Follower::of(inside).filter(|_| key == "schedule").map(Some)
                    };
                    if let Some(what) = what {
                        self.shown.insert((of.clone(), id.clone()), what);
                    }
                }
            }
            if self.shown.len() == before {
                return;
            }
        }
    }

    fn is_schedule(&self, floor: &str, block: &Value) -> bool {
        let block = block.as_str().unwrap_or("").to_owned();
        self.found.contains_key(&(floor.to_owned(), block))
    }

    /// The new reference, or None if there was no such schedule.
    fn named(&self, floor: &str, id: &Value, follower: Follower) -> Option<Value> {
        let found = (self.found).get(&(floor.to_owned(), id.as_str()?.to_owned()))?;
        Some(match (found, follower) {
            (None, _) => Value::Null,
            (Some(ids), Follower::Source) => ids.1.clone().into(),
            (Some(ids), Follower::Other) => ids.0.clone().into(),
        })
    }
}
