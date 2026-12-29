//! Where agents are, and who is near.

use super::network::pick;
use super::{Handle, duration};
use crate::math;
use crate::program::Placed;
use crate::random::Stream;
use crate::time::SimTime;

/// In metres, from the back left corner.
pub(super) type Spot = (f64, f64);

/// Straight from one place to another, at an even speed.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Walk {
    pub from: Spot,
    pub to: Spot,
    pub start: SimTime,
    pub end: SimTime,
}

impl Walk {
    pub fn stand(at: Spot) -> Self {
        Self {
            from: at,
            to: at,
            ..Self::default()
        }
    }

    pub fn new(from: Spot, to: Spot, speed: f64, now: SimTime) -> Self {
        let time = duration(square(from, to).sqrt() / speed);
        Self {
            from,
            to,
            start: now,
            end: SimTime(now.0.saturating_add(time.0)),
        }
    }

    pub fn at(&self, now: SimTime) -> Spot {
        if now >= self.end {
            return self.to;
        }
        let share = (now.0 - self.start.0) as f64 / (self.end.0 - self.start.0) as f64;
        let part = |from: f64, to: f64| from + (to - from) * share;
        (part(self.from.0, self.to.0), part(self.from.1, self.to.1))
    }
}

/// The distance between two places, times itself.
pub(super) fn square(a: Spot, b: Spot) -> f64 {
    let (x, y) = (b.0 - a.0, b.1 - a.1);
    x * x + y * y
}

/// Places for agents at the start of a run.
pub(super) fn spread(count: u32, (width, length): Spot, how: Placed, by: &mut Stream) -> Vec<Spot> {
    let agents = 0..count;
    match how {
        Placed::Random => (agents.map(|_| anywhere((width, length), by))).collect(),
        Placed::Evenly => {
            let columns = (f64::from(count) * width / length).sqrt().ceil().max(1.0);
            let rows = (f64::from(count) / columns).ceil();
            let columns = columns as u32;
            let middle = |at: u32| f64::from(at) + 0.5;
            (agents.map(|i| {
                (
                    middle(i % columns) * width / f64::from(columns),
                    middle(i / columns) * length / rows,
                )
            }))
            .collect()
        }
        Placed::Circle => {
            let radius = 0.45 * width.min(length);
            (agents.map(|i| {
                let turn = f64::from(i) / f64::from(count) * 2.0 * std::f64::consts::PI;
                (
                    width / 2.0 + radius * math::sin(turn),
                    length / 2.0 - radius * math::cos(turn),
                )
            }))
            .collect()
        }
    }
}

pub(super) fn anywhere((width, length): Spot, by: &mut Stream) -> Spot {
    let x = by.uniform_between(0.0, width);
    (x, by.uniform_between(0.0, length))
}

/// Any place in the area that is not further away than `reach`.
pub(super) fn near(from: Spot, reach: f64, (width, length): Spot, by: &mut Stream) -> Spot {
    let range = |at: f64, end: f64| ((at - reach).max(0.0), (at + reach).min(end));
    let (across, along) = (range(from.0, width), range(from.1, length));
    loop {
        let x = by.uniform_between(across.0, across.1);
        let to = (x, by.uniform_between(along.0, along.1));
        // At least every fourth try is in the circle, since `from` is in the
        // area.
        if square(from, to) <= reach * reach {
            return to;
        }
    }
}

/// Finds who is near without looking at everybody: the area is cut into
/// squares, and each has a list of those who were in it a short while ago.
#[derive(Default)]
pub(super) struct Index {
    size: f64,
    columns: usize,
    rows: usize,
    /// Where the list of each square begins, and at last where the lists end.
    starts: Vec<u32>,
    /// With where they were.
    agents: Vec<(Handle, Spot)>,
    /// Absent if somebody came or went since.
    built: Option<SimTime>,
    /// Whether somebody may have walked since.
    pub is_moving: bool,
}

impl Index {
    pub fn forget(&mut self) {
        self.built = None;
    }

    /// Whether nobody can be too far from where they were found.
    pub fn is_good(&self, now: SimTime, speed: f64) -> bool {
        self.built
            .is_some_and(|built| self.drift(built, now, speed) <= self.size * 0.5)
    }

    /// Metres that somebody may have gone since then.
    fn drift(&self, built: SimTime, now: SimTime, speed: f64) -> f64 {
        if !self.is_moving {
            return 0.0;
        }
        // Times are rounded, so a walk can be a little faster than the speed.
        SimTime(now.0 - built.0).as_seconds() * speed * 1.000_001 + 1e-6
    }

