//! A model that touches everything which could differ between platforms, used to
//! prove that a run is identical everywhere (`pnpm test:golden`).
//!
//! 1,000 entities travel between 64 elements. Half of the elements draw their
//! delay in Rust and half in a script. Each visit also starts a timeout, which
//! the next visit cancels if it comes first.

use crate::clock::{Clock, Event};
use crate::queue::EventHandle;
use crate::random::{Stream, StreamKey};
use crate::time::SimTime;
use crate::trace::{TraceEvent, TraceHash};
use sim_script::{Limits, Random, Script, ScriptHost, Value};
use std::fmt::Write;

/// Events between two lines of the golden file.
pub const WINDOW: u64 = 10_000;

const ELEMENTS: u32 = 64;
const ENTITIES: u64 = 1000;
const ARRIVE: u32 = 0;
const TIME_OUT: u32 = 1;

/// Uses maths, the `^` operator, random numbers, text, and the order of tables,
/// including one whose keys are tables.
const DELAY_SCRIPT: &str = "
local entity, now = ...
local weights = {near = 0.1, far = 0.7, [entity + 0.5] = 0.3, [-7] = 0.2, [true] = 0.05}
local sum, names = 0, ''
for key, weight in pairs(weights) do
    sum = (sum + weight) * 1.1
    names ..= tostring(key)
end
local visits = {}
for i = 1, 5 do visits[{}] = i end
for _, i in visits do sum = sum * 1.01 + i * 0.001 end
local wave = 1 + 0.5 * math.sin(now * 0.01) * math.cos(entity)
local extra = (sum + #names) ^ 0.37 + math.exp(-sum)
return -math.log(1 - math.random()) * wave + extra * 0.01 * math.random(3)
";

enum Delay {
    Native(Box<Stream>),
    Script(Option<Random>),
}

pub struct Model {
    clock: Clock,
    host: ScriptHost,
    script: Script,
    delays: Vec<Delay>,
    route: Stream,
    timeouts: Vec<Option<EventHandle>>,
    /// Exact delays. Event times alone would hide most differences, because they
    /// are rounded to nanoseconds.
    delay_hash: TraceHash,
    last_delay: f64,
}

impl Model {
    #[must_use]
    #[allow(clippy::new_without_default)]
    pub fn new() -> Self {
        let limits = Limits {
            memory_bytes: 16 << 20,
            interrupt_checks: 1_000_000,
        };
        let host = ScriptHost::new(limits, &[]).expect("the script host starts");
        let script = host.compile("delay", DELAY_SCRIPT).expect("it compiles");
        let stream = |element: &str, purpose| {
            Stream::new(StreamKey {
                seed: 42,
                replication: 0,
                element,
                purpose,
            })
        };
        let delays = (0..ELEMENTS)
            .map(|i| {
                let mut stream = stream(&format!("element-{i}"), "delay");
                if i % 2 == 0 {
                    Delay::Native(Box::new(stream))
                } else {
                    Delay::Script(Some(Box::new(move || stream.bits())))
                }
            })
            .collect();
        let mut clock = Clock::default();
        for entity in 0..ENTITIES {
            let event = Event {
                element: entity as u32 % ELEMENTS,
                kind: ARRIVE,
                entity,
            };
            clock.schedule(SimTime(0), 0, event);
        }
        Self {
            clock,
            host,
            script,
            delays,
            route: stream("router", "route"),
            timeouts: vec![None; ENTITIES as usize],
            delay_hash: TraceHash::new(),
            last_delay: 0.0,
        }
    }

    /// Runs one event and returns it.
    pub fn step(&mut self) -> TraceEvent {
        let event = self.clock.advance().expect("time moves");
        let event = event.expect("entities never leave");
        if event.kind == ARRIVE {
            self.arrive(event);
        } else {
            self.timeouts[event.entity as usize] = None;
        }
        TraceEvent {
            time: self.clock.now().0,
            element: event.element,
            kind: event.kind,
            entity: event.entity,
        }
    }

    #[must_use]
    pub fn trace_hash(&self) -> u64 {
        self.clock.trace_hash() ^ self.delay_hash.finish().rotate_left(1)
    }

    fn arrive(&mut self, event: Event) {
        let timeout = &mut self.timeouts[event.entity as usize];
        if let Some(handle) = timeout.take() {
            self.clock.cancel(handle);
        }
        let patience = SimTime(2_000_000_000);
        let waiting = Event {
            kind: TIME_OUT,
            ..event
        };
        *timeout = Some(self.clock.schedule(patience, 1, waiting));

        let seconds = self.delay(event);
        self.last_delay = seconds;
        self.delay_hash.record(TraceEvent {
            time: seconds.to_bits(),
            ..TraceEvent::default()
        });
        let delay = SimTime::from_seconds(seconds).expect("delays are valid times");
        let next = Event {
            element: self.route.bits() as u32 % ELEMENTS,
            ..event
        };
        self.clock.schedule(delay, 0, next);
    }

    fn delay(&mut self, event: Event) -> f64 {
        match &mut self.delays[event.element as usize] {
            Delay::Native(stream) => stream.exponential(1.0),
            Delay::Script(random) => {
                let args = [
                    Value::Number(event.entity as f64),
                    Value::Number(self.clock.now().as_seconds()),
                ];
                let source = random.take().expect("put back after each call");
                let (result, source) = self.host.call_with_random(&self.script, &args, source);
                *random = Some(source);
                match result {
                    Ok(Value::Number(seconds)) => seconds,
                    other => panic!("the delay script returned {other:?}"),
                }
            }
        }
    }
}

/// The trace hash after every `WINDOW` events, one per line.
#[must_use]
pub fn hashes(events: u64) -> String {
    let mut model = Model::new();
    let mut lines = String::new();
    for _ in 0..events / WINDOW {
        for _ in 0..WINDOW {
            model.step();
        }
        let _ = writeln!(lines, "{:016x}", model.trace_hash());
    }
    lines
}

/// Every event of one window, to find the first that differs between two hosts.
#[must_use]
pub fn events_in_window(window: u64) -> String {
    let mut model = Model::new();
    for _ in 0..window * WINDOW {
        model.step();
    }
    let mut lines = String::new();
    for _ in 0..WINDOW {
        let e = model.step();
        let (time, element, kind, entity) = (e.time, e.element, e.kind, e.entity);
        let delay = model.last_delay;
        let _ = writeln!(
            lines,
            "{time} ns, element {element}, kind {kind}, entity {entity}, last delay {delay:?}"
        );
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_the_start_of_the_golden_file() {
        let golden = include_str!("../goldens/determinism.txt");
        assert!(golden.starts_with(&hashes(2 * WINDOW)));
    }

    #[test]
    fn a_window_holds_the_same_events_as_the_run() {
        let mut model = Model::new();
        for _ in 0..WINDOW {
            model.step();
        }
        let lines = events_in_window(1);
        let time = model.step().time;
        assert!(lines.starts_with(&format!("{time} ns, ")));
    }

    #[test]
    fn every_kind_of_event_happens() {
        let mut model = Model::new();
        let mut late = 0;
        for _ in 0..WINDOW {
            late += model.step().kind;
        }
        assert!((500..5000).contains(&late), "{late}");
    }
}
