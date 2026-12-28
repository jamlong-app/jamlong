//! What a run shows on screen: who is where, and what happened.
//!
//! It only listens. A watched run has the same trace as any other, and a run
//! that nobody watches pays nothing for it.

use super::Handle;
use crate::time::SimTime;
use std::collections::{BTreeMap, VecDeque};

/// Older lines are dropped, so a long run does not fill the memory. The same run
/// again gives them back, see [`super::Simulation::keep_lines`].
const MOST_LINES: usize = 100_000;
const EMPTY: Handle = Handle::MAX;

/// What a line of the log says. Hosts put it into words.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum What {
    /// An entity was created.
    Arrives,
    /// Seconds until the next one, as drawn.
    NextArrival,
    Enters,
    /// Work begins, after waiting for these seconds.
    Starts,
    /// How long it will take, as drawn, with the setup.
    WorkTime,
    Done,
    /// Work is done, but the entity cannot leave its worker.
    Blocked,
    /// It leaves the model, these seconds after it was created.
    Leaves,
    /// A copy was made.
    Copied,
    /// A load was made of this many entities.
    Packed,
    /// A load was taken apart.
    Unpacked,
    /// It became a part of another one.
    UsedUp,
    /// Another one took it along.
    PickedUp,
    /// It got off again.
    PutDown,
    /// Seconds since the Start timer.
    Timed,
    /// A Gate. No entity belongs to these.
    Opens,
    Closes,
    /// It leaves the line, after waiting for these seconds.
    GivesUp,
    /// Its work is interrupted, with these seconds left to do.
    Stops,
    GoesOn,
    /// A Schedule: the number from now on. An entity: the state that it is in
    /// now is the element.
    Changes,
    /// A Downtime.
    Breaks,
    Repaired,
    /// Logic wrote a text. See [`super::Simulation::written`].
    Writes,
    /// A decision in its logic: the number of the step.
    Yes,
    No,
    /// A Fleet: an entity waits for a vehicle.
    Calls,
    /// A vehicle has come for it, after these seconds.
    Collected,
    Delivered,
    /// A vehicle goes on charging for these seconds. No entity belongs to it.
    Charges,
    /// A Storage: it is in its place now.
    Stored,
    /// It left its place, after these seconds there.
    TakenOut,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Line {
    pub time: SimTime,
    /// Blocks first, then links and then states, as in events.
    pub element: u32,
    pub what: What,
    /// Entities are numbered from 1 in the order they were created.
    pub number: u64,
    /// Whether that is a load. Loads and other entities are numbered together.
    pub load: bool,
    /// Or how many, for a load.
    pub seconds: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Where {
    Waiting,
    /// With a worker, also when it cannot leave.
    Working,
    Finished,
    Travelling,
}

/// One entity at one moment.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Seen {
    /// Slot and generation tell entities apart when a slot is used again.
    pub slot: u32,
    pub generation: u32,
    pub element: u32,
    pub place: Where,
    /// Its place in the line, or the number of its worker.
    pub index: u32,
    pub rush: bool,
    /// Its type, if it has one.
    pub of: Option<u32>,
    /// The innermost state that it is in, if its type has states.
    pub state: Option<u32>,
    /// Of the work or the trip.
    pub start: SimTime,
    pub end: SimTime,
    /// The share of the trip where it has to stand, on a conveyor. Otherwise 1.
    pub most: f64,
}

/// Where a watched run stops, right after the event. All that is given must fit.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Stop {
    /// Blocks first and then links, as in events.
    pub element: Option<u32>,
    /// One bit for each `What`. For all of them, `u32::MAX`.
    pub kinds: u32,
    pub number: Option<u64>,
    /// When an entity comes to this step in the diagram of the block. Then
    /// `kinds` does not matter.
    pub step: Option<u32>,
}

/// Why a watched run stopped.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hit {
    /// Position in the list of stops.
    pub stop: usize,
    pub time: SimTime,
    pub element: u32,
    /// Of the entity, or 0.
    pub number: u64,
    pub load: bool,
}

/// One entity that somebody follows.
#[derive(Clone, Debug, PartialEq)]
pub struct About {
    pub number: u64,
    pub load: bool,
    pub created: SimTime,
    pub rush: bool,
    /// Its type, if it has one.
    pub of: Option<u32>,
    /// The innermost state that it is in, if its type has states.
    pub state: Option<u32>,
    /// In the order of the attributes of the program.
    pub attributes: Vec<f64>,
    /// Absent while it is inside another one.
    pub seen: Option<Seen>,
}

#[derive(Clone, Copy, Default)]
struct Trip {
    number: u64,
    load: bool,
    /// Index in `inside`.
    index: u32,
    start: SimTime,
    end: SimTime,
}

pub(super) struct Watch {
    /// By slot of the entity.
    trips: Vec<Trip>,
    /// Entities with a worker or on a link. Each keeps its index, so it does not
    /// jump to another worker on screen.
    inside: Vec<Inside>,
    created: u64,
    lines: VecDeque<Line>,
    /// How many lines to keep.
    most: usize,
    dropped: usize,
    /// What logic wrote, by line.
    texts: BTreeMap<usize, String>,
    stops: Vec<Stop>,
    hit: Option<Hit>,
}

#[derive(Clone, Default)]
struct Inside {
    entities: Vec<Handle>,
    free: Vec<u32>,
}

