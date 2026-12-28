//! Conveyors: links whose entities keep their order and their distance
//! (`docs/ARCHITECTURE.md` section 5).
//!
//! Each entity takes up the same room, and gets on with all of it. It leaves
//! when its front comes to the end and the next block has a use for it. There is
//! no event for each time that one entity runs into another, because all places
//! follow from a few times. With `n` ahead of it, an entity is as far as the
//! nearest of these:
//!
//! - it has moved since it got on, and never stood;
//! - it follows the last one that left, behind the `n` ahead of it;
//! - it stands behind those `n`, and the first of them stands at the end.
//!
//! Where a belt stops as a whole, times count only while it runs. Nobody ever
//! comes closer then, and the first line is the one that holds.

use super::{Handle, MOST_DOORS, Role, Simulation};
use crate::program::{Belt, Link, Step};
use crate::time::SimTime;
use sim_stats::Level;
use std::collections::VecDeque;

/// Marks a link in the lists of those who wait for space in a block.
pub(super) const ON_BELT: u32 = 1 << 30;

/// The first entity comes to the end.
pub(super) const BELT_ENDS: u32 = 11;
/// There is room at the start again.
pub(super) const BELT_OPENS: u32 = 12;

/// What a run says about one conveyor.
#[derive(Clone, Debug, PartialEq)]
pub struct BeltReport {
    pub id: String,
    /// How many got on.
    pub trips: u64,
    /// How many were on it on average, and at most.
    pub riding: (f64, u32),
    /// Share of the time that the first one stood at the end.
    pub blocked: f64,
}

#[derive(Default)]
pub(super) struct BeltState {
    /// The next one to leave first, and when each got on. This and all other
    /// times without `now` count only while the belt runs.
    riders: VecDeque<(Handle, SimTime)>,
    last_on: Option<SimTime>,
    last_off: Option<SimTime>,
    /// The first one is at the end.
    pub at_end: bool,
    /// The moment since which the whole belt stands.
    stands_since: Option<SimTime>,
    /// How long it has stood before.
    stood: SimTime,
    /// There is an event for when it has room again.
    is_awaited: bool,
    pub blocked: Level,
}

impl BeltState {
    fn time(&self, now: SimTime) -> SimTime {
        SimTime(self.stands_since.unwrap_or(now).0 - self.stood.0)
    }

    /// When the next one can get on. `None` if one has to leave first.
    fn opens(&self, belt: Belt, travel: SimTime) -> Option<SimTime> {
        let count = self.riders.len() as u64;
        if count >= u64::from(belt.places) {
            return None;
        }
        let behind = |time: SimTime, places: u64| {
            SimTime(time.0.saturating_add(belt.pitch.0.saturating_mul(places)))
        };
        let on = self.last_on.map(|time| behind(time, 1));
        // The last one follows whoever left, and has to make room.
        let off =
            (self.last_off).map(|time| SimTime(behind(time, count + 1).0.saturating_sub(travel.0)));
        Some(on.max(off).unwrap_or_default())
    }

    /// As if it had never stood: when an entity with `ahead` before it would have
    /// got on to be where it moves now.
    fn got_on(&self, ahead: u64, on: SimTime, belt: Belt, travel: SimTime) -> SimTime {
        let Some(off) = self.last_off else {
            return on;
        };
        let behind = belt.pitch.0.saturating_mul(ahead + 1);
        on.max(SimTime(
            off.0.saturating_add(behind).saturating_sub(travel.0),
        ))
    }
}

impl Simulation {
    /// Whether another one can get on now.
    pub(super) fn has_room(&self, link: u32, belt: Belt) -> bool {
        let Some(state) = &self.links[link as usize].belt else {
            return true;
        };
        let travel = self.program.links[link as usize].travel;
        let opens = state.opens(belt, travel);
        opens.is_some_and(|opens| opens <= state.time(self.clock.now()))
    }

