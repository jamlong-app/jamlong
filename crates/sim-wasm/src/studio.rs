//! One run that the studio watches and controls.

use serde::Deserialize;
use serde_json::json;
use sim_compiler::{compile_text_up_to, logic};
use sim_core::engine::{Limits, RunError, RunKey, Stop, Where, grouped};
use sim_core::program::Kind;
use sim_core::time::SimTime;
use sim_experiments::{Watched, prepare, summarise, time_logic, to_json};
use sim_schema::diagnostics::Diagnostic;
use sim_schema::load::load_model;
use wasm_bindgen::prelude::wasm_bindgen;

/// How many objects a model in the studio may have, with all copies of
/// subsystems. The CLI has no screen to draw, so it allows more.
const MOST_OBJECTS: usize = 20_000;

/// Of entities to draw in each line. More do not fit on the largest objects.
const MOST_IN_LINE: u32 = 300;
/// The phase of vehicles that wait for each other.
const STUCK: f64 = 6.0;

/// Problems of a model, as a JSON list of `Diagnostic`. One with more than
/// `many` objects gets a warning.
#[wasm_bindgen(js_name = checkModel)]
#[must_use]
pub fn check_model(model: &str, layout: &str, many: usize) -> String {
    let found = compile_text_up_to(model, layout, MOST_OBJECTS);
    let mut diagnostics = found.diagnostics;
    if let Some(program) = found.program {
        let count = program.blocks.len() + program.pools.len();
        if count > many {
            let count = grouped(count as u64);
            let message = format!("This model has {count} objects, which can make the studio slow");
            diagnostics.push(Diagnostic {
                element: None,
                ..Diagnostic::warning("", message)
            });
        }
    }
    json!(diagnostics).to_string()
}

/// A `sim_compiler::logic::Description` as JSON, or null if the block or the
/// logic cannot be read.
#[wasm_bindgen(js_name = describeLogic)]
#[must_use]
pub fn describe_logic(model: &str, id: &str, logic: &str) -> String {
    let found = || {
        let logic = serde_json::from_str(logic).ok()?;
        logic::describe(&load_model(model).ok()?, id, &logic)
    };
    json!(found()).to_string()
}

/// Like [`describe_logic`], for a function of the model with that ID.
#[wasm_bindgen(js_name = describeFunction)]
#[must_use]
pub fn describe_function(model: &str, id: &str, function: &str) -> String {
    let found = || {
        let function = serde_json::from_str(function).ok()?;
        let model = load_model(model).ok()?;
        Some(logic::describe_function(&model, id, &function))
    };
    json!(found()).to_string()
}

/// Like [`describe_logic`], for what runs in a state: its ID, and where in the
/// state it stands, such as `enter` or `arrows.0.steps`.
#[wasm_bindgen(js_name = describePart)]
#[must_use]
pub fn describe_part(model: &str, state: &str, setting: &str, logic: &str) -> String {
    let found = || {
        let logic = serde_json::from_str(logic).ok()?;
        let model = load_model(model).ok()?;
        let all = logic::Parts::of(&model).into_iter();
        let mut part = all.filter(|it| it.state == state && it.setting == setting);
        let part = logic::Part {
            logic: &logic,
            ..part.next()?
        };
        Some(logic::describe_part(&model, &part))
    };
    json!(found()).to_string()
}

#[wasm_bindgen]
extern "C" {
    /// Milliseconds, in a page as well as in a worker.
    #[wasm_bindgen(js_namespace = performance)]
    fn now() -> f64;
}

/// Runs the model for at least `least` and at most `most` milliseconds, and says
/// how long its logic took: a `sim_experiments::Timing` as JSON. It ends early at this many
/// entities or events. Fails with a JSON list of `Diagnostic`.
#[wasm_bindgen(js_name = timeLogic)]
pub fn time(
    model: &str,
    layout: &str,
    seed: u32,
    least: f64,
    most: f64,
    entities: f64,
    events: f64,
) -> Result<String, String> {
    let (program, _) = prepare(model, layout).map_err(|p| json!(p).to_string())?;
    let limits = Limits {
        entities: entities as u64,
        events: events as u64,
    };
    let timing =
        time_logic(program, seed.into(), now, least..most, limits).map_err(|e| problem(&e))?;
    Ok(to_json(&timing))
}

