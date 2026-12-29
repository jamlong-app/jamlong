//! What a run costs. Nothing here plans an event or draws a random number, so a
//! run with costs does the same as one without.
//!
//! The hours of workers follow from the levels that every block and pool keeps.
//! Only what depends on single entities is counted here. An entity carries what
//! it has cost so far, and what a load costs is shared by all that is in it.

use super::{Entities, Handle, NO_TYPE, PoolState, Role, Simulation, State, duration};
use crate::program::{Cost, Place, Program, Sampler};
use crate::random::{Stream, StreamKey};
use crate::time::SimTime;
use sim_stats::{CostOfType, CostParts, CostReport, CostRow, Level};

/// Points of the growth are an hour apart, and in a run of more than two days a
/// day.
const HOUR: u64 = 3600 * 1_000_000_000;
const DAY: u64 = 24 * HOUR;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Part {
    Work,
    Orders,
    Keep,
}

impl Part {
    fn add(self, to: &mut CostParts, amount: f64) {
        match self {
            Self::Work => to.work += amount,
            Self::Orders => to.orders += amount,
            Self::Keep => to.keep += amount,
        }
    }
}

/// Workers that an entity has now.
#[derive(Clone, Copy, Debug)]
struct Use {
    row: u32,
    pool: u32,
    units: u32,
    since: SimTime,
    /// It is worked on. Otherwise it took them along.
    is_work: bool,
}

/// What an entity keeps for its costs.
#[derive(Clone, Debug, Default)]
pub(super) struct Spent {
    /// Where it is, if that costs something, and since when.
    here: Option<(u32, SimTime)>,
    uses: Vec<Use>,
    /// By row, only where it cost something.
    at: Vec<(u32, CostParts)>,
}

impl Spent {
    pub fn clear(&mut self) {
        self.here = None;
        self.uses.clear();
        self.at.clear();
    }

    fn add(&mut self, row: u32, part: Part, amount: f64) {
        let at = self.at.iter().position(|it| it.0 == row);
        let at = at.unwrap_or_else(|| {
            self.at.push((row, CostParts::default()));
            self.at.len() - 1
        });
        part.add(&mut self.at[at].1, amount);
    }
}

pub(super) struct Book {
    /// What entities cost once and for being there, in the order of the program.
    rows: Vec<CostParts>,
    /// The row of each block and then each link, and of each pool.
    elements: Vec<Option<u32>>,
    pools: Vec<Option<u32>>,
    /// Nothing before this counts.
    since: SimTime,
    /// For each type and then those without one: how many left at a Sink, and
    /// what they cost at each row.
    types: Vec<(u64, Vec<CostParts>)>,
    step: u64,
    growth: Vec<(f64, CostParts)>,
    next: SimTime,
}

/// Costs do not depend on chance, so this is never used.
fn no_stream() -> Stream {
    Stream::new(StreamKey {
        seed: 0,
        replication: 0,
        element: "",
        purpose: "",
    })
}

fn hours(from: SimTime, to: SimTime) -> f64 {
    to.0.saturating_sub(from.0) as f64 / HOUR as f64
}

impl Book {
    /// Nothing if the program has no costs, so that others cost no time.
    pub fn new(program: &Program) -> Option<Self> {
        if program.costs.is_empty() {
            return None;
        }
        let blocks = program.blocks.len();
        let mut elements = vec![None; blocks + program.links.len()];
        let mut pools = vec![None; program.pools.len()];
        for (row, cost) in (0..).zip(&program.costs) {
            match cost.place {
                Place::Block(at) => elements[at as usize] = Some(row),
                Place::Link(at) => elements[blocks + at as usize] = Some(row),
                Place::Pool(at) => pools[at as usize] = Some(row),
            }
        }
        let step = if program.length.0 > 2 * DAY {
            DAY
        } else {
            HOUR
        };
        let nothing = vec![CostParts::default(); program.costs.len()];
        Some(Self {
            types: vec![(0, nothing.clone()); program.types.len() + 1],
            rows: nothing,
            elements,
            pools,
            since: SimTime(0),
            step,
            growth: vec![(0.0, CostParts::default())],
            next: SimTime(step),
        })
    }

    pub fn restart(&mut self, now: SimTime) {
        self.rows.fill(CostParts::default());
        for (finished, at) in &mut self.types {
            *finished = 0;
            at.fill(CostParts::default());
        }
        self.since = now;
        self.growth = vec![(now.as_seconds(), CostParts::default())];
        self.next = SimTime((now.0 / self.step + 1) * self.step);
    }
}

