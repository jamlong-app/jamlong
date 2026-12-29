//! Schedules, downtime, and what makes a Service more than a line with workers.

use crate::clock_time::{date_number, parse_clock_time};
use crate::data::MONDAY;
use crate::{At, Compiler};
use sim_core::program::{self, Kind, Program, Rules, Stops};
use sim_core::time::SimTime;
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{
    self, AtStop, Block, Counts, Interrupts, ModelDocument, QueueOrder, ResourcePool, Schedule,
    ScheduleTime, Service, Settings, SetupWhen,
};
use sim_schema::units::Dimension;
use std::collections::{BTreeMap, BTreeSet};

const DAY: u64 = 24 * 3600 * 1_000_000_000;
/// More than any real place has, and small enough for exact numbers.
const MOST: f64 = 1e6;

/// What a block takes from a schedule.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Follows {
    /// How many orders come in an hour.
    Rate,
    Hours,
    /// Which come in whole numbers.
    Workers,
}

fn at_stop(choice: AtStop) -> program::AtStop {
    match choice {
        AtStop::Finish => program::AtStop::Finish,
        AtStop::GoOn => program::AtStop::Resume,
        AtStop::Again => program::AtStop::Restart,
    }
}

impl Compiler<'_> {
    /// The schedule or the arrival rate that a block follows.
    pub(crate) fn follows(
        &mut self,
        id: &str,
        named: Option<&str>,
        what: Follows,
        blocks: &BTreeMap<&str, u32>,
    ) -> Option<u32> {
        let at = At {
            element: id,
            setting: "schedule",
        };
        let (list, name) = match what {
            Follows::Rate => (&self.model.arrival_rates, "arrival rate"),
            Follows::Hours | Follows::Workers => (&self.model.schedules, "schedule"),
        };
        let Some(schedule) = list.get(named?) else {
            self.error(at, format!("The {name} that it follows no longer exists"));
            return None;
        };
        if what == Follows::Workers && schedule.times().any(|t| t.level.fract() != 0.0) {
            let name = &schedule.name;
            self.error(at, format!("This needs whole numbers in {name}"));
        }
        blocks.get(named?).copied()
    }

    /// The most workers that a pool ever has.
    pub(crate) fn most(&self, pool: &ResourcePool) -> u32 {
        let schedule = pool.schedule.as_ref();
        match schedule.and_then(|id| self.model.schedules.get(id)) {
            Some(schedule) => {
                let levels = schedule.times().map(|t| t.level);
                levels.fold(0.0, f64::max) as u32
            }
            None => pool.size,
        }
    }

    /// The numbers of a schedule through the whole run, as times since its start.
    pub(crate) fn times(&mut self, id: &str, schedule: &Schedule) -> Vec<(SimTime, f64)> {
        let mut week: [Option<usize>; 7] = [None; 7];
        let mut single: BTreeMap<i64, usize> = BTreeMap::new();
        // The hours of each group of days. Empty means that they are free.
        let mut all: Vec<BTreeMap<u64, f64>> = Vec::new();
        if schedule.hours.is_empty() && schedule.singles.is_empty() {
            let at = At {
                element: id,
                setting: "hours",
            };
            self.error(at, "Add a time and a number");
        }
        for group in &schedule.hours {
            let at = At {
                element: id,
                setting: "hours",
            };
            if group.days.is_empty() {
                self.error(at, "Choose a day for these hours, or remove them");
            }
            if group.times.is_empty() {
                self.error(at, "Add a time and a number");
            }
            for &day in &group.days {
                if week[day as usize].replace(all.len()).is_some() {
                    self.error(at, "A day of the week has its hours twice");
                }
            }
            all.push(self.day(at, &group.times));
        }
        for group in &schedule.singles {
            let at = At {
                element: id,
                setting: "singles",
            };
            if group.dates.is_empty() {
                self.error(at, "Enter a date, or remove this day");
            }
            for date in &group.dates {
                match date_number(date) {
                    Some(day) => {
                        if single.insert(day, all.len()).is_some() {
                            self.error(at, format!("{date} is there twice"));
                        }
                    }
                    None => {
                        let message = format!("\"{date}\" is not a date. Write it like 2026-12-25");
                        self.error(at, message);
                    }
                }
            }
            all.push(self.day(at, &group.times));
        }
        let on = |day: i64| {
            let usual = week[(day + 3).rem_euclid(7) as usize];
            let hours = &all[single.get(&day).copied().or(usual)?];
            (!hours.is_empty()).then_some(hours)
        };
        let (start, length) = self.run;
        let date = self.model.run.date.as_deref();
        let first = date.and_then(date_number).unwrap_or(MONDAY);
        // The start can be the end of the first day.
        let first = first + (start.0 / DAY) as i64;
        let begins = start.0 % DAY;
        let mut before = on(first - 1);
        let mut steps = vec![(
            SimTime(0),
            before
                .and_then(BTreeMap::last_key_value)
                .map_or(0.0, |it| *it.1),
        )];
        let mut midnight = 0;
        for day in first.. {
            if midnight >= begins + length.0 {
                break;
            }
            let hours = on(day);
            // Work of the evening before goes on until its day would begin.
            let ends = match (hours, before) {
                (None, Some(before)) => before.first_key_value().map(|it| (*it.0, 0.0)),
                _ => None,
            };
            let own = hours
                .into_iter()
                .flatten()
                .map(|(&time, &level)| (time, level));
            for (time, level) in own.chain(ends) {
                let time = midnight + time;
                if time <= begins {
                    steps[0].1 = level;
                } else if time - begins < length.0 {
                    steps.push((SimTime(time - begins), level));
                }
            }
            before = hours;
            midnight += DAY;
        }
        steps
    }

    /// The numbers of one day, by its time.
    fn day(&mut self, at: At, times: &[ScheduleTime]) -> BTreeMap<u64, f64> {
        let mut day = BTreeMap::new();
        for time in times {
            let Some(from) = parse_clock_time(&time.from) else {
                let text = &time.from;
                self.error(
                    at,
                    format!("\"{text}\" is not a time of day. Write it like 08:00"),
                );
                continue;
            };
            if !(0.0..=MOST).contains(&time.level) {
                self.error(at, "A number must be 0 or more, and at most 1,000,000");
            }
            if day.insert(from.0 % DAY, time.level).is_some() {
                self.error(at, format!("{} is there twice", time.from));
            }
        }
        day
    }

    pub(crate) fn rules(
        &mut self,
        id: &str,
        service: &Service,
        blocks: &BTreeMap<&str, u32>,
    ) -> Rules {
        let has_order = !matches!(
            service.order,
            QueueOrder::FirstCome | QueueOrder::NewestFirst
        );
        let schedule = service.schedule.as_deref();
        // With a pool, the schedule belongs to the pool.
        let schedule = schedule.filter(|_| service.pool.is_none());
        Rules {
            changeover: service.setup_when == SetupWhen::TypeChanges,
            interrupts: match service.interrupts {
                _ if !has_order => None,
                Interrupts::Never => None,
                Interrupts::GoOn => Some(program::AtStop::Resume),
                Interrupts::Again => Some(program::AtStop::Restart),
            },
            schedule: self.follows(id, schedule, Follows::Workers, blocks),
            at_end: at_stop(service.at_end),
        }
    }

    pub(crate) fn downtime(
        &mut self,
        id: &str,
        downtime: &model::Downtime,
        pools: &BTreeMap<&str, u32>,
        blocks: &BTreeMap<&str, u32>,
    ) -> Kind {
        let at = |setting| At {
            element: id,
            setting,
        };
        let every = self.alone(id, "every", &downtime.every, Dimension::Time);
        let message = "Time between stops must be more than 0";
        self.above_0(id, "every", &downtime.every, message);
        let lasts = self.alone(id, "lasts", &downtime.lasts, Dimension::Time);
        if let Some(units) = downtime.units {
            self.at_least_one(id, "units", units);
        }
        let crew = downtime.pool.as_deref().and_then(|pool| {
            self.at_least_one(id, "crew", downtime.crew);
            Some((self.pool(id, pool, downtime.crew, pools)?, downtime.crew))
        });
        if downtime.stops.is_none() {
            self.error(at("stops"), "Choose the object that stops");
            return Kind::PassThrough;
        }
        let targets = self.members(id, "stops", downtime.stops.as_deref());
        let mut all = Vec::new();
        for target in targets.iter().copied().flatten() {
            let Some(block) = self.model.blocks.get(target) else {
                self.error(at("stops"), "The object that it stops no longer exists");
                return Kind::PassThrough;
            };
            let stops = match &block.settings {
                Settings::ResourcePool(_) => Stops::Pool(pools[target]),
                Settings::Service(_) | Settings::Delay(_) | Settings::Assemble(_) => {
                    Stops::Block(blocks[target])
                }
                _ => {
                    let message = "Only a Service, Delay, Assemble or Resource pool can stop";
                    self.error(at("stops"), message);
                    return Kind::PassThrough;
                }
            };
            let has_count = match &block.settings {
                Settings::Service(service) => service.pool.is_none(),
                Settings::Delay(delay) => delay.at_once.is_some(),
                _ => true,
            };
            if downtime.units.is_some() && !has_count {
                let name = &block.name;
                let message = format!("{name} has no fixed number of its own, so leave this empty");
                self.error(at("units"), message);
            }
            if !block.off {
                all.push(stops);
            }
        }
        let is_pool = all.iter().all(|it| matches!(it, Stops::Pool(_)));
        if downtime.counts == Counts::Working && !all.is_empty() && (is_pool || targets.len() > 1) {
            let message = if is_pool {
                "This works only for an object that entities go through"
            } else {
                "This works only for one object, and not for a group"
            };
            self.error(at("counts"), message);
        }
        let Some((&stops, others)) = all.split_first() else {
            return Kind::PassThrough;
        };
        let first = self.also_stops.len() as u32;
        self.also_stops.extend(others);
        Kind::Downtime(program::Downtime {
            stops,
            also: (first, self.also_stops.len() as u32),
            units: downtime.units,
            every,
            lasts,
            while_working: downtime.counts == Counts::Working,
            at_stop: if is_pool {
                program::AtStop::Finish
            } else {
                at_stop(downtime.work)
            },
            crew,
        })
    }

    /// A schedule that nobody follows is probably forgotten, and so is a rate
    /// with which nobody ever arrives.
    pub(crate) fn check_schedules(&mut self, program: &Program) {
        let blocks = program.blocks.iter().filter_map(|b| b.kind.schedule());
        let pools = program.pools.iter().filter_map(|p| p.schedule);
        let followed: BTreeSet<u32> = blocks.chain(pools).collect();
        for (i, block) in (0..).zip(&program.blocks) {
            let Kind::Schedule(steps) = &block.kind else {
                continue;
            };
            let name = &self.model.blocks[&block.id].name;
            let is_rate = self.model.arrival_rates.contains_key(&block.id);
            let message = if !followed.contains(&i) {
                let place = if is_rate {
                    "a Source"
                } else {
                    "a Service, Resource pool or Gate"
                };
                format!("Nothing follows {name}. Choose it at {place}")
            } else if is_rate && steps.iter().all(|it| it.1 == 0.0) {
                format!("No entities arrive during the run at the rate {name}")
            } else {
                continue;
            };
            let warning = Diagnostic::warning(&block.id, message);
            self.diagnostics.push(warning);
        }
    }
}

/// The same model with its schedules and arrival rates as blocks.
pub fn among_blocks(model: &ModelDocument) -> Result<ModelDocument, Diagnostic> {
    let mut with = model.clone();
    for (id, schedule) in model.schedules.iter().chain(&model.arrival_rates) {
        let block = Block {
            name: schedule.name.clone(),
            notes: String::new(),
            off: false,
            settings: Settings::Schedule(schedule.clone()),
            logic: None,
            costs: None,
        };
        if with.blocks.insert(id.clone(), block).is_some() {
            let message = format!("Something else has the same ID as {}", schedule.name);
            return Err(Diagnostic::error(Some(id), None, message));
        }
    }
    Ok(with)
}
