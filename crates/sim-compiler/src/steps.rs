//! Objects that take no time by themselves, and Assemble.

use crate::hours::Follows;
use crate::{At, Compiler, first_come};
use sim_core::program::{self, Choice, Kind, Program, Rules, Step, Waiting, Workers};
use sim_core::time::SimTime;
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{Block, Route, SelectRule, Settings};
use sim_schema::units::{Dimension, Quantity};
use std::collections::BTreeMap;

impl<'a> Compiler<'a> {
    #[allow(clippy::too_many_lines, reason = "one short case for each object")]
    pub(crate) fn step(
        &mut self,
        id: &str,
        settings: &Settings,
        pools: &BTreeMap<&str, u32>,
        blocks: &BTreeMap<&str, u32>,
    ) -> (Kind, Route) {
        let any = Waiting::default();
        // Nothing can pass where no order may wait, not even for a moment.
        let (max_waiting, step, route) = match settings {
            Settings::Select(s) => {
                let (choice, route) = match s.rule {
                    SelectRule::Rush => (Choice::RushFirst, Route::default()),
                    SelectRule::Chance => {
                        if !(0.0..=100.0).contains(&s.share) {
                            self.wrong(id, "share", "A share is a percentage from 0 to 100");
                        }
                        let share = s.share / 100.0;
                        (Choice::Chance { share }, Route::default())
                    }
                    SelectRule::Type => {
                        let of = match &s.entity_type {
                            Some(it) => self.entity_type(id, it),
                            None => {
                                self.wrong(id, "entityType", "Choose a type of orders");
                                None
                            }
                        };
                        let of = of.unwrap_or(0);
                        (Choice::Type { of }, Route::default())
                    }
                    SelectRule::Attribute => {
                        let at = At {
                            element: id,
                            setting: "attribute",
                        };
                        let found = self.attribute(at, s.attribute.as_deref());
                        let (attribute, measures) =
                            found.unwrap_or((0, s.at_least.unit.dimension()));
                        let value = self.quantity(id, "atLeast", s.at_least, measures);
                        (Choice::AtLeast { attribute, value }, Route::default())
                    }
                    SelectRule::State => {
                        let state = self.state(id, "state", s.state.as_deref());
                        (Choice::State { state }, Route::default())
                    }
                    SelectRule::ShortestQueue => (Choice::Route, Route::ShortestQueue),
                    SelectRule::TakeTurns => (Choice::Route, Route::TakeTurns),
                    SelectRule::FirstWithSpace => (Choice::Route, Route::FirstWithSpace),
                };
                (first_come(s.max_waiting), Step::Select(choice), route)
            }
            Settings::Hold(s) => {
                self.at_least_one(id, "releaseAt", s.release_at);
                let release_at = s.release_at;
                (any, Step::Hold { release_at }, s.route)
            }
            Settings::Gate(s) => {
                let every = self.span(id, "every", s.every);
                let open = self.span(id, "open", s.open);
                let step = match self.follows(id, s.schedule.as_deref(), Follows::Hours, blocks) {
                    Some(schedule) => Step::OpenWhile { schedule },
                    None => Step::Gate { every, open },
                };
                (first_come(s.max_waiting), step, s.route)
            }
            Settings::Exit(_) => return (Kind::PassThrough, Route::default()),
            Settings::Enter(s) => return (Kind::PassThrough, s.route),
            Settings::Batch(s) => {
                self.at_least_one(id, "size", s.size);
                (any, Step::Batch { size: s.size }, s.route)
            }
            Settings::Unbatch(s) => (first_come(s.max_waiting), Step::Unbatch, s.route),
            Settings::Split(s) => {
                self.entities_at_once(id, "copies", s.copies);
                let copies = s.copies;
                (
                    first_come(s.max_waiting),
                    Step::Split { copies },
                    Route::default(),
                )
            }
            Settings::Combine(s) => (any, Step::Combine, s.route),
            Settings::Match(_) => (any, Step::Match, Route::default()),
            Settings::Assemble(s) => {
                self.at_least_one(id, "parts", s.parts);
                self.at_least_one(id, "workers", s.workers);
                let kind = Kind::Service {
                    waiting: any,
                    time: self.sampler(id, "time", &s.time),
                    setup: 0.0,
                    workers: Workers::Own(s.workers),
                    max_finished: s.max_finished,
                    parts: s.parts,
                    rules: Rules::default(),
                };
                return (kind, s.route);
            }
            Settings::PickUp(s) => {
                self.at_least_one(id, "most", s.most);
                (any, Step::PickUp { most: s.most }, s.route)
            }
            Settings::DropOff(s) => (first_come(s.max_waiting), Step::DropOff, Route::default()),
            Settings::Seize(s) => {
                self.at_least_one(id, "perOrder", s.per_order);
                let pool = match &s.pool {
                    Some(pool) => self.pool(id, pool, s.per_order, pools),
                    None => {
                        self.wrong(id, "pool", "Choose the Resource pool to take workers from");
                        None
                    }
                };
                let step = Step::Seize {
                    pool: pool.unwrap_or(0),
                    each: s.per_order,
                };
                let order = (s.order, s.order_by.as_deref());
                let patience = (s.patience.as_ref(), s.gives_up_to.as_deref());
                let waiting = self.line(id, s.max_waiting, order, patience, blocks);
                (waiting, step, s.route)
            }
            Settings::Release(s) => {
                let pool = self.named(id, "pool", s.pool.as_deref(), "resourcePool", pools);
                (any, Step::Release { pool }, s.route)
            }
            Settings::StartTimer(s) => (any, Step::StartTimer, s.route),
            Settings::StopTimer(s) => {
                let start = self.named(id, "start", s.start.as_deref(), "startTimer", blocks);
                (any, Step::StopTimer { start }, s.route)
            }
            Settings::ZoneStart(s) => {
                let pool = pools[id];
                (
                    first_come(s.max_waiting),
                    Step::Seize { pool, each: 1 },
                    s.route,
                )
            }
            Settings::ZoneEnd(s) => {
                let pool = self.named(id, "start", s.start.as_deref(), "zoneStart", pools);
                (any, Step::Release { pool }, s.route)
            }
            Settings::Source(_)
            | Settings::Queue(_)
            | Settings::Service(_)
            | Settings::Delay(_)
            | Settings::ResourcePool(_)
            | Settings::Fleet(_)
            | Settings::Storage(_)
            | Settings::Store(_)
            | Settings::Retrieve(_)
            | Settings::Schedule(_)
            | Settings::Downtime(_)
            | Settings::Sink(_)
            | Settings::Subsystem(_)
            | Settings::WayIn(_)
            | Settings::WayOut(_) => unreachable!("compiled by the caller"),
        };
        if let Some(limit) = max_waiting.limit {
            self.at_least_one(id, "maxWaiting", limit);
        }
        let kind = Kind::Step {
            waiting: max_waiting,
            step,
        };
        (kind, route)
    }

