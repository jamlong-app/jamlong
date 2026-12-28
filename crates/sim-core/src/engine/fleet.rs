//! Vehicles that carry entities over links, one each (`docs/ARCHITECTURE.md`
//! section 5).
//!
//! An entity that is ready to go calls a vehicle at once, and stays in its block
//! until one has loaded it. Its place at the other end is kept from the call on.
//! Whoever calls while no vehicle is free waits in `calls`, so calls and free
//! vehicles never exist at the same time. The fleet decides whose turn it is.

use super::{
    Entities, Handle, Role, RunKey, Simulation, State, VEHICLE, What, duration, seconds_between,
};
use crate::program::{Battery, Block, Fleet, Kind, Link, NextCall, Program, Sampler, Sends};
use crate::random::{Stream, StreamKey};
use crate::time::SimTime;
use sim_stats::{Level, Observations};
use std::collections::VecDeque;

/// The stop where all vehicles begin, and where they charge.
const HOME: u32 = 0;

/// What a vehicle does, as statistics and the screen see it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Phase {
    Idle,
    /// It drives without a load.
    Empty,
    /// It loads or unloads.
    Handling,
    Loaded,
    /// Also while it waits for a charger.
    Charging,
}

/// An entity that needs a vehicle.
#[derive(Clone, Copy, Debug)]
pub(super) struct Call {
    pub block: u32,
    pub link: u32,
    pub entity: Handle,
    pub since: SimTime,
}

#[derive(Clone, Copy, Debug)]
enum Doing {
    Idle,
    GoingHome,
    Fetching(Call),
    Loading(Call),
    Carrying(Call),
    Unloading(Call),
    WaitingToCharge,
    Charging,
}

impl Doing {
    fn phase(self) -> Phase {
        match self {
            Self::Idle => Phase::Idle,
            Self::GoingHome | Self::Fetching(_) => Phase::Empty,
            Self::Loading(_) | Self::Unloading(_) => Phase::Handling,
            Self::Carrying(_) => Phase::Loaded,
            Self::WaitingToCharge | Self::Charging => Phase::Charging,
        }
    }

    fn call(self) -> Option<Call> {
        match self {
            Self::Fetching(call)
            | Self::Loading(call)
            | Self::Carrying(call)
            | Self::Unloading(call) => Some(call),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct Vehicle {
    doing: Doing,
    /// The stop where it is, or comes to next, and the one before.
    at: u32,
    from: u32,
    start: SimTime,
    end: SimTime,
    /// How long it drove.
    driven: u64,
    /// Driving time left in its battery.
    left: u64,
}

pub(super) struct FleetState {
    vehicles: Vec<Vehicle>,
    /// In the order in which they came.
    calls: VecDeque<Call>,
    /// Vehicles that wait for a charger, first come first served.
    line: VecDeque<u32>,
    charging: u32,
    load: Stream,
    unload: Stream,
    phases: [Level; 5],
    /// Seconds between a call and the vehicle.
    waited: Observations,
    trips: u64,
    metres: (f64, f64),
}

/// Results of the vehicles of one Fleet.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FleetReport {
    /// Entities that were delivered.
    pub trips: u64,
    /// Seconds between a call and the arrival of the vehicle.
    pub waited: Observations,
    /// Shares of the time of all vehicles, in the order of [`Phase`].
    pub shares: [f64; 5],
    /// Metres driven by all together, without and with a load.
    pub metres: (f64, f64),
}

/// One vehicle at one moment.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SeenVehicle {
    /// The block of its fleet.
    pub fleet: u32,
    pub index: u32,
    pub phase: Phase,
    /// Stops of the fleet. The same while it stands.
    pub from: u32,
    pub to: u32,
    /// Of the entity that it loads, carries or unloads.
    pub link: Option<u32>,
    /// The slot of the entity on it.
    pub load: Option<u32>,
    pub start: SimTime,
    pub end: SimTime,
}

impl FleetState {
    pub fn new(block: &Block, program: &Program, key: RunKey) -> Option<Self> {
        let Kind::Fleet(fleet) = &block.kind else {
            return None;
        };
        let stream = |purpose| {
            Stream::new(StreamKey {
                seed: key.seed,
                replication: key.replication,
                element: &block.id,
                purpose,
            })
        };
        let size = program.pools[fleet.pool as usize].size;
        let vehicle = Vehicle {
            doing: Doing::Idle,
            at: HOME,
            from: HOME,
            start: SimTime(0),
            end: SimTime(0),
            driven: 0,
            left: fleet.battery.map_or(0, |it| it.lasts.0),
        };
        let mut phases = [Level::default(); 5];
        phases[Phase::Idle as usize].set(0, size);
        Some(Self {
            vehicles: vec![vehicle; size as usize],
            calls: VecDeque::new(),
            line: VecDeque::new(),
            charging: 0,
            load: stream("load"),
            unload: stream("unload"),
            phases,
            waited: Observations::default(),
            trips: 0,
            metres: (0.0, 0.0),
        })
    }

