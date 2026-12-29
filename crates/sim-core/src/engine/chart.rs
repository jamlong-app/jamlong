//! The states that entities of a type can be in, and how they go from one to
//! the next.
//!
//! An entity takes one arrow at a time. Before anything else happens, all that
//! follows from it at the same moment happens too: first arrows whose test has
//! become true, and then the messages that it got, in order.

use super::logic::Logic;
use super::{Handle, RunKey, Simulation, What, duration, seconds_between};
use crate::clock::Event;
use crate::program::{Flow, Hook, Op, Sampler, State, When};
use crate::queue::EventHandle;
use crate::random::{Stream, StreamKey};
use crate::time::SimTime;
use sim_stats::{Level, Observations};
use std::collections::VecDeque;
use std::rc::Rc;

/// Kinds of events from here on are about the state that is their element. What
/// is above says which of its arrows.
pub(super) const ARROWS: u32 = 64;

/// Arrows that one entity takes at a moment before it counts as endless.
const MOST_ARROWS: u32 = 1000;

pub(super) struct Charts {
    /// Those of the program, which everything here can read while it changes
    /// the simulation.
    all: Rc<Vec<State>>,
    /// By slot of the entity.
    places: Vec<Place>,
    /// For each state and arrow, if it needs one.
    streams: Vec<Vec<Option<Stream>>>,
    stats: Vec<StateStats>,
    /// For each type, what its states use.
    pub logic: Vec<Option<Box<Logic>>>,
    /// For each state, whether an arrow of it asks for something that can change
    /// while nothing happens to the entity.
    wakes: Vec<bool>,
    /// What the entity whose logic ran last has heard, but not answered yet.
    told: VecDeque<News>,
    /// Whether its logic changed something of it.
    pub changed: bool,
    /// Whether that was in the logic of a state, so it may stand in a line.
    moved: bool,
    in_state: bool,
}

/// What opens an arrow once.
#[derive(Clone, Copy, PartialEq, Eq)]
enum News {
    Message(u32),
    /// An agent is where it was going.
    Arrived,
}

/// Where an entity is among the states of its type.
#[derive(Default)]
struct Place {
    /// From the outermost to the innermost, and since when. Empty if its type
    /// has no states.
    path: Vec<(u32, SimTime)>,
    timers: Vec<Timer>,
    /// For states with others inside: the last of those in which it was.
    last: Vec<(u32, u32)>,
}

#[derive(Clone, Copy)]
struct Timer {
    state: u32,
    arrow: u32,
    /// Absent as long as the chance is 0.
    event: Option<EventHandle>,
    due: SimTime,
    /// Times an hour, or nothing if it goes after a time.
    hourly: Option<f64>,
}

#[derive(Clone, Default)]
struct StateStats {
    inside: Level,
    entered: u64,
    /// How many were in it when they left at a Sink.
    ended: u64,
    time: Observations,
    /// How often each of its arrows was taken.
    taken: Vec<u64>,
}

/// Results of one state. One with others inside counts all that are in them.
#[derive(Clone, Debug, PartialEq)]
pub struct StateReport {
    pub id: String,
    /// The type that has it.
    pub of: String,
    pub entered: u64,
    /// How many were in it when they left at a Sink.
    pub ended: u64,
    /// Average and largest number.
    pub inside: (f64, u32),
    /// How many are in it at the end.
    pub last: u32,
    /// Seconds of each stay.
    pub time: Observations,
}

impl Charts {
    fn place(&self, entity: Handle) -> Option<&Place> {
        self.places.get(entity as u32 as usize)
    }

    fn place_mut(&mut self, entity: Handle) -> &mut Place {
        let slot = entity as u32 as usize;
        if self.places.len() <= slot {
            self.places.resize_with(slot + 1, Place::default);
        }
        &mut self.places[slot]
    }

    /// The states that an entity is in, the innermost last.
    pub fn states(&self, entity: Handle) -> impl DoubleEndedIterator<Item = u32> {
        let path = self.place(entity).map_or(&[][..], |it| &it.path);
        path.iter().map(|it| it.0)
    }

