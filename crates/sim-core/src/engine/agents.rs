//! Agents: entities that live in a population and decide for themselves. They
//! stand or walk in an area or in the cells of a grid, know others, tell them
//! something, and all act one after the other now and then.
//!
//! What an agent does to others, and coming and going, is an event of its own
//! right after its steps. So nobody changes while somebody else is at it, and
//! the order of events decides who comes first, as everywhere.

use super::network::{Network, pick};
use super::space::{Cells, Index, Spot, Walk, anywhere, near, spread};
use super::{Handle, RunKey, Simulation, What, duration};
use crate::clock::Event;
use crate::program::{Contacts, Goal, Hook, Kind, Population, Receiver, Space, State};
use crate::queue::EventHandle;
use crate::random::{Stream, StreamKey};
use crate::time::SimTime;

/// An agent is where it was going.
pub(super) const WALKED: u32 = 15;
/// It has rested, and walks on.
pub(super) const RESTED: u32 = 16;
/// All agents of a population act.
pub(super) const ACTS: u32 = 17;
/// An agent makes another one.
pub(super) const BORN: u32 = 18;
/// An agent leaves the model.
pub(super) const GOES: u32 = 19;

const NONE: u32 = u32::MAX;
/// On their way. More would fill the memory.
const MOST_MESSAGES: usize = 4_000_000;
/// Events at one moment, before a run with agents counts as endless.
pub(super) const MOST_AT_ONCE: u32 = 6_000_000;
const ONLY_AGENTS: &str = "Only an agent of a Population can do this";

#[derive(Default)]
pub(super) struct Agents {
    /// By slot of the entity.
    all: Vec<Agent>,
    crowds: Vec<Crowd>,
    /// How many messages are on their way.
    messages: usize,
}

#[derive(Clone)]
struct Agent {
    /// Position of its crowd, or `NONE` for any other entity.
    crowd: u32,
    walk: Walk,
    /// In a grid, the cell that is its own.
    cell: u32,
    /// The end of its walk or of its rest.
    event: Option<EventHandle>,
    /// It goes on by itself after each walk.
    wanders: bool,
    /// Those with a fixed link to it.
    known: Vec<Handle>,
}

impl Default for Agent {
    fn default() -> Self {
        Self {
            crowd: NONE,
            walk: Walk::default(),
            cell: 0,
            event: None,
            wanders: false,
            known: Vec::new(),
        }
    }
}

/// The agents of one population.
struct Crowd {
    block: u32,
    settings: Population,
    /// In the order of their numbers.
    members: Vec<Handle>,
    /// How many of them are in each state of the program.
    inside: Vec<u32>,
    /// For each name that states have: the state of their type with it.
    named: Vec<Option<u32>>,
    /// Of a grid.
    cells: Option<Cells>,
    /// Of an area, if contacts are those who are near.
    index: Index,
    /// Whether anybody ever set out.
    has_moved: bool,
    /// Goes up when somebody with fixed links comes, goes or moves.
    version: u64,
    places: Stream,
    meets: Stream,
    rests: Stream,
    beats: Stream,
    turns: Stream,
    /// One for each attribute.
    values: Vec<Stream>,
}

impl Crowd {
    fn new(
        block: u32,
        settings: Population,
        key: RunKey,
        program: &crate::program::Program,
    ) -> Self {
        let element = &program.blocks[block as usize].id;
        let stream = |purpose: &str| {
            Stream::new(StreamKey {
                seed: key.seed,
                replication: key.replication,
                element,
                purpose,
            })
        };
        let state_of = |name| {
            let mut states = (0..).zip(&program.states);
            let found = states.find(|(_, it)| it.of == settings.of && it.name == name);
            found.map(|(state, _)| state)
        };
        Self {
            block,
            settings,
            members: Vec::with_capacity(settings.count as usize),
            inside: vec![0; program.states.len()],
            named: (0..program.words.states.len() as u32)
                .map(state_of)
                .collect(),
            cells: match settings.space {
                Space::Area { .. } => None,
                Space::Grid {
                    columns,
                    rows,
                    cell,
                } => Some(Cells::new(columns, rows, cell)),
            },
            index: Index::default(),
            has_moved: false,
            version: 0,
            places: stream("place"),
            meets: stream("contacts"),
            rests: stream("rest"),
            beats: stream("act"),
            turns: stream("turns"),
            values: (program.attributes.iter())
                .map(|attribute| stream(&format!("attribute {attribute}")))
                .collect(),
        }
    }