    /// `agents` have to be in an order that does not change by itself.
    pub fn build(
        &mut self,
        now: SimTime,
        (width, length): Spot,
        reach: f64,
        agents: impl Iterator<Item = (Handle, Spot)> + Clone,
    ) {
        let count = agents.clone().count();
        // With one agent in each on average, there are not too many squares.
        self.size = reach.max((width * length / count.max(1) as f64).sqrt());
        self.columns = (width / self.size) as usize + 1;
        self.rows = (length / self.size) as usize + 1;
        self.starts.clear();
        self.starts.resize(self.columns * self.rows + 1, 0);
        for (_, spot) in agents.clone() {
            let square = self.square_of(spot);
            self.starts[square] += 1;
        }
        let mut end = 0;
        for start in &mut self.starts {
            end += *start;
            *start = end;
        }
        self.agents.clear();
        self.agents.resize(count, (0, (0.0, 0.0)));
        for (agent, spot) in agents {
            let square = self.square_of(spot);
            self.starts[square] -= 1;
            self.agents[self.starts[square] as usize] = (agent, spot);
        }
        self.built = Some(now);
    }

    fn square_of(&self, (x, y): Spot) -> usize {
        self.line(x, self.columns) + self.line(y, self.rows) * self.columns
    }

    /// The column or row of a place. A cast keeps to numbers from 0 on.
    fn line(&self, at: f64, count: usize) -> usize {
        ((at / self.size) as usize).min(count - 1)
    }

    /// Everybody who is within reach, in no order that means anything. `place`
    /// says where somebody is now.
    pub fn around(
        &self,
        here: Spot,
        reach: f64,
        (now, speed): (SimTime, f64),
        place: impl Fn(Handle) -> Spot,
        mut found: impl FnMut(Handle),
    ) {
        let built = self.built.expect("it was built");
        let drift = self.drift(built, now, speed);
        let far = reach + drift;
        let lines = |at: f64, count| self.line(at - far, count)..=self.line(at + far, count);
        let columns = lines(here.0, self.columns);
        for row in lines(here.1, self.rows) {
            let first = row * self.columns;
            // Squares of a row follow each other in the list.
            let start = self.starts[first + columns.start()] as usize;
            let end = self.starts[first + columns.end() + 1] as usize;
            for &(agent, spot) in &self.agents[start..end] {
                // Most are out of the question where they were.
                if square(spot, here) <= far * far
                    && (drift == 0.0 || square(place(agent), here) <= reach * reach)
                {
                    found(agent);
                }
            }
        }
    }
}

const NOBODY: Handle = Handle::MAX;

/// The cells of a grid, row by row. Each has room for one agent.
pub(super) struct Cells {
    pub columns: u32,
    rows: u32,
    size: f64,
    who: Vec<Handle>,
    /// Those without anybody, in no order that matters.
    free: Vec<u32>,
    /// Where each cell stands among them.
    at: Vec<u32>,
}

impl Cells {
    pub fn new(columns: u32, rows: u32, size: f64) -> Self {
        let free: Vec<_> = (0..columns * rows).collect();
        Self {
            columns,
            rows,
            size,
            who: vec![NOBODY; free.len()],
            at: free.clone(),
            free,
        }
    }

    pub fn middle(&self, cell: u32) -> Spot {
        let middle = |at: u32| (f64::from(at) + 0.5) * self.size;
        (middle(cell % self.columns), middle(cell / self.columns))
    }

    pub fn put(&mut self, cell: u32, agent: Handle) {
        debug_assert_eq!(self.who[cell as usize], NOBODY);
        self.who[cell as usize] = agent;
        let at = self.at[cell as usize];
        self.free.swap_remove(at as usize);
        if let Some(&moved) = self.free.get(at as usize) {
            self.at[moved as usize] = at;
        }
    }

    pub fn clear(&mut self, cell: u32) {
        self.who[cell as usize] = NOBODY;
        self.at[cell as usize] = self.free.len() as u32;
        self.free.push(cell);
    }

    pub fn any_free(&self, by: &mut Stream) -> Option<u32> {
        (!self.free.is_empty()).then(|| self.free[pick(by, self.free.len())])
    }

    pub fn free_around(&self, cell: u32, corners: bool, by: &mut Stream) -> Option<u32> {
        let is_free = |it: &u32| self.who[*it as usize] == NOBODY;
        let free: Vec<_> = self.around(cell, corners).filter(is_free).collect();
        (!free.is_empty()).then(|| free[pick(by, free.len())])
    }

    pub fn agents_around(&self, cell: u32, corners: bool) -> impl Iterator<Item = Handle> {
        let who = self.around(cell, corners).map(|it| self.who[it as usize]);
        who.filter(|&it| it != NOBODY)
    }

