//! `tests.json`: what people expect of the model. After a change, they show
//! whether it still does what it should.

use crate::model::{Id, SCHEMA_VERSION};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// The contents of `tests.json`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TestsDocument {
    /// Same number as in `model.json`.
    pub schema_version: u32,
    #[serde(default)]
    pub tests: Vec<ModelTest>,
}

impl Default for TestsDocument {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            tests: vec![],
        }
    }
}

/// An average over all runs of the experiment that must lie in a range.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ModelTest {
    pub id: Id,
    /// Of the experiment. Without one, the model as it is.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scenario: Option<Id>,
    pub measure: Measure,
    /// Times are in seconds, and shares are from 0 to 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
}

/// One number that every run has.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Measure {
    pub what: What,
    /// The block, pool, type, state or conveyor. Inside a subsystem: `copy/block`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element: Option<String>,
    /// That logic gave it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

/// What a number is about.
#[derive(
    Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema,
)]
#[serde(rename_all = "camelCase")]
pub enum What {
    /// Seconds from creation to the Sink.
    TimeInSystem,
    Left,
    Lost,
    MostWaiting,
    /// Share of the time of all workers.
    Utilisation,
    /// Of a type: seconds from creation to the Sink.
    TypeTime,
    TypeLeft,
    /// Of a state: its share of the entities that left at a Sink.
    StateShare,
    /// Seconds of each stay.
    StateTime,
    /// How many were in it, on average.
    InState,
    /// Of a block, in seconds.
    WaitingTime,
    AverageWaiting,
    BlockUtilisation,
    GaveUp,
    /// Seconds that a Stop timer measured.
    Timed,
    PoolUtilisation,
    /// Of a Fleet: seconds that an entity waited for its vehicle.
    VehicleWait,
    /// Entities that its vehicles delivered.
    Delivered,
    /// Metres that its vehicles drove without a load.
    DrivenEmpty,
    /// Share of the time that they waited for others on their way.
    HeldUp,
    /// Of a conveyor: how many were on it, on average.
    OnBelt,
    /// Share of the time that the first one had to wait at its end.
    BeltBlocked,
    /// Of a Storage: seconds that entities were in their place.
    StayTime,
    TakenOut,
    /// Seconds until a machine came.
    MachineWait,
    /// Share of the time of its machines.
    MachinesBusy,
    /// Share of the time that a Downtime took.
    Down,
    /// What logic counted under a name.
    Count,
    /// The average of what logic recorded under a name.
    Recorded,
    /// Of a statistic of the model: its average or its result, as a number, in
    /// seconds, or as a share.
    Statistic,
    StatisticTime,
    StatisticShare,
    /// 95% stay below this: a number, or in seconds.
    StatisticMost,
    StatisticMostTime,
    /// The share that stays within its target.
    StatisticWithin,
    /// The same as [`Self::Statistic`] and [`Self::StatisticMost`], for money.
    StatisticCost,
    StatisticMostCost,
    /// All money of the run, in the currency of the model.
    TotalCost,
    /// The same for each entity that left at a Sink.
    CostPerOrder,
    /// Of that, what is paid for workers who have nothing to do.
    IdleCost,
    /// Of a block, pool or link.
    CostAt,
}