    pub fn calls(&self) -> u32 {
        self.calls.len() as u32
    }

    pub fn trips(&self) -> u64 {
        self.trips
    }

    pub fn waited(&self) -> &Observations {
        &self.waited
    }

    pub fn restart_statistics(&mut self, now: u64) {
        self.phases.iter_mut().for_each(|it| it.restart(now));
        self.waited = Observations::default();
        self.trips = 0;
        self.metres = (0.0, 0.0);
    }

    pub fn report(&self, now: u64) -> FleetReport {
        let count = self.vehicles.len() as f64;
        FleetReport {
            trips: self.trips,
            waited: self.waited,
            shares: self.phases.map(|level| level.average(now) / count),
            metres: self.metres,
        }
    }

    /// The free vehicle that takes a call from this stop.
    fn choose_vehicle(&self, fleet: &Fleet, stop: u32) -> Option<u32> {
        let free = (0..).zip(&self.vehicles);
        let free = free.filter(|(_, it)| matches!(it.doing, Doing::Idle));
        let chosen = match fleet.sends {
            Sends::Nearest => free.min_by(|(_, a), (_, b)| {
                let far = |it: &Vehicle| fleet.distance(it.at, stop);
                far(a).total_cmp(&far(b))
            }),
            Sends::LongestIdle => free.min_by_key(|(_, it)| it.start),
            Sends::LeastUsed => free.min_by_key(|(_, it)| it.driven),
        };
        chosen.map(|(i, _)| i)
    }

    /// The position of the call that a vehicle at this stop takes.
    fn choose_call(
        &self,
        fleet: &Fleet,
        stop: u32,
        links: &[Link],
        entities: &Entities,
    ) -> Option<usize> {
        if self.calls.is_empty() {
            return None;
        }
        let is_rush = |call: &Call| entities.slots[call.entity as u32 as usize].rush;
        let chosen = match fleet.next {
            NextCall::Oldest => None,
            NextCall::RushFirst => self.calls.iter().position(is_rush),
            NextCall::Nearest => {
                let far = |call: &Call| fleet.distance(stop, pick_up(links, call.link));
                let all = self.calls.iter().enumerate();
                all.min_by(|(_, a), (_, b)| far(a).total_cmp(&far(b)))
                    .map(|(i, _)| i)
            }
        };
        Some(chosen.unwrap_or(0))
    }
}

#[cfg(test)]
impl FleetState {
    /// Entities that have called and are still in their block.
    pub fn not_loaded(&self) -> usize {
        let fetched = |it: &&Vehicle| matches!(it.doing, Doing::Fetching(_) | Doing::Loading(_));
        self.calls.len() + self.vehicles.iter().filter(fetched).count()
    }

    /// Panics if its vehicles are not where they should be. How many have an
    /// entity to care for.
    pub fn check(&self) -> u32 {
        let count = |phase: Phase| {
            let all = self.vehicles.iter().filter(|it| it.doing.phase() == phase);
            all.count() as u32
        };
        let phases = [
            Phase::Idle,
            Phase::Empty,
            Phase::Handling,
            Phase::Loaded,
            Phase::Charging,
        ];
        assert_eq!(self.phases.map(|level| level.value()), phases.map(count));
        assert!(self.calls.is_empty() || count(Phase::Idle) == 0);
        let charge = |it: &&Vehicle| matches!(it.doing, Doing::Charging);
        let charging = self.vehicles.iter().filter(charge).count() as u32;
        assert_eq!(self.charging, charging);
        assert_eq!(count(Phase::Charging), charging + self.line.len() as u32);
        let busy = self.vehicles.iter().filter(|it| it.doing.call().is_some());
        busy.count() as u32
    }
}

fn pick_up(links: &[Link], link: u32) -> u32 {
    links[link as usize].ride.map_or(HOME, |ride| ride.pick_up)
}

fn parts(blocks: &mut [State], fleet: u32) -> &mut FleetState {
    let state = blocks[fleet as usize].fleet.as_mut();
    state.expect("only a Fleet has vehicles")
}

impl Simulation {
    fn fleet(&self, fleet: u32) -> &Fleet {
        let Kind::Fleet(found) = &self.program.blocks[fleet as usize].kind else {
            unreachable!("only a Fleet has vehicles")
        };
        found
    }

