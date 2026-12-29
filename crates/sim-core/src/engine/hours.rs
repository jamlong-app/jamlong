//! When there is less to work with than usual: schedules, downtime, and work
//! that is interrupted and goes on later.
//!
//! A block that can be interrupted knows its jobs. A job that has to stop is set
//! aside with the time it still needs, and goes on before anyone new begins.

use super::{BREAKS, Handle, REPAIRED, Role, STEP, Simulation, WORK_ENDS, What, duration};
use crate::clock::Event;
use crate::program::{AtStop, Block, Downtime, Kind, Program, Rules, Stops};
use crate::queue::EventHandle;
use crate::time::SimTime;
use sim_stats::Level;
use std::collections::BTreeMap;

/// Takes away every worker, however many there are.
pub(super) const ALL: u64 = 1 << 32;

/// Work that runs, in a block that can be interrupted.
#[derive(Clone, Copy, Debug)]
pub(super) struct Job {
    entity: Handle,
    ends: SimTime,
    /// All that it takes, to begin again.
    length: SimTime,
    event: EventHandle,
}

/// Work that stopped before it was done.
#[derive(Clone, Copy, Debug)]
pub(super) struct Paused {
    pub entity: Handle,
    /// What is left to do.
    rest: SimTime,
    length: SimTime,
}

/// How many can work at the same time, as a schedule and downtime allow.
#[derive(Debug, Default)]
pub(super) struct Hours {
    /// Without downtime. Absent means any number.
    base: Option<u32>,
    /// What downtime takes away, all together.
    out: u64,
    pub now: Option<u32>,
    /// How many were there over time, also when they could not work. Kept only
    /// if a schedule changes it.
    pub level: Option<Level>,
}

impl Hours {
    pub fn new(base: Option<u32>, changes: bool) -> Self {
        let mut level = Level::default();
        level.set(0, base.unwrap_or(0));
        Self {
            base,
            out: 0,
            now: base,
            level: changes.then_some(level),
        }
    }

    /// How many were there on average. `count`, if that is always the same.
    pub fn there(&self, count: u32, now: u64) -> f64 {
        match &self.level {
            Some(level) => level.average(now),
            None => f64::from(count),
        }
    }

    /// Part of the time of those who were there. Of `count`, if that is always
    /// the same.
    pub fn share(&self, used: &Level, count: u32, now: u64) -> Option<f64> {
        let there = self.there(count, now);
        (there > 0.0).then(|| used.average(now) / there)
    }

    /// Whoever still works after the end of a shift is there too.
    pub fn note(&mut self, now: u64, busy: u32) {
        if let Some(level) = &mut self.level {
            level.set(now, self.base.unwrap_or(0).max(busy));
        }
    }

    fn update(&mut self, now: SimTime, busy: u32) {
        self.now = match self.base {
            Some(base) => Some(u64::from(base).saturating_sub(self.out) as u32),
            None => (self.out > 0).then_some(0),
        };
        self.note(now.0, busy);
    }
}

/// Of a Downtime.
#[derive(Debug, Default)]
pub(super) struct Outage {
    /// Until the next one, counted while its block works.
    left: SimTime,
    counts_since: Option<SimTime>,
    event: Option<EventHandle>,
    pub needs_crew: bool,
    pub count: u64,
    pub down: Level,
}

/// What can be stopped, or has its workers from a schedule.
#[derive(Clone, Copy)]
enum Place {
    Block(u32),
    Pool(u32),
}

/// Whether the work of a block can end other than by itself.
pub(super) fn can_stop(index: u32, block: &Block, downtimes: &Downtimes) -> bool {
    let has_rules = matches!(&block.kind, Kind::Service { rules, .. }
        if rules.interrupts.is_some() || rules.schedule.is_some());
    has_rules || downtimes.contains_key(&index)
}

/// Every Downtime, by the block that it stops.
pub(super) type Downtimes = BTreeMap<u32, Vec<u32>>;

pub(super) fn downtimes(program: &Program) -> Downtimes {
    let mut all = Downtimes::new();
    for (i, block) in (0..).zip(&program.blocks) {
        let Kind::Downtime(downtime) = &block.kind else {
            continue;
        };
        for stops in program.stops(downtime) {
            if let Stops::Block(stopped) = stops {
                all.entry(stopped).or_default().push(i);
            }
        }
    }
    all
}

/// Downtime of a block that only counts the time it works.
pub(super) fn counters(block: u32, program: &Program, downtimes: &Downtimes) -> Vec<u32> {
    let counts =
        |&i: &u32| matches!(&program.blocks[i as usize].kind, Kind::Downtime(d) if d.while_working);
    let stops = downtimes.get(&block).into_iter().flatten();
    stops.copied().filter(counts).collect()
}