    /// Somebody waits at the start. If only the last one is in the way, it is
    /// known for how long.
    pub(super) fn await_room(&mut self, link: u32, belt: Belt) {
        let now = self.clock.now();
        let travel = self.program.links[link as usize].travel;
        let Some(state) = &mut self.links[link as usize].belt else {
            return;
        };
        if state.is_awaited || state.stands_since.is_some() {
            return;
        }
        let time = state.time(now);
        if let Some(opens) = state.opens(belt, travel)
            && opens > time
        {
            state.is_awaited = true;
            let element = self.blocks.len() as u32 + link;
            self.schedule(element, BELT_OPENS, 0, SimTime(opens.0 - time.0));
        }
    }

    pub(super) fn room_again(&mut self, link: u32) {
        let link = &mut self.links[link as usize];
        if let Some(state) = &mut link.belt {
            state.is_awaited = false;
        }
        self.todo.extend(link.refused.pop_front());
    }

    pub(super) fn get_on(&mut self, link: u32, entity: Handle) {
        let now = self.clock.now();
        let to = self.program.links[link as usize].to;
        self.blocks[to as usize].on_belts += 1;
        let Some(state) = &mut self.links[link as usize].belt else {
            unreachable!("only a belt has riders")
        };
        let time = state.time(now);
        state.riders.push_back((entity, time));
        state.last_on = Some(time);
        if state.riders.len() == 1 {
            self.plan_end(link);
        }
    }

    /// The first one is on its way to the end, and the belt runs.
    fn plan_end(&mut self, link: u32) {
        let now = self.clock.now();
        let &Link { travel, belt, .. } = &self.program.links[link as usize];
        let (Some(state), Some(belt)) = (&self.links[link as usize].belt, belt) else {
            return;
        };
        let Some(&(entity, on)) = state.riders.front() else {
            return;
        };
        let end = state.got_on(0, on, belt, travel) + travel;
        let delay = SimTime(end.0 - state.time(now).0);
        self.schedule(self.blocks.len() as u32 + link, BELT_ENDS, entity, delay);
    }

    pub(super) fn comes_to_end(&mut self, link: u32) {
        if let Some(state) = &mut self.links[link as usize].belt {
            state.at_end = true;
        }
        self.get_off(link);
    }

    /// Whether the first one is still there, for want of space.
    pub(super) fn waits_at_end(&self, link: u32) -> bool {
        (self.links[link as usize].belt.as_ref()).is_some_and(|state| state.at_end)
    }

    /// Hands the first one over, if it is at the end and the next block has a use
    /// for it.
    pub(super) fn get_off(&mut self, link: u32) -> bool {
        if !self.waits_at_end(link) {
            return false;
        }
        let now = self.clock.now();
        let may = self.takes_from_belt(link);
        let &Link {
            to, belt, entrance, ..
        } = &self.program.links[link as usize];
        let found = &mut self.links[link as usize];
        let (Some(state), Some(belt)) = (&mut found.belt, belt) else {
            return false;
        };
        if !may {
            state.blocked.set(now.0, 1);
            if !belt.closes_up && state.stands_since.is_none() {
                state.stands_since = Some(now);
            }
            // Any of them can be the one that has no use for it.
            let mut way = Some(link);
            for _ in 0..MOST_DOORS {
                let Some(at) = way else { break };
                way = self.behind_door(at);
                let to = self.program.links[at as usize].to;
                let refused = &mut self.blocks[to as usize].refused;
                if !refused.contains(&(link | ON_BELT)) {
                    refused.push_back(link | ON_BELT);
                }
            }
            return false;
        }
        state.blocked.set(now.0, 0);
        if let Some(since) = state.stands_since.take() {
            state.stood.0 += now.0 - since.0;
        }
        state.at_end = false;
        state.last_off = Some(state.time(now));
        let (entity, _) = state.riders.pop_front().expect("one is at the end");
        found.moving.set(now.0, found.moving.value() - 1);
        self.todo.extend(found.refused.pop_front());
        self.blocks[to as usize].on_belts -= 1;
        if let Some(watch) = &mut self.watch {
            watch.end(self.blocks.len() as u32 + link, entity);
        }
        self.plan_end(link);
        self.enter(to, entity, entrance);
        true
    }

