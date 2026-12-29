//! `experiments.json`: which variants of the model to compare, and how.

use crate::model::{Id, SCHEMA_VERSION};
use crate::units::Quantity;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

/// The contents of `experiments.json`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExperimentsDocument {
    /// Same number as in `model.json`.
    pub schema_version: u32,
    /// Runs of each scenario, each with other random numbers.
    #[serde(default = "ten")]
    pub replications: u32,
    /// Start of the random numbers. All scenarios get the same ones.
    #[serde(default = "seed")]
    pub seed: u32,
    /// Results leave out this time at the start of each run.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warm_up: Option<Quantity>,
    /// The settings that scenarios can change.
    #[serde(default)]
    pub factors: Vec<Factor>,
    /// Variants of the model. The model as it is always comes first, and is not
    /// in this list.
    #[serde(default)]
    pub scenarios: Vec<Scenario>,
}

fn ten() -> u32 {
    10
}

fn seed() -> u32 {
    42
}

impl Default for ExperimentsDocument {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            replications: ten(),
            seed: seed(),
            warm_up: None,
            factors: vec![],
            scenarios: vec![],
        }
    }
}

/// One setting of one block.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Factor {
    pub id: Id,
    /// Where the block is, if it is inside a subsystem. All copies change.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subsystem: Option<Id>,
    /// An object, or something from the lists of the model: the `value` of an
    /// input, or the `hours` of a schedule or an arrival rate.
    pub block: Id,
    /// The field in its settings. In a subsystem, the ID of what that one shows.
    pub key: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Scenario {
    pub id: Id,
    pub name: String,
    /// By the ID of the factor. Others stay as they are in the model.
    #[serde(default)]
    pub values: BTreeMap<Id, Value>,
}
