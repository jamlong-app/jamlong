//! Vehicles: where they stop, and how far it is from each stop to each.

use crate::geometry;
use crate::roads::Streets;
use crate::route::Network;
use crate::{At, Compiler};
use sim_core::program::{self, Battery, Kind, Program, Ride, Step, Way};
use sim_core::time::SimTime;
use sim_schema::diagnostics::Diagnostic;
use sim_schema::layout::{Line, Point};
use sim_schema::model::{
    Connection, Drives, Energy, Fleet, Meet, NextCall, Sends, Settings, WhenFree,
};
use sim_schema::units::Dimension;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

/// The engine looks at all of them for each call, and the studio draws them all.
const MOST_VEHICLES: u32 = 1_000;
/// Between twice as many stops, every distance is known.
const MOST_LINKS: usize = 500;
/// And here every way.
const MOST_LINKS_APART: usize = 200;

/// A link that a Fleet serves, and where it begins and ends on the floor.
pub struct Trip {
    pub link: String,
    pub from: Point,
    pub to: Point,
    /// Whether the link follows the paths of the floor.
    pub is_on_paths: bool,
}

/// How much room each vehicle needs on a path, if they keep apart. None if that
/// is not a length, which is said elsewhere.
pub fn room(fleet: &Fleet) -> Option<f64> {
    let is_apart = fleet.drives == Drives::Paths && fleet.meet == Meet::KeepApart;
    let room = fleet.room.in_base_units();
    let is_fine = fleet.room.unit.dimension() == Dimension::Length && room > 0.0;
    (is_apart && is_fine).then_some(room)
}

/// Known only for a whole floor, before subsystems are put in place.
#[derive(Clone, Debug)]
pub struct Plan {
    /// The first is the Fleet itself.
    stops: Vec<Point>,
    distances: Vec<f64>,
    /// For each link, the stops where vehicles load and unload.
    rides: BTreeMap<String, (u32, u32)>,
    /// The ways between stops, if they keep apart.
    ways: Option<Arc<BTreeMap<(u32, u32), Way>>>,
}

impl Plan {
    /// Fails with the setting that has a problem, and what it is.
    pub fn new(
        fleet: &Fleet,
        network: &Network,
        streets: Option<&Streets>,
        home: Point,
        trips: &[Trip],
    ) -> Result<Self, (&'static str, String)> {
        if trips.len() > MOST_LINKS {
            let message = format!("A Fleet can serve at most {MOST_LINKS} links");
            return Err(("size", message));
        }
        let keeps_apart = room(fleet).is_some();
        if keeps_apart && network.is_empty() {
            let message = "Vehicles can only keep apart on paths. Draw some on the floor first";
            return Err(("meet", message.to_owned()));
        }
        if keeps_apart && trips.len() > MOST_LINKS_APART {
            let message = format!(
                "A Fleet whose vehicles keep apart can serve at most {MOST_LINKS_APART} links"
            );
            return Err(("meet", message));
        }
        let mut stops = vec![home];
        let mut stop_at = |place: Point| {
            let found = stops.iter().position(|&it| it == place);
            found.unwrap_or_else(|| {
                stops.push(place);
                stops.len() - 1
            }) as u32
        };
        let rides: BTreeMap<_, _> = (trips.iter())
            .map(|trip| (trip.link.clone(), (stop_at(trip.from), stop_at(trip.to))))
            .collect();
        if fleet.drives == Drives::Straight || network.is_empty() {
            let distances = (stops.iter())
                .flat_map(|&a| stops.iter().map(move |&b| geometry::length(&[a, b])))
                .collect();
            return Ok(Self {
                stops,
                distances,
                rides,
                ways: None,
            });
        }
        // Without a load, they come from a place to unload, or from home.
        let ends = |side: fn(&(u32, u32)) -> u32| {
            let mut all: Vec<_> = rides.values().map(side).chain([0]).collect();
            all.sort_unstable();
            all.dedup();
            all
        };
        let distances = network.distances(&stops);
        for &from in &ends(|ride| ride.1) {
            for &to in &ends(|ride| ride.0) {
                if distances[from as usize * stops.len() + to as usize].is_none() {
                    let message = "The paths do not lead from every place where its vehicles unload to every place where they load, and back to the Fleet";
                    return Err(("drives", message.to_owned()));
                }
            }
        }
        // Nobody drives where there is no way.
        let distances = distances.into_iter().map(|it| it.unwrap_or(0.0)).collect();
        let streets = streets.filter(|_| keeps_apart);
        let ways = streets.map(|streets| {
            let empty = (ends(|ride| ride.1).into_iter())
                .flat_map(|from| ends(|ride| ride.0).into_iter().map(move |to| (from, to)));
            let loaded = (trips.iter().filter(|trip| trip.is_on_paths)).map(|it| rides[&it.link]);
            let pairs: BTreeSet<_> = empty.chain(loaded).filter(|(a, b)| a != b).collect();
            let mut ways = BTreeMap::new();
            let mut from = None;
            for (a, b) in pairs {
                if from.as_ref().is_none_or(|(old, _)| *old != a) {
                    from = network.from(stops[a as usize]).map(|it| (a, it));
                }
                let way = (from.as_ref()).and_then(|(_, it)| streets.way(it, stops[b as usize]));
                if let Some(way) = way {
                    ways.insert((a, b), way);
                }
            }
            Arc::new(ways)
        });
        Ok(Self {
            stops,
            distances,
            rides,
            ways,
        })
    }
}