    /// The way behind the end of a link, if that is a door of a subsystem or a
    /// block that is off, and takes no time.
    fn behind_door(&self, link: u32) -> Option<u32> {
        let to = self.program.links[link as usize].to as usize;
        let &[next] = self.program.blocks[to].exits.as_slice() else {
            return None;
        };
        let way = &self.program.links[next as usize];
        let is_open = way.travel == SimTime(0) && way.belt.is_none() && way.ride.is_none();
        (self.blocks[to].role == Role::PassThrough && is_open).then_some(next)
    }

    /// An entity waits on the belt, and not in a line without a limit: it leaves
    /// when it is needed. Doors change nothing.
    pub(super) fn takes_from_belt(&self, link: u32) -> bool {
        let ways = std::iter::successors(Some(link), |&at| self.behind_door(at));
        let mut ways = ways.take(MOST_DOORS);
        ways.all(|at| self.has_use_for_one(at))
    }

    fn has_use_for_one(&self, link: u32) -> bool {
        let &Link { to, entrance, .. } = &self.program.links[link as usize];
        let state = &self.blocks[to as usize];
        if entrance > 0 && state.role.has_two_entrances() {
            let needed = match state.role {
                Role::Work { parts, .. } => parts,
                Role::Step(Step::PickUp { most }) => most,
                _ => 1,
            };
            return state.second.len() < needed;
        }
        let limit = state.limit.or(match state.role {
            Role::Work { pool: None, .. } => Some(0),
            // One has to be there, or this block never gets in line for the pool.
            Role::Work { .. } => Some(1),
            // These wait for more than one.
            Role::Step(Step::Hold { .. } | Step::Batch { .. }) => None,
            Role::Step(_) => Some(1),
            _ => None,
        });
        self.accepts_up_to(state, limit)
    }

    /// Whether whoever was refused by a block can come in now.
    pub(super) fn can_enter(&self, asker: u32, block: u32) -> bool {
        if asker & ON_BELT == 0 {
            self.accepts(&self.blocks[block as usize])
        } else {
            let link = asker & !ON_BELT;
            self.waits_at_end(link) && self.takes_from_belt(link)
        }
    }

    /// Whether the event that lets others on comes at this very moment.
    #[cfg(test)]
    pub(super) fn is_about_to_open(&self, link: u32) -> bool {
        let &Link { travel, belt, .. } = &self.program.links[link as usize];
        let (Some(state), Some(belt)) = (&self.links[link as usize].belt, belt) else {
            return false;
        };
        state.is_awaited && state.opens(belt, travel) == Some(state.time(self.now()))
    }

    pub(super) fn belt_reports(&self) -> Vec<BeltReport> {
        let now = self.now().0;
        let links = self.program.links.iter().zip(&self.links);
        let belts = links.filter_map(|(link, state)| {
            state.belt.as_ref().map(|belt| BeltReport {
                id: link.id.clone(),
                trips: state.trips,
                riding: (state.moving.average(now), state.moving.max()),
                blocked: belt.blocked.average(now),
            })
        });
        belts.collect()
    }

    /// Those on a belt, for a screen: `see` gets the place in the row, the
    /// entity, when its trip began and ends if nobody were ahead of it, and the
    /// share of the way where it stands.
    pub(super) fn riders(
        &self,
        link: u32,
        mut see: impl FnMut(u32, Handle, SimTime, SimTime, f64),
    ) {
        let now = self.clock.now();
        let &Link { travel, belt, .. } = &self.program.links[link as usize];
        let (Some(state), Some(belt)) = (&self.links[link as usize].belt, belt) else {
            return;
        };
        let time = state.time(now);
        for (ahead, &(entity, on)) in (0..).zip(&state.riders) {
            let on = state.got_on(u64::from(ahead), on, belt, travel);
            let moved = time.0.saturating_sub(on.0);
            let start = SimTime(now.0.saturating_sub(moved));
            let share = |time: u64| (time as f64 / travel.0.max(1) as f64).min(1.0);
            let most = if state.stands_since.is_some() {
                share(moved)
            } else {
                let taken = belt.pitch.0.saturating_mul(u64::from(ahead));
                share(travel.0.saturating_sub(taken))
            };
            see(ahead, entity, start, start + travel, most);
        }
    }
}