    /// The names of those states, by their position in the words.
    pub fn names(&self, entity: Handle) -> impl DoubleEndedIterator<Item = u32> {
        self.states(entity).map(|it| self.all[it as usize].name)
    }

    pub fn restart_statistics(&mut self, now: u64) {
        for stats in &mut self.stats {
            stats.inside.restart(now);
            (stats.entered, stats.ended) = (0, 0);
            stats.time = Observations::default();
            stats.taken.fill(0);
        }
        for logic in self.logic.iter_mut().flatten() {
            logic.restart_statistics();
        }
    }
}

impl Simulation {
    /// Needs the logic of the types.
    pub(super) fn set_up_charts(&mut self, key: RunKey, logic: Vec<Option<Box<Logic>>>) {
        if self.program.states.is_empty() {
            return;
        }
        let all = Rc::new(self.program.states.clone());
        let streams = |state: &State| {
            let arrows = (0..).zip(&state.arrows);
            let stream = arrows.map(|(i, arrow)| {
                let is_random = matches!(arrow.when, When::After(_) | When::Chance(_));
                is_random.then(|| {
                    Stream::new(StreamKey {
                        seed: key.seed,
                        replication: key.replication,
                        element: &state.id,
                        purpose: &format!("arrow {i}"),
                    })
                })
            });
            stream.collect()
        };
        self.charts = Some(Box::new(Charts {
            places: Vec::new(),
            streams: all.iter().map(streams).collect(),
            stats: (all.iter())
                .map(|state| StateStats {
                    taken: vec![0; state.arrows.len()],
                    ..StateStats::default()
                })
                .collect(),
            logic,
            wakes: all.iter().map(wakes).collect(),
            told: VecDeque::new(),
            changed: false,
            moved: false,
            in_state: false,
            all,
        }));
    }

    /// The element of the first state, after all blocks and links.
    pub(super) fn first_state(&self) -> u32 {
        (self.blocks.len() + self.links.len()) as u32
    }

    /// A new entity comes into the first state of its type.
    #[inline]
    pub(super) fn begin_chart(&mut self, entity: Handle) {
        if self.charts.is_some() {
            let of = self.entities.get(entity).of;
            let start = self.program.types.get(of as usize).and_then(|it| it.start);
            self.begin_chart_in(entity, start);
        }
    }

    /// The same for a state that somebody chose.
    pub(super) fn begin_chart_in(&mut self, entity: Handle, start: Option<u32>) {
        if self.charts.is_none() {
            return;
        }
        let charts = self.charts.as_mut().expect("the caller looked");
        let place = charts.place_mut(entity);
        debug_assert!(place.path.is_empty() && place.timers.is_empty());
        place.last.clear();
        let Some(start) = start else {
            charts.told.clear();
            return;
        };
        let all = Rc::clone(&charts.all);
        self.enter_state(&all, entity, start, false);
        self.follow(&all, entity);
    }

    /// The copy is in the same states, and they last as long as those of the
    /// first one. Only chance decides anew.
    pub(super) fn copy_chart(&mut self, from: Handle, to: Handle) {
        let now = self.clock.now();
        let first_state = self.first_state();
        let Some(charts) = &mut self.charts else {
            return;
        };
        let Some(first) = charts.place(from) else {
            return;
        };
        let path: Vec<_> = first.path.iter().map(|&(state, _)| (state, now)).collect();
        let (mut timers, last) = (first.timers.clone(), first.last.clone());
        for &(state, _) in &path {
            let stats = &mut charts.stats[state as usize];
            stats.entered += 1;
            stats.inside.set(now.0, stats.inside.value() + 1);
        }
        for timer in timers.iter_mut().filter(|it| it.event.is_some()) {
            if let Some(hourly) = timer.hourly {
                let stream = charts.streams[timer.state as usize][timer.arrow as usize].as_mut();
                let seconds = stream.expect("it has one").exponential(3600.0 / hourly);
                timer.due = SimTime(now.0.saturating_add(duration(seconds).0));
            }
            let event = Event {
                element: first_state + timer.state,
                kind: ARROWS + timer.arrow,
                entity: to,
            };
            let delay = SimTime(timer.due.0 - now.0);
            timer.event = Some(self.clock.schedule(delay, 0, event));
        }
        *charts.place_mut(to) = Place { path, timers, last };
    }

