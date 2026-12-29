//! Racks with places for entities, and the machines that fill and empty them
//! (`docs/ARCHITECTURE.md` section 5).
//!
//! What is stored is in no other block. Whoever wants to be put away waits in
//! its Store until a machine picks it up, and gets a place only when a machine
//! sets out for it. A Retrieve reserves what it wants as soon as it is there,
//! so two never wait for the same one. A place is free again when a machine has
//! picked up what was there.

use super::fleet::{Phase, SeenVehicle};
use super::{
    ANY_EXIT, Entities, Handle, Line, Role, RunKey, Simulation, State, What, duration,
    seconds_between, take_from,
};
use crate::program::{
    Block, Hook, Kind, NextJob, Order, PutAt, Retrieve, Step, Storage, TakeFirst, Wants,
};
use crate::random::{Stream, StreamKey};
use crate::time::SimTime;
use sim_stats::{Level, Observations};
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet, BinaryHeap, VecDeque};

/// Of a Storage. The entity of this event is the number of the machine.
pub(super) const MACHINE: u32 = 13;
/// Of a Retrieve that nobody has to ask: it looks for the first time.
pub(super) const LOOKS: u32 = 14;

const EMPTY: Handle = Handle::MAX;

/// Something to put away or to fetch.
#[derive(Clone, Copy, Debug)]
struct Job {
    /// The Store or the Retrieve.
    block: u32,
    /// What is put away or fetched.
    entity: Handle,
    /// Who asked for it, if anybody did.
    asker: Option<Handle>,
    /// Known from the start for what is fetched.
    place: u32,
    puts: bool,
    since: SimTime,
    /// Counts jobs in the order in which they came.
    number: u64,
}

#[derive(Clone, Copy, Debug)]
enum Doing {
    Idle,
    Coming(Job),
    PickingUp(Job),
    Carrying(Job),
    PuttingDown(Job),
}