impl Simulation {
    fn row_of(&self, element: u32) -> Option<u32> {
        self.book.as_ref()?.elements[element as usize]
    }

    fn row_of_pool(&self, pool: u32) -> Option<u32> {
        self.book.as_ref()?.pools[pool as usize]
    }

    /// What this comes to for an entity, now.
    fn amount(&self, sampler: Sampler, entity: Option<Handle>) -> Result<f64, String> {
        if let Sampler::Constant(amount) = sampler {
            return Ok(amount);
        }
        let order = entity.map_or(&[][..], |it| self.entities.all(it));
        (self.program).draw(sampler, &mut no_stream(), order, &self.variables)
    }

    /// Adds to what an entity has cost, or to all that is in a load.
    fn spend(entities: &mut Entities, entity: Handle, row: u32, part: Part, amount: f64) {
        let is_load = entities.get(entity).load;
        let extra = entities.extra(entity);
        if !is_load || extra.contents.is_empty() {
            return extra.spent.add(row, part, amount);
        }
        let inside = extra.contents.clone();
        let each = amount / inside.len() as f64;
        for it in inside {
            Self::spend(entities, it, row, part, each);
        }
    }

    /// Something that costs money once happens here, `times` over.
    fn pay_once(&mut self, element: u32, row: u32, entity: Option<Handle>, times: u32) {
        let Some(each) = self.program.costs[row as usize].each else {
            return;
        };
        let found = self.amount(each, entity);
        let amount = self.or_fail(element, found) * f64::from(times);
        let book = self.book.as_mut().expect("the row is from there");
        book.rows[row as usize].orders += amount;
        if let Some(entity) = entity {
            Self::spend(&mut self.entities, entity, row, Part::Orders, amount);
        }
    }

    /// An entity, or a stop of a Downtime, costs what it costs once at this block
    /// or link.
    #[inline]
    pub(super) fn cost_once(&mut self, element: u32, entity: Option<Handle>) {
        if let Some(row) = self.row_of(element) {
            self.pay_once(element, row, entity, 1);
        }
    }

    /// An entity is at this block or on this link from now on, if it was not
    /// there before.
    #[inline]
    pub(super) fn cost_comes(&mut self, element: u32, entity: Handle) {
        if self.book.is_some() {
            self.cost_coming(element, entity);
        }
    }

    #[inline(never)]
    fn cost_coming(&mut self, element: u32, entity: Handle) {
        let row = self.row_of(element);
        let here = self.entities.extra(entity).spent.here;
        if row.is_some() && here.map(|it| it.0) == row {
            return;
        }
        self.cost_goes(entity);
        let row = row.filter(|&row| self.program.costs[row as usize].keep.is_some());
        let now = self.clock.now();
        self.entities.extra(entity).spent.here = row.map(|row| (row, now));
    }

    /// It is not there any more.
    #[inline]
    pub(super) fn cost_goes(&mut self, entity: Handle) {
        if self.book.is_some()
            && let Some((row, since)) = self.entities.extra(entity).spent.here.take()
        {
            self.pay_keeping(entity, row, since);
        }
    }

    fn pay_keeping(&mut self, entity: Handle, row: u32, since: SimTime) {
        let now = self.clock.now();
        let cost = &self.program.costs[row as usize];
        let element = self.element_of(cost.place);
        let keep = cost.keep.expect("only then is it noted");
        let found = self.amount(keep, Some(entity));
        let rate = self.or_fail(element, found);
        let book = self.book.as_mut().expect("the row is from there");
        // An entity has a whole cost. The run only has what is after the warm-up.
        book.rows[row as usize].keep += rate * hours(since.max(book.since), now);
        let amount = rate * hours(since, now);
        Self::spend(&mut self.entities, entity, row, Part::Keep, amount);
    }

    /// For messages. A pool has no number of its own.
    fn element_of(&self, place: Place) -> u32 {
        match place {
            Place::Block(at) => at,
            Place::Link(at) => self.blocks.len() as u32 + at,
            Place::Pool(_) => 0,
        }
    }

    /// Workers begin to work on an entity, or go on after a stop. `is_new` is
    /// only true the first time.
    pub(super) fn cost_work(&mut self, block: u32, entity: Handle, is_new: bool) {
        if self.book.is_none() {
            return;
        }
        if is_new {
            self.cost_once(block, Some(entity));
        }
        let Role::Work { pool, .. } = self.blocks[block as usize].role else {
            return;
        };
        if let Some((pool, each)) = pool {
            self.cost_use(block, entity, (pool, each), true, is_new);
        } else if let Some(row) = self.row_of(block).filter(|&row| self.is_paid(row)) {
            let since = self.clock.now();
            self.entities.extra(entity).spent.uses.push(Use {
                row,
                pool: u32::MAX,
                units: 1,
                since,
                is_work: true,
            });
        }
    }