    /// Notes in which states an entity is when it leaves at a Sink.
    #[inline]
    pub(super) fn note_end(&mut self, entity: Handle) {
        if let Some(charts) = &mut self.charts {
            let states: Vec<_> = charts.states(entity).collect();
            for state in states {
                charts.stats[state as usize].ended += 1;
            }
        }
    }

    /// The entity is about to go, so nothing happens to it any more.
    #[inline]
    pub(super) fn end_chart(&mut self, entity: Handle) {
        if self.charts.is_some() {
            self.close_states(entity, 0);
        }
    }

    /// Takes an entity out of its states, but not out of the `keep` outermost.
    fn close_states(&mut self, entity: Handle, keep: usize) {
        let now = self.clock.now();
        let charts = self.charts.as_mut().expect("the caller looked");
        let Some(place) = charts.places.get_mut(entity as u32 as usize) else {
            return;
        };
        while place.path.len() > keep {
            let (state, since) = place.path.pop().expect("it is long enough");
            if let Some(agents) = &mut self.agents {
                agents.count_state(entity, state, false);
            }
            let stats = &mut charts.stats[state as usize];
            stats.inside.set(now.0, stats.inside.value() - 1);
            stats.time.add(seconds_between(since, now));
            let clock = &mut self.clock;
            place.timers.retain(|timer| {
                let is_other = timer.state != state;
                if let (false, Some(event)) = (is_other, timer.event) {
                    clock.cancel(event);
                }
                is_other
            });
        }
    }

    /// Logic sends the entity a message, which counts once the logic is done.
    pub(super) fn tell(&mut self, message: u32) {
        if let Some(charts) = &mut self.charts {
            charts.told.push_back(News::Message(message));
        }
    }

    /// Somebody else sent the entity a message.
    pub(super) fn hears(&mut self, entity: Handle, message: u32) {
        self.tell(message);
        self.after_logic(entity);
    }

    pub(super) fn hears_that_it_is_there(&mut self, entity: Handle) {
        if let Some(charts) = &mut self.charts {
            charts.told.push_back(News::Arrived);
            self.after_logic(entity);
        }
    }

    /// What an agent sees may be different now, so its arrows look again.
    pub(super) fn look_again(&mut self, entity: Handle) {
        if let Some(charts) = &mut self.charts
            && charts.states(entity).any(|it| charts.wakes[it as usize])
        {
            charts.changed = true;
            self.after_logic(entity);
        }
    }

    /// Something of the entity has a new value.
    #[inline]
    pub(super) fn note_change(&mut self) {
        if let Some(charts) = &mut self.charts {
            charts.changed = true;
            charts.moved |= charts.in_state;
        }
    }

    /// Lets an entity take the arrows that its logic has opened.
    #[inline]
    pub(super) fn after_logic(&mut self, entity: Handle) {
        let Some(charts) = &mut self.charts else {
            return;
        };
        if !charts.changed && charts.told.is_empty() {
            return;
        }
        if charts.states(entity).next().is_none() {
            charts.changed = false;
            charts.told.clear();
            return;
        }
        let all = Rc::clone(&charts.all);
        self.follow(&all, entity);
    }

    /// The time of an arrow has come.
    pub(super) fn arrow_due(&mut self, state: u32, arrow: u32, entity: Handle) {
        let charts = self.charts.as_mut().expect("it planned this");
        let all = Rc::clone(&charts.all);
        let timers = &mut charts.place_mut(entity).timers;
        let at = (timers.iter()).position(|it| (it.state, it.arrow) == (state, arrow));
        timers.swap_remove(at.expect("it is cancelled when the entity goes on"));
        if self.may_go(&all, entity, state, arrow) {
            self.take_arrow(&all, entity, state, arrow);
        } else if self.failed.is_none() {
            self.start_timer(&all, entity, state, arrow);
        }
        self.follow(&all, entity);
    }