    fn has_corners(&self) -> bool {
        !matches!(
            self.settings.contacts,
            Contacts::Near { corners: false, .. }
        )
    }

    /// How many are in a state with this name, or how many there are.
    fn count(&self, name: Option<u32>) -> u32 {
        match name {
            None => self.members.len() as u32,
            Some(name) => self.named[name as usize].map_or(0, |state| self.inside[state as usize]),
        }
    }
}

impl Agents {
    fn crowd_of(&self, entity: Handle) -> Option<usize> {
        let agent = self.all.get(entity as u32 as usize)?;
        (agent.crowd != NONE).then_some(agent.crowd as usize)
    }

    pub fn has(&self, entity: Handle) -> bool {
        self.crowd_of(entity).is_some()
    }

    fn agent(&mut self, entity: Handle) -> &mut Agent {
        &mut self.all[entity as u32 as usize]
    }

    fn at(&self, block: u32) -> usize {
        let at = self.crowds.iter().position(|it| it.block == block);
        at.expect("the block has a crowd")
    }

    /// An entity came into a state, or is out of it now.
    pub fn count_state(&mut self, entity: Handle, state: u32, is_in: bool) {
        if let Some(at) = self.crowd_of(entity) {
            let inside = &mut self.crowds[at].inside[state as usize];
            *inside = if is_in { *inside + 1 } else { *inside - 1 };
        }
    }

    /// Before anybody looks for those who are near.
    fn look_around(&mut self, at: usize, now: SimTime) {
        let Crowd {
            settings,
            index,
            members,
            cells: None,
            ..
        } = &mut self.crowds[at]
        else {
            return;
        };
        let Contacts::Near { reach, .. } = settings.contacts else {
            return;
        };
        if index.is_good(now, settings.speed) {
            return;
        }
        let all = &self.all;
        let walk = |it: &Handle| &all[*it as u32 as usize].walk;
        index.is_moving = members.iter().any(|it| walk(it).end > now);
        let spots = members.iter().map(|it| (*it, walk(it).at(now)));
        index.build(now, settings.space.size(), reach, spots);
    }

    /// Every contact of an agent, after `look_around`. In no order that means
    /// anything.
    fn contacts(&self, at: usize, entity: Handle, now: SimTime, mut found: impl FnMut(Handle)) {
        let crowd = &self.crowds[at];
        let agent = &self.all[entity as u32 as usize];
        match (crowd.settings.contacts, &crowd.cells) {
            (Contacts::Near { corners, .. }, Some(cells)) => {
                cells.agents_around(agent.cell, corners).for_each(found);
            }
            (Contacts::Near { reach, .. }, None) => {
                let here = agent.walk.at(now);
                let place = |it: Handle| self.all[it as u32 as usize].walk.at(now);
                let speed = crowd.settings.speed;
                (crowd.index).around(here, reach, (now, speed), place, |other| {
                    if other != entity {
                        found(other);
                    }
                });
            }
            (Contacts::Everyone, _) => {
                let others = crowd.members.iter().filter(|&&it| it != entity);
                others.copied().for_each(found);
            }
            _ => agent.known.iter().copied().for_each(found),
        }
    }
}

/// One agent at one moment, for the screen.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SeenAgent {
    /// Slot and generation tell entities apart when a slot is used again.
    pub slot: u32,
    pub generation: u32,
    /// The block of its population.
    pub element: u32,
    pub of: u32,
    /// The innermost state that it is in, if its type has states.
    pub state: Option<u32>,
    /// It walks from one place to the other, or stands at the second one. In
    /// metres from the back left corner.
    pub from: Spot,
    pub to: Spot,
    pub start: SimTime,
    pub end: SimTime,
}

/// What scripts can ask about others. By the position of the name of a state.
#[derive(Default)]
pub(super) struct Others {
    pub contacts: f64,
    pub contacts_in: Vec<f64>,
    pub agents: f64,
    pub agents_in: Vec<f64>,
}