#[wasm_bindgen]
pub struct StudioRun {
    run: Watched,
    seed: u64,
    drawn: [u32; 3],
    /// How many agents to draw, and how many there are.
    crowd: [u32; 2],
}

#[wasm_bindgen]
impl StudioRun {
    /// Fails with a JSON list of `Diagnostic`.
    #[wasm_bindgen(constructor)]
    pub fn new(model: &str, layout: &str, seed: u32) -> Result<StudioRun, String> {
        let (program, _) = prepare(model, layout).map_err(|p| json!(p).to_string())?;
        let key = RunKey {
            seed: seed.into(),
            replication: 0,
        };
        Ok(Self {
            run: Watched::new(program, key),
            seed: key.seed,
            drawn: [0; 3],
            crowd: [0; 2],
        })
    }

    /// IDs in the order of [`Self::live`].
    #[must_use]
    pub fn ids(&self) -> String {
        let program = self.run.simulation().program();
        // The innermost states of the agents of each population, as at the end of
        // each sample of `history`.
        let mut crowds: Vec<(&String, Vec<&String>)> = Vec::new();
        for (block, state, _) in self.run.simulation().live_agents() {
            let block = &program.blocks[block as usize].id;
            let state = &program.states[state as usize].id;
            match crowds.last_mut() {
                Some((last, states)) if *last == block => states.push(state),
                _ => crowds.push((block, vec![state])),
            }
        }
        let crowds: Vec<_> = crowds
            .iter()
            .map(|(id, states)| json!({ "id": id, "states": states }))
            .collect();
        json!({
            "blocks": program.blocks.iter().map(|b| &b.id).collect::<Vec<_>>(),
            "links": program.links.iter().map(|l| &l.id).collect::<Vec<_>>(),
            "pools": program.pools.iter().map(|p| &p.id).collect::<Vec<_>>(),
            "types": program.types.iter().map(|t| &t.id).collect::<Vec<_>>(),
            "states": program.states.iter().map(|s| &s.id).collect::<Vec<_>>(),
            "crowds": crowds,
            "arrows": program.states.iter().map(|s| s.arrows.len()).collect::<Vec<_>>(),
        })
        .to_string()
    }

    /// Seconds since the start.
    #[must_use]
    pub fn now(&self) -> f64 {
        self.run.simulation().now().as_seconds()
    }

    #[must_use]
    pub fn length(&self) -> f64 {
        self.run.simulation().program().length.as_seconds()
    }

    /// Runs to a time in seconds, but not much further than `most` units of
    /// work, as `sim_core::engine::Simulation::run_for` counts them. False if it
    /// ended before that time. Fails with a JSON list of `Diagnostic`.
    #[wasm_bindgen(js_name = runFor)]
    pub fn run_for(&mut self, seconds: f64, most: f64) -> Result<bool, String> {
        let time = SimTime::from_seconds(seconds.max(0.0)).unwrap_or(SimTime(u64::MAX));
        // A cast keeps to the range of the integer.
        self.run.run_for(time, most as u64).map_err(|e| problem(&e))
    }

    /// Pauses the run at this many entities at once, and at this many events.
    #[wasm_bindgen(js_name = pauseAt)]
    pub fn pause_at(&mut self, entities: f64, events: f64) {
        self.run.pause_at(Limits {
            entities: entities as u64,
            events: events as u64,
        });
    }

    /// Why it paused, if it came to a limit: 1 for the events or 0 for the
    /// entities, and the element with most of them. Then it can go on.
    #[wasm_bindgen(js_name = takeFull)]
    pub fn take_full(&mut self) -> Option<Vec<u32>> {
        let full = self.run.take_full()?;
        Some(vec![u32::from(full.events), full.element])
    }

    /// How many events there were so far.
    #[must_use]
    pub fn events(&self) -> f64 {
        self.run.simulation().events() as f64
    }

    /// The number of the first line of the log that is still there, and of the
    /// one that comes next.
    #[wasm_bindgen(js_name = lineNumbers)]
    #[must_use]
    pub fn line_numbers(&self) -> Vec<f64> {
        let (first, next) = self.run.simulation().line_numbers();
        vec![first as f64, next as f64]
    }

    /// Keeps all lines of the log until `forgetLines`.
    #[wasm_bindgen(js_name = keepLines)]
    pub fn keep_lines(&mut self) {
        self.run.keep_lines();
    }

