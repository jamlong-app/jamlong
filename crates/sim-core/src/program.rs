//! A model ready to run: flat lists and numbers in seconds and metres, made by
//! `sim-compiler`. Blocks, links and pools refer to each other by position.

use crate::engine::Shows;
use crate::time::SimTime;
use std::collections::BTreeMap;
use std::sync::Arc;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Program {
    /// Time of day at which the run starts.
    pub start: SimTime,
    /// How long the run lasts.
    pub length: SimTime,
    pub blocks: Vec<Block>,
    pub links: Vec<Link>,
    pub pools: Vec<Pool>,
    /// IDs of the numbers that every entity has.
    pub attributes: Vec<String>,
    pub types: Vec<EntityType>,
    /// The states of all types, one type after the other.
    pub states: Vec<State>,
    /// Where vehicles keep apart.
    pub roads: Roads,
    pub words: Words,
    /// Values of settings that no single sampler gives.
    pub formulas: Vec<Vec<Term>>,
    /// The attributes of an entity without a type. If they are all 0, this can
    /// be empty.
    pub defaults: Vec<Sampler>,
    /// For each variable in the words: its ID, and its value when a run starts.
    pub variables: Vec<(String, Sampler)>,
    /// What the model measures besides the results that every block has.
    pub statistics: Vec<Statistic>,
    /// What things cost. Empty if nothing costs anything.
    pub costs: Vec<Cost>,
    /// See [`Downtime::also`].
    pub also_stops: Vec<Stops>,
    /// Names that logic counts under, and that formulas of statistics ask for.
    pub asked_names: Vec<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Statistic {
    /// ID in the document.
    pub id: String,
    pub measured: Measured,
    /// Only entities of this type.
    pub of: Option<u32>,
    /// Says how many of the values are not above it.
    pub target: Option<f64>,
    /// Workers busy are always a share.
    pub shows: Shows,
}

/// What one block, link or pool costs, in the currency of the model.
#[derive(Clone, Debug, PartialEq)]
pub struct Cost {
    /// ID in the document.
    pub id: String,
    pub place: Place,
    /// One worker for one hour, or 0.
    pub hour: f64,
    /// Nobody pays them while they have nothing to do.
    pub only_at_work: bool,
    /// Each entity once, or each stop. Never random.
    pub each: Option<Sampler>,
    /// One entity that is there for one hour, with the values that it has when it
    /// goes. Never random.
    pub keep: Option<Sampler>,
    /// Planned for the whole run. Only for reports.
    pub budget: Option<f64>,
}

/// A position in the program. Fleets have their costs at their pool.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Place {
    Block(u32),
    Link(u32),
    Pool(u32),
}

/// Blocks and pools are positions in the program. Times are in seconds.
#[derive(Clone, Debug, PartialEq)]
pub enum Measured {
    /// From creation to a Sink.
    InModel,
    /// From the first time at one of the first blocks to the first time after
    /// that at one of the others.
    Between { from: Vec<u32>, to: Vec<u32> },
    /// Each time that it waits there.
    Waiting(Vec<u32>),
    /// Each time that it is worked on, with all stops in between.
    Work(Vec<u32>),
    /// How many there are, on average over time.
    There(Vec<u32>),
    /// The share of the time that the workers of all these work.
    Busy { blocks: Vec<u32>, pools: Vec<u32> },
    /// What all of these rows of [`Program::costs`] cost together.
    Cost(Vec<u32>),
    /// What each entity that leaves at a Sink has cost.
    CostOfEntity,
    /// Works with the others.
    Formula(Vec<Term>),
    /// Something is wrong with it, which does not stop a run.
    Nothing,
}

/// What a formula can ask about a statistic.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Asked {
    Average,
    Smallest,
    Largest,
    Orders,
    Within,
    /// Of a cost.
    Total,
}

impl Program {
    /// Everything that a Downtime stops.
    pub fn stops(&self, downtime: &Downtime) -> impl Iterator<Item = Stops> {
        let (from, to) = downtime.also;
        let others = &self.also_stops[from as usize..to as usize];
        std::iter::once(downtime.stops).chain(others.iter().copied())
    }
}

