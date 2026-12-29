//! Storages, and the objects that fill and empty them.

use crate::{At, Compiler, grouped};
use sim_core::program::{self, Kind, Machines, Program, Step};
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{
    GoesOn, Lifts, NextJob, PutAt, Retrieve, Sides, Storage, Store, StoredBy, TakeFirst, TakesOut,
    Wants,
};
use sim_schema::units::{Dimension, Quantity};
use std::collections::BTreeMap;

/// The studio draws what is in them.
const MOST_PLACES: u32 = 20_000;
/// The engine looks at all of them for each job.
const MOST_MACHINES: u32 = 100;

/// Never so many that they do not fit into a number.
pub fn places(storage: &Storage) -> u32 {
    let sides = sides(storage);
    let places = sides.saturating_mul(storage.bays);
    places.saturating_mul(storage.levels)
}

fn sides(storage: &Storage) -> u32 {
    match storage.sides {
        Sides::One => 1,
        Sides::Both => 2,
    }
}

impl Compiler<'_> {
    pub(crate) fn storage(&mut self, id: &str, storage: &Storage, pool: u32) -> Kind {
        for (setting, count) in [("bays", storage.bays), ("levels", storage.levels)] {
            self.at_least_one(id, setting, count);
        }
        let places = places(storage);
        if places > MOST_PLACES {
            let (most, places) = (grouped(MOST_PLACES.into()), grouped(places.into()));
            let message =
                format!("A Storage can have at most {most} places, and this has {places}");
            self.wrong(id, "bays", message);
        }
        if storage.stock > places {
            let message = format!("Only {} fit into its places", grouped(places.into()));
            self.wrong(id, "stock", message);
        }
        let width = self.above_zero(id, "placeWidth", storage.place_width, Dimension::Length);
        let height = self.above_zero(id, "levelHeight", storage.level_height, Dimension::Length);
        let stock_type = storage.stock_type.as_deref();
        let stock_of = stock_type.and_then(|of| self.type_in(id, "stockType", of));

        // Checked in any case, as for an object that is turned off.
        let across = self.above_zero(id, "speed", storage.speed, Dimension::Speed);
        let up = self.above_zero(id, "liftSpeed", storage.lift_speed, Dimension::Speed);
        let handling = self.sampler(id, "handling", &storage.handling);
        self.at_least_one(id, "machines", storage.machines);
        if storage.machines > MOST_MACHINES {
            let message = format!("A Storage can have at most {MOST_MACHINES} machines");
            self.wrong(id, "machines", message);
        }
        let machines = Machines {
            count: storage.machines,
            across,
            up,
            lifts_while_moving: storage.lifts == Lifts::Moving,
            handling,
            next: match storage.next {
                NextJob::Oldest => program::NextJob::Oldest,
                NextJob::FetchFirst => program::NextJob::FetchFirst,
                NextJob::TakeTurns => program::NextJob::TakeTurns,
            },
        };
        Kind::Storage(program::Storage {
            pool,
            sides: sides(storage),
            bays: storage.bays,
            levels: storage.levels,
            width,
            height,
            put: match storage.put {
                PutAt::Nearest => program::PutAt::Nearest,
                PutAt::Random => program::PutAt::Random,
            },
            take: match storage.take {
                TakeFirst::Oldest => program::TakeFirst::Oldest,
                TakeFirst::Newest => program::TakeFirst::Newest,
                TakeFirst::Nearest => program::TakeFirst::Nearest,
            },
            stock: storage.stock,
            stock_of,
            machines: (storage.moved_by == StoredBy::Machines).then_some(machines),
        })
    }

    pub(crate) fn above_zero(
        &mut self,
        id: &str,
        setting: &str,
        value: Quantity,
        wanted: Dimension,
    ) -> f64 {
        let before = self.diagnostics.len();
        let value = self.quantity(id, setting, value, wanted);
        if value <= 0.0 && self.diagnostics.len() == before {
            self.wrong(id, setting, "This must be more than 0");
        }
        value
    }

    pub(crate) fn store(&mut self, id: &str, store: &Store, blocks: &BTreeMap<&str, u32>) -> Kind {
        let order = (store.order, store.order_by.as_deref());
        let patience = (store.patience.as_ref(), store.gives_up_to.as_deref());
        self.waits_for_one(id, store.max_waiting);
        Kind::Step {
            waiting: self.line(id, store.max_waiting, order, patience, blocks),
            step: Step::Store {
                storage: self.storage_of(id, store.storage.as_deref(), blocks),
            },
        }
    }

    pub(crate) fn retrieve(
        &mut self,
        id: &str,
        retrieve: &Retrieve,
        blocks: &BTreeMap<&str, u32>,
    ) -> Kind {
        let by_itself = retrieve.when == TakesOut::ByItself;
        let wants = match retrieve.wants {
            Wants::Any => program::Wants::Any,
            Wants::SameType => {
                if by_itself {
                    let message = "Without an order that asks, there is no type of its own. Choose a certain type or any";
                    self.wrong(id, "wants", message);
                }
                program::Wants::SameType
            }
            Wants::Type => {
                let of = match &retrieve.entity_type {
                    Some(of) => self.entity_type(id, of),
                    None => {
                        self.wrong(id, "entityType", "Choose a type of orders");
                        None
                    }
                };
                program::Wants::Type(of.unwrap_or(0))
            }
        };
        match retrieve.max_finished {
            Some(most) => self.at_least_one(id, "maxFinished", most),
            None if by_itself => {
                let message = "Without a limit, it would take out everything at once";
                self.wrong(id, "maxFinished", message);
            }
            None => {}
        }
        let order = (retrieve.order, retrieve.order_by.as_deref());
        let patience = (retrieve.patience.as_ref(), retrieve.gives_up_to.as_deref());
        self.waits_for_one(id, retrieve.max_waiting);
        Kind::Step {
            waiting: self.line(id, retrieve.max_waiting, order, patience, blocks),
            step: Step::Retrieve(program::Retrieve {
                storage: self.storage_of(id, retrieve.storage.as_deref(), blocks),
                wants,
                by_itself,
                gives_stored: retrieve.goes_on == GoesOn::Stored,
                max_finished: retrieve.max_finished,
            }),
        }
    }

    /// Nobody can ask without waiting, not even for a moment.
    fn waits_for_one(&mut self, id: &str, limit: Option<u32>) {
        if let Some(limit) = limit {
            self.at_least_one(id, "maxWaiting", limit);
        }
    }

    fn storage_of(&mut self, id: &str, named: Option<&str>, blocks: &BTreeMap<&str, u32>) -> u32 {
        let at = At {
            element: id,
            setting: "storage",
        };
        let Some(named) = named else {
            self.error(at, "Choose the Storage that this belongs to");
            return 0;
        };
        if let Some(block) = self.other(at, Some(named), "storage", "Storage")
            && block.off
        {
            self.error(at, format!("{} is turned off", block.name));
        }
        blocks.get(named).copied().unwrap_or(0)
    }

    /// Those that nobody fills or empties are probably forgotten.
    pub(crate) fn check_storages(&mut self, program: &Program) {
        for (i, block) in (0..).zip(&program.blocks) {
            let name = &self.model.blocks[&block.id].name;
            if let Kind::Step {
                step: Step::Retrieve(retrieve),
                ..
            } = &block.kind
                && retrieve.by_itself
                && program.links.iter().any(|link| link.to == i)
            {
                let message = format!(
                    "{name} takes out by itself, so nothing can come in. Remove the link, or let orders ask"
                );
                let id = Some(block.id.as_str());
                self.diagnostics
                    .push(Diagnostic::error(id, Some("when"), message));
            }
            let Kind::Storage(storage) = &block.kind else {
                continue;
            };
            let uses = |is_it: fn(&Step) -> Option<u32>| {
                program.blocks.iter().any(|other| match &other.kind {
                    Kind::Step { step, .. } => is_it(step) == Some(i),
                    _ => false,
                })
            };
            let fills = storage.stock > 0
                || uses(|step| match step {
                    Step::Store { storage } => Some(*storage),
                    _ => None,
                });
            let empties = uses(|step| match step {
                Step::Retrieve(it) => Some(it.storage),
                _ => None,
            });
            let message = match (fills, empties) {
                (true, true) => continue,
                (false, false) => {
                    format!("{name} is not used. Choose it in a Store and a Retrieve")
                }
                (false, true) => format!("Nothing comes into {name}. Choose it in a Store"),
                (true, false) => format!("Nothing leaves {name}. Choose it in a Retrieve"),
            };
            self.diagnostics
                .push(Diagnostic::warning(&block.id, message));
        }
    }
}

fn storage_at(program: &Program, at: u32) -> Option<&program::Storage> {
    match program.blocks.get(at as usize).map(|block| &block.kind) {
        Some(Kind::Storage(storage)) => Some(storage),
        _ => None,
    }
}

/// Whether orders come out of a block from the start, because its Storage is
/// not empty.
pub fn begins(block: &program::Block, program: &Program) -> bool {
    let Kind::Step {
        step: Step::Retrieve(it),
        ..
    } = &block.kind
    else {
        return false;
    };
    it.by_itself && storage_at(program, it.storage).is_some_and(|storage| storage.stock > 0)
}

/// The blocks that by themselves take out what this one puts away.
pub fn comes_out(block: usize, program: &Program) -> impl Iterator<Item = usize> {
    let storage = match program.blocks[block].kind {
        Kind::Step {
            step: Step::Store { storage },
            ..
        } => Some(storage),
        _ => None,
    };
    let all = program.blocks.iter().enumerate();
    all.filter(move |(_, other)| {
        matches!(&other.kind, Kind::Step { step: Step::Retrieve(it), .. }
            if it.by_itself && Some(it.storage) == storage)
    })
    .map(|(i, _)| i)
}
