//! What things cost, all in the currency of the model. A mistake here is a
//! warning, because the run is the same without it.

use crate::value::{self, Wanted};
use crate::{Compiler, program};
use sim_core::program::{Binary, Cost, Place, Sampler, Term};
use sim_schema::costs::{Amount, Costs, Paid};
use sim_schema::model::Settings;
use sim_schema::spec::{CostKey, CostSpec, link_costs};
use sim_schema::units::Dimension;
use std::collections::{BTreeMap, BTreeSet};

type Positions<'a> = BTreeMap<&'a str, u32>;

impl<'a> Compiler<'a> {
    pub(crate) fn costs(
        &mut self,
        blocks: &Positions<'a>,
        pools: &Positions<'a>,
        links: &[program::Link],
    ) -> Vec<Cost> {
        self.currencies();
        let model = self.model;
        let mut all = Vec::new();
        for (id, block) in &model.blocks {
            let Some(costs) = &block.costs else { continue };
            let is_shared = matches!(
                block.settings,
                Settings::ResourcePool(_) | Settings::Fleet(_)
            );
            let place = if is_shared {
                pools.get(id.as_str()).copied().map(Place::Pool)
            } else {
                blocks.get(id.as_str()).copied().map(Place::Block)
            };
            let mut specs = self.specs[id.as_str()].costs.clone();
            if matches!(&block.settings, Settings::Service(it) if it.pool.is_some()) {
                specs.retain(|it| it.key != CostKey::WorkerHour);
            }
            let asks_order = !matches!(block.settings, Settings::Downtime(_));
            let found = self.cost(id, costs, &specs, asks_order, place);
            all.extend(found.filter(|_| !block.off));
        }
        let specs = link_costs();
        for (id, link) in &model.connections {
            let Some(costs) = &link.costs else { continue };
            let place = links.iter().position(|it| it.id == *id);
            let place = place.map(|at| Place::Link(at as u32));
            all.extend(self.cost(id, costs, &specs, true, place));
        }
        all
    }

    fn currencies(&mut self) {
        let model = self.model;
        if let Some(id) = &model.currency
            && !model.currencies.contains_key(id)
        {
            self.not_counted(
                None,
                "currency",
                "The currency of the model no longer exists",
            );
        }
        let mut names = BTreeSet::new();
        for (id, it) in &model.currencies {
            let name = it.name.trim();
            if name.is_empty() {
                self.not_counted(Some(id), "name", "Enter a code, such as USD");
            } else if !names.insert(name.to_lowercase()) {
                let message = format!("There are two currencies with the code {name}");
                self.not_counted(Some(id), "name", message);
            }
        }
    }

    fn not_counted(&mut self, id: Option<&str>, setting: &str, message: impl Into<String>) {
        let mut warning =
            sim_schema::diagnostics::Diagnostic::warning(id.unwrap_or_default(), message.into());
        warning.element = id.map(str::to_owned);
        warning.setting = Some(setting.to_owned());
        self.diagnostics.push(warning);
    }

    fn cost(
        &mut self,
        id: &str,
        costs: &Costs,
        specs: &[CostSpec],
        asks_order: bool,
        place: Option<Place>,
    ) -> Option<Cost> {
        let has = |key: CostKey| specs.iter().any(|it| it.key == key);
        let of = |key: CostKey, amount: &'_ Option<Amount>| amount.clone().filter(|_| has(key));
        let hour = of(CostKey::WorkerHour, &costs.worker_hour)
            .and_then(|it| self.fixed(id, "costs.workerHour", &it));
        let each = of(CostKey::EachOrder, &costs.each_order)
            .and_then(|it| self.amount(id, "costs.eachOrder", &it, asks_order));
        let keep = of(CostKey::OrderHour, &costs.order_hour)
            .and_then(|it| self.amount(id, "costs.orderHour", &it, asks_order));
        let budget = (costs.budget.as_ref()).and_then(|it| self.fixed(id, "costs.budget", it));
        if hour.is_none() && each.is_none() && keep.is_none() {
            return None;
        }
        Some(Cost {
            id: id.to_owned(),
            place: place?,
            hour: hour.unwrap_or(0.0),
            only_at_work: costs.paid == Paid::AtWork,
            each: each.map(|terms| self.sampler_of(terms)),
            keep: keep.map(|terms| self.sampler_of(terms)),
            budget,
        })
    }

