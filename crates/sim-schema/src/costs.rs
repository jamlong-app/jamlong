//! What a model costs: amounts of money at its blocks and links, and the
//! currencies that they are in.

use crate::model::{Id, Varying};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// What one block or link costs. Costs never change what happens in a run, and a
/// mistake in them never stops one.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct Costs {
    /// One worker, machine or vehicle, for one hour. It cannot depend on the
    /// entity.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub worker_hour: Option<Amount>,
    /// Which hours of the workers are paid.
    #[serde(skip_serializing_if = "Paid::is_all_hours")]
    pub paid: Paid,
    /// Each entity, once. Of a Downtime: each stop.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub each_order: Option<Amount>,
    /// One entity that is here for one hour.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order_hour: Option<Amount>,
    /// What all of it should cost in a whole run. Never changes a result.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub budget: Option<Amount>,
}

impl Costs {
    /// Whether nothing is filled in.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        let all = [
            &self.worker_hour,
            &self.each_order,
            &self.order_hour,
            &self.budget,
        ];
        all.iter().all(|it| it.is_none())
    }
}

/// An amount of money.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Amount {
    /// A number such as `12.50`, or a formula such as `wage * 1.5` or
    /// `entity.lines * 0.2`. It never varies by chance.
    pub amount: Varying,
    /// Absent means the currency of the model.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub currency: Option<Id>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Paid {
    /// Also while there is nothing to do. It follows the schedule.
    #[default]
    AllHours,
    /// Only while they work.
    AtWork,
}

impl Paid {
    #[allow(
        clippy::trivially_copy_pass_by_ref,
        reason = "serde passes a reference"
    )]
    fn is_all_hours(&self) -> bool {
        *self == Self::AllHours
    }
}

/// Money that amounts can be in.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Currency {
    /// Its code, such as `USD`.
    pub name: String,
    /// Shown with amounts, such as `$`. Absent means the code.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub sign: String,
    /// In words, such as `US dollar`.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub title: String,
    /// For people, such as where the rate is from. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    /// What one of it is worth in the currency of the model. That one itself has
    /// none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worth: Option<f64>,
}
