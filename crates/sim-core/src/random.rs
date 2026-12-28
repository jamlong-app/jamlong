//! Named random streams and samplers (D5).

use crate::math;
use crate::program::Sampler;
use rand_chacha::ChaCha8Rng;
use rand_core::{Rng, SeedableRng};
use std::f64::consts::TAU;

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

    /// Bell shape around `mean`, by the method of Box and Muller. It always takes
    /// two random numbers, so the draws after it stay the same.
    pub fn normal(&mut self, mean: f64, deviation: f64) -> f64 {
        let far = (-2.0 * math::ln(1.0 - self.uniform())).sqrt();
        mean + deviation * far * math::cos(TAU * self.uniform())
    }

    /// Its logarithm has a bell shape. `mean` and `deviation` are its own.
    pub fn lognormal(&mut self, mean: f64, deviation: f64) -> f64 {
        let square = math::ln_1p((deviation / mean) * (deviation / mean));
        math::exp(self.normal(math::ln(mean) - square / 2.0, square.sqrt()))
    }

    /// By the method of Marsaglia and Tsang (2000).
    pub fn gamma(&mut self, mean: f64, deviation: f64) -> f64 {
        if deviation == 0.0 {
            return mean;
        }
        let shape = (mean / deviation) * (mean / deviation);
        // Below 1, from the shape that is one higher.
        let raised = if shape < 1.0 { shape + 1.0 } else { shape };
        let d = raised - 1.0 / 3.0;
        let c = 1.0 / (9.0 * d).sqrt();
        let found = loop {
            let x = self.normal(0.0, 1.0);
            let v = (1.0 + c * x) * (1.0 + c * x) * (1.0 + c * x);
            // 1 - u is never 0, whose logarithm is infinite.
            let u = 1.0 - self.uniform();
            if v > 0.0 && math::ln(u) < 0.5 * x * x + d - d * v + d * math::ln(v) {
                break d * v;
            }
        };
        let found = if shape < 1.0 {
            found * math::pow(1.0 - self.uniform(), 1.0 / shape)
        } else {
            found
        };
        found * deviation * (deviation / mean)
    }

    /// `steps` random times, one after the other.
    pub fn erlang(&mut self, mean: f64, steps: u32) -> f64 {
        let each = mean / f64::from(steps);
        (0..steps).map(|_| self.exponential(each)).sum()
    }

    /// By inverting its distribution.
    pub fn weibull(&mut self, mean: f64, shape: f64) -> f64 {
        let scale = mean / math::gamma(1.0 + 1.0 / shape);
        scale * math::pow(-math::ln(1.0 - self.uniform()), 1.0 / shape)
    }

    /// Whole numbers, by inverting their distribution one by one. `mean` must be
    /// small enough that `exp(-mean)` is not 0.
    pub fn poisson(&mut self, mean: f64) -> f64 {
        let mut left = self.uniform();
        let (mut count, mut share) = (0.0, math::exp(-mean));
        // Far out, a share is too small to change what is left.
        while left >= share && share > 0.0 {
            left -= share;
            count += 1.0;
            share *= mean / count;
        }
        count
    }

    /// One of the values. Each of them has its share after it.
    pub fn one_of(&mut self, pairs: &[f64]) -> f64 {
        let pairs = pairs.as_chunks::<2>().0;
        let all: f64 = pairs.iter().map(|[_, share]| share).sum();
        let mut left = self.uniform() * all;
        for [value, share] in pairs {
            if left < *share {
                return *value;
            }
            left -= share;
        }
        // Rounding can leave a little.
        let last = pairs.iter().rfind(|[_, share]| *share > 0.0);
        last.map_or(0.0, |it| it[0])
    }

    /// Never below 0. Where a bell shape would be, it is drawn again.
    pub fn draw(&mut self, sampler: Sampler) -> f64 {
        match sampler {
            Sampler::Constant(value) => value,
            Sampler::Normal { mean, deviation } => loop {
                let value = self.normal(mean, deviation);
                if value >= 0.0 {
                    return value;
                }
            },
            Sampler::Exponential { mean } => self.exponential(mean),
            Sampler::Uniform { min, max } => self.uniform_between(min, max),
            Sampler::Triangular { min, mode, max } => self.triangular(min, mode, max),
            Sampler::Attribute { .. } | Sampler::Formula(_) => {
                unreachable!("`Program::draw` knows more")
            }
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

    #[test]
    fn other_samplers_match_golden_values() {
        let mut stream = Stream::new(KEY);
        let actual = [
            stream.normal(5.0, 1.0).to_bits(),
            stream.lognormal(5.0, 2.5).to_bits(),
            stream.gamma(5.0, 2.5).to_bits(),
            stream.gamma(5.0, 7.5).to_bits(),
            stream.erlang(5.0, 3).to_bits(),
            stream.weibull(5.0, 2.0).to_bits(),
            stream.poisson(4.0).to_bits(),
            stream.one_of(&[1.0, 30.0, 2.0, 50.0, 3.0, 20.0]).to_bits(),
            stream.uniform().to_bits(),
        ];
        assert_eq!(
            actual,
            [
                4617666926661076494,
                4619785595574858848,
                4617681126916859759,
                4622349155347694082,
                4619822967429797540,
                4615541652274029559,
                4619567317775286272,
                4611686018427387904,
                4604730455557993883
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