impl Simulation {
    /// Needs the logic and the states of the types.
    pub(super) fn set_up_agents(&mut self, key: RunKey) {
        for block in 0..self.blocks.len() as u32 {
            if let Kind::Population(settings) = self.program.blocks[block as usize].kind {
                self.populate(key, block, settings);
            }
        }
    }

    fn populate(&mut self, key: RunKey, block: u32, settings: Population) {
        let count = settings.count;
        let mut crowd = Crowd::new(block, settings, key, &self.program);
        let mut spots = match settings.space {
            Space::Area { placed, .. } => {
                spread(count, settings.space.size(), placed, &mut crowd.places)
            }
            Space::Grid { .. } => Vec::new(),
        }
        .into_iter();
        let network = Network::new(settings.contacts, count, &mut crowd.meets);
        let agents = self.agents.get_or_insert_default();
        let at = agents.crowds.len();
        agents.crowds.push(crowd);
        for _ in 0..count {
            let entity = self.make_agent(at);
            let Agents { all, crowds, .. } = &mut **self.agents.as_mut().expect("just made");
            let agent = &mut all[entity as u32 as usize];
            let Crowd { cells, places, .. } = &mut crowds[at];
            agent.walk = Walk::stand(match cells {
                None => spots.next().expect("there is one for each"),
                Some(cells) => {
                    let cell = cells.any_free(places).expect("the compiler counts them");
                    cells.put(cell, entity);
                    agent.cell = cell;
                    cells.middle(cell)
                }
            });
        }
        let agents = self.agents.as_mut().expect("just made");
        let members = agents.crowds[at].members.clone();
        for (&entity, known) in members.iter().zip(network.known) {
            let known = known.into_iter().map(|it| members[it as usize]);
            agents.agent(entity).known = known.collect();
        }
        // All of them are there and know each other before the first one does
        // something.
        let first = self.program.types[settings.of as usize].start;
        let mut starts = vec![first; members.len()];
        if let Some((others, state)) = settings.others {
            let mut stream = Stream::new(StreamKey {
                seed: key.seed,
                replication: key.replication,
                element: &self.program.blocks[block as usize].id,
                purpose: "others",
            });
            let mut left: Vec<_> = (0..members.len()).collect();
            for _ in 0..others {
                starts[left.swap_remove(pick(&mut stream, left.len()))] = Some(state);
            }
        }
        for (&entity, &start) in members.iter().zip(&starts) {
            self.begin_agent(block, entity, start);
        }
        self.work += u64::from(count);
        // Only those that are made later come in.
        self.blocks[block as usize].entered = 0;
        self.record(block);
        self.plan_turn(at);
    }

    /// A new entity in a population, which has no place yet.
    fn make_agent(&mut self, at: usize) -> Handle {
        let now = self.clock.now();
        let entity = self.entities.add(now, false);
        let agents = self.agents.as_mut().expect("the caller has a crowd");
        let crowd = &mut agents.crowds[at];
        let Population { of, wander, .. } = crowd.settings;
        self.entities.get(entity).of = of;
        let samplers = &self.program.types[of as usize].values;
        let streams = crowd.values.iter_mut().zip(samplers);
        for (value, (stream, sampler)) in self.entities.values(entity).iter_mut().zip(streams) {
            *value = stream.draw(*sampler);
        }
        crowd.members.push(entity);
        crowd.index.forget();
        crowd.version += 1;
        let block = crowd.block;
        let slot = entity as u32 as usize;
        if agents.all.len() <= slot {
            agents.all.resize(slot + 1, Agent::default());
        }
        agents.all[slot] = Agent {
            crowd: at as u32,
            wanders: wander.is_some(),
            ..Agent::default()
        };
        self.types[of as usize].created += 1;
        self.created += 1;
        let state = &mut self.blocks[block as usize];
        state.entered += 1;
        state.working += 1;
        if let Some(watch) = &mut self.watch {
            watch.created(now, block, entity, What::Arrives, 0.0);
        }
        entity
    }

    fn begin_agent(&mut self, block: u32, entity: Handle, start: Option<u32>) {
        self.run_logic(block, Hook::Create, entity, 0.0);
        self.begin_chart_in(entity, start);
        self.walk_on(entity);
    }

    /// Whether this one is still in the model.
    fn is_here(&self, entity: Handle) -> bool {
        let found = self.entities.slots.get(entity as u32 as usize);
        found.is_some_and(|it| it.generation == (entity >> 32) as u32)
    }

