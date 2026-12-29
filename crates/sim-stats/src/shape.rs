//! How likely each value is of something that varies, to show it to people.

/// Of something without steps. More would not show.
const CELLS: u32 = 1500;
/// Most points of a drawn line.
const POINTS: f64 = 120.0;
/// Of a line that is drawn from samples.
const BINS: usize = 36;
/// Fewer different values than this are drawn one by one.
const FEW: usize = 40;

/// What a drawing of it needs.
#[derive(Clone, Debug, PartialEq)]
pub struct Picture {
    /// One line, or a bar for each value.
    pub smooth: bool,
    /// The largest value that shows.
    pub end: f64,
    /// Values with their heights, from 0 to 1.
    pub points: Vec<(f64, f64)>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Shape {
    pub average: f64,
    pub picture: Picture,
    /// Values from the first to the second, and the share of all up to there.
    cells: Vec<(f64, f64, f64)>,
}

impl Shape {
    /// Of something that can have any value from `from` to `to`, by how likely it
    /// is at each. It does not have to add up to 1. A higher `power` looks closer
    /// at the values near `from`. `ends` if nothing can lie above `to`.
    #[must_use]
    pub fn from_density(
        (from, to): (f64, f64),
        power: f64,
        ends: bool,
        density: impl Fn(f64) -> f64,
    ) -> Self {
        let edge = |i: u32| {
            let share = f64::from(i) / f64::from(CELLS);
            from + (to - from) * libm::pow(share, power)
        };
        let cells: Vec<_> = (0..CELLS).map(|i| (edge(i), edge(i + 1))).collect();
        let heights: Vec<_> = cells.iter().map(|(a, b)| density((a + b) / 2.0)).collect();
        let shares = cells.iter().zip(&heights).map(|((a, b), h)| (b - a) * h);
        let mut shape = Self::from_cells(cells.iter().copied().zip(shares));
        let end = if ends {
            to * 1.12
        } else {
            shape.quantile(0.985) * 1.05
        };
        let mut points: Vec<(f64, f64)> = Vec::new();
        for ((a, b), height) in cells.iter().zip(&heights) {
            let at = (a + b) / 2.0;
            let is_far = points
                .last()
                .is_none_or(|it| at - it.0 >= (end - from) / POINTS);
            if at <= end && is_far {
                points.push((at, *height));
            }
        }
        // A sharp peak would leave the rest too low to see.
        let mut sorted: Vec<_> = points.iter().map(|it| it.1).collect();
        sorted.sort_by(f64::total_cmp);
        let highest = sorted.last().copied().unwrap_or(1.0);
        let usual = sorted.get(sorted.len() * 94 / 100).copied();
        let top = highest.min(usual.unwrap_or(1.0) * 1.6);
        for point in &mut points {
            point.1 = (point.1 / top).min(1.0);
        }
        shape.picture = Picture {
            smooth: true,
            end,
            points,
        };
        shape
    }

    /// Of single values, each with its share. They do not have to add up to 1.
    #[must_use]
    pub fn from_values(mut all: Vec<(f64, f64)>) -> Self {
        all.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut shape = Self::from_cells(all.iter().map(|&(x, share)| ((x, x), share)));
        let top = all.iter().map(|it| it.1).fold(0.0, f64::max);
        let points = all.into_iter().map(|(x, share)| (x, share / top));
        let points: Vec<_> = points.filter(|it| it.1 > 0.005).collect();
        shape.picture = Picture {
            smooth: false,
            end: points.last().map_or(0.0, |it| it.0),
            points,
        };
        shape
    }

