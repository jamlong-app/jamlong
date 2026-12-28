//! Vehicles that keep apart: known results, and rules that always hold.

use super::*;
use crate::program::{Lane, Way};
use proptest::prelude::*;
use std::cmp::Reverse;
use std::collections::{BTreeSet, BinaryHeap};

/// Lets each driver take its legs, one second each. Gives what happened: the
/// second, the driver, and what came of it.
struct Track {
    traffic: Traffic,
    events: BinaryHeap<Reverse<(u64, u64, u32)>>,
    count: u64,
    now: u64,
    log: Vec<(u64, u32, Next)>,
}

impl Track {
    fn new(roads: &Roads, drivers: u32) -> Self {
        Self {
            traffic: Traffic::new(roads, (0..drivers).map(|it| (0, it)).collect()),
            events: BinaryHeap::new(),
            count: 0,
            now: 0,
            log: Vec::new(),
        }
    }

    fn plan(&mut self, driver: u32, at: u64) {
        self.count += 1;
        self.events.push(Reverse((at, self.count, driver)));
    }

    /// Sets out at this second. It takes no leg before [`Self::next`].
    fn send(&mut self, driver: u32, at: u64, legs: Vec<Leg>) {
        *self.traffic.begin(driver) = legs;
        self.plan(driver, at);
    }

    /// False if nothing more happens.
    fn next(&mut self) -> bool {
        let Some(Reverse((now, _, driver))) = self.events.pop() else {
            return false;
        };
        self.now = now;
        let next = self.traffic.go_on(driver);
        self.log.push((now, driver, next));
        if next == Next::Goes {
            self.plan(driver, now + 1);
        }
        for driver in std::mem::take(&mut self.traffic.freed) {
            self.log.push((now, driver, Next::Goes));
            self.plan(driver, now + 1);
        }
        true
    }

    /// Seconds at which a driver was at the end of its way.
    fn arrivals(&self) -> Vec<(u64, u32)> {
        let there = self.log.iter().filter(|it| it.2 == Next::Arrived);
        there.map(|it| (it.0, it.1)).collect()
    }

    /// Those that can never go on, found in another way: whoever waits only for
    /// those that can go on can go on too.
    fn never(&self) -> BTreeSet<u32> {
        let all = 0..self.traffic.drivers.len() as u32;
        let waits = |it: &u32| matches!(self.traffic.drivers[*it as usize].now, Now::Waiting(_));
        let mut stuck: BTreeSet<u32> = all.filter(waits).collect();
        loop {
            let before = stuck.len();
            let old = stuck.clone();
            stuck.retain(|&it| {
                let others = self.traffic.in_the_way(it, false);
                others.iter().any(|other| old.contains(other))
            });
            if stuck.len() == before {
                return stuck;
            }
        }
    }
}

const fn leg(section: u32) -> Leg {
    Leg {
        end: 1.0,
        section: Some(section),
        crossing: None,
        aisle: None,
    }
}

fn roads(sections: u32, crossings: u32, aisles: u32) -> Roads {
    Roads {
        lanes: vec![],
        sections,
        crossings,
        aisles,
    }
}

/// Vehicles on a ring of sections move like cellular automaton 184: in each
/// second, everybody moves on whose next section is free. Then as many move at
/// once as there are vehicles or free sections, whichever is less.
#[test]
fn a_ring_is_rule_184() {
    for size in [5_u32, 12, 17] {
        for count in 1..size {
            let mut track = Track::new(&roads(size, 0, 0), count);
            let seconds = u64::from(size) * 10;
            // All stand behind each other, which is the worst start.
            for driver in 0..count {
                let on = |k: u64| leg((driver + k as u32) % size);
                track.send(driver, 0, (0..=seconds).map(on).collect());
            }
            let mut cells: Vec<u32> = (0..count).collect();
            for second in 1..=seconds {
                while track.events.peek().is_some_and(|it| it.0.0 <= second) {
                    track.next();
                }
                if second > 1 {
                    let old = cells.clone();
                    for cell in &mut cells {
                        let next = (*cell + 1) % size;
                        if !old.contains(&next) {
                            *cell = next;
                        }
                    }
                    let moved = cells.iter().zip(&old).filter(|(a, b)| a != b).count();
                    if second > u64::from(size) * 2 {
                        assert_eq!(moved as u32, count.min(size - count));
                    }
                }
                let drivers = track.traffic.drivers.iter();
                let stand: Vec<_> = drivers.map(|it| it.here.section.unwrap()).collect();
                assert_eq!(stand, cells, "{count} of {size}, second {second}");
            }
            assert!(track.traffic.stuck.is_empty());
        }
    }
}

/// With no free section on the ring, nobody can ever move.
#[test]
fn a_full_ring_is_stuck() {
    let mut track = Track::new(&roads(4, 0, 0), 4);
    for driver in 0..4 {
        track.send(driver, 0, vec![leg(driver), leg((driver + 1) % 4)]);
    }
    while track.next() {}
    assert_eq!(track.now, 1);
    // The last one closes the ring. Each waits for the next.
    assert_eq!(track.traffic.stuck, [3, 0, 1, 2]);
}

