//! The shortest way over the paths of a floor.
//!
//! The renderer draws the same way (`packages/renderer/src/route.ts`), and both
//! are tested with `fixtures/routes.json`. Only `+ - * /` and `sqrt`, and of two
//! ways of the same length the one whose points come first by ID.

use sim_schema::layout::{FloorPlan, Point};
use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap};

/// The paths of one floor, ready to search.
#[derive(Debug, Default)]
pub struct Network {
    points: Vec<Point>,
    ways: Vec<Way>,
    /// From each point: the next one, and how far it is.
    next: Vec<Vec<(usize, f64)>>,
}

#[derive(Clone, Copy, Debug)]
struct Way {
    from: usize,
    to: usize,
    one_way: bool,
}

/// The place on a path that is nearest to somewhere beside it.
#[derive(Clone, Copy, Debug)]
struct Access {
    way: usize,
    /// How far along the path, from 0 to 1.
    share: f64,
    at: Point,
}

/// A distance that can be sorted. It is never NaN: `Network::new` checks that.
#[derive(Clone, Copy, PartialEq)]
struct Far(f64);
impl Eq for Far {}
impl PartialOrd for Far {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Far {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.0.total_cmp(&other.0)
    }
}

fn distance(a: Point, b: Point) -> f64 {
    let (x, y) = (b.x - a.x, b.y - a.y);
    (x * x + y * y).sqrt()
}

impl Network {
    /// Paths without both of their points are left out.
    #[must_use]
    pub fn new(plan: &FloorPlan) -> Self {
        let mut index = BTreeMap::new();
        let mut points = Vec::new();
        for (id, p) in &plan.points {
            if p.x.is_finite() && p.y.is_finite() {
                index.insert(id, points.len());
                points.push(Point { x: p.x, y: p.y });
            }
        }
        let ways: Vec<Way> = (plan.paths.values())
            .filter_map(|path| {
                let (from, to) = (*index.get(&path.from)?, *index.get(&path.to)?);
                let one_way = path.one_way;
                (from != to).then_some(Way { from, to, one_way })
            })
            .collect();
        let mut next = vec![Vec::new(); points.len()];
        for way in &ways {
            let far = distance(points[way.from], points[way.to]);
            next[way.from].push((way.to, far));
            if !way.one_way {
                next[way.to].push((way.from, far));
            }
        }
        Self { points, ways, next }
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.ways.is_empty()
    }

    fn access(&self, p: Point) -> Option<Access> {
        let mut best: Option<(f64, Access)> = None;
        for (i, way) in self.ways.iter().enumerate() {
            let (a, b) = (self.points[way.from], self.points[way.to]);
            let (x, y) = (b.x - a.x, b.y - a.y);
            let size = x * x + y * y;
            let share = if size > 0.0 {
                (((p.x - a.x) * x + (p.y - a.y) * y) / size).clamp(0.0, 1.0)
            } else {
                0.0
            };
            let at = Point {
                x: a.x + share * x,
                y: a.y + share * y,
            };
            let far = distance(p, at);
            if best.is_none_or(|(least, _)| far < least) {
                best = Some((far, Access { way: i, share, at }));
            }
        }
        best.map(|(_, access)| access)
    }

    /// Straight to the nearest path, over the paths, and straight to the goal.
    /// None if no path leads there.
    #[must_use]
    pub fn route(&self, from: Point, to: Point) -> Option<Vec<Point>> {
        let (start, goal) = (self.access(from)?, self.access(to)?);
        let mut line = vec![from, start.at];
        let way = self.ways[start.way];
        if start.way != goal.way || (way.one_way && goal.share < start.share) {
            let between = self.search(start, goal)?;
            line.extend(between.into_iter().map(|i| self.points[i]));
        }
        line.extend([goal.at, to]);
        line.dedup();
        Some(line)
    }

