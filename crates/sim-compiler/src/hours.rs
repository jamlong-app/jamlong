//! Schedules, downtime, and what makes a Service more than a line with workers.

use crate::clock_time::parse_clock_time;
use crate::{At, Compiler};
use sim_core::program::{self, Kind, Program, Rules, Sampler, Stops};
use sim_core::time::SimTime;
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{
    self, AtStop, Counts, Interrupts, QueueOrder, ResourcePool, Schedule, Service, Settings,
    SetupWhen,
};
use sim_schema::units::Dimension;
use std::collections::{BTreeMap, BTreeSet};

const DAY: u64 = 24 * 3600 * 1_000_000_000;
/// More than any real place has, and small enough for exact numbers.
const MOST: f64 = 1e6;

fn at_stop(choice: AtStop) -> program::AtStop {
    match choice {
        AtStop::Finish => program::AtStop::Finish,
        AtStop::GoOn => program::AtStop::Resume,
        AtStop::Again => program::AtStop::Restart,
    }
}

impl Compiler<'_> {
    /// The Schedule that a block follows. None if that is turned off.
    pub(crate) fn follows(
        &mut self,
        id: &str,
        named: Option<&str>,
        whole: bool,
        blocks: &BTreeMap<&str, u32>,
    ) -> Option<u32> {
        let at = At {
            element: id,
            setting: "schedule",
        };
        let block = self.other(at, Some(named?), "schedule", "Schedule")?;
        if let Settings::Schedule(schedule) = &block.settings
            && whole
            && schedule.times.iter().any(|t| t.level.fract() != 0.0)
        {
            let name = &block.name;
            self.error(at, format!("This needs whole numbers in {name}"));
        }
        let position = blocks.get(named?).copied();
        position.filter(|_| !block.off)
    }

    /// The most workers that a pool ever has.
    pub(crate) fn most(&self, pool: &ResourcePool) -> u32 {
        let schedule = pool.schedule.as_ref();
        let block = schedule.and_then(|id| self.model.blocks.get(id));
        match block.map(|b| (&b.settings, b.off)) {
            Some((Settings::Schedule(schedule), false)) => {
                let levels = schedule.times.iter().map(|t| t.level);
                levels.fold(0.0, f64::max) as u32
            }
            _ => pool.size,
        }
    }

    /// The times of day as times since the start, for the whole run.
    pub(crate) fn times(&mut self, id: &str, schedule: &Schedule) -> Vec<(SimTime, f64)> {
        let at = At {
            element: id,
            setting: "times",
        };
        let mut day: BTreeMap<u64, f64> = BTreeMap::new();
        for time in &schedule.times {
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
        let Some((_, &last)) = day.last_key_value() else {
            if schedule.times.is_empty() {
                self.error(at, "Add a time and a number");
            }
            return vec![(SimTime(0), 0.0)];
        };
        let (start, length) = self.run;
        let begins = start.0 % DAY;
        let now = day.range(..=begins).next_back().map_or(last, |it| *it.1);
        let mut steps = vec![(SimTime(0), now)];
        let mut midnight = 0;
        while midnight < begins + length.0 {
            for (&time, &level) in &day {
                let time = midnight + time;
                if time > begins && time - begins < length.0 {
                    steps.push((SimTime(time - begins), level));
                }
            }
            midnight += DAY;
        }
        steps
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
            schedule: self.follows(id, schedule, true, blocks),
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
        if every == Sampler::Constant(0.0) {
            self.error(at("every"), "Time between stops must be more than 0");
        }
        let lasts = self.alone(id, "lasts", &downtime.lasts, Dimension::Time);
        if let Some(units) = downtime.units {
            self.at_least_one(id, "units", units);
        }
        let crew = downtime.pool.as_deref().and_then(|pool| {
            self.at_least_one(id, "crew", downtime.crew);
            Some((self.pool(id, pool, downtime.crew, pools)?, downtime.crew))
        });
        let Some(target) = downtime.stops.as_deref() else {
            self.error(at("stops"), "Choose the object that stops");
            return Kind::PassThrough;
        };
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
        let is_pool = matches!(stops, Stops::Pool(_));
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
        if downtime.counts == Counts::Working && is_pool {
            let message = "This works only for an object that orders go through";
            self.error(at("counts"), message);
        }
        if block.off {
            return Kind::PassThrough;
        }
        Kind::Downtime(program::Downtime {
            stops,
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

    /// A Schedule that nobody follows is probably forgotten.
    pub(crate) fn check_schedules(&mut self, program: &Program) {
        let blocks = program.blocks.iter().filter_map(|b| b.kind.schedule());
        let pools = program.pools.iter().filter_map(|p| p.schedule);
        let followed: BTreeSet<u32> = blocks.chain(pools).collect();
        for (i, block) in (0..).zip(&program.blocks) {
            if matches!(block.kind, Kind::Schedule(_)) && !followed.contains(&i) {
                let name = &self.model.blocks[&block.id].name;
                let message = format!(
                    "Nothing follows {name}. Choose it at a Source, Service, Resource pool or Gate"
                );
                let warning = Diagnostic::warning(&block.id, message);
                self.diagnostics.push(warning);
            }
        }
    }
}
