//! Named random streams and samplers (D5).

use crate::math;
use crate::program::Sampler;
use rand_chacha::ChaCha8Rng;
use rand_core::{Rng, SeedableRng};

/// Which stream to use. Each block and purpose has its own, so changing one
/// block leaves every other block's draws unchanged.
#[derive(Clone, Copy, Debug)]
pub struct StreamKey<'a> {
    pub seed: u64,
    pub replication: u64,
    pub element: &'a str,
    pub purpose: &'a str,
}

#[derive(Clone, Debug)]
pub struct Stream(ChaCha8Rng);

impl Stream {
    #[must_use]
    pub fn new(key: StreamKey) -> Self {
        let words = [
            key.seed,
            key.replication,
            name_hash(key.element),
            name_hash(key.purpose),
        ];
        let mut bytes = [0; 32];
        for (chunk, word) in bytes.as_chunks_mut::<8>().0.iter_mut().zip(words) {
            *chunk = word.to_le_bytes();
        }
        Self(ChaCha8Rng::from_seed(bytes))
    }

    pub fn bits(&mut self) -> u64 {
        self.0.next_u64()
    }

    /// Evenly spread from 0 up to, but not including, 1.
    pub fn uniform(&mut self) -> f64 {
        (self.bits() >> 11) as f64 / 9_007_199_254_740_992.0 // 2^53
    }

    /// Time between events that happen at random, `mean` apart on average.
    pub fn exponential(&mut self, mean: f64) -> f64 {
        // 1 - u is never 0, whose logarithm is infinite.
        -mean * math::ln(1.0 - self.uniform())
    }

    /// Spread evenly between `min` and `max`.
    pub fn uniform_between(&mut self, min: f64, max: f64) -> f64 {
        min + (max - min) * self.uniform()
    }

    /// Between `min` and `max`, mostly near `mode`, by inverting its distribution.
    pub fn triangular(&mut self, min: f64, mode: f64, max: f64) -> f64 {
        let u = self.uniform();
        let width = max - min;
        if width <= 0.0 {
            return min;
        }
        if u * width < mode - min {
            min + (u * width * (mode - min)).sqrt()
        } else {
            max - ((1.0 - u) * width * (max - mode)).sqrt()
        }
    }

    pub fn draw(&mut self, sampler: Sampler) -> f64 {
        match sampler {
            Sampler::Constant(value) => value,
            Sampler::Exponential { mean } => self.exponential(mean),
            Sampler::Uniform { min, max } => self.uniform_between(min, max),
            Sampler::Triangular { min, mode, max } => self.triangular(min, mode, max),
            Sampler::Attribute { .. } => unreachable!("its entity knows the value"),
        }
    }
}

/// FNV-1a. ChaCha does the mixing, so this only has to tell names apart.
fn name_hash(name: &str) -> u64 {
    name.bytes().fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: StreamKey = StreamKey {
        seed: 42,
        replication: 0,
        element: "source",
        purpose: "arrivals",
    };

    #[test]
    fn exponential_matches_golden_values() {
        let mut stream = Stream::new(KEY);
        let actual: Vec<u64> = (0..4).map(|_| stream.exponential(2.0).to_bits()).collect();
        assert_eq!(
            actual,
            [
                4595387607697217674,
                4597949729348536703,
                4612402684401073279,
                4598900146437524283
            ]
        );
    }

    #[test]
    fn every_part_of_the_key_matters() {
        let keys = [
            KEY,
            StreamKey { seed: 43, ..KEY },
            StreamKey {
                replication: 1,
                ..KEY
            },
            StreamKey {
                element: "sink",
                ..KEY
            },
            StreamKey {
                purpose: "delays",
                ..KEY
            },
        ];
        let mut first: Vec<u64> = keys.map(|k| Stream::new(k).bits()).to_vec();
        first.sort_unstable();
        first.dedup();
        assert_eq!(first.len(), keys.len());
    }

    /// Mean and spread against theory, then the whole shape (Kolmogorov-Smirnov).
    #[test]
    fn exponential_matches_theory() {
        const COUNT: usize = 200_000;
        const MEAN: f64 = 3.0;
        let mut stream = Stream::new(KEY);
        let mut samples: Vec<f64> = (0..COUNT).map(|_| stream.exponential(MEAN)).collect();
        let n = COUNT as f64;
        let mean = samples.iter().sum::<f64>() / n;
        let variance = samples.iter().map(|x| (x - mean) * (x - mean)).sum::<f64>() / n;
        // Four standard errors.
        assert!((mean - MEAN).abs() < 4.0 * MEAN / n.sqrt(), "{mean}");
        assert!(
            (variance - MEAN * MEAN).abs() < 4.0 * MEAN * MEAN * (8.0 / n).sqrt(),
            "{variance}"
        );
        samples.sort_by(f64::total_cmp);
        let distance = samples
            .iter()
            .enumerate()
            .map(|(i, x)| (1.0 - math::exp(-x / MEAN) - i as f64 / n).abs())
            .fold(0.0, f64::max);
        // Exceeded by chance once in about 1,000 seeds.
        assert!(distance < 1.95 / n.sqrt(), "{distance}");
    }

    #[test]
    fn uniform_and_triangular_match_golden_values() {
        let mut stream = Stream::new(KEY);
        let actual = [
            stream.uniform_between(5.0, 15.0).to_bits(),
            stream.triangular(1.0, 2.0, 6.0).to_bits(),
            stream.triangular(1.0, 2.0, 6.0).to_bits(),
        ];
        assert_eq!(
            actual,
            [
                4618246569101046692,
                4610593537587599849,
                4615052394303752493
            ]
        );
    }

    /// Means and variances of the closed forms, within four standard errors.
    #[test]
    fn uniform_and_triangular_match_theory() {
        const COUNT: usize = 200_000;
        let (a, m, b) = (1.0, 2.0, 6.0);
        let triangular = Sampler::Triangular {
            min: a,
            mode: m,
            max: b,
        };
        let square = (a * a + b * b + m * m - a * b - a * m - b * m) / 18.0;
        for (sampler, mean, variance) in [
            (Sampler::Uniform { min: a, max: b }, 3.5, 25.0 / 12.0),
            (triangular, 3.0, square),
        ] {
            let mut stream = Stream::new(KEY);
            let all: sim_stats::Observations = (0..COUNT).map(|_| stream.draw(sampler)).collect();
            let error = 4.0 * (variance / COUNT as f64).sqrt();
            assert!((all.mean().unwrap() - mean).abs() < error, "{all:?}");
            assert!(
                (all.variance().unwrap() / variance - 1.0).abs() < 0.015,
                "{all:?}"
            );
            assert!(all.min().unwrap() >= a && all.max().unwrap() <= b);
        }
    }
}