    #[wasm_bindgen(js_name = forgetLines)]
    pub fn forget_lines(&mut self) {
        self.run.forget_lines();
    }

    /// Runs one event. False at the end.
    pub fn step(&mut self) -> Result<bool, String> {
        self.run.step().map_err(|e| problem(&e))
    }

    /// For each block: waiting, working, blocked, finished, passed, the shares
    /// of time that its workers were busy and blocked, the average wait in
    /// seconds, the average that a Stop timer measured, how many gave
    /// up, how many can work now, and the number of a Schedule (or 1 while a
    /// Downtime goes on). NaN where there is none. Then the number on each link, the workers in
    /// use of each pool, and the shares of their time, and
    /// how many there are.
    #[must_use]
    pub fn live(&self) -> Vec<f64> {
        let run = self.run.simulation();
        let blocks = run.live_blocks().flat_map(|b| {
            let counts = [b.waiting, b.working, b.blocked, b.finished].map(f64::from);
            let [waiting, working, blocked, finished] = counts;
            let or_nan = |value: Option<f64>| value.unwrap_or(f64::NAN);
            [
                waiting,
                working,
                blocked,
                finished,
                b.passed as f64,
                or_nan(b.busy_share),
                or_nan(b.blocked_share),
                or_nan(b.waiting_time),
                or_nan(b.timed),
                b.gave_up as f64,
                or_nan(b.capacity.map(f64::from)),
                b.level,
            ]
        });
        let rest = run.live_links().chain(run.live_pools()).map(f64::from);
        let sizes = run.pool_sizes().map(f64::from);
        let all = blocks.chain(rest).chain(run.pool_shares());
        all.chain(sizes).collect()
    }

    /// For the drawing: for each block, how many can work now (NaN without a
    /// limit) and 1 while a Downtime goes on. For each pool, how many are in
    /// use, and how many there are.
    #[must_use]
    pub fn staff(&self) -> Vec<f32> {
        let run = self.run.simulation();
        let is_down = |b: usize| matches!(run.program().blocks[b].kind, Kind::Downtime(_));
        let blocks = run.live_blocks().enumerate().flat_map(|(i, b)| {
            let staff = b.capacity.map_or(f32::NAN, |count| count as f32);
            [staff, if is_down(i) { b.level as f32 } else { 0.0 }]
        });
        let pools = run.live_pools().zip(run.pool_sizes());
        let pools = pools.flat_map(|(used, size)| [used as f32, size as f32]);
        blocks.chain(pools).collect()
    }

    /// For heatmaps, since the end of the warm-up: how many waited at each block
    /// on average, and then how many set out on each link.
    #[must_use]
    pub fn heat(&self) -> Vec<f64> {
        let run = self.run.simulation();
        let waiting = run.live_blocks().map(|b| b.average_waiting);
        waiting
            .chain(run.link_trips().map(|trips| trips as f64))
            .collect()
    }

    /// Samples from number `from` on, as in `sim_experiments::Watched`.
    #[must_use]
    pub fn history(&self, from: usize) -> Vec<u32> {
        self.run.history(from).to_vec()
    }

