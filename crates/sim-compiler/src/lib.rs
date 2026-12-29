//! Turns documents into a [`Program`], or explains per element what is wrong.

mod belt;
mod clock_time;
mod costs;
mod data;
mod entities;
mod expand;
mod fleet;
pub mod geometry;
mod hours;
pub mod logic;
mod roads;
pub mod route;
mod states;
mod statistics;
mod steps;
mod storage;
pub mod value;

use clock_time::{date_number, parse_clock_time};
use expand::MOST_BLOCKS;
use fleet::Plan;
use geometry::Place;
use hours::Follows;
use sim_core::engine::grouped;
use sim_core::program::{
    self, Kind, MOST_AT_ONCE, Program, Roads, Sampler, Term, Waiting, Workers,
};
use sim_core::time::SimTime;
use sim_schema::diagnostics::{Diagnostic, Severity};
use sim_schema::layout::LayoutDocument;
use sim_schema::load::{load_layout, load_model};
use sim_schema::model::{Block, Connection, Distance, Logic, ModelDocument, Route, Settings};
use sim_schema::spec::{BlockSpec, spec_of};
use sim_schema::units::{Dimension, Quantity};
use std::collections::{BTreeMap, BTreeSet};
use value::{Names, Wanted};

/// A Source or a Split makes at most this many entities at once, and above the
/// second number it brings a warning.
const MANY_AT_ONCE: u32 = 10_000;

/// Without errors there is a program, possibly with warnings.
#[derive(Clone, Debug, PartialEq)]
pub struct Compiled {
    pub program: Option<Program>,
    pub diagnostics: Vec<Diagnostic>,
}

/// Compiles the text of `model.json` and `layout.json`.
#[must_use]
pub fn compile_text(model: &str, layout: &str) -> Compiled {
    compile_text_up_to(model, layout, MOST_BLOCKS)
}

/// The same for a host that cannot do much with a very large model. `most` is
/// how many objects it may have, with all copies of subsystems.
#[must_use]
pub fn compile_text_up_to(model: &str, layout: &str, most: usize) -> Compiled {
    match (load_model(model), load_layout(layout)) {
        (Ok(model), Ok(layout)) => compile_up_to(&model, &layout, most),
        (model, layout) => Compiled {
            program: None,
            diagnostics: [model.err(), layout.err()]
                .into_iter()
                .flatten()
                .flatten()
                .collect(),
        },
    }
}

#[must_use]
pub fn compile(model: &ModelDocument, layout: &LayoutDocument) -> Compiled {
    compile_up_to(model, layout, MOST_BLOCKS)
}

fn compile_up_to(model: &ModelDocument, layout: &LayoutDocument, most: usize) -> Compiled {
    let too_large = || Compiled {
        program: None,
        diagnostics: vec![Diagnostic::error(None, None, expand::too_large(most))],
    };
    if model.blocks.len() > most {
        return too_large();
    }
    let with_hours;
    let model = if model.schedules.is_empty() && model.arrival_rates.is_empty() {
        model
    } else {
        match hours::among_blocks(model) {
            Ok(model) => with_hours = model,
            Err(problem) => {
                return Compiled {
                    program: None,
                    diagnostics: vec![problem],
                };
            }
        }
        &with_hours
    };
    if expand::is_plain(model, layout) {
        return compile_plain(model, layout, &BTreeMap::new(), Roads::default());
    }
    let expanded = expand::expand(model, layout, most);
    if expanded.is_too_large {
        // Parts are missing, so other problems would mislead.
        return too_large();
    }
    let mut compiled = compile_plain(
        &expanded.model,
        &expanded.layout,
        &expanded.fleets,
        expanded.roads,
    );
    // What is wrong with a copy comes first: other problems often follow from it.
    let mut diagnostics = expanded.diagnostics;
    if !diagnostics.is_empty() {
        compiled.program = None;
        diagnostics.retain(|d| !compiled.diagnostics.contains(d));
    }
    diagnostics.append(&mut compiled.diagnostics);
    Compiled {
        diagnostics,
        ..compiled
    }
}