    fn plan_turn(&mut self, at: usize) {
        let crowd = &mut self.agents.as_mut().expect("it has a crowd").crowds[at];
        if let Some(every) = crowd.settings.every {
            let (block, seconds) = (crowd.block, crowd.beats.draw(every));
            self.schedule(block, ACTS, 0, duration(seconds));
        }
    }

    /// All agents act, one after the other. Each one sees what those before it
    /// did to themselves.
    pub(super) fn act(&mut self, block: u32) {
        let agents = self.agents.as_mut().expect("it has a crowd");
        let at = agents.at(block);
        let crowd = &mut agents.crowds[at];
        let mut members = crowd.members.clone();
        if crowd.settings.shuffled {
            for last in (1..members.len()).rev() {
                members.swap(last, pick(&mut crowd.turns, last + 1));
            }
        }
        self.work += members.len() as u64;
        self.plan_turn(at);
        for entity in members {
            if self.failed.is_some() {
                return;
            }
            self.run_logic(block, Hook::Act, entity, 0.0);
            self.look_again(entity);
        }
    }

    /// Goes on by itself, unless it has something to do already.
    fn walk_on(&mut self, entity: Handle) {
        let agents = self.agents.as_mut().expect("it is an agent");
        let at = agents.crowd_of(entity).expect("it is an agent");
        let agent = &agents.all[entity as u32 as usize];
        if !agent.wanders || agent.event.is_some() {
            return;
        }
        let crowd = &mut agents.crowds[at];
        let rest = crowd.settings.wander.expect("only then it wanders");
        let seconds = crowd.rests.draw(self.entities.resolve(rest, entity));
        if seconds > 0.0 {
            self.rest(entity, seconds);
        } else {
            self.go_to_next_place(entity);
        }
    }

    fn rest(&mut self, entity: Handle, seconds: f64) {
        let agents = self.agents.as_mut().expect("it is an agent");
        let at = agents.crowd_of(entity).expect("it is an agent");
        let event = Event {
            element: agents.crowds[at].block,
            kind: RESTED,
            entity,
        };
        let event = self.clock.schedule(duration(seconds), 0, event);
        agents.agent(entity).event = Some(event);
    }

    /// To the next place, for an agent that wanders.
    fn go_to_next_place(&mut self, entity: Handle) {
        let agents = self.agents.as_ref().expect("it is an agent");
        let at = agents.crowd_of(entity).expect("it is an agent");
        let goal = match agents.crowds[at].cells {
            None => Goal::Anywhere,
            Some(_) => Goal::Near,
        };
        let went = self.send_agent(entity, goal, 0.0);
        debug_assert!(went.is_ok(), "that is always possible");
    }

    pub(super) fn agent_rested(&mut self, entity: Handle) {
        self.work += 1;
        self.agents.as_mut().expect("it rested").agent(entity).event = None;
        self.go_to_next_place(entity);
    }

    pub(super) fn agent_arrives(&mut self, entity: Handle) {
        self.work += 1;
        self.agents.as_mut().expect("it walked").agent(entity).event = None;
        self.hears_that_it_is_there(entity);
        self.walk_on(entity);
    }

