//! Vehicles that keep apart on paths (`docs/ARCHITECTURE.md` section 5).
//!
//! A path is cut into sections, and each has room for one vehicle. A way is a
//! list of legs, from the end of one section to the end of the next. Before a
//! leg, a vehicle gets all that it needs at once, or nothing: the section, the
//! crossing in front of it, and the direction of a narrow aisle. It gives back
//! what is behind it when the leg is done. So nobody ever stops on a crossing.
//!
//! Who has to wait is in the line of everything that it needs. A
//! deadlock is a ring of vehicles that each wait for the next one. It can only
//! close when somebody gets into a line, so that is when we look for it.

use crate::program::{Leg, Roads};

const NOBODY: u32 = u32::MAX;

/// What a vehicle keeps others out of.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Held {
    section: Option<u32>,
    crossing: Option<u32>,
    /// And in which of its two directions.
    aisle: Option<(u32, bool)>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Now {
    /// It is on no path.
    Away,
    Moving,
    /// With its turn: a lower number came first.
    Waiting(u64),
}

#[derive(Clone, Debug)]
pub(super) struct Driver {
    /// Its Fleet, and its number there.
    pub vehicle: (u32, u32),
    legs: Vec<Leg>,
    /// The leg that it takes, or waits for.
    leg: usize,
    now: Now,
    /// Where it stands or comes from, and where it goes.
    here: Held,
    there: Held,
}

/// The vehicles that are in a narrow aisle, for each direction.
type Aisle = [Vec<u32>; 2];

/// What came of a vehicle that wants to go on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Next {
    /// It is at the end of its way, and on no path any more.
    Arrived,
    Goes,
    Waits,
}

#[derive(Clone, Debug)]
pub(super) struct Traffic {
    /// Who has each section, and each crossing after them.
    zones: Vec<u32>,
    sections: u32,
    aisles: Vec<Aisle>,
    pub drivers: Vec<Driver>,
    /// Who needs each zone and has to wait, and each aisle after them.
    lines: Vec<Vec<u32>>,
    turns: u64,
    /// Those that may begin their leg now, after they had to wait.
    pub freed: Vec<u32>,
    /// Vehicles that wait for each other in a ring.
    pub stuck: Vec<u32>,
    /// The search in which each driver was seen last, and how many there were.
    seen: Vec<u64>,
    searches: u64,
}

impl Traffic {
    pub fn new(roads: &Roads, vehicles: Vec<(u32, u32)>) -> Self {
        let zones = (roads.sections + roads.crossings) as usize;
        let driver = |vehicle| Driver {
            vehicle,
            legs: Vec::new(),
            leg: 0,
            now: Now::Away,
            here: Held::default(),
            there: Held::default(),
        };
        Self {
            zones: vec![NOBODY; zones],
            sections: roads.sections,
            aisles: vec![Aisle::default(); roads.aisles as usize],
            seen: vec![0; vehicles.len()],
            drivers: vehicles.into_iter().map(driver).collect(),
            lines: vec![Vec::new(); zones + roads.aisles as usize],
            turns: 0,
            freed: Vec::new(),
            stuck: Vec::new(),
            searches: 0,
        }
    }

    /// Where it writes the legs of its next way. Then comes [`Self::go_on`].
    pub fn begin(&mut self, driver: u32) -> &mut Vec<Leg> {
        let it = &mut self.drivers[driver as usize];
        debug_assert_eq!(it.now, Now::Away);
        it.leg = 0;
        it.legs.clear();
        &mut it.legs
    }

    pub fn is_on_its_way(&self, driver: u32) -> bool {
        self.drivers[driver as usize].now != Now::Away
    }

    /// The part of the way that is done before and after the leg that it takes,
    /// from 0 to 1.
    pub fn shares(&self, driver: u32) -> (f64, f64) {
        let it = &self.drivers[driver as usize];
        let end = |leg: usize| it.legs.get(leg).map_or(1.0, |it| it.end);
        let start = it.leg.checked_sub(1).map_or(0.0, end);
        match it.now {
            Now::Waiting(_) => (start, start),
            _ => (start, end(it.leg)),
        }
    }

