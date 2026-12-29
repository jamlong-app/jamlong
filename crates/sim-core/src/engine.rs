//! Runs a [`Program`].
//!
//! Entities move by offer and accept (`docs/ARCHITECTURE.md` section 4). A block
//! that has no space refuses; it remembers who asked, and lets them try again in
//! that order when space appears. Two rules keep this free of lost wake-ups:
//!
//! - After any change to a block, `settle` repeats until nothing more can move.
//! - Whoever is refused is always on the list of the block that refused.

use crate::clock::{Clock, Event};
use crate::program::{
    Block, Choice, Hook, Kind, Link, MOST_AT_ONCE, Order, Program, Route, Rules, Step, Workers,
};
use crate::random::{Stream, StreamKey};
use crate::time::SimTime;
use logic::IN_STEPS;
use sim_stats::{CostReport, Level, Observations};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::fmt;

mod belt;
mod chart;
mod costs;
mod fleet;
mod hours;
mod logic;
mod measure;
mod steps;
mod storage;
mod traffic;
mod watch;
pub use belt::BeltReport;
use belt::{BELT_ENDS, BELT_OPENS, BeltState, ON_BELT};
pub use chart::StateReport;
use chart::{ARROWS, Charts};
use costs::{Book, Spent};
use fleet::{Call, FleetState};
pub use fleet::{FleetReport, Phase, SeenVehicle};
use hours::{Hours, Job, Outage, Paused};
use logic::Logic;
pub use logic::{LogicTime, Tally, check_function, check_script, is_taken};
pub(crate) use logic::{binary, evaluate, finite};
use measure::{Marks, Measures};
pub use measure::{Shows, StatisticReport};
pub use storage::StorageReport;
use storage::{Asking, LOOKS, MACHINE, StorageState};
use watch::Watch;
pub use watch::{About, Hit, Line as LogLine, Seen, Stop, What, Where};

const ARRIVAL: u32 = 0;
const WORK_ENDS: u32 = 1;
/// The element of this event is a link. All others happen at a block.
const TRAVEL_ENDS: u32 = 2;
const GATE_OPENS: u32 = 3;
const GATE_CLOSES: u32 = 4;
const GIVES_UP: u32 = 5;
/// The entity of this event is the number of the step.
const STEP: u32 = 6;
const BREAKS: u32 = 7;
const REPAIRED: u32 = 8;
/// An entity has waited in its timed steps.
const GOES_ON: u32 = 9;
/// Of a Fleet. The entity of this event is the number of the vehicle.
const VEHICLE: u32 = 10;

/// The type of an entity that has none.
const NO_TYPE: u32 = u32::MAX;

/// An entity that no step has sent to a certain exit.
const ANY_EXIT: u32 = u32::MAX;
/// Chosen by logic, among the exits with space.
const SHORTEST: u32 = u32::MAX - 1;
const NEAREST: u32 = u32::MAX - 2;

/// Moves at one event before it counts as an endless loop, and how many of the
/// last ones the report looks at.
const MOST_MOVES: u32 = 1_000_000;
const RECENT_MOVES: u32 = 1000;
/// How many pass-throughs in a row the shortest queue looks through.
const MOST_DOORS: usize = 32;

/// How large a run may become. It counts entities and events, not memory or
/// time, so a run ends at the same event on every computer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limits {
    /// In the model at once, with loads and what is inside them.
    pub entities: u64,
    pub events: u64,
}

impl Limits {
    /// Above these a run fails. A line of 10 million takes 1.7 GB, and WASM has
    /// 4 GB (`docs/LIMITS.md`).
    pub const MOST: Self = Self {
        entities: 5_000_000,
        events: 5_000_000_000,
    };
    pub const NONE: Self = Self {
        entities: u64::MAX,
        events: u64::MAX,
    };
}

/// A run came to one of the limits where it should pause.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Full {
    /// Whether it had that many events. Otherwise it is about entities.
    pub events: bool,
    /// Where most entities are, or where most of them came in. Blocks first and
    /// then links, as in events.
    pub element: u32,
}

#[derive(Clone, Copy, Debug)]
pub struct RunKey {
    pub seed: u64,
    pub replication: u64,
}

/// Why a run could not go on, with the IDs of the elements involved.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunError {
    pub elements: Vec<String>,
    pub message: String,
    /// In the logic of that block: the line of a script, or the number of a step.
    pub line: Option<u32>,
}

impl fmt::Display for RunError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for RunError {}

#[derive(Clone, Copy, Debug)]
struct Entity {
    generation: u32,
    /// From 1, in the order of creation. Loads are numbered too.
    number: u64,
    created: SimTime,
    /// When it entered the block or link where it is now.
    since: SimTime,
    rush: bool,
    /// Made by a Batch. It is a box around others, and never counted itself.
    load: bool,
    /// Position in the exits of its block, or `ANY_EXIT`.
    exit: u32,
    /// Position in the types of the program, or `NO_TYPE`.
    of: u32,
    /// When it leaves the line where it is, if it still waits there then.
    gives_up: SimTime,
}

/// What few entities have.
#[derive(Clone, Debug, Default)]
struct Extra {
    /// Entities inside this one. They keep their slots, and are nowhere else.
    contents: Vec<Handle>,
    /// Pools and how many units it took from each.
    taken: Vec<(u32, u32)>,
    /// Blocks that start a timer, and when it passed them.
    timers: Vec<(u32, SimTime)>,
    marks: Marks,
    spent: Spent,
}

/// Slot and generation in one number.
type Handle = u64;

/// Entities in reused slots, so a steady run allocates nothing.
#[derive(Default)]
struct Entities {
    slots: Vec<Entity>,
    free: Vec<u32>,
    /// By slot, and only as long as needed.
    extras: Vec<Extra>,
    /// How many of them are loads.
    loads: usize,
    /// How many there ever were.
    made: u64,
    /// The attributes of each slot, one after the other.
    values: Vec<f64>,
    attributes: usize,
}

impl Entities {
    fn add(&mut self, now: SimTime, rush: bool) -> Handle {
        self.made += 1;
        let new = Entity {
            generation: 0,
            number: self.made,
            created: now,
            since: now,
            rush,
            load: false,
            exit: ANY_EXIT,
            of: NO_TYPE,
            gives_up: SimTime(u64::MAX),
        };
        if let Some(slot) = self.free.pop() {
            let entity = &mut self.slots[slot as usize];
            let generation = entity.generation;
            *entity = Entity { generation, ..new };
            let first = slot as usize * self.attributes;
            self.values[first..first + self.attributes].fill(0.0);
            return u64::from(generation) << 32 | u64::from(slot);
        }
        self.slots.push(new);
        let length = self.values.len() + self.attributes;
        self.values.resize(length, 0.0);
        self.slots.len() as u64 - 1
    }

    fn get(&mut self, handle: Handle) -> &mut Entity {
        let entity = &mut self.slots[handle as u32 as usize];
        debug_assert_eq!(entity.generation, (handle >> 32) as u32, "it has left");
        entity
    }

    fn values(&mut self, handle: Handle) -> &mut [f64] {
        let first = handle as u32 as usize * self.attributes;
        &mut self.values[first..first + self.attributes]
    }

    fn value(&self, handle: Handle, attribute: u32) -> f64 {
        self.values[handle as u32 as usize * self.attributes + attribute as usize]
    }

    /// All that is known about it.
    fn all(&self, handle: Handle) -> &[f64] {
        let first = handle as u32 as usize * self.attributes;
        &self.values[first..first + self.attributes]
    }

    fn extra(&mut self, handle: Handle) -> &mut Extra {
        let slot = handle as u32 as usize;
        if self.extras.len() <= slot {
            self.extras.resize_with(slot + 1, Extra::default);
        }
        &mut self.extras[slot]
    }

    fn take_contents(&mut self, handle: Handle) -> Vec<Handle> {
        let extra = self.extras.get_mut(handle as u32 as usize);
        extra.map_or(Vec::new(), |it| std::mem::take(&mut it.contents))
    }

    /// It must be empty and hold nothing.
    fn remove(&mut self, handle: Handle) {
        let entity = self.get(handle);
        entity.generation = entity.generation.wrapping_add(1);
        let was_load = entity.load;
        self.loads -= usize::from(was_load);
        if let Some(extra) = self.extras.get_mut(handle as u32 as usize) {
            debug_assert!(extra.contents.is_empty() && extra.taken.is_empty());
            extra.timers.clear();
            extra.marks.clear();
            extra.spent.clear();
        }
        self.free.push(handle as u32);
    }

    /// The most there were at once. A slot is only added when all are in use.
    fn most(&self) -> u64 {
        self.slots.len() as u64
    }

    /// Without loads, because what is inside them counts.
    fn len(&self) -> usize {
        self.slots.len() - self.free.len() - self.loads
    }
}

/// Entities that wait, in the order of the block.
#[derive(Default)]
struct Line {
    order: Order,
    /// Used only when rush goes first.
    rush: VecDeque<Handle>,
    rest: VecDeque<Handle>,
    /// Of `rest`, the smallest first. Used only when an attribute decides.
    keys: VecDeque<f64>,
}

impl Line {
    fn len(&self) -> u32 {
        (self.rush.len() + self.rest.len()) as u32
    }

    fn push(&mut self, entity: Handle, entities: &Entities) {
        let key = self.rank(entity, entities);
        match self.order {
            Order::RushFirst if key == 0.0 => return self.rush.push_back(entity),
            Order::HighestFirst(_) | Order::LowestFirst(_) => {}
            _ => return self.rest.push_back(entity),
        }
        let at = self.keys.partition_point(|&k| k <= key);
        self.keys.insert(at, key);
        self.rest.insert(at, entity);
    }

