//! Statistics that a model asks for by name.

use super::{BlockReport, Entity, Handle, PoolReport, Simulation, Tally, seconds_between};
use crate::formula::{Known, raw};
use crate::program::{Asked, Measured, Program, Statistic};
use crate::random::{Stream, StreamKey};
use crate::time::SimTime;
use sim_stats::{CostReport, Levels, Observations, Overview, Sample};
use std::collections::BTreeMap;

/// What the numbers of a statistic are.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Shows {
    /// Seconds.
    Time,
    #[default]
    Number,
    /// From 0 to 1.
    Share,
    /// In the currency of the model.
    Money,
}

/// What a run found for one statistic of the program.
#[derive(Clone, Debug, PartialEq)]
pub struct StatisticReport {
    pub id: String,
    pub shows: Shows,
    /// Workers busy and the result of a formula are the average, and there is
    /// nothing else.
    pub found: Overview,
}

/// What an entity keeps for them.
#[derive(Clone, Debug, Default)]
pub(super) struct Marks {
    /// The block where it is, if anybody counts there.
    here: Option<u32>,
    work_began: SimTime,
    /// By statistic: when it came to the first place, or nothing once it has
    /// also come to the second one.
    began: BTreeMap<u32, Option<SimTime>>,
}

impl Marks {
    pub fn clear(&mut self) {
        self.here = None;
        self.began.clear();
    }
}

pub(super) struct Measures {
    /// In the order of the program.
    samples: Vec<Sample>,
    levels: Vec<Levels>,
    /// How many are there now, and how many came.
    counts: Vec<(u32, u64)>,
    /// For each block, the statistics that look at it, each with whether it
    /// looks at the second place.
    at: Vec<Vec<(u32, bool)>>,
    /// Those of whole visits to the model.
    in_model: Vec<u32>,
    /// Those of what each entity has cost.
    of_order: Vec<u32>,
    /// Some statistic looks into loads.
    between: bool,
}

impl Measures {
    /// Nothing if the program has none, so that others cost nothing.
    pub fn new(program: &Program) -> Option<Self> {
        if program.statistics.is_empty() {
            return None;
        }
        let mut at = vec![Vec::new(); program.blocks.len()];
        let (mut in_model, mut of_order) = (Vec::new(), Vec::new());
        let mut between = false;
        for (number, statistic) in (0..).zip(&program.statistics) {
            let mut look = |blocks: &[u32], second| {
                for &block in blocks {
                    at[block as usize].push((number, second));
                }
            };
            match &statistic.measured {
                Measured::InModel => in_model.push(number),
                Measured::CostOfEntity => of_order.push(number),
                Measured::Between { from, to } => {
                    between = true;
                    // If it is both, it ends before it begins.
                    look(to, true);
                    look(from, false);
                }
                Measured::Waiting(blocks) | Measured::Work(blocks) | Measured::There(blocks) => {
                    look(blocks, false);
                }
                Measured::Busy { .. }
                | Measured::Cost(_)
                | Measured::Formula(_)
                | Measured::Nothing => {}
            }
        }
        let count = program.statistics.len();
        Some(Self {
            samples: (program.statistics.iter())
                .map(|it| Sample::new(it.target))
                .collect(),
            levels: vec![Levels::default(); count],
            counts: vec![(0, 0); count],
            at,
            in_model,
            of_order,
            between,
        })
    }

    pub fn restart(&mut self, now: u64) {
        self.samples.iter_mut().for_each(Sample::restart);
        self.levels.iter_mut().for_each(|it| it.restart(now));
        for (there, came) in &mut self.counts {
            *came = u64::from(*there);
        }
    }

    /// The levels after an event. What is only there within one event is no
    /// number that anybody could see.
    pub fn settle(&mut self, now: u64) {
        for (level, &(there, _)) in self.levels.iter_mut().zip(&self.counts) {
            if level.value() != there {
                level.set(now, there);
            }
        }
    }
}

const fn is_of(statistic: &Statistic, entity: &Entity) -> bool {
    match statistic.of {
        Some(of) => entity.of == of,
        None => true,
    }
}

impl Simulation {
    /// An entity is at this block from now on, if it was not there before.
    #[inline]
    pub(super) fn comes(&mut self, block: u32, entity: Handle) {
        self.cost_comes(block, entity);
        if self.measures.is_some() {
            self.measure_coming(block, entity);
        }
    }