    /// How far it is from each of these places to each, one row after the other,
    /// along [`Self::route`]. None if no path leads there.
    #[must_use]
    pub fn distances(&self, places: &[Point]) -> Vec<Option<f64>> {
        let access: Vec<_> = places.iter().map(|&p| self.access(p)).collect();
        let mut all = Vec::with_capacity(places.len() * places.len());
        for (i, start) in access.iter().enumerate() {
            let far = start.map(|start| self.spread(start));
            for (j, goal) in access.iter().enumerate() {
                let between = || {
                    let (start, goal) = ((*start)?, (*goal)?);
                    let far = far.as_ref()?;
                    let way = self.ways[start.way];
                    let on_paths =
                        if start.way != goal.way || (way.one_way && goal.share < start.share) {
                            self.ends_of(goal)
                                .map(|end| far[end] + distance(self.points[end], goal.at))
                                .fold(f64::INFINITY, f64::min)
                        } else {
                            distance(start.at, goal.at)
                        };
                    let beside = distance(places[i], start.at) + distance(goal.at, places[j]);
                    on_paths.is_finite().then_some(on_paths + beside)
                };
                all.push(if i == j { Some(0.0) } else { between() });
            }
        }
        all
    }

    /// The points from which a goal can be reached along its own path.
    fn ends_of(&self, goal: Access) -> impl Iterator<Item = usize> {
        let last = self.ways[goal.way];
        let is_open = !last.one_way || goal.share == 1.0;
        [Some(last.from), is_open.then_some(last.to)]
            .into_iter()
            .flatten()
    }

    /// How far it is to every point (Dijkstra).
    fn spread(&self, start: Access) -> Vec<f64> {
        let mut far = vec![f64::INFINITY; self.points.len()];
        let mut open = BinaryHeap::new();
        let first = self.ways[start.way];
        let is_open = !first.one_way || start.share == 0.0;
        for point in [Some(first.to), is_open.then_some(first.from)]
            .into_iter()
            .flatten()
        {
            far[point] = distance(start.at, self.points[point]);
            open.push(Reverse((Far(far[point]), point)));
        }
        while let Some(Reverse((Far(now), point))) = open.pop() {
            if now > far[point] {
                continue;
            }
            for &(next, step) in &self.next[point] {
                if now + step < far[next] {
                    far[next] = now + step;
                    open.push(Reverse((Far(far[next]), next)));
                }
            }
        }
        far
    }

