//! The queue of future events, ordered by `(time, priority, sequence)` (D3).

use crate::time::SimTime;
use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// Refers to a scheduled event. It stops matching once the event has happened
/// or was cancelled, even if its slot is used again.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EventHandle {
    slot: u32,
    generation: u32,
}

/// Fields in order of importance, because the order is derived.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Entry {
    time: SimTime,
    priority: i32,
    sequence: u64,
    slot: u32,
    generation: u32,
}

struct Slot<T> {
    generation: u32,
    event: Option<T>,
}

pub struct EventQueue<T> {
    heap: BinaryHeap<Reverse<Entry>>,
    slots: Vec<Slot<T>>,
    free: Vec<u32>,
    next_sequence: u64,
}

impl<T> Default for EventQueue<T> {
    fn default() -> Self {
        Self {
            heap: BinaryHeap::new(),
            slots: Vec::new(),
            free: Vec::new(),
            next_sequence: 0,
        }
    }
}

impl<T> EventQueue<T> {
    /// Events at the same time run in order of `priority`, lowest first, and
    /// then in the order in which they were scheduled.
    pub fn schedule(&mut self, time: SimTime, priority: i32, event: T) -> EventHandle {
        let slot = self.free.pop().unwrap_or_else(|| {
            let slot = u32::try_from(self.slots.len()).expect("fewer than 2^32 waiting events");
            self.slots.push(Slot {
                generation: 0,
                event: None,
            });
            slot
        });
        let record = &mut self.slots[slot as usize];
        record.event = Some(event);
        let generation = record.generation;
        self.heap.push(Reverse(Entry {
            time,
            priority,
            sequence: self.next_sequence,
            slot,
            generation,
        }));
        self.next_sequence += 1;
        EventHandle { slot, generation }
    }

    /// Returns the event, or `None` if it already happened or was cancelled.
    pub fn cancel(&mut self, handle: EventHandle) -> Option<T> {
        let event = self.take(handle.slot, handle.generation)?;
        // The heap still holds an entry for it. Rebuild once most are like that.
        if self.heap.len() > 2 * self.len() + 64 {
            let slots = &self.slots;
            self.heap
                .retain(|Reverse(e)| slots[e.slot as usize].generation == e.generation);
        }
        Some(event)
    }

    pub fn pop(&mut self) -> Option<(SimTime, T)> {
        while let Some(Reverse(entry)) = self.heap.pop() {
            if let Some(event) = self.take(entry.slot, entry.generation) {
                return Some((entry.time, event));
            }
        }
        None
    }

    /// Time of the next event. Drops cancelled entries on the way.
    pub fn next_time(&mut self) -> Option<SimTime> {
        while let Some(Reverse(entry)) = self.heap.peek() {
            if self.slots[entry.slot as usize].generation == entry.generation {
                return Some(entry.time);
            }
            self.heap.pop();
        }
        None
    }

    /// Events still to happen.
    #[must_use]
    pub fn len(&self) -> usize {
        self.slots.len() - self.free.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    fn take(&mut self, slot: u32, generation: u32) -> Option<T> {
        let record = &mut self.slots[slot as usize];
        if record.generation != generation {
            return None;
        }
        let event = record.event.take()?;
        record.generation = record.generation.wrapping_add(1);
        self.free.push(slot);
        Some(event)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn ties_go_by_priority_and_then_by_order() {
        let mut queue = EventQueue::default();
        for (time, priority, name) in [
            (5, 0, "d"),
            (5, 0, "e"),
            (5, -1, "c"),
            (1, 9, "a"),
            (2, 0, "b"),
        ] {
            queue.schedule(SimTime(time), priority, name);
        }
        let order: Vec<_> = std::iter::from_fn(|| queue.pop()).map(|(_, n)| n).collect();
        assert_eq!(order, ["a", "b", "c", "d", "e"]);
    }

    #[test]
    fn an_old_handle_does_not_cancel_a_new_event() {
        let mut queue = EventQueue::default();
        let old = queue.schedule(SimTime(1), 0, "old");
        assert_eq!(queue.cancel(old), Some("old"));
        queue.schedule(SimTime(2), 0, "new");
        assert_eq!(queue.cancel(old), None);
        assert_eq!(queue.pop(), Some((SimTime(2), "new")));
        assert!(queue.is_empty());
    }

    #[test]
    fn cancelled_events_do_not_pile_up() {
        let mut queue = EventQueue::default();
        for i in 0..100_000 {
            let handle = queue.schedule(SimTime(i), 0, i);
            queue.cancel(handle);
        }
        assert!(queue.heap.len() <= 65, "{}", queue.heap.len());
        assert_eq!(queue.slots.len(), 1);
    }

    #[derive(Clone, Debug)]
    enum Action {
        Schedule(u64, i32),
        Cancel(usize),
        Pop,
    }

    fn action() -> impl Strategy<Value = Action> {
        prop_oneof![
            3 => (0..20_u64, -2..3).prop_map(|(t, p)| Action::Schedule(t, p)),
            2 => any::<prop::sample::Index>().prop_map(|i| Action::Cancel(i.index(1000))),
            1 => Just(Action::Pop),
        ]
    }

    proptest! {
        /// Compares the queue with a plain sorted list.
        #[test]
        fn matches_a_sorted_list(actions in prop::collection::vec(action(), 0..600)) {
            let mut queue = EventQueue::default();
            let mut handles = Vec::new();
            let mut list: Vec<(u64, i32, usize)> = Vec::new();
            for action in actions {
                match action {
                    Action::Schedule(time, priority) => {
                        let id = handles.len();
                        handles.push(queue.schedule(SimTime(time), priority, id));
                        list.push((time, priority, id));
                    }
                    Action::Cancel(i) if !handles.is_empty() => {
                        let id = i % handles.len();
                        let expected = list.iter().position(|e| e.2 == id).map(|at| list.remove(at).2);
                        prop_assert_eq!(queue.cancel(handles[id]), expected);
                    }
                    Action::Cancel(_) => {}
                    Action::Pop => {
                        let first = list.iter().min().copied();
                        list.retain(|e| Some(*e) != first);
                        prop_assert_eq!(queue.pop(), first.map(|(t, _, id)| (SimTime(t), id)));
                    }
                }
                prop_assert_eq!(queue.len(), list.len());
                prop_assert_eq!(queue.next_time(), list.iter().min().map(|e| SimTime(e.0)));
            }
        }
    }
}
