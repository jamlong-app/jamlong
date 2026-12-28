//! Types and attributes of entities, and how entities wait.

use crate::{At, Compiler};
use sim_core::program::{EntityType, Order, Patience, Sampler, Waiting};
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{QueueOrder, Settings, ValueSource};
use sim_schema::units::Dimension;
use std::collections::BTreeMap;

impl Compiler<'_> {
    /// Every type, with a value for every attribute.
    pub(crate) fn types(&mut self) -> Vec<EntityType> {
        let model = self.model;
        for (id, attribute) in &model.attributes {
            if !matches!(attribute.measures, Dimension::Number | Dimension::Time) {
                let at = At {
                    element: id,
                    setting: "measures",
                };
                self.error(at, "An attribute is a number or a time");
            }
        }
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
                        Some(value) => self.alone(id, attribute, value, found.measures),
                        None => Sampler::Constant(0.0),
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

    /// The position of an attribute, and what it measures.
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
        found.map(|(i, (_, attribute))| (i, attribute.measures))
    }

    /// How entities wait at a block: how many, in which order, and how long.
    pub(crate) fn line(
        &mut self,
        id: &str,
        limit: Option<u32>,
        (order, by): (QueueOrder, Option<&str>),
        (patience, to): (Option<&ValueSource>, Option<&str>),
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
        if !self.uses_attributes {
            return;
        }
        for (id, block) in &self.model.blocks {
            if let Settings::Source(source) = &block.settings
                && source.entity_type.is_none()
                && !block.off
            {
                let name = &block.name;
                self.diagnostics.push(Diagnostic::warning(
                    id,
                    format!("Orders from {name} have no type, so their attributes are 0"),
                ));
            }
        }
    }
}
