//! What the samplers draw, by the formulas of the distributions: for the graph
//! beside a setting, and to check the samplers.

use crate::math::{self, exp, ln, ln_gamma, pow};
use crate::program::Function;
use sim_stats::Shape;

/// How likely each value is, and the share of a bell shape that is below 0 and
/// not in it. The values must pass `formula::check`. Nothing if they do not vary.
#[must_use]
pub fn shape(function: Function, values: &[f64]) -> Option<(Shape, f64)> {
    let at = |i: usize| values.get(i).copied().unwrap_or(0.0);
    let (mean, second) = (at(0), at(1));
    let smooth = |to: f64, power: f64, density: &dyn Fn(f64) -> f64| {
        let shape = Shape::from_density((0.0, to), power, false, density);
        Some((shape, 0.0))
    };
    let between = |from: f64, to: f64, density: &dyn Fn(f64) -> f64| {
        (to > from).then(|| (Shape::from_density((from, to), 1.0, true, density), 0.0))
    };
    match function {
        Function::Exponential => smooth(14.0 * mean, 2.0, &|x| exp(-x / mean)),
        Function::Uniform => between(mean, second, &|_| 1.0),
        Function::Triangular => {
            let (low, usual, high) = (mean, second, at(2));
            between(low, high, &|x| {
                if x < usual {
                    (x - low) / (usual - low)
                } else {
                    (high - x) / (high - usual)
                }
            })
        }
        Function::Normal if second > 0.0 => {
            let from = (mean - 6.0 * second).max(0.0);
            let density = |x: f64| exp(-0.5 * ((x - mean) / second) * ((x - mean) / second));
            let to = mean + 6.0 * second;
            let shape = Shape::from_density((from, to), 1.0, false, density);
            let all = Shape::from_density((mean - 6.0 * second, to), 1.0, false, density);
            Some((shape, all.share_up_to(0.0)))
        }
        Function::Lognormal if second > 0.0 => {
            let square = math::ln_1p((second / mean) * (second / mean));
            let middle = ln(mean) - square / 2.0;
            let far = |x: f64| ln(x) - middle;
            smooth(exp(middle + 4.5 * square.sqrt()), 3.0, &|x| {
                exp(-far(x) * far(x) / 2.0 / square) / x
            })
        }
        Function::Gamma if second > 0.0 => {
            let shape = (mean / second) * (mean / second);
            let to = mean + 14.0 * second.max(second * second / mean);
            smooth(to, (1.0 / shape).max(2.0), &|x| {
                exp((shape - 1.0) * ln(x / mean) - shape * (x / mean - 1.0))
            })
        }
        Function::Erlang => {
            let to = mean * (1.0 + 14.0 / second.sqrt());
            smooth(to, 2.0, &|x| {
                exp((second - 1.0) * ln(x / mean) - second * (x / mean - 1.0))
            })
        }
        Function::Weibull => {
            let scale = mean / math::gamma(1.0 + 1.0 / second);
            smooth(scale * pow(14.0, 1.0 / second), 2.0, &|x| {
                pow(x / scale, second - 1.0) * exp(-pow(x / scale, second))
            })
        }
        Function::Poisson if mean > 0.0 => {
            let most = (mean + 8.0 * mean.sqrt() + 8.0) as u32;
            let share = |k: f64| exp(k * ln(mean) - mean - ln_gamma(k + 1.0));
            let all = (0..=most).map(f64::from).map(|k| (k, share(k)));
            Some((Shape::from_values(all.collect()), 0.0))
        }
        Function::Values => {
            let all = values.as_chunks::<2>().0.iter();
            Some((
                Shape::from_values(all.map(|it| (it[0], it[1])).collect()),
                0.0,
            ))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::formula::{check, work_out};
    use crate::program::{Sampler, Term};
    use crate::random::{Stream, StreamKey};

    const COUNT: usize = 200_000;

    fn stream() -> Stream {
        Stream::new(StreamKey {
            seed: 42,
            replication: 0,
            element: "source",
            purpose: "arrivals",
        })
    }

    /// Averages and variances of the closed forms, then the whole shape
    /// (Kolmogorov-Smirnov), also of what is not even.
    #[test]
    fn samplers_match_theory() {
        let weibull = |shape: f64| {
            let g = |k: f64| math::gamma(1.0 + k / shape);
            9.0 * (g(2.0) / g(1.0) / g(1.0) - 1.0)
        };
        let cases: [(Function, &[f64], f64, f64); 15] = [
            (Function::Exponential, &[3.0], 3.0, 9.0),
            (Function::Uniform, &[1.0, 6.0], 3.5, 25.0 / 12.0),
            (Function::Triangular, &[1.0, 2.0, 6.0], 3.0, 21.0 / 18.0),
            (Function::Normal, &[50.0, 4.0], 50.0, 16.0),
            (Function::Lognormal, &[3.0, 1.5], 3.0, 2.25),
            (Function::Lognormal, &[3.0, 0.2], 3.0, 0.04),
            (Function::Gamma, &[3.0, 1.5], 3.0, 2.25),
            // The shape is below 1.
            (Function::Gamma, &[3.0, 4.5], 3.0, 20.25),
            (Function::Erlang, &[3.0, 4.0], 3.0, 2.25),
            (Function::Weibull, &[3.0, 2.0], 3.0, weibull(2.0)),
            (Function::Weibull, &[3.0, 0.7], 3.0, weibull(0.7)),
            (Function::Poisson, &[3.0], 3.0, 3.0),
            (Function::Poisson, &[400.0], 400.0, 400.0),
            (Function::Values, &[1.0, 3.0, 5.0, 1.0], 2.0, 3.0),
            (Function::Values, &[7.0, 0.0, 2.0, 5.0], 2.0, 0.0),
        ];
        for (function, values, mean, variance) in cases {
            let name = format!("{function:?} {values:?}");
            check(function, values).unwrap();
            let mut terms: Vec<_> = values.iter().map(|&it| Term::Number(it)).collect();
            terms.push(Term::Call(function, values.len() as u32));
            let mut stream = stream();
            let mut all: Vec<_> = (0..COUNT)
                .map(|_| work_out(&terms, crate::formula::Known::default(), &mut stream).unwrap())
                .collect();
            let n = COUNT as f64;
            let found: sim_stats::Observations = all.iter().copied().collect();
            let average = found.mean().unwrap();
            // Four standard errors.
            let error = 4.0 * (variance / n).sqrt() + 1e-9;
            assert!((average - mean).abs() < error, "{name}: {average}");
            let square = found.variance().unwrap();
            assert!(
                (square - variance).abs() <= variance * 0.05,
                "{name}: {square}"
            );

            let (shape, _) = shape(function, values).unwrap();
            assert!(
                (shape.average - mean).abs() < 0.002 * mean,
                "{name}: {shape:?}"
            );
            all.sort_by(f64::total_cmp);
            let mut distance: f64 = 0.0;
            for (i, x) in all.iter().enumerate() {
                // Of equal values, only the last one has all of them below it.
                if all.get(i + 1) != Some(x) {
                    let below = (i + 1) as f64 / n;
                    distance = distance.max((shape.share_up_to(*x) - below).abs());
                }
            }
            // Exceeded by chance once in about 1,000 seeds, and a little for the
            // cells of the shape.
            assert!(distance < 1.95 / n.sqrt() + 1e-4, "{name}: {distance}");
        }
    }

    /// A bell shape that begins at 0 is higher on average.
    #[test]
    fn a_time_in_a_bell_shape_is_never_below_0() {
        let (mean, deviation) = (1.0, 1.0);
        let mut stream = stream();
        let all: sim_stats::Observations = (0..COUNT)
            .map(|_| stream.draw(Sampler::Normal { mean, deviation }))
            .collect();
        // 1 + φ(1) / Φ(1), and Φ(-1).
        let average = 1.0 + 0.241_970_724_5 / 0.841_344_746_1;
        assert!(all.min().unwrap() >= 0.0);
        assert!((all.mean().unwrap() - average).abs() < 0.01, "{all:?}");
        let (shape, below) = shape(Function::Normal, &[mean, deviation]).unwrap();
        assert!((shape.average - average).abs() < 1e-3);
        assert!((below - 0.158_655_253_9).abs() < 1e-3, "{below}");
    }

    #[test]
    fn values_that_fit_nothing_are_refused() {
        for (function, values) in [
            (Function::Normal, &[1.0, -1.0] as &[f64]),
            (Function::Lognormal, &[0.0, 1.0]),
            (Function::Lognormal, &[1.0, 6.0]),
            (Function::Gamma, &[1.0, f64::NAN]),
            (Function::Erlang, &[1.0, 2.5]),
            (Function::Erlang, &[1.0, 0.0]),
            (Function::Weibull, &[1.0, 0.1]),
            (Function::Poisson, &[501.0]),
            (Function::Poisson, &[-1.0]),
            (Function::Values, &[1.0, 1.0, 2.0]),
            (Function::Values, &[1.0, 0.0]),
            (Function::Values, &[1.0, -1.0, 2.0, 3.0]),
        ] {
            assert!(check(function, values).is_err(), "{function:?} {values:?}");
        }
    }
}