/// Two ways that cross: 0 and 1, then 2 and 3, both over the crossing.
#[test]
fn a_crossing_is_for_one_at_a_time() {
    let over = |section| Leg {
        crossing: Some(0),
        ..leg(section)
    };
    let mut track = Track::new(&roads(4, 1, 0), 3);
    track.send(0, 0, vec![leg(0), over(1)]);
    track.send(1, 0, vec![leg(2), over(3)]);
    // Behind the first one. It waits in front of the crossing, not on it,
    // because the section behind it is not free before second 3.
    track.send(2, 1, vec![leg(0), over(1)]);
    while track.next() {}
    use Next::{Arrived, Goes, Waits};
    assert_eq!(
        track.log,
        [
            (0, 0, Goes),
            (0, 1, Goes),
            (1, 2, Waits),
            (1, 0, Goes),
            (1, 1, Waits),
            // Now its section, the crossing and the section before it are free.
            (2, 0, Arrived),
            (2, 2, Goes),
            (2, 1, Goes),
            // At the same moment, the other one is over the crossing.
            (3, 2, Waits),
            (3, 1, Arrived),
            (3, 2, Goes),
            (4, 2, Arrived),
        ]
    );
}

/// An aisle with three sections in each direction. Two go in from the left. One
/// from the right has to wait for both. Another one from the left comes after
/// that. It could follow the second at 4 s, but lets the one from the right go
/// first, who waited longer.
#[test]
fn an_aisle_has_one_direction_at_a_time() {
    let aisle = |first: u32, way| {
        let leg = |k| Leg {
            aisle: Some((0, way)),
            ..leg(first + k)
        };
        (0..3).map(leg).collect::<Vec<_>>()
    };
    let mut track = Track::new(&roads(6, 0, 1), 4);
    track.send(0, 0, aisle(0, true));
    // It gets the first section at 2 s, when the first one is out of it.
    track.send(1, 1, aisle(0, true));
    track.send(2, 1, aisle(3, false));
    track.send(3, 2, aisle(0, true));
    while track.next() {}
    assert_eq!(track.arrivals(), [(3, 0), (5, 1), (8, 2), (11, 3)]);
}

/// Two are in one aisle each, and want to go into the other's.
#[test]
fn two_aisles_can_be_stuck() {
    let leg = |section, aisle, way| Leg {
        aisle: Some((aisle, way)),
        ..leg(section)
    };
    let mut track = Track::new(&roads(4, 0, 2), 2);
    track.send(0, 0, vec![leg(0, 0, true), leg(1, 1, true)]);
    track.send(1, 0, vec![leg(2, 1, false), leg(3, 0, false)]);
    while track.next() {}
    assert_eq!(track.traffic.stuck, [1, 0]);
}

/// A ring of three, where one could go but lets another go first. It only closes
/// when something else that was in its way is gone. So we have to look for it
/// then, too, or they would all wait for ever. One in 100,000 random cases is
/// like this.
#[test]
fn politeness_never_blocks_for_good() {
    let entry = Leg {
        crossing: Some(1),
        ..leg(0)
    };
    let back = |section| Leg {
        aisle: Some((1, false)),
        ..leg(section)
    };
    let forth = |section| Leg {
        aisle: Some((1, true)),
        ..leg(section)
    };
    let over = Leg {
        crossing: Some(0),
        ..back(1)
    };
    let long = [back(5), back(6), back(7)];
    let mut track = Track::new(&roads(8, 2, 2), 5);
    track.send(0, 6, [&[entry], &long[..]].concat());
    track.send(1, 7, vec![forth(3), forth(4)]);
    track.send(2, 6, long.to_vec());
    track.send(3, 0, vec![entry, entry]);
    track.send(4, 0, [&long[..], &long, &[over, entry]].concat());
    while track.next() {}
    assert_eq!(track.traffic.stuck, []);
    assert_eq!(track.arrivals().len(), 5);
}

/// Sections in a row, the crossing in front of them, and an aisle.
#[derive(Clone, Debug)]
struct Row {
    sections: u32,
    crossing: Option<u32>,
    aisle: Option<(u32, bool)>,
}

/// Rows, and for each vehicle when it sets out and over which rows.
type Case = (Vec<Row>, Vec<(u64, Vec<usize>)>);

fn cases() -> impl Strategy<Value = Case> {
    let row = (
        1..4_u32,
        proptest::option::of(0..3_u32),
        proptest::option::of((0..2_u32, any::<bool>())),
    )
        .prop_map(|(sections, crossing, aisle)| Row {
            sections,
            crossing,
            aisle,
        });
    proptest::collection::vec(row, 2..7).prop_flat_map(|rows| {
        let ways = proptest::collection::vec(0..rows.len(), 1..6);
        let vehicles = proptest::collection::vec((0..12_u64, ways), 1..9);
        (Just(rows), vehicles)
    })
}