    /// The points on the way (Dijkstra).
    fn search(&self, start: Access, goal: Access) -> Option<Vec<usize>> {
        let mut far = vec![f64::INFINITY; self.points.len()];
        let mut before = vec![None; self.points.len()];
        let mut open = BinaryHeap::new();
        let first = self.ways[start.way];
        let mut enter = |point: usize| {
            far[point] = distance(start.at, self.points[point]);
            open.push(Reverse((Far(far[point]), point)));
        };
        enter(first.to);
        // At the point itself, every other path there is open as well.
        if !first.one_way || start.share == 0.0 {
            enter(first.from);
        }
        let last = self.ways[goal.way];
        let mut best: Option<(f64, usize)> = None;
        while let Some(Reverse((Far(now), point))) = open.pop() {
            if best.is_some_and(|(least, _)| least <= now) {
                break;
            }
            if now > far[point] {
                continue;
            }
            if point == last.from || (point == last.to && (!last.one_way || goal.share == 1.0)) {
                let all = now + distance(self.points[point], goal.at);
                if best.is_none_or(|(least, _)| all < least) {
                    best = Some((all, point));
                }
            }
            for &(next, step) in &self.next[point] {
                if now + step < far[next] {
                    far[next] = now + step;
                    before[next] = Some(point);
                    open.push(Reverse((Far(far[next]), next)));
                }
            }
        }
        let mut line = vec![best?.1];
        while let Some(point) = before[line[line.len() - 1]] {
            line.push(point);
        }
        line.reverse();
        Some(line)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::length;
    use proptest::prelude::*;
    use sim_schema::layout::{Path, PathPoint};

    /// `packages/renderer` draws the same lines, and tests the same fixture.
    #[test]
    fn routes_match_the_shared_fixture() {
        #[derive(serde::Deserialize)]
        struct Case {
            about: String,
            from: (f64, f64),
            to: (f64, f64),
            /// Null if there is no way.
            line: Option<Vec<(f64, f64)>>,
        }
        #[derive(serde::Deserialize)]
        struct Fixture {
            floor: FloorPlan,
            cases: Vec<Case>,
        }
        let text = include_str!("../fixtures/routes.json");
        let fixture: Fixture = serde_json::from_str(text).unwrap();
        let network = Network::new(&fixture.floor);
        let point = |(x, y)| Point { x, y };
        for case in fixture.cases {
            let line = network.route(point(case.from), point(case.to));
            let wanted: Option<Vec<Point>> =
                case.line.map(|it| it.into_iter().map(point).collect());
            assert_eq!(line, wanted, "{}", case.about);
        }
    }

    #[test]
    fn without_paths_there_is_no_way() {
        let network = Network::new(&FloorPlan::default());
        assert!(network.is_empty());
        let at = Point { x: 0.0, y: 0.0 };
        assert_eq!(network.route(at, at), None);
    }

    proptest! {
        /// Vehicles drive as far as the line that is drawn for them.
        #[test]
        fn distances_are_those_of_the_routes(
            points in prop::collection::vec((0u8..20, 0u8..20), 2..8),
            ways in prop::collection::vec((0usize..8, 0usize..8, any::<bool>()), 1..14),
            places in prop::collection::vec((0u8..40, 0u8..40), 1..6),
        ) {
            let mut plan = FloorPlan::default();
            for (i, &(x, y)) in points.iter().enumerate() {
                let point = PathPoint { x: x.into(), y: y.into(), name: String::new() };
                plan.points.insert(format!("{i}"), point);
            }
            for (i, &(from, to, one_way)) in ways.iter().enumerate() {
                let (from, to) = (from.to_string(), to.to_string());
                let path = Path { from, to, name: String::new(), one_way, width: None };
                plan.paths.insert(format!("{i:02}"), path);
            }
            let network = Network::new(&plan);
            let half = |v: u8| f64::from(v) / 2.0;
            let places: Vec<_> = (places.iter())
                .map(|&(x, y)| Point { x: half(x), y: half(y) })
                .collect();
            let all = network.distances(&places);
            for (i, &from) in places.iter().enumerate() {
                for (j, &to) in places.iter().enumerate() {
                    let far = all[i * places.len() + j];
                    if i == j {
                        prop_assert_eq!(far, Some(0.0));
                        continue;
                    }
                    let route = network.route(from, to).map(|line| length(&line));
                    prop_assert_eq!(far.is_some(), route.is_some());
                    if let (Some(far), Some(route)) = (far, route) {
                        prop_assert!((far - route).abs() < 1e-9, "{} and {}", far, route);
                    }
                }
            }
        }

        /// The same as trying every way (Floyd and Warshall), between points.
        #[test]
        fn no_way_is_shorter(
            places in prop::collection::vec((0u8..20, 0u8..20), 2..8),
            ways in prop::collection::vec((0usize..8, 0usize..8, any::<bool>()), 1..14),
        ) {
            let mut plan = FloorPlan::default();
            let mut taken = std::collections::BTreeSet::new();
            for (i, &(x, y)) in places.iter().enumerate() {
                // Points on top of each other are nearest to more than one path.
                prop_assume!(taken.insert((x, y)));
                let point = PathPoint { x: x.into(), y: y.into(), name: String::new() };
                plan.points.insert(format!("{i}"), point);
            }
            for (i, &(from, to, one_way)) in ways.iter().enumerate() {
                let (from, to) = (from.to_string(), to.to_string());
                let path = Path { from, to, name: String::new(), one_way, width: None };
                plan.paths.insert(format!("{i:02}"), path);
            }
            let network = Network::new(&plan);
            let n = network.points.len();
            let mut far = vec![vec![f64::INFINITY; n]; n];
            for (a, next) in network.next.iter().enumerate() {
                far[a][a] = 0.0;
                for &(b, step) in next {
                    far[a][b] = far[a][b].min(step);
                }
            }
            for via in 0..n {
                for a in 0..n {
                    for b in 0..n {
                        far[a][b] = far[a][b].min(far[a][via] + far[via][b]);
                    }
                }
            }
            for (i, way) in network.ways.iter().enumerate() {
                for (j, other) in network.ways.iter().enumerate() {
                    // From the end of one path to the start of another.
                    let start = Access { way: i, share: 1.0, at: network.points[way.to] };
                    let goal = Access { way: j, share: 0.0, at: network.points[other.from] };
                    let wanted = far[way.to][other.from];
                    match network.search(start, goal) {
                        Some(line) => {
                            let mut all = vec![start.at];
                            all.extend(line.into_iter().map(|p| network.points[p]));
                            all.push(goal.at);
                            prop_assert!((length(&all) - wanted).abs() < 1e-9);
                        }
                        None => prop_assert!(wanted.is_infinite()),
                    }
                }
            }
        }
    }
}
