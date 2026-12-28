//! Cuts the paths of a floor into sections for vehicles that keep apart, and
//! finds the way of each vehicle over them.
//!
//! Paths behind each other are one stretch, so that a curve of short pieces is
//! not worse than a straight path. A stretch ends where more than two paths
//! meet, or where the rules change. If it is too short for a vehicle to stand
//! on, it belongs to the crossings at its ends.

use crate::route::{Network, Part, Spread};
use sim_core::program::{Lane, Roads, Way};
use sim_schema::layout::Point;
use std::collections::BTreeMap;

/// Of all floors together. Each needs memory in every run.
const MOST_SECTIONS: u32 = 100_000;
/// So much may be missing in a section, because of rounding.
const SLACK: f64 = 1e-9;

/// Paths behind each other, each with whether it leads the same way.
struct Stretch {
    ways: Vec<(usize, bool)>,
    /// The points at both ends, and the metres that belong to crossings there.
    ends: [usize; 2],
    free: [f64; 2],
    length: f64,
}

/// Where a path is in its stretch.
#[derive(Clone, Copy, Debug, Default)]
struct Spot {
    /// The lanes in the direction of the path and against it.
    lanes: [Option<u32>; 2],
    /// Metres along each of these lanes where the path begins.
    at: [f64; 2],
}

/// The lanes of one floor.
pub struct Streets<'a> {
    network: &'a Network,
    /// For each path.
    spots: Vec<Spot>,
}

impl<'a> Streets<'a> {
    /// Adds the paths of a floor to all others. Each vehicle needs `room`
    /// metres. None if there would be too many sections.
    pub fn new(network: &'a Network, room: f64, roads: &mut Roads) -> Option<Self> {
        let ends = network.ends();
        let stretches = stretches(network, &ends, room);
        let is_short = |it: &Stretch| it.length - it.free[0] - it.free[1] < room * (1.0 - SLACK);
        // Points that are one crossing together have the same root.
        let mut roots: Vec<usize> = (0..ends.len()).collect();
        let mut is_crossing: Vec<bool> = ends.iter().map(|it| it.len() > 2).collect();
        for stretch in stretches.iter().filter(|it| is_short(it)) {
            let [a, b] = stretch.ends.map(|it| root(&roots, it));
            let (first, last) = (a.min(b), a.max(b));
            roots[last] = first;
            is_crossing[first] = true;
        }
        let mut numbers = BTreeMap::new();
        for (point, _) in is_crossing.iter().enumerate().filter(|it| *it.1) {
            let next = roads.crossings + numbers.len() as u32;
            numbers.entry(root(&roots, point)).or_insert(next);
        }
        roads.crossings += numbers.len() as u32;
        let crossing = |point: usize| numbers.get(&root(&roots, point)).copied();
        let mut spots = vec![Spot::default(); network.ways().len()];
        for stretch in &stretches {
            let Stretch {
                ways,
                ends,
                free,
                length,
            } = stretch;
            let first = network.ways()[ways[0].0];
            let usable = length - free[0] - free[1];
            let (start, sections) = if is_short(stretch) {
                ([*length; 2], 0)
            } else {
                (*free, (usable / room + SLACK).floor() as u32)
            };
            let aisle = (first.narrow && !first.one_way).then_some(roads.aisles);
            roads.aisles += u32::from(aisle.is_some());
            let mut add = |is_back: bool| {
                let (from, to) = (usize::from(is_back), usize::from(!is_back));
                let lane = roads.lanes.len() as u32;
                roads.lanes.push(Lane {
                    length: *length,
                    start: start[from],
                    section: usable / f64::from(sections.max(1)),
                    sections,
                    first: roads.sections,
                    crossings: [crossing(ends[from]), crossing(ends[to])],
                    aisle: aisle.map(|it| (it, !is_back)),
                });
                roads.sections = roads.sections.saturating_add(sections);
                lane
            };
            let lanes = [Some(add(false)), (!first.one_way).then(|| add(true))];
            if roads.sections > MOST_SECTIONS {
                return None;
            }
            let mut before = 0.0;
            for &(way, is_along) in ways {
                let after = length - before - network.length(way);
                let (mut lanes, mut at) = (lanes, [before, after.max(0.0)]);
                if !is_along {
                    lanes.reverse();
                    at.reverse();
                }
                before += network.length(way);
                spots[way] = Spot { lanes, at };
            }
        }
        Some(Self { network, spots })
    }

    /// The way from one place to another, the same that a link takes. None if
    /// there is none.
    pub fn way(&self, from: &Spread, to: Point) -> Option<Way> {
        let (parts, before, after) = self.network.parts(from, to)?;
        let mut lanes: Vec<(u32, f64, f64)> = Vec::new();
        for Part {
            way,
            is_back,
            on,
            off,
        } in parts
        {
            let spot = self.spots[way];
            let lane = spot.lanes[usize::from(is_back)]?;
            let at = spot.at[usize::from(is_back)];
            match lanes.last_mut() {
                // Around a ring, the same lane begins again.
                Some(last) if last.0 == lane && at > SLACK => last.2 = at + off,
                _ => lanes.push((lane, at + on, at + off)),
            }
        }
        Some(Way {
            lanes,
            before,
            after,
        })
    }
}

fn root(roots: &[usize], mut point: usize) -> usize {
    while roots[point] != point {
        point = roots[point];
    }
    point
}

/// Every path is in one of them.
fn stretches(network: &Network, ends: &[Vec<usize>], room: f64) -> Vec<Stretch> {
    let ways = network.ways();
    // The path behind this one, if it is driven in this direction.
    let next = |(way, is_along): (usize, bool)| {
        let it = ways[way];
        let point = if is_along { it.to } else { it.from };
        let [a, b] = ends[point][..] else { return None };
        let other = if a == way { b } else { a };
        let after = ways[other];
        let leads_on = after.from == point;
        // One of them would be driven the wrong way.
        let is_same = it.one_way == after.one_way
            && it.narrow == after.narrow
            && (!it.one_way || leads_on == is_along);
        is_same.then_some((other, leads_on))
    };
    let mut is_done = vec![false; ways.len()];
    let mut all = Vec::new();
    for way in 0..ways.len() {
        if is_done[way] {
            continue;
        }
        // Back to where it begins. A ring begins with its first path.
        let mut first = (way, true);
        while let Some((before, is_against)) = next((first.0, !first.1)) {
            first = (before, !is_against);
            if before == way {
                first = (way, true);
                break;
            }
        }
        let mut found = vec![first];
        while let Some(it) = next(found[found.len() - 1]) {
            if it.0 == first.0 {
                break;
            }
            found.push(it);
        }
        found.iter().for_each(|it| is_done[it.0] = true);
        let last = found[found.len() - 1];
        let end = |way: usize, is_to: bool| if is_to { ways[way].to } else { ways[way].from };
        let ends_at = [end(first.0, !first.1), end(last.0, last.1)];
        all.push(Stretch {
            free: ends_at.map(|it| if ends[it].len() > 2 { room / 2.0 } else { 0.0 }),
            ends: ends_at,
            length: found.iter().map(|it| network.length(it.0)).sum(),
            ways: found,
        });
    }
    all
}

#[cfg(test)]
mod tests;
