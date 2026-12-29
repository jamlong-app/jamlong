//! What a run cost, and the reports on it. All amounts are in the currency of
//! the model.

use std::ops::AddAssign;

/// The kinds of cost.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct CostParts {
    /// Workers, machines and vehicles while they work.
    pub work: f64,
    /// The same ones while they are paid and have nothing to do.
    pub idle: f64,
    /// What each entity costs once.
    pub orders: f64,
    /// What it costs to have entities there.
    pub keep: f64,
}

impl CostParts {
    #[must_use]
    pub fn total(&self) -> f64 {
        self.work + self.idle + self.orders + self.keep
    }

    /// Each of them divided by this number.
    #[must_use]
    pub fn shared_by(self, count: u64) -> Self {
        let count = count.max(1) as f64;
        Self {
            work: self.work / count,
            idle: self.idle / count,
            orders: self.orders / count,
            keep: self.keep / count,
        }
    }
}

impl AddAssign for CostParts {
    fn add_assign(&mut self, other: Self) {
        self.work += other.work;
        self.idle += other.idle;
        self.orders += other.orders;
        self.keep += other.keep;
    }
}

/// One block, pool or link with costs.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CostRow {
    pub id: String,
    pub parts: CostParts,
    /// Hours that are paid: at work, and without work.
    pub worked: f64,
    pub spare: f64,
    /// Planned for a whole run.
    pub budget: Option<f64>,
}

/// What the entities of one type cost that left at a Sink.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CostOfType {
    /// Absent for those without a type.
    pub id: Option<String>,
    pub finished: u64,
    /// For each row where they cost something, all of them together.
    pub at: Vec<(usize, CostParts)>,
}

/// All that a run cost so far.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CostReport {
    pub rows: Vec<CostRow>,
    /// Entities that left at a Sink.
    pub finished: u64,
    pub types: Vec<CostOfType>,
    /// Seconds since the start of the run, and what it had cost by then.
    pub growth: Vec<(f64, CostParts)>,
}

/// A row in the order of what it costs.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ranked {
    pub row: usize,
    pub cost: f64,
    /// Its share of everything, and that of it and all before it.
    pub share: f64,
    pub together: f64,
}

/// The rows from the most to the least expensive.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Pareto {
    pub ranked: Vec<Ranked>,
    /// So many of them make up 80% of the cost.
    pub few: usize,
}

/// What one finished entity of a type costs.
#[derive(Clone, Debug, PartialEq)]
pub struct CostToServe {
    pub id: Option<String>,
    pub finished: u64,
    /// Idle time is shared by all finished entities, whatever their type.
    pub parts: CostParts,
    /// By row, without the idle time.
    pub at: Vec<(usize, f64)>,
}

/// How much of the paid time is used.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Used {
    /// Hours.
    pub paid: f64,
    pub worked: f64,
    /// From 0 to 1.
    pub share: f64,
    pub work: f64,
    pub idle: f64,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Capacity {
    /// The most expensive idle time first.
    pub rows: Vec<(usize, Used)>,
    pub all: Used,
    /// The part of the wages that is paid for idle time.
    pub idle_share: f64,
}

/// What was planned, and what it became.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Variance {
    pub budget: f64,
    pub cost: f64,
    pub difference: f64,
    /// Of the budget. Absent if that is 0.
    pub share: Option<f64>,
}

