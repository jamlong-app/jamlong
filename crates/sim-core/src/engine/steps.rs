//! Blocks that take no time by themselves: they decide, pack, copy, count or
//! wait for something. Each step moves one entity, or one group, from waiting to
//! finished, and only once everything before it has gone.

use super::{
    ANY_EXIT, Entity, GATE_CLOSES, GATE_OPENS, Handle, Role, Simulation, What, seconds_between,
};
use crate::program::{Choice, Holds, Hook, Step};
use crate::time::SimTime;

impl Simulation {
    /// Does one step of a block, if it can. False when nothing happened.
    pub(super) fn take_step(&mut self, block: u32) -> bool {
        let state = &mut self.blocks[block as usize];
        let Role::Step(step) = state.role else {
            return state.storage.is_some() && self.run_storage(block);
        };
        match step {
            Step::Retrieve(retrieve) => return self.ask_storage(block, retrieve),
            // Its Storage does it.
            Step::Store { .. } => return false,
            _ => {}
        }
        if !state.finished.is_empty() {
            return false;
        }
        let here = state.waiting.len();
        if here == 0 {
            if let Step::Seize { pool, each } = step {
                self.stop_asking(block, Some((pool, each)));
            }
            return false;
        }
        match step {
            Step::Select(choice) => {
                let exit = self.choose(block, choice);
                self.pass(block, exit);
            }
            Step::Hold { release_at } => {
                if state.releasing == 0 {
                    if here < release_at {
                        return false;
                    }
                    state.releasing = here;
                }
                state.releasing -= 1;
                self.pass(block, ANY_EXIT);
            }
            Step::Gate { .. } | Step::OpenWhile { .. } => {
                if !state.open {
                    return false;
                }
                self.pass(block, ANY_EXIT);
            }
            Step::Batch { size } => {
                if here < size {
                    return false;
                }
                self.pack(block, size);
            }
            Step::Unbatch => self.unpack(block),
            Step::Split { copies } => {
                let entity = self.pass(block, 0);
                for _ in 0..copies {
                    self.copy(block, entity);
                }
            }
            Step::Combine => {
                let Some(part) = state.second.take_first() else {
                    return false;
                };
                self.note_wait(block, part);
                let into = self.blocks[block as usize].waiting.first();
                self.use_up(block, part, into.expect("one is here"));
                self.pass(block, ANY_EXIT);
            }
            Step::Match => {
                let Some(other) = state.second.take_first() else {
                    return false;
                };
                self.pass(block, 0);
                self.note_wait(block, other);
                self.finish(block, other, 1);
            }
            Step::PickUp { most } => {
                let entity = self.pass(block, ANY_EXIT);
                for _ in 0..most {
                    let Some(other) = self.blocks[block as usize].second.take_first() else {
                        break;
                    };
                    self.note_wait(block, other);
                    self.say(block, What::PickedUp, other, 0.0);
                    self.goes(other);
                    self.entities.extra(entity).contents.push(other);
                }
            }
            Step::DropOff => self.drop_off(block),
            Step::Seize { pool, each } => {
                if !self.take_workers(block, Some((pool, each))) {
                    return false;
                }
                let entity = self.pass(block, ANY_EXIT);
                self.entities.extra(entity).taken.push((pool, each));
                self.cost_use(block, entity, (pool, each), false, true);
            }
            Step::Release { pool } => {
                let entity = self.pass(block, ANY_EXIT);
                self.release(entity, pool);
            }
            Step::StartTimer => {
                let entity = self.pass(block, ANY_EXIT);
                let now = self.now();
                let timers = &mut self.entities.extra(entity).timers;
                timers.retain(|&(start, _)| start != block);
                timers.push((block, now));
            }
            Step::Store { .. } | Step::Retrieve(_) => unreachable!("done above"),
            Step::StopTimer { start } => {
                let entity = self.pass(block, ANY_EXIT);
                let timers = &self.entities.extra(entity).timers;
                let began = timers.iter().find(|&&(by, _)| by == start);
                if let Some(&(_, began)) = began {
                    let seconds = seconds_between(began, self.now());
                    self.blocks[block as usize].stats.timed.add(seconds);
                    self.say(block, What::Timed, entity, seconds);
                }
            }
        }
        true
    }