/// A model without subsystems, and where the vehicles of each Fleet stop.
fn compile_plain(
    model: &ModelDocument,
    layout: &LayoutDocument,
    fleets: &BTreeMap<String, Plan>,
    roads: Roads,
) -> Compiled {
    let (functions, problems) = logic::functions(model);
    let mut compiler = Compiler {
        model,
        functions: &functions,
        layout,
        fleets,
        specs: model
            .blocks
            .iter()
            .map(|(id, block)| (id.as_str(), spec_of(&block.settings)))
            .collect(),
        diagnostics: problems,
        uses_attributes: false,
        names: Names::of(model, functions.words()),
        formulas: Vec::new(),
        also_stops: Vec::new(),
        run: (SimTime(0), SimTime(0)),
    };
    let program = compiler.program(&functions);
    let Compiler {
        diagnostics,
        formulas,
        ..
    } = compiler;
    let program = Program {
        roads,
        words: functions.into_words(),
        formulas,
        ..program
    };
    let failed = diagnostics.iter().any(|d| d.severity == Severity::Error);
    Compiled {
        program: (!failed).then_some(program),
        diagnostics,
    }
}

struct Compiler<'a> {
    model: &'a ModelDocument,
    functions: &'a logic::Functions,
    layout: &'a LayoutDocument,
    fleets: &'a BTreeMap<String, Plan>,
    specs: BTreeMap<&'a str, BlockSpec>,
    diagnostics: Vec<Diagnostic>,
    /// Whether a block asks for an attribute of an entity.
    uses_attributes: bool,
    /// What values of settings can use.
    names: Names<'a>,
    /// See `Program::formulas`.
    formulas: Vec<Vec<Term>>,
    /// See `Program::also_stops`.
    also_stops: Vec<program::Stops>,
    /// When the run starts, and how long it lasts.
    run: (SimTime, SimTime),
}

/// The setting that a value belongs to, for messages.
#[derive(Clone, Copy)]
struct At<'a> {
    element: &'a str,
    setting: &'a str,
}

impl<'a> Compiler<'a> {
    fn error(&mut self, at: At, message: impl Into<String>) {
        let problem = Diagnostic::error(Some(at.element), Some(at.setting), message.into());
        self.diagnostics.push(problem);
    }

    fn program(&mut self, functions: &logic::Functions) -> Program {
        let model = self.model;
        let (start, length) = self.period();
        self.run = (start, length);

        // Pools serve blocks; every other block is a stop on the way of an entity.
        let (pools, blocks): (Vec<_>, Vec<_>) = model
            .blocks
            .iter()
            .partition(|(_, b)| matches!(b.settings, Settings::ResourcePool(_)));
        let positions = |list: &[(&'a String, &'a Block)]| -> BTreeMap<&'a str, u32> {
            let ids = list.iter().map(|(id, _)| id.as_str());
            ids.zip(0..).collect()
        };
        let (pool_at, block_at) = (positions(&pools), positions(&blocks));
        let schedules = &block_at;

        let mut pools: Vec<_> = pools
            .iter()
            .map(|(id, block)| {
                let Settings::ResourcePool(pool) = &block.settings else {
                    unreachable!("selected above")
                };
                self.at_least_one(id, "size", pool.size);
                program::Pool {
                    id: (*id).clone(),
                    size: pool.size,
                    workers: true,
                    schedule: self.follows(
                        id,
                        pool.schedule.as_deref(),
                        Follows::Workers,
                        schedules,
                    ),
                }
            })
            .collect();
        // An area with room for 3 is a pool of 3 places, and so are 3 vehicles.
        let mut pool_at = pool_at;
        for (id, block) in &blocks {
            let size = match &block.settings {
                Settings::ZoneStart(zone) => zone.most,
                Settings::Fleet(fleet) => fleet.size,
                Settings::Storage(storage) => storage::places(storage),
                _ => continue,
            };
            match &block.settings {
                Settings::ZoneStart(_) => self.at_least_one(id, "most", size),
                Settings::Fleet(_) => self.at_least_one(id, "size", size),
                // It looks at each of its numbers.
                _ => {}
            }
            pool_at.insert(id.as_str(), pools.len() as u32);
            pools.push(program::Pool {
                id: (*id).clone(),
                size,
                workers: false,
                schedule: None,
            });
        }
        let mut compiled: Vec<_> = blocks
            .iter()
            .map(|(id, block)| {
                let compiled = self.block(id, block, &pool_at, &block_at);
                let logic = (block.logic.as_ref())
                    .and_then(|it| self.logic(id, block, it, functions, &pool_at));
                program::Block {
                    logic: logic.filter(|_| !block.off),
                    ..compiled
                }
            })
            .collect();

