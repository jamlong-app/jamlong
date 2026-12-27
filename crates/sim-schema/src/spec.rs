//! What the studio, validation and reference docs need to know about each kind
//! of block (`docs/ARCHITECTURE.md` section 3). Adding a block needs no React.

use crate::model::{Delay, Queue, ResourcePool, Service, Settings, Sink, Source};
use crate::units::Dimension;
use schemars::JsonSchema;
use serde::Serialize;
use serde_json::{Map, Value};

#[derive(Clone, Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct BlockSpec {
    /// As in the `kind` field of a document.
    pub kind: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    /// Everyday words that find it in the Objects panel.
    pub search: &'static [&'static str],
    pub group: Group,
    /// Name of its drawing in the renderer.
    pub symbol: &'static str,
    pub footprint: Footprint,
    pub has_in: bool,
    pub has_out: bool,
    /// What waits at its second entrance, if it tells its links apart.
    pub second_in: Option<&'static str>,
    /// Its exits have numbers that matter.
    pub numbered_out: bool,
    pub settings: Vec<SettingSpec>,
    /// Settings of a new block.
    pub defaults: Map<String, Value>,
    pub live: &'static [LiveValue],
    /// Places where a user's own logic can go.
    pub hooks: &'static [Hook],
}

/// Decides the shape and colour of the tile.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Group {
    Flow,
    Routing,
    Grouping,
    Resources,
    Timing,
}

/// Standard size in metres. The width is the sum of the three parts.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Footprint {
    /// Taped zone for waiting entities.
    pub incoming: f64,
    pub model: f64,
    /// Taped zone for finished entities.
    pub outgoing: f64,
    pub length: f64,
}

impl Footprint {
    #[must_use]
    pub fn width(self) -> f64 {
        self.incoming + self.model + self.outgoing
    }
}

#[derive(Clone, Debug, Serialize, JsonSchema)]
pub struct SettingSpec {
    /// Name of the field in the document.
    pub key: &'static str,
    pub section: &'static str,
    pub label: &'static str,
    pub help: &'static str,
    #[serde(rename = "type")]
    pub kind: SettingKind,
    /// Show it only while another setting is empty, or only while it is filled in.
    pub when: Option<Condition>,
}

#[derive(Clone, Copy, Debug, Serialize, JsonSchema)]
pub struct Condition {
    pub key: &'static str,
    pub filled: bool,
    /// If there are any, the other setting must have one of these.
    pub values: &'static [&'static str],
}

#[derive(Clone, Copy, Debug, Serialize, JsonSchema)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SettingKind {
    /// A `ValueSource`.
    Value {
        dimension: Dimension,
        /// What it means when it is empty. Absent if it has to be filled in.
        empty: Option<&'static str>,
    },
    /// A plain `Quantity`.
    Quantity {
        dimension: Dimension,
    },
    /// A whole number.
    Count {
        min: u32,
    },
    /// A whole number, or empty for no limit.
    Limit {
        min: u32,
    },
    Percent,
    Choice {
        options: &'static [ChoiceOption],
    },
    /// Another block.
    Reference {
        kinds: &'static [&'static str],
        /// What it means when it is empty. Absent if it has to be filled in.
        empty: Option<&'static str>,
    },
    /// A type of entities.
    EntityType {
        empty: Option<&'static str>,
    },
    Attribute,
    /// A `Quantity` of what the attribute in another setting measures.
    AttributeValue {
        attribute: &'static str,
    },
}

#[derive(Clone, Copy, Debug, Serialize, JsonSchema)]
pub struct ChoiceOption {
    pub value: &'static str,
    pub label: &'static str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum LiveValue {
    Waiting,
    Working,
    Finished,
    Passed,
    InUse,
    /// Average time that it measured.
    Timed,
    /// How many are in its area.
    Inside,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Hook {
    OnCreate,
    OnArrive,
    OnStart,
    OnFinish,
    OnLeave,
}

const TIMES: &str = "Use any unit: 90 s, 1.5 min or 1 h.";
const INCOMING: &str = "Incoming";
const OUTGOING: &str = "Outgoing";
const TIME: SettingKind = SettingKind::Value {
    dimension: Dimension::Time,
    empty: None,
};
const PLAIN_TIME: SettingKind = SettingKind::Quantity {
    dimension: Dimension::Time,
};

const ORDERS: &[ChoiceOption] = &[
    option("firstCome", "First come"),
    option("newestFirst", "Newest first"),
    option("rushFirst", "Rush first"),
    option("highestFirst", "Highest value"),
    option("lowestFirst", "Lowest value"),
];
const ROUTES: &[ChoiceOption] = &[
    option("shortestQueue", "Shortest queue"),
    option("takeTurns", "Take turns"),
    option("firstWithSpace", "First with space"),
];

const fn option(value: &'static str, label: &'static str) -> ChoiceOption {
    ChoiceOption { value, label }
}

const fn setting(
    section: &'static str,
    key: &'static str,
    label: &'static str,
    kind: SettingKind,
    help: &'static str,
) -> SettingSpec {
    SettingSpec {
        key,
        section,
        label,
        help,
        kind,
        when: None,
    }
}

const fn when(mut setting: SettingSpec, key: &'static str, filled: bool) -> SettingSpec {
    setting.when = Some(Condition {
        key,
        filled,
        values: &[],
    });
    setting
}

const fn when_one_of(
    mut setting: SettingSpec,
    key: &'static str,
    values: &'static [&'static str],
) -> SettingSpec {
    setting.when = Some(Condition {
        key,
        filled: true,
        values,
    });
    setting
}

