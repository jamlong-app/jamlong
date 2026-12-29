//! Single measurements, such as the waiting time of each entity.

/// Mean and variance by Welford's method, which stays exact for long runs.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Observations {
    count: u64,
    mean: f64,
    squares: f64,
    min: f64,
    max: f64,
}

impl Observations {
    pub fn add(&mut self, value: f64) {
        if self.count == 0 {
            (self.min, self.max) = (value, value);
        }
        self.count += 1;
        let before = value - self.mean;
        self.mean += before / self.count as f64;
        self.squares += before * (value - self.mean);
        self.min = self.min.min(value);
        self.max = self.max.max(value);
    }

    /// As if all of the others had been added here as well (Chan, Golub and
    /// LeVeque, 1979).
    pub fn merge(&mut self, others: &Self) {
        if others.count == 0 {
            return;
        }
        if self.count == 0 {
            *self = *others;
            return;
        }
        let (ours, theirs) = (self.count as f64, others.count as f64);
        let apart = others.mean - self.mean;
        let all = ours + theirs;
        self.mean += apart * theirs / all;
        self.squares += others.squares + apart * apart * ours * theirs / all;
        self.count += others.count;
        self.min = self.min.min(others.min);
        self.max = self.max.max(others.max);
    }

    #[must_use]
    pub fn count(&self) -> u64 {
        self.count
    }

    /// `None` without observations.
    #[must_use]
    pub fn mean(&self) -> Option<f64> {
        (self.count > 0).then_some(self.mean)
    }

    #[must_use]
    pub fn min(&self) -> Option<f64> {
        (self.count > 0).then_some(self.min)
    }

    #[must_use]
    pub fn max(&self) -> Option<f64> {
        (self.count > 0).then_some(self.max)
    }

    /// Of a sample. `None` with fewer than two observations.
    #[must_use]
    pub fn variance(&self) -> Option<f64> {
        (self.count > 1).then(|| self.squares / (self.count - 1) as f64)
    }
}

impl FromIterator<f64> for Observations {
    fn from_iter<T: IntoIterator<Item = f64>>(values: T) -> Self {
        let mut all = Self::default();
        values.into_iter().for_each(|v| all.add(v));
        all
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_a_hand_calculation() {
        let all: Observations = [2.0, 4.0, 4.0, 4.0, 5.0, 5.0, 7.0, 9.0]
            .into_iter()
            .collect();
        assert_eq!(all.mean(), Some(5.0));
        assert_eq!(all.variance(), Some(32.0 / 7.0));
        assert_eq!((all.min(), all.max()), (Some(2.0), Some(9.0)));
        assert_eq!(Observations::default().mean(), None);
    }

    #[test]
    fn two_parts_merge_into_the_whole() {
        let parts = [&[2.0, 4.0, 4.0][..], &[4.0, 5.0, 5.0, 7.0, 9.0], &[]];
        let mut all = Observations::default();
        for part in parts {
            all.merge(&part.iter().copied().collect());
        }
        assert_eq!((all.count(), all.mean()), (8, Some(5.0)));
        assert!((all.variance().unwrap() - 32.0 / 7.0).abs() < 1e-12);
        assert_eq!((all.min(), all.max()), (Some(2.0), Some(9.0)));
    }

    #[test]
    fn keeps_a_small_spread_around_a_large_value() {
        let all: Observations = (0..1000).map(|i| 1e9 + f64::from(i % 2)).collect();
        assert!((all.variance().unwrap() - 0.25).abs() < 1e-3);
    }
}