fn rules_of(kind: &Kind) -> Rules {
    match kind {
        Kind::Service { rules, .. } => *rules,
        _ => Rules::default(),
    }
}

impl Simulation {
    pub(super) fn set_up_hours(&mut self) {
        for block in 0..self.blocks.len() as u32 {
            match self.program.blocks[block as usize].kind {
                Kind::Schedule(_) => self.take_schedule_step(block, 0),
                Kind::Downtime(_) => self.plan_downtime(block),
                _ => {}
            }
        }
    }

    /// The number of a schedule changes, for everything that follows it.
    pub(super) fn take_schedule_step(&mut self, block: u32, step: usize) {
        let Kind::Schedule(steps) = &self.program.blocks[block as usize].kind else {
            unreachable!("only a Schedule has steps")
        };
        let Some(&(at, level)) = steps.get(step) else {
            return;
        };
        if let Some(&(next, _)) = steps.get(step + 1) {
            let delay = SimTime(next.0 - at.0);
            self.schedule(block, STEP, step as u64 + 1, delay);
        }
        self.blocks[block as usize].level = level;
        let now = self.now();
        if let Some(watch) = &mut self.watch {
            watch.say_alone(now, block, What::Changes, level);
        }
        let count = level as u32;
        for i in 0..self.blocks.len() as u32 {
            let kind = &self.program.blocks[i as usize].kind;
            if kind.schedule() != Some(block) {
                continue;
            }
            match self.blocks[i as usize].role {
                Role::Work { .. } => {
                    let at_end = rules_of(kind).at_end;
                    self.blocks[i as usize].hours.base = Some(count);
                    self.change_hours(Place::Block(i), at_end);
                }
                Role::Step(_) => self.open(i, count > 0),
                _ => {}
            }
        }
        for i in 0..self.pools.len() as u32 {
            if self.program.pools[i as usize].schedule == Some(block) {
                self.pools[i as usize].hours.base = Some(count);
                self.change_hours(Place::Pool(i), AtStop::Finish);
            }
        }
    }

    fn change_hours(&mut self, place: Place, at_stop: AtStop) {
        let now = self.now();
        match place {
            Place::Block(block) => {
                let state = &mut self.blocks[block as usize];
                state
                    .hours
                    .update(now, state.working + state.held.len() as u32);
                while at_stop != AtStop::Finish && self.blocks[block as usize].is_over() {
                    // Who began last stops first.
                    let last = self.blocks[block as usize].jobs.len() - 1;
                    self.pause(block, last, at_stop == AtStop::Restart);
                    self.give_back_for(block);
                }
                self.todo.push_back(block);
            }
            Place::Pool(pool) => {
                let state = &mut self.pools[pool as usize];
                state.hours.update(now, state.used.value());
                self.todo.extend(state.refused.iter().copied());
                self.todo.extend(state.users.iter().copied());
            }
        }
    }

    /// The workers of one entity go back to their pool, if they are from one.
    fn give_back_for(&mut self, block: u32) {
        if let Role::Work {
            pool: Some((pool, each)),
            ..
        } = self.blocks[block as usize].role
        {
            self.give_back(pool, each);
        }
    }

    /// Notes work that has begun, if it can be interrupted.
    pub(super) fn note_job(&mut self, block: u32, entity: Handle, length: SimTime, rest: SimTime) {
        let event = Event {
            element: block,
            kind: WORK_ENDS,
            entity,
        };
        let event = self.clock.schedule(rest, 0, event);
        let ends = SimTime(self.now().0.saturating_add(rest.0));
        let state = &mut self.blocks[block as usize];
        if state.can_stop {
            state.jobs.push(Job {
                entity,
                ends,
                length,
                event,
            });
        }
    }

    pub(super) fn job_ends(&mut self, block: u32, entity: Handle) {
        let state = &mut self.blocks[block as usize];
        if state.can_stop {
            state.jobs.retain(|job| job.entity != entity);
        }
    }

    /// Sets a job aside. Its worker is free, but still counts as taken from a
    /// pool.
    fn pause(&mut self, block: u32, job: usize, from_the_start: bool) {
        let now = self.now();
        let state = &mut self.blocks[block as usize];
        let Job {
            entity,
            ends,
            length,
            event,
        } = state.jobs.remove(job);
        let left = SimTime(ends.0 - now.0);
        let rest = if from_the_start { length } else { left };
        state.working -= 1;
        state.paused.push(Paused {
            entity,
            rest,
            length,
        });
        self.clock.cancel(event);
        self.cost_free(entity);
        self.put_tool_back(block, entity);
        if let Some(watch) = &mut self.watch {
            watch.end(block, entity);
            watch.say(now, block, What::Stops, entity, rest.as_seconds());
        }
    }