/// What logic knows from the model.
///
/// Every value in a run is a number. Yes is 1 and no is 0, and a text is its
/// position in `texts`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Words {
    /// What scripts call each attribute of the program.
    pub fields: Vec<String>,
    /// What each of them holds. One that is not here is a number.
    pub holds: Vec<Holds>,
    /// The texts that the model has. The first one is empty.
    pub texts: Vec<String>,
    /// Names for numbers that stay the same during a run.
    pub constants: Vec<(String, f64)>,
    /// Values of the whole model that logic can change.
    pub variables: Vec<(String, Holds)>,
    pub tables: Vec<Table>,
    /// The name of each type of the program.
    pub types: Vec<String>,
    /// The names that states have. Those of different types may share one.
    pub states: Vec<String>,
    /// What the arrows between states listen to.
    pub messages: Vec<String>,
    pub functions: Vec<SharedFunction>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum Holds {
    /// Also a time, in seconds.
    #[default]
    Number,
    YesNo,
    Text,
    /// One of these texts.
    Choice(Vec<u32>),
}

/// Rows that formulas look up by their key.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Table {
    /// What formulas call it.
    pub name: String,
    pub columns: Vec<(String, Holds)>,
    /// Which column is the key. Without one there is nothing to look up.
    pub key: Option<u32>,
    /// The value of each column in each row, one row after the other.
    pub values: Vec<f64>,
    /// The row of each key, by the bits of the number.
    pub rows: BTreeMap<u64, u32>,
}

impl Table {
    /// The values of the row with this key.
    #[must_use]
    pub fn row(&self, key: f64) -> Option<&[f64]> {
        // There are two zeros, but only one key 0.
        let row = *self.rows.get(&(key + 0.0).to_bits())? as usize;
        let width = self.columns.len();
        self.values.get(row * width..(row + 1) * width)
    }

    /// `key` is for people.
    #[must_use]
    pub fn no_row(&self, key: &str) -> String {
        format!("There is no row {key} in {}", self.name)
    }
}

/// Logic with a name, which every block can use.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SharedFunction {
    pub name: String,
    pub inputs: Vec<String>,
    /// Luau, without its first and last line.
    pub body: String,
}

impl Program {
    /// The largest number of a Schedule.
    #[must_use]
    pub fn most(&self, schedule: u32) -> u32 {
        let Kind::Schedule(steps) = &self.blocks[schedule as usize].kind else {
            return 0;
        };
        steps.iter().fold(0.0_f64, |most, it| most.max(it.1)) as u32
    }
}

/// Entities of a type differ from others in the values of their attributes.
#[derive(Clone, Debug, PartialEq)]
pub struct EntityType {
    pub id: String,
    /// In the order of the attributes of the program.
    pub values: Vec<Sampler>,
    /// The state in which its entities begin, if it has states.
    pub start: Option<u32>,
}