    /// Lets the next waiting entity go, by this exit.
    fn pass(&mut self, block: u32, exit: u32) -> Handle {
        let entity = self.take_next(block);
        self.finish(block, entity, exit);
        entity
    }

    fn take_next(&mut self, block: u32) -> Handle {
        let line = &mut self.blocks[block as usize].waiting;
        let entity = line.take_first().expect("checked by the caller");
        self.note_wait(block, entity);
        entity
    }

    /// Gives back all that the entity has from this pool.
    pub(super) fn release(&mut self, entity: Handle, pool: u32) {
        let mut units = 0;
        self.entities.extra(entity).taken.retain(|&(from, count)| {
            units += if from == pool { count } else { 0 };
            from != pool
        });
        if units > 0 {
            self.cost_release(entity, pool);
            self.give_back(pool, units);
        }
    }

    pub(super) fn note_wait(&mut self, block: u32, entity: Handle) {
        let waited = seconds_between(self.entities.get(entity).since, self.now());
        self.blocks[block as usize].stats.waiting_time.add(waited);
        self.measure_wait(block, entity, waited);
    }

    pub(super) fn finish(&mut self, block: u32, entity: Handle, exit: u32) {
        self.comes(block, entity);
        self.entities.get(entity).exit = exit;
        self.run_logic(block, Hook::Leave, entity, 0.0);
        self.cost_once(block, Some(entity));
        self.blocks[block as usize].finished.push_back(entity);
    }

    fn choose(&mut self, block: u32, choice: Choice) -> u32 {
        let state = &mut self.blocks[block as usize];
        match choice {
            Choice::Route => ANY_EXIT,
            Choice::RushFirst => {
                let first = state.waiting.first().expect("checked by the caller");
                u32::from(!self.entities.get(first).rush)
            }
            Choice::Type { of } => {
                let first = state.waiting.first().expect("checked by the caller");
                u32::from(self.entities.get(first).of != of)
            }
            Choice::AtLeast { attribute, value } => {
                let first = state.waiting.first().expect("checked by the caller");
                u32::from(self.entities.value(first, attribute) < value)
            }
            Choice::State { state: wanted } => {
                let first = state.waiting.first().expect("checked by the caller");
                u32::from(!self.is_in(first, wanted))
            }
            Choice::Chance { share } => {
                let stream = state.choice.as_mut().expect("it has a stream");
                let others = self.program.blocks[block as usize].exits.len().max(2) - 1;
                let at = stream.uniform();
                if at < share {
                    return 0;
                }
                let part = (at - share) / (1.0 - share);
                1 + ((part * others as f64) as u32).min(others as u32 - 1)
            }
        }
    }

    fn pack(&mut self, block: u32, size: u32) {
        let now = self.now();
        let load = self.entities.add(now, false);
        self.entities.get(load).load = true;
        self.entities.loads += 1;
        for at in 0..size {
            let line = &mut self.blocks[block as usize].waiting;
            let entity = line.take_first().expect("checked by the caller");
            self.note_wait(block, entity);
            self.goes(entity);
            let rush = self.entities.get(entity).rush;
            self.entities.get(load).rush |= rush;
            // A load has the total of what is in it. It is a yes if one of them
            // is, and has a text if all of them have the same.
            for attribute in 0..self.entities.attributes {
                let value = self.entities.value(entity, attribute as u32);
                let total = &mut self.entities.values(load)[attribute];
                match self.program.words.holds.get(attribute) {
                    None | Some(Holds::Number) => *total += value,
                    Some(Holds::YesNo) => *total = total.max(value),
                    Some(Holds::Text | Holds::Choice(_)) if at == 0 => *total = value,
                    Some(_) if *total == value => {}
                    Some(_) => *total = 0.0,
                }
            }
            self.entities.extra(load).contents.push(entity);
        }
        if let Some(watch) = &mut self.watch {
            watch.created(now, block, load, What::Packed, size.into());
        }
        self.finish(block, load, ANY_EXIT);
    }

