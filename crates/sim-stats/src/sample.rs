//! Measurements that people want to know more about than their average.

use crate::{Level, Observations, quantile};
use std::collections::BTreeMap;

/// Values that are kept. When there are twice as many, every second one goes.
const KEPT: usize = 25_000;

/// What there is to say about many values. All of it is absent without values.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Overview {
    pub count: u64,
    pub average: Option<f64>,
    pub smallest: Option<f64>,
    pub largest: Option<f64>,
    /// This share of all values is not above it: half, 90% and 95%.
    pub below: Option<[f64; 3]>,
    /// The share of values that are not above the target, if there is one.
    pub within: Option<f64>,
}

const SHARES: [f64; 3] = [0.5, 0.9, 0.95];

/// Single values, such as a time for each entity.
///
/// Everything is exact, except that `below` comes from at least 25 000 values
/// spread evenly over all of them once there are more than 50 000.
#[derive(Clone, Debug, PartialEq)]
pub struct Sample {
    all: Observations,
    target: Option<f64>,
    within: u64,
    kept: Vec<f64>,
    /// One of so many is kept.
    every: u64,
}

impl Sample {
    #[must_use]
    pub fn new(target: Option<f64>) -> Self {
        Self {
            all: Observations::default(),
            target,
            within: 0,
            kept: Vec::new(),
            every: 1,
        }
    }

    pub fn add(&mut self, value: f64) {
        if self.all.count().is_multiple_of(self.every) {
            self.kept.push(value);
            if self.kept.len() == 2 * KEPT {
                let mut at = 0;
                self.kept.retain(|_| {
                    at += 1;
                    at % 2 == 1
                });
                self.every *= 2;
            }
        }
        self.all.add(value);
        self.within += u64::from(self.target.is_some_and(|target| value <= target));
    }

    /// Forgets the past, for the end of a warm-up.
    pub fn restart(&mut self) {
        *self = Self::new(self.target);
    }

    #[must_use]
    pub fn overview(&self) -> Overview {
        let mut sorted = self.kept.clone();
        sorted.sort_by(f64::total_cmp);
        let count = self.all.count();
        let below = SHARES.map(|share| quantile(&sorted, share));
        Overview {
            count,
            average: self.all.mean(),
            smallest: self.all.min(),
            largest: self.all.max(),
            below: match below {
                [Some(half), Some(most), Some(nearly)] => Some([half, most, nearly]),
                _ => None,
            },
            within: (self.target)
                .filter(|_| count > 0)
                .map(|_| self.within as f64 / count as f64),
        }
    }
}

/// How many there are at a time, with how long there were how many.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Levels {
    level: Level,
    since: u64,
    /// Nanoseconds for each number.
    spent: BTreeMap<u32, u64>,
}

impl Levels {
    /// Times are nanoseconds since the start of the run.
    pub fn set(&mut self, now: u64, value: u32) {
        let before = self.level.value();
        if now > self.since {
            *self.spent.entry(before).or_default() += now - self.since;
        }
        self.since = now;
        self.level.set(now, value);
    }

    #[must_use]
    pub fn value(&self) -> u32 {
        self.level.value()
    }

    pub fn restart(&mut self, now: u64) {
        self.level.restart(now);
        self.since = now;
        self.spent.clear();
    }

    /// Numbers that were there for no time do not count. `count` is up to the
    /// caller, and a target says for which share of the time it was kept.
    #[must_use]
    pub fn overview(&self, now: u64, count: u64, target: Option<f64>) -> Overview {
        let mut spent = self.spent.clone();
        if now > self.since {
            *spent.entry(self.level.value()).or_default() += now - self.since;
        }
        let total: u64 = spent.values().sum();
        let (Some(smallest), Some(largest)) = (spent.keys().next(), spent.keys().next_back())
        else {
            return Overview {
                count,
                ..Overview::default()
            };
        };
        let below = |share: f64| {
            let mut before = 0;
            for (&number, &time) in &spent {
                before += time;
                if before as f64 >= share * total as f64 {
                    return f64::from(number);
                }
            }
            f64::from(*largest)
        };
        let within = |target: f64| {
            let kept = spent.iter().filter(|it| f64::from(*it.0) <= target);
            kept.map(|it| *it.1).sum::<u64>() as f64 / total as f64
        };
        Overview {
            count,
            average: Some(self.level.average(now)),
            smallest: Some((*smallest).into()),
            largest: Some((*largest).into()),
            below: Some(SHARES.map(below)),
            within: target.map(within),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_overview_by_hand() {
        let mut sample = Sample::new(Some(4.0));
        assert_eq!(sample.overview(), Overview::default());
        for value in [8.0, 1.0, 16.0, 4.0, 2.0] {
            sample.add(value);
        }
        let found = sample.overview();
        assert_eq!((found.count, found.average), (5, Some(6.2)));
        assert_eq!((found.smallest, found.largest), (Some(1.0), Some(16.0)));
        // Between the two nearest: 0.9 and 0.95 of the way from 1 to 5.
        let [half, most, nearly] = found.below.unwrap();
        assert_eq!(half, 4.0);
        assert!((most - 12.8).abs() < 1e-12 && (nearly - 14.4).abs() < 1e-12);
        assert_eq!(found.within, Some(0.6));
        sample.restart();
        assert_eq!(sample, Sample::new(Some(4.0)));
    }

    #[test]
    fn very_many_values_stay_close() {
        let mut sample = Sample::new(Some(0.25));
        let many = 1_000_000_u32;
        // Goes through all of them in another order.
        for i in 0..u64::from(many) {
            let value = i * 618_033 % u64::from(many);
            sample.add(value as f64 / f64::from(many));
        }
        assert!((KEPT..2 * KEPT).contains(&sample.kept.len()));
        let found = sample.overview();
        assert_eq!(found.count, u64::from(many));
        assert_eq!(found.within, Some(0.250_001));
        for (value, share) in found.below.unwrap().into_iter().zip(SHARES) {
            assert!((value - share).abs() < 0.005, "{value}, not {share}");
        }
    }

    #[test]
    fn levels_count_time() {
        let mut levels = Levels::default();
        assert_eq!(levels.overview(0, 0, None), Overview::default());
        // 0 for 10, then 5 for no time, 3 for 80 and 1 for 10.
        levels.set(10, 5);
        levels.set(10, 3);
        levels.set(90, 1);
        let found = levels.overview(100, 7, Some(1.0));
        assert_eq!((found.count, found.average), (7, Some(2.5)));
        assert_eq!((found.smallest, found.largest), (Some(0.0), Some(3.0)));
        assert_eq!(found.below, Some([3.0, 3.0, 3.0]));
        assert_eq!(found.within, Some(0.2));
        levels.restart(100);
        assert_eq!(levels.overview(110, 0, None).average, Some(1.0));
    }
}
