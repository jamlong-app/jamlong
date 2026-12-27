//! A model that measures how fast the engine runs (milestone 0.5).
//!
//! 100 lines of Source -> Queue -> Delay -> Sink. Entities arrive faster than the
//! Delays let them go, so every line stays full: 10,000 entities in total, 9,000
//! of them in a Delay. Full blocks refuse entities and wake whoever waits, as in
//! `docs/ARCHITECTURE.md` section 4. Milestone 1.2 replaces these blocks.

use crate::clock::{Clock, Event};
use crate::math;
use crate::random::{Stream, StreamKey};
use crate::time::SimTime;
use sim_script::{Limits, Random, Script, ScriptHost, Value};
use std::collections::VecDeque;

/// Entities inside once every line is full.
pub const ENTITIES: usize = LINES * (QUEUE_CAPACITY + DELAY_CAPACITY);
/// Enough events to fill every line.
pub const WARM_UP: u64 = 200_000;

const LINES: usize = 100;
const QUEUE_CAPACITY: usize = 10;
const DELAY_CAPACITY: usize = 90;
const MEAN_ARRIVAL: f64 = 0.5;

const ARRIVE: u32 = 0;
const DELAY_ENDS: u32 = 1;

/// The same formula as `native_delay`, so both give the same trace.
pub const DELAY_SCRIPT: &str = "
local weight = ...
local mean = if weight > 5 then 108 else 72
return -math.log(1 - math.random()) * mean
";

/// Average 90 s, since half of the entities weigh more than 5.
fn native_delay(weight: f64, random: &mut Stream) -> f64 {
    let mean = if weight > 5.0 { 108.0 } else { 72.0 };
    -math::ln(1.0 - random.uniform()) * mean
}

struct Entity {
    generation: u32,
    arrived: SimTime,
    weight: f64,
}

/// Entities in reused slots, so a full model allocates nothing.
#[derive(Default)]
struct Entities {
    slots: Vec<Entity>,
    free: Vec<u32>,
}

impl Entities {
    /// The handle holds the slot and its generation.
    fn add(&mut self, arrived: SimTime, weight: f64) -> u64 {
        let slot = self.free.pop().unwrap_or_else(|| {
            self.slots.push(Entity {
                generation: 0,
                arrived,
                weight,
            });
            self.slots.len() as u32 - 1
        });
        let entity = &mut self.slots[slot as usize];
        entity.arrived = arrived;
        entity.weight = weight;
        u64::from(entity.generation) << 32 | u64::from(slot)
    }

    fn get(&self, handle: u64) -> &Entity {
        let entity = &self.slots[handle as u32 as usize];
        assert_eq!(entity.generation, (handle >> 32) as u32, "it has left");
        entity
    }

    fn remove(&mut self, handle: u64) {
        let slot = handle as u32;
        self.slots[slot as usize].generation += 1;
        self.free.push(slot);
    }

    fn len(&self) -> usize {
        self.slots.len() - self.free.len()
    }
}

enum DelayTime {
    Native(Box<Stream>),
    Script(Option<Random>),
}

enum Kind {
    Source {
        random: Box<Stream>,
        /// An entity that the next block refused.
        held: Option<u64>,
    },
    Queue {
        entities: VecDeque<u64>,
    },
    Delay {
        inside: usize,
        time: DelayTime,
    },
    Sink,
}

struct Block {
    kind: Kind,
    /// The block before this one, if it waits for space here.
    waiting: Option<usize>,
    /// Entity-seconds spent here, for the average contents.
    area: f64,
    changed: SimTime,
}

impl Block {
    fn contents(&self) -> usize {
        match &self.kind {
            Kind::Source { held, .. } => usize::from(held.is_some()),
            Kind::Queue { entities } => entities.len(),
            Kind::Delay { inside, .. } => *inside,
            Kind::Sink => 0,
        }
    }

    /// Call before the contents change.
    fn count_time(&mut self, now: SimTime) {
        let elapsed = SimTime(now.0 - self.changed.0).as_seconds();
        self.area += self.contents() as f64 * elapsed;
        self.changed = now;
    }
}

pub struct Model {
    clock: Clock,
    entities: Entities,
    blocks: Vec<Block>,
    script: Option<(ScriptHost, Script)>,
    left: u64,
    /// Total time that the entities which left had spent inside.
    seconds_inside: f64,
}