const MAX_WAITING: SettingSpec = setting(
    INCOMING,
    "maxWaiting",
    "Max waiting",
    SettingKind::Limit { min: 0 },
    "When it is full, orders wait at the object before.",
);
const ORDER: SettingSpec = setting(
    INCOMING,
    "order",
    "Goes first",
    SettingKind::Choice { options: ORDERS },
    "Who goes next.",
);
const ORDER_BY: SettingSpec = when_one_of(
    setting(
        INCOMING,
        "orderBy",
        "Value of",
        SettingKind::Attribute,
        "The attribute that decides who goes first.",
    ),
    "order",
    &["highestFirst", "lowestFirst"],
);
const PATIENCE: SettingSpec = setting(
    INCOMING,
    "patience",
    "Give up after",
    SettingKind::Value {
        dimension: Dimension::Time,
        empty: Some("Never"),
    },
    "Orders that have waited this long stop waiting.",
);
const GIVES_UP_TO: SettingSpec = when(
    setting(
        INCOMING,
        "givesUpTo",
        "Then go to",
        SettingKind::Reference {
            kinds: &["enter"],
            empty: Some("Out of the model"),
        },
        "The Enter where orders go when they give up.",
    ),
    "patience",
    true,
);
const ROUTE: SettingSpec = setting(
    OUTGOING,
    "route",
    "Send to",
    SettingKind::Choice { options: ROUTES },
    "Which link an order takes when there are several.",
);

/// Every kind of block, in the order of the Objects panel.
#[must_use]
pub fn block_specs() -> Vec<BlockSpec> {
    vec![
        source(),
        sink(),
        queue(),
        service(),
        delay(),
        select(),
        hold(),
        gate(),
        exit(),
        enter(),
        batch(),
        unbatch(),
        split(),
        combine(),
        match_(),
        assemble(),
        pick_up(),
        drop_off(),
        pool(),
        seize(),
        release(),
        start_timer(),
        stop_timer(),
        zone_start(),
        zone_end(),
    ]
}

/// The spec of the kind that these settings belong to.
#[must_use]
pub fn spec_of(settings: &Settings) -> BlockSpec {
    match settings {
        Settings::Source(_) => source(),
        Settings::Queue(_) => queue(),
        Settings::Delay(_) => delay(),
        Settings::Service(_) => service(),
        Settings::ResourcePool(_) => pool(),
        Settings::Sink(_) => sink(),
        Settings::Select(_) => select(),
        Settings::Hold(_) => hold(),
        Settings::Gate(_) => gate(),
        Settings::Exit(_) => exit(),
        Settings::Enter(_) => enter(),
        Settings::Batch(_) => batch(),
        Settings::Unbatch(_) => unbatch(),
        Settings::Split(_) => split(),
        Settings::Combine(_) => combine(),
        Settings::Match(_) => match_(),
        Settings::Assemble(_) => assemble(),
        Settings::PickUp(_) => pick_up(),
        Settings::DropOff(_) => drop_off(),
        Settings::Seize(_) => seize(),
        Settings::Release(_) => release(),
        Settings::StartTimer(_) => start_timer(),
        Settings::StopTimer(_) => stop_timer(),
        Settings::ZoneStart(_) => zone_start(),
        Settings::ZoneEnd(_) => zone_end(),
    }
}

fn defaults(settings: &Settings) -> Map<String, Value> {
    match serde_json::to_value(settings) {
        Ok(Value::Object(fields)) => fields,
        other => unreachable!("settings are an object: {other:?}"),
    }
}