/// An entity is in one state that has none inside, and in all those around it.
#[derive(Clone, Debug, PartialEq)]
pub struct State {
    /// ID in the document, for random streams and for reports.
    pub id: String,
    /// The type that has it.
    pub of: u32,
    /// Position of its name in the words.
    pub name: u32,
    pub inside: Option<u32>,
    /// If it has states inside: the one in which entities begin.
    pub start: Option<u32>,
    pub enter: Option<Flow>,
    pub leave: Option<Flow>,
    /// The first one that can go is taken. Arrows of inner states come first.
    pub arrows: Vec<Arrow>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Arrow {
    pub to: u32,
    pub when: When,
    /// It goes only if this is not 0.
    pub test: Option<Flow>,
    /// Goes on in the states where the entity was last, inside of `to`.
    pub back: bool,
    pub steps: Option<Flow>,
}

/// What lets an entity take an arrow.
#[derive(Clone, Debug, PartialEq)]
pub enum When {
    /// Seconds after it came into the state.
    After(Sampler),
    /// Times an hour, on average. Found again when something of the entity
    /// changes.
    Chance(Flow),
    /// As soon as the test is true.
    Test,
    /// When it gets this one of the messages in the words.
    Message(u32),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Block {
    /// ID in the document, for random streams and for reports.
    pub id: String,
    pub kind: Kind,
    /// Links that leave this block, in the order of their IDs.
    pub exits: Vec<u32>,
    pub route: Route,
    /// What the user added to it.
    pub logic: Option<Logic>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    Source(Source),
    Queue(Waiting),
    Delay {
        waiting: Waiting,
        time: Sampler,
        at_once: Option<u32>,
    },
    Service {
        waiting: Waiting,
        time: Sampler,
        setup: f64,
        workers: Workers,
        max_finished: Option<u32>,
        /// Entities from its second entrance that become part of each one from
        /// the first. 0 for a Service that has only one entrance.
        parts: u32,
        rules: Rules,
    },
    /// Takes no time by itself, but may have to wait for something.
    Step {
        waiting: Waiting,
        step: Step,
    },
    Sink,
    /// A number that changes at these times since the start of the run. The
    /// first is 0. Others follow it: how many workers there are, how many
    /// entities arrive in an hour, or whether a gate is open.
    Schedule(Vec<(SimTime, f64)>),
    Downtime(Downtime),
    Fleet(Fleet),
    Storage(Storage),
    /// A block that is turned off. Entities pass straight through.
    PassThrough,
}

impl Kind {
    /// How entities wait there. Without limits where they do not.
    #[must_use]
    pub fn waiting(&self) -> Waiting {
        match self {
            Self::Queue(waiting)
            | Self::Delay { waiting, .. }
            | Self::Service { waiting, .. }
            | Self::Step { waiting, .. } => *waiting,
            _ => Waiting::default(),
        }
    }

    /// The Schedule that it follows.
    #[must_use]
    pub fn schedule(&self) -> Option<u32> {
        match self {
            Self::Source(source) => source.schedule,
            Self::Service { rules, .. } => rules.schedule,
            Self::Step {
                step: Step::OpenWhile { schedule },
                ..
            } => Some(*schedule),
            _ => None,
        }
    }
}

/// What makes a Service more than a line with workers.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Rules {
    /// Setup is only for an entity of another type than the one before.
    pub changeover: bool,
    /// Whoever goes first in the line also goes before work that has begun,
    /// and this happens to that work.
    pub interrupts: Option<AtStop>,
    /// Says how many of its own workers there are.
    pub schedule: Option<u32>,
    pub at_end: AtStop,
}

/// What happens to work when its worker has to stop.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum AtStop {
    /// It is done first.
    #[default]
    Finish,
    /// It goes on later, with the time that was left.
    Resume,
    /// It begins again later.
    Restart,
}

/// Takes workers away for a while, again and again.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Downtime {
    pub stops: Stops,
    /// The other places of a group, which stop at the same time. They are in
    /// [`Program::also_stops`], from the first of these positions up to the
    /// second one.
    pub also: (u32, u32),
    /// How many workers it takes away. Absent for all of them.
    pub units: Option<u32>,
    /// From the end of one to the start of the next.
    pub every: Sampler,
    pub lasts: Sampler,
    /// `every` counts only the time in which its block works.
    pub while_working: bool,
    pub at_stop: AtStop,
    /// Pool and number of workers that the repair needs.
    pub crew: Option<(u32, u32)>,
}

/// Vehicles that carry entities over links, one each. No entity enters it.
#[derive(Clone, Debug, PartialEq)]
pub struct Fleet {
    /// The pool that counts its vehicles.
    pub pool: u32,
    /// Of an empty vehicle, in metres per second. With a load, the time is that
    /// of the link.
    pub speed: f64,
    pub load: Sampler,
    pub unload: Sampler,
    pub next: NextCall,
    pub sends: Sends,
    /// Whether vehicles without work drive back to the first stop.
    pub goes_home: bool,
    pub battery: Option<Battery>,
    /// Where the vehicles stop, in metres on the floor. All begin at the first.
    /// Only for the screen: the engine uses the distances.
    pub stops: Vec<(f64, f64)>,
    /// Metres from each stop to each, one row after the other.
    pub distances: Vec<f64>,
    /// If vehicles keep apart: the way from one stop to another. Where there is
    /// none, they pass each other.
    pub ways: Option<Arc<BTreeMap<(u32, u32), Way>>>,
}