    /// Lets an agent go somewhere from where it is now. In a grid, a cell is its
    /// own as soon as it sets out to it. If there is none, it stays.
    pub(super) fn send_agent(
        &mut self,
        entity: Handle,
        goal: Goal,
        within: f64,
    ) -> Result<(), String> {
        let now = self.clock.now();
        let Some(agents) = &mut self.agents else {
            return Err(ONLY_AGENTS.into());
        };
        let at = agents.crowd_of(entity).ok_or(ONLY_AGENTS)?;
        let Agents { all, crowds, .. } = &mut **agents;
        let agent = &mut all[entity as u32 as usize];
        let crowd = &mut crowds[at];
        let corners = crowd.has_corners();
        let Population { space, speed, .. } = crowd.settings;
        let here = agent.walk.at(now);
        agent.wanders = crowd.settings.wander.is_some() && goal != Goal::Nowhere;
        let to = match (goal, &mut crowd.cells) {
            (Goal::Nowhere, cells) => {
                // Between two cells, it goes on to the one that is its own.
                if cells.is_none() || agent.walk.end <= now {
                    agent.walk = Walk::stand(here);
                    if let Some(event) = agent.event.take() {
                        self.clock.cancel(event);
                    }
                }
                return Ok(());
            }
            (Goal::Anywhere, None) => anywhere(space.size(), &mut crowd.places),
            (Goal::Near, None) => {
                if !(within > 0.0 && within.is_finite()) {
                    return Err("To stay near needs the most metres, such as 5".into());
                }
                near(here, within, space.size(), &mut crowd.places)
            }
            (_, Some(cells)) => {
                let cell = if goal == Goal::Anywhere {
                    cells.any_free(&mut crowd.places)
                } else {
                    cells.free_around(agent.cell, corners, &mut crowd.places)
                };
                let Some(cell) = cell else {
                    if agent.wanders && agent.event.is_none() {
                        // It tries again when others may have gone a cell further.
                        let Space::Grid { cell, .. } = space else {
                            unreachable!("it has cells")
                        };
                        self.rest(entity, cell / speed);
                    }
                    return Ok(());
                };
                cells.clear(agent.cell);
                cells.put(cell, entity);
                agent.cell = cell;
                cells.middle(cell)
            }
        };
        agent.walk = Walk::new(here, to, speed, now);
        crowd.index.is_moving = true;
        crowd.version += u64::from(!crowd.has_moved);
        crowd.has_moved = true;
        if let Some(event) = agent.event.take() {
            self.clock.cancel(event);
        }
        let event = Event {
            element: crowd.block,
            kind: WALKED,
            entity,
        };
        let time = SimTime(agent.walk.end.0 - now.0);
        agent.event = Some(self.clock.schedule(time, 0, event));
        Ok(())
    }

    /// The position of its crowd, ready to look for those who are near.
    fn looks_around(&mut self, entity: Handle) -> Result<usize, String> {
        let now = self.clock.now();
        let Some(agents) = &mut self.agents else {
            return Err(ONLY_AGENTS.into());
        };
        let at = agents.crowd_of(entity).ok_or(ONLY_AGENTS)?;
        agents.look_around(at, now);
        Ok(at)
    }

    /// Sends a message to others, which they get right after this.
    pub(super) fn tell_others(
        &mut self,
        entity: Handle,
        message: u32,
        to: Receiver,
    ) -> Result<(), String> {
        let at = self.looks_around(entity)?;
        let now = self.clock.now();
        let agents = self.agents.as_mut().expect("it looked around");
        let is_all = |crowd: &Crowd| crowd.settings.contacts == Contacts::Everyone;
        let among_all =
            matches!(to, Receiver::Anyone | Receiver::Everyone) || is_all(&agents.crowds[at]);
        let found = match to {
            Receiver::Itself => vec![entity],
            Receiver::Anyone | Receiver::Contact if among_all => {
                let crowd = &mut agents.crowds[at];
                let others = crowd.members.len() - 1;
                if others == 0 {
                    return Ok(());
                }
                // The last one stands in for itself.
                let found = crowd.members[pick(&mut crowd.meets, others)];
                vec![if found == entity {
                    crowd.members[others]
                } else {
                    found
                }]
            }
            Receiver::Everyone => {
                let members = &agents.crowds[at].members;
                members.iter().copied().filter(|&it| it != entity).collect()
            }
            _ => {
                let mut found = Vec::new();
                agents.contacts(at, entity, now, |it| found.push(it));
                // The way in which they were found means nothing.
                found.sort_unstable();
                if to == Receiver::Contact && !found.is_empty() {
                    let one = pick(&mut agents.crowds[at].meets, found.len());
                    found = vec![found[one]];
                }
                found
            }
        };
        agents.messages += found.len();
        if agents.messages > MOST_MESSAGES {
            return Err(format!(
                "Agents send more than {MOST_MESSAGES} messages at the same moment"
            ));
        }
        let block = agents.crowds[at].block;
        self.work += found.len() as u64;
        for it in found {
            self.schedule(block, super::chart::ARROWS + message, it, SimTime(0));
        }
        Ok(())
    }

    /// Somebody told an entity something.
    pub(super) fn gets_message(&mut self, entity: Handle, message: u32) {
        self.work += 1;
        self.agents.as_mut().expect("one of them sent it").messages -= 1;
        if self.is_here(entity) {
            self.hears(entity, message);
        }
    }