impl Doing {
    fn phase(self) -> Phase {
        match self {
            Self::Idle => Phase::Idle,
            Self::Coming(_) => Phase::Empty,
            Self::PickingUp(_) | Self::PuttingDown(_) => Phase::Handling,
            Self::Carrying(_) => Phase::Loaded,
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct Machine {
    doing: Doing,
    /// The place where it is, or comes to next, and the one before.
    at: u32,
    from: u32,
    start: SimTime,
    end: SimTime,
    /// Whether it put something away the last time.
    did_put: bool,
}

/// Places with nothing in them that nobody is on the way to.
enum Free {
    /// With the time from the front.
    Nearest(BinaryHeap<Reverse<(u64, u32)>>),
    Random(Vec<u32>, Box<Stream>),
}

impl Free {
    fn len(&self) -> u32 {
        match self {
            Self::Nearest(all) => all.len() as u32,
            Self::Random(all, _) => all.len() as u32,
        }
    }

    fn take(&mut self) -> Option<u32> {
        match self {
            Self::Nearest(all) => all.pop().map(|Reverse((_, place))| place),
            Self::Random(all, _) if all.is_empty() => None,
            Self::Random(all, stream) => {
                let at = (stream.uniform() * all.len() as f64) as usize;
                Some(all.swap_remove(at.min(all.len() - 1)))
            }
        }
    }

    fn give_back(&mut self, place: u32, far: u64) {
        match self {
            Self::Nearest(all) => all.push(Reverse((far, place))),
            Self::Random(all, _) => all.push(place),
        }
    }
}

pub(super) struct StorageState {
    /// What is in each place. It stays there until a machine has picked it up.
    places: Vec<Handle>,
    free: Free,
    /// What nobody has reserved, by type. The first of each goes first.
    stock: BTreeMap<u32, BTreeSet<(u64, u32)>>,
    /// How much was ever put away, to tell what is older.
    order: u64,
    to_put: VecDeque<Job>,
    to_fetch: VecDeque<Job>,
    jobs: u64,
    machines: Vec<Machine>,
    /// Retrieves that did not find what they want. Whoever has waited longest
    /// is the first to look again.
    looking: VecDeque<u32>,
    handling: Stream,
    /// Entities on a machine.
    carried: u32,
    phases: [Level; 5],
    stored: u64,
    taken: u64,
    stays: Observations,
    waited: Observations,
}

/// Results of one Storage.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StorageReport {
    /// Entities that were put in a place, and that were taken out of one.
    pub stored: u64,
    pub taken: u64,
    /// Seconds in a place, of those that were taken out.
    pub stays: Observations,
    /// Seconds until a machine came.
    pub waited: Observations,
    /// Places in use, on average and at most. A place is in use as soon as a
    /// machine sets out for it with something.
    pub used: (f64, u32),
    /// Shares of the time of all machines: idle, on the way without a load,
    /// picking up or putting down, and on the way with a load. Absent if there
    /// are none.
    pub shares: Option<[f64; 4]>,
}

impl StorageState {
    pub fn new(block: &Block, key: RunKey) -> Option<Self> {
        let Kind::Storage(storage) = &block.kind else {
            return None;
        };
        let stream = |purpose| {
            Stream::new(StreamKey {
                seed: key.seed,
                replication: key.replication,
                element: &block.id,
                purpose,
            })
        };
        let all = 0..storage.places();
        let count = storage.machines.map_or(0, |it| it.count);
        let mut phases = [Level::default(); 5];
        phases[Phase::Idle as usize].set(0, count);
        let machine = Machine {
            doing: Doing::Idle,
            at: Storage::FRONT,
            from: Storage::FRONT,
            start: SimTime(0),
            end: SimTime(0),
            did_put: false,
        };
        Some(Self {
            places: vec![EMPTY; all.len()],
            free: match storage.put {
                PutAt::Nearest => {
                    Free::Nearest(all.map(|it| Reverse((far(storage, it), it))).collect())
                }
                PutAt::Random => Free::Random(all.collect(), Box::new(stream("place"))),
            },
            stock: BTreeMap::new(),
            order: 0,
            to_put: VecDeque::new(),
            to_fetch: VecDeque::new(),
            jobs: 0,
            machines: vec![machine; count as usize],
            looking: VecDeque::new(),
            handling: stream("handling"),
            carried: 0,
            phases,
            stored: 0,
            taken: 0,
            stays: Observations::default(),
            waited: Observations::default(),
        })
    }

    /// Jobs that no machine does yet.
    pub fn jobs(&self) -> u32 {
        (self.to_put.len() + self.to_fetch.len()) as u32
    }

    /// Entities in a place or on a machine.
    pub fn inside(&self) -> u32 {
        // Nothing is in a place that a machine is still on its way to.
        let coming = self.machines.iter().filter(|it| {
            let (Doing::Coming(job)
            | Doing::PickingUp(job)
            | Doing::Carrying(job)
            | Doing::PuttingDown(job)) = it.doing
            else {
                return false;
            };
            job.puts
        });
        self.places.len() as u32 - self.free.len() - coming.count() as u32 + self.carried
    }

    pub fn taken(&self) -> u64 {
        self.taken
    }

    pub fn waited(&self) -> &Observations {
        &self.waited
    }

    /// What is in the places, with their numbers.
    pub fn contents(&self) -> impl Iterator<Item = (u32, Handle)> {
        let all = (0..).zip(self.places.iter().copied());
        all.filter(|&(_, entity)| entity != EMPTY)
    }

    pub fn restart_statistics(&mut self, now: u64) {
        self.phases.iter_mut().for_each(|it| it.restart(now));
        (self.stored, self.taken) = (0, 0);
        self.stays = Observations::default();
        self.waited = Observations::default();
    }

    pub fn report(&self, now: u64, used: &Level) -> StorageReport {
        let count = self.machines.len() as f64;
        let [idle, empty, handling, loaded, _] = self.phases;
        StorageReport {
            stored: self.stored,
            taken: self.taken,
            stays: self.stays,
            waited: self.waited,
            used: (used.average(now), used.max()),
            shares: (count > 0.0).then(|| {
                [idle, empty, handling, loaded].map(|level: Level| level.average(now) / count)
            }),
        }
    }

    /// The place of what goes out first, among those that would do.
    fn find(&self, of: Option<u32>) -> Option<u32> {
        let first = match of {
            Some(of) => self.stock.get(&of).and_then(BTreeSet::first),
            None => self.stock.values().filter_map(BTreeSet::first).min(),
        };
        first.map(|&(_, place)| place)
    }

    /// What [`Self::find`] has found. Nobody else can have it from now on.
    fn reserve(&mut self, of: u32) -> Handle {
        let first = self.stock.get_mut(&of).and_then(BTreeSet::pop_first);
        let (_, place) = first.expect("it was found there");
        self.places[place as usize]
    }

    fn keep(&mut self, storage: &Storage, place: u32, entity: Handle, of: u32) {
        self.order += 1;
        let key = match storage.take {
            TakeFirst::Oldest => self.order,
            TakeFirst::Newest => u64::MAX - self.order,
            TakeFirst::Nearest => far(storage, place),
        };
        self.places[place as usize] = entity;
        self.stock.entry(of).or_default().insert((key, place));
    }

    fn add_job(&mut self, job: Job) {
        self.jobs += 1;
        let job = Job {
            number: self.jobs,
            ..job
        };
        if job.puts {
            self.to_put.push_back(job);
        } else {
            self.to_fetch.push_back(job);
        }
    }

    /// Usually the first one.
    fn forget_to_put(&mut self, entity: Handle) -> Option<Job> {
        let at = self.to_put.iter().position(|job| job.entity == entity)?;
        self.to_put.remove(at)
    }

    /// The machine that goes next and whether it puts something away.
    fn choose(&self, storage: &Storage) -> Option<(usize, bool)> {
        let put = self.to_put.front().filter(|_| self.free.len() > 0);
        let fetch = self.to_fetch.front();
        if put.is_none() && fetch.is_none() {
            return None;
        }
        let is_idle = |it: &&Machine| matches!(it.doing, Doing::Idle);
        let first = self.machines.iter().find(is_idle)?;
        let puts = match (put, fetch) {
            (Some(put), Some(fetch)) => match storage.machines.map(|it| it.next) {
                Some(NextJob::FetchFirst) => false,
                Some(NextJob::TakeTurns) => !first.did_put,
                _ => put.number < fetch.number,
            },
            (put, _) => put.is_some(),
        };
        let to = match fetch {
            Some(fetch) if !puts => fetch.place,
            _ => Storage::FRONT,
        };
        // The first one, if several are as near.
        let idle = self.machines.iter().enumerate().filter(|(_, m)| is_idle(m));
        let far = |it: &Machine| storage.travel(it.at, to);
        let nearest = idle.min_by(|(_, a), (_, b)| far(a).total_cmp(&far(b)));
        nearest.map(|(machine, _)| (machine, puts))
    }
}

#[cfg(test)]
impl StorageState {
    /// Panics if something is where it should not be. How many places are in use.
    pub fn check(&self, storage: &Storage) -> u32 {
        let count = |phase: Phase| {
            let all = self.machines.iter().filter(|it| it.doing.phase() == phase);
            all.count() as u32
        };
        let phases = [
            Phase::Idle,
            Phase::Empty,
            Phase::Handling,
            Phase::Loaded,
            Phase::Charging,
        ];
        assert_eq!(self.phases.map(|level| level.value()), phases.map(count));
        assert!(self.choose(storage).is_none(), "a machine could go");
        if self.machines.is_empty() {
            assert!(self.to_put.is_empty() || self.free.len() == 0);
            assert!(self.to_fetch.is_empty());
        }
        let coming = |it: &&Machine| {
            matches!(it.doing, Doing::Coming(job) | Doing::PickingUp(job)
                | Doing::Carrying(job) | Doing::PuttingDown(job) if job.puts)
        };
        let full = self.places.iter().filter(|&&it| it != EMPTY).count();
        let coming = self.machines.iter().filter(coming).count();
        let used = self.places.len() - self.free.len() as usize;
        assert_eq!(used, full + coming);
        assert_eq!(self.inside(), full as u32 + self.carried);
        let stock: usize = self.stock.values().map(BTreeSet::len).sum();
        let fetched = |it: &&Machine| matches!(it.doing, Doing::Coming(job) | Doing::PickingUp(job) if !job.puts);
        let reserved = self.to_fetch.len() + self.machines.iter().filter(fetched).count();
        assert_eq!(full, stock + reserved);
        used as u32
    }

    /// Whether there is something that would do.
    pub fn has(&self, of: Option<u32>) -> bool {
        self.find(of).is_some()
    }
}

/// Time from the front, to compare places.
fn far(storage: &Storage, place: u32) -> u64 {
    if storage.machines.is_some() {
        return duration(storage.travel(Storage::FRONT, place)).0;
    }
    let (x, y) = storage.position(place);
    duration(x + y).0
}

/// Entities that wait in a Retrieve that cares for their type, and how many it
/// has already reserved something for.
#[derive(Default)]
pub(super) struct Asking {
    lines: BTreeMap<u32, Line>,
    pub coming: u32,
}

impl Asking {
    pub fn add(&mut self, entity: Handle, entities: &Entities, like: &Line) {
        let of = entities.slots[entity as u32 as usize].of;
        let line = self.lines.entry(of).or_insert_with(|| Line {
            order: like.order,
            ..Line::default()
        });
        line.push(entity, entities);
    }

    pub fn remove(&mut self, entity: Handle, of: u32) {
        if let Some(line) = self.lines.get_mut(&of) {
            line.remove(entity);
        }
    }

    /// Who goes next, among those whose type is there.
    fn next(&self, storage: &StorageState, entities: &Entities) -> Option<(Handle, u32)> {
        let found = self.lines.iter().filter_map(|(&of, line)| {
            let first = line.first()?;
            storage.find(Some(of))?;
            Some((first, of, line))
        });
        let first = found.min_by(|(a, _, line), (b, ..)| {
            let rank = |it: Handle| line.rank(it, entities);
            let about = |it: Handle| {
                let entity = &entities.slots[it as u32 as usize];
                (entity.since, entity.number)
            };
            let by_time = match line.order {
                Order::NewestFirst => about(*b).cmp(&about(*a)),
                _ => about(*a).cmp(&about(*b)),
            };
            rank(*a).total_cmp(&rank(*b)).then(by_time)
        });
        first.map(|(entity, of, _)| (entity, of))
    }
}

fn racks(blocks: &mut [State], storage: u32) -> &mut StorageState {
    let state = blocks[storage as usize].storage.as_mut();
    state.expect("only a Storage has places")
}

impl Simulation {
    fn storage(&self, storage: u32) -> Storage {
        let Kind::Storage(found) = self.program.blocks[storage as usize].kind else {
            unreachable!("only a Storage has places")
        };
        found
    }

    /// Fills each Storage with what it has at the start.
    pub(super) fn set_up_storages(&mut self, key: RunKey) {
        for block in 0..self.blocks.len() as u32 {
            let state = &self.blocks[block as usize];
            if state.storage.is_some() {
                self.fill(block, key);
            } else if matches!(state.role, Role::Step(Step::Retrieve(it)) if it.by_itself) {
                self.schedule(block, LOOKS, 0, SimTime(0));
            }
        }
    }

    fn fill(&mut self, block: u32, key: RunKey) {
        let storage = self.storage(block);
        let id = &self.program.blocks[block as usize].id;
        let mut values: Vec<_> = (self.program.attributes.iter())
            .map(|attribute| {
                Stream::new(StreamKey {
                    seed: key.seed,
                    replication: key.replication,
                    element: id,
                    purpose: &format!("attribute {attribute}"),
                })
            })
            .collect();
        let types = self.program.types.len() as u32;
        let now = self.now();
        for i in 0..storage.stock.min(storage.places()) {
            let entity = self.entities.add(now, false);
            self.created += 1;
            let of = storage.stock_of.or((types > 0).then(|| i % types.max(1)));
            if let Some(of) = of {
                self.entities.get(entity).of = of;
                self.types[of as usize].created += 1;
            }
            let all = self.entities.values(entity);
            let program = &self.program;
            if let Err(message) = program.draw_values(of, &mut values, all, &self.variables) {
                self.fail(block, None, message);
            }
            if let Some(watch) = &mut self.watch {
                watch.created(now, block, entity, What::Arrives, 0.0);
            }
            self.begin_chart(entity);
            let place = self.take_place(block).expect("there are enough");
            self.put_in_place(block, place, entity);
        }
        // Being there from the start is no result.
        racks(&mut self.blocks, block).stored = 0;
    }

    /// Every machine, storage by storage. They are vehicles that only the racks
    /// know, and their positions are along the aisle and above the floor.
    pub fn machines(&self) -> impl Iterator<Item = SeenVehicle> {
        (0..).zip(&self.blocks).flat_map(move |(block, state)| {
            let machines = state.storage.iter().flat_map(|it| &it.machines);
            (0..).zip(machines).map(move |(index, it)| SeenVehicle {
                fleet: block,
                index,
                phase: it.doing.phase(),
                from: it.from,
                to: it.at,
                link: None,
                load: match it.doing {
                    Doing::Carrying(job) | Doing::PuttingDown(job) => Some(job.entity as u32),
                    _ => None,
                },
                start: it.start,
                end: it.end,
                way: (0.0, 1.0),
                is_stuck: false,
            })
        })
    }

    pub(super) fn storage_report(&self, block: &Block, state: &State) -> Option<StorageReport> {
        let Kind::Storage(storage) = &block.kind else {
            return None;
        };
        let used = &self.pools[storage.pool as usize].used;
        let found = state.storage.as_ref();
        found.map(|it| it.report(self.now().0, used))
    }

    fn take_place(&mut self, block: u32) -> Option<u32> {
        let now = self.clock.now().0;
        let place = racks(&mut self.blocks, block).free.take()?;
        let pool = self.storage(block).pool;
        let used = &mut self.pools[pool as usize].used;
        used.set(now, used.value() + 1);
        Some(place)
    }

    fn put_in_place(&mut self, block: u32, place: u32, entity: Handle) {
        let storage = self.storage(block);
        let now = self.now();
        let about = self.entities.get(entity);
        about.since = now;
        let of = about.of;
        let state = racks(&mut self.blocks, block);
        state.keep(&storage, place, entity, of);
        state.stored += 1;
        // They look again in the order in which they came.
        self.todo.extend(state.looking.iter().copied());
        self.say(block, What::Stored, entity, 0.0);
        self.cost_once(block, Some(entity));
        self.cost_comes(block, entity);
    }

    fn take_from_place(&mut self, block: u32, place: u32, entity: Handle) {
        let storage = self.storage(block);
        let now = self.now();
        let stayed = seconds_between(self.entities.get(entity).since, now);
        let state = racks(&mut self.blocks, block);
        state.places[place as usize] = EMPTY;
        state.free.give_back(place, far(&storage, place));
        state.taken += 1;
        state.stays.add(stayed);
        let used = &mut self.pools[storage.pool as usize].used;
        used.set(now.0, used.value() - 1);
        self.say(block, What::TakenOut, entity, stayed);
        self.cost_goes(entity);
    }

    /// An entity has joined the line of a Store or a Retrieve.
    pub(super) fn joins_storage_line(&mut self, block: u32, entity: Handle) {
        let now = self.now();
        let state = &mut self.blocks[block as usize];
        if let Some(asking) = &mut state.asking {
            asking.add(entity, &self.entities, &state.waiting);
        }
        if let Role::Step(Step::Store { storage }) = state.role {
            racks(&mut self.blocks, storage).add_job(Job {
                block,
                entity,
                asker: None,
                place: Storage::FRONT,
                puts: true,
                since: now,
                number: 0,
            });
            self.todo.push_back(storage);
        }
    }

    /// Reserves one stored entity for a Retrieve, if there is one that it wants
    /// and space for it.
    pub(super) fn ask_storage(&mut self, block: u32, retrieve: Retrieve) -> bool {
        let state = &self.blocks[block as usize];
        let asking = state.asking.as_ref().expect("a Retrieve asks");
        let ready = asking.coming + state.finished.len() as u32;
        if retrieve.max_finished.is_some_and(|most| ready >= most) {
            return false;
        }
        let racks_state = self.blocks[retrieve.storage as usize].storage.as_ref();
        let found = racks_state.expect("only a Storage has places");
        let first = state.waiting.first();
        if first.is_none() && !retrieve.by_itself {
            return false;
        }
        let of = |of| found.find(of).map(|place| (first, place));
        let next = match retrieve.wants {
            Wants::Any => of(None),
            Wants::Type(wanted) => of(Some(wanted)),
            Wants::SameType => (asking.next(found, &self.entities))
                .and_then(|(asker, of)| Some((Some(asker), found.find(Some(of))?))),
        };
        let at = found.looking.iter().position(|&it| it == block);
        let Some((asker, place)) = next else {
            if at.is_none() {
                racks(&mut self.blocks, retrieve.storage)
                    .looking
                    .push_back(block);
            }
            return false;
        };
        let of = self.entities.get(found.places[place as usize]).of;
        let state = racks(&mut self.blocks, retrieve.storage);
        if let Some(at) = at {
            // Next time it is the turn of the others.
            state.looking.remove(at);
        }
        let entity = state.reserve(of);
        state.add_job(Job {
            block,
            entity,
            asker,
            place,
            puts: false,
            since: self.clock.now(),
            number: 0,
        });
        let state = &mut self.blocks[block as usize];
        let asking = state.asking.as_mut().expect("a Retrieve asks");
        asking.coming += 1;
        if let Some(asker) = asker {
            asking.remove(asker, self.entities.get(asker).of);
            // Who is not in the line any more does not give up.
            state.waiting.remove(asker);
            state.leaving.push_back(asker);
        }
        self.todo.push_back(retrieve.storage);
        true
    }

    /// Sends one machine off, or does one job at once if there are none.
    pub(super) fn run_storage(&mut self, block: u32) -> bool {
        let storage = self.storage(block);
        let state = racks(&mut self.blocks, block);
        if state.machines.is_empty() {
            if let Some(job) = state.to_fetch.pop_front() {
                self.take_from_place(block, job.place, job.entity);
                self.hand_over(job);
                return true;
            }
            if state.to_put.is_empty() {
                return false;
            }
            let Some(place) = self.take_place(block) else {
                return false;
            };
            let job = self.next_to_put(block);
            self.leaves_store(job);
            self.put_in_place(block, place, job.entity);
            return true;
        }
        let Some((machine, puts)) = state.choose(&storage) else {
            return false;
        };
        state.machines[machine].did_put = puts;
        let (job, to) = if puts {
            let mut job = self.next_to_put(block);
            job.place = self.take_place(block).expect("one is free");
            (job, Storage::FRONT)
        } else {
            let job = state.to_fetch.pop_front().expect("it was chosen");
            (job, job.place)
        };
        self.move_machine(block, machine, to, Doing::Coming(job));
        true
    }

    /// The Store that has waited longest is next. Its line says who that is.
    fn next_to_put(&mut self, block: u32) -> Job {
        let state = self.blocks[block as usize].storage.as_ref();
        let first = state.and_then(|it| it.to_put.front());
        let from = first.expect("checked by the caller").block;
        let store = &mut self.blocks[from as usize];
        let entity = store.waiting.take_first().expect("it has asked");
        store.leaving.push_back(entity);
        let state = racks(&mut self.blocks, block);
        state.forget_to_put(entity).expect("it has asked")
    }

    /// An entity has waited too long in a Store or a Retrieve.
    pub(super) fn leaves_storage_line(&mut self, block: u32, entity: Handle) {
        let state = &mut self.blocks[block as usize];
        if let Some(asking) = &mut state.asking {
            asking.remove(entity, self.entities.get(entity).of);
        }
        if let Role::Step(Step::Store { storage }) = state.role {
            racks(&mut self.blocks, storage).forget_to_put(entity);
        }
    }

    fn move_machine(&mut self, block: u32, machine: usize, to: u32, doing: Doing) {
        let from = racks(&mut self.blocks, block).machines[machine].at;
        let takes = duration(self.storage(block).travel(from, to));
        self.set_machine(block, machine, to, doing, takes);
    }

    fn set_machine(&mut self, block: u32, machine: usize, to: u32, doing: Doing, takes: SimTime) {
        let now = self.clock.now();
        let state = racks(&mut self.blocks, block);
        let found = &mut state.machines[machine];
        let before = std::mem::replace(&mut found.doing, doing);
        (found.from, found.at) = (found.at, to);
        found.start = now;
        found.end = SimTime(now.0.saturating_add(takes.0));
        for (phase, by) in [(before.phase(), -1), (doing.phase(), 1)] {
            let level = &mut state.phases[phase as usize];
            level.set(now.0, level.value().saturating_add_signed(by));
        }
        if !matches!(doing, Doing::Idle) {
            self.schedule(block, MACHINE, machine as Handle, takes);
        }
        self.todo.push_back(block);
    }

    /// What a machine did has come to its end.
    pub(super) fn machine_ready(&mut self, block: u32, machine: usize) {
        let now = self.clock.now();
        let Machine { doing, at, .. } = racks(&mut self.blocks, block).machines[machine];
        match doing {
            Doing::Idle => unreachable!("it has no end"),
            Doing::Coming(job) => {
                let waited = seconds_between(job.since, now);
                racks(&mut self.blocks, block).waited.add(waited);
                self.handle(block, machine, at, job, Doing::PickingUp(job));
            }
            Doing::PickingUp(job) => {
                let to = if job.puts {
                    self.leaves_store(job);
                    job.place
                } else {
                    self.take_from_place(block, job.place, job.entity);
                    Storage::FRONT
                };
                racks(&mut self.blocks, block).carried += 1;
                if let Some(watch) = &mut self.watch {
                    watch.begin(block, job.entity, now, now);
                }
                self.move_machine(block, machine, to, Doing::Carrying(job));
            }
            Doing::Carrying(job) => self.handle(block, machine, at, job, Doing::PuttingDown(job)),
            Doing::PuttingDown(job) => {
                racks(&mut self.blocks, block).carried -= 1;
                if let Some(watch) = &mut self.watch {
                    watch.end(block, job.entity);
                }
                if job.puts {
                    self.put_in_place(block, job.place, job.entity);
                } else {
                    self.hand_over(job);
                }
                // Others may ask for something at this moment, before it is
                // decided what the machine does next.
                self.set_machine(block, machine, at, Doing::Idle, SimTime(0));
            }
        }
    }

    /// A machine picks up or puts down.
    fn handle(&mut self, block: u32, machine: usize, at: u32, job: Job, doing: Doing) {
        let time = (self.storage(block).machines).map(|it| it.handling);
        let time = time.expect("there is a machine");
        let stream = &mut racks(&mut self.blocks, block).handling;
        let drawn =
            (self.program).draw(time, stream, self.entities.all(job.entity), &self.variables);
        let takes = self.or_fail(block, drawn);
        self.set_machine(block, machine, at, doing, duration(takes));
    }

    /// It is on its way to its place, and the Store has space for another one.
    fn leaves_store(&mut self, job: Job) {
        let state = &mut self.blocks[job.block as usize];
        take_from(&mut state.leaving, job.entity);
        state.left += 1;
        self.note_wait(job.block, job.entity);
        self.run_logic(job.block, Hook::Leave, job.entity, 0.0);
        self.cost_once(job.block, Some(job.entity));
        self.cost_goes(job.entity);
        self.todo.push_back(job.block);
    }

    /// A Retrieve gets what it reserved.
    fn hand_over(&mut self, job: Job) {
        let block = job.block;
        let state = &mut self.blocks[block as usize];
        let Role::Step(Step::Retrieve(retrieve)) = state.role else {
            unreachable!("only a Retrieve asks")
        };
        state.asking.as_mut().expect("a Retrieve asks").coming -= 1;
        let goes_on = if let Some(asker) = job.asker {
            take_from(&mut state.leaving, asker);
            self.note_wait(block, asker);
            let (goes_on, part) = if retrieve.gives_stored {
                (job.entity, asker)
            } else {
                (asker, job.entity)
            };
            self.use_up(block, part, goes_on);
            goes_on
        } else {
            state.entered += 1;
            job.entity
        };
        self.finish(block, goes_on, ANY_EXIT);
        self.todo.push_back(block);
    }
}

/// Of a block that asks a Storage for something.
pub(super) fn asking(block: &Block) -> Option<Box<Asking>> {
    let is_retrieve = matches!(
        block.kind,
        Kind::Step {
            step: Step::Retrieve(_),
            ..
        }
    );
    is_retrieve.then(Box::default)
}
