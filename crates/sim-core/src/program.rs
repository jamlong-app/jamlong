//! A model ready to run: flat lists and numbers in seconds and metres, made by
//! `sim-compiler`. Blocks, links and pools refer to each other by position.

use crate::time::SimTime;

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
}

#[derive(Clone, Debug, PartialEq)]
pub struct Block {
    /// ID in the document, for random streams and for reports.
    pub id: String,
    pub kind: Kind,
    /// Links that leave this block, in the order of their IDs.
    pub exits: Vec<u32>,
    pub route: Route,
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
}

#[derive(Clone, Debug, PartialEq)]
pub struct Source {
    pub every: Sampler,
    pub at_a_time: u32,
    /// From 0 to 1.
    pub rush_share: f64,
    pub start_after: f64,
    pub stop_after: Option<u32>,
    /// Position in the types of the program.
    pub of: Option<u32>,
    /// Says how many arrive in an hour. `every` then has a mean of 1, and says
    /// only how much the times vary.
    pub schedule: Option<u32>,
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

/// How to draw a number of seconds.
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
    /// The value that the entity has, this many times. Never random.
    Attribute {
        attribute: u32,
        times: f64,
    },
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