impl Variance {
    fn new(budget: f64, cost: f64) -> Self {
        Self {
            budget,
            cost,
            difference: cost - budget,
            share: (budget > 0.0).then_some(cost / budget - 1.0),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct CostChange {
    pub id: String,
    pub before: f64,
    pub after: f64,
    pub change: f64,
}

/// What made one run cost more or less than another one.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CostBridge {
    /// The largest change first.
    pub rows: Vec<CostChange>,
    pub before: f64,
    pub after: f64,
    /// For each finished entity.
    pub each_before: Option<f64>,
    pub each_after: Option<f64>,
}

/// The part of the cost that the few most expensive rows make up.
const MOST_OF_IT: f64 = 0.8;
/// Shares that are sums can be a little too small.
const NEARLY: f64 = 1e-9;

impl CostReport {
    #[must_use]
    pub fn all(&self) -> CostParts {
        let mut all = CostParts::default();
        self.rows.iter().for_each(|row| all += row.parts);
        all
    }

    /// For each finished entity. Absent without any.
    #[must_use]
    pub fn each(&self) -> Option<f64> {
        (self.finished > 0).then(|| self.all().total() / self.finished as f64)
    }

    #[must_use]
    pub fn pareto(&self) -> Pareto {
        let all = self.all().total();
        let costs = (self.rows.iter().enumerate())
            .map(|(row, it)| (row, it.parts.total()))
            .filter(|it| it.1 > 0.0);
        let mut sorted: Vec<_> = costs.collect();
        sorted.sort_by(|a, b| b.1.total_cmp(&a.1));
        let mut sum = 0.0;
        let ranked: Vec<_> = (sorted.into_iter())
            .map(|(row, cost)| {
                sum += cost;
                Ranked {
                    row,
                    cost,
                    share: cost / all,
                    together: (sum / all).min(1.0),
                }
            })
            .collect();
        let few = ranked
            .iter()
            .position(|it| it.together >= MOST_OF_IT - NEARLY);
        Pareto {
            few: few.map_or(0, |at| at + 1),
            ranked,
        }
    }

    /// Of all types that have finished entities.
    #[must_use]
    pub fn to_serve(&self) -> Vec<CostToServe> {
        let idle = self.all().shared_by(self.finished).idle;
        let types = self.types.iter().filter(|it| it.finished > 0);
        types
            .map(|of| {
                let mut parts = CostParts::default();
                of.at.iter().for_each(|it| parts += it.1);
                CostToServe {
                    id: of.id.clone(),
                    finished: of.finished,
                    parts: CostParts {
                        idle,
                        ..parts.shared_by(of.finished)
                    },
                    at: (of.at.iter())
                        .map(|&(row, parts)| (row, parts.total() / of.finished as f64))
                        .collect(),
                }
            })
            .collect()
    }

    #[must_use]
    pub fn capacity(&self) -> Capacity {
        let used = |worked: f64, spare: f64, parts: CostParts| Used {
            paid: worked + spare,
            worked,
            share: if worked + spare > 0.0 {
                worked / (worked + spare)
            } else {
                0.0
            },
            work: parts.work,
            idle: parts.idle,
        };
        let mut rows: Vec<_> = (self.rows.iter().enumerate())
            .filter(|(_, it)| it.worked + it.spare > 0.0)
            .map(|(row, it)| (row, used(it.worked, it.spare, it.parts)))
            .collect();
        rows.sort_by(|a, b| b.1.idle.total_cmp(&a.1.idle));
        let sum = |of: fn(&CostRow) -> f64| self.rows.iter().map(of).sum::<f64>();
        let all = self.all();
        let wages = all.work + all.idle;
        Capacity {
            all: used(sum(|it| it.worked), sum(|it| it.spare), all),
            idle_share: if wages > 0.0 { all.idle / wages } else { 0.0 },
            rows,
        }
    }

    /// Of the rows with a budget, and of those together.
    #[must_use]
    pub fn against_budget(&self) -> Option<(Vec<(usize, Variance)>, Variance)> {
        let known: Vec<_> = (self.rows.iter().enumerate())
            .filter_map(|(row, it)| Some((row, Variance::new(it.budget?, it.parts.total()))))
            .collect();
        let sum = |of: fn(&Variance) -> f64| known.iter().map(|it| of(&it.1)).sum::<f64>();
        let all = Variance::new(sum(|it| it.budget), sum(|it| it.cost));
        (!known.is_empty()).then_some((known, all))
    }
}

/// From one run to another, by the ID of what costs something. `worth` is what
/// one unit of the money of the first run is worth in that of the other.
#[must_use]
pub fn compare_costs(
    (before, each_before): (&[(String, f64)], Option<f64>),
    (after, each_after): (&[(String, f64)], Option<f64>),
    worth: f64,
) -> CostBridge {
    let was = |id: &str| before.iter().find(|it| it.0 == id).map(|it| it.1 * worth);
    let is = |id: &str| after.iter().find(|it| it.0 == id).map(|it| it.1);
    let gone = before.iter().filter(|it| is(&it.0).is_none());
    let mut rows: Vec<_> = (after.iter().chain(gone))
        .map(|(id, _)| {
            let (before, after) = (was(id).unwrap_or(0.0), is(id).unwrap_or(0.0));
            CostChange {
                id: id.clone(),
                before,
                after,
                change: after - before,
            }
        })
        .collect();
    rows.sort_by(|a, b| b.change.abs().total_cmp(&a.change.abs()));
    CostBridge {
        before: rows.iter().map(|it| it.before).sum(),
        after: rows.iter().map(|it| it.after).sum(),
        each_before: each_before.map(|it| it * worth),
        each_after,
        rows,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One desk for 8 hours at 12 an hour, of which 2 at work, with a fee of
    /// 1.50 for each of 4 orders. 4 orders finish, at 3 each, after 8 of
    /// material. A line where they wait costs 4 and a link 1.
    fn desk() -> CostReport {
        let row = |id: &str, [work, idle, orders, keep]: [f64; 4]| CostRow {
            id: id.into(),
            parts: CostParts {
                work,
                idle,
                orders,
                keep,
            },
            ..CostRow::default()
        };
        let mut rows = vec![
            row("desk", [24.0, 72.0, 6.0, 0.0]),
            row("in", [0.0, 0.0, 8.0, 0.0]),
            row("line", [0.0, 0.0, 0.0, 4.0]),
            row("link", [0.0, 0.0, 1.0, 0.0]),
            row("out", [0.0, 0.0, 12.0, 0.0]),
        ];
        (rows[0].worked, rows[0].spare) = (2.0, 6.0);
        rows[0].budget = Some(90.0);
        let at = |row: usize| {
            let parts = CostParts {
                idle: 0.0,
                ..rows[row].parts
            };
            (row, parts)
        };
        CostReport {
            finished: 4,
            types: vec![CostOfType {
                id: None,
                finished: 4,
                at: (0..5).map(at).collect(),
            }],
            growth: vec![],
            rows,
        }
    }

    #[test]
    fn adds_everything_up() {
        let all = desk();
        assert_eq!(all.all().total(), 127.0);
        assert_eq!(all.each(), Some(31.75));
        assert_eq!(CostReport::default().each(), None);
    }

    #[test]
    fn few_rows_make_up_most_of_the_cost() {
        let found = desk().pareto();
        let order: Vec<_> = found.ranked.iter().map(|it| it.row).collect();
        assert_eq!(order, [0, 4, 1, 2, 3]);
        assert_eq!(found.few, 1);
        assert_eq!(found.ranked[0].share, 102.0 / 127.0);
        assert!((found.ranked[4].together - 1.0).abs() < 1e-12);
        assert_eq!(CostReport::default().pareto(), Pareto::default());
    }

    #[test]
    fn an_order_costs_its_own_part_and_a_share_of_the_idle_time() {
        let [one] = &desk().to_serve()[..] else {
            panic!("there is one type")
        };
        assert_eq!(one.parts.idle, 18.0);
        assert_eq!(one.parts.total(), 31.75);
        assert_eq!(one.at[0], (0, 7.5));
        // What all steps cost, without the idle time.
        assert_eq!(one.at.iter().map(|it| it.1).sum::<f64>(), 13.75);
    }

    #[test]
    fn idle_time_is_what_nobody_uses() {
        let found = desk().capacity();
        assert_eq!(found.rows.len(), 1);
        assert_eq!(
            (found.all.paid, found.all.worked, found.all.share),
            (8.0, 2.0, 0.25)
        );
        assert_eq!(found.idle_share, 0.75);
    }

    #[test]
    fn a_budget_shows_the_difference() {
        let (rows, all) = desk().against_budget().unwrap();
        assert_eq!(rows, [(0, all)]);
        assert_eq!((all.budget, all.cost, all.difference), (90.0, 102.0, 12.0));
        assert!((all.share.unwrap() - 12.0 / 90.0).abs() < 1e-12);
        assert_eq!(CostReport::default().against_budget(), None);
    }

    #[test]
    fn a_bridge_leads_from_one_total_to_the_other() {
        let of = |report: &CostReport| -> Vec<_> {
            let rows = report.rows.iter();
            rows.map(|it| (it.id.clone(), it.parts.total())).collect()
        };
        let mut other = desk();
        other.rows[0].parts.work *= 2.0;
        other.rows[0].parts.idle *= 2.0;
        other.rows.pop();
        let (a, b) = (of(&desk()), of(&other));
        let found = compare_costs((&a, Some(31.75)), (&b, Some(2.0)), 1.0);
        assert_eq!((found.before, found.after), (127.0, 211.0));
        assert_eq!(
            (found.rows[0].id.as_str(), found.rows[0].change),
            ("desk", 96.0)
        );
        assert_eq!(
            (found.rows[1].id.as_str(), found.rows[1].change),
            ("out", -12.0)
        );
        let sum: f64 = found.rows.iter().map(|it| it.change).sum();
        assert_eq!(found.before + sum, found.after);
        // In money that is worth half as much.
        let found = compare_costs((&a, Some(31.75)), (&a, Some(31.75)), 0.5);
        assert_eq!((found.before, found.each_before), (63.5, Some(15.875)));
    }
}
