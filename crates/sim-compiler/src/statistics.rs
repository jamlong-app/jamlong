//! What a model measures under a name of its own. A mistake here is a warning,
//! because the run is the same without it.

use crate::logic::words::{self, Expr, What};
use crate::value::{ASKS, read_statistic};
use crate::{At, Compiler};
use sim_core::engine::Shows;
use sim_core::program::{Asked, Cost, Measured, Statistic};
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{
    Block, FunctionLogic, Logic, LogicStep, Measures, ModelDocument, Settings,
};
use sim_schema::names::quote;
use sim_schema::units::Dimension;
use std::collections::{BTreeMap, BTreeSet};

type Positions<'a> = BTreeMap<&'a str, u32>;

/// How far a formula is.
#[derive(Clone, Copy, PartialEq)]
enum Formula {
    Waits,
    /// Whoever comes back to it now is in a circle.
    Begun,
    Done(Dimension),
    Wrong,
}

const fn can_wait(settings: &Settings) -> bool {
    matches!(
        settings,
        Settings::Queue(_)
            | Settings::Service(_)
            | Settings::Delay(_)
            | Settings::Assemble(_)
            | Settings::Select(_)
            | Settings::Hold(_)
            | Settings::Gate(_)
            | Settings::Batch(_)
    )
}

const fn can_hold(settings: &Settings) -> bool {
    can_wait(settings) || matches!(settings, Settings::Source(_))
}

const fn can_work(settings: &Settings) -> bool {
    matches!(
        settings,
        Settings::Service(_) | Settings::Delay(_) | Settings::Assemble(_)
    )
}

const fn has_workers(settings: &Settings) -> bool {
    match settings {
        Settings::Service(service) => service.pool.is_none(),
        Settings::ResourcePool(_) => true,
        _ => false,
    }
}

/// Entities go through it.
const fn is_crossed(settings: &Settings) -> bool {
    !matches!(
        settings,
        Settings::ResourcePool(_)
            | Settings::Fleet(_)
            | Settings::Storage(_)
            | Settings::Schedule(_)
            | Settings::Downtime(_)
            | Settings::Subsystem(_)
    )
}