impl Watch {
    pub fn new(elements: usize) -> Self {
        Self {
            trips: Vec::new(),
            inside: vec![Inside::default(); elements],
            created: 0,
            lines: VecDeque::new(),
            most: MOST_LINES,
            dropped: 0,
            texts: BTreeMap::new(),
            stops: Vec::new(),
            hit: None,
        }
    }

    pub fn stop_at(&mut self, stops: Vec<Stop>) {
        self.stops = stops;
        self.hit = None;
    }

    pub fn is_stopped(&self) -> bool {
        self.hit.is_some()
    }

    pub fn take_hit(&mut self) -> Option<Hit> {
        self.hit.take()
    }

    /// The first stop that fits counts, until somebody takes it.
    fn look_for_stop(&mut self, line: &Line, step: Option<u32>) {
        if self.hit.is_some() {
            return;
        }
        let fits = |stop: &Stop| {
            let is_kind = stop.kinds >> (line.what as u8) & 1 == 1;
            let is_here = stop.element.is_none_or(|it| it == line.element);
            let is_it = stop.number.is_none_or(|it| it == line.number);
            stop.step == step && (step.is_some() || is_kind) && is_here && is_it
        };
        self.hit = (self.stops.iter().position(fits)).map(|stop| Hit {
            stop,
            time: line.time,
            element: line.element,
            number: line.number,
            load: line.load,
        });
    }

    pub fn has_stops_in_steps(&self) -> bool {
        self.stops.iter().any(|stop| stop.step.is_some())
    }

    /// An entity comes to a step in a diagram.
    pub fn step(&mut self, time: SimTime, element: u32, entity: Handle, step: u32) {
        let Trip { number, load, .. } = self.trips[entity as u32 as usize];
        let line = Line {
            time,
            element,
            what: What::Yes,
            number,
            load,
            seconds: 0.0,
        };
        self.look_for_stop(&line, Some(step));
    }

    pub fn created(&mut self, now: SimTime, block: u32, entity: Handle, what: What, count: f64) {
        self.created += 1;
        let slot = entity as u32 as usize;
        if self.trips.len() <= slot {
            self.trips.resize(slot + 1, Trip::default());
        }
        self.trips[slot].number = self.created;
        self.trips[slot].load = what == What::Packed;
        self.say(now, block, what, entity, count);
    }

    pub fn say(&mut self, time: SimTime, element: u32, what: What, entity: Handle, seconds: f64) {
        let Trip { number, load, .. } = self.trips[entity as u32 as usize];
        self.push(Line {
            time,
            element,
            what,
            number,
            load,
            seconds,
        });
    }

    /// Something that is not about one entity.
    pub fn say_alone(&mut self, time: SimTime, element: u32, what: What, seconds: f64) {
        self.push(Line {
            time,
            element,
            what,
            number: 0,
            load: false,
            seconds,
        });
    }

    pub fn write(&mut self, now: SimTime, block: u32, entity: Handle, text: String) {
        self.say(now, block, What::Writes, entity, 0.0);
        self.texts.insert(self.dropped + self.lines.len() - 1, text);
    }

    pub fn written(&self, line: usize) -> Option<&str> {
        self.texts.get(&line).map(String::as_str)
    }

    fn push(&mut self, line: Line) {
        self.look_for_stop(&line, None);
        if self.lines.len() == self.most {
            self.lines.pop_front();
            self.texts.remove(&self.dropped);
            self.dropped += 1;
        }
        self.lines.push_back(line);
    }

    pub fn keep_all(&mut self) {
        self.most = usize::MAX;
    }

    pub fn forget_lines(&mut self) {
        self.dropped += self.lines.len();
        self.lines.clear();
        self.texts.clear();
    }

    /// The number of the first line that is still here, and of the next one.
    pub fn line_numbers(&self) -> (usize, usize) {
        (self.dropped, self.dropped + self.lines.len())
    }

    /// Work or a trip begins.
    pub fn begin(&mut self, element: u32, entity: Handle, start: SimTime, end: SimTime) {
        let inside = &mut self.inside[element as usize];
        let index = inside.free.pop().unwrap_or(inside.entities.len() as u32);
        if index as usize == inside.entities.len() {
            inside.entities.push(EMPTY);
        }
        inside.entities[index as usize] = entity;
        let trip = &mut self.trips[entity as u32 as usize];
        (trip.index, trip.start, trip.end) = (index, start, end);
    }

    /// The entity has left its worker or its link.
    pub fn end(&mut self, element: u32, entity: Handle) {
        let index = self.trips[entity as u32 as usize].index;
        let inside = &mut self.inside[element as usize];
        inside.entities[index as usize] = EMPTY;
        inside.free.push(index);
    }

    pub fn inside(&self, element: u32) -> impl Iterator<Item = (u32, Handle, SimTime, SimTime)> {
        let entities = self.inside[element as usize].entities.iter();
        (0..)
            .zip(entities)
            .filter(|(_, entity)| **entity != EMPTY)
            .map(|(index, &entity)| {
                let trip = self.trips[entity as u32 as usize];
                (index, entity, trip.start, trip.end)
            })
    }

    /// The newest lines first, with their numbers, from before line `before`.
    pub fn lines(&self, before: usize) -> impl Iterator<Item = (usize, &Line)> {
        let end = before.saturating_sub(self.dropped).min(self.lines.len());
        let numbered = self.lines.range(..end).enumerate().rev();
        numbered.map(|(i, line)| (i + self.dropped, line))
    }
}