const fn footprint(incoming: f64, model: f64, outgoing: f64) -> Footprint {
    Footprint {
        incoming,
        model,
        outgoing,
        length: 3.0,
    }
}

fn source() -> BlockSpec {
    BlockSpec {
        kind: "source",
        name: "Source",
        description: "Where orders come from.",
        search: &["arrive", "start", "create", "customer", "order", "in"],
        group: Group::Flow,
        symbol: "source",
        footprint: footprint(0.0, 5.0, 3.0),
        has_in: false,
        has_out: true,
        settings: vec![
            setting(
                "Arrivals",
                "every",
                "One every",
                TIME,
                "Time between arrivals. Use any unit: 90 s, 1.5 min or 1 h.",
            ),
            setting(
                "Arrivals",
                "atATime",
                "At a time",
                SettingKind::Count { min: 1 },
                "Orders in each arrival.",
            ),
            setting(
                "Arrivals",
                "rushShare",
                "Rush share",
                SettingKind::Percent,
                "Rush orders are purple. Objects can serve them first.",
            ),
            setting(
                "Arrivals",
                "entityType",
                "Type",
                SettingKind::EntityType {
                    empty: Some("None"),
                },
                "What kind of orders these are. Make types in Details, with nothing selected.",
            ),
            setting(
                "Arrivals",
                "startAfter",
                "Start after",
                PLAIN_TIME,
                "Time before the first arrival.",
            ),
            setting(
                "Arrivals",
                "stopAfter",
                "Stop after",
                SettingKind::Limit { min: 1 },
                "Total orders to create.",
            ),
            ROUTE,
        ],
        defaults: defaults(&Settings::Source(Source::default())),
        live: &[LiveValue::Finished, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnCreate, Hook::OnLeave],
    }
}

fn sink() -> BlockSpec {
    BlockSpec {
        kind: "sink",
        name: "Sink",
        description: "Where orders leave the model.",
        search: &["end", "exit", "done", "leave", "out", "ship"],
        group: Group::Flow,
        symbol: "sink",
        footprint: footprint(0.0, 5.0, 0.0),
        has_in: true,
        has_out: false,
        settings: vec![],
        defaults: defaults(&Settings::Sink(Sink::default())),
        live: &[LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive],
    }
}

fn queue() -> BlockSpec {
    BlockSpec {
        kind: "queue",
        name: "Queue",
        description: "Orders wait here until the next object has space.",
        search: &["wait", "line", "buffer", "store"],
        group: Group::Flow,
        symbol: "queue",
        footprint: footprint(0.0, 6.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            SettingSpec {
                section: "Waiting",
                ..MAX_WAITING
            },
            SettingSpec {
                section: "Waiting",
                ..ORDER
            },
            SettingSpec {
                section: "Waiting",
                ..ORDER_BY
            },
            SettingSpec {
                section: "Waiting",
                ..PATIENCE
            },
            SettingSpec {
                section: "Waiting",
                ..GIVES_UP_TO
            },
            ROUTE,
        ],
        defaults: defaults(&Settings::Queue(Queue::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
    }
}

fn service() -> BlockSpec {
    const WORK: &str = "Work";
    BlockSpec {
        kind: "service",
        name: "Service",
        description: "Workers or machines work on each order.",
        search: &["work", "worker", "machine", "process", "pack", "pick"],
        group: Group::Flow,
        symbol: "service",
        footprint: footprint(3.0, 4.0, 3.0),
        has_in: true,
        has_out: true,
        settings: vec![
            MAX_WAITING,
            ORDER,
            ORDER_BY,
            PATIENCE,
            GIVES_UP_TO,
            setting(WORK, "time", "Time each", TIME, TIMES),
            setting(
                WORK,
                "setup",
                "Setup",
                PLAIN_TIME,
                "Extra time before each order.",
            ),
            setting(
                WORK,
                "pool",
                "From",
                SettingKind::Reference {
                    kinds: &["resourcePool"],
                    empty: Some("Its own"),
                },
                "The pool that its workers come from. Empty means that it has its own.",
            ),
            when(
                setting(
                    WORK,
                    "workers",
                    "Workers",
                    SettingKind::Count { min: 1 },
                    "Each worker handles one order at a time.",
                ),
                "pool",
                false,
            ),
            when(
                setting(
                    WORK,
                    "perOrder",
                    "Per order",
                    SettingKind::Count { min: 1 },
                    "Workers from the pool needed for each order.",
                ),
                "pool",
                true,
            ),
            setting(
                OUTGOING,
                "maxFinished",
                "Max waiting",
                SettingKind::Limit { min: 0 },
                "When it is full, workers are blocked and the light turns red.",
            ),
            ROUTE,
        ],
        defaults: defaults(&Settings::Service(Service {
            max_finished: Some(3),
            ..Service::default()
        })),
        live: &[
            LiveValue::Waiting,
            LiveValue::Working,
            LiveValue::Finished,
            LiveValue::Passed,
        ],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnStart, Hook::OnFinish, Hook::OnLeave],
    }
}

fn delay() -> BlockSpec {
    const DELAY: &str = "Delay";
    BlockSpec {
        kind: "delay",
        name: "Delay",
        description: "Orders stay here for a time, without a worker.",
        search: &["time", "dry", "cool", "travel", "pause"],
        group: Group::Flow,
        symbol: "delay",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            MAX_WAITING,
            ORDER,
            ORDER_BY,
            PATIENCE,
            GIVES_UP_TO,
            setting(DELAY, "time", "Time each", TIME, TIMES),
            setting(
                DELAY,
                "atOnce",
                "At once",
                SettingKind::Limit { min: 1 },
                "How many orders it can keep at the same time.",
            ),
            ROUTE,
        ],
        defaults: defaults(&Settings::Delay(Delay::default())),
        live: &[LiveValue::Waiting, LiveValue::Working, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnStart, Hook::OnFinish, Hook::OnLeave],
    }
}