    #[inline(never)]
    fn measure_coming(&mut self, block: u32, entity: Handle) {
        let now = self.clock.now();
        if self.entities.extra(entity).marks.here == Some(block) {
            return;
        }
        self.measure_going(entity);
        let measures = self.measures.as_mut().expect("the caller looked");
        let found = *self.entities.get(entity);
        if measures.between && found.load {
            for inside in self.entities.extra(entity).contents.clone() {
                self.measure_passing(block, inside, now);
            }
        }
        self.measure_passing(block, entity, now);
        let measures = self.measures.as_mut().expect("the caller looked");
        for &(at, _) in &measures.at[block as usize] {
            let statistic = &self.program.statistics[at as usize];
            if matches!(statistic.measured, Measured::There(_)) && is_of(statistic, &found) {
                let (there, came) = &mut measures.counts[at as usize];
                *there += 1;
                *came += 1;
            }
        }
        self.entities.extra(entity).marks.here = Some(block);
    }

    /// Times between two places begin and end, also for what is in a load.
    fn measure_passing(&mut self, block: u32, entity: Handle, now: SimTime) {
        let measures = self.measures.as_mut().expect("the caller looked");
        let found = *self.entities.get(entity);
        for &(at, is_end) in &measures.at[block as usize] {
            let statistic = &self.program.statistics[at as usize];
            let is_between = matches!(statistic.measured, Measured::Between { .. });
            if !is_between || found.load || !is_of(statistic, &found) {
                continue;
            }
            let began = &mut self.entities.extra(entity).marks.began;
            if !is_end {
                began.entry(at).or_insert(Some(now));
            } else if let Some(time) = began.get_mut(&at).and_then(Option::take) {
                measures.samples[at as usize].add(seconds_between(time, now));
            }
        }
    }

    /// It is not at its block any more.
    #[inline]
    pub(super) fn goes(&mut self, entity: Handle) {
        self.cost_goes(entity);
        self.measure_going(entity);
    }

    fn measure_going(&mut self, entity: Handle) {
        let Some(measures) = &mut self.measures else {
            return;
        };
        let Some(block) = self.entities.extra(entity).marks.here.take() else {
            return;
        };
        let found = *self.entities.get(entity);
        for &(at, _) in &measures.at[block as usize] {
            let statistic = &self.program.statistics[at as usize];
            if matches!(statistic.measured, Measured::There(_)) && is_of(statistic, &found) {
                measures.counts[at as usize].0 -= 1;
            }
        }
    }

    #[inline]
    pub(super) fn measure_wait(&mut self, block: u32, entity: Handle, waited: f64) {
        let is_wait = |it: &Measured| matches!(it, Measured::Waiting(_));
        self.measure_time(block, entity, is_wait, waited);
    }

    /// It begins to work, or it is done.
    #[inline]
    pub(super) fn measure_work(&mut self, block: u32, entity: Handle, is_done: bool) {
        if self.measures.is_none() {
            return;
        }
        let now = self.clock.now();
        let marks = &mut self.entities.extra(entity).marks;
        if is_done {
            let time = seconds_between(marks.work_began, now);
            let is_work = |it: &Measured| matches!(it, Measured::Work(_));
            self.measure_time(block, entity, is_work, time);
        } else {
            marks.work_began = now;
        }
    }

    fn measure_time(
        &mut self,
        block: u32,
        entity: Handle,
        fits: impl Fn(&Measured) -> bool,
        time: f64,
    ) {
        let Some(measures) = &mut self.measures else {
            return;
        };
        let found = *self.entities.get(entity);
        for &(at, _) in &measures.at[block as usize] {
            let statistic = &self.program.statistics[at as usize];
            if fits(&statistic.measured) && is_of(statistic, &found) {
                measures.samples[at as usize].add(time);
            }
        }
    }

    /// It leaves the model at a Sink.
    pub(super) fn measure_end(&mut self, entity: Handle, time: f64) {
        let Some(measures) = &mut self.measures else {
            return;
        };
        let found = *self.entities.get(entity);
        for &at in &measures.in_model {
            if is_of(&self.program.statistics[at as usize], &found) {
                measures.samples[at as usize].add(time);
            }
        }
    }

    /// The same, with what it has cost.
    pub(super) fn measure_cost(&mut self, entity: Handle, cost: f64) {
        let Some(measures) = &mut self.measures else {
            return;
        };
        let found = *self.entities.get(entity);
        for &at in &measures.of_order {
            if is_of(&self.program.statistics[at as usize], &found) {
                measures.samples[at as usize].add(cost);
            }
        }
    }