    /// Entities to draw, 7 numbers each: slot, generation, element, place (plus
    /// 4 if it is a rush order, and 8 for each position in the types and then
    /// in the states of all types, from 1),
    /// index (on a conveyor: the share of the trip where it has to stand), and
    /// the start and end of its work or trip in seconds from now. If there are more than `most`, lines are cut
    /// short first, and then storages and links show an even part, always of
    /// the same entities.
    #[must_use]
    pub fn motion(&mut self, most: usize) -> Vec<f32> {
        let run = self.run.simulation();
        let now = run.now().as_seconds();
        let blocks = &run.program().blocks;
        let is_crowd = |element: u32| {
            let block = blocks.get(element as usize);
            block.is_some_and(|b| matches!(b.kind, Kind::Population(_)))
        };
        let flow = || (0..).zip(run.live_blocks()).filter(|it| !is_crowd(it.0));
        let in_flow: u32 = flow().map(|(_, b)| b.waiting + b.working + b.stored).sum();
        let others = in_flow + run.live_links().sum::<u32>();
        let agents: u32 = (0..)
            .zip(run.live_blocks())
            .filter(|it| is_crowd(it.0))
            .map(|(_, b)| b.working)
            .sum();
        // Agents leave half of the room to the others, if those need it.
        let for_agents = (most / 2).max(most.saturating_sub(others as usize));
        self.crowd = [(for_agents as u32).min(agents), agents];
        let most = most - self.crowd[0] as usize;
        let in_lines = |cut: u32| -> usize {
            let counts = flow().map(|(_, b)| {
                let all = [b.waiting, b.working + b.blocked, b.finished];
                all.map(|count| count.min(cut) as usize)
                    .iter()
                    .sum::<usize>()
            });
            counts.sum()
        };
        let mut cut = MOST_IN_LINE;
        while cut > 1 && in_lines(cut) > most / 2 {
            cut /= 2;
        }
        // Those that lie still leave half of the rest to those that move.
        let room = most.saturating_sub(in_lines(cut));
        let stored: usize = run.live_blocks().map(|b| b.stored as usize).sum();
        let moving: usize = run.live_links().map(|count| count as usize).sum();
        let of_stored = halvings(stored, (room / 2).max(room.saturating_sub(moving)));
        let of_moving = halvings(moving, room.saturating_sub(stored >> of_stored));
        let is_storage = |element: u32| {
            let block = blocks.get(element as usize);
            block.is_some_and(|b| matches!(b.kind, Kind::Storage(_)))
        };
        let mut drawn = 0;
        let mut all = Vec::new();
        run.seen(cut as usize, |e| {
            if is_crowd(e.element) {
                return;
            }
            if e.place == Where::Travelling {
                if !is_shown(e.slot, of_moving) {
                    return;
                }
                drawn += 1;
            } else if is_storage(e.element) {
                // Those on a machine always show.
                if e.place == Where::Waiting && !is_shown(e.slot, of_stored) {
                    return;
                }
                drawn += 1;
            }
            all.extend([
                e.slot as f32,
                // f32 is exact up to 2^24.
                (e.generation & 0xff_ffff) as f32,
                e.element as f32,
                {
                    let types = run.program().types.len() as u32;
                    let state = e.state.map(|state| types + state);
                    let kind = state.or(e.of).map_or(0, |at| at + 1);
                    (e.place as u32 + if e.rush { 4 } else { 0 } + 8 * kind) as f32
                },
                if e.place == Where::Travelling {
                    e.most as f32
                } else {
                    e.index as f32
                },
                (e.start.as_seconds() - now) as f32,
                (e.end.as_seconds() - now) as f32,
            ]);
        });
        self.drawn = [drawn, moving as u32, stored as u32];
        all
    }

    /// Vehicles to draw, 13 numbers each: the block of the Fleet, index, phase
    /// (as `sim_core::engine::Phase`, or 6 if it is stuck), link, slot of the
    /// entity on it (-1 for none), from where and to where on the floor in
    /// metres, the start and end of what it does in seconds from now, and the
    /// parts of its way that are done then, from 0 to 1. Exact, so that the
    /// renderer finds the same way over the paths. For the machines of a Storage, a
    /// place is the metres along the aisle and above the floor.
    #[must_use]
    pub fn vehicles(&self, most: usize) -> Vec<f64> {
        let run = self.run.simulation();
        let now = run.now().as_seconds();
        let or_none = |number: Option<u32>| number.map_or(-1.0, f64::from);
        let all = run.vehicles().chain(run.machines()).take(most);
        let all = all.flat_map(|it| {
            let stop = |stop: u32| match &run.program().blocks[it.fleet as usize].kind {
                Kind::Fleet(fleet) => fleet.stops[stop as usize],
                Kind::Storage(storage) => storage.position(stop),
                _ => (0.0, 0.0),
            };
            let [from, to] = [stop(it.from), stop(it.to)];
            [
                it.fleet.into(),
                it.index.into(),
                if it.is_stuck {
                    STUCK
                } else {
                    f64::from(it.phase as u8)
                },
                or_none(it.link),
                or_none(it.load),
                from.0,
                from.1,
                to.0,
                to.1,
                it.start.as_seconds() - now,
                it.end.as_seconds() - now,
                it.way.0,
                it.way.1,
            ]
        });
        all.collect()
    }

    /// How many entities on links and in storages were in the last
    /// [`Self::motion`], and how many there are on links and in storages. Then
    /// how many agents were in the last [`Self::agents`], and how many there are.
    #[must_use]
    pub fn drawn(&self) -> Vec<u32> {
        [&self.drawn[..], &self.crowd].concat()
    }