proptest! {
    // Some mistakes only show in one of 5,000, and one did in 100,000.
    #![proptest_config(ProptestConfig::with_cases(20_000))]

    /// Nobody shares a section, a crossing or an aisle with somebody who comes
    /// the other way. Everybody arrives, unless some are stuck. And they are
    /// said to be stuck at the moment when another search finds it too.
    #[test]
    fn nobody_meets_and_nobody_is_forgotten((rows, vehicles) in cases()) {
        let first: Vec<u32> = (0..rows.len())
            .map(|i| rows[..i].iter().map(|row| row.sections).sum())
            .collect();
        let sections = rows.iter().map(|row| row.sections).sum();
        let mut track = Track::new(&roads(sections, 3, 2), vehicles.len() as u32);
        for (driver, (at, way)) in (0..).zip(&vehicles) {
            let legs = way.iter().flat_map(|&i| {
                let row = &rows[i];
                (0..row.sections).map(move |k| (i, k))
            });
            let legs = legs.map(|(i, k)| Leg {
                end: 1.0,
                section: Some(first[i] + k),
                crossing: rows[i].crossing.filter(|_| k == 0),
                aisle: rows[i].aisle,
            });
            track.send(driver, *at, legs.collect());
        }
        while track.traffic.stuck.is_empty() && track.next() {
            let traffic = &track.traffic;
            let mut zones = vec![NOBODY; traffic.zones.len()];
            let mut aisles = vec![[BTreeSet::new(), BTreeSet::new()]; traffic.aisles.len()];
            for (driver, it) in (0..).zip(&traffic.drivers) {
                for held in [it.here, it.there] {
                    let crossing = held.crossing.map(|it| traffic.crossing(it) as u32);
                    for zone in [held.section, crossing].into_iter().flatten() {
                        let owner = &mut zones[zone as usize];
                        prop_assert!([NOBODY, driver].contains(owner));
                        *owner = driver;
                    }
                    if let Some((aisle, way)) = held.aisle {
                        aisles[aisle as usize][usize::from(way)].insert(driver);
                    }
                }
                let is_waiting = matches!(it.now, Now::Waiting(_));
                let lines = traffic.lines.iter().flatten().filter(|&&it| it == driver);
                let needs = if is_waiting {
                    traffic.lines_for(traffic.needs(driver)).count()
                } else {
                    0
                };
                prop_assert_eq!(lines.count(), needs);
                // Whoever waits has a reason to, right now.
                prop_assert!(!is_waiting || !traffic.is_free(driver, true));
            }
            prop_assert_eq!(&zones, &traffic.zones);
            for (aisle, known) in aisles.iter().zip(&traffic.aisles) {
                prop_assert!(aisle.iter().any(BTreeSet::is_empty));
                for (found, known) in aisle.iter().zip(known) {
                    let known: BTreeSet<_> = known.iter().copied().collect();
                    prop_assert_eq!(found, &known);
                }
            }
            let never = track.never();
            prop_assert_eq!(never.is_empty(), traffic.stuck.is_empty());
            prop_assert!(traffic.stuck.iter().all(|it| never.contains(it)));
        }
        if track.traffic.stuck.is_empty() {
            prop_assert_eq!(track.arrivals().len(), vehicles.len());
        }
    }
}

/// A way over two paths with a crossing between them, and one that ends on it.
#[test]
fn a_way_is_cut_into_legs() {
    let lane = |first, crossings: [Option<u32>; 2]| Lane {
        length: 10.0,
        start: if crossings[0].is_some() { 1.0 } else { 0.0 },
        section: 3.0,
        sections: 3,
        first,
        crossings,
        aisle: None,
    };
    let roads = Roads {
        lanes: vec![lane(0, [None, Some(0)]), lane(3, [Some(0), None])],
        ..roads(6, 1, 0)
    };
    let legs = |lanes, before, after| {
        let mut legs = vec![];
        let way = Way {
            lanes,
            before,
            after,
        };
        roads.legs(&way, &mut legs);
        let short = legs.iter().map(|it| (it.end, it.section, it.crossing));
        short.collect::<Vec<_>>()
    };
    // 1 m beside it, 5 m on the first path, 5 m on the second, 5 m beside it.
    assert_eq!(
        legs(vec![(0, 5.0, 10.0), (1, 0.0, 5.0)], 1.0, 5.0),
        [
            (2.0 / 16.0, Some(1), None),
            (5.0 / 16.0, Some(2), None),
            (10.0 / 16.0, Some(3), Some(0)),
            (1.0, Some(4), None),
        ]
    );
    // From one place in a section to another.
    assert_eq!(legs(vec![(0, 3.5, 5.0)], 1.0, 1.0), [(1.0, Some(1), None)]);
    // It ends on the crossing, once at its near side and once at its far side.
    assert_eq!(
        legs(vec![(0, 6.0, 9.5)], 0.0, 0.5),
        [(0.75, Some(2), None), (1.0, None, Some(0))]
    );
    assert_eq!(
        legs(vec![(0, 9.5, 10.0), (1, 0.0, 0.5)], 0.0, 0.0),
        [(1.0, None, Some(0))]
    );
    assert_eq!(legs(vec![], 0.0, 0.0), []);
}