impl Fleet {
    #[must_use]
    pub fn distance(&self, from: u32, to: u32) -> f64 {
        self.distances[from as usize * self.stops.len() + to as usize]
    }
}

/// The paths of all floors on which vehicles keep apart. A path is cut into
/// sections with room for one vehicle each. Where paths meet, there is a
/// crossing between their sections. Paths that are too short for a vehicle to
/// stand on belong to a crossing.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Roads {
    pub lanes: Vec<Lane>,
    pub sections: u32,
    pub crossings: u32,
    pub aisles: u32,
}

/// One direction of a path, or of several paths behind each other.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Lane {
    /// In metres, from the point where it begins to the one where it ends.
    pub length: f64,
    /// Where its first section begins, and how long each one is.
    pub start: f64,
    pub section: f64,
    /// How many there are, and the number of the first. Without any, all of it
    /// lies in a crossing.
    pub sections: u32,
    pub first: u32,
    /// The crossings at both ends.
    pub crossings: [Option<u32>; 2],
    /// Only one direction at a time can use an aisle. This is the aisle, and
    /// which direction this is.
    pub aisle: Option<(u32, bool)>,
}

/// A way of a vehicle from one stop to another.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Way {
    /// Each lane, with the metres along it where the vehicle gets on and off.
    pub lanes: Vec<(u32, f64, f64)>,
    /// Metres beside the paths, before and after.
    pub before: f64,
    pub after: f64,
}

/// A part of a way after which a vehicle can stand and wait.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Leg {
    /// The part of the way that is done then, from 0 to 1.
    pub end: f64,
    /// Where it drives, and waits then if this is not the end of the way.
    pub section: Option<u32>,
    /// What it passes before, or where it stands at the end of the way.
    pub crossing: Option<u32>,
    pub aisle: Option<(u32, bool)>,
}

impl Roads {
    /// Adds the legs of a way.
    pub fn legs(&self, way: &Way, legs: &mut Vec<Leg>) {
        /// Shorter pieces only come from rounding.
        const LEAST: f64 = 1e-9;
        let first = legs.len();
        let mut done = way.before;
        // The crossing that it comes through.
        let mut crossing = None;
        for (i, &(lane, on, off)) in way.lanes.iter().enumerate() {
            let lane = &self.lanes[lane as usize];
            let is_last = i + 1 == way.lanes.len();
            let begin = done - on;
            let end = lane.start + f64::from(lane.sections) * lane.section;
            // Where points lie at the same place, a crossing has no length. Who
            // gets on at the very beginning of the lane passes it all the same.
            if on < lane.start.max(LEAST) {
                crossing = lane.crossings[0];
            }
            for k in 0..lane.sections {
                let from = lane.start + f64::from(k) * lane.section;
                let to = if k + 1 == lane.sections {
                    end
                } else {
                    from + lane.section
                };
                if to - on > LEAST && off - from > LEAST {
                    legs.push(Leg {
                        end: begin + to.min(off),
                        section: Some(lane.first + k),
                        crossing: crossing.take(),
                        aisle: lane.aisle,
                    });
                }
            }
            done = begin + off;
            // It ends in a crossing, which is not in the aisle.
            let is_behind = off - end > LEAST;
            if is_last && (is_behind || crossing.is_some()) {
                let at = if is_behind { lane.crossings[1] } else { None };
                legs.push(Leg {
                    end: done,
                    section: None,
                    crossing: at.or(crossing),
                    aisle: None,
                });
            }
        }
        let all = done + way.after;
        for leg in &mut legs[first..] {
            leg.end = if all > 0.0 { leg.end / all } else { 1.0 };
        }
        if let Some(last) = legs[first..].last_mut() {
            last.end = 1.0;
        }
    }
}

/// The call that a vehicle takes when it is free. The oldest, if it is the same.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum NextCall {
    #[default]
    Oldest,
    Nearest,
    RushFirst,
}

