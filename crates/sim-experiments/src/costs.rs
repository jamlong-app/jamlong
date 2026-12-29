//! What runs cost, as hosts pass it on. The maths is in `sim_stats`.

use crate::Kpi;
use serde::{Deserialize, Serialize};
use sim_core::engine::Report;
use sim_stats::{CostBridge, CostParts, CostReport, Used, Variance, compare_costs};

/// The code of the currency of a model, if it has one.
#[must_use]
pub fn currency_of(model: &str) -> Option<String> {
    let model = sim_schema::load::load_model(model).ok()?;
    let found = model.currencies.get(model.currency.as_ref()?)?;
    Some(found.name.clone())
}

/// Over all replications, in the currency of the model.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CostSummary {
    pub total: Kpi,
    /// For each entity that left at a Sink.
    pub each: Kpi,
    pub work: Kpi,
    /// Paid for workers who had nothing to do.
    pub idle: Kpi,
    pub orders: Kpi,
    pub keep: Kpi,
    pub rows: Vec<CostRowSummary>,
}

/// One block, pool or link.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CostRowSummary {
    pub id: String,
    pub total: Kpi,
    pub work: Kpi,
    pub idle: Kpi,
    pub orders: Kpi,
    pub keep: Kpi,
    /// Planned for a whole run. Absent without a budget.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub budget: Option<f64>,
}

pub(crate) fn summary(reports: &[Report]) -> Option<CostSummary> {
    let first = reports.first()?.costs.as_ref()?;
    let all = |value: &dyn Fn(&CostReport) -> Option<f64>| {
        Kpi::new(reports.iter().map(|r| value(r.costs.as_ref()?)))
    };
    let of = |value: fn(&CostParts) -> f64| all(&|it| Some(value(&it.all())));
    Some(CostSummary {
        total: of(CostParts::total),
        each: all(&CostReport::each),
        work: of(|it| it.work),
        idle: of(|it| it.idle),
        orders: of(|it| it.orders),
        keep: of(|it| it.keep),
        rows: (first.rows.iter().enumerate())
            .map(|(i, row)| {
                let of = |value: fn(&CostParts) -> f64| all(&|it| Some(value(&it.rows[i].parts)));
                CostRowSummary {
                    id: row.id.clone(),
                    total: of(CostParts::total),
                    work: of(|it| it.work),
                    idle: of(|it| it.idle),
                    orders: of(|it| it.orders),
                    keep: of(|it| it.keep),
                    budget: row.budget,
                }
            })
            .collect(),
    })
}

/// The kinds of cost of something, and all of them together.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Amounts {
    pub work: f64,
    pub idle: f64,
    pub orders: f64,
    pub keep: f64,
    pub total: f64,
}

impl From<CostParts> for Amounts {
    fn from(it: CostParts) -> Self {
        Self {
            work: it.work,
            idle: it.idle,
            orders: it.orders,
            keep: it.keep,
            total: it.total(),
        }
    }
}

/// Every report on what one run cost up to now.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CostReports {
    pub all: Amounts,
    /// Entities that left at a Sink, and what each of them cost with its share of
    /// everything.
    pub finished: u64,
    pub each: Option<f64>,
    /// In the order of the model.
    pub rows: Vec<RowReport>,
    pub pareto: ParetoReport,
    pub serve: Vec<ServeReport>,
    pub capacity: CapacityReport,
    pub growth: Vec<GrowthPoint>,
    /// Absent if nothing has a budget.
    pub budget: Option<BudgetReport>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RowReport {
    pub id: String,
    #[serde(flatten)]
    pub amounts: Amounts,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ParetoReport {
    /// So many make up 80% of the cost.
    pub few: usize,
    pub rows: Vec<RankedReport>,
}

/// Shares are from 0 to 1.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RankedReport {
    pub id: String,
    pub cost: f64,
    pub share: f64,
    /// Of it and all before it.
    pub together: f64,
}