    /// Every vehicle, fleet by fleet.
    pub fn vehicles(&self) -> impl Iterator<Item = SeenVehicle> {
        (0..).zip(&self.blocks).flat_map(move |(fleet, state)| {
            let vehicles = state.fleet.iter().flat_map(|it| &it.vehicles);
            (0..).zip(vehicles).map(move |(index, it)| {
                let (link, load) = match it.doing {
                    Doing::Loading(call) => (Some(call.link), None),
                    Doing::Carrying(call) | Doing::Unloading(call) => {
                        (Some(call.link), Some(call.entity as u32))
                    }
                    _ => (None, None),
                };
                SeenVehicle {
                    fleet,
                    index,
                    phase: it.doing.phase(),
                    from: it.from,
                    to: it.at,
                    link,
                    load,
                    start: it.start,
                    end: it.end,
                }
            })
        })
    }

    /// Changes what a vehicle does, for these seconds if it ends by itself.
    fn set_vehicle(&mut self, fleet: u32, vehicle: u32, doing: Doing, takes: Option<SimTime>) {
        let now = self.clock.now();
        let pool = self.fleet(fleet).pool;
        let state = parts(&mut self.blocks, fleet);
        let found = &mut state.vehicles[vehicle as usize];
        let before = std::mem::replace(&mut found.doing, doing);
        let after = takes.unwrap_or_default();
        found.start = now;
        found.end = SimTime(now.0.saturating_add(after.0));
        for (phase, by) in [(before.phase(), -1), (doing.phase(), 1)] {
            let level = &mut state.phases[phase as usize];
            level.set(now.0, level.value().saturating_add_signed(by));
        }
        let by = i32::from(doing.call().is_some()) - i32::from(before.call().is_some());
        if by != 0 {
            let used = &mut self.pools[pool as usize].used;
            used.set(now.0, used.value().saturating_add_signed(by));
        }
        if let Some(after) = takes {
            self.schedule(fleet, VEHICLE, vehicle.into(), after);
        }
        self.todo.push_back(fleet);
    }

    /// Without a load. With one, a vehicle follows the link.
    fn drive(&mut self, fleet: u32, vehicle: u32, to: u32, doing: Doing) {
        let from = parts(&mut self.blocks, fleet).vehicles[vehicle as usize].at;
        let settings = self.fleet(fleet);
        let metres = settings.distance(from, to);
        let takes = duration(metres / settings.speed);
        parts(&mut self.blocks, fleet).metres.0 += metres;
        self.move_vehicle(fleet, vehicle, to, takes);
        self.set_vehicle(fleet, vehicle, doing, Some(takes));
    }

    fn move_vehicle(&mut self, fleet: u32, vehicle: u32, to: u32, takes: SimTime) {
        let found = &mut parts(&mut self.blocks, fleet).vehicles[vehicle as usize];
        (found.from, found.at) = (found.at, to);
        found.driven += takes.0;
        found.left = found.left.saturating_sub(takes.0);
    }

    pub(super) fn call_vehicle(&mut self, fleet: u32, call: Call) {
        self.say(fleet, What::Calls, call.entity, 0.0);
        let stop = pick_up(&self.program.links, call.link);
        let settings = self.fleet(fleet);
        let state = self.blocks[fleet as usize].fleet.as_ref();
        let chosen = state.and_then(|it| it.choose_vehicle(settings, stop));
        if let Some(vehicle) = chosen {
            self.drive(fleet, vehicle, stop, Doing::Fetching(call));
        } else {
            parts(&mut self.blocks, fleet).calls.push_back(call);
            self.todo.push_back(fleet);
        }
    }