    /// How many contacts an agent has, or how many agents there are. With a name,
    /// only those in a state that has it.
    pub(super) fn how_many(
        &mut self,
        entity: Handle,
        contacts: bool,
        name: Option<u32>,
    ) -> Result<f64, String> {
        if !contacts {
            let agents = self.agents.as_ref().ok_or(ONLY_AGENTS)?;
            let at = agents.crowd_of(entity).ok_or(ONLY_AGENTS)?;
            return Ok(agents.crowds[at].count(name).into());
        }
        let at = self.looks_around(entity)?;
        let now = self.clock.now();
        let agents = self.agents.as_ref().expect("it looked around");
        let crowd = &agents.crowds[at];
        let state = match name {
            None => None,
            Some(name) => match crowd.named[name as usize] {
                None => return Ok(0.0),
                state => state,
            },
        };
        let is_meant = |it| state.is_none_or(|state| self.is_in(it, state));
        if crowd.settings.contacts == Contacts::Everyone {
            return Ok(f64::from(crowd.count(name) - u32::from(is_meant(entity))));
        }
        let mut count = 0_u32;
        agents.contacts(at, entity, now, |it| count += u32::from(is_meant(it)));
        Ok(count.into())
    }

    /// All of that at once, or nothing if it is no agent.
    pub(super) fn others(&mut self, entity: Handle) -> Option<Others> {
        let at = self.looks_around(entity).ok()?;
        let now = self.clock.now();
        let agents = self.agents.as_ref()?;
        let crowd = &agents.crowds[at];
        let names = 0..crowd.named.len() as u32;
        let agents_in = names.map(|name| crowd.count(Some(name)).into());
        let agents_in: Vec<f64> = agents_in.collect();
        let names = |it| self.charts.iter().flat_map(move |charts| charts.names(it));
        let mut contacts = 0.0;
        let mut contacts_in = vec![0.0; agents_in.len()];
        if crowd.settings.contacts == Contacts::Everyone {
            contacts = f64::from(crowd.count(None) - 1);
            contacts_in.clone_from(&agents_in);
            names(entity).for_each(|name| contacts_in[name as usize] -= 1.0);
        } else {
            agents.contacts(at, entity, now, |it| {
                contacts += 1.0;
                names(it).for_each(|name| contacts_in[name as usize] += 1.0);
            });
        }
        Some(Others {
            contacts,
            contacts_in,
            agents: crowd.count(None).into(),
            agents_in,
        })
    }

    /// Lets an agent make another one, or leave, once its steps are done.
    pub(super) fn plan_for(&mut self, entity: Handle, kind: u32) -> Result<(), String> {
        let agents = self.agents.as_ref().ok_or(ONLY_AGENTS)?;
        let at = agents.crowd_of(entity).ok_or(ONLY_AGENTS)?;
        let block = agents.crowds[at].block;
        self.schedule(block, kind, entity, SimTime(0));
        Ok(())
    }

    /// The new one begins where the one is that made it, or in a free cell next
    /// to it. They know each other if there are fixed links.
    pub(super) fn agent_born(&mut self, block: u32, maker: Handle) {
        self.work += 1;
        self.todo.push_back(block);
        if !self.is_here(maker) {
            return;
        }
        let now = self.clock.now();
        let agents = self.agents.as_mut().expect("it has a crowd");
        let at = agents.at(block);
        let Agent { walk, cell, .. } = agents.agent(maker).clone();
        let crowd = &mut agents.crowds[at];
        let corners = crowd.has_corners();
        let cell = match &crowd.cells {
            None => None,
            Some(cells) => match cells.free_around(cell, corners, &mut crowd.places) {
                None => return,
                found => found,
            },
        };
        let entity = self.make_agent(at);
        let agents = self.agents.as_mut().expect("it has a crowd");
        let crowd = &mut agents.crowds[at];
        let place = match (&mut crowd.cells, cell) {
            (Some(cells), Some(cell)) => {
                cells.put(cell, entity);
                cells.middle(cell)
            }
            _ => walk.at(now),
        };
        let has_links = !matches!(
            crowd.settings.contacts,
            Contacts::Near { .. } | Contacts::Everyone
        );
        let agent = agents.agent(entity);
        agent.walk = Walk::stand(place);
        agent.cell = cell.unwrap_or(0);
        if has_links {
            agent.known.push(maker);
            agents.agent(maker).known.push(entity);
        }
        let of = agents.crowds[at].settings.of;
        let start = self.program.types[of as usize].start;
        self.begin_agent(block, entity, start);
    }

