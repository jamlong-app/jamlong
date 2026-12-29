//! Types and attributes of entities, and how entities wait.

use crate::{At, Compiler, data};
use sim_core::program::{EntityType, Order, Patience, Sampler, Term, Waiting};
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{Attribute, Kind, QueueOrder, Settings, Varying};
use sim_schema::units::Dimension;
use std::collections::BTreeMap;

impl Compiler<'_> {
    /// Every type, with a value for every attribute.
    pub(crate) fn types(&mut self) -> Vec<EntityType> {
        let model = self.model;
        let mut types = Vec::new();
        for (id, entity_type) in &model.entity_types {
            for unknown in entity_type.values.keys() {
                if !model.attributes.contains_key(unknown) {
                    let at = At {
                        element: id,
                        setting: unknown,
                    };
                    self.error(at, "It has a value for an attribute that no longer exists");
                }
            }
            let values = (model.attributes.iter())
                .map(
                    |(attribute, found)| match entity_type.values.get(attribute) {
                        Some(value) => {
                            self.of_kind((id, attribute), found.measures, &found.choices, value)
                        }
                        None => self.default_of(attribute, found, false),
                    },
                )
                .collect();
            let start = self.first_state(id);
            types.push(EntityType {
                id: id.clone(),
                values,
                start,
            });
        }
        types
    }

    /// The attributes of an entity without a type, if they are not all 0.
    pub(crate) fn defaults(&mut self) -> Vec<Sampler> {
        let all: Vec<_> = (self.model.attributes.iter())
            .map(|(id, it)| self.default_of(id, it, true))
            .collect();
        let is_plain = all.iter().all(|it| *it == Sampler::Constant(0.0));
        if is_plain { Vec::new() } else { all }
    }

    /// `says` is whether this is the time to say what is wrong with it.
    fn default_of(&mut self, id: &str, attribute: &Attribute, says: bool) -> Sampler {
        let before = self.diagnostics.len();
        let (kind, choices) = (attribute.measures, &attribute.choices);
        let sampler = match attribute.default.as_deref().unwrap_or_default() {
            "" => Sampler::Constant(match choices.first() {
                Some(first) if kind == Kind::Choice => self.functions.text(first).into(),
                _ => 0.0,
            }),
            text => self.of_kind((id, "default"), kind, choices, text),
        };
        if !says {
            self.diagnostics.truncate(before);
        }
        sampler
    }

    /// The value of an attribute or a variable, as people write it.
    fn of_kind(
        &mut self,
        (element, setting): (&str, &str),
        kind: Kind,
        choices: &[String],
        text: &str,
    ) -> Sampler {
        let result = match kind {
            Kind::Number | Kind::Time => {
                let dimension = kind.dimension().expect("both are numbers");
                return self.alone(element, setting, text, dimension);
            }
            Kind::YesNo => data::yes_no(text.trim()),
            Kind::Choice if !choices.iter().any(|it| it == text) => {
                Err(match choices.split_last() {
                    Some((last, [])) => format!("Enter {last}"),
                    Some((last, others)) => format!("Enter {} or {last}", others.join(", ")),
                    None => "Add what it can be first".into(),
                })
            }
            Kind::Choice | Kind::Text => Ok(self.functions.text(text).into()),
        };
        Sampler::Constant(result.unwrap_or_else(|message| {
            self.error(At { element, setting }, message);
            0.0
        }))
    }

    /// What each variable is when a run starts.
    pub(crate) fn variables(&mut self) -> Vec<(String, Sampler)> {
        let model = self.model;
        let mut all = Vec::new();
        for (id, it) in &model.variables {
            let start = self.of_kind((id, "start"), it.measures, &it.choices, &it.start);
            if let Sampler::Formula(at) = start
                && self.formulas[at as usize]
                    .iter()
                    .any(|it| matches!(it, Term::Variable(_)))
            {
                let at = At {
                    element: id,
                    setting: "start",
                };
                self.error(at, "This cannot depend on another variable");
            }
            all.push((id.clone(), start));
        }
        all
    }

    pub(crate) fn entity_type(&mut self, element: &str, id: &str) -> Option<u32> {
        self.type_in(element, "entityType", id)
    }

    pub(crate) fn type_in(&mut self, element: &str, setting: &str, id: &str) -> Option<u32> {
        let found = self.model.entity_types.keys().position(|it| it == id);
        if found.is_none() {
            let at = At { element, setting };
            self.error(at, "The type that it uses no longer exists");
        }
        found.map(|i| i as u32)
    }

    /// The position of an attribute that is a number, and what it measures.
    pub(crate) fn attribute(&mut self, at: At, id: Option<&str>) -> Option<(u32, Dimension)> {
        let model = self.model;
        let mut all = (0..).zip(&model.attributes);
        let found = all.find(|(_, (it, _))| Some(it.as_str()) == id);
        if found.is_none() {
            self.error(
                at,
                match id {
                    Some(_) => "The attribute that it uses no longer exists",
                    None => "Choose an attribute",
                },
            );
        }
        self.uses_attributes = true;
        let (i, (_, attribute)) = found?;
        let dimension = attribute.measures.dimension();
        if dimension.is_none() {
            self.error(at, "Choose an attribute that is a number or a time");
        }
        Some((i, dimension?))
    }

    /// How entities wait at a block: how many, in which order, and how long.
    pub(crate) fn line(
        &mut self,
        id: &str,
        limit: Option<u32>,
        (order, by): (QueueOrder, Option<&str>),
        (patience, to): (Option<&Varying>, Option<&str>),
        blocks: &BTreeMap<&str, u32>,
    ) -> Waiting {
        let at = At {
            element: id,
            setting: "orderBy",
        };
        let mut by = || self.attribute(at, by).map_or(0, |found| found.0);
        let order = match order {
            QueueOrder::FirstCome => Order::FirstCome,
            QueueOrder::NewestFirst => Order::NewestFirst,
            QueueOrder::RushFirst => Order::RushFirst,
            QueueOrder::HighestFirst => Order::HighestFirst(by()),
            QueueOrder::LowestFirst => Order::LowestFirst(by()),
        };
        let patience = patience.map(|time| Patience {
            time: self.sampler(id, "patience", time),
            to: to.map(|to| self.named(id, "givesUpTo", Some(to), "enter", blocks)),
        });
        Waiting {
            limit,
            order,
            patience,
        }
    }

    /// Without a type, an order has 0 of everything.
    pub(crate) fn check_types(&mut self) {
        // Then somebody thought about those without a type.
        let mut attributes = self.model.attributes.values();
        if !self.uses_attributes || attributes.any(|it| it.default.is_some()) {
            return;
        }
        for (id, block) in &self.model.blocks {
            if let Settings::Source(source) = &block.settings
                && source.entity_type.is_none()
                && source.table.is_none()
                && !block.off
            {
                let name = &block.name;
                self.diagnostics.push(Diagnostic::warning(
                    id,
                    format!("Entities from {name} have no type, so their attributes are 0"),
                ));
            }
        }
    }
}