    /// The paused job that goes on next.
    pub(super) fn next_paused(&self, block: u32) -> Option<usize> {
        let state = &self.blocks[block as usize];
        let ranks = (state.paused.iter()).map(|it| state.waiting.rank(it.entity, &self.entities));
        // The first of equals.
        let mut best: Option<(usize, f64)> = None;
        for (i, rank) in ranks.enumerate() {
            if best.is_none_or(|(_, b)| state.interrupts && rank < b) {
                best = Some((i, rank));
            }
        }
        best.map(|(i, _)| i)
    }

    /// Whether the first in line is so urgent that it goes before this one.
    pub(super) fn goes_before(&self, block: u32, other: Handle) -> bool {
        let state = &self.blocks[block as usize];
        let rank = |entity| state.waiting.rank(entity, &self.entities);
        let first = state.waiting.first();
        state.interrupts && first.is_some_and(|first| rank(first) < rank(other))
    }

    pub(super) fn go_on(&mut self, block: u32, at: usize) {
        let state = &mut self.blocks[block as usize];
        let Paused {
            entity,
            rest,
            length,
        } = state.paused.remove(at);
        state.working += 1;
        self.cost_work(block, entity, false);
        self.take_tool(block, entity);
        self.note_job(block, entity, length, rest);
        let now = self.now();
        if let Some(watch) = &mut self.watch {
            let end = SimTime(now.0.saturating_add(rest.0));
            watch.begin(block, entity, now, end);
            watch.say(now, block, What::GoesOn, entity, rest.as_seconds());
        }
    }

    /// Makes a worker free for the first in line, by setting aside work that is
    /// less urgent. The worker stays taken.
    pub(super) fn interrupt(&mut self, block: u32) -> bool {
        let state = &self.blocks[block as usize];
        if !state.interrupts {
            return false;
        }
        let mut least: Option<(usize, f64)> = None;
        for (i, job) in state.jobs.iter().enumerate() {
            let rank = state.waiting.rank(job.entity, &self.entities);
            if least.is_none_or(|(_, l)| rank >= l) {
                least = Some((i, rank));
            }
        }
        let Some((job, _)) = least else {
            return false;
        };
        if !self.goes_before(block, state.jobs[job].entity) {
            return false;
        }
        let rules = rules_of(&self.program.blocks[block as usize].kind);
        self.pause(block, job, rules.interrupts == Some(AtStop::Restart));
        true
    }

    /// Whether the place where this entity will be worked on must be set up
    /// for its type first.
    pub(super) fn take_tool(&mut self, block: u32, entity: Handle) -> bool {
        let of = self.entities.get(entity).of;
        let state = &mut self.blocks[block as usize];
        if !state.changes_over {
            return true;
        }
        if let Some(at) = state.tools.iter().position(|&tool| tool == of) {
            state.tools.remove(at);
            return false;
        }
        // A place that was never set up, if there is one. Else the one that is
        // idle the longest.
        let places = match state.role {
            Role::Work {
                pool: Some((pool, each)),
                ..
            } => self.pools[pool as usize].places / each,
            _ => state.places,
        };
        if state.tools.len() as u32 + state.busy() > places {
            state.tools.pop_front();
        }
        true
    }

    /// A place is free, and still set up for the type of this entity.
    pub(super) fn put_tool_back(&mut self, block: u32, entity: Handle) {
        let of = self.entities.get(entity).of;
        let state = &mut self.blocks[block as usize];
        if state.changes_over {
            state.tools.push_back(of);
        }
    }

    fn downtime(&self, block: u32) -> Downtime {
        match &self.program.blocks[block as usize].kind {
            Kind::Downtime(downtime) => *downtime,
            _ => unreachable!("only a Downtime breaks anything"),
        }
    }

    /// Draws when the next one begins.
    fn plan_downtime(&mut self, block: u32) {
        let downtime = self.downtime(block);
        let state = &mut self.blocks[block as usize];
        let stream = state.arrivals.as_mut().expect("a Downtime has a stream");
        let drawn = self
            .program
            .draw(downtime.every, stream, &[], &self.variables);
        let left = duration(self.or_fail(block, drawn));
        self.blocks[block as usize].outage.left = left;
        if !downtime.while_working {
            self.schedule(block, BREAKS, 0, left);
        } else if let Stops::Block(target) = downtime.stops {
            self.count_work(target);
        }
    }