impl<'a> Compiler<'a> {
    /// All of them, and the names that logic counts under and formulas use.
    pub(crate) fn statistics(
        &mut self,
        blocks: &Positions<'a>,
        pools: &Positions<'a>,
        costs: &[Cost],
    ) -> (Vec<Statistic>, Vec<String>) {
        let model = self.model;
        let mut names = BTreeSet::new();
        let mut all = Vec::new();
        let mut formulas = Vec::new();
        for (id, it) in &model.statistics {
            if it.name.trim().is_empty() {
                self.not_measured(id, "name", "Enter a name");
            } else if !names.insert(it.name.trim()) {
                let message = format!("There are two statistics with the name {}", it.name);
                self.not_measured(id, "name", message);
            }
            let find = |this: &mut Self, setting: &str, at: Option<&'a str>, fits| {
                this.places(id, setting, at, fits, blocks)
            };
            let (measured, shows) = match &it.measures {
                Measures::TimeInModel {} => (Measured::InModel, Shows::Time),
                Measures::TimeBetween { from, to } => {
                    let end = |this: &mut Self, setting: &str, at: Option<&'a str>| {
                        if at.is_none() {
                            this.not_measured(id, setting, "Choose an object");
                            return None;
                        }
                        find(this, setting, at, is_crossed)
                    };
                    let from = end(self, "from", from.as_deref());
                    let to = end(self, "to", to.as_deref());
                    let both = from.zip(to);
                    let measured = both.map(|(from, to)| Measured::Between { from, to });
                    (measured.unwrap_or(Measured::Nothing), Shows::Time)
                }
                Measures::TimeWaiting { at } => {
                    let found = find(self, "at", at.as_deref(), can_wait);
                    (
                        found.map_or(Measured::Nothing, Measured::Waiting),
                        Shows::Time,
                    )
                }
                Measures::TimeAtWork { at } => {
                    let found = find(self, "at", at.as_deref(), can_work);
                    (found.map_or(Measured::Nothing, Measured::Work), Shows::Time)
                }
                Measures::OrdersThere { at } => {
                    let found = find(self, "at", at.as_deref(), can_hold);
                    (
                        found.map_or(Measured::Nothing, Measured::There),
                        Shows::Number,
                    )
                }
                Measures::WorkersBusy { at } => {
                    let own = find(self, "at", at.as_deref(), has_workers);
                    let measured = own.map(|own| Measured::Busy {
                        blocks: own,
                        pools: self.pools_of(at.as_deref(), pools),
                    });
                    (measured.unwrap_or(Measured::Nothing), Shows::Share)
                }
                Measures::Cost { at } => {
                    let rows = self.rows_at(at.as_deref(), costs);
                    if rows.is_none() {
                        self.not_measured(id, "at", "Nothing costs money there");
                    }
                    (rows.map_or(Measured::Nothing, Measured::Cost), Shows::Money)
                }
                Measures::CostOfOrder {} => (Measured::CostOfEntity, Shows::Money),
                Measures::Formula { .. } => (Measured::Nothing, Shows::Number),
            };
            let has_types = !matches!(
                it.measures,
                Measures::WorkersBusy { .. } | Measures::Cost { .. } | Measures::Formula { .. }
            );
            let of = it.of.as_deref().filter(|_| has_types).map(|of| {
                let mut types = model.entity_types.keys();
                types.position(|it| it == of).map(|it| it as u32)
            });
            if of == Some(None) {
                self.not_measured(id, "of", "The type that it measures no longer exists");
            }
            let is_each = measured == Measured::CostOfEntity;
            let target = it.target.filter(|_| is_each || shows == Shows::Time);
            let unit = if is_each {
                Dimension::Number
            } else {
                Dimension::Time
            };
            if target.is_some_and(|it| it.unit.dimension() != unit || it.value < 0.0) {
                let example = if is_each {
                    "an amount, such as 12.50"
                } else {
                    "a time, such as 4 h"
                };
                self.not_measured(id, "target", format!("Enter {example}"));
            }
            all.push(Statistic {
                id: id.clone(),
                measured: if of == Some(None) {
                    Measured::Nothing
                } else {
                    measured
                },
                of: of.flatten(),
                target: target.map(|it| it.in_base_units()),
                shows,
            });
            formulas.push(match &it.measures {
                Measures::Formula { .. } => Formula::Waits,
                _ => Formula::Done(match shows {
                    Shows::Time => Dimension::Time,
                    Shows::Money => Dimension::Money,
                    Shows::Number | Shows::Share => Dimension::Number,
                }),
            });
        }
        let mut asked = Vec::new();
        let counted = counted(model);
        for at in 0..all.len() {
            self.formula(at, &mut all, &mut formulas, &counted, &mut asked);
        }
        (all, asked)
    }

    fn not_measured(&mut self, id: &str, setting: &str, message: impl Into<String>) {
        let mut warning = Diagnostic::warning(id, message.into());
        warning.setting = Some(setting.to_owned());
        self.diagnostics.push(warning);
    }

    /// The blocks to measure at. Pools are left out, but they fit.
    fn places(
        &mut self,
        id: &str,
        setting: &str,
        at: Option<&'a str>,
        fits: fn(&Settings) -> bool,
        blocks: &Positions<'a>,
    ) -> Option<Vec<u32>> {
        let model = self.model;
        let Some(at) = at else {
            let all = model.blocks.iter().filter(|(_, it)| fits(&it.settings));
            return Some(
                all.filter_map(|(id, _)| blocks.get(id.as_str()).copied())
                    .collect(),
            );
        };
        let items: Vec<&str> = match model.groups.get(at) {
            Some(group) if group.items.is_empty() => {
                self.not_measured(id, setting, format!("The group {} is empty", group.name));
                return None;
            }
            Some(group) => group.items.iter().map(String::as_str).collect(),
            None => vec![at],
        };
        let mut found = Vec::new();
        for item in items {
            let Some(Block { name, settings, .. }) = model.blocks.get(item) else {
                self.not_measured(id, setting, "The object that it measures no longer exists");
                return None;
            };
            if !fits(settings) {
                self.not_measured(id, setting, format!("This cannot be measured at {name}"));
                return None;
            }
            found.extend(blocks.get(item));
        }
        // An object that is in a group twice counts once.
        found.sort_unstable();
        found.dedup();
        Some(found)
    }

    fn pools_of(&self, at: Option<&str>, pools: &Positions) -> Vec<u32> {
        let model = self.model;
        let is_meant = |id: &str| match at {
            None => true,
            Some(at) => match model.groups.get(at) {
                Some(group) => group.items.iter().any(|it| it == id),
                None => at == id,
            },
        };
        (model.blocks.iter())
            .filter(|(id, it)| matches!(it.settings, Settings::ResourcePool(_)) && is_meant(id))
            .filter_map(|(id, _)| pools.get(id.as_str()).copied())
            .collect()
    }

    /// Reads a formula, after those that it uses.
    fn formula(
        &mut self,
        at: usize,
        all: &mut [Statistic],
        formulas: &mut [Formula],
        counted: &BTreeSet<String>,
        asked: &mut Vec<String>,
    ) {
        if formulas[at] != Formula::Waits {
            return;
        }
        formulas[at] = Formula::Begun;
        let model = self.model;
        let id = &all[at].id.clone();
        let Measures::Formula { formula } = &model.statistics[id].measures else {
            unreachable!("others do not wait")
        };
        let position = |name: &str| {
            let mut names = model.statistics.values();
            names.position(|it| it.name.trim() == name)
        };
        let read = words::value(formula).and_then(|expr| {
            let mut uses = BTreeSet::new();
            asks_for(&expr, &mut uses);
            for name in &uses {
                if let Some(other) = position(name) {
                    self.formula(other, all, formulas, counted, asked);
                } else if counted.contains(name) && !asked.contains(name) {
                    asked.push(name.clone());
                }
            }
            let ask = |what: Asked, name: &str| {
                let Some(other) = position(name) else {
                    let place = asked.iter().position(|it| it == name);
                    let place =
                        place.ok_or_else(|| format!("There is no statistic {}", quote(name)))?;
                    match what {
                        Asked::Within => return Err(format!("{name} has no target")),
                        Asked::Total => return Err(format!("{name} is no cost")),
                        _ => {}
                    }
                    return Ok(((all.len() + place) as u32, Dimension::Number));
                };
                let found = &all[other];
                let is_cost = matches!(model.statistics[&found.id].measures, Measures::Cost { .. });
                if is_cost && what != Asked::Total {
                    return Err(format!("Use total({})", quote(name)));
                }
                if !is_cost && what == Asked::Total {
                    return Err(format!("{name} is no total. Use average({})", quote(name)));
                }
                let only_average = matches!(found.measured, Measured::Busy { .. })
                    || matches!(
                        model.statistics[&found.id].measures,
                        Measures::Formula { .. }
                    );
                if only_average && what != Asked::Average {
                    return Err(format!("Use average({})", quote(name)));
                }
                if what == Asked::Within && found.target.is_none() {
                    return Err(format!("{name} has no target"));
                }
                match formulas[other] {
                    Formula::Done(dimension) => Ok((other as u32, dimension)),
                    Formula::Wrong => Err(format!("Something is wrong with {name}")),
                    Formula::Waits | Formula::Begun => Err("It uses itself".into()),
                }
            };
            read_statistic(&expr, &self.names, &ask)
        });
        match read {
            Ok((terms, dimension)) => {
                all[at].measured = Measured::Formula(terms);
                all[at].shows = match dimension {
                    Dimension::Time => Shows::Time,
                    Dimension::Money => Shows::Money,
                    _ => Shows::Number,
                };
                formulas[at] = Formula::Done(dimension);
            }
            Err(message) => {
                let At { element, setting } = At {
                    element: id,
                    setting: "formula",
                };
                self.not_measured(element, setting, message);
                formulas[at] = Formula::Wrong;
            }
        }
    }
}