    pub(super) fn statistic_reports(
        &self,
        blocks: &[BlockReport],
        pools: &[PoolReport],
        costs: Option<&CostReport>,
        tallies: &[&[Tally]],
    ) -> Vec<StatisticReport> {
        let Some(measures) = &self.measures else {
            return Vec::new();
        };
        let now = self.now().0;
        let all = &self.program.statistics;
        let mut found: Vec<Option<Overview>> = (all.iter().enumerate())
            .map(|(at, statistic)| {
                Some(match &statistic.measured {
                    Measured::InModel
                    | Measured::Between { .. }
                    | Measured::Waiting(_)
                    | Measured::Work(_)
                    | Measured::CostOfEntity => measures.samples[at].overview(),
                    Measured::Cost(rows) => Overview {
                        average: costs.map(|costs| {
                            let rows = rows.iter().map(|&row| &costs.rows[row as usize]);
                            rows.map(|row| row.parts.total()).sum()
                        }),
                        ..Overview::default()
                    },
                    Measured::There(_) => {
                        let came = measures.counts[at].1;
                        measures.levels[at].overview(now, came, statistic.target)
                    }
                    Measured::Busy {
                        blocks: at,
                        pools: of,
                    } => Overview {
                        average: busy(blocks, pools, at, of),
                        ..Overview::default()
                    },
                    Measured::Formula(_) => return None,
                    Measured::Nothing => Overview::default(),
                })
            })
            .collect();
        // Those that use others come after them. The compiler refuses circles.
        let counted = self.counted(tallies);
        for _ in 0..all.len() {
            let mut is_done = true;
            for (at, statistic) in all.iter().enumerate() {
                let Measured::Formula(terms) = &statistic.measured else {
                    continue;
                };
                if found[at].is_some() {
                    continue;
                }
                let ask = |what: Asked, of: u32| -> Option<Option<f64>> {
                    let overview = match (of as usize).checked_sub(all.len()) {
                        Some(tally) => counted[tally],
                        None => found[of as usize]?,
                    };
                    Some(asked(what, &overview))
                };
                let mut waits = false;
                let known = Known {
                    variables: &self.variables,
                    tables: &self.program.words.tables,
                    texts: &self.program.words.texts,
                    ..Known::default()
                };
                let ready: Option<Vec<_>> = (terms.iter())
                    .map(|term| match *term {
                        crate::program::Term::Ask(what, of) => match ask(what, of) {
                            Some(Some(value)) => Some(crate::program::Term::Number(value)),
                            Some(None) => None,
                            None => {
                                waits = true;
                                None
                            }
                        },
                        other => Some(other),
                    })
                    .collect();
                if waits {
                    is_done = false;
                    continue;
                }
                // Nothing in it depends on chance.
                let mut stream = Stream::new(StreamKey {
                    seed: 0,
                    replication: 0,
                    element: "",
                    purpose: "",
                });
                let value = ready.and_then(|terms| raw(&terms, known, &mut stream).ok());
                found[at] = Some(Overview {
                    average: value.filter(|it| it.is_finite()),
                    ..Overview::default()
                });
            }
            if is_done {
                break;
            }
        }
        (all.iter().zip(found))
            .map(|(statistic, found)| StatisticReport {
                id: statistic.id.clone(),
                shows: match statistic.measured {
                    Measured::Busy { .. } => Shows::Share,
                    _ => statistic.shows,
                },
                found: found.unwrap_or_default(),
            })
            .collect()
    }

    /// What logic counted under the names that formulas use, at all places
    /// together.
    fn counted(&self, tallies: &[&[Tally]]) -> Vec<Overview> {
        (self.program.asked_names.iter())
            .map(|name| {
                let mut same = tallies
                    .iter()
                    .copied()
                    .flatten()
                    .filter(|it| it.name == *name);
                let mut all = Observations::default();
                let mut count = 0;
                for tally in &mut same {
                    count += tally.count;
                    all.merge(&tally.values);
                }
                Overview {
                    count,
                    average: all.mean(),
                    smallest: all.min(),
                    largest: all.max(),
                    ..Overview::default()
                }
            })
            .collect()
    }
}

fn asked(what: Asked, of: &Overview) -> Option<f64> {
    match what {
        Asked::Average | Asked::Total => of.average,
        Asked::Smallest => of.smallest,
        Asked::Largest => of.largest,
        Asked::Orders => Some(of.count as f64),
        Asked::Within => of.within,
    }
}

/// The share of the time of all these workers that they work.
fn busy(blocks: &[BlockReport], pools: &[PoolReport], at: &[u32], of: &[u32]) -> Option<f64> {
    let own = at.iter().filter_map(|&at| {
        let block = &blocks[at as usize];
        Some((block.working, block.workers?))
    });
    let shared = (of.iter()).map(|&of| (pools[of as usize].in_use, pools[of as usize].size));
    let (used, there) = own
        .chain(shared)
        .fold((0.0, 0.0), |all, it| (all.0 + it.0, all.1 + it.1));
    (there > 0.0).then(|| (used / there).min(1.0))
}