    /// A vehicle begins its way, or has done a leg of it.
    pub fn go_on(&mut self, driver: u32) -> Next {
        let it = &mut self.drivers[driver as usize];
        let mut behind = Held::default();
        if it.now == Now::Moving {
            it.leg += 1;
            behind = std::mem::replace(&mut it.here, std::mem::take(&mut it.there));
            // Never two at once: a leg passes at most one.
            debug_assert!(behind.crossing.is_none());
            behind.crossing = it.here.crossing.take();
            if behind.aisle == it.here.aisle {
                behind.aisle = None;
            }
            // Once around a very small ring.
            if behind.section == it.here.section {
                behind.section = None;
            }
        }
        let has_arrived = it.leg >= it.legs.len();
        let mut left = Held::default();
        if has_arrived {
            it.now = Now::Away;
            left = std::mem::take(&mut it.here);
        }
        let behind = [left, behind];
        for held in behind {
            self.give_back(driver, held);
        }
        let next = if has_arrived {
            Next::Arrived
        } else if self.is_free(driver, true) {
            self.take(driver);
            Next::Goes
        } else {
            self.turns += 1;
            self.drivers[driver as usize].now = Now::Waiting(self.turns);
            for line in self.lines_for(self.needs(driver)) {
                self.lines[line].push(driver);
            }
            Next::Waits
        };
        self.wake(behind);
        if next == Next::Waits {
            self.look_for_ring(driver);
        }
        next
    }

    fn crossing(&self, crossing: u32) -> usize {
        (self.sections + crossing) as usize
    }

    fn give_back(&mut self, driver: u32, held: Held) {
        let crossing = held.crossing.map(|it| self.crossing(it));
        let section = held.section.map(|it| it as usize);
        for zone in [section, crossing].into_iter().flatten() {
            debug_assert_eq!(self.zones[zone], driver);
            self.zones[zone] = NOBODY;
        }
        if let Some((aisle, way)) = held.aisle {
            self.aisles[aisle as usize][usize::from(way)].retain(|&it| it != driver);
        }
    }

    /// It has all that its leg needs.
    fn take(&mut self, driver: u32) {
        let needs = self.needs(driver);
        let it = &mut self.drivers[driver as usize];
        let leg = it.legs[it.leg];
        it.now = Now::Moving;
        it.there = needs;
        let is_inside = it.here.aisle == leg.aisle;
        if let Some(section) = leg.section {
            self.zones[section as usize] = driver;
        }
        if let Some(crossing) = leg.crossing {
            let crossing = self.crossing(crossing);
            self.zones[crossing] = driver;
        }
        if let (Some((aisle, way)), false) = (leg.aisle, is_inside) {
            self.aisles[aisle as usize][usize::from(way)].push(driver);
        }
    }
    fn turn(&self, driver: u32) -> u64 {
        match self.drivers[driver as usize].now {
            Now::Waiting(turn) => turn,
            _ => u64::MAX,
        }
    }

    /// Everybody who has to do something before this vehicle can take its leg.
    ///
    /// Who comes to an aisle lets others go first if they have waited longer to
    /// go the other way. Otherwise a stream of vehicles could keep them out for
    /// ever. If only this is in the way, it can be left out (`is_polite`).
    fn in_the_way(&self, driver: u32, is_polite: bool) -> Vec<u32> {
        let it = &self.drivers[driver as usize];
        let leg = it.legs[it.leg];
        let mut all = Vec::new();
        let crossing = leg.crossing.map(|it| self.crossing(it));
        for zone in [leg.section.map(|it| it as usize), crossing] {
            let owner = zone.map_or(NOBODY, |zone| self.zones[zone]);
            if owner != NOBODY && owner != driver {
                all.push(owner);
            }
        }
        let Some((aisle, way)) = leg.aisle.filter(|_| it.here.aisle != leg.aisle) else {
            return all;
        };
        let inside = &self.aisles[aisle as usize];
        all.extend(&inside[usize::from(!way)]);
        if all.is_empty() && is_polite && !inside[usize::from(way)].is_empty() {
            let turn = self.turn(driver);
            let is_first = |&other: &u32| {
                let it = &self.drivers[other as usize];
                self.turn(other) < turn && it.legs[it.leg].aisle == Some((aisle, !way))
            };
            let line = &self.lines[self.zones.len() + aisle as usize];
            all.extend(line.iter().copied().filter(is_first));
        }
        all
    }

