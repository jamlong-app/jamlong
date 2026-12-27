//! Named random streams and samplers (D5).

use crate::math;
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
}