impl Model {
    /// With a script, every Delay calls it with the weight of the entity.
    #[must_use]
    pub fn new(script: Option<&str>) -> Self {
        let script = script.map(|source| {
            let limits = Limits {
                memory_bytes: 16 << 20,
                interrupt_checks: 1_000_000,
            };
            let host = ScriptHost::new(limits, &[]).expect("the script host starts");
            let script = host.compile("delay", source).expect("it compiles");
            (host, script)
        });
        let mut clock = Clock::default();
        let mut blocks = Vec::new();
        for line in 0..LINES {
            let stream = |block: &str, purpose| {
                Stream::new(StreamKey {
                    seed: 42,
                    replication: 0,
                    element: &format!("{block}-{line}"),
                    purpose,
                })
            };
            let mut delays = stream("delay", "time");
            let time = if script.is_some() {
                DelayTime::Script(Some(Box::new(move || delays.bits())))
            } else {
                DelayTime::Native(Box::new(delays))
            };
            let source = Event {
                element: blocks.len() as u32,
                kind: ARRIVE,
                entity: 0,
            };
            clock.schedule(SimTime(0), 0, source);
            let kinds = [
                Kind::Source {
                    random: Box::new(stream("source", "arrivals")),
                    held: None,
                },
                Kind::Queue {
                    entities: VecDeque::with_capacity(QUEUE_CAPACITY),
                },
                Kind::Delay { inside: 0, time },
                Kind::Sink,
            ];
            blocks.extend(kinds.map(|kind| Block {
                kind,
                waiting: None,
                area: 0.0,
                changed: SimTime(0),
            }));
        }
        Self {
            clock,
            entities: Entities::default(),
            blocks,
            script,
            left: 0,
            seconds_inside: 0.0,
        }
    }

    /// Runs this many events: arrivals at a Source and ends of a Delay.
    pub fn run(&mut self, events: u64) {
        for _ in 0..events {
            let event = self.clock.advance().expect("time moves");
            let event = event.expect("a Source or a Delay always has work");
            let block = event.element as usize;
            if event.kind == ARRIVE {
                self.arrive(block);
            } else {
                self.end_delay(block, event.entity);
            }
        }
    }

    /// Entities in the model, including those a Source could not hand over.
    #[must_use]
    pub fn inside(&self) -> usize {
        self.entities.len()
    }

    #[must_use]
    pub fn trace_hash(&self) -> u64 {
        self.clock.trace_hash()
    }

    fn arrive(&mut self, source: usize) {
        let Kind::Source { random, .. } = &mut self.blocks[source].kind else {
            unreachable!("only a Source has arrivals")
        };
        let weight = random.uniform() * 10.0;
        let entity = self.entities.add(self.clock.now(), weight);
        self.send(source, entity);
    }

    /// The next arrival is drawn only once this one is handed over.
    fn send(&mut self, source: usize, entity: u64) {
        let accepted = self.offer(source, entity);
        let block = &mut self.blocks[source];
        block.count_time(self.clock.now());
        let Kind::Source { random, held } = &mut block.kind else {
            unreachable!("only a Source sends")
        };
        if !accepted {
            *held = Some(entity);
            return;
        }
        *held = None;
        let seconds = random.exponential(MEAN_ARRIVAL);
        self.schedule(source, ARRIVE, 0, seconds);
    }

    fn end_delay(&mut self, delay: usize, entity: u64) {
        assert!(self.offer(delay, entity), "a Sink accepts everything");
        let block = &mut self.blocks[delay];
        block.count_time(self.clock.now());
        if let Kind::Delay { inside, .. } = &mut block.kind {
            *inside -= 1;
        }
        self.wake(delay);
    }

    /// Offers an entity to the block after `from`. If that block is full, it
    /// refuses and remembers who to wake.
    fn offer(&mut self, from: usize, entity: u64) -> bool {
        let to = from + 1;
        let now = self.clock.now();
        let block = &mut self.blocks[to];
        let full = match &block.kind {
            Kind::Queue { entities } => entities.len() >= QUEUE_CAPACITY,
            Kind::Delay { inside, .. } => *inside >= DELAY_CAPACITY,
            Kind::Source { .. } | Kind::Sink => false,
        };
        if full {
            block.waiting = Some(from);
            return false;
        }
        block.count_time(now);
        match &mut block.kind {
            Kind::Source { .. } => unreachable!("nothing comes before a Source"),
            Kind::Queue { entities } => {
                entities.push_back(entity);
                self.forward(to);
            }
            Kind::Delay { inside, time } => {
                *inside += 1;
                let weight = self.entities.get(entity).weight;
                let seconds = match time {
                    DelayTime::Native(random) => native_delay(weight, random),
                    DelayTime::Script(random) => {
                        let (host, script) = self.script.as_ref().expect("set in `new`");
                        let source = random.take().expect("put back after each call");
                        let args = [Value::Number(weight)];
                        let (result, source) = host.call_with_random(script, &args, source);
                        *random = Some(source);
                        match result {
                            Ok(Value::Number(seconds)) => seconds,
                            other => panic!("the delay script returned {other:?}"),
                        }
                    }
                };
                self.schedule(to, DELAY_ENDS, entity, seconds);
            }
            Kind::Sink => {
                let arrived = self.entities.get(entity).arrived;
                self.seconds_inside += SimTime(now.0 - arrived.0).as_seconds();
                self.left += 1;
                self.entities.remove(entity);
            }
        }
        true
    }