    /// Agents to draw, as many as [`Self::motion`] left room for, 10 numbers each:
    /// slot, generation, the block of the population, the position in the types and
    /// then in the states of all types, from 1, from where and to where in metres
    /// from the back left corner of their area, and the start and end of the walk
    /// in seconds from now.
    #[must_use]
    pub fn agents(&mut self) -> Vec<f32> {
        let run = self.run.simulation();
        let now = run.now().as_seconds();
        let [room, count] = self.crowd.map(|it| it as usize);
        let part = halvings(count, room);
        let types = run.program().types.len() as u32;
        let shown = run.agents().filter(|it| is_shown(it.slot, part));
        let all: Vec<f32> = shown
            .flat_map(|it| {
                let kind = it.state.map_or(it.of, |state| types + state) + 1;
                [
                    it.slot as f32,
                    (it.generation & 0xff_ffff) as f32,
                    it.element as f32,
                    kind as f32,
                    it.from.0 as f32,
                    it.from.1 as f32,
                    it.to.0 as f32,
                    it.to.1 as f32,
                    (it.start.as_seconds() - now) as f32,
                    (it.end.as_seconds() - now) as f32,
                ]
            })
            .collect();
        self.crowd[0] = (all.len() / 10) as u32;
        all
    }

    /// Goes up when [`Self::contacts`] changes.
    #[wasm_bindgen(js_name = contactsVersion)]
    #[must_use]
    pub fn contacts_version(&self) -> f64 {
        self.run.simulation().known_version() as f64
    }

    /// At most this many of the fixed links between agents who stand, 5 numbers
    /// each: the block of the population, and both ends in metres. More than that
    /// would only be a blot, so then there are none.
    #[must_use]
    pub fn contacts(&self, most: usize) -> Vec<f32> {
        let all: Vec<_> = self.run.simulation().known().take(most + 1).collect();
        if all.len() > most {
            return Vec::new();
        }
        let numbers = all
            .into_iter()
            .flat_map(|(block, a, b)| [f64::from(block), a.0, a.1, b.0, b.1].map(|it| it as f32));
        numbers.collect()
    }

    /// Where runs stop by themselves: a JSON list of `StopAt`. Elements that are
    /// gone are left out.
    #[wasm_bindgen(js_name = stopAt)]
    pub fn stop_at(&mut self, stops: &str) -> Result<(), String> {
        let stops: Vec<StopAt> = serde_json::from_str(stops).map_err(|e| e.to_string())?;
        let program = self.run.simulation().program();
        let blocks = program.blocks.iter().map(|b| &b.id);
        let links = program.links.iter().map(|l| &l.id);
        let states = program.states.iter().map(|s| &s.id);
        let ids: Vec<&String> = blocks.chain(links).chain(states).collect();
        let stops = (stops.into_iter())
            .map(|it| {
                let at = |id: String| ids.iter().position(|other| **other == id);
                Stop {
                    // Nothing has this number, so it never stops there.
                    element: (it.element).map(|id| at(id).map_or(u32::MAX, |i| i as u32)),
                    kinds: it.kinds,
                    number: it.number,
                    step: it.step,
                }
            })
            .collect();
        self.run.stop_at(stops);
        Ok(())
    }

    /// Why it stopped by itself, if it did: the position of the stop, the time,
    /// the element, the number of the entity, and 1 for a load. Then it can go on.
    #[wasm_bindgen(js_name = takeHit)]
    pub fn take_hit(&mut self) -> Option<Vec<f64>> {
        self.run.take_hit().map(|hit| {
            vec![
                hit.stop as f64,
                hit.time.as_seconds(),
                f64::from(hit.element),
                hit.number as f64,
                f64::from(u8::from(hit.load)),
            ]
        })
    }

