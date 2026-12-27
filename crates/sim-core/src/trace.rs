//! Rolling hash of the event trace, used to prove that runs are identical.

const MULTIPLIER: u64 = 0x9E37_79B9_7F4A_7C15;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TraceEvent {
    /// Nanoseconds since the start of the run.
    pub time: u64,
    pub element: u32,
    pub kind: u32,
    pub entity: u64,
}

#[derive(Clone, Debug, Default)]
pub struct TraceHash {
    state: u64,
}

impl TraceHash {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn record(&mut self, event: TraceEvent) {
        self.mix(event.time);
        self.mix((u64::from(event.element) << 32) | u64::from(event.kind));
        self.mix(event.entity);
    }

    #[must_use]
    pub fn finish(&self) -> u64 {
        self.state ^ (self.state >> 32)
    }

    fn mix(&mut self, word: u64) {
        // Adding the constant stops leading all-zero events from vanishing.
        self.state = (self.state.rotate_left(23) ^ word)
            .wrapping_add(MULTIPLIER)
            .wrapping_mul(MULTIPLIER);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hash(events: &[TraceEvent]) -> u64 {
        let mut hash = TraceHash::new();
        events.iter().for_each(|e| hash.record(*e));
        hash.finish()
    }

    #[test]
    fn every_field_and_the_order_matter() {
        let base = TraceEvent {
            time: 1,
            element: 2,
            kind: 3,
            entity: 4,
        };
        let variants = [
            TraceEvent { time: 9, ..base },
            TraceEvent { element: 9, ..base },
            TraceEvent { kind: 9, ..base },
            TraceEvent { entity: 9, ..base },
        ];
        for v in variants {
            assert_ne!(hash(&[base]), hash(&[v]));
            assert_ne!(hash(&[base, v]), hash(&[v, base]));
        }
    }

    #[test]
    fn zero_events_count() {
        let zero = TraceEvent::default();
        assert_ne!(hash(&[]), hash(&[zero]));
        assert_ne!(hash(&[zero]), hash(&[zero, zero]));
    }
}