fn pool() -> BlockSpec {
    BlockSpec {
        kind: "resourcePool",
        name: "Resource pool",
        description: "Workers or machines that several objects share.",
        search: &["worker", "staff", "team", "people", "machine", "shared"],
        group: Group::Resources,
        symbol: "resourcePool",
        footprint: footprint(0.0, 5.0, 0.0),
        has_in: false,
        has_out: false,
        settings: vec![setting(
            "Team",
            "size",
            "How many",
            SettingKind::Count { min: 1 },
            "Workers or machines in this pool.",
        )],
        defaults: defaults(&Settings::ResourcePool(ResourcePool::default())),
        live: &[LiveValue::InUse],
        second_in: None,
        numbered_out: false,
        hooks: &[],
    }
}

mod steps;
use steps::{
    assemble, batch, combine, drop_off, enter, exit, gate, hold, match_, pick_up, release, seize,
    select, split, start_timer, stop_timer, unbatch, zone_end, zone_start,
};

#[cfg(test)]
mod tests {
    use super::*;
    use schemars::schema_for;
    use std::collections::BTreeSet;

    /// Fields that the document accepts for a kind, from its JSON Schema.
    fn document_fields(kind: &str) -> BTreeSet<String> {
        let schema = schema_for!(Settings).to_value();
        let variants = schema["oneOf"].as_array().unwrap();
        let variant = variants
            .iter()
            .find(|v| v["properties"]["kind"]["const"] == kind)
            .unwrap_or_else(|| panic!("no {kind}"));
        let mut fields: BTreeSet<String> = variant["properties"]
            .as_object()
            .unwrap()
            .keys()
            .cloned()
            .collect();
        if let Some(reference) = variant["$ref"].as_str() {
            let name = reference.rsplit('/').next().unwrap();
            let shared = &schema["$defs"][name]["properties"];
            fields.extend(
                shared
                    .as_object()
                    .into_iter()
                    .flatten()
                    .map(|f| f.0.clone()),
            );
        }
        fields.remove("kind");
        fields
    }

    #[test]
    fn every_field_has_a_setting_and_the_other_way_round() {
        for spec in block_specs() {
            let keys: BTreeSet<_> = spec.settings.iter().map(|s| s.key.to_owned()).collect();
            assert_eq!(keys, document_fields(spec.kind), "{}", spec.kind);
            assert_eq!(keys.len(), spec.settings.len(), "a key appears twice");
        }
    }

    #[test]
    fn defaults_are_valid_and_match_their_kind() {
        for spec in block_specs() {
            let settings: Settings =
                serde_json::from_value(Value::Object(spec.defaults.clone())).unwrap();
            assert_eq!(spec_of(&settings).kind, spec.kind);
        }
    }

    #[test]
    fn every_choice_can_be_stored() {
        for spec in block_specs() {
            for setting in &spec.settings {
                let SettingKind::Choice { options } = setting.kind else {
                    continue;
                };
                for option in options {
                    let mut fields = spec.defaults.clone();
                    fields.insert(setting.key.to_owned(), option.value.into());
                    let parsed = serde_json::from_value::<Settings>(Value::Object(fields));
                    assert!(parsed.is_ok(), "{} {}", spec.kind, option.value);
                }
            }
        }
    }
}