    /// From the back to the front. There are fewer at the edges.
    fn around(&self, cell: u32, corners: bool) -> impl Iterator<Item = u32> {
        const STEPS: [(i32, i32); 8] = [
            (-1, -1),
            (0, -1),
            (1, -1),
            (-1, 0),
            (1, 0),
            (-1, 1),
            (0, 1),
            (1, 1),
        ];
        let (column, row) = (cell % self.columns, cell / self.columns);
        (STEPS.into_iter())
            .filter(move |&(x, y)| corners || x == 0 || y == 0)
            .filter_map(move |(x, y)| {
                let column = column.checked_add_signed(x)?;
                let row = row.checked_add_signed(y)?;
                let is_there = column < self.columns && row < self.rows;
                is_there.then_some(row * self.columns + column)
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::random::StreamKey;

    fn stream() -> Stream {
        Stream::new(StreamKey {
            seed: 7,
            replication: 0,
            element: "town",
            purpose: "place",
        })
    }

    #[test]
    fn a_walk_is_even() {
        let second = |s: f64| SimTime::from_seconds(s).unwrap();
        let walk = Walk::new((1.0, 1.0), (4.0, 5.0), 0.5, second(10.0));
        assert_eq!(walk.end, second(20.0));
        assert_eq!(walk.at(second(10.0)), (1.0, 1.0));
        assert_eq!(walk.at(second(15.0)), (2.5, 3.0));
        assert_eq!(walk.at(second(99.0)), (4.0, 5.0));
        assert_eq!(Walk::stand((3.0, 2.0)).at(second(0.0)), (3.0, 2.0));
    }

    #[test]
    fn agents_begin_in_their_places() {
        let mut by = stream();
        let even = spread(6, (3.0, 2.0), Placed::Evenly, &mut by);
        assert_eq!(even[0], (0.5, 0.5));
        assert_eq!(even[5], (2.5, 1.5));
        let circle = spread(4, (20.0, 10.0), Placed::Circle, &mut by);
        for ((x, y), wanted) in
            (circle.iter()).zip([(10.0, 0.5), (14.5, 5.0), (10.0, 9.5), (5.5, 5.0)])
        {
            assert!((x - wanted.0).abs() < 1e-9 && (y - wanted.1).abs() < 1e-9);
        }
        for (x, y) in spread(1000, (3.0, 2.0), Placed::Random, &mut by) {
            assert!((0.0..3.0).contains(&x) && (0.0..2.0).contains(&y));
        }
        for from in [(0.0, 0.0), (3.0, 2.0), (1.0, 1.0)] {
            let to = near(from, 0.7, (3.0, 2.0), &mut by);
            assert!(square(from, to) <= 0.49 && to.0 <= 3.0 && to.1 <= 2.0);
        }
    }

    /// The same as asking everybody, wherever they walk.
    #[test]
    fn the_index_misses_nobody() {
        let area = (40.0, 25.0);
        let (reach, speed) = (3.0, 1.5);
        let mut by = stream();
        let mut walks: Vec<_> = (0..400)
            .map(|_| {
                let (from, to) = (anywhere(area, &mut by), anywhere(area, &mut by));
                Walk::new(from, to, speed, SimTime(0))
            })
            .collect();
        walks.push(Walk::stand(area));
        let mut index = Index {
            is_moving: true,
            ..Index::default()
        };
        let mut built = 0;
        for tick in 0..60 {
            let now = SimTime(tick * 200_000_000);
            if !index.is_good(now, speed) {
                let agents = (0..).zip(&walks).map(|(i, it)| (i, it.at(now)));
                index.build(now, area, reach, agents);
                built += 1;
            }
            for i in (0..walks.len()).step_by(20) {
                let here = walks[i].at(now);
                let place = |it: u64| walks[it as usize].at(now);
                let is_near = |it: &u64| square(place(*it), here) <= reach * reach;
                let mut found = Vec::new();
                index.around(here, reach, (now, speed), place, |it| found.push(it));
                found.sort_unstable();
                let all: Vec<_> = (0..walks.len() as u64).filter(is_near).collect();
                assert_eq!(found, all, "{tick} {i}");
            }
        }
        // It lasts for 1 s: 1.5 m of 3 m.
        assert!((8..=15).contains(&built), "{built}");
    }

    #[test]
    fn cells_have_room_for_one() {
        let mut cells = Cells::new(3, 2, 2.0);
        let mut by = stream();
        assert_eq!(cells.middle(5), (5.0, 3.0));
        for agent in 0..5 {
            let cell = cells.any_free(&mut by).unwrap();
            cells.put(cell, agent);
        }
        let last = cells.any_free(&mut by).unwrap();
        cells.put(last, 5);
        assert_eq!(cells.any_free(&mut by), None);
        assert_eq!(cells.agents_around(0, true).count(), 3);
        assert_eq!(cells.agents_around(1, true).count(), 5);
        assert_eq!(cells.agents_around(1, false).count(), 3);
        cells.clear(4);
        assert_eq!(cells.free_around(0, true, &mut by), Some(4));
        assert_eq!(cells.free_around(0, false, &mut by), None);
        assert_eq!(cells.any_free(&mut by), Some(4));
    }
}
