//! Simulated time.

use std::ops::Add;

const NANOS_PER_SECOND: f64 = 1e9;

/// Nanoseconds since the start of the run. The range is about 584 years.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct SimTime(pub u64);

impl SimTime {
    /// Rounds to the nearest nanosecond. `None` if negative, not a number, or
    /// beyond the range.
    #[must_use]
    pub fn from_seconds(seconds: f64) -> Option<Self> {
        let nanos = (seconds * NANOS_PER_SECOND).round();
        // 2^64 is the first value that does not fit.
        (0.0..18_446_744_073_709_551_616.0)
            .contains(&nanos)
            .then_some(Self(nanos as u64))
    }

    #[must_use]
    pub fn as_seconds(self) -> f64 {
        self.0 as f64 / NANOS_PER_SECOND
    }
}

impl Add for SimTime {
    type Output = Self;

    /// Stops at the end of the range instead of wrapping round to the past.
    fn add(self, delay: Self) -> Self {
        Self(self.0.saturating_add(delay.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_seconds() {
        assert_eq!(SimTime::from_seconds(1.5), Some(SimTime(1_500_000_000)));
        assert_eq!(SimTime::from_seconds(0.4e-9), Some(SimTime(0)));
        for bad in [-1.0, f64::NAN, f64::INFINITY, 1e20] {
            assert_eq!(SimTime::from_seconds(bad), None, "{bad}");
        }
        assert_eq!(SimTime(2_500_000_000).as_seconds(), 2.5);
    }

    #[test]
    fn never_goes_back() {
        assert_eq!(SimTime(u64::MAX) + SimTime(1), SimTime(u64::MAX));
    }
}