    /// Of values that were drawn. Nothing if there are none.
    #[must_use]
    pub fn from_samples(mut all: Vec<f64>) -> Option<Self> {
        all.sort_by(f64::total_cmp);
        let &first = all.first()?;
        let mut values: Vec<(f64, f64)> = Vec::new();
        for &x in &all {
            if let Some(last) = values.last_mut()
                && x - last.0 <= 1e-9 * x.abs()
            {
                last.1 += 1.0;
            } else if values.len() == FEW {
                values.clear();
                break;
            } else {
                values.push((x, 1.0));
            }
        }
        if !values.is_empty() {
            return Some(Self::from_values(values));
        }
        let mut shape = Self::from_cells(all.iter().map(|&x| ((x, x), 1.0)));
        let end = shape.quantile(0.985);
        let width = (end - first) / BINS as f64;
        let mut bins = [0.0; BINS];
        for x in all.iter().take_while(|&&x| x <= end) {
            bins[(((x - first) / width) as usize).min(BINS - 1)] += 1.0;
        }
        // Without the noise of a small sample.
        let calm = |i: usize| {
            let at = |j: usize| bins.get(j).copied().unwrap_or(bins[i]);
            (at(i.wrapping_sub(1)) + 2.0 * bins[i] + at(i + 1)) / 4.0
        };
        let heights: Vec<_> = (0..BINS).map(calm).collect();
        let top = heights.iter().copied().fold(0.0, f64::max);
        let middle = |i: usize| first + (i as f64 + 0.5) * width;
        shape.picture = Picture {
            smooth: true,
            end: end * 1.05,
            points: (0..)
                .zip(heights)
                .map(|(i, h)| (middle(i), h / top))
                .collect(),
        };
        Some(shape)
    }

    fn from_cells(all: impl Iterator<Item = ((f64, f64), f64)>) -> Self {
        let (mut sum, mut total) = (0.0, 0.0);
        let mut cells = Vec::new();
        for ((a, b), share) in all {
            sum += share;
            total += share * (a + b) / 2.0;
            cells.push((a, b, sum));
        }
        for cell in &mut cells {
            cell.2 /= sum;
        }
        let picture = Picture {
            smooth: false,
            end: 0.0,
            points: Vec::new(),
        };
        Self {
            average: total / sum,
            picture,
            cells,
        }
    }

    /// This share of all values is not above it.
    #[must_use]
    pub fn quantile(&self, share: f64) -> f64 {
        let at = self.cells.partition_point(|it| it.2 < share);
        let Some(&(a, b, upto)) = self.cells.get(at) else {
            return self.cells.last().map_or(0.0, |it| it.1);
        };
        let before = at.checked_sub(1).map_or(0.0, |it| self.cells[it].2);
        a + (b - a) * ((share - before) / (upto - before)).clamp(0.0, 1.0)
    }

    /// The share of all values that are not above `value`.
    #[must_use]
    pub fn share_up_to(&self, value: f64) -> f64 {
        let at = self.cells.partition_point(|it| it.1 <= value);
        let before = at.checked_sub(1).map_or(0.0, |it| self.cells[it].2);
        match self.cells.get(at) {
            Some(&(a, b, upto)) if value > a => before + (upto - before) * (value - a) / (b - a),
            _ => before,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_density_gives_the_closed_form() {
        // Exponential with an average of 2.
        let it = Shape::from_density((0.0, 28.0), 2.0, false, |x| libm::exp(-x / 2.0));
        assert!((it.average - 2.0).abs() < 1e-3, "{}", it.average);
        for share in [0.1, 0.5, 0.95] {
            let exact = -2.0 * libm::log(1.0 - share);
            assert!((it.quantile(share) - exact).abs() < 1e-3);
            assert!((it.share_up_to(exact) - share).abs() < 1e-3);
        }
        let highest = it.picture.points.iter().map(|it| it.1).fold(0.0, f64::max);
        assert_eq!(highest, 1.0);
        assert!(it.picture.points.len() > 80);
    }

    #[test]
    fn single_values_count_by_their_shares() {
        let it = Shape::from_values(vec![(5.0, 1.0), (1.0, 3.0)]);
        assert_eq!(it.average, 2.0);
        assert_eq!((it.quantile(0.5), it.quantile(0.95)), (1.0, 5.0));
        assert_eq!(it.share_up_to(1.0), 0.75);
        assert_eq!(it.picture.points, [(1.0, 1.0), (5.0, 1.0 / 3.0)]);
    }

    #[test]
    fn samples_are_bars_when_they_are_few_and_a_line_otherwise() {
        let few = (0..1000).map(|i| f64::from(i % 5)).collect();
        let few = Shape::from_samples(few).unwrap();
        assert_eq!((few.average, few.picture.points.len()), (2.0, 5));
        let many = (0..1000).map(f64::from).collect();
        let many = Shape::from_samples(many).unwrap();
        assert!(many.picture.smooth);
        assert_eq!((many.average, many.quantile(0.5)), (499.5, 499.0));
        assert_eq!(Shape::from_samples(vec![]), None);
    }
}