        let mut links = Vec::new();
        let (mut exits, mut entrances) = (Vec::new(), Vec::new());
        for (id, connection) in &model.connections {
            if let Some(link) = self.link(id, connection, &block_at) {
                exits.push((connection.exit_order, links.len()));
                entrances.push((connection.entrance_order, links.len()));
                links.push(link);
            }
        }
        // Links are in the order of their IDs, and their numbers come first.
        exits.sort_unstable();
        for (_, i) in exits {
            compiled[links[i].from as usize].exits.push(i as u32);
        }
        entrances.sort_unstable();
        let mut entered = BTreeSet::new();
        for (_, i) in entrances {
            links[i].entrance = u32::from(!entered.insert(links[i].to));
        }
        self.jumps(&block_at, &mut compiled, &mut links);
        let costs = self.costs(&block_at, &pool_at, &links);
        let (statistics, asked_names) = self.statistics(&block_at, &pool_at, &costs);
        let program = Program {
            start,
            length,
            blocks: compiled,
            links,
            pools,
            attributes: model.attributes.keys().cloned().collect(),
            types: self.types(),
            defaults: self.defaults(),
            variables: self.variables(),
            states: self.states(functions),
            statistics,
            costs,
            asked_names,
            also_stops: std::mem::take(&mut self.also_stops),
            ..Program::default()
        };
        self.check_flow(&program);
        self.check_schedules(&program);
        self.check_fleets(&program);
        self.check_storages(&program);
        self.check_types();
        program
    }

    fn period(&mut self) -> (SimTime, SimTime) {
        const DAY: u64 = 24 * 3600 * 1_000_000_000;
        /// A year, also a leap year.
        const MOST_DAYS: u32 = 366;
        let mut read = |setting: &str, text: &str| {
            parse_clock_time(text).unwrap_or_else(|| {
                self.diagnostics.push(Diagnostic::error(
                    None,
                    Some(setting),
                    format!("\"{text}\" is not a time of day. Write it like 08:00 or 16:30:15"),
                ));
                SimTime(0)
            })
        };
        let start = read("start", &self.model.run.start);
        let stop = read("stop", &self.model.run.stop);
        let run = &self.model.run;
        let mut error = |setting: &str, message: String| {
            let error = Diagnostic::error(None, Some(setting), message);
            self.diagnostics.push(error);
        };
        if let Some(date) = &run.date
            && date_number(date).is_none()
        {
            let message = format!("\"{date}\" is not a date. Write it like 2026-01-05");
            error("date", message);
        }
        let next_day = if stop > start { 1 } else { 2 };
        let day = match run.days {
            Some(days) if !(1..=MOST_DAYS).contains(&days) => {
                error("days", format!("A run has 1 to {MOST_DAYS} days"));
                next_day
            }
            Some(1) if stop <= start => {
                let message = "On day 1, the stop time must be after the start time";
                error("stop", message.to_owned());
                next_day
            }
            days => days.unwrap_or(next_day),
        };
        let midnight = u64::from(day - 1) * DAY;
        (start, SimTime(midnight + stop.0 - start.0))
    }

    fn block(
        &mut self,
        id: &str,
        block: &Block,
        pools: &BTreeMap<&str, u32>,
        blocks: &BTreeMap<&str, u32>,
    ) -> program::Block {
        // Settings of a block that is off still have to be right, so that turning
        // it on again never brings a surprise.
        let (kind, route) = match &block.settings {
            Settings::Source(s) => {
                let at_a_time = self.number_at_once(id, "atATime", &s.at_a_time);
                if let Some(count) = s.stop_after {
                    self.at_least_one(id, "stopAfter", count);
                }
                if !(0.0..=100.0).contains(&s.rush_share) {
                    let at = At {
                        element: id,
                        setting: "rushShare",
                    };
                    self.error(at, "A share is a percentage from 0 to 100");
                }
                let schedule = self.follows(id, s.schedule.as_deref(), Follows::Rate, blocks);
                let mut every = self.alone(id, "every", &s.every, Dimension::Time);
                let list = (s.table.as_deref()).and_then(|it| self.arrivals(id, it));
                if schedule.is_some() {
                    // The schedule says how many, and chance says when.
                    every = Sampler::Exponential { mean: 1.0 };
                } else {
                    let message = "Time between arrivals must be more than 0";
                    self.above_0(id, "every", &s.every, message);
                }
                let source = program::Source {
                    every,
                    at_a_time,
                    rush_share: s.rush_share / 100.0,
                    start_after: self.quantity(id, "startAfter", s.start_after, Dimension::Time),
                    stop_after: s.stop_after,
                    of: s
                        .entity_type
                        .as_deref()
                        .and_then(|it| self.entity_type(id, it)),
                    schedule,
                    list,
                };
                (Kind::Source(source), s.route)
            }
            Settings::Queue(q) => {
                let order = (q.order, q.order_by.as_deref());
                let patience = (q.patience.as_ref(), q.gives_up_to.as_deref());
                let waiting = self.line(id, q.max_waiting, order, patience, blocks);
                (Kind::Queue(waiting), q.route)
            }
            Settings::Delay(d) => {
                if let Some(count) = d.at_once {
                    self.at_least_one(id, "atOnce", count);
                }
                let order = (d.order, d.order_by.as_deref());
                let patience = (d.patience.as_ref(), d.gives_up_to.as_deref());
                let kind = Kind::Delay {
                    waiting: self.line(id, d.max_waiting, order, patience, blocks),
                    time: self.sampler(id, "time", &d.time),
                    at_once: d.at_once,
                };
                (kind, d.route)
            }
            Settings::Service(s) => {
                let workers = match &s.pool {
                    None => {
                        self.at_least_one(id, "workers", s.workers);
                        Workers::Own(s.workers)
                    }
                    Some(pool) => {
                        self.at_least_one(id, "perOrder", s.per_order);
                        self.pool(id, pool, s.per_order, pools)
                            .map_or(Workers::Own(1), |pool| Workers::FromPool {
                                pool,
                                per_entity: s.per_order,
                            })
                    }
                };
                let order = (s.order, s.order_by.as_deref());
                let patience = (s.patience.as_ref(), s.gives_up_to.as_deref());
                let kind = Kind::Service {
                    waiting: self.line(id, s.max_waiting, order, patience, blocks),
                    time: self.sampler(id, "time", &s.time),
                    setup: self.quantity(id, "setup", s.setup, Dimension::Time),
                    workers,
                    max_finished: s.max_finished,
                    parts: 0,
                    rules: self.rules(id, s, blocks),
                };
                (kind, s.route)
            }
            Settings::Sink(_) => (Kind::Sink, Route::default()),
            Settings::Schedule(s) => (Kind::Schedule(self.times(id, s)), Route::default()),
            Settings::Downtime(d) => (self.downtime(id, d, pools, blocks), Route::default()),
            Settings::Fleet(f) => (self.fleet(id, f, pools[id]), Route::default()),
            Settings::Storage(s) => (self.storage(id, s, pools[id]), Route::default()),
            Settings::Store(s) => (self.store(id, s, blocks), Route::default()),
            Settings::Retrieve(s) => (self.retrieve(id, s, blocks), s.route),
            Settings::WayIn(s) | Settings::WayOut(s) => (Kind::PassThrough, s.route),
            Settings::Subsystem(_) => unreachable!("they are expanded before"),
            Settings::ResourcePool(_) => unreachable!("pools are compiled on their own"),
            _ => self.step(id, &block.settings, pools, blocks),
        };
        program::Block {
            id: id.to_owned(),
            logic: None,
            // Orders would have nowhere to go from a Sink or a Store.
            kind: if block.off && !matches!(block.settings, Settings::Sink(_) | Settings::Store(_))
            {
                Kind::PassThrough
            } else {
                kind
            },
            exits: Vec::new(),
            route: match route {
                Route::ShortestQueue => program::Route::ShortestQueue,
                Route::TakeTurns => program::Route::TakeTurns,
                Route::FirstWithSpace => program::Route::FirstWithSpace,
            },
        }
    }

    fn logic(
        &mut self,
        id: &str,
        block: &Block,
        logic: &Logic,
        functions: &logic::Functions,
        pools: &BTreeMap<&str, u32>,
    ) -> Option<program::Logic> {
        let find = |id: &str| {
            let Settings::ResourcePool(pool) = &self.model.blocks.get(id)?.settings else {
                return None;
            };
            Some((*pools.get(id)?, self.most(pool)))
        };
        let context = logic::Context::new(self.model, id, block, functions, &find);
        let (logic, problems) = logic::compile(&context, id, logic);
        self.diagnostics.extend(problems);
        logic
    }

    fn pool(
        &mut self,
        id: &str,
        pool: &str,
        need: u32,
        pools: &BTreeMap<&str, u32>,
    ) -> Option<u32> {
        let at = At {
            element: id,
            setting: "pool",
        };
        let is_repair = self.specs[id].kind == "downtime";
        let block = self.other(at, Some(pool), "resourcePool", "Resource pool")?;
        if block.off {
            self.error(at, format!("{} is turned off", block.name));
        }
        if let Settings::ResourcePool(found) = &block.settings
            && need > self.most(found)
        {
            let setting = if is_repair { "crew" } else { "perOrder" };
            let at = At { setting, ..at };
            let (size, name) = (self.most(found), &block.name);
            self.error(
                at,
                format!("It needs {need} units at once, but {name} never has more than {size}"),
            );
        }
        pools.get(pool).copied()
    }

    fn link(
        &mut self,
        id: &'a str,
        connection: &Connection,
        blocks: &BTreeMap<&str, u32>,
    ) -> Option<program::Link> {
        let mut end = |setting: &str, block: &str, leaves: bool| {
            let at = At {
                element: id,
                setting,
            };
            let Some(spec) = self.specs.get(block) else {
                self.error(at, "The object at this end of the link no longer exists");
                return None;
            };
            let (name, allowed) = (spec.name, if leaves { spec.has_out } else { spec.has_in });
            // A door has two sides, one on each floor.
            let is_way = matches!(spec.kind, "wayIn" | "wayOut");
            if !allowed && !is_way {
                let direction = if leaves { "start at" } else { "end at" };
                self.error(at, format!("A link cannot {direction} a {name}"));
                return None;
            }
            blocks.get(block).copied()
        };
        let from = end("from", &connection.from, true);
        let to = end("to", &connection.to, false);

        let length = match connection.distance {
            Distance::Typed { length } => self.quantity(id, "distance", length, Dimension::Length),
            Distance::Drawn => self.measure(id, connection),
        };
        let (ride, loaded) = self.ride(id, connection, blocks).unzip();
        let own = self.quantity(id, "speed", connection.speed, Dimension::Speed);
        let speed = loaded.unwrap_or(own);
        if speed <= 0.0 {
            let at = At {
                element: id,
                setting: "speed",
            };
            self.error(at, "Speed must be more than 0");
            return None;
        }
        if let Some(count) = connection.max_moving {
            self.at_least_one(id, "maxMoving", count);
        }
        let Some(travel) = SimTime::from_seconds(length / speed) else {
            let at = At {
                element: id,
                setting: "distance",
            };
            self.error(at, "This distance takes too long to travel");
            return None;
        };
        let (belt, travel) = match self.belt(id, connection, length, speed) {
            Some((belt, travel)) => (Some(belt), travel),
            None => (None, travel),
        };
        if belt.is_some() && connection.moved_by.is_some() {
            let at = At {
                element: id,
                setting: "movedBy",
            };
            self.error(at, "A Fleet cannot carry entities over a conveyor");
        }
        Some(program::Link {
            id: id.to_owned(),
            from: from?,
            to: to?,
            length,
            travel,
            // Vehicles or room are the limit, if there are any.
            max_moving: (connection.max_moving).filter(|_| ride.is_none() && belt.is_none()),
            entrance: 0,
            ride,
            belt,
        })
    }

    fn measure(&mut self, id: &str, connection: &Connection) -> f64 {
        let place = |block: &str| {
            let layout = self.layout.blocks.get(block)?;
            Some(Place::new(layout, self.specs.get(block)?.footprint))
        };
        let (Some(from), Some(to)) = (place(&connection.from), place(&connection.to)) else {
            // A missing block is reported already.
            if [&connection.from, &connection.to]
                .iter()
                .all(|b| self.specs.contains_key(b.as_str()))
            {
                let at = At {
                    element: id,
                    setting: "distance",
                };
                self.error(
                    at,
                    "Its length cannot be measured, because an object at one end has no place on the floor",
                );
            }
            return 0.0;
        };
        let drawing = self.layout.connections.get(id).cloned();
        geometry::length(&geometry::line(from, to, &drawing.unwrap_or_default()))
    }

    /// A time, which may depend on the entity.
    fn sampler(&mut self, element: &str, setting: &str, text: &str) -> Sampler {
        self.value(element, setting, text, Dimension::Time, true)
    }

    /// A value that does not depend on the entity.
    fn alone(&mut self, element: &str, setting: &str, text: &str, dimension: Dimension) -> Sampler {
        self.value(element, setting, text, dimension, false)
    }

    fn value(
        &mut self,
        element: &str,
        setting: &str,
        text: &str,
        dimension: Dimension,
        asks_order: bool,
    ) -> Sampler {
        let wanted = Wanted {
            dimension,
            asks_order,
        };
        let terms = value::read(text, &self.names, wanted).unwrap_or_else(|message| {
            self.error(At { element, setting }, message);
            // Something that no other check minds.
            vec![Term::Number(1.0)]
        });
        self.uses_attributes |= terms.iter().any(|it| matches!(it, Term::Attribute(_)));
        value::sampler(&terms).unwrap_or_else(|| {
            self.formulas.push(terms);
            Sampler::Formula(self.formulas.len() as u32 - 1)
        })
    }

    /// Times between events must not all be 0, or a run would never go on.
    fn above_0(&mut self, element: &str, setting: &str, text: &str, message: &str) {
        let wanted = Wanted {
            dimension: Dimension::Time,
            asks_order: false,
        };
        let terms = value::read(text, &self.names, wanted).unwrap_or_default();
        let all = (!terms.is_empty()).then(|| value::samples(&terms, self.names.known(), 1000));
        if all
            .flatten()
            .is_some_and(|it| it.iter().all(|&it| it == 0.0))
        {
            self.error(At { element, setting }, message);
        }
    }

    /// How many entities come together, which nothing can interrupt.
    fn number_at_once(&mut self, element: &str, setting: &str, text: &str) -> Sampler {
        let wanted = Wanted {
            dimension: Dimension::Number,
            asks_order: false,
        };
        if let Ok(terms) = value::read(text, &self.names, wanted) {
            if let Err(message) = value::check_count(&terms, self.names.known()) {
                self.error(At { element, setting }, message);
            } else if let Some(all) = value::samples(&terms, self.names.known(), 1000) {
                let most = all.into_iter().fold(1.0, f64::max);
                self.entities_at_once(element, setting, most.round() as u32);
            }
        }
        self.alone(element, setting, text, Dimension::Number)
    }

    /// Converts to seconds, metres or metres per second. Never negative.
    fn quantity(&mut self, element: &str, setting: &str, q: Quantity, wanted: Dimension) -> f64 {
        let at = At { element, setting };
        if q.unit.dimension() != wanted {
            self.error(at, format!("This needs {}", wanted.description()));
            return 0.0;
        }
        let value = q.in_base_units();
        // JSON has no infinity, but a large number of days can still overflow.
        if !(0.0..1e10).contains(&value) {
            self.error(at, "This must be 0 or more, and not extremely large");
            return 0.0;
        }
        value
    }

    fn at_least_one(&mut self, element: &str, setting: &str, count: u32) {
        if count == 0 {
            self.error(At { element, setting }, "This must be at least 1");
        }
    }

    /// For what makes this many entities in one moment, which nothing can
    /// interrupt.
    fn entities_at_once(&mut self, element: &str, setting: &str, count: u32) {
        self.at_least_one(element, setting, count);
        let at = At { element, setting };
        if count > MOST_AT_ONCE {
            let most = grouped(MOST_AT_ONCE.into());
            self.error(at, format!("This can be at most {most}"));
        } else if count > MANY_AT_ONCE {
            let name = &self.model.blocks[element].name;
            let count = grouped(count.into());
            let mut warning = Diagnostic::warning(
                element,
                format!("{name} makes {count} entities at once, which can be slow"),
            );
            warning.setting = Some(setting.to_owned());
            self.diagnostics.push(warning);
        }
    }

    /// Every entity needs a way in and a way out.
    fn check_flow(&mut self, program: &Program) {
        let sources =
            |b: &program::Block| matches!(b.kind, Kind::Source(_)) || storage::begins(b, program);
        if !program.blocks.iter().any(sources) {
            let message = "Nothing arrives in this model. Add a Source";
            self.diagnostics
                .push(Diagnostic::error(None, None, message.to_owned()));
        }
        let mut reached: BTreeSet<usize> = BTreeSet::new();
        let mut next: Vec<usize> = (0..program.blocks.len())
            .filter(|&i| sources(&program.blocks[i]))
            .collect();
        while let Some(block) = next.pop() {
            if reached.insert(block) {
                let exits = &program.blocks[block].exits;
                next.extend(exits.iter().map(|&l| program.links[l as usize].to as usize));
                let patience = program.blocks[block].kind.waiting().patience;
                next.extend(patience.and_then(|p| p.to).map(|to| to as usize));
                next.extend(storage::comes_out(block, program));
            }
        }
        for (i, block) in program.blocks.iter().enumerate() {
            self.check_pairs(i, program);
            let document = &self.model.blocks[&block.id];
            let name = &document.name;
            let spec = &self.specs[block.id.as_str()];
            // For a door, the link is missing on the floor outside.
            let is_way = matches!(spec.kind, "wayIn" | "wayOut");
            let door = block.id.rsplit_once('/').map(|(copy, _)| copy);
            let element = door.filter(|_| is_way).unwrap_or(&block.id);
            if !reached.contains(&i) {
                // Others follow it, or it stops them. No entity goes there.
                let is_aside = !spec.has_in && !spec.has_out;
                if !document.off && !is_aside {
                    let message = if matches!(document.settings, Settings::Enter(_)) {
                        format!("No entities come out at {name}. Choose it in an Exit")
                    } else {
                        format!("No entities reach {name}. Link it to the objects before it")
                    };
                    self.diagnostics.push(Diagnostic::warning(element, message));
                }
            } else if block.exits.is_empty() && (spec.has_out || is_way) {
                let message = format!("Entities cannot leave {name}. Link it to the next object");
                self.diagnostics
                    .push(Diagnostic::error(Some(element), None, message));
            }
        }
    }
}

/// Without anything that depends on entities.
fn first_come(limit: Option<u32>) -> Waiting {
    Waiting {
        limit,
        ..Waiting::default()
    }
}