    /// Lower goes first. The same for all, if only the time of arrival counts.
    fn rank(&self, entity: Handle, entities: &Entities) -> f64 {
        match self.order {
            Order::RushFirst if entities.slots[entity as u32 as usize].rush => 0.0,
            Order::HighestFirst(attribute) => -entities.value(entity, attribute),
            Order::LowestFirst(attribute) => entities.value(entity, attribute),
            _ => 1.0,
        }
    }

    /// Takes out one from anywhere in the line. False if it is not there.
    fn remove(&mut self, entity: Handle) -> bool {
        if let Some(at) = self.rush.iter().position(|&e| e == entity) {
            self.rush.remove(at);
            return true;
        }
        let Some(at) = self.rest.iter().position(|&e| e == entity) else {
            return false;
        };
        self.rest.remove(at);
        self.keys.remove(at);
        true
    }

    /// In the order they will be taken.
    fn iter(&self) -> impl Iterator<Item = Handle> {
        let newest = self.order == Order::NewestFirst;
        let rest =
            (0..self.rest.len()).map(move |i| if newest { self.rest.len() - 1 - i } else { i });
        self.rush.iter().copied().chain(rest.map(|i| self.rest[i]))
    }

    /// After something of an entity has changed: where it stands now if it came
    /// with that. True if it is in this line and moved.
    fn find_new_place(&mut self, entity: Handle, entities: &Entities) -> bool {
        let key = self.rank(entity, entities);
        let is_at_right_place = match self.order {
            Order::FirstCome | Order::NewestFirst => true,
            Order::RushFirst => {
                let line = if key == 0.0 { &self.rush } else { &self.rest };
                line.contains(&entity)
            }
            Order::HighestFirst(_) | Order::LowestFirst(_) => {
                let at = self.rest.iter().position(|&it| it == entity);
                at.is_none_or(|at| self.keys[at] == key)
            }
        };
        if is_at_right_place || !self.remove(entity) {
            return false;
        }
        self.push(entity, entities);
        true
    }

    fn first(&self) -> Option<Handle> {
        let rest = if self.order == Order::NewestFirst {
            self.rest.back()
        } else {
            self.rest.front()
        };
        self.rush.front().or(rest).copied()
    }

    fn take_first(&mut self) -> Option<Handle> {
        self.rush.pop_front().or_else(|| {
            self.keys.pop_front();
            if self.order == Order::NewestFirst {
                self.rest.pop_back()
            } else {
                self.rest.pop_front()
            }
        })
    }
}

/// What a block does with entities, without its settings for distributions.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Role {
    Source,
    Store,
    Work {
        pool: Option<(u32, u32)>,
        max_finished: Option<u32>,
        parts: u32,
    },
    Step(Step),
    Sink,
    PassThrough,
    /// No entity ever comes there.
    Aside,
}

impl Role {
    /// Whether what comes in at the second entrance waits apart.
    fn has_two_entrances(self) -> bool {
        match self {
            Self::Work { parts, .. } => parts > 0,
            Self::Step(step) => matches!(step, Step::Combine | Step::Match | Step::PickUp { .. }),
            _ => false,
        }
    }
}

struct State {
    role: Role,
    limit: Option<u32>,
    waiting: Line,
    /// From the second entrance, if that waits apart.
    second: Line,
    /// Accepted, but still on a link.
    on_the_way: u32,
    /// On conveyors that end here. Not accepted yet.
    on_belts: u32,
    working: u32,
    /// How many can work at once.
    hours: Hours,
    /// Own workers without a schedule and downtime.
    places: u32,
    /// Whether work may end before its time. Only then are `jobs` kept.
    can_stop: bool,
    interrupts: bool,
    jobs: Vec<Job>,
    paused: Vec<Paused>,
    changes_over: bool,
    /// Types that idle places are set up for, the longest idle first.
    tools: VecDeque<u32>,
    /// Downtime that counts the time in which this block works.
    counters: Vec<u32>,
    /// Of a Downtime.
    outage: Outage,
    /// The number of a Schedule, or 1 while a Downtime goes on.
    level: f64,
    /// Finished, but kept by their workers because OUT is full.
    held: VecDeque<Handle>,
    finished: VecDeque<Handle>,
    /// Blocks that were refused here, first come first served.
    refused: VecDeque<u32>,
    /// For taking turns.
    next_exit: usize,
    logic: Option<Box<Logic>>,
    /// Still in the timed steps of its logic, before the line.
    in_steps: u32,
    /// Entities of a Store that have called a vehicle. In other blocks, these are
    /// the first ones in `finished` and then in `held`, as many as `called`.
    leaving: VecDeque<Handle>,
    called: usize,
    fleet: Option<Box<FleetState>>,
    storage: Option<Box<StorageState>>,
    /// Of a Retrieve.
    asking: Option<Box<Asking>>,
    /// Of a Gate.
    open: bool,
    /// How many a Hold still lets go.
    releasing: u32,
    choice: Option<Stream>,
    arrivals: Option<Stream>,
    sizes: Option<Stream>,
    /// Of a Source: how many the next arrival brings.
    coming: u32,
    /// How many rows of its list have a time by now.
    next_row: usize,
    rush: Option<Stream>,
    work: Option<Stream>,
    patience: Option<Stream>,
    /// Of a Source, one for each attribute of its type.
    values: Vec<Stream>,
    created: u32,
    entered: u64,
    left: u64,
    gave_up: u64,
    stats: Stats,
}

#[derive(Default)]
struct Stats {
    waiting: Level,
    working: Level,
    held: Level,
    finished: Level,
    waiting_time: Observations,
    timed: Observations,
}

#[derive(Clone, Default)]
struct TypeState {
    created: u64,
    left: u64,
    time_in_system: Observations,
}

struct LinkState {
    moving: Level,
    /// How many set out on it.
    trips: u64,
    /// Blocks that found the link full.
    refused: VecDeque<u32>,
    belt: Option<Box<BeltState>>,
}

struct PoolState {
    used: Level,
    hours: Hours,
    /// The most there can be.
    places: u32,
    /// Blocks that found too few workers, first come first served.
    refused: VecDeque<u32>,
    /// Every block that takes workers here. Whether they accept an entity
    /// depends on the pool, so they are asked again when it changes.
    users: Vec<u32>,
}

/// What a block holds at one moment.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LiveBlock {
    /// With those whose work was interrupted.
    pub waiting: u32,
    pub working: u32,
    /// How many can work now, if that is limited.
    pub capacity: Option<u32>,
    /// Finished, but still with their workers because OUT is full.
    pub blocked: u32,
    pub finished: u32,
    pub passed: u64,
    pub gave_up: u64,
    /// Shares of the time of its own workers so far, working and blocked.
    pub busy_share: Option<f64>,
    pub blocked_share: Option<f64>,
    /// Average seconds between entering and the start of work.
    pub waiting_time: Option<f64>,
    /// How many waited so far, as an average over time.
    pub average_waiting: f64,
    /// Average seconds that a Stop timer measured.
    pub timed: Option<f64>,
    /// The number of a Schedule now, or 1 while a Downtime goes on.
    pub level: f64,
    /// In the places of a Storage and on its machines.
    pub stored: u32,
}