    fn may_go(&mut self, all: &[State], entity: Handle, state: u32, arrow: u32) -> bool {
        let test = &all[state as usize].arrows[arrow as usize].test;
        let Some(test) = test else {
            return true;
        };
        self.run_in_state(state, test, entity)
            .is_some_and(|it| it != 0.0)
    }

    /// Takes arrows until none can go.
    fn follow(&mut self, all: &[State], entity: Handle) {
        let mut taken = 0;
        while self.failed.is_none() {
            let charts = self.charts.as_mut().expect("the caller looked");
            if std::mem::take(&mut charts.changed) {
                self.renew_chances(all, entity);
            }
            let mut open = self.open_arrow(all, entity, None);
            while open.is_none() {
                let charts = self.charts.as_mut().expect("the caller looked");
                let Some(news) = charts.told.pop_front() else {
                    break;
                };
                open = self.open_arrow(all, entity, Some(news));
            }
            let Some((state, arrow)) = open else {
                break;
            };
            taken += 1;
            if taken > MOST_ARROWS {
                self.fail(
                    self.first_state() + state,
                    None,
                    format!(
                        "An order went from state to state {MOST_ARROWS} times at the same \
                         moment. Look for arrows that lead round in a circle"
                    ),
                );
                break;
            }
            self.take_arrow(all, entity, state, arrow);
        }
        let charts = self.charts.as_mut().expect("the caller looked");
        charts.told.clear();
        charts.changed = false;
        if std::mem::take(&mut charts.moved) {
            self.find_new_places(entity);
        }
    }

    /// The first arrow that some news open, or without any a test alone. Those
    /// of the innermost state come first.
    fn open_arrow(
        &mut self,
        all: &[State],
        entity: Handle,
        news: Option<News>,
    ) -> Option<(u32, u32)> {
        let charts = self.charts.as_ref()?;
        let states: Vec<_> = charts.states(entity).rev().collect();
        for state in states {
            for (i, arrow) in (0..).zip(&all[state as usize].arrows) {
                let is_meant = match arrow.when {
                    When::Test => news.is_none(),
                    When::Message(it) => news == Some(News::Message(it)),
                    When::Arrives => news == Some(News::Arrived),
                    When::After(_) | When::Chance(_) => false,
                };
                if is_meant && self.may_go(all, entity, state, i) {
                    return Some((state, i));
                }
            }
        }
        None
    }

    fn take_arrow(&mut self, all: &[State], entity: Handle, state: u32, arrow: u32) {
        let charts = self.charts.as_mut().expect("the caller looked");
        charts.stats[state as usize].taken[arrow as usize] += 1;
        let number = arrow;
        let arrow = &all[state as usize].arrows[arrow as usize];
        if arrow.stays {
            if let Some(steps) = &arrow.steps {
                self.run_in_state(state, steps, entity);
            }
            if matches!(arrow.when, When::After(_) | When::Chance(_)) && self.failed.is_none() {
                self.start_timer(all, entity, state, number);
            }
            return;
        }
        let path: Vec<_> = {
            let charts = self.charts.as_ref().expect("the caller looked");
            charts.states(entity).collect()
        };
        // It leaves the state where the arrow begins, also if it comes back to
        // it, but none that is around both ends.
        let mut around = Vec::new();
        let mut outer = all[arrow.to as usize].inside;
        while let Some(it) = outer {
            around.push(it);
            outer = all[it as usize].inside;
        }
        let from = path.iter().position(|&it| it == state);
        let most = from.expect("only arrows of its states go");
        let keep = (path[..most].iter().zip(around.iter().rev()))
            .take_while(|(a, b)| a == b)
            .count();
        for (at, &left) in path.iter().enumerate().skip(keep).rev() {
            if let Some(leave) = &all[left as usize].leave {
                self.run_in_state(left, leave, entity);
            }
            self.close_states(entity, at);
            if let Some(outer) = at.checked_sub(1).map(|it| path[it]) {
                let charts = self.charts.as_mut().expect("the caller looked");
                let last = &mut charts.place_mut(entity).last;
                last.retain(|it| it.0 != outer);
                last.push((outer, left));
            }
        }
        if let Some(steps) = &arrow.steps {
            self.run_in_state(state, steps, entity);
        }
        self.enter_state(all, entity, arrow.to, arrow.back);
        let charts = self.charts.as_ref().expect("the caller looked");
        let now_in = charts.states(entity).next_back().expect("it came into it");
        self.say(self.first_state() + now_in, What::Changes, entity, 0.0);
    }