    /// One entity as JSON, or null once it has left.
    #[must_use]
    pub fn about(&self, number: f64) -> String {
        let run = self.run.simulation();
        let program = run.program();
        let found = run.about(number as u64).map(|it| {
            let ids = |element: u32| {
                let element = element as usize;
                let link = || &program.links[element - program.blocks.len()].id;
                (program.blocks.get(element)).map_or_else(link, |b| &b.id)
            };
            let seen = it.seen.map(|seen| {
                let place = match seen.place {
                    Where::Waiting => "waiting",
                    Where::Working => "working",
                    Where::Finished => "finished",
                    Where::Travelling => "travelling",
                };
                json!({
                    "element": ids(seen.element), "place": place, "index": seen.index,
                    "slot": seen.slot, "generation": seen.generation & 0xff_ffff,
                })
            });
            let attributes = program.attributes.iter().zip(&it.attributes);
            json!({
                "number": it.number,
                "load": it.load,
                "created": it.created.as_seconds(),
                "rush": it.rush,
                "type": it.of.map(|of| &program.types[of as usize].id),
                "state": it.state.map(|state| &program.states[state as usize].id),
                "attributes": attributes.map(|(id, v)| (id.clone(), json!(v)))
                    .collect::<serde_json::Map<_, _>>(),
                "seen": seen,
            })
        });
        json!(found).to_string()
    }

    /// The number of the entity in a slot, or 0.
    #[must_use]
    pub fn number(&self, slot: u32, generation: u32) -> f64 {
        self.run.simulation().number_of(slot, generation) as f64
    }

    /// The newest lines before line `before`, 7 numbers each: line, time,
    /// element, what, number of the entity, seconds, and 1 for a load. `kinds` has a bit for each
    /// `What`. A negative element means all, and so does number 0.
    #[must_use]
    pub fn log(&self, before: f64, kinds: u32, element: i32, number: f64, most: usize) -> Vec<f64> {
        let wanted = u32::try_from(element).ok();
        (self.run.simulation().log(before as usize))
            .filter(|(_, l)| kinds >> (l.what as u8) & 1 == 1)
            .filter(|(_, l)| wanted.is_none_or(|e| e == l.element))
            .filter(|(_, l)| number == 0.0 || l.number as f64 == number)
            .take(most)
            .flat_map(|(line, l)| {
                let what = f64::from(l.what as u8);
                let [line, number] = [line as f64, l.number as f64];
                [
                    line,
                    l.time.as_seconds(),
                    f64::from(l.element),
                    what,
                    number,
                    l.seconds,
                    f64::from(u8::from(l.load)),
                ]
            })
            .collect()
    }

    /// The text that logic wrote in this line of the log.
    #[must_use]
    pub fn written(&self, line: f64) -> Option<String> {
        let text = self.run.simulation().written(line as usize);
        text.map(str::to_owned)
    }

    /// How many entities are in each state now, and then how often each arrow
    /// was taken: those of the first state, of the second and so on.
    #[must_use]
    pub fn states(&self) -> Vec<f64> {
        let run = self.run.simulation();
        let inside = run.live_states().map(f64::from);
        inside.chain(run.arrows_taken().map(|n| n as f64)).collect()
    }

    /// How often each step in the diagram of a block went on with yes and with
    /// no, from step 0, which does not exist.
    #[must_use]
    pub fn branches(&self, block: &str) -> Vec<f64> {
        let run = self.run.simulation();
        let at = run.program().blocks.iter().position(|b| b.id == block);
        let counts = at.map_or(&[][..], |at| run.branches(at as u32));
        counts.iter().flatten().map(|&n| n as f64).collect()
    }

    /// The same JSON as `jamlong run --json` with one replication, up to now.
    #[must_use]
    pub fn report(&self) -> String {
        to_json(&summarise(self.seed, &[self.run.simulation().report()]))
    }
}

/// How often to halve this many until they fit.
fn halvings(count: usize, room: usize) -> u32 {
    let fits = (0..31).find(|&n| count >> n <= room.max(1));
    fits.unwrap_or(31)
}

/// The highest bits of a mixed slot number are zero: for all, for half of them,
/// for a quarter and so on.
fn is_shown(slot: u32, halvings: u32) -> bool {
    let mixed = slot.wrapping_mul(0x9E37_79B1);
    u64::from(mixed) < 1 << (32 - halvings)
}

/// As in `sim_core::engine::Stop`, with the ID of the element.
#[derive(Deserialize)]
struct StopAt {
    element: Option<String>,
    kinds: u32,
    number: Option<u64>,
    step: Option<u32>,
}

fn problem(error: &RunError) -> String {
    json!([{
        "severity": "error",
        "element": error.elements.first(),
        "message": error.message,
        "setting": error.line.map(|_| "logic"),
        "line": error.line,
    }])
    .to_string()
}
