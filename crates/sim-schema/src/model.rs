//! `model.json`: what the simulation does.

use crate::units::{Quantity, Unit};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Current version of the document format.
pub const SCHEMA_VERSION: u32 = 1;

/// A stable ID of a block, connection or parameter. Names can change; IDs do not.
pub type Id = String;

/// The contents of `model.json`.
///
/// Elements are stored by ID in sorted order, so a small change is a small diff.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ModelDocument {
    /// Version of the document format. Older versions are migrated on load.
    pub schema_version: u32,
    /// Name shown to the user.
    pub name: String,
    #[serde(default)]
    pub run: RunPeriod,
    #[serde(default)]
    pub parameters: BTreeMap<Id, Parameter>,
    #[serde(default)]
    pub blocks: BTreeMap<Id, Block>,
    #[serde(default)]
    pub connections: BTreeMap<Id, Connection>,
}

/// The simulated period, in time of day.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RunPeriod {
    /// `hh:mm`, `hh:mm:ss` or `hh:mm:ss.mmm`.
    pub start: String,
    /// A stop time at or before the start is on the next day.
    pub stop: String,
}

impl Default for RunPeriod {
    fn default() -> Self {
        Self {
            start: "08:00".to_owned(),
            stop: "16:00".to_owned(),
        }
    }
}

/// A named value that several settings can use.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Parameter {
    pub name: String,
    pub value: Quantity,
}

/// Where a setting gets its value.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "from", rename_all = "camelCase", deny_unknown_fields)]
pub enum ValueSource {
    /// Always the same.
    Constant { value: Quantity },
    /// Often short, with a few long ones. Random arrivals follow it.
    Exponential { mean: Quantity },
    /// Every value between the two is equally likely.
    Uniform { min: Quantity, max: Quantity },
    /// Between the two, and mostly near `mode`.
    Triangular {
        min: Quantity,
        mode: Quantity,
        max: Quantity,
    },
    /// The value of a model parameter.
    Parameter { id: Id },
}

impl ValueSource {
    #[must_use]
    pub const fn constant(value: f64, unit: Unit) -> Self {
        Self::Constant {
            value: Quantity::new(value, unit),
        }
    }

    #[must_use]
    pub const fn exponential(mean: f64, unit: Unit) -> Self {
        Self::Exponential {
            mean: Quantity::new(mean, unit),
        }
    }
}

/// Something that entities pass through, or that serves those which do.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Block {
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    /// Entities pass straight through. Its settings and links are kept.
    #[serde(default, skip_serializing_if = "is_false")]
    pub off: bool,
    pub settings: Settings,
}

#[allow(
    clippy::trivially_copy_pass_by_ref,
    reason = "serde passes a reference"
)]
fn is_false(value: &bool) -> bool {
    !value
}

/// The kind of a block and its own settings.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Settings {
    Source(Source),
    Queue(Queue),
    Delay(Delay),
    Service(Service),
    ResourcePool(ResourcePool),
    Sink(Sink),
}

/// Which link an entity takes when there are several.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Route {
    #[default]
    ShortestQueue,
    TakeTurns,
    FirstWithSpace,
}

/// Which waiting entity goes next.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum QueueOrder {
    #[default]
    FirstCome,
    NewestFirst,
    RushFirst,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Source {
    /// Time between arrivals.
    pub every: ValueSource,
    /// Entities in each arrival.
    pub at_a_time: u32,
    /// Percentage of entities that are in a hurry.
    pub rush_share: f64,
    /// Time before the first arrival.
    pub start_after: Quantity,
    /// Total to create. Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stop_after: Option<u32>,
    pub route: Route,
}

impl Default for Source {
    fn default() -> Self {
        Self {
            every: ValueSource::exponential(5.0, Unit::Minute),
            at_a_time: 1,
            rush_share: 0.0,
            start_after: Quantity::new(0.0, Unit::Minute),
            stop_after: None,
            route: Route::default(),
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Queue {
    /// Absent means no limit. When full, entities wait at the block before.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub order: QueueOrder,
    pub route: Route,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Delay {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub order: QueueOrder,
    /// How long each entity stays.
    pub time: ValueSource,
    /// How many can stay at the same time. Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at_once: Option<u32>,
    pub route: Route,
}

impl Default for Delay {
    fn default() -> Self {
        Self {
            max_waiting: None,
            order: QueueOrder::default(),
            time: ValueSource::constant(10.0, Unit::Minute),
            at_once: None,
            route: Route::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Service {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub order: QueueOrder,
    /// Time to work on one entity.
    pub time: ValueSource,
    /// Extra time before each entity.
    pub setup: Quantity,
    /// Take workers from this pool. Absent means that it has its own.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pool: Option<Id>,
    /// Its own workers, each for one entity at a time. Not used with a pool.
    pub workers: u32,
    /// Workers from the pool needed for each entity.
    pub per_order: u32,
    /// Finished entities that can wait to leave. With 0 they stay with their
    /// worker. Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_finished: Option<u32>,
    pub route: Route,
}

impl Default for Service {
    /// No limits, because an absent field means "no limit" in every document.
    /// The studio proposes 3 finished entities for a new Service.
    fn default() -> Self {
        Self {
            max_waiting: None,
            order: QueueOrder::default(),
            time: ValueSource::exponential(4.0, Unit::Minute),
            setup: Quantity::new(0.0, Unit::Minute),
            pool: None,
            workers: 1,
            per_order: 1,
            max_finished: None,
            route: Route::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct ResourcePool {
    /// Workers or machines in the pool.
    pub size: u32,
}

impl Default for ResourcePool {
    fn default() -> Self {
        Self { size: 2 }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Sink {}

/// A link from the OUT node of one block to the IN node of another.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Connection {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    pub from: Id,
    pub to: Id,
    #[serde(default)]
    pub distance: Distance,
    #[serde(default = "walking")]
    pub speed: Quantity,
    /// How many can be on their way at once. Absent means no limit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_moving: Option<u32>,
}

fn walking() -> Quantity {
    Quantity::new(1.2, Unit::MetrePerSecond)
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "mode", rename_all = "camelCase", deny_unknown_fields)]
pub enum Distance {
    /// The length of the line in `layout.json`.
    #[default]
    Drawn,
    Typed {
        length: Quantity,
    },
}
