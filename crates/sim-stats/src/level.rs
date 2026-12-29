//! A value that holds until it changes, such as the length of a queue.

/// Times are nanoseconds since the start of the run.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Level {
    value: u32,
    max: u32,
    since: u64,
    from: u64,
    /// Sum of value times nanoseconds. Whole numbers, so the order in which
    /// parts are added does not matter.
    area: u128,
}

impl Level {
    pub fn set(&mut self, now: u64, value: u32) {
        self.area += u128::from(self.value) * u128::from(now - self.since);
        self.since = now;
        self.value = value;
        self.max = self.max.max(value);
    }

    #[must_use]
    pub fn value(&self) -> u32 {
        self.value
    }

    #[must_use]
    pub fn max(&self) -> u32 {
        self.max
    }

    /// Average over time. The current value if no time has passed.
    #[must_use]
    pub fn average(&self, now: u64) -> f64 {
        if now == self.from {
            return f64::from(self.value);
        }
        let area = self.area + u128::from(self.value) * u128::from(now - self.since);
        area as f64 / (now - self.from) as f64
    }

    /// The value times the seconds that it held, such as the hours of all workers
    /// together.
    #[must_use]
    pub fn seconds(&self, now: u64) -> f64 {
        let area = self.area + u128::from(self.value) * u128::from(now - self.since);
        area as f64 / 1e9
    }

    /// Forgets the past, for the end of a warm-up.
    pub fn restart(&mut self, now: u64) {
        *self = Self {
            value: self.value,
            max: self.value,
            since: now,
            from: now,
            area: 0,
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn weighs_values_by_time() {
        let mut level = Level::default();
        level.set(10, 4);
        level.set(20, 1);
        // 10 at 0, 10 at 4 and 20 at 1.
        assert_eq!(level.average(40), 1.5);
        assert_eq!(level.max(), 4);
        assert_eq!(level.seconds(40), 60.0 / 1e9);
        level.restart(40);
        assert_eq!(level.average(40), 1.0);
        assert_eq!(level.average(50), 1.0);
        assert_eq!(level.max(), 1);
    }
}
