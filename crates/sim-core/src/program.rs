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
    },
    Sink,
    /// A block that is turned off. Entities pass straight through.
    PassThrough,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Source {
    pub every: Sampler,
    pub at_a_time: u32,
    /// From 0 to 1.
    pub rush_share: f64,
    pub start_after: f64,
    pub stop_after: Option<u32>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Waiting {
    pub limit: Option<u32>,
    pub order: Order,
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
    Exponential { mean: f64 },
    Uniform { min: f64, max: f64 },
    Triangular { min: f64, mode: f64, max: f64 },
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
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pool {
    pub id: String,
    pub size: u32,
}
