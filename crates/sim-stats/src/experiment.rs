//! For experiments: how many runs are enough, how results spread, and where a
//! warm-up ends.

use crate::{Observations, student_t_quantile};

/// More runs than this are not worth waiting for.
const MOST_RUNS: u64 = 100_000;

/// How many runs it takes until the interval around the mean is this narrow on
/// each side, if the spread stays as it is. `None` with fewer than two runs, or
/// if it takes more than 100,000.
#[must_use]
pub fn runs_needed(runs: &Observations, confidence: f64, half_width: f64) -> Option<u64> {
    let deviation = runs.variance()?.sqrt();
    let is_enough = |n: u64| {
        let t = student_t_quantile(f64::midpoint(1.0, confidence), n - 1);
        t * deviation <= half_width * (n as f64).sqrt()
    };
    if deviation == 0.0 {
        return Some(2);
    }
    if half_width.is_nan() || half_width <= 0.0 || !is_enough(MOST_RUNS) {
        return None;
    }
    // The interval only gets narrower with more runs.
    let (mut few, mut enough) = (1, MOST_RUNS);
    while enough - few > 1 {
        let middle = u64::midpoint(few, enough);
        if is_enough(middle) {
            enough = middle;
        } else {
            few = middle;
        }
    }
    Some(enough)
}

/// The value that a share `p` of all lies below, between the two nearest ones
/// (type 7 of Hyndman and Fan, 1996). `sorted` goes from low to high.
#[must_use]
pub fn quantile(sorted: &[f64], p: f64) -> Option<f64> {
    let last = sorted.len().checked_sub(1)?;
    let place = p.clamp(0.0, 1.0) * last as f64;
    let below = place.floor();
    let (low, high) = (sorted[below as usize], sorted[place.ceil() as usize]);
    Some(low + (high - low) * (place - below))
}

/// Values in one batch.
const BATCH: usize = 5;

/// How many values at the start to leave out, because the series still depends
/// on how it began: MSER-5 (White, Cobb and Spratt, 2000). It only looks in the
/// first half, because a chance calm near the end often scores best. `None` if
/// the end of that half is best: the series does not settle, so a longer run is
/// needed.
#[must_use]
pub fn warm_up(series: &[f64]) -> Option<usize> {
    let batches: Vec<f64> = series
        .as_chunks::<BATCH>()
        .0
        .iter()
        .map(|batch| batch.iter().sum::<f64>() / BATCH as f64)
        .collect();
    let score = |rest: &[f64]| {
        let all: Observations = rest.iter().copied().collect();
        // The squared error of the mean, without the correction for a sample.
        let count = rest.len() as f64;
        all.variance().unwrap_or(0.0) * (count - 1.0) / (count * count)
    };
    if batches.len() < 2 * BATCH {
        return None;
    }
    let half = batches.len() / 2;
    let best = (0..=half).min_by(|&a, &b| {
        let [a, b] = [a, b].map(|from| score(&batches[from..]));
        a.total_cmp(&b)
    })?;
    (best < half).then_some(best * BATCH)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::confidence_interval;

    #[test]
    fn enough_runs_are_the_fewest() {
        // Variance 2.5. With 10 runs 2.262 x sqrt(2.5 / 10) = 1.131, and with 9
        // runs 2.306 x sqrt(2.5 / 9) = 1.215.
        let runs: Observations = [10.0, 12.0, 11.0, 13.0, 14.0].into_iter().collect();
        assert_eq!(runs_needed(&runs, 0.95, 1.2), Some(10));
        assert_eq!(runs_needed(&runs, 0.95, 1.22), Some(9));
        let now = confidence_interval(&runs, 0.95).unwrap().half_width;
        assert_eq!(runs_needed(&runs, 0.95, now * 1.000_001), Some(5));
        assert_eq!(runs_needed(&runs, 0.95, 0.0), None);
        assert_eq!(runs_needed(&runs, 0.95, 1e-9), None);
        let same: Observations = [3.0, 3.0, 3.0].into_iter().collect();
        assert_eq!(runs_needed(&same, 0.95, 0.1), Some(2));
        assert_eq!(runs_needed(&[1.0].into_iter().collect(), 0.95, 1.0), None);
    }

    #[test]
    fn quantiles_by_hand() {
        let sorted = [1.0, 2.0, 4.0, 8.0, 16.0];
        assert_eq!(quantile(&sorted, 0.5), Some(4.0));
        assert_eq!(quantile(&sorted, 0.1), Some(1.4));
        assert_eq!(quantile(&sorted, 1.0), Some(16.0));
        assert_eq!(quantile(&[], 0.5), None);
        assert_eq!(quantile(&[7.0], 0.9), Some(7.0));
    }

    #[test]
    fn a_warm_up_ends_where_the_series_settles() {
        // Rises for 40 values, and then goes up and down around 20.
        let settles = |i: i32| f64::from(i.min(40)) / 2.0 + f64::from(i * 7 % 5) - 2.0;
        let series: Vec<f64> = (0..240).map(settles).collect();
        let found = warm_up(&series).unwrap();
        assert!((30..=45).contains(&found), "{found}");
        // Nothing to leave out.
        let calm: Vec<f64> = (0..240).map(|i| f64::from(i * 7 % 5)).collect();
        assert_eq!(warm_up(&calm), Some(0));
        // It never settles.
        let grows: Vec<f64> = (0..240).map(f64::from).collect();
        assert_eq!(warm_up(&grows), None);
        assert_eq!(warm_up(&[1.0; 8]), None);
    }
}
