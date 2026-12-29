//! What costs money at each kind of block, and at a link.

use super::{BlockSpec, Condition};
use schemars::JsonSchema;
use serde::Serialize;

/// One amount that people can fill in.
#[derive(Clone, Debug, Serialize, JsonSchema)]
pub struct CostSpec {
    /// The field in `Costs`.
    pub key: CostKey,
    pub label: &'static str,
    pub help: &'static str,
    /// Show it only while other settings are empty, or filled in.
    pub when: Vec<Condition>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum CostKey {
    /// Together with which hours are paid.
    WorkerHour,
    EachOrder,
    OrderHour,
}

const fn cost(key: CostKey, label: &'static str, help: &'static str) -> CostSpec {
    CostSpec {
        key,
        label,
        help,
        when: Vec::new(),
    }
}

const WORKER: &str =
    "What one unit of capacity costs for one hour. A number, or a formula with parameters.";

const fn order_hour() -> CostSpec {
    cost(
        CostKey::OrderHour,
        "Holding cost",
        "What it costs to hold one entity here for one hour, such as space, cooling or money tied up.",
    )
}

pub(super) fn costs_of(spec: &BlockSpec) -> Vec<CostSpec> {
    let each = |help| cost(CostKey::EachOrder, "Cost per entity", help);
    let help = match spec.kind {
        // They only stand for others.
        "schedule" | "subsystem" | "wayIn" | "wayOut" => return Vec::new(),
        "resourcePool" => {
            return vec![
                cost(CostKey::WorkerHour, "Cost per hour", WORKER),
                cost(
                    CostKey::EachOrder,
                    "Cost per use",
                    "What it costs each time an entity seizes one.",
                ),
            ];
        }
        "fleet" => {
            return vec![
                cost(
                    CostKey::WorkerHour,
                    "Cost per hour",
                    "What one vehicle costs for one hour, with its driver. A number, or a formula with parameters.",
                ),
                cost(
                    CostKey::EachOrder,
                    "Cost per trip",
                    "What it costs each time a vehicle fetches an entity.",
                ),
            ];
        }
        "downtime" => {
            return vec![cost(
                CostKey::EachOrder,
                "Cost per stop",
                "What each stop costs, such as a repair.",
            )];
        }
        "sink" => {
            return vec![each(
                "What each completed entity costs, such as its delivery.",
            )];
        }
        "service" | "assemble" => {
            let mut hour = cost(CostKey::WorkerHour, "Cost per hour", WORKER);
            if spec.settings.iter().any(|it| it.key == "pool") {
                // Those of a pool are paid there.
                hour.when.push(Condition {
                    key: "pool",
                    filled: false,
                    values: &[],
                });
            }
            let help =
                "What each entity costs once, when work on it starts, such as a box and tape.";
            return vec![hour, each(help), order_hour()];
        }
        "source" => "What each new entity costs, such as its material.",
        "queue" => "What each entity costs once, when it comes here.",
        "delay" => "What each entity costs once, when it starts here.",
        "storage" => "What each entity costs once, when it is put away.",
        "batch" => "What each batch costs once, such as a pallet.",
        _ => "What each entity costs once, when it passes here.",
    };
    vec![each(help), order_hour()]
}

/// Those of a link.
#[must_use]
pub fn link_costs() -> Vec<CostSpec> {
    vec![
        cost(
            CostKey::EachOrder,
            "Cost per entity",
            "What each entity costs once, when it sets off.",
        ),
        order_hour(),
    ]
}