    /// Whether its workers cost something for an hour.
    fn is_paid(&self, row: u32) -> bool {
        self.program.costs[row as usize].hour > 0.0
    }

    /// An entity has taken workers from a pool.
    pub(super) fn cost_use(
        &mut self,
        block: u32,
        entity: Handle,
        (pool, units): (u32, u32),
        is_work: bool,
        is_new: bool,
    ) {
        let Some(row) = self.row_of_pool(pool) else {
            return;
        };
        if is_new {
            self.pay_once(block, row, Some(entity), units);
        }
        if !self.is_paid(row) {
            return;
        }
        let since = self.clock.now();
        self.entities.extra(entity).spent.uses.push(Use {
            row,
            pool,
            units,
            since,
            is_work,
        });
    }

    fn end_uses(&mut self, entity: Handle, is_over: impl Fn(&Use) -> bool) {
        if self.book.is_none() {
            return;
        }
        let now = self.clock.now();
        let uses = &mut self.entities.extra(entity).spent.uses;
        let mut over = Vec::new();
        uses.retain(|it| {
            let ends = is_over(it);
            if ends {
                over.push(*it);
            }
            !ends
        });
        for it in over {
            let hour = self.program.costs[it.row as usize].hour;
            let amount = hours(it.since, now) * f64::from(it.units) * hour;
            Self::spend(&mut self.entities, entity, it.row, Part::Work, amount);
        }
    }

    /// Its work at a block with own workers is done or stops. Those of a pool
    /// stay with it until [`Self::cost_free`].
    #[inline]
    pub(super) fn cost_work_ends(&mut self, entity: Handle) {
        self.end_uses(entity, |it| it.is_work && it.pool == u32::MAX);
    }

    /// Whoever worked on it is free.
    #[inline]
    pub(super) fn cost_free(&mut self, entity: Handle) {
        self.end_uses(entity, |it| it.is_work);
    }

    /// It gives back what it took along from this pool.
    #[inline]
    pub(super) fn cost_release(&mut self, entity: Handle, pool: u32) {
        self.end_uses(entity, |it| !it.is_work && it.pool == pool);
    }

    /// A vehicle sets out for this entity.
    pub(super) fn cost_fetch(&mut self, fleet: u32, pool: u32, entity: Handle) {
        if let Some(row) = self.row_of_pool(pool) {
            self.pay_once(fleet, row, Some(entity), 1);
        }
    }

    /// A vehicle had this entity to care for since then, and has brought it.
    pub(super) fn cost_trip(&mut self, pool: u32, entity: Handle, since: SimTime) {
        let Some(row) = self.row_of_pool(pool) else {
            return;
        };
        let amount = hours(since, self.clock.now()) * self.program.costs[row as usize].hour;
        Self::spend(&mut self.entities, entity, row, Part::Work, amount);
    }

    /// An entity is about to go, or a load to be opened: all that is still open
    /// is paid, while everybody is still in it.
    pub(super) fn cost_settle(&mut self, entity: Handle) {
        if self.book.is_some() {
            self.cost_goes(entity);
            self.end_uses(entity, |_| true);
        }
    }

    /// What a part has cost goes to the entity that it becomes a part of.
    pub(super) fn cost_moves(&mut self, part: Handle, into: Handle) {
        if self.book.is_none() {
            return;
        }
        for (row, parts) in std::mem::take(&mut self.entities.extra(part).spent.at) {
            for (part, amount) in [
                (Part::Work, parts.work),
                (Part::Orders, parts.orders),
                (Part::Keep, parts.keep),
            ] {
                Self::spend(&mut self.entities, into, row, part, amount);
            }
        }
    }

    /// An entity leaves at a Sink.
    pub(super) fn cost_ends(&mut self, entity: Handle) {
        let Some(book) = &mut self.book else {
            return;
        };
        let of = self.entities.get(entity).of;
        let last = book.types.len() - 1;
        let at = if of == NO_TYPE { last } else { of as usize };
        let (finished, rows) = &mut book.types[at];
        *finished += 1;
        let spent = &self.entities.extra(entity).spent.at;
        let mut total = 0.0;
        for &(row, parts) in spent {
            rows[row as usize] += parts;
            total += parts.total();
        }
        self.measure_cost(entity, total);
    }