    pub(super) fn agent_goes(&mut self, block: u32, entity: Handle) {
        self.work += 1;
        self.todo.push_back(block);
        if !self.is_here(entity) {
            return;
        }
        let number = self.entities.get(entity).number;
        let agents = self.agents.as_ref().expect("it has a crowd");
        let at = agents.at(block);
        let numbers = |it: &Handle| self.entities.slots[*it as u32 as usize].number;
        let place = agents.crowds[at]
            .members
            .binary_search_by_key(&number, numbers);
        // It leaves its states while it still counts as an agent.
        self.leave(block, entity);
        let agents = self.agents.as_mut().expect("it has a crowd");
        let agent = std::mem::take(agents.agent(entity));
        for other in agent.known {
            agents.agent(other).known.retain(|&it| it != entity);
        }
        if let Some(event) = agent.event {
            self.clock.cancel(event);
        }
        let crowd = &mut agents.crowds[at];
        crowd.members.remove(place.expect("they are in this order"));
        crowd.index.forget();
        crowd.version += 1;
        if let Some(cells) = &mut crowd.cells {
            cells.clear(agent.cell);
        }
        self.blocks[block as usize].working -= 1;
    }

    /// Every agent, population by population.
    pub fn agents(&self) -> impl Iterator<Item = SeenAgent> {
        let crowds = self.agents.iter().flat_map(|it| &it.crowds);
        crowds.flat_map(move |crowd| {
            crowd.members.iter().map(move |&entity| {
                let slot = entity as u32;
                let all = &self.agents.as_ref().expect("it has a crowd").all;
                let Walk {
                    from,
                    to,
                    start,
                    end,
                } = all[slot as usize].walk;
                SeenAgent {
                    slot,
                    generation: (entity >> 32) as u32,
                    element: crowd.block,
                    of: crowd.settings.of,
                    state: self.state_of(entity),
                    from,
                    to,
                    start,
                    end,
                }
            })
        })
    }

    /// The agents of a population, in the order of their numbers.
    pub(super) fn members(&self, block: u32) -> impl Iterator<Item = Handle> {
        let crowds = self.agents.iter().flat_map(|it| &it.crowds);
        let crowd = crowds.into_iter().find(move |it| it.block == block);
        crowd.into_iter().flat_map(|it| it.members.iter().copied())
    }

    /// Changes whenever [`Self::known`] would.
    #[must_use]
    pub fn known_version(&self) -> u64 {
        let crowds = self.agents.iter().flat_map(|it| &it.crowds);
        crowds.map(|it| it.version).sum()
    }

    /// Both ends of each fixed link between agents, with the block of their
    /// population. None where anybody ever walked.
    pub fn known(&self) -> impl Iterator<Item = (u32, Spot, Spot)> {
        let agents = self.agents.iter();
        agents.flat_map(|agents| {
            let still = agents.crowds.iter().filter(|it| !it.has_moved);
            still.flat_map(move |crowd| {
                let agent = |it: Handle| &agents.all[it as u32 as usize];
                crowd.members.iter().flat_map(move |&a| {
                    let known = agent(a).known.iter().filter(move |&&b| a < b);
                    known.map(move |&b| (crowd.block, agent(a).walk.to, agent(b).walk.to))
                })
            })
        })
    }

    /// For each population and each state of its type, by their positions in the
    /// program: how many agents are in it now. Without states that have others
    /// inside, so that each agent counts once.
    pub fn live_agents(&self) -> impl Iterator<Item = (u32, u32, u32)> {
        let is_innermost = |it: &State| it.start.is_none();
        let crowds = self.agents.iter().flat_map(|it| &it.crowds);
        crowds.flat_map(move |crowd| {
            let states = (0..).zip(&self.program.states);
            let own = states.filter(move |(_, it)| it.of == crowd.settings.of && is_innermost(it));
            own.map(move |(state, _)| (crowd.block, state, crowd.inside[state as usize]))
        })
    }
}