    pub(crate) fn wrong(&mut self, element: &str, setting: &str, message: impl Into<String>) {
        self.error(At { element, setting }, message);
    }

    /// The object that a setting names, if it is of the right kind.
    pub(crate) fn other(
        &mut self,
        at: At,
        named: Option<&str>,
        kind: &str,
        name: &str,
    ) -> Option<&'a Block> {
        let model = self.model;
        let found = named.and_then(|id| Some((self.specs.get(id)?.kind, &model.blocks[id])));
        let message = match (named, found) {
            (_, Some((found, block))) if found == kind => return Some(block),
            (None, _) => format!("Choose the {name} that this belongs to"),
            (_, Some(_)) => format!("This must be a {name}"),
            (_, None) => format!("The {name} that it uses no longer exists"),
        };
        self.error(at, message);
        None
    }

    /// The position of the object that a setting names. 0 after an error.
    pub(crate) fn named(
        &mut self,
        element: &str,
        setting: &str,
        named: Option<&str>,
        kind: &str,
        positions: &BTreeMap<&str, u32>,
    ) -> u32 {
        let name = match kind {
            "resourcePool" => "Resource pool",
            "startTimer" => "Start timer",
            "zoneStart" => "Zone start",
            "schedule" => "Schedule",
            "storage" => "Storage",
            _ => "Enter",
        };
        let found = self.other(At { element, setting }, named, kind, name);
        let at = found.and(named).and_then(|id| positions.get(id));
        at.copied().unwrap_or(0)
    }

    fn span(&mut self, id: &str, setting: &str, quantity: Quantity) -> SimTime {
        let seconds = self.quantity(id, setting, quantity, Dimension::Time);
        let time = SimTime::from_seconds(seconds).unwrap_or(SimTime(0));
        if time == SimTime(0) {
            self.wrong(id, setting, "This must be more than 0");
            return SimTime(1);
        }
        time
    }

    /// An Exit has a link that takes no time to its Enter.
    pub(crate) fn jumps(
        &mut self,
        at: &BTreeMap<&str, u32>,
        blocks: &mut [program::Block],
        links: &mut Vec<program::Link>,
    ) {
        let model = self.model;
        for (id, block) in &model.blocks {
            let Settings::Exit(exit) = &block.settings else {
                continue;
            };
            let from = at[id.as_str()];
            let all = self.members(id, "to", exit.to.as_deref());
            if all.len() > 1 {
                blocks[from as usize].route = program::Route::ShortestQueue;
            }
            for (i, to) in all.into_iter().enumerate() {
                let to = self.named(id, "to", to, "enter", at);
                blocks[from as usize].exits.push(links.len() as u32);
                links.push(program::Link {
                    id: match i {
                        0 => format!("{id} jump"),
                        _ => format!("{id} jump {}", i + 1),
                    },
                    from,
                    to,
                    length: 0.0,
                    travel: SimTime(0),
                    max_moving: None,
                    entrance: 0,
                    ride: None,
                    belt: None,
                });
            }
        }
    }

    /// The objects of a group, or the one object that a setting names.
    pub(crate) fn members<'b>(
        &mut self,
        element: &str,
        setting: &str,
        named: Option<&'b str>,
    ) -> Vec<Option<&'b str>>
    where
        'a: 'b,
    {
        let model = self.model;
        let Some(group) = named.and_then(|id| model.groups.get(id)) else {
            return vec![named];
        };
        if group.items.is_empty() {
            self.wrong(
                element,
                setting,
                format!("The group {} is empty", group.name),
            );
        }
        group.items.iter().map(|it| Some(it.as_str())).collect()
    }

    /// Those that put two kinds of orders together need two links.
    pub(crate) fn check_pairs(&mut self, i: usize, program: &Program) {
        let block = &program.blocks[i];
        let Some(second) = self.specs[block.id.as_str()].second_in else {
            return;
        };
        let into = program.links.iter().filter(|l| l.to as usize == i).count();
        let document = &self.model.blocks[&block.id];
        // With one link, the message that nothing reaches it says enough for 0.
        if into == 1 && !document.off {
            let (name, second) = (&document.name, second.to_lowercase());
            let message = format!("{name} needs a second link in, for the {second}");
            self.diagnostics
                .push(Diagnostic::error(Some(&block.id), None, message));
        }
    }
}
