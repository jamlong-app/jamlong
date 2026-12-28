//! The clock: takes events from the queue in order and moves time forward.

use crate::queue::{EventHandle, EventQueue};
use crate::time::SimTime;
use crate::trace::{TraceEvent, TraceHash};
use std::collections::BTreeSet;
use std::fmt;

/// Something that happens to an entity at an element, such as a block.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Event {
    pub element: u32,
    pub kind: u32,
    pub entity: u64,
}

/// Time stands still because events keep causing more events at once.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Livelock {
    pub time: SimTime,
    pub events: u32,
    /// The elements that took part most recently.
    pub elements: Vec<u32>,
}

impl fmt::Display for Livelock {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "Time stopped at {} s: {} events happened at once, at elements {:?}",
            self.time.as_seconds(),
            self.events,
            self.elements
        )
    }
}

impl std::error::Error for Livelock {}

/// How many of the last events a livelock report looks at.
const REPORTED_EVENTS: u32 = 1000;

pub struct Clock {
    queue: EventQueue<Event>,
    now: SimTime,
    trace: TraceHash,
    events: u64,
    max_events_at_once: u32,
    events_at_once: u32,
    recent_elements: BTreeSet<u32>,
}

impl Default for Clock {
    fn default() -> Self {
        Self::new(1_000_000)
    }
}

impl Clock {
    /// `max_events_at_once` is how many events may share one time.
    #[must_use]
    pub fn new(max_events_at_once: u32) -> Self {
        Self {
            queue: EventQueue::default(),
            now: SimTime::default(),
            trace: TraceHash::new(),
            events: 0,
            max_events_at_once,
            events_at_once: 0,
            recent_elements: BTreeSet::new(),
        }
    }

    #[must_use]
    pub fn now(&self) -> SimTime {
        self.now
    }

    /// Hash of every event so far.
    #[must_use]
    pub fn trace_hash(&self) -> u64 {
        self.trace.finish()
    }

    /// How many events there were so far.
    #[must_use]
    pub fn events(&self) -> u64 {
        self.events
    }

    pub fn schedule(&mut self, delay: SimTime, priority: i32, event: Event) -> EventHandle {
        self.queue.schedule(self.now + delay, priority, event)
    }

    pub fn cancel(&mut self, handle: EventHandle) -> Option<Event> {
        self.queue.cancel(handle)
    }

    /// Moves to the next event. `None` means that nothing is left to happen.
    pub fn advance(&mut self) -> Result<Option<Event>, Livelock> {
        let Some((time, event)) = self.queue.pop() else {
            return Ok(None);
        };
        if time > self.now {
            self.now = time;
            self.events_at_once = 0;
        }
        self.events_at_once += 1;
        if self.events_at_once + REPORTED_EVENTS > self.max_events_at_once {
            self.check_livelock(event)?;
        }
        self.events += 1;
        self.trace.record(TraceEvent {
            time: time.0,
            element: event.element,
            kind: event.kind,
            entity: event.entity,
        });
        Ok(Some(event))
    }

    /// Like [`Self::advance`], but stops at `end`: an event at or after it does
    /// not happen, and the clock then shows `end`.
    pub fn advance_before(&mut self, end: SimTime) -> Result<Option<Event>, Livelock> {
        if self.queue.next_time().is_some_and(|time| time < end) {
            return self.advance();
        }
        self.now = self.now.max(end);
        Ok(None)
    }

    #[cold]
    fn check_livelock(&mut self, event: Event) -> Result<(), Livelock> {
        if self.events_at_once + REPORTED_EVENTS == self.max_events_at_once + 1 {
            self.recent_elements.clear();
        }
        self.recent_elements.insert(event.element);
        if self.events_at_once <= self.max_events_at_once {
            return Ok(());
        }
        Err(Livelock {
            time: self.now,
            events: self.max_events_at_once,
            elements: self.recent_elements.iter().copied().collect(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(element: u32) -> Event {
        Event {
            element,
            ..Event::default()
        }
    }

    #[test]
    fn moves_through_events_in_order() {
        let mut clock = Clock::default();
        clock.schedule(SimTime(20), 0, at(2));
        clock.schedule(SimTime(10), 0, at(1));
        assert_eq!(clock.advance(), Ok(Some(at(1))));
        assert_eq!(clock.now(), SimTime(10));
        clock.schedule(SimTime(5), 0, at(3));
        assert_eq!(clock.advance(), Ok(Some(at(3))));
        assert_eq!(clock.now(), SimTime(15));
        assert_eq!(clock.advance(), Ok(Some(at(2))));
        assert_eq!(clock.advance(), Ok(None));
    }

    #[test]
    fn a_livelock_names_the_elements_involved() {
        let mut clock = Clock::new(5000);
        clock.schedule(SimTime(7), 0, at(99));
        clock.advance().unwrap();
        clock.schedule(SimTime(0), 0, at(4));
        let error = loop {
            match clock.advance() {
                Ok(Some(event)) => {
                    let next = if event.element == 4 { 8 } else { 4 };
                    clock.schedule(SimTime(0), 0, at(next));
                }
                Ok(None) => panic!("the queue is never empty"),
                Err(error) => break error,
            }
        };
        assert_eq!(error.time, SimTime(7));
        assert_eq!(error.events, 5000);
        assert_eq!(error.elements, [4, 8]);
    }

    #[test]
    fn many_events_are_fine_when_time_moves() {
        let mut clock = Clock::new(2000);
        clock.schedule(SimTime(0), 0, at(1));
        for i in 0..10_000 {
            clock.advance().unwrap();
            clock.schedule(SimTime(i % 2), 0, at(1));
        }
    }
}