    /// Notes what everything had cost at each full hour or day before now.
    #[inline]
    pub(super) fn cost_grows(&mut self) {
        let now = self.clock.now();
        while let Some(at) = (self.book.as_ref())
            .map(|it| it.next)
            .filter(|&at| at < now)
        {
            let all = self.costs_at(at);
            let book = self.book.as_mut().expect("just seen");
            book.growth.push((at.as_seconds(), all));
            book.next = SimTime(at.0 + book.step);
        }
    }

    /// Everything together at a moment since which nothing happened.
    fn costs_at(&self, time: SimTime) -> CostParts {
        let mut all = CostParts::default();
        self.cost_rows(time).iter().for_each(|row| all += row.parts);
        all
    }

    fn cost_rows(&self, time: SimTime) -> Vec<CostRow> {
        let Some(book) = &self.book else {
            return Vec::new();
        };
        let mut rows: Vec<_> = (self.program.costs.iter().zip(&book.rows))
            .map(|(cost, &parts)| {
                let mut row = CostRow {
                    id: cost.id.clone(),
                    parts,
                    budget: cost.budget,
                    ..CostRow::default()
                };
                if cost.hour > 0.0 {
                    let (worked, there) = self.hours_at(cost, time, book.since);
                    row.worked = worked;
                    if !cost.only_at_work {
                        row.spare = (there - worked).max(0.0);
                    }
                    row.parts.work = worked * cost.hour;
                    row.parts.idle = row.spare * cost.hour;
                }
                row
            })
            .collect();
        // Those that are still there.
        for (slot, extra) in (0u32..).zip(&self.entities.extras) {
            let Some((row, since)) = extra.spent.here else {
                continue;
            };
            let generation = self.entities.slots[slot as usize].generation;
            let entity = u64::from(generation) << 32 | u64::from(slot);
            if let Some(keep) = self.program.costs[row as usize].keep {
                // What is wrong with it ends the run when it leaves.
                let rate = self.amount(keep, Some(entity)).unwrap_or(0.0);
                rows[row as usize].parts.keep += rate * hours(since.max(book.since), time);
            }
        }
        rows
    }

    /// The hours of all workers of a block or pool: at work, and paid.
    fn hours_at(&self, cost: &Cost, time: SimTime, since: SimTime) -> (f64, f64) {
        let of = |used: &Level, count: u32, level: Option<&Level>| {
            let there = level.map_or_else(
                || hours(since, time) * f64::from(count),
                |it| it.seconds(time.0) / 3600.0,
            );
            (used.seconds(time.0) / 3600.0, there)
        };
        match cost.place {
            Place::Block(at) => {
                let State { stats, hours, .. } = &self.blocks[at as usize];
                let count = super::own_workers(&self.program.blocks[at as usize]);
                of(&stats.working, count.unwrap_or(0), hours.level.as_ref())
            }
            Place::Pool(at) => {
                let PoolState { used, hours, .. } = &self.pools[at as usize];
                let count = self.program.pools[at as usize].size;
                of(used, count, hours.level.as_ref())
            }
            Place::Link(_) => (0.0, 0.0),
        }
    }

    /// What everything has cost up to now. None if nothing costs anything.
    #[must_use]
    pub fn costs(&self) -> Option<CostReport> {
        let book = self.book.as_ref()?;
        let now = self.clock.now();
        let mut growth = book.growth.clone();
        let mut at = book.next;
        while at < now {
            growth.push((at.as_seconds(), self.costs_at(at)));
            at = SimTime(at.0 + book.step);
        }
        let rows = self.cost_rows(now);
        if growth.last().is_none_or(|it| duration(it.0) < now) {
            let mut all = CostParts::default();
            rows.iter().for_each(|row| all += row.parts);
            growth.push((now.as_seconds(), all));
        }
        let ids = self.program.types.iter().map(|it| Some(it.id.clone()));
        Some(CostReport {
            rows,
            finished: book.types.iter().map(|it| it.0).sum(),
            types: (ids.chain([None]).zip(&book.types))
                .filter(|(id, (finished, _))| id.is_some() || *finished > 0)
                .map(|(id, (finished, at))| CostOfType {
                    id,
                    finished: *finished,
                    at: (at.iter().copied().enumerate())
                        .filter(|(_, parts)| *parts != CostParts::default())
                        .collect(),
                })
                .collect(),
            growth,
        })
    }
}