/// The names in `average("...")` and the like.
fn asks_for(expr: &Expr, names: &mut BTreeSet<String>) {
    match &expr.what {
        What::Call(name, values) => {
            if let [
                Expr {
                    what: What::Text(of),
                    ..
                },
            ] = &values[..]
                && ASKS.iter().any(|it| it.0 == name)
            {
                names.insert(of.clone());
            }
            values.iter().for_each(|it| asks_for(it, names));
        }
        What::Not(a) | What::Negate(a) | What::Cell { key: a, .. } => asks_for(a, names),
        What::And(a, b)
        | What::Or(a, b)
        | What::Binary(_, a, b)
        | What::WholeDivide(a, b)
        | What::Join(a, b) => {
            asks_for(a, names);
            asks_for(b, names);
        }
        What::Number(_)
        | What::Quantity(_)
        | What::Text(_)
        | What::YesNo(_)
        | What::Name(_)
        | What::Field(_) => {}
    }
}

/// Every name that logic counts or records under, as far as the text says.
fn counted(model: &ModelDocument) -> BTreeSet<String> {
    let mut names = BTreeSet::new();
    let mut script = |source: &str| {
        for word in ["count", "record"] {
            for (at, _) in source.match_indices(word) {
                let rest = source[at + word.len()..].trim_start();
                let Some(rest) = rest.strip_prefix('(').map(str::trim_start) else {
                    continue;
                };
                let Some(quote) = rest.chars().next().filter(|it| matches!(it, '"' | '\'')) else {
                    continue;
                };
                if let Some((name, _)) = rest[1..].split_once(quote) {
                    names.insert(name.to_owned());
                }
            }
        }
    };
    let mut steps: Vec<&LogicStep> = Vec::new();
    let mut part = |logic: &'_ FunctionLogic| -> Vec<LogicStep> {
        match logic {
            FunctionLogic::Steps(steps) => steps.clone(),
            FunctionLogic::Script(source) => {
                script(source);
                Vec::new()
            }
        }
    };
    let mut own: Vec<LogicStep> = Vec::new();
    for function in model.functions.values() {
        own.append(&mut part(&function.logic));
    }
    for state in (model.entity_types.values()).flat_map(|it| it.states.values()) {
        own.append(&mut part(&state.enter));
        own.append(&mut part(&state.leave));
        for arrow in &state.arrows {
            own.append(&mut part(&arrow.steps));
        }
    }
    for block in model.blocks.values() {
        match &block.logic {
            Some(Logic::Steps(hooks)) => steps.extend(hooks.values().flatten()),
            Some(Logic::Script(source)) => script(source),
            None => {}
        }
    }
    steps.extend(&own);
    while let Some(step) = steps.pop() {
        match step {
            LogicStep::Count { name } | LogicStep::Record { name, .. } => {
                names.insert(name.clone());
            }
            LogicStep::If { yes, no, .. } => steps.extend(yes.iter().chain(no)),
            _ => {}
        }
    }
    names
}