impl Compiler<'_> {
    pub(crate) fn fleet(&mut self, id: &str, fleet: &Fleet, pool: u32) -> Kind {
        let at = |setting| At {
            element: id,
            setting,
        };
        if fleet.size > MOST_VEHICLES {
            let message = format!("A Fleet can have at most {MOST_VEHICLES} vehicles");
            self.error(at("size"), message);
        }
        let speed = self.quantity(id, "speed", fleet.speed, Dimension::Speed);
        let loaded = self.quantity(id, "loadedSpeed", fleet.loaded_speed, Dimension::Speed);
        for (setting, speed) in [("speed", speed), ("loadedSpeed", loaded)] {
            if speed <= 0.0 {
                self.error(at(setting), "Speed must be more than 0");
            }
        }
        let load = self.sampler(id, "load", &fleet.load);
        let unload = self.sampler(id, "unload", &fleet.unload);
        if self.quantity(id, "room", fleet.room, Dimension::Length) <= 0.0 {
            self.error(at("room"), "This must be more than 0");
        }
        // Checked in any case, as for an object that is turned off.
        let lasts = self.quantity(id, "lasts", fleet.lasts, Dimension::Time);
        let charge = self.quantity(id, "charge", fleet.charge, Dimension::Time);
        let has_battery = fleet.energy == Energy::Battery;
        if has_battery && lasts <= 0.0 {
            self.error(at("lasts"), "This must be more than 0");
        }
        if !(0.0..=100.0).contains(&fleet.charge_below) {
            self.error(at("chargeBelow"), "A share is a percentage from 0 to 100");
        }
        if let Some(count) = fleet.chargers {
            self.at_least_one(id, "chargers", count);
        }
        let Some(plan) = self.fleets.get(id) else {
            if !self.layout.blocks.contains_key(id) {
                self.error(at("drives"), "This Fleet has no place on the floor");
            }
            return Kind::PassThrough;
        };
        Kind::Fleet(program::Fleet {
            pool,
            speed,
            load,
            unload,
            next: match fleet.next {
                NextCall::Oldest => program::NextCall::Oldest,
                NextCall::Nearest => program::NextCall::Nearest,
                NextCall::RushFirst => program::NextCall::RushFirst,
            },
            sends: match fleet.sends {
                Sends::Nearest => program::Sends::Nearest,
                Sends::LongestIdle => program::Sends::LongestIdle,
                Sends::LeastUsed => program::Sends::LeastUsed,
            },
            goes_home: fleet.when_free == WhenFree::GoBack,
            battery: has_battery.then(|| Battery {
                lasts: SimTime::from_seconds(lasts).unwrap_or(SimTime(u64::MAX)),
                charge,
                below: fleet.charge_below / 100.0,
                chargers: fleet.chargers,
            }),
            stops: plan.stops.iter().map(|p| (p.x, p.y)).collect(),
            distances: plan.distances.clone(),
            ways: plan.ways.clone(),
        })
    }

    /// The vehicles for a link, and their speed with a load. None if it needs
    /// none, or if its Fleet is turned off.
    pub(crate) fn ride(
        &mut self,
        id: &str,
        connection: &Connection,
        blocks: &BTreeMap<&str, u32>,
    ) -> Option<(Ride, f64)> {
        let named = connection.moved_by.as_deref()?;
        let at = At {
            element: id,
            setting: "movedBy",
        };
        let block = self.other(at, Some(named), "fleet", "Fleet")?;
        let Settings::Fleet(fleet) = &block.settings else {
            unreachable!("checked above")
        };
        // Problems of the Fleet itself are said there.
        let speed = fleet.loaded_speed.in_base_units();
        let is_fine = speed > 0.0 && fleet.loaded_speed.unit.dimension() == Dimension::Speed;
        let plan = self.fleets.get(named).filter(|_| !block.off && is_fine)?;
        let Some(&(pick_up, put_down)) = plan.rides.get(id) else {
            let ends = [&connection.from, &connection.to];
            if ends.iter().all(|end| self.specs.contains_key(end.as_str())) {
                let message = "Vehicles cannot find it, because an object at one end has no place on the floor";
                self.error(at, message);
            }
            return None;
        };
        let layout = self.layout.connections.get(id);
        let on_paths = layout.is_some_and(|it| it.line == Line::Paths);
        if plan.ways.is_some() && !on_paths {
            let message = "Vehicles do not keep apart on this link, because it does not follow the paths. Choose that at the link, under Line";
            let mut problem = Diagnostic::warning(id, message.to_owned());
            problem.setting = Some("line".to_owned());
            self.diagnostics.push(problem);
        }
        let ride = Ride {
            fleet: blocks[named],
            pick_up,
            put_down,
            on_paths,
        };
        Some((ride, speed))
    }

    /// Vehicles that serve no link are probably forgotten. And a line that forms
    /// where only the first one can call a vehicle is easy to miss.
    pub(crate) fn check_fleets(&mut self, program: &Program) {
        for link in program.links.iter().filter(|link| link.ride.is_some()) {
            let calls_one = match &program.blocks[link.from as usize].kind {
                Kind::PassThrough => true,
                Kind::Step { step, .. } => !matches!(step, Step::Retrieve(_)),
                _ => false,
            };
            if calls_one {
                let message = "Only one entity at a time can call a vehicle here, and the others wait behind it. A Queue before this link lets all of them call";
                let mut problem = Diagnostic::warning(&link.id, message.to_owned());
                problem.setting = Some("movedBy".to_owned());
                self.diagnostics.push(problem);
            }
        }
        for (i, block) in (0..).zip(&program.blocks) {
            let serves = |link: &program::Link| link.ride.is_some_and(|ride| ride.fleet == i);
            if matches!(block.kind, Kind::Fleet(_)) && !program.links.iter().any(serves) {
                let name = &self.model.blocks[&block.id].name;
                let message =
                    format!("{name} has nothing to carry. Choose it at a link, under Moved by");
                self.diagnostics
                    .push(Diagnostic::warning(&block.id, message));
            }
        }
    }
}