    /// Hands over entities until the next block refuses. Stopping earlier would
    /// leave nobody waiting for the next free place, which would then stay empty.
    fn forward(&mut self, queue: usize) {
        loop {
            let Kind::Queue { entities } = &self.blocks[queue].kind else {
                unreachable!("only a Queue forwards")
            };
            let Some(&first) = entities.front() else {
                return;
            };
            if !self.offer(queue, first) {
                return;
            }
            let block = &mut self.blocks[queue];
            block.count_time(self.clock.now());
            if let Kind::Queue { entities } = &mut block.kind {
                entities.pop_front();
            }
            self.wake(queue);
        }
    }

    /// Space appeared in `block`, so whoever waits for it tries again.
    fn wake(&mut self, block: usize) {
        let Some(waiting) = self.blocks[block].waiting.take() else {
            return;
        };
        match self.blocks[waiting].kind {
            Kind::Source { held, .. } => {
                let entity = held.expect("a waiting Source holds an entity");
                self.send(waiting, entity);
            }
            Kind::Queue { .. } => self.forward(waiting),
            Kind::Delay { .. } | Kind::Sink => unreachable!("neither ever waits"),
        }
    }

    fn schedule(&mut self, block: usize, kind: u32, entity: u64, seconds: f64) {
        let delay = SimTime::from_seconds(seconds).expect("a valid time");
        let event = Event {
            element: block as u32,
            kind,
            entity,
        };
        self.clock.schedule(delay, 0, event);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GOLDEN: &str = include_str!("../goldens/throughput.txt");

    /// The browser page compares the WASM build with the same file.
    #[test]
    fn native_values_and_the_script_match_the_golden_hash() {
        for script in [None, Some(DELAY_SCRIPT)] {
            let mut model = Model::new(script);
            model.run(WARM_UP);
            assert_eq!(format!("{:016x}", model.trace_hash()), GOLDEN.trim());
        }
    }

    #[test]
    fn stays_full_and_loses_nobody() {
        let mut model = Model::new(None);
        model.run(WARM_UP);
        for _ in 0..10_000 {
            model.run(1);
            let in_blocks: usize = model.blocks.iter().map(Block::contents).sum();
            assert_eq!(model.inside(), in_blocks);
            assert!(model.inside().abs_diff(ENTITIES) <= ENTITIES / 50);
        }
    }

    /// A lost wake-up leaves a free place in a Delay while entities wait for it.
    #[test]
    fn nobody_waits_for_a_free_place() {
        let mut model = Model::new(None);
        for _ in 0..50_000 {
            model.run(1);
            for line in model.blocks.chunks(4) {
                let [source, queue, delay] = [0, 1, 2].map(|i| line[i].contents());
                assert!(queue == 0 || delay == DELAY_CAPACITY);
                assert!(source == 0 || queue == QUEUE_CAPACITY);
            }
        }
    }

    /// The Delays are always busy, so 100 x 90 places with 90 s each let 100
    /// entities per second go. Little's law then gives the time inside.
    #[test]
    fn matches_theory() {
        let mut model = Model::new(None);
        model.run(WARM_UP);
        let count_all = |model: &mut Model| {
            let now = model.clock.now();
            model.blocks.iter_mut().for_each(|b| b.count_time(now));
            model.blocks.iter().map(|b| b.area).sum::<f64>()
        };
        let (start, left) = (model.clock.now(), model.left);
        let (area, inside) = (count_all(&mut model), model.seconds_inside);
        model.run(1_000_000);
        let seconds = model.clock.now().as_seconds() - start.as_seconds();
        let left = (model.left - left) as f64;
        let rate = left / seconds;
        assert!((rate - 100.0).abs() < 1.0, "{rate}");
        let average = (count_all(&mut model) - area) / seconds;
        let time_inside = (model.seconds_inside - inside) / left;
        let little = rate * time_inside;
        assert!((average / little - 1.0).abs() < 0.01, "{average} {little}");
    }
}