/// The vehicle that goes, if several are free. The first, if it is the same.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Sends {
    #[default]
    Nearest,
    LongestIdle,
    /// The one that drove least.
    LeastUsed,
}

/// Only driving uses it. It is always filled up.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Battery {
    /// Driving time when it is full.
    pub lasts: SimTime,
    /// Seconds to charge it from empty to full.
    pub charge: f64,
    /// A vehicle with less than this share goes to charge after its work.
    pub below: f64,
    /// How many can charge at once.
    pub chargers: Option<u32>,
}

/// How a fleet serves a link: at which of its stops it picks up and puts down.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ride {
    /// The block of the fleet.
    pub fleet: u32,
    pub pick_up: u32,
    pub put_down: u32,
    /// Whether vehicles that keep apart do so here, too.
    pub on_paths: bool,
}

/// Racks along one aisle, and machines that fill and empty them. No entity
/// enters it by a link: a Store hands it over, and a Retrieve asks for it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Storage {
    /// The pool that counts its places.
    pub pool: u32,
    /// One rack, or two that face each other.
    pub sides: u32,
    /// Places next to each other in a rack.
    pub bays: u32,
    /// Places above each other.
    pub levels: u32,
    /// Of one place, in metres.
    pub width: f64,
    pub height: f64,
    pub put: PutAt,
    pub take: TakeFirst,
    /// Entities that are there when the run starts, and their type. Without
    /// one, the types of the program take turns.
    pub stock: u32,
    pub stock_of: Option<u32>,
    /// Without any, nothing here takes time.
    pub machines: Option<Machines>,
}

impl Storage {
    /// Where all machines begin, take over and hand over: at the floor, at the
    /// end of the racks.
    pub const FRONT: u32 = u32::MAX;

    #[must_use]
    pub fn places(&self) -> u32 {
        self.sides * self.bays * self.levels
    }

    /// Metres along the aisle and above the floor. Places are counted over the
    /// two sides first, then along the aisle, and then upwards.
    #[must_use]
    pub fn position(&self, place: u32) -> (f64, f64) {
        if place == Self::FRONT {
            return (0.0, 0.0);
        }
        let bay = place / self.sides;
        (
            (f64::from(bay % self.bays) + 0.5) * self.width,
            f64::from(bay / self.bays) * self.height,
        )
    }

    /// Seconds that a machine needs from one place to another.
    #[must_use]
    pub fn travel(&self, from: u32, to: u32) -> f64 {
        let Some(machines) = self.machines else {
            return 0.0;
        };
        let ((x, y), (to_x, to_y)) = (self.position(from), self.position(to));
        let across = (to_x - x).abs() / machines.across;
        if machines.lifts_while_moving {
            return across.max((to_y - y).abs() / machines.up);
        }
        // Down to the floor first, unless it stays in front of the same bay.
        let metres = if x == to_x {
            (to_y - y).abs()
        } else {
            y + to_y
        };
        across + metres / machines.up
    }
}

/// What moves entities between the front and their places, one each.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Machines {
    pub count: u32,
    /// Metres per second.
    pub across: f64,
    pub up: f64,
    /// Whether it does both at once, as a crane does.
    pub lifts_while_moving: bool,
    /// To pick up an entity, and again to put it down.
    pub handling: Sampler,
    pub next: NextJob,
}

/// Which free place an entity gets.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum PutAt {
    /// The fastest to reach from the front.
    #[default]
    Nearest,
    Random,
}

/// Which entity comes out, if several would do.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum TakeFirst {
    /// The one that has been there for the longest time.
    #[default]
    Oldest,
    Newest,
    Nearest,
}

/// What a machine does when it is free and there is something to put away and
/// something to fetch.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum NextJob {
    /// Whoever asked first.
    #[default]
    Oldest,
    FetchFirst,
    /// The other of the two, to come back with something on every trip.
    TakeTurns,
}

/// What a Retrieve asks for.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Wants {
    #[default]
    Any,
    /// The type of the entity that asks.
    SameType,
    Type(u32),
}