/// Results of one block.
#[derive(Clone, Debug, PartialEq)]
pub struct BlockReport {
    pub id: String,
    pub entered: u64,
    /// By a link, or out of the model at a Sink.
    pub left: u64,
    /// Left the line because it took too long.
    pub gave_up: u64,
    /// How often a Downtime began, and its share of the time.
    pub outage: Option<(u64, f64)>,
    /// A Schedule or a Downtime, where no entity goes.
    pub is_aside: bool,
    /// Average and largest number.
    pub waiting: (f64, u32),
    pub finished: (f64, u32),
    /// Seconds between entering and the start of work.
    pub waiting_time: Observations,
    /// Seconds since the Start timer, at a Stop timer.
    pub timed: Observations,
    /// What its logic counted and recorded, by name.
    pub tallies: Vec<Tally>,
    /// Average number of places in use for work, and kept by finished entities.
    pub working: f64,
    pub blocked: f64,
    /// Its own workers, on average over time. Absent if it has none.
    pub workers: Option<f64>,
    /// Share of the time of its own workers. Absent without a fixed number.
    pub utilisation: Option<f64>,
    pub fleet: Option<FleetReport>,
    pub storage: Option<StorageReport>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PoolReport {
    pub id: String,
    /// On average over time.
    pub size: f64,
    pub workers: bool,
    pub in_use: f64,
    pub utilisation: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Report {
    pub created: u64,
    pub left: u64,
    /// Used as a part of another one.
    pub used: u64,
    /// Gave up, and left the model without a Sink.
    pub lost: u64,
    pub inside: u64,
    /// Seconds between creation and leaving, for entities that left.
    pub time_in_system: Observations,
    pub blocks: Vec<BlockReport>,
    pub pools: Vec<PoolReport>,
    pub types: Vec<TypeReport>,
    pub states: Vec<StateReport>,
    /// Conveyors, in the order of the links.
    pub belts: Vec<BeltReport>,
    /// What the model measures under a name of its own.
    pub statistics: Vec<StatisticReport>,
    /// Absent if nothing in the program costs anything.
    pub costs: Option<CostReport>,
}

/// Results of the entities of one type.
#[derive(Clone, Debug, PartialEq)]
pub struct TypeReport {
    pub id: String,
    pub created: u64,
    /// Left at a Sink.
    pub left: u64,
    pub time_in_system: Observations,
    /// What the steps of its states counted and recorded, by name.
    pub tallies: Vec<Tally>,
}

pub struct Simulation {
    program: Program,
    /// Those in the words, as they are now.
    variables: Vec<f64>,
    /// Absent if the model has no statistics of its own.
    measures: Option<Box<Measures>>,
    /// Absent if nothing costs anything.
    book: Option<Box<Book>>,
    /// Where each of the texts in the words is.
    text_at: BTreeMap<String, u32>,
    clock: Clock,
    entities: Entities,
    blocks: Vec<State>,
    links: Vec<LinkState>,
    pools: Vec<PoolState>,
    /// Vehicles that keep apart, if there are any.
    traffic: Option<Box<traffic::Traffic>>,
    /// Blocks that changed and may have something to do.
    todo: VecDeque<u32>,
    created: u64,
    left: u64,
    /// Left the model because they waited too long.
    lost: u64,
    types: Vec<TypeState>,
    used: u64,
    time_in_system: Observations,
    watch: Option<Box<Watch>>,
    timer: Option<Box<logic::Timer>>,
    /// If a type has states.
    charts: Option<Box<Charts>>,
    /// An error in logic, which ends the run after this event.
    failed: Option<RunError>,
    most: Limits,
    /// Where the run pauses, before it fails at `most`.
    pause_at: Limits,
    full: Option<Full>,
    /// See [`Self::run_for`].
    work: u64,
}

impl Simulation {
    #[must_use]
    pub fn new(program: Program, key: RunKey) -> Self {
        Self::build(program, key, None)
    }

    /// A run that also keeps what a screen needs: [`Self::seen`] and
    /// [`Self::log`]. The trace is the same.
    #[must_use]
    pub fn watched(program: Program, key: RunKey) -> Self {
        let watch = Watch::new(program.blocks.len() + program.links.len());
        Self::build(program, key, Some(Box::new(watch)))
    }

    fn build(program: Program, key: RunKey, watch: Option<Box<Watch>>) -> Self {
        let downtimes = hours::downtimes(&program);
        let mut blocks: Vec<_> = program
            .blocks
            .iter()
            .zip(0..)
            .map(|(b, i)| State::new(i, b, key, &program, &downtimes))
            .collect();
        let traffic = fleet::traffic(&program, &mut blocks);
        let mut simulation = Self {
            clock: Clock::default(),
            entities: Entities {
                attributes: program.attributes.len(),
                ..Entities::default()
            },
            blocks,
            traffic,
            links: (program.links.iter())
                .map(|link| LinkState {
                    moving: Level::default(),
                    trips: 0,
                    refused: VecDeque::new(),
                    belt: link.belt.map(|_| Box::default()),
                })
                .collect(),
            pools: (program.pools.iter())
                .zip(0..)
                .map(|(it, pool)| PoolState {
                    used: Level::default(),
                    hours: Hours::new(Some(it.size), it.schedule.is_some()),
                    places: it.schedule.map_or(it.size, |by| program.most(by)),
                    refused: VecDeque::new(),
                    users: users_of(pool, &program),
                })
                .collect(),
            todo: VecDeque::new(),
            created: 0,
            left: 0,
            used: 0,
            lost: 0,
            types: vec![TypeState::default(); program.types.len()],
            time_in_system: Observations::default(),
            watch,
            timer: None,
            charts: None,
            failed: None,
            most: Limits::MOST,
            pause_at: Limits::NONE,
            full: None,
            work: 0,
            variables: Vec::new(),
            measures: Measures::new(&program).map(Box::new),
            book: Book::new(&program).map(Box::new),
            text_at: BTreeMap::new(),
            program,
        };
        simulation.set_up_values(key);
        for block in 0..simulation.program.blocks.len() as u32 {
            if let Kind::Source(source) = &simulation.program.blocks[block as usize].kind {
                let start = source.start_after;
                simulation.schedule_arrival(block, start);
            }
            simulation.set_up_gate(block);
        }
        simulation.set_up_hours();
        simulation.set_up_logic(key);
        simulation.set_up_storages(key);
        simulation
    }

    #[must_use]
    pub fn now(&self) -> SimTime {
        self.clock.now()
    }

    /// Hash of every event so far.
    #[must_use]
    pub fn trace_hash(&self) -> u64 {
        self.clock.trace_hash()
    }

    /// Runs one event. False when the run has reached its end.
    pub fn step(&mut self) -> Result<bool, RunError> {
        self.step_before(self.program.length)
    }

    /// Runs every event before `time`, and leaves the clock there.
    pub fn run_until(&mut self, time: SimTime) -> Result<(), RunError> {
        self.run_for(time, u64::MAX).map(|_| ())
    }

    /// Like [`Self::run_until`], but it also ends after about this much work: one
    /// for each move of an entity, and more for scripts that take long. False if
    /// it ended before `time`. It always runs at least one event, if there is one.
    pub fn run_for(&mut self, time: SimTime, most: u64) -> Result<bool, RunError> {
        let end = time.min(self.program.length);
        let enough = self.work().saturating_add(most);
        while self.step_before(end)? {
            if self.is_stopped() || self.work() >= enough {
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// How much there was to do so far, in the unit of [`Self::run_for`].
    #[must_use]
    pub fn work(&self) -> u64 {
        self.work + self.entities.made
    }

    /// How many events there were so far.
    #[must_use]
    pub fn events(&self) -> u64 {
        self.clock.events()
    }

    /// Lets the run pause there. It still fails at [`Limits::MOST`].
    pub fn pause_at(&mut self, limits: Limits) {
        self.pause_at = limits;
    }

    /// Lets the run fail earlier than at [`Limits::MOST`].
    pub fn fail_at(&mut self, limits: Limits) {
        self.most = limits;
    }

    /// Why it paused, if that was because of a limit. After this it can go on.
    pub fn take_full(&mut self) -> Option<Full> {
        let full = self.full.take()?;
        if full.events {
            self.pause_at.events = u64::MAX;
        } else {
            self.pause_at.entities = u64::MAX;
        }
        Some(full)
    }

    /// Keeps every line of the log until [`Self::forget_lines`], for whoever
    /// reads all of them.
    pub fn keep_lines(&mut self) {
        if let Some(watch) = &mut self.watch {
            watch.keep_all();
        }
    }

    pub fn forget_lines(&mut self) {
        if let Some(watch) = &mut self.watch {
            watch.forget_lines();
        }
    }

    /// The number of the first line of the log that is still there, and of the
    /// one that comes next.
    #[must_use]
    pub fn line_numbers(&self) -> (usize, usize) {
        (self.watch.as_ref()).map_or((0, 0), |watch| watch.line_numbers())
    }

    /// Where a watched run stops by itself. Replaces those from before.
    pub fn stop_at(&mut self, stops: Vec<Stop>) {
        if let Some(watch) = &mut self.watch {
            watch.stop_at(stops);
        }
    }

    /// Whether it stopped, and nobody asked why yet.
    #[must_use]
    pub fn is_stopped(&self) -> bool {
        self.full.is_some() || self.watch.as_ref().is_some_and(|watch| watch.is_stopped())
    }

    /// Why it stopped. After this it can go on.
    pub fn take_hit(&mut self) -> Option<Hit> {
        self.watch.as_mut()?.take_hit()
    }

    /// The number of the entity in a slot, or 0 once it has left. Only the last
    /// 24 bits of its generation count, as hosts keep no more.
    #[must_use]
    pub fn number_of(&self, slot: u32, generation: u32) -> u64 {
        let found = self.entities.slots.get(slot as usize);
        let is_it = |it: &&Entity| (it.generation ^ generation) & 0xff_ffff == 0;
        let is_here = !self.entities.free.contains(&slot);
        found
            .filter(is_it)
            .filter(|_| is_here)
            .map_or(0, |it| it.number)
    }

    /// An entity by its number, as long as it is in the model.
    #[must_use]
    pub fn about(&self, number: u64) -> Option<About> {
        let (slot, entity) = (0u32..)
            .zip(&self.entities.slots)
            .find(|(slot, it)| it.number == number && !self.entities.free.contains(slot))?;
        let mut seen = None;
        self.seen(usize::MAX, |it| {
            if it.slot == slot {
                seen = Some(it);
            }
        });
        let count = self.entities.attributes;
        let first = slot as usize * count;
        Some(About {
            number,
            load: entity.load,
            created: entity.created,
            rush: entity.rush,
            of: Some(entity.of).filter(|&of| of != NO_TYPE),
            state: self.state_of(u64::from(entity.generation) << 32 | u64::from(slot)),
            attributes: self.entities.values[first..first + count].to_vec(),
            seen,
        })
    }

    fn step_before(&mut self, end: SimTime) -> Result<bool, RunError> {
        let next = self.clock.advance_before(end);
        let Some(event) = next.map_err(|e| self.stands_still(e.elements.into_iter(), e.events))?
        else {
            return Ok(false);
        };
        if self.book.is_some() {
            self.cost_grows();
        }
        match event.kind {
            ARRIVAL => self.arrive(event.element),
            WORK_ENDS => {
                self.job_ends(event.element, event.entity);
                self.measure_work(event.element, event.entity, true);
                self.cost_work_ends(event.entity);
                let state = &mut self.blocks[event.element as usize];
                state.working -= 1;
                state.held.push_back(event.entity);
                self.todo.push_back(event.element);
                self.say(event.element, What::Done, event.entity, 0.0);
                self.run_logic(event.element, Hook::Finish, event.entity, 0.0);
            }
            GOES_ON => self.go_on_in_steps(event.element, event.entity),
            GIVES_UP => self.give_up(event.element, event.entity),
            STEP => self.take_schedule_step(event.element, event.entity as usize),
            BREAKS => self.break_down(event.element),
            REPAIRED => self.repaired(event.element),
            VEHICLE => self.vehicle_ready(event.element, event.entity as u32),
            MACHINE => self.machine_ready(event.element, event.entity as usize),
            LOOKS => self.todo.push_back(event.element),
            BELT_ENDS => self.comes_to_end(event.element - self.blocks.len() as u32),
            BELT_OPENS => self.room_again(event.element - self.blocks.len() as u32),
            ARROWS.. => {
                let state = event.element - self.first_state();
                self.arrow_due(state, event.kind - ARROWS, event.entity);
            }
            GATE_OPENS | GATE_CLOSES => self.turn_gate(event.element, event.kind == GATE_OPENS),
            _ => {
                let link = event.element - self.blocks.len() as u32;
                self.arrive_over(link, event.entity);
                // One place on the link is free again, for whoever asked first.
                let waiting = self.links[link as usize].refused.pop_front();
                self.todo.extend(waiting);
            }
        }
        self.settle()?;
        if let Some(measures) = &mut self.measures {
            measures.settle(self.clock.now().0);
        }
        if self.clock.events() >= self.pause_at.events.min(self.most.events)
            || self.entities.most() > self.pause_at.entities
        {
            self.reach_limit()?;
        }
        let is_stuck = match event.kind {
            WORK_ENDS => self.blocks[event.element as usize].held.back() == Some(&event.entity),
            BELT_ENDS => self.waits_at_end(event.element - self.blocks.len() as u32),
            _ => false,
        };
        if is_stuck {
            self.say(event.element, What::Blocked, event.entity, 0.0);
        }
        Ok(true)
    }

    pub fn run_to_end(&mut self) -> Result<(), RunError> {
        while self.step()? {}
        Ok(())
    }

    /// Forgets all statistics so far, for the end of a warm-up.
    pub fn restart_statistics(&mut self) {
        let now = self.now().0;
        for state in &mut self.blocks {
            let stats = &mut state.stats;
            for level in [
                &mut stats.waiting,
                &mut stats.working,
                &mut stats.held,
                &mut stats.finished,
            ] {
                level.restart(now);
            }
            stats.waiting_time = Observations::default();
            stats.timed = Observations::default();
            (state.entered, state.left, state.gave_up) = (0, 0, 0);
            if let Some(logic) = &mut state.logic {
                logic.restart_statistics();
            }
            state.outage.count = 0;
            state.outage.down.restart(now);
            state.hours.level.iter_mut().for_each(|l| l.restart(now));
            if let Some(fleet) = &mut state.fleet {
                fleet.restart_statistics(now);
            }
            if let Some(storage) = &mut state.storage {
                storage.restart_statistics(now);
            }
        }
        for link in &mut self.links {
            link.moving.restart(now);
            link.trips = 0;
            if let Some(belt) = &mut link.belt {
                belt.blocked.restart(now);
            }
        }
        for pool in &mut self.pools {
            pool.used.restart(now);
            pool.hours.level.iter_mut().for_each(|l| l.restart(now));
        }
        (self.created, self.left) = (0, 0);
        (self.used, self.lost) = (0, 0);
        self.types.fill(TypeState::default());
        if let Some(charts) = &mut self.charts {
            charts.restart_statistics(now);
        }
        self.time_in_system = Observations::default();
        if let Some(measures) = &mut self.measures {
            measures.restart(now);
        }
        if let Some(book) = &mut self.book {
            book.restart(SimTime(now));
        }
    }

    #[must_use]
    pub fn program(&self) -> &Program {
        &self.program
    }

    /// Entities in the model at this moment, also those that are part of a load.
    #[must_use]
    pub fn inside(&self) -> u32 {
        self.entities.len() as u32
    }

    /// What each block holds at this moment, in the order of the program.
    pub fn live_blocks(&self) -> impl Iterator<Item = LiveBlock> {
        let now = self.now().0;
        let blocks = self.program.blocks.iter().zip(&self.blocks);
        blocks.map(move |(block, state)| {
            let share = |level: &Level| {
                own_workers(block).and_then(|count| state.hours.share(level, count, now))
            };
            // A Fleet says it of its vehicles: trips, and the wait for one. A
            // Storage says it of its machines, and how many went out.
            let fleet = state.fleet.as_ref();
            let storage = state.storage.as_ref();
            let waited = fleet.map(|it| it.waited());
            let waited = waited.or(storage.map(|it| it.waited()));
            let passed = fleet.map(|it| it.trips());
            let passed = passed.or(storage.map(|it| it.taken()));
            LiveBlock {
                waiting: state.all_waiting(),
                capacity: state.hours.now,
                working: state.working,
                blocked: state.held.len() as u32,
                finished: state.finished.len() as u32,
                passed: passed.unwrap_or(state.left),
                gave_up: state.gave_up,
                busy_share: share(&state.stats.working),
                blocked_share: share(&state.stats.held),
                waiting_time: waited.unwrap_or(&state.stats.waiting_time).mean(),
                average_waiting: state.stats.waiting.average(now),
                timed: state.stats.timed.mean(),
                level: state.level,
                stored: storage.map_or(0, |it| it.inside()),
            }
        })
    }

    /// Entities on screen, for a watched run. At most `most` for each line of
    /// each block, the next ones first.
    pub fn seen(&self, most: usize, mut show: impl FnMut(Seen)) {
        let Some(watch) = &self.watch else {
            return;
        };
        let about = |entity: Handle| &self.entities.slots[entity as u32 as usize];
        let seen = |element, place, index, entity: Handle, start, end| Seen {
            slot: entity as u32,
            generation: (entity >> 32) as u32,
            element,
            place,
            index,
            rush: about(entity).rush,
            of: Some(about(entity).of).filter(|&of| of != NO_TYPE),
            state: self.state_of(entity),
            start,
            end,
            most: 1.0,
        };
        let none = SimTime(0);
        for (element, state) in (0..).zip(&self.blocks) {
            let paused = state.paused.iter().map(|it| it.entity);
            let in_steps = state.logic.iter().flat_map(|logic| logic.in_steps());
            let waiting = paused
                .chain(state.leaving.iter().copied())
                .chain(state.waiting.iter())
                .chain(state.second.iter())
                .chain(in_steps);
            for (i, entity) in (0..).zip(waiting).take(most) {
                show(seen(element, Where::Waiting, i, entity, none, none));
            }
            for (i, entity, start, end) in watch.inside(element).take(most) {
                show(seen(element, Where::Working, i, entity, start, end));
            }
            for (i, &entity) in (0..).zip(&state.finished).take(most) {
                show(seen(element, Where::Finished, i, entity, none, none));
            }
            // The numbers of their places.
            for (i, entity) in (state.storage.iter()).flat_map(|it| it.contents()) {
                show(seen(element, Where::Waiting, i, entity, none, none));
            }
        }
        for link in 0..self.links.len() as u32 {
            let element = self.blocks.len() as u32 + link;
            if self.links[link as usize].belt.is_some() {
                self.riders(link, |i, entity, start, end, most| {
                    let seen = seen(element, Where::Travelling, i, entity, start, end);
                    show(Seen { most, ..seen });
                });
                continue;
            }
            for (i, entity, start, end) in watch.inside(element) {
                show(seen(element, Where::Travelling, i, entity, start, end));
            }
        }
    }

    /// The newest lines first, with their numbers, from before line `before`.
    /// Empty unless the run is watched.
    pub fn log(&self, before: usize) -> impl Iterator<Item = (usize, &LogLine)> {
        self.watch.iter().flat_map(move |w| w.lines(before))
    }

    fn say(&mut self, block: u32, what: What, entity: Handle, seconds: f64) {
        let now = self.clock.now();
        if let Some(watch) = &mut self.watch {
            watch.say(now, block, what, entity, seconds);
        }
    }

    /// Entities on their way on each link.
    pub fn live_links(&self) -> impl Iterator<Item = u32> {
        self.links.iter().map(|link| link.moving.value())
    }

    /// How many set out on each link, since the end of the warm-up.
    pub fn link_trips(&self) -> impl Iterator<Item = u64> {
        self.links.iter().map(|link| link.trips)
    }

    /// Workers in use from each pool.
    pub fn live_pools(&self) -> impl Iterator<Item = u32> {
        self.pools.iter().map(|pool| pool.used.value())
    }

    /// How many there are in each pool now.
    pub fn pool_sizes(&self) -> impl Iterator<Item = u32> {
        self.pools.iter().map(|pool| pool.hours.now.unwrap_or(0))
    }

    /// Share of the time that the workers of each pool were in use so far.
    pub fn pool_shares(&self) -> impl Iterator<Item = f64> {
        let now = self.now().0;
        let pools = self.program.pools.iter().zip(&self.pools);
        pools.map(move |(pool, state)| {
            state
                .hours
                .share(&state.used, pool.size, now)
                .unwrap_or(0.0)
        })
    }

    #[must_use]
    pub fn report(&self) -> Report {
        let now = self.now().0;
        let blocks = self.program.blocks.iter().zip(&self.blocks);
        let pools = self.program.pools.iter().zip(&self.pools);
        let mut report = Report {
            created: self.created,
            left: self.left,
            used: self.used,
            lost: self.lost,
            inside: self.entities.len() as u64,
            time_in_system: self.time_in_system,
            blocks: blocks
                .map(|(block, state)| {
                    let stats = &state.stats;
                    let summary = |level: &Level| (level.average(now), level.max());
                    let working = stats.working.average(now);
                    let own = own_workers(block);
                    BlockReport {
                        id: block.id.clone(),
                        entered: state.entered,
                        left: state.left,
                        gave_up: state.gave_up,
                        outage: matches!(block.kind, Kind::Downtime(_))
                            .then(|| (state.outage.count, state.outage.down.average(now))),
                        is_aside: state.role == Role::Aside,
                        waiting: summary(&stats.waiting),
                        finished: summary(&stats.finished),
                        waiting_time: stats.waiting_time,
                        timed: stats.timed,
                        tallies: state.logic.as_ref().map_or(Vec::new(), |l| l.tallies()),
                        working,
                        blocked: stats.held.average(now),
                        workers: own.map(|count| state.hours.there(count, now)),
                        utilisation: own
                            .and_then(|count| state.hours.share(&stats.working, count, now)),
                        fleet: state.fleet.as_ref().map(|fleet| fleet.report(now)),
                        storage: self.storage_report(block, state),
                    }
                })
                .collect(),
            pools: pools
                .map(|(pool, state)| {
                    let in_use = state.used.average(now);
                    PoolReport {
                        id: pool.id.clone(),
                        size: state.hours.there(pool.size, now),
                        workers: pool.workers,
                        in_use,
                        utilisation: (state.hours.share(&state.used, pool.size, now))
                            .unwrap_or(0.0),
                    }
                })
                .collect(),
            types: ((0..).zip(&self.program.types).zip(&self.types))
                .map(|((of, entity_type), state)| TypeReport {
                    id: entity_type.id.clone(),
                    created: state.created,
                    left: state.left,
                    time_in_system: state.time_in_system,
                    tallies: self.type_tallies(of),
                })
                .collect(),
            states: self.state_reports(),
            belts: self.belt_reports(),
            statistics: Vec::new(),
            costs: self.costs(),
        };
        if self.measures.is_some() {
            let tallies: Vec<_> = (report.blocks.iter().map(|it| &it.tallies[..]))
                .chain(report.types.iter().map(|it| &it.tallies[..]))
                .collect();
            report.statistics = self.statistic_reports(
                &report.blocks,
                &report.pools,
                report.costs.as_ref(),
                &tallies,
            );
        }
        report
    }

    /// Pauses, or ends the run.
    #[cold]
    fn reach_limit(&mut self) -> Result<(), RunError> {
        let events = self.clock.events();
        if events >= self.most.events {
            let message = format!(
                "This run has {} events, the most there can be. \
                 Shorten the run, or let fewer entities arrive",
                grouped(self.most.events)
            );
            return Err(self.error_at(self.fullest(true), message));
        }
        let events = events >= self.pause_at.events;
        self.full = Some(Full {
            events,
            element: self.fullest(events),
        });
        Ok(())
    }

    #[cold]
    fn too_many(&self) -> RunError {
        let message = format!(
            "More than {} entities are in the model at once, and most of them are here. \
             Let fewer arrive, or let them leave faster",
            grouped(self.most.entities)
        );
        self.error_at(self.fullest(false), message)
    }

    fn error_at(&self, element: u32, message: String) -> RunError {
        RunError {
            elements: vec![self.id_of(element)],
            message,
            line: None,
        }
    }

    /// The element where most entities are, or where most of them came in.
    fn fullest(&self, ever: bool) -> u32 {
        let blocks = self.blocks.iter().map(|state| {
            let lines = state.waiting.len() + state.second.len();
            let others = state.leaving.len()
                + state.held.len()
                + state.finished.len()
                + state.in_steps as usize
                + state.storage.as_ref().map_or(0, |it| it.inside()) as usize;
            match ever {
                true => state.entered,
                false => u64::from(lines + state.working) + others as u64,
            }
        });
        let links = self.links.iter().map(|link| match ever {
            true => 0,
            false => u64::from(link.moving.value()),
        });
        let all = (0..).zip(blocks.chain(links));
        // The first one, if some are equal.
        let most = all.max_by_key(|&(i, count): &(u32, u64)| (count, std::cmp::Reverse(i)));
        most.map_or(0, |(i, _)| i)
    }

    fn id_of(&self, element: u32) -> String {
        let element = element as usize;
        match element.checked_sub(self.blocks.len()) {
            Some(state) if state >= self.links.len() => {
                self.program.states[state - self.links.len()].id.clone()
            }
            Some(link) => self.program.links[link].id.clone(),
            None => self.program.blocks[element].id.clone(),
        }
    }

    /// `elements` count blocks first and then links, as in events.
    fn stands_still(&self, elements: impl Iterator<Item = u32>, moves: u32) -> RunError {
        RunError {
            elements: elements.map(|element| self.id_of(element)).collect(),
            message: format!(
                "Time stands still: {moves} things happened at the same moment. \
                 Look for entities that go round without taking any time"
            ),
            line: None,
        }
    }

    fn schedule(&mut self, element: u32, kind: u32, entity: Handle, delay: SimTime) {
        let event = Event {
            element,
            kind,
            entity,
        };
        self.clock.schedule(delay, 0, event);
    }

    /// A value that was drawn, or the end of the run because of what is wrong.
    fn or_fail(&mut self, site: u32, drawn: Result<f64, String>) -> f64 {
        drawn.unwrap_or_else(|message| {
            self.fail(site, None, message);
            0.0
        })
    }

    /// `after` is extra time, in seconds, before the drawn time starts.
    fn schedule_arrival(&mut self, block: u32, after: f64) {
        let Kind::Source(source) = &self.program.blocks[block as usize].kind else {
            unreachable!("only a Source has arrivals")
        };
        let state = &mut self.blocks[block as usize];
        if source.stop_after.is_some_and(|most| state.created >= most) {
            return;
        }
        if let Some(list) = &source.list {
            let Some(row) = list.get(state.next_row) else {
                return;
            };
            state.next_row += 1;
            state.coming = 1;
            let now = self.clock.now();
            let delay = SimTime(duration(row.at).0.saturating_sub(now.0));
            if let Some(watch) = &mut self.watch {
                watch.say_alone(now, block, What::NextArrival, delay.as_seconds());
            }
            self.schedule(block, ARRIVAL, 0, delay);
            return;
        }
        let stream = state.arrivals.as_mut().expect("a Source has a stream");
        let drawn = self
            .program
            .draw(source.every, stream, &[], &self.variables);
        let stream = state.sizes.as_mut().expect("a Source has a stream");
        let size = self
            .program
            .draw(source.at_a_time, stream, &[], &self.variables);
        let schedule = source.schedule;
        let (drawn, size) = (self.or_fail(block, drawn), self.or_fail(block, size));
        let size = size.round();
        if size > f64::from(MOST_AT_ONCE) {
            let most = grouped(MOST_AT_ONCE.into());
            let message = format!("More than {most} entities would arrive at once");
            self.fail(block, None, message);
            return;
        }
        self.blocks[block as usize].coming = size as u32;
        let seconds = match schedule {
            None => after + drawn,
            Some(schedule) => {
                // After a large arrival, or before it, it takes longer until so
                // many have come as the schedule says.
                let Some(seconds) = self.time_for(schedule, drawn * size, after) else {
                    return;
                };
                seconds
            }
        };
        let delay = duration(seconds);
        let now = self.clock.now();
        if let Some(watch) = &mut self.watch {
            watch.say_alone(now, block, What::NextArrival, seconds);
        }
        self.schedule(block, ARRIVAL, 0, delay);
    }

    fn arrive(&mut self, block: u32) {
        let Kind::Source(source) = &self.program.blocks[block as usize].kind else {
            unreachable!("only a Source has arrivals")
        };
        let now = self.clock.now();
        let stop_after = source.stop_after;
        for _ in 0..self.blocks[block as usize].coming {
            let Kind::Source(source) = &self.program.blocks[block as usize].kind else {
                unreachable!("checked above")
            };
            let state = &mut self.blocks[block as usize];
            if stop_after.is_some_and(|most| state.created >= most) {
                break;
            }
            let stream = state.rush.as_mut().expect("a Source has a stream");
            let rush = stream.uniform() < source.rush_share;
            let entity = self.entities.add(now, rush);
            let mut wrong = None;
            let row = (source.list.as_ref()).map(|list| &list[state.next_row - 1]);
            let of = row.and_then(|it| it.of).or(source.of);
            if let Some(of) = of {
                self.entities.get(entity).of = of;
                self.types[of as usize].created += 1;
            }
            if !state.values.is_empty() {
                let all = self.entities.values(entity);
                let program = &self.program;
                wrong = program
                    .draw_values(of, &mut state.values, all, &self.variables)
                    .err();
            }
            for &(attribute, value) in row.iter().flat_map(|it| &it.values) {
                self.entities.values(entity)[attribute as usize] = value;
            }
            if let Some(watch) = &mut self.watch {
                watch.created(now, block, entity, What::Arrives, 0.0);
            }
            state.created += 1;
            state.entered += 1;
            self.created += 1;
            if let Some(message) = wrong {
                self.fail(block, None, message);
            }
            self.run_logic(block, Hook::Create, entity, 0.0);
            self.begin_chart(entity);
            self.comes(block, entity);
            self.cost_once(block, Some(entity));
            self.blocks[block as usize].finished.push_back(entity);
        }
        self.schedule_arrival(block, 0.0);
        self.todo.push_back(block);
    }

    /// An accepted entity reaches a block.
    fn enter(&mut self, block: u32, entity: Handle, entrance: u32) {
        let now = self.clock.now();
        self.blocks[block as usize].entered += 1;
        self.entities.get(entity).since = now;
        self.comes(block, entity);
        if matches!(
            self.blocks[block as usize].role,
            Role::Store | Role::PassThrough
        ) {
            self.cost_once(block, Some(entity));
        }
        if self.blocks[block as usize].role != Role::Sink {
            self.say(block, What::Enters, entity, 0.0);
        }
        // Before it takes its place in the line, which may depend on this.
        if self.run_logic(block, Hook::Arrive, entity, 0.0).is_none() {
            self.blocks[block as usize].in_steps += 1;
            self.todo.push_back(block);
            return;
        }
        let state = &mut self.blocks[block as usize];
        match state.role {
            Role::Sink => {
                self.leave(block, entity);
                self.todo.push_back(block);
                return;
            }
            Role::PassThrough => state.finished.push_back(entity),
            role if entrance > 0 && role.has_two_entrances() => {
                state.second.push(entity, &self.entities);
            }
            Role::Store | Role::Work { .. } | Role::Step(_) => self.join_line(block, entity),
            Role::Source | Role::Aside => unreachable!("no link ends there"),
        }
        self.todo.push_back(block);
    }

    fn join_line(&mut self, block: u32, entity: Handle) {
        let state = &mut self.blocks[block as usize];
        state.waiting.push(entity, &self.entities);
        if matches!(
            state.role,
            Role::Step(Step::Store { .. } | Step::Retrieve(_))
        ) {
            self.joins_storage_line(block, entity);
        }
        self.lose_patience(block, entity);
    }

    /// Plans when an entity stops waiting, if it does.
    fn lose_patience(&mut self, block: u32, entity: Handle) {
        let state = &mut self.blocks[block as usize];
        let Some(stream) = state.patience.as_mut() else {
            return;
        };
        let patience = self.program.blocks[block as usize].kind.waiting().patience;
        let time = patience.expect("it has a stream for it").time;
        let drawn = (self.program).draw(time, stream, self.entities.all(entity), &self.variables);
        let delay = duration(self.or_fail(block, drawn));
        let at = SimTime(self.clock.now().0.saturating_add(delay.0));
        self.entities.get(entity).gives_up = at;
        self.schedule(block, GIVES_UP, entity, delay);
    }

    /// An entity may have gone on long ago, or be back with a new deadline.
    fn give_up(&mut self, block: u32, entity: Handle) {
        let now = self.clock.now();
        let found = &self.entities.slots[entity as u32 as usize];
        let (generation, since) = (found.generation, found.since);
        let is_due = generation == (entity >> 32) as u32 && found.gives_up == now;
        let state = &mut self.blocks[block as usize];
        if !is_due || !state.waiting.remove(entity) {
            return;
        }
        state.gave_up += 1;
        let waited = seconds_between(since, now);
        state.stats.waiting_time.add(waited);
        self.measure_wait(block, entity, waited);
        self.goes(entity);
        self.leaves_storage_line(block, entity);
        self.entities.get(entity).exit = ANY_EXIT;
        self.say(block, What::GivesUp, entity, waited);
        let patience = self.program.blocks[block as usize].kind.waiting().patience;
        match patience.and_then(|p| p.to) {
            Some(to) => self.enter(to, entity, 0),
            None => self.lose(entity),
        }
        self.todo.push_back(block);
    }

    /// It leaves the model without a Sink, with all that it carries.
    fn lose(&mut self, entity: Handle) {
        self.cost_settle(entity);
        for inside in self.entities.take_contents(entity) {
            self.lose(inside);
        }
        self.give_back_all(entity);
        self.goes(entity);
        self.lost += u64::from(!self.entities.get(entity).load);
        self.end_chart(entity);
        self.entities.remove(entity);
    }

    /// It leaves the model, with all that it carries.
    fn leave(&mut self, block: u32, entity: Handle) {
        self.cost_settle(entity);
        for inside in self.entities.take_contents(entity) {
            self.leave(block, inside);
        }
        self.give_back_all(entity);
        self.goes(entity);
        let now = self.clock.now();
        let Entity {
            created, load, of, ..
        } = *self.entities.get(entity);
        if !load {
            self.blocks[block as usize].left += 1;
            self.left += 1;
            let time = seconds_between(created, now);
            self.time_in_system.add(time);
            self.measure_end(entity, time);
            self.cost_once(block, Some(entity));
            self.cost_ends(entity);
            if let Some(state) = self.types.get_mut(of as usize) {
                state.left += 1;
                state.time_in_system.add(time);
            }
            self.note_end(entity);
            self.say(block, What::Leaves, entity, time);
        }
        self.end_chart(entity);
        self.entities.remove(entity);
    }

    /// Lets every block that changed do all it can, until nothing moves.
    fn settle(&mut self) -> Result<(), RunError> {
        let mut moves = 0;
        let mut recent = BTreeSet::new();
        while let Some(asker) = self.todo.pop_front() {
            if asker & ON_BELT != 0 {
                self.get_off(asker & !ON_BELT);
                continue;
            }
            let block = asker & !IN_STEPS;
            loop {
                if let Some(error) = self.failed.take() {
                    return Err(error);
                }
                if self.entities.most() > self.most.entities {
                    return Err(self.too_many());
                }
                moves += 1;
                if moves > MOST_MOVES - RECENT_MOVES {
                    recent.insert(block);
                }
                if moves > MOST_MOVES {
                    return Err(self.stands_still(recent.into_iter(), moves));
                }
                let released = self.release_workers(block);
                let started = self.start_work(block);
                let stepped = self.take_step(block) || self.call_crew(block);
                let sent = self.send_one(block);
                let resumed = self.take_for_steps(block);
                if !(released || started || stepped || sent || resumed) {
                    break;
                }
            }
            self.record(block);
            self.let_in(block);
        }
        self.work += u64::from(moves);
        self.failed.take().map_or(Ok(()), Err)
    }

    /// Moves finished entities to OUT while it has space, which frees workers.
    fn release_workers(&mut self, block: u32) -> bool {
        let state = &mut self.blocks[block as usize];
        let Role::Work {
            max_finished, pool, ..
        } = state.role
        else {
            return false;
        };
        let mut free = Vec::new();
        while max_finished.is_none_or(|most| (state.finished.len() as u32) < most) {
            let Some(entity) = state.held.pop_front() else {
                break;
            };
            state.finished.push_back(entity);
            if state.changes_over {
                state.tools.push_back(self.entities.get(entity).of);
            }
            if let Some(watch) = &mut self.watch {
                watch.end(block, entity);
            }
            free.push(entity);
        }
        if let Some((pool, each)) = pool
            && !free.is_empty()
        {
            free.iter().for_each(|&entity| self.cost_free(entity));
            self.give_back(pool, free.len() as u32 * each);
        }
        !free.is_empty()
    }

    fn give_back(&mut self, pool: u32, units: u32) {
        let now = self.clock.now().0;
        let state = &mut self.pools[pool as usize];
        state.used.set(now, state.used.value() - units);
        state.hours.note(now, state.used.value());
        // Whoever was refused asks again first, in the same order.
        self.todo.extend(state.refused.iter().copied());
        self.todo.extend(state.users.iter().copied());
    }

    fn start_work(&mut self, block: u32) -> bool {
        let mut started = false;
        loop {
            let state = &self.blocks[block as usize];
            let Role::Work { pool, parts, .. } = state.role else {
                return started;
            };
            if !state.has_free_server() {
                // Out of order, or enough of its own at work.
                self.stop_asking(block, pool);
            }
            let state = &self.blocks[block as usize];
            let has_parts = state.second.len() >= parts;
            if let Some(at) = self.next_paused(block)
                && !(has_parts && self.goes_before(block, state.paused[at].entity))
            {
                if !state.has_free_server() || !self.take_workers(block, pool) {
                    return started;
                }
                self.go_on(block, at);
                started = true;
                continue;
            }
            if state.waiting.len() == 0 {
                self.stop_asking(block, pool);
                return started;
            }
            if !has_parts {
                return started;
            }
            let has_worker = state.has_free_server() && self.take_workers(block, pool);
            if !has_worker && !self.interrupt(block) {
                return started;
            }
            for _ in 0..parts {
                let part = self.blocks[block as usize].second.take_first();
                let part = part.expect("there are enough");
                self.note_wait(block, part);
                let into = self.blocks[block as usize].waiting.first();
                self.use_up(block, part, into.expect("checked above"));
            }
            self.begin(block);
            started = true;
        }
    }

    /// A block with nobody waiting must not hold up the others in the line.
    fn stop_asking(&mut self, block: u32, pool: Option<(u32, u32)>) {
        let Some((pool, _)) = pool else {
            return;
        };
        let state = &mut self.pools[pool as usize];
        if let Some(at) = state.refused.iter().position(|&b| b == block) {
            state.refused.remove(at);
            self.tell_next(pool);
        }
    }

    /// After somebody has left the line of a pool: the next one may fit.
    fn tell_next(&mut self, pool: u32) {
        let state = &self.pools[pool as usize];
        if let Some(&next) = state.refused.front() {
            self.todo.push_back(next);
        } else {
            // Those without space to wait accept again when nobody is in line.
            self.todo.extend(state.users.iter().copied());
        }
    }

    /// Takes all workers for one entity at once, so partial holds cannot deadlock.
    /// Nobody overtakes a block that asked earlier.
    fn take_workers(&mut self, block: u32, pool: Option<(u32, u32)>) -> bool {
        let Some((pool, each)) = pool else {
            return true;
        };
        let now = self.clock.now().0;
        let state = &mut self.pools[pool as usize];
        let size = state.hours.now.unwrap_or(0);
        let first = state.refused.front().is_none_or(|&b| b == block);
        if first && state.used.value() + each <= size {
            state.refused.pop_front();
            state.used.set(now, state.used.value() + each);
            state.hours.note(now, state.used.value());
            // This block goes to the back.
            self.tell_next(pool);
            return true;
        }
        if !state.refused.contains(&block) {
            state.refused.push_back(block);
        }
        false
    }

    fn begin(&mut self, block: u32) {
        let now = self.clock.now();
        let state = &mut self.blocks[block as usize];
        let entity = state.waiting.take_first().expect("checked by the caller");
        let waited = seconds_between(self.entities.get(entity).since, now);
        state.stats.waiting_time.add(waited);
        state.working += 1;
        self.measure_wait(block, entity, waited);
        self.measure_work(block, entity, false);
        let needs_setup = self.take_tool(block, entity);
        let state = &mut self.blocks[block as usize];
        let stream = state
            .work
            .as_mut()
            .expect("a block that works has a stream");
        let (setup, time) = match &self.program.blocks[block as usize].kind {
            Kind::Delay { time, .. } => (0.0, *time),
            Kind::Service { time, setup, .. } => (if needs_setup { *setup } else { 0.0 }, *time),
            _ => unreachable!("only these work"),
        };
        let work = (self.program).draw(time, stream, self.entities.all(entity), &self.variables);
        let work = self.or_fail(block, work);
        let work = self.run_logic(block, Hook::Start, entity, work);
        self.cost_work(block, entity, true);
        let seconds = setup + work.expect("no time passes before work starts");
        self.note_job(block, entity, duration(seconds), duration(seconds));
        if let Some(watch) = &mut self.watch {
            let end = SimTime(now.0.saturating_add(duration(seconds).0));
            watch.begin(block, entity, now, end);
            watch.say(now, block, What::Starts, entity, waited);
            watch.say(now, block, What::WorkTime, entity, seconds);
        }
    }

    /// The next entity that wants to go and has not called a vehicle.
    fn next_to_go(&self, block: u32) -> Option<Handle> {
        let state = &self.blocks[block as usize];
        match state.role {
            Role::Store => state.waiting.first(),
            Role::Sink => None,
            Role::Step(_) => state.finished.get(state.called).copied(),
            // Without space in OUT, entities leave straight from their worker.
            _ => (state.finished.get(state.called))
                .or_else(|| state.held.get(state.called - state.finished.len()))
                .copied(),
        }
    }

    /// Hands one entity to a link, or calls a vehicle for it. False if there is
    /// none or all refuse it.
    fn send_one(&mut self, block: u32) -> bool {
        let Some(entity) = self.next_to_go(block) else {
            return false;
        };
        let Some(link) = self.choose_exit(block, entity) else {
            return false;
        };
        let &Link {
            to,
            travel,
            entrance,
            ride,
            belt,
            ..
        } = &self.program.links[link as usize];
        if let Some(ride) = ride {
            // Its place there is kept from now on, and it does not give up.
            self.blocks[to as usize].on_the_way += 1;
            self.entities.get(entity).gives_up = SimTime(u64::MAX);
            let state = &mut self.blocks[block as usize];
            if state.role == Role::Store {
                state.waiting.take_first();
                state.leaving.push_back(entity);
            } else {
                state.called += 1;
            }
            let call = Call {
                block,
                link,
                entity,
                since: self.clock.now(),
            };
            self.call_vehicle(ride.fleet, call);
            return true;
        }
        self.take_out(block, entity);
        if belt.is_some() {
            self.set_out(link, entity);
            self.get_on(link, entity);
        } else if travel == SimTime(0) {
            self.links[link as usize].trips += 1;
            self.cost_once(self.blocks.len() as u32 + link, Some(entity));
            self.enter(to, entity, entrance);
        } else {
            self.blocks[to as usize].on_the_way += 1;
            self.set_out(link, entity);
            self.schedule(self.blocks.len() as u32 + link, TRAVEL_ENDS, entity, travel);
        }
        true
    }

    /// An entity leaves its block, for a link.
    fn take_out(&mut self, block: u32, entity: Handle) {
        let now = self.clock.now();
        let state = &mut self.blocks[block as usize];
        state.left += 1;
        if state.role == Role::Store {
            // With a vehicle, or else it is the next one.
            if !take_from(&mut state.leaving, entity) {
                state.waiting.take_first();
            }
            let waited = seconds_between(self.entities.get(entity).since, now);
            state.stats.waiting_time.add(waited);
            self.measure_wait(block, entity, waited);
        } else if !take_from(&mut state.finished, entity) {
            take_from(&mut state.held, entity);
            if let Some(watch) = &mut self.watch {
                watch.end(block, entity);
            }
            let role = state.role;
            self.put_tool_back(block, entity);
            if let Role::Work {
                pool: Some((pool, each)),
                ..
            } = role
            {
                self.cost_free(entity);
                self.give_back(pool, each);
            }
        }
        self.entities.get(entity).exit = ANY_EXIT;
        self.goes(entity);
    }

    /// An entity begins to move over a link.
    fn set_out(&mut self, link: u32, entity: Handle) {
        let now = self.clock.now();
        self.entities.get(entity).since = now;
        let state = &mut self.links[link as usize];
        state.trips += 1;
        state.moving.set(now.0, state.moving.value() + 1);
        let element = self.blocks.len() as u32 + link;
        self.cost_once(element, Some(entity));
        self.cost_comes(element, entity);
        if let Some(watch) = &mut self.watch {
            let travel = self.program.links[link as usize].travel;
            watch.begin(
                element,
                entity,
                now,
                SimTime(now.0.saturating_add(travel.0)),
            );
        }
    }

    /// It has come to the end of a link.
    fn arrive_over(&mut self, link: u32, entity: Handle) {
        let now = self.clock.now().0;
        let state = &mut self.links[link as usize];
        state.moving.set(now, state.moving.value() - 1);
        let &Link { to, entrance, .. } = &self.program.links[link as usize];
        self.blocks[to as usize].on_the_way -= 1;
        if let Some(watch) = &mut self.watch {
            watch.end(self.blocks.len() as u32 + link, entity);
        }
        self.enter(to, entity, entrance);
    }

    /// The link that the next entity takes. When it has to wait, the block is
    /// put on the lists of all links and blocks that it waits for.
    fn choose_exit(&mut self, block: u32, entity: Handle) -> Option<u32> {
        let Block { exits, route, .. } = &self.program.blocks[block as usize];
        let wanted = self.entities.get(entity).exit;
        if wanted < NEAREST {
            // Those for an exit that is not there take the last one.
            let link = *exits.get(wanted as usize).or(exits.last())?;
            if self.is_open(link) {
                return Some(link);
            }
            self.wait_for(block, link);
            return None;
        }
        if wanted == ANY_EXIT && *route == Route::TakeTurns {
            // Strictly in turn, so it waits for one exit only.
            let turn = self.blocks[block as usize].next_exit;
            let link = *exits.get(turn)?;
            if self.is_open(link) {
                self.blocks[block as usize].next_exit = (turn + 1) % exits.len();
                return Some(link);
            }
            self.wait_for(block, link);
            return None;
        }
        let open = exits.iter().copied().filter(|&l| self.is_open(l));
        let link = |l: u32| &self.program.links[l as usize];
        let chosen = match (wanted, route) {
            (NEAREST, _) => open.min_by(|&a, &b| link(a).length.total_cmp(&link(b).length)),
            (SHORTEST, _) | (_, Route::ShortestQueue) => {
                open.min_by_key(|&l| self.line_behind(link(l).to))
            }
            _ => open.into_iter().next(),
        };
        if chosen.is_none() {
            for i in 0..exits.len() {
                let link = self.program.blocks[block as usize].exits[i];
                self.wait_for(block, link);
            }
        }
        chosen
    }

    /// How many wait at a block, and whether all are busy there. Nobody waits in
    /// a pass-through for long, such as the door of a subsystem, so there the
    /// line behind it counts as well.
    fn line_behind(&self, block: u32) -> (u32, bool) {
        let key = |block: u32| {
            let state = &self.blocks[block as usize];
            let stands = match state.role {
                Role::PassThrough => state.finished.len() as u32,
                _ => 0,
            };
            (
                state.expected() + state.on_belts + stands,
                !state.has_free_server(),
            )
        };
        let mut at = block;
        let mut line = key(at);
        // Pass-throughs can lead back to themselves.
        for _ in 0..MOST_DOORS {
            if !matches!(self.blocks[at as usize].role, Role::PassThrough) {
                break;
            }
            let exits = self.program.blocks[at as usize].exits.iter();
            let next = exits.map(|&l| self.program.links[l as usize].to);
            let Some(best) = next.min_by_key(|&to| key(to)) else {
                break;
            };
            at = best;
            let (waiting, busy) = key(at);
            line = (line.0 + waiting, busy);
        }
        line
    }

    fn is_open(&self, link: u32) -> bool {
        let found = &self.program.links[link as usize];
        if let Some(belt) = found.belt {
            return self.has_room(link, belt);
        }
        let moving = self.links[link as usize].moving.value();
        found.max_moving.is_none_or(|most| moving < most)
            && self.accepts(&self.blocks[found.to as usize])
    }

    fn accepts(&self, state: &State) -> bool {
        self.accepts_up_to(state, state.limit)
    }

    /// The same with another limit on those who wait there.
    fn accepts_up_to(&self, state: &State, limit: Option<u32>) -> bool {
        match state.role {
            Role::Sink => true,
            Role::Source | Role::Aside => false,
            // Nothing waits in a block that is off, except what was on its way.
            Role::PassThrough => state.finished.is_empty(),
            Role::Store | Role::Step(_) => limit.is_none_or(|most| state.expected() < most),
            Role::Work { pool, .. } => {
                let Some(limit) = limit else {
                    return true;
                };
                // An entity that can start at once needs no space to wait. Workers
                // of a pool may be gone when an entity arrives over a link; then
                // it waits all the same.
                let own = (state.hours.now).map_or(u32::MAX, |s| s.saturating_sub(state.busy()));
                let free = pool.map_or(own, |(pool, each)| {
                    let pool = &self.pools[pool as usize];
                    let size = pool.hours.now.unwrap_or(0);
                    let left = size.saturating_sub(pool.used.value()) / each;
                    if pool.refused.is_empty() { left } else { 0 }
                });
                state.expected() < limit.saturating_add(free)
            }
        }
    }

    fn wait_for(&mut self, block: u32, link: u32) {
        let found = &self.program.links[link as usize];
        let belt = found.belt;
        let full = belt.is_some()
            || found
                .max_moving
                .is_some_and(|most| self.links[link as usize].moving.value() >= most);
        let list = if full {
            &mut self.links[link as usize].refused
        } else {
            &mut self.blocks[found.to as usize].refused
        };
        if !list.contains(&block) {
            list.push_back(block);
        }
        if let Some(belt) = belt {
            self.await_room(link, belt);
        }
    }

    /// Lets blocks and conveyors that were refused here try again, one entity
    /// each in turn. Some conveyors have to wait longer than others.
    fn let_in(&mut self, block: u32) {
        loop {
            let refused = &self.blocks[block as usize].refused;
            let next = refused.iter().position(|&it| self.can_enter(it, block));
            let Some(next) = next.and_then(|at| self.blocks[block as usize].refused.remove(at))
            else {
                return;
            };
            if next & ON_BELT == 0 {
                self.send_one(next);
                self.todo.push_back(next);
            } else {
                self.get_off(next & !ON_BELT);
            }
        }
    }

    fn record(&mut self, block: u32) {
        let now = self.clock.now().0;
        let state = &mut self.blocks[block as usize];
        let waiting = state.all_waiting();
        let stats = &mut state.stats;
        stats.waiting.set(now, waiting);
        stats.working.set(now, state.working);
        stats.held.set(now, state.held.len() as u32);
        stats.finished.set(now, state.finished.len() as u32);
        let busy = state.working + state.held.len() as u32;
        state.hours.note(now, busy);
        if !state.counters.is_empty() {
            self.count_work(block);
        }
    }
}

impl State {
    fn new(
        index: u32,
        block: &Block,
        key: RunKey,
        program: &Program,
        downtimes: &hours::Downtimes,
    ) -> Self {
        let stream = |purpose: &str| {
            Some(Stream::new(StreamKey {
                seed: key.seed,
                replication: key.replication,
                element: &block.id,
                purpose,
            }))
        };
        let waiting = block.kind.waiting();
        let (mut servers, mut rules) = (None, Rules::default());
        let role = match &block.kind {
            Kind::Source(_) => Role::Source,
            Kind::Queue(_) => Role::Store,
            Kind::Delay { at_once, .. } => {
                servers = *at_once;
                Role::Work {
                    pool: None,
                    // Finished entities keep their place until they can leave.
                    max_finished: Some(0),
                    parts: 0,
                }
            }
            Kind::Service {
                workers,
                max_finished,
                parts,
                rules: its_rules,
                ..
            } => {
                rules = *its_rules;
                let pool = match *workers {
                    Workers::Own(count) => {
                        servers = Some(count);
                        None
                    }
                    Workers::FromPool { pool, per_entity } => Some((pool, per_entity)),
                };
                Role::Work {
                    pool,
                    max_finished: *max_finished,
                    parts: *parts,
                }
            }
            Kind::Step { step, .. } => Role::Step(*step),
            Kind::Sink => Role::Sink,
            Kind::PassThrough => Role::PassThrough,
            Kind::Schedule(_) | Kind::Downtime(_) | Kind::Fleet(_) | Kind::Storage(_) => {
                Role::Aside
            }
        };
        let can_stop = hours::can_stop(index, block, downtimes);
        let is_downtime = matches!(block.kind, Kind::Downtime(_));
        let (is_source, works) = (role == Role::Source, matches!(role, Role::Work { .. }));
        let draws = matches!(&block.kind, Kind::Source(source) if source.of.is_some()
            || !program.defaults.is_empty()
            || source.list.iter().flatten().any(|it| it.of.is_some()));
        let attributes = draws.then_some(&program.attributes);
        let chooses = matches!(role, Role::Step(Step::Select(Choice::Chance { .. })));
        Self {
            role,
            limit: waiting.limit,
            waiting: Line {
                order: waiting.order,
                ..Line::default()
            },
            second: Line::default(),
            on_the_way: 0,
            on_belts: 0,
            working: 0,
            hours: Hours::new(servers, rules.schedule.is_some()),
            places: rules
                .schedule
                .map_or(servers, |by| Some(program.most(by)))
                .unwrap_or(u32::MAX),
            can_stop,
            interrupts: rules.interrupts.is_some(),
            jobs: Vec::new(),
            paused: Vec::new(),
            changes_over: rules.changeover,
            tools: VecDeque::new(),
            counters: hours::counters(index, program, downtimes),
            outage: Outage::default(),
            level: 0.0,
            held: VecDeque::new(),
            finished: VecDeque::new(),
            refused: VecDeque::new(),
            next_exit: 0,
            logic: None,
            in_steps: 0,
            leaving: VecDeque::new(),
            called: 0,
            fleet: FleetState::new(block, program, key).map(Box::new),
            storage: StorageState::new(block, key).map(Box::new),
            asking: storage::asking(block),
            open: true,
            releasing: 0,
            choice: chooses.then(|| stream("choice")).flatten(),
            arrivals: if is_downtime {
                stream("between")
            } else {
                is_source.then(|| stream("arrivals")).flatten()
            },
            sizes: is_source.then(|| stream("size")).flatten(),
            coming: 0,
            next_row: 0,
            rush: is_source.then(|| stream("rush")).flatten(),
            work: (works || is_downtime).then(|| stream("work")).flatten(),
            patience: waiting.patience.and_then(|_| stream("patience")),
            values: (attributes.into_iter().flatten())
                .filter_map(|id| stream(&format!("attribute {id}")))
                .collect(),
            created: 0,
            entered: 0,
            left: 0,
            gave_up: 0,
            stats: Stats::default(),
        }
    }

    /// Entities that wait here, now or once they arrive.
    fn expected(&self) -> u32 {
        self.waiting.len() + self.leaving.len() as u32 + self.on_the_way + self.in_steps
    }

    /// A worker with a finished entity that cannot leave is not free.
    fn busy(&self) -> u32 {
        self.working + self.held.len() as u32
    }

    fn has_free_server(&self) -> bool {
        self.hours.now.is_none_or(|most| self.busy() < most)
    }

    /// More work than there is anyone for, and some of it can stop.
    fn is_over(&self) -> bool {
        !self.jobs.is_empty() && self.hours.now.is_some_and(|most| self.busy() > most)
    }

    fn all_waiting(&self) -> u32 {
        let calls = self.fleet.as_ref().map_or(0, |fleet| fleet.calls())
            + self.storage.as_ref().map_or(0, |storage| storage.jobs());
        let others = self.leaving.len() + self.paused.len();
        self.waiting.len() + self.second.len() + others as u32 + self.in_steps + calls
    }
}

fn own_workers(block: &Block) -> Option<u32> {
    match block.kind {
        Kind::Service {
            workers: Workers::Own(count),
            ..
        } => Some(count),
        _ => None,
    }
}

fn users_of(pool: u32, program: &Program) -> Vec<u32> {
    let takes_from = |block: &Block| matches!(block.kind, Kind::Service { workers: Workers::FromPool { pool: p, .. }, .. } if p == pool);
    (0..)
        .zip(&program.blocks)
        .filter(|(_, b)| takes_from(b))
        .map(|(i, _)| i)
        .collect()
}

/// With commas, for messages.
#[must_use]
pub fn grouped(number: u64) -> String {
    let digits = number.to_string();
    let mut text = String::new();
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            text.push(',');
        }
        text.push(digit);
    }
    text
}

fn duration(seconds: f64) -> SimTime {
    // The compiler allows no negative or endless times.
    SimTime::from_seconds(seconds).unwrap_or(SimTime(u64::MAX))
}

/// Takes an entity out of a line, usually the first one. False if it is not there.
fn take_from(line: &mut VecDeque<Handle>, entity: Handle) -> bool {
    if line.front() == Some(&entity) {
        line.pop_front();
        return true;
    }
    let at = line.iter().position(|&it| it == entity);
    at.and_then(|at| line.remove(at)).is_some()
}

fn seconds_between(from: SimTime, to: SimTime) -> f64 {
    SimTime(to.0 - from.0).as_seconds()
}

#[cfg(test)]
mod tests;