    /// Comes into a state, into those around it, and into those inside it.
    fn enter_state(&mut self, all: &[State], entity: Handle, to: u32, back: bool) {
        let charts = self.charts.as_mut().expect("the caller looked");
        let place = charts.place_mut(entity);
        let mut way = vec![to];
        while let Some(outer) = all[*way.last().expect("it is never empty") as usize].inside {
            if place.path.iter().any(|it| it.0 == outer) {
                break;
            }
            way.push(outer);
        }
        way.reverse();
        let mut inner = to;
        while let Some(start) = all[inner as usize].start {
            let last = place.last.iter().find(|it| it.0 == inner);
            inner = last.filter(|_| back).map_or(start, |it| it.1);
            way.push(inner);
        }
        for state in way {
            let now = self.clock.now();
            let charts = self.charts.as_mut().expect("the caller looked");
            charts.place_mut(entity).path.push((state, now));
            if let Some(agents) = &mut self.agents {
                agents.count_state(entity, state, true);
            }
            let stats = &mut charts.stats[state as usize];
            stats.entered += 1;
            stats.inside.set(now.0, stats.inside.value() + 1);
            let State { enter, arrows, .. } = &all[state as usize];
            if let Some(enter) = enter {
                self.run_in_state(state, enter, entity);
            }
            for (i, arrow) in (0..).zip(arrows) {
                if matches!(arrow.when, When::After(_) | When::Chance(_)) {
                    self.start_timer(all, entity, state, i);
                }
            }
        }
    }

    fn start_timer(&mut self, all: &[State], entity: Handle, state: u32, arrow: u32) {
        let when = &all[state as usize].arrows[arrow as usize].when;
        let (sampler, hourly) = match when {
            When::After(time) => (Some(self.entities.resolve(*time, entity)), None),
            When::Chance(hourly) => {
                let Some(hourly) = self.chance(state, hourly, entity) else {
                    return;
                };
                let mean = 3600.0 / hourly;
                let sampler = (hourly > 0.0).then_some(Sampler::Exponential { mean });
                (sampler, Some(hourly))
            }
            _ => unreachable!("the caller looked"),
        };
        let mut timer = Timer {
            state,
            arrow,
            event: None,
            due: SimTime(u64::MAX),
            hourly,
        };
        if let Some(sampler) = sampler {
            let event = Event {
                element: self.first_state() + state,
                kind: ARROWS + arrow,
                entity,
            };
            let charts = self.charts.as_mut().expect("the caller looked");
            let stream = charts.streams[state as usize][arrow as usize].as_mut();
            let delay = duration(stream.expect("it has one").draw(sampler));
            timer.due = SimTime(self.clock.now().0.saturating_add(delay.0));
            timer.event = Some(self.clock.schedule(delay, 0, event));
        }
        let charts = self.charts.as_mut().expect("the caller looked");
        charts.place_mut(entity).timers.push(timer);
    }

    /// Times an hour. Nothing if it cannot be found.
    fn chance(&mut self, state: u32, hourly: &Flow, entity: Handle) -> Option<f64> {
        let hourly = self.run_in_state(state, hourly, entity)?;
        if hourly >= 0.0 && hourly.is_finite() {
            return Some(hourly);
        }
        let message = format!("The chance of an arrow must be 0 or more, but it is {hourly}");
        self.fail(self.first_state() + state, None, message);
        None
    }