/// One finished entity of a type.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ServeReport {
    /// Absent for those without a type.
    pub id: Option<String>,
    pub finished: u64,
    #[serde(flatten)]
    pub amounts: Amounts,
    /// Where, without the idle time.
    pub at: Vec<StepCost>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct StepCost {
    pub id: String,
    pub cost: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapacityReport {
    pub rows: Vec<UsedReport>,
    pub all: UsedReport,
    /// Of the wages, from 0 to 1.
    pub idle_share: f64,
}

/// Hours, and what they cost.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct UsedReport {
    /// Empty for the whole model.
    pub id: String,
    pub paid: f64,
    pub worked: f64,
    /// From 0 to 1.
    pub share: f64,
    pub work: f64,
    pub idle: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct GrowthPoint {
    /// Seconds since the start of the run.
    pub time: f64,
    #[serde(flatten)]
    pub amounts: Amounts,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct BudgetReport {
    pub rows: Vec<VarianceReport>,
    pub all: VarianceReport,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct VarianceReport {
    /// Empty for all of them together.
    pub id: String,
    pub budget: f64,
    pub cost: f64,
    pub difference: f64,
    /// Of the budget. Absent if that is 0.
    pub share: Option<f64>,
}

/// All reports on what a run cost.
#[must_use]
pub fn cost_reports(of: &CostReport) -> CostReports {
    let id = |row: usize| of.rows[row].id.clone();
    let used = |id: String, it: Used| UsedReport {
        id,
        paid: it.paid,
        worked: it.worked,
        share: it.share,
        work: it.work,
        idle: it.idle,
    };
    let variance = |id: String, it: Variance| VarianceReport {
        id,
        budget: it.budget,
        cost: it.cost,
        difference: it.difference,
        share: it.share,
    };
    let (pareto, capacity) = (of.pareto(), of.capacity());
    CostReports {
        all: of.all().into(),
        finished: of.finished,
        each: of.each(),
        rows: (of.rows.iter())
            .map(|it| RowReport {
                id: it.id.clone(),
                amounts: it.parts.into(),
            })
            .collect(),
        pareto: ParetoReport {
            few: pareto.few,
            rows: (pareto.ranked.iter())
                .map(|it| RankedReport {
                    id: id(it.row),
                    cost: it.cost,
                    share: it.share,
                    together: it.together,
                })
                .collect(),
        },
        serve: (of.to_serve().into_iter())
            .map(|it| ServeReport {
                id: it.id,
                finished: it.finished,
                amounts: it.parts.into(),
                at: (it.at.iter())
                    .map(|&(row, cost)| StepCost { id: id(row), cost })
                    .collect(),
            })
            .collect(),
        capacity: CapacityReport {
            rows: (capacity.rows.iter())
                .map(|&(row, it)| used(id(row), it))
                .collect(),
            all: used(String::new(), capacity.all),
            idle_share: capacity.idle_share,
        },
        growth: (of.growth.iter())
            .map(|&(time, parts)| GrowthPoint {
                time,
                amounts: parts.into(),
            })
            .collect(),
        budget: of.against_budget().map(|(rows, all)| BudgetReport {
            rows: (rows.into_iter())
                .map(|(row, it)| variance(id(row), it))
                .collect(),
            all: variance(String::new(), all),
        }),
    }
}

/// What a comparison needs to know about a run. Both hosts have it as JSON.
#[derive(Clone, Debug, Deserialize)]
pub struct RunCosts {
    pub each: Option<f64>,
    pub rows: Vec<RowTotal>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct RowTotal {
    pub id: String,
    pub total: f64,
}

/// As in `sim_stats::CostBridge`.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeReport {
    pub rows: Vec<ChangeReport>,
    pub before: f64,
    pub after: f64,
    pub each_before: Option<f64>,
    pub each_after: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ChangeReport {
    pub id: String,
    pub before: f64,
    pub after: f64,
    pub change: f64,
}

/// What made one run cost more or less than the other. `worth` is what one unit
/// of the money of the first is worth in that of the second.
#[must_use]
pub fn bridge(before: &RunCosts, after: &RunCosts, worth: f64) -> BridgeReport {
    let of = |run: &RunCosts| -> Vec<(String, f64)> {
        let rows = run.rows.iter();
        rows.map(|it| (it.id.clone(), it.total)).collect()
    };
    let CostBridge {
        rows,
        before: from,
        after: to,
        each_before,
        each_after,
    } = compare_costs((&of(before), before.each), (&of(after), after.each), worth);
    BridgeReport {
        rows: (rows.into_iter())
            .map(|it| ChangeReport {
                id: it.id,
                before: it.before,
                after: it.after,
                change: it.change,
            })
            .collect(),
        before: from,
        after: to,
        each_before,
        each_after,
    }
}