    fn unpack(&mut self, block: u32) {
        let entity = self.take_next(block);
        if !self.entities.get(entity).load {
            return self.finish(block, entity, ANY_EXIT);
        }
        self.say(block, What::Unpacked, entity, 0.0);
        self.cost_settle(entity);
        for inside in self.entities.take_contents(entity) {
            self.finish(block, inside, ANY_EXIT);
        }
        self.give_back_all(entity);
        self.goes(entity);
        self.end_chart(entity);
        self.entities.remove(entity);
    }

    /// The copy is like the first, but its time in the model starts now.
    fn copy(&mut self, block: u32, entity: Handle) {
        let now = self.now();
        let Entity { rush, of, .. } = *self.entities.get(entity);
        let copy = self.entities.add(now, rush);
        self.entities.get(copy).of = of;
        for attribute in 0..self.entities.attributes {
            let value = self.entities.value(entity, attribute as u32);
            self.entities.values(copy)[attribute] = value;
        }
        self.created += 1;
        if let Some(state) = self.types.get_mut(of as usize) {
            state.created += 1;
        }
        if let Some(watch) = &mut self.watch {
            watch.created(now, block, copy, What::Copied, 0.0);
        }
        self.copy_chart(entity, copy);
        self.finish(block, copy, 1);
    }

    fn drop_off(&mut self, block: u32) {
        let entity = self.take_next(block);
        if self.entities.get(entity).load {
            return self.finish(block, entity, 0);
        }
        for inside in self.entities.take_contents(entity) {
            self.say(block, What::PutDown, inside, 0.0);
            self.finish(block, inside, 1);
        }
        self.finish(block, entity, 0);
    }

    /// It becomes a part of another entity, with all that it carries.
    pub(super) fn use_up(&mut self, block: u32, entity: Handle, into: Handle) {
        self.cost_settle(entity);
        for inside in self.entities.take_contents(entity) {
            self.use_up(block, inside, into);
        }
        self.cost_moves(entity, into);
        self.give_back_all(entity);
        self.goes(entity);
        if !self.entities.get(entity).load {
            self.used += 1;
            self.say(block, What::UsedUp, entity, 0.0);
        }
        self.end_chart(entity);
        self.entities.remove(entity);
    }

    /// An entity that is about to go keeps nobody.
    pub(super) fn give_back_all(&mut self, entity: Handle) {
        let extra = self.entities.extras.get_mut(entity as u32 as usize);
        for (pool, units) in extra.map_or(Vec::new(), |it| std::mem::take(&mut it.taken)) {
            self.give_back(pool, units);
        }
    }

    /// A Gate starts open. One that never closes needs no events.
    pub(super) fn set_up_gate(&mut self, block: u32) {
        if let Role::Step(Step::Gate { every, open }) = self.blocks[block as usize].role
            && open < every
        {
            self.schedule(block, GATE_CLOSES, 0, open);
        }
    }

    pub(super) fn turn_gate(&mut self, block: u32, open: bool) {
        let Role::Step(Step::Gate { every, open: lasts }) = self.blocks[block as usize].role else {
            unreachable!("only a Gate opens and closes")
        };
        let (next, delay) = if open {
            (GATE_CLOSES, lasts)
        } else {
            (GATE_OPENS, SimTime(every.0 - lasts.0))
        };
        self.schedule(block, next, 0, delay);
        self.open(block, open);
    }

    pub(super) fn open(&mut self, block: u32, open: bool) {
        if std::mem::replace(&mut self.blocks[block as usize].open, open) == open {
            return;
        }
        self.todo.push_back(block);
        let now = self.now();
        if let Some(watch) = &mut self.watch {
            let what = if open { What::Opens } else { What::Closes };
            watch.say_alone(now, block, what, 0.0);
        }
    }
}