    /// What a vehicle did has come to its end.
    pub(super) fn vehicle_ready(&mut self, fleet: u32, vehicle: u32) {
        let now = self.clock.now();
        let doing = parts(&mut self.blocks, fleet).vehicles[vehicle as usize].doing;
        match doing {
            Doing::Fetching(call) => {
                let waited = seconds_between(call.since, now);
                parts(&mut self.blocks, fleet).waited.add(waited);
                self.say(fleet, What::Collected, call.entity, waited);
                let takes = self.handling_time(fleet, call.entity, true);
                self.stand(fleet, vehicle, Doing::Loading(call), takes);
            }
            Doing::Loading(call) => {
                self.take_out(call.block, call.entity);
                let state = &mut self.blocks[call.block as usize];
                if state.role != Role::Store {
                    state.called -= 1;
                }
                self.todo.push_back(call.block);
                self.set_out(call.link, call.entity);
                let link = &self.program.links[call.link as usize];
                let (takes, metres) = (link.travel, link.length);
                let to = link.ride.map_or(HOME, |ride| ride.put_down);
                parts(&mut self.blocks, fleet).metres.1 += metres;
                self.move_vehicle(fleet, vehicle, to, takes);
                self.set_vehicle(fleet, vehicle, Doing::Carrying(call), Some(takes));
            }
            Doing::Carrying(call) => {
                let takes = self.handling_time(fleet, call.entity, false);
                self.stand(fleet, vehicle, Doing::Unloading(call), takes);
            }
            Doing::Unloading(call) => {
                parts(&mut self.blocks, fleet).trips += 1;
                self.say(fleet, What::Delivered, call.entity, 0.0);
                self.arrive_over(call.link, call.entity);
                self.find_work(fleet, vehicle);
            }
            Doing::Charging => {
                let full = self.fleet(fleet).battery.map_or(0, |it| it.lasts.0);
                let state = parts(&mut self.blocks, fleet);
                state.vehicles[vehicle as usize].left = full;
                state.charging -= 1;
                if let Some(next) = state.line.pop_front() {
                    self.plug_in(fleet, next);
                }
                self.find_work(fleet, vehicle);
            }
            Doing::GoingHome => self.find_work(fleet, vehicle),
            Doing::Idle | Doing::WaitingToCharge => unreachable!("they have no end"),
        }
    }

    fn handling_time(&mut self, fleet: u32, entity: Handle, loads: bool) -> SimTime {
        let settings = self.fleet(fleet);
        let time: Sampler = if loads {
            settings.load
        } else {
            settings.unload
        };
        let time = self.entities.resolve(time, entity);
        let state = parts(&mut self.blocks, fleet);
        let stream = if loads {
            &mut state.load
        } else {
            &mut state.unload
        };
        duration(stream.draw(time))
    }

    fn stand(&mut self, fleet: u32, vehicle: u32, doing: Doing, takes: SimTime) {
        self.move_vehicle(fleet, vehicle, self.stop_of(fleet, vehicle), SimTime(0));
        self.set_vehicle(fleet, vehicle, doing, Some(takes));
    }

    fn stop_of(&self, fleet: u32, vehicle: u32) -> u32 {
        let state = self.blocks[fleet as usize].fleet.as_ref();
        state.map_or(HOME, |it| it.vehicles[vehicle as usize].at)
    }

    /// A vehicle is free: it charges, takes a call, or parks.
    fn find_work(&mut self, fleet: u32, vehicle: u32) {
        let at = self.stop_of(fleet, vehicle);
        let settings = self.fleet(fleet);
        let state = self.blocks[fleet as usize].fleet.as_ref();
        let state = state.expect("only a Fleet has vehicles");
        let left = state.vehicles[vehicle as usize].left as f64;
        let is_low = |it: Battery| left < it.lasts.0 as f64 * it.below;
        if settings.battery.is_some_and(is_low) {
            if at == HOME {
                self.plug_in(fleet, vehicle);
            } else {
                self.drive(fleet, vehicle, HOME, Doing::GoingHome);
            }
            return;
        }
        let links = &self.program.links;
        if let Some(call) = state.choose_call(settings, at, links, &self.entities) {
            let call = parts(&mut self.blocks, fleet).calls.remove(call);
            let call = call.expect("it was found there");
            let stop = pick_up(&self.program.links, call.link);
            self.drive(fleet, vehicle, stop, Doing::Fetching(call));
        } else if settings.goes_home && at != HOME {
            self.drive(fleet, vehicle, HOME, Doing::GoingHome);
        } else {
            self.move_vehicle(fleet, vehicle, at, SimTime(0));
            self.set_vehicle(fleet, vehicle, Doing::Idle, None);
        }
    }

    /// Charges a vehicle at home, or lets it wait for a charger.
    fn plug_in(&mut self, fleet: u32, vehicle: u32) {
        let now = self.clock.now();
        let Some(battery) = self.fleet(fleet).battery else {
            return;
        };
        self.move_vehicle(fleet, vehicle, HOME, SimTime(0));
        let state = parts(&mut self.blocks, fleet);
        if battery.chargers.is_some_and(|most| state.charging >= most) {
            state.line.push_back(vehicle);
            self.set_vehicle(fleet, vehicle, Doing::WaitingToCharge, None);
            return;
        }
        state.charging += 1;
        let left = state.vehicles[vehicle as usize].left as f64;
        let seconds = battery.charge * (1.0 - left / battery.lasts.0 as f64);
        if let Some(watch) = &mut self.watch {
            watch.say_alone(now, fleet, What::Charges, seconds);
        }
        self.set_vehicle(fleet, vehicle, Doing::Charging, Some(duration(seconds)));
    }
}