    fn is_free(&self, driver: u32, is_polite: bool) -> bool {
        self.in_the_way(driver, is_polite).is_empty()
    }

    /// The lines for these things.
    fn lines_for(&self, held: Held) -> impl Iterator<Item = usize> + use<> {
        let lines = [
            held.section.map(|it| it as usize),
            held.crossing.map(|it| self.crossing(it)),
            held.aisle.map(|(it, _)| self.zones.len() + it as usize),
        ];
        lines.into_iter().flatten()
    }

    fn needs(&self, driver: u32) -> Held {
        let it = &self.drivers[driver as usize];
        let leg = it.legs[it.leg];
        Held {
            section: leg.section,
            crossing: leg.crossing,
            aisle: leg.aisle,
        }
    }

    /// After it had to wait.
    fn let_go(&mut self, driver: u32) {
        for line in self.lines_for(self.needs(driver)) {
            self.lines[line].retain(|&it| it != driver);
        }
        self.take(driver);
        self.freed.push(driver);
    }

    /// Something was given back, so others may go on, in the order in which they
    /// came.
    fn wake(&mut self, all: [Held; 2]) {
        let lines = all.into_iter().flat_map(|held| self.lines_for(held));
        let mut waiting: Vec<u32> = lines.flat_map(|it| &self.lines[it]).copied().collect();
        waiting.sort_unstable_by_key(|&it| self.turn(it));
        waiting.dedup();
        for &driver in &waiting {
            if self.is_free(driver, true) {
                self.let_go(driver);
            }
        }
        // Others may be in the way of those who are left, so a ring may close.
        for driver in waiting {
            self.look_for_ring(driver);
        }
    }

    /// Looks for vehicles that wait for each other, beginning with this one. If
    /// one of them is only polite, it goes. If not, they are stuck.
    fn look_for_ring(&mut self, driver: u32) {
        while matches!(self.drivers[driver as usize].now, Now::Waiting(_)) {
            let Some(ring) = self.ring(driver) else {
                return;
            };
            let Some(&polite) = ring.iter().find(|&&it| self.is_free(it, false)) else {
                self.stuck = ring;
                return;
            };
            self.let_go(polite);
        }
    }

    /// A way from a vehicle over those it waits for back to itself.
    fn ring(&mut self, driver: u32) -> Option<Vec<u32>> {
        self.searches += 1;
        // Everybody who was found, and who waits for them.
        let mut found = vec![(driver, 0)];
        let mut open = vec![0];
        while let Some(at) = open.pop() {
            let (waits, _) = found[at];
            for other in self.in_the_way(waits, true) {
                if other == driver {
                    let mut ring = vec![waits];
                    let mut at = at;
                    while at != 0 {
                        at = found[at].1;
                        ring.push(found[at].0);
                    }
                    ring.reverse();
                    return Some(ring);
                }
                let is_waiting = matches!(self.drivers[other as usize].now, Now::Waiting(_));
                let seen = &mut self.seen[other as usize];
                if is_waiting && *seen != self.searches {
                    *seen = self.searches;
                    found.push((other, at));
                    open.push(found.len() - 1);
                }
            }
        }
        None
    }
}

#[cfg(test)]
#[path = "tests/traffic.rs"]
mod tests;