/// How a block gets entities out of a Storage.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Retrieve {
    pub storage: u32,
    pub wants: Wants,
    /// Nobody has to ask: it fetches as long as it has space for what is ready.
    pub by_itself: bool,
    /// What was stored goes on, and the entity that asked is used up. Otherwise
    /// it is the other way round.
    pub gives_stored: bool,
    /// How many are on their way out or wait for space ahead.
    pub max_finished: Option<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stops {
    Block(u32),
    /// Its workers finish what they do.
    Pool(u32),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Step {
    /// Sends each entity to one of its exits.
    Select(Choice),
    /// Waits until this many are here. Then all of them go.
    Hold {
        release_at: u32,
    },
    /// Open for `open` nanoseconds, once in each `every`. It starts open.
    Gate {
        every: SimTime,
        open: SimTime,
    },
    /// Open while the number of a Schedule is above 0.
    OpenWhile {
        schedule: u32,
    },
    /// Packs this many entities into a load.
    Batch {
        size: u32,
    },
    /// Takes a load apart. Other entities pass.
    Unbatch,
    /// The entity takes the first exit, and this many copies the second.
    Split {
        copies: u32,
    },
    /// One from each entrance: the first goes on, the second is used up.
    Combine,
    /// One from each entrance: each leaves by its own exit.
    Match,
    /// Each entity from the first entrance takes along up to this many that
    /// wait at the second.
    PickUp {
        most: u32,
    },
    /// What an entity took along takes the second exit.
    DropOff,
    /// Waits for units of a pool and takes them along.
    Seize {
        pool: u32,
        each: u32,
    },
    /// Gives back all that the entity has from this pool.
    Release {
        pool: u32,
    },
    StartTimer,
    /// Measures the time since the entity passed that block.
    StopTimer {
        start: u32,
    },
    /// Its entities wait for a place in a Storage, and leave no other way.
    Store {
        storage: u32,
    },
    Retrieve(Retrieve),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Choice {
    /// By the route of the block, when there is space.
    Route,
    /// Those in a rush take the first exit, all others the second.
    RushFirst,
    /// This share, from 0 to 1, takes the first exit. The others are divided
    /// evenly over the rest.
    Chance { share: f64 },
    /// Entities of this type take the first exit, all others the second.
    Type { of: u32 },
    /// Those with at least this much of an attribute take the first exit, all
    /// others the second.
    AtLeast { attribute: u32, value: f64 },
    /// Those in this state take the first exit, all others the second.
    State { state: u32 },
}

#[derive(Clone, Debug, PartialEq)]
pub struct Source {
    pub every: Sampler,
    /// Rounded to a whole number.
    pub at_a_time: Sampler,
    /// From 0 to 1.
    pub rush_share: f64,
    pub start_after: f64,
    pub stop_after: Option<u32>,
    /// Position in the types of the program.
    pub of: Option<u32>,
    /// Says how many arrive in an hour. `every` then has a mean of 1, and says
    /// only how much the times vary.
    pub schedule: Option<u32>,
    /// Exactly these arrive, one after the other, instead of all of the above
    /// except `rush_share` and `stop_after`.
    pub list: Option<Vec<Arrival>>,
}

/// One entity of a list.
#[derive(Clone, Debug, PartialEq)]
pub struct Arrival {
    /// Seconds after the start of the run.
    pub at: f64,
    /// Position in the types of the program.
    pub of: Option<u32>,
    /// Attributes that differ from those of the type.
    pub values: Vec<(u32, f64)>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Waiting {
    pub limit: Option<u32>,
    pub order: Order,
    pub patience: Option<Patience>,
}

/// Entities leave the line when they have waited this long.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Patience {
    pub time: Sampler,
    /// The block where they go on. Without one they leave the model.
    pub to: Option<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Workers {
    Own(u32),
    FromPool { pool: u32, per_entity: u32 },
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Order {
    #[default]
    FirstCome,
    NewestFirst,
    RushFirst,
    /// By the value of an attribute. First come, if it is the same.
    HighestFirst(u32),
    LowestFirst(u32),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Route {
    #[default]
    ShortestQueue,
    TakeTurns,
    FirstWithSpace,
}

/// Moments at which the logic of a user runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Hook {
    Create,
    Arrive,
    /// The work time is drawn, and can still change.
    Start,
    Finish,
    Leave,
}

impl Hook {
    pub const ALL: [Self; 5] = [
        Self::Create,
        Self::Arrive,
        Self::Start,
        Self::Finish,
        Self::Leave,
    ];

    /// The name of its function in a script.
    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::Create => "on_create",
            Self::Arrive => "on_arrive",
            Self::Start => "on_start",
            Self::Finish => "on_finish",
            Self::Leave => "on_leave",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Logic {
    Flow(Flow),
    /// Luau, with a function for each hook.
    Script(String),
}

/// Steps of a diagram as a list of instructions for a machine with a stack.
/// Yes and no are 1 and 0.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Flow {
    /// Where each hook starts, in the order of [`Hook::ALL`].
    pub starts: [Option<u32>; 5],
    pub code: Vec<Op>,
    /// The step that each instruction belongs to, numbered from 1.
    pub steps: Vec<u32>,
    /// How many helper values an entity has while it is in a hook.
    pub locals: u32,
    pub texts: Vec<String>,
    /// Shared functions whose steps stand among these instructions, with where
    /// they begin and end. One inside another comes after it.
    pub inside: Vec<(String, u32, u32)>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Op {
    Number(f64),
    Read(Field),
    /// The name of its type or state, as a text.
    Name(Field),
    /// Whether the entity is in a state with this name, or in one inside it.
    IsIn(u32),
    Local(u32),
    /// The value of this column in this table, in the row with the key that is
    /// on the stack.
    Look {
        table: u32,
        column: u32,
    },
    Not,
    Negate,
    Binary(Binary),
    /// With this many values from the stack.
    Call(Function, u32),
    /// Jumps if the value is no, and takes it off the stack otherwise.
    AndThen(u32),
    /// Jumps if the value is yes, and takes it off the stack otherwise.
    OrElse(u32),
    /// Goes on with yes, and jumps with no.
    Decide(u32),
    /// The same inside a shared function, where nobody counts.
    Choose(u32),
    /// Runs the shared function at this position as a script, with this many
    /// values from the stack. If it `gives`, its result goes there.
    Shared {
        function: u32,
        values: u32,
        gives: bool,
    },
    /// Takes a value off the stack.
    Drop,
    Jump(u32),
    Set(Field),
    SetLocal(u32),
    /// To the exit whose number, from 1, is on the stack.
    SendTo,
    SendToShortest,
    SendToNearest,
    Count(u32),
    Record(u32),
    Print(Print),
    /// Tells the entity this one of the messages in the words.
    Message(u32),
    Wait,
    Seize {
        pool: u32,
        each: u32,
    },
    Release {
        pool: u32,
    },
    End,
}

/// What an entity knows about itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Field {
    Rush,
    /// Seconds since it was created.
    Age,
    /// From 1, in the order of creation.
    Number,
    /// Position in the types of the program, or -1.
    Type,
    /// Position of the name of its innermost state in the words, or -1.
    State,
    /// In seconds, when work starts.
    WorkTime,
    Attribute(u32),
    /// Not of the entity, but of the whole model: one of the variables.
    Variable(u32),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Binary {
    Add,
    Subtract,
    Multiply,
    Divide,
    Modulo,
    Less,
    AtMost,
    More,
    AtLeast,
    Equal,
    Different,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Print {
    /// One of the texts of the flow.
    Text(u32),
    Number,
    YesNo,
    /// The text on the stack.
    Word,
}

/// Entities that one arrival can bring.
pub const MOST_AT_ONCE: u32 = 100_000;
/// In a list of values with their shares.
pub const MOST_VALUES: u32 = 1000;

/// Functions that logic can use, with the names that scripts know.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Function {
    Random,
    Exponential,
    Uniform,
    Triangular,
    Normal,
    Lognormal,
    Gamma,
    Erlang,
    Weibull,
    Poisson,
    Values,
    Seconds,
    Minutes,
    Hours,
    TimeOfDay,
    WaitingAt,
    DistanceTo,
    Min,
    Max,
    Floor,
    Ceil,
    Round,
    Abs,
    Sqrt,
}

impl Function {
    /// With the fewest and the most values that each takes.
    pub const ALL: [(Self, &'static str, u32, u32); 24] = [
        (Self::Random, "math.random", 0, 2),
        (Self::Exponential, "exponential", 1, 1),
        (Self::Uniform, "uniform", 2, 2),
        (Self::Triangular, "triangular", 3, 3),
        (Self::Normal, "normal", 2, 2),
        (Self::Lognormal, "lognormal", 2, 2),
        (Self::Gamma, "gamma", 2, 2),
        (Self::Erlang, "erlang", 2, 2),
        (Self::Weibull, "weibull", 2, 2),
        (Self::Poisson, "poisson", 1, 1),
        (Self::Values, "values", 2, 2 * MOST_VALUES),
        (Self::Seconds, "seconds", 1, 1),
        (Self::Minutes, "minutes", 1, 1),
        (Self::Hours, "hours", 1, 1),
        (Self::TimeOfDay, "time_of_day", 0, 0),
        (Self::WaitingAt, "waiting_at", 1, 1),
        (Self::DistanceTo, "distance_to", 1, 1),
        (Self::Min, "math.min", 1, 9),
        (Self::Max, "math.max", 1, 9),
        (Self::Floor, "math.floor", 1, 1),
        (Self::Ceil, "math.ceil", 1, 1),
        (Self::Round, "math.round", 1, 1),
        (Self::Abs, "math.abs", 1, 1),
        (Self::Sqrt, "math.sqrt", 1, 1),
    ];

    /// Whether it gives something else each time.
    #[must_use]
    pub const fn is_random(self) -> bool {
        matches!(
            self,
            Self::Random
                | Self::Exponential
                | Self::Uniform
                | Self::Triangular
                | Self::Normal
                | Self::Lognormal
                | Self::Gamma
                | Self::Erlang
                | Self::Weibull
                | Self::Poisson
                | Self::Values
        )
    }
}

/// One step of working out a value. Each takes what it needs from the end of a
/// list of numbers, and puts its result there.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Term {
    Number(f64),
    /// What the entity has.
    Attribute(u32),
    /// What a variable of the model is now.
    Variable(u32),
    /// The value of this column in this table, in the row with the key before it.
    Look {
        table: u32,
        column: u32,
    },
    /// Something about one of the statistics. Those after the last one are
    /// [`Program::asked_names`]. Only formulas of statistics have this.
    Ask(Asked, u32),
    Negate,
    Binary(Binary),
    /// With this many values.
    Call(Function, u32),
}

/// How to draw a number of seconds, or another value of a setting.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Sampler {
    Constant(f64),
    Exponential {
        mean: f64,
    },
    Uniform {
        min: f64,
        max: f64,
    },
    Triangular {
        min: f64,
        mode: f64,
        max: f64,
    },
    Normal {
        mean: f64,
        deviation: f64,
    },
    /// The value that the entity has, this many times. Never random.
    Attribute {
        attribute: u32,
        times: f64,
    },
    /// One of [`Program::formulas`].
    Formula(u32),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Link {
    pub id: String,
    pub from: u32,
    pub to: u32,
    /// In metres.
    pub length: f64,
    /// Time to travel it.
    pub travel: SimTime,
    pub max_moving: Option<u32>,
    /// Where it ends, for a block with two entrances: 0 for the first.
    pub entrance: u32,
    /// Entities wait for a vehicle, and do not move by themselves.
    pub ride: Option<Ride>,
    /// It is a conveyor. Then `travel` is without the room of one entity, and
    /// `max_moving` does not count.
    pub belt: Option<Belt>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Belt {
    /// How long it takes to move by the room of one entity. Never 0.
    pub pitch: SimTime,
    /// How many have room, at least 1.
    pub places: u32,
    /// When the first one has to wait, the others move on until they touch.
    /// Otherwise the whole belt stops.
    pub closes_up: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pool {
    pub id: String,
    pub size: u32,
    /// False for places in an area, which nobody works in.
    pub workers: bool,
    /// Says how many there are, instead of `size`.
    pub schedule: Option<u32>,
}