    fn sampler_of(&mut self, terms: Vec<Term>) -> Sampler {
        self.uses_attributes |= terms.iter().any(|it| matches!(it, Term::Attribute(_)));
        value::sampler(&terms).unwrap_or_else(|| {
            self.formulas.push(terms);
            Sampler::Formula(self.formulas.len() as u32 - 1)
        })
    }

    /// An amount that is the same during the whole run.
    fn fixed(&mut self, id: &str, setting: &str, it: &Amount) -> Option<f64> {
        let terms = self.amount(id, setting, it, false)?;
        if let [Term::Number(number)] = terms[..] {
            return Some(number);
        }
        self.not_counted(Some(id), setting, "This cannot change during a run");
        None
    }

    /// In the currency of the model.
    fn amount(
        &mut self,
        id: &str,
        setting: &str,
        it: &Amount,
        asks_order: bool,
    ) -> Option<Vec<Term>> {
        let wanted = Wanted {
            dimension: Dimension::Money,
            asks_order,
        };
        let read = value::read(&it.amount, &self.names, wanted).and_then(|mut terms| {
            let is_random =
                |it: &Term| matches!(it, Term::Call(function, _) if function.is_random());
            if terms.iter().any(is_random) {
                return Err("An amount cannot vary by chance".to_owned());
            }
            let worth = self.worth(it.currency.as_deref())?;
            if let [Term::Number(number)] = &mut terms[..] {
                *number *= worth;
            } else if worth != 1.0 {
                terms.extend([Term::Number(worth), Term::Binary(Binary::Multiply)]);
            }
            Ok(terms)
        });
        read.map_err(|message| self.not_counted(Some(id), setting, message))
            .ok()
    }

    /// What one unit of a currency is worth in that of the model.
    fn worth(&self, currency: Option<&str>) -> Result<f64, String> {
        let base = self.model.currency.as_deref();
        let Some(id) = currency.filter(|&it| Some(it) != base) else {
            return Ok(1.0);
        };
        let found =
            (self.model.currencies.get(id)).ok_or("The currency of this no longer exists")?;
        found
            .worth
            .filter(|it| *it > 0.0 && it.is_finite())
            .ok_or_else(|| format!("Say what 1 {} is worth, under Currencies", found.name))
    }

    /// The rows of these costs that belong to a block, a link or a group. None if
    /// nothing can cost money there.
    pub(crate) fn rows_at(&self, at: Option<&str>, costs: &[Cost]) -> Option<Vec<u32>> {
        let model = self.model;
        let items: Vec<&str> = match at {
            None => return Some((0..costs.len() as u32).collect()),
            Some(at) => match model.groups.get(at) {
                Some(group) => group.items.iter().map(String::as_str).collect(),
                None => vec![at],
            },
        };
        // All that is inside a copy of a subsystem belongs to it.
        let is_in = |id: &str, item: &str| {
            let rest = id.strip_prefix(item);
            rest.is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        };
        let has_costs = |item: &str| {
            let mut blocks = self.specs.iter().filter(|(id, _)| is_in(id, item));
            blocks.any(|(_, spec)| !spec.costs.is_empty()) || model.connections.contains_key(item)
        };
        if items.is_empty() || !items.iter().all(|item| has_costs(item)) {
            return None;
        }
        let rows = (0..).zip(costs);
        let rows = rows.filter(|(_, it)| items.iter().any(|item| is_in(&it.id, item)));
        Some(rows.map(|(row, _)| row).collect())
    }
}