    /// Starts and stops the clocks that only run while this block works.
    pub(super) fn count_work(&mut self, block: u32) {
        let now = self.clock.now();
        let works = self.blocks[block as usize].working > 0;
        for i in 0..self.blocks[block as usize].counters.len() {
            let counter = self.blocks[block as usize].counters[i];
            let outage = &mut self.blocks[counter as usize].outage;
            match outage.counts_since {
                // It is down now.
                _ if outage.down.value() > 0 => {}
                None if works => {
                    outage.counts_since = Some(now);
                    let event = Event {
                        element: counter,
                        kind: BREAKS,
                        entity: 0,
                    };
                    outage.event = Some(self.clock.schedule(outage.left, 0, event));
                }
                Some(since) if !works => {
                    outage.counts_since = None;
                    outage.left = SimTime(outage.left.0 - (now.0 - since.0));
                    if let Some(event) = outage.event.take() {
                        self.clock.cancel(event);
                    }
                }
                _ => {}
            }
        }
    }

    pub(super) fn break_down(&mut self, block: u32) {
        let downtime = self.downtime(block);
        let now = self.now();
        self.blocks[block as usize].level = 1.0;
        let outage = &mut self.blocks[block as usize].outage;
        outage.count += 1;
        outage.down.set(now.0, 1);
        outage.counts_since = None;
        outage.event = None;
        outage.needs_crew = downtime.crew.is_some();
        if let Some(watch) = &mut self.watch {
            watch.say_alone(now, block, What::Breaks, 0.0);
        }
        self.cost_once(block, None);
        self.take_away(downtime, true);
        if downtime.crew.is_none() {
            self.repair(block);
        }
        self.todo.push_back(block);
    }

    fn take_away(&mut self, downtime: Downtime, away: bool) {
        let units = downtime.units.map_or(ALL, u64::from);
        let all: Vec<_> = self.program.stops(&downtime).collect();
        for stops in all {
            let (place, at_stop) = match stops {
                Stops::Block(block) => (Place::Block(block), downtime.at_stop),
                Stops::Pool(pool) => (Place::Pool(pool), AtStop::Finish),
            };
            let hours = match place {
                Place::Block(block) => &mut self.blocks[block as usize].hours,
                Place::Pool(pool) => &mut self.pools[pool as usize].hours,
            };
            if away {
                hours.out += units;
            } else {
                hours.out -= units;
            }
            self.change_hours(place, at_stop);
        }
    }

    fn repair(&mut self, block: u32) {
        let lasts = self.downtime(block).lasts;
        let state = &mut self.blocks[block as usize];
        let stream = state.work.as_mut().expect("a Downtime has a stream");
        let drawn = self.program.draw(lasts, stream, &[], &self.variables);
        let seconds = self.or_fail(block, drawn);
        self.schedule(block, REPAIRED, 0, duration(seconds));
        let now = self.now();
        if let Some(watch) = &mut self.watch {
            watch.say_alone(now, block, What::WorkTime, seconds);
        }
    }

    /// Begins a repair that waited for its crew. False if nothing happened.
    pub(super) fn call_crew(&mut self, block: u32) -> bool {
        if !self.blocks[block as usize].outage.needs_crew {
            return false;
        }
        if !self.take_workers(block, self.downtime(block).crew) {
            return false;
        }
        self.blocks[block as usize].outage.needs_crew = false;
        self.repair(block);
        true
    }

    pub(super) fn repaired(&mut self, block: u32) {
        let downtime = self.downtime(block);
        let now = self.now();
        self.blocks[block as usize].level = 0.0;
        self.blocks[block as usize].outage.down.set(now.0, 0);
        if let Some(watch) = &mut self.watch {
            watch.say_alone(now, block, What::Repaired, 0.0);
        }
        if let Some((pool, units)) = downtime.crew {
            self.give_back(pool, units);
        }
        self.take_away(downtime, false);
        self.plan_downtime(block);
    }

    /// Seconds from now to the next arrival, when a schedule says how many come
    /// in an hour. `orders` is how many come on average until then. None if the
    /// schedule ends first.
    pub(super) fn time_for(&self, schedule: u32, orders: f64, after: f64) -> Option<f64> {
        let Kind::Schedule(steps) = &self.program.blocks[schedule as usize].kind else {
            unreachable!("the compiler checks this")
        };
        let now = self.now().as_seconds();
        let from = now + after;
        let mut left = orders;
        for (i, &(begins, level)) in steps.iter().enumerate() {
            let begins = begins.as_seconds().max(from);
            let ends = steps.get(i + 1).map(|&(at, _)| at.as_seconds());
            if ends.is_some_and(|ends| ends <= begins) {
                continue;
            }
            let rate = level / 3600.0;
            let here = ends.map_or(f64::INFINITY, |ends| (ends - begins) * rate);
            if rate > 0.0 && left <= here {
                return Some(begins - now + left / rate);
            }
            ends?;
            left -= here;
        }
        None
    }
}
