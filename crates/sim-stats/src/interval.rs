//! Confidence intervals across independent replications.

use crate::Observations;

/// The true mean lies between `low` and `high` with the chosen confidence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Interval {
    pub mean: f64,
    pub half_width: f64,
}

impl Interval {
    #[must_use]
    pub fn low(&self) -> f64 {
        self.mean - self.half_width
    }

    #[must_use]
    pub fn high(&self) -> f64 {
        self.mean + self.half_width
    }

    #[must_use]
    pub fn contains(&self, value: f64) -> bool {
        (self.low()..=self.high()).contains(&value)
    }
}

/// One observation per replication. `None` with fewer than two, because one run
/// says nothing about the spread. `confidence` is between 0 and 1, such as 0.95.
#[must_use]
pub fn confidence_interval(runs: &Observations, confidence: f64) -> Option<Interval> {
    let (mean, variance) = (runs.mean()?, runs.variance()?);
    let t = student_t_quantile(f64::midpoint(1.0, confidence), runs.count() - 1);
    Some(Interval {
        mean,
        half_width: t * (variance / runs.count() as f64).sqrt(),
    })
}

/// The value that a Student t variable stays below with probability `p`,
/// for `p` from 0.5 up to, but not including, 1.
#[must_use]
pub fn student_t_quantile(p: f64, freedom: u64) -> f64 {
    let freedom = freedom as f64;
    // Chance of a value above t.
    let above = |t: f64| 0.5 * incomplete_beta(freedom / (freedom + t * t), freedom / 2.0, 0.5);
    let (mut low, mut high) = (0.0, 1.0);
    while above(high) > 1.0 - p && high < 1e12 {
        high *= 2.0;
    }
    // Halving 100 times goes far below the precision of an f64.
    for _ in 0..100 {
        let middle = f64::midpoint(low, high);
        if above(middle) > 1.0 - p {
            low = middle;
        } else {
            high = middle;
        }
    }
    f64::midpoint(low, high)
}

/// Regularised incomplete beta function, by its continued fraction
/// (NIST Digital Library of Mathematical Functions, 8.17.22).
fn incomplete_beta(x: f64, a: f64, b: f64) -> f64 {
    if x <= 0.0 {
        return 0.0;
    }
    if x >= 1.0 {
        return 1.0;
    }
    // The fraction converges fast only on this side.
    if x > (a + 1.0) / (a + b + 2.0) {
        return 1.0 - incomplete_beta(1.0 - x, b, a);
    }
    let scale = libm::exp(
        libm::lgamma(a + b) - libm::lgamma(a) - libm::lgamma(b)
            + a * libm::log(x)
            + b * libm::log(1.0 - x),
    );
    // Lentz's method.
    let tiny = 1e-300;
    let not_zero = |v: f64| if v.abs() < tiny { tiny } else { v };
    let (mut c, mut d) = (1.0, 1.0 / not_zero(1.0 - (a + b) * x / (a + 1.0)));
    let mut fraction = d;
    for i in 1..500 {
        let m = f64::from(i);
        let even = m * (b - m) * x / ((a + 2.0 * m - 1.0) * (a + 2.0 * m));
        let odd = -(a + m) * (a + b + m) * x / ((a + 2.0 * m) * (a + 2.0 * m + 1.0));
        let mut change = 1.0;
        for term in [even, odd] {
            d = 1.0 / not_zero(1.0 + term * d);
            c = not_zero(1.0 + term / c);
            change = c * d;
            fraction *= change;
        }
        if (change - 1.0).abs() < 1e-15 {
            break;
        }
    }
    scale * fraction / a
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Published table of the t distribution.
    #[test]
    fn matches_the_t_table() {
        for (p, freedom, expected) in [
            (0.975, 1, 12.706),
            (0.975, 2, 4.303),
            (0.975, 9, 2.262),
            (0.975, 29, 2.045),
            (0.975, 1000, 1.962),
            (0.95, 10, 1.812),
            (0.995, 5, 4.032),
        ] {
            let t = student_t_quantile(p, freedom);
            assert!((t - expected).abs() < 0.0006, "{freedom}: {t}");
        }
    }

    #[test]
    fn matches_a_hand_calculation() {
        let runs = [10.0, 12.0, 11.0, 13.0, 14.0].into_iter().collect();
        let interval = confidence_interval(&runs, 0.95).unwrap();
        assert_eq!(interval.mean, 12.0);
        // 2.776 x sqrt(2.5 / 5)
        assert!((interval.half_width - 1.963).abs() < 0.001);
        assert!(interval.contains(13.9) && !interval.contains(14.0));
        assert_eq!(
            confidence_interval(&[1.0].into_iter().collect(), 0.95),
            None
        );
    }
}