    /// Chance has no memory, so a new number can simply begin now.
    fn renew_chances(&mut self, all: &[State], entity: Handle) {
        let charts = self.charts.as_ref().expect("the caller looked");
        let timers = charts.place(entity).map_or(&[][..], |it| &it.timers);
        let chances: Vec<_> = timers.iter().filter(|it| it.hourly.is_some()).collect();
        for timer in chances.into_iter().copied().collect::<Vec<_>>() {
            let Timer { state, arrow, .. } = timer;
            let When::Chance(hourly) = &all[state as usize].arrows[arrow as usize].when else {
                unreachable!("only a chance has a number")
            };
            if self.chance(state, hourly, entity) == timer.hourly {
                continue;
            }
            if let Some(event) = timer.event {
                self.clock.cancel(event);
            }
            let charts = self.charts.as_mut().expect("the caller looked");
            let timers = &mut charts.place_mut(entity).timers;
            timers.retain(|it| (it.state, it.arrow) != (state, arrow));
            self.start_timer(all, entity, state, arrow);
        }
    }

    /// Runs steps or a formula of a state. Returns the first helper value, which
    /// is the result of a formula, or nothing if it failed.
    fn run_in_state(&mut self, state: u32, flow: &Flow, entity: Handle) -> Option<f64> {
        let charts = self.charts.as_mut().expect("the caller looked");
        charts.in_state = true;
        let site = self.first_state() + state;
        let result = self.run_alone(site, flow, Hook::Finish, entity);
        let charts = self.charts.as_mut().expect("the caller looked");
        charts.in_state = false;
        result
    }

    /// Its states changed something of an entity that may stand in a line, where
    /// that can decide who goes first.
    fn find_new_places(&mut self, entity: Handle) {
        if (self.agents.as_ref()).is_some_and(|it| it.has(entity)) {
            return;
        }
        for block in 0..self.blocks.len() {
            let state = &mut self.blocks[block];
            if state.waiting.find_new_place(entity, &self.entities) {
                self.todo.push_back(block as u32);
            }
        }
    }

    pub(super) fn state_reports(&self) -> Vec<StateReport> {
        let now = self.clock.now().0;
        let stats = self.charts.iter().flat_map(|it| &it.stats);
        (self.program.states.iter().zip(stats))
            .map(|(state, stats)| StateReport {
                id: state.id.clone(),
                of: self.program.types[state.of as usize].id.clone(),
                entered: stats.entered,
                ended: stats.ended,
                inside: (stats.inside.average(now), stats.inside.max()),
                last: stats.inside.value(),
                time: stats.time,
            })
            .collect()
    }

    /// How many entities are in each state now, in the order of the program.
    pub fn live_states(&self) -> impl Iterator<Item = u32> {
        let stats = self.charts.iter().flat_map(|it| &it.stats);
        stats.map(|it| it.inside.value())
    }

    /// How often each arrow was taken: those of the first state, and so on.
    pub fn arrows_taken(&self) -> impl Iterator<Item = u64> {
        let stats = self.charts.iter().flat_map(|it| &it.stats);
        stats.flat_map(|it| it.taken.iter().copied())
    }

    /// The innermost state of an entity.
    pub(super) fn state_of(&self, entity: Handle) -> Option<u32> {
        self.charts.as_ref()?.states(entity).next_back()
    }

    /// Whether an entity is in this state, or in one inside it.
    pub(super) fn is_in(&self, entity: Handle, state: u32) -> bool {
        let charts = self.charts.as_ref();
        charts.is_some_and(|it| it.states(entity).any(|it| it == state))
    }
}

/// Whether what is around an agent decides about an arrow of this state.
fn wakes(state: &State) -> bool {
    state.arrows.iter().any(|arrow| match &arrow.when {
        When::Test => true,
        When::Chance(hourly) => {
            let is_fixed = |op: &Op| matches!(op, Op::Number(_) | Op::SetLocal(_) | Op::End);
            !hourly.code.iter().all(is_fixed)
        }
        When::After(_) | When::Message(_) | When::Arrives => false,
    })
}
