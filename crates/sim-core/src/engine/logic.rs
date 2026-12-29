//! Runs what users add to a block: steps of a diagram as instructions, or a
//! script. Both use the same functions here, so the same logic gives the same
//! run (`docs/ARCHITECTURE.md` section 3).

use super::{ANY_EXIT, GOES_ON, Handle, NEAREST, NO_TYPE, Role, RunError, RunKey, SHORTEST};
use super::{Simulation, What, duration, seconds_between};
use crate::formula::{Known, check};
use crate::program::{self, Binary, Field, Flow, Function, Holds, Hook, Op, Print};
use crate::program::{SharedFunction, Words};
use crate::random::{Stream, StreamKey};
use crate::time::SimTime;
use sim_script::{HostFunction, Limits, Record, ScriptError, ScriptHost, Value, random_number};
use sim_stats::Observations;
use std::cell::RefCell;
use std::collections::{BTreeMap, VecDeque};
use std::rc::Rc;

/// Marks a block on the lists of pools when its timed steps ask, because the
/// block itself may ask as well.
pub(super) const IN_STEPS: u32 = 1 << 31;

const LIMITS: Limits = Limits {
    memory_bytes: 32 << 20,
    interrupt_checks: 1_000_000,
};
/// Of one block. A script that makes up names would fill the results.
const MOST_NAMES: usize = 100;
const MOST_LETTERS: usize = 200;
/// Scripts could make up new ones without end.
const MOST_TEXTS: usize = 100_000;
/// Of an entity that scripts know besides its attributes.
const FIELDS: [&str; 6] = [
    "high_priority",
    "age",
    "number",
    "type",
    "work_time",
    "state",
];
const OWN: usize = FIELDS.len();

/// What logic counted or recorded under one name.
#[derive(Clone, Debug, PartialEq)]
pub struct Tally {
    pub name: String,
    pub count: u64,
    /// Empty if it was only counted.
    pub values: Observations,
}

/// How long the logic of a block took at one moment, in the unit of the clock
/// that measured it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LogicTime {
    pub block: u32,
    pub hook: Hook,
    /// How often it ran.
    pub runs: u64,
    pub time: f64,
}

/// Measures logic. It never changes a run.
pub(super) struct Timer {
    clock: Box<dyn Fn() -> f64>,
    /// For each block, and then for each hook.
    spent: Vec<[(u64, f64); 5]>,
}

pub(super) struct Logic {
    runs: Runs,
    stream: Rc<RefCell<Stream>>,
    tallies: Vec<Tally>,
    /// How often each step went on with yes and with no, by number.
    branches: Vec<[u64; 2]>,
    /// In timed steps, first come first served.
    inside: VecDeque<Inside>,
}

enum Runs {
    /// With a host if it uses a function that is a script.
    Flow(Rc<Flow>, Option<Rc<Host>>),
    Script(Rc<Compiled>),
}

struct Compiled {
    host: Rc<Host>,
    hooks: Vec<Option<sim_script::Script>>,
    asks_exits: bool,
}

/// An entity between two steps.
struct Inside {
    entity: Handle,
    /// The next instruction.
    at: u32,
    locals: Vec<f64>,
    /// It waits for this many units of a pool.
    wants: Option<(u32, u32)>,
}

impl Logic {
    fn new(runs: Runs, key: RunKey, element: &str, steps: u32) -> Self {
        Self {
            runs,
            stream: Rc::new(RefCell::new(Stream::new(StreamKey {
                seed: key.seed,
                replication: key.replication,
                element,
                purpose: "logic",
            }))),
            tallies: Vec::new(),
            branches: vec![[0; 2]; steps as usize + 1],
            inside: VecDeque::new(),
        }
    }

    pub fn restart_statistics(&mut self) {
        self.tallies.clear();
        self.branches.fill([0; 2]);
    }

    pub fn tallies(&self) -> Vec<Tally> {
        let mut all = self.tallies.clone();
        all.sort_by(|a, b| a.name.cmp(&b.name));
        all
    }

    pub fn in_steps(&self) -> impl Iterator<Item = Handle> {
        self.inside.iter().map(|it| it.entity)
    }

    fn tally(&mut self, name: &str, value: Option<f64>) -> Result<(), String> {
        let short;
        let name = if name.len() > MOST_LETTERS {
            short = shorten(name);
            &short
        } else {
            name
        };
        let at = match self.tallies.iter().position(|it| it.name == name) {
            Some(at) => at,
            None if self.tallies.len() == MOST_NAMES => {
                return Err(format!(
                    "More than {MOST_NAMES} different names are counted here"
                ));
            }
            None => {
                self.tallies.push(Tally {
                    name: name.to_owned(),
                    count: 0,
                    values: Observations::default(),
                });
                self.tallies.len() - 1
            }
        };
        let tally = &mut self.tallies[at];
        tally.count += 1;
        if let Some(value) = value {
            tally.values.add(finite(value)?);
        }
        Ok(())
    }
}

/// What a script can ask for and do while it runs.
#[derive(Default)]
struct Context {
    stream: Option<Rc<RefCell<Stream>>>,
    time_of_day: f64,
    /// For each exit, how many wait there and how far it is.
    exits: Vec<(f64, f64)>,
    /// The names of the states that the entity is in, by position.
    states: Vec<u32>,
    done: Vec<Effect>,
}

enum Effect {
    Send(u32),
    Tally(String, Option<f64>),
    Print(String),
    Message(String),
}

struct Host {
    scripts: ScriptHost,
    context: Rc<RefCell<Context>>,
    order: Record,
    types: Vec<String>,
    states: Rc<[String]>,
    shared: Vec<sim_script::Script>,
    /// Whether a shared function asks for an exit.
    asks_exits: bool,
}

/// What is wrong with a script, and in which line.
type Wrong = (Option<u32>, String);

fn asks_exits(source: &str) -> bool {
    ["waiting_at", "distance_to"]
        .iter()
        .any(|name| source.contains(name))
}

impl Host {
    /// Fails if a shared function is wrong.
    fn new(words: &Words) -> Result<Self, Wrong> {
        let context = Rc::new(RefCell::new(Context::default()));
        let mut functions = Vec::new();
        // The others are part of the language.
        let own = Function::ALL
            .into_iter()
            .filter(|(_, name, ..)| !name.starts_with("math."));
        for (function, name, least, most) in own {
            let context = Rc::clone(&context);
            functions.push(HostFunction::new(name, move |args| {
                let numbers = args.iter().map(|it| match it {
                    Value::Number(number) => Some(*number),
                    _ => None,
                });
                let numbers: Option<Vec<f64>> = numbers.collect();
                let numbers = numbers.filter(|it| (least..=most).contains(&(it.len() as u32)));
                let numbers = numbers.ok_or_else(|| needs(name, least))?;
                let context = context.borrow();
                let Context { exits, stream, .. } = &*context;
                let mut stream = stream
                    .as_ref()
                    .ok_or_else(|| format!("{name} works only inside a function"))?
                    .borrow_mut();
                let exit = |number: usize| exits.get(number).copied();
                let value = evaluate(function, &numbers, &mut stream, context.time_of_day, &exit)?;
                Ok(Value::Number(value))
            }));
        }
        let mut act = |name: &'static str, effect: fn(&[Value]) -> Result<Effect, String>| {
            let context = Rc::clone(&context);
            functions.push(HostFunction::new(name, move |args| {
                context.borrow_mut().done.push(effect(args)?);
                Ok(Value::Nil)
            }));
        };
        act("send_to", |args| {
            let exit = match args {
                [Value::Number(number)] => exit_number(*number)?,
                [Value::Text(text)] if text == "shortest" => SHORTEST,
                [Value::Text(text)] if text == "nearest" => NEAREST,
                _ => {
                    return Err(
                        "send_to needs the number of an exit, \"shortest\" or \"nearest\"".into(),
                    );
                }
            };
            Ok(Effect::Send(exit))
        });
        act("count", |args| match args {
            [Value::Text(name)] => Ok(Effect::Tally(name.clone(), None)),
            _ => Err("count needs a name in quotes".into()),
        });
        act("record", |args| match args {
            [Value::Text(name), Value::Number(value)] => {
                Ok(Effect::Tally(name.clone(), Some(*value)))
            }
            _ => Err("record needs a name in quotes and a number".into()),
        });
        act("message", |args| match args {
            [Value::Text(text)] => Ok(Effect::Message(text.clone())),
            _ => Err("message needs a text in quotes".into()),
        });
        act("print", |args| {
            let words: Vec<_> = args.iter().map(show).collect();
            Ok(Effect::Print(words.join(" ")))
        });
        let states: Rc<[String]> = words.states.as_slice().into();
        let (names, source) = (Rc::clone(&states), Rc::clone(&context));
        functions.push(HostFunction::new("is_in", move |args| {
            let [Value::Text(name)] = args else {
                return Err("is_in needs the name of a state in quotes".into());
            };
            let Some(at) = names.iter().position(|it| it == name) else {
                return Err(format!("There is no state \"{name}\""));
            };
            Ok(Value::Bool(source.borrow().states.contains(&(at as u32))))
        }));
        let mut scripts = ScriptHost::new(LIMITS, &functions).expect("our own functions are right");
        let source = Rc::clone(&context);
        scripts.set_random(Box::new(move || {
            let context = source.borrow();
            // Outside of a function there is no order whose luck it could be.
            context.stream.as_ref().map_or(0, |s| s.borrow_mut().bits())
        }));
        let ours = "their names are ours";
        for (name, value) in &words.constants {
            let made = scripts.constant(name, &Value::Number(*value));
            made.expect(ours);
        }
        add_tables(&scripts, words);
        if !words.variables.is_empty() {
            let names: Vec<_> = words.variables.iter().map(|it| it.0.as_str()).collect();
            scripts.variables(&names).expect(ours);
        }
        let mut fields = FIELDS.to_vec();
        fields.extend(words.fields.iter().map(String::as_str));
        let order = scripts
            .record("entity", &fields)
            .map_err(|e| problem(&e, SCRIPT))?;
        let shared = (words.functions.iter())
            .map(|SharedFunction { name, inputs, body }| {
                let inputs: Vec<_> = inputs.iter().map(String::as_str).collect();
                let made = scripts.define(name, &inputs, body, ("entity", &order));
                made.map_err(|e| problem(&e, name))
            })
            .collect::<Result<_, _>>()?;
        Ok(Self {
            scripts,
            context,
            order,
            types: words.types.clone(),
            states,
            shared,
            asks_exits: words.functions.iter().any(|it| asks_exits(&it.body)),
        })
    }
}

/// Lets scripts look rows up. They keep their own copy of what is in them.
fn add_tables(scripts: &ScriptHost, words: &Words) {
    if words.tables.is_empty() {
        return;
    }
    let texts: Rc<[String]> = words.texts.as_slice().into();
    let at: BTreeMap<String, u32> = texts.iter().cloned().zip(0..).collect();
    let at = Rc::new(at);
    for table in &words.tables {
        let columns: Vec<_> = table.columns.iter().map(|it| it.0.as_str()).collect();
        let (texts, at, own) = (Rc::clone(&texts), Rc::clone(&at), table.clone());
        let find = move |key: &Value| {
            let number = match key {
                Value::Number(number) => Some(*number),
                Value::Bool(yes) => Some(yes_no(*yes)),
                Value::Text(text) => at.get(text).copied().map(f64::from),
                Value::Nil => None,
            };
            // A text is a number here as well, and must not find another key.
            let kind = own.key.map(|it| &own.columns[it as usize].1);
            let fits = match key {
                Value::Text(_) => matches!(kind, Some(Holds::Text | Holds::Choice(_))),
                Value::Bool(_) => matches!(kind, Some(Holds::YesNo)),
                _ => matches!(kind, Some(Holds::Number)),
            };
            let row = number.filter(|_| fits).and_then(|key| own.row(key));
            let row = row.ok_or_else(|| {
                own.no_row(&match key {
                    Value::Text(text) => format!("\"{text}\""),
                    other => show(other),
                })
            })?;
            Ok((own.columns.iter().zip(row))
                .map(|(column, &value)| to_script(&column.1, value, &texts))
                .collect())
        };
        let made = scripts.table(&table.name, &columns, find);
        made.expect("their names are ours");
    }
}

/// What a script sees of a value.
fn to_script(holds: &Holds, value: f64, texts: &[String]) -> Value {
    match holds {
        Holds::Number => Value::Number(value),
        Holds::YesNo => Value::Bool(value != 0.0),
        Holds::Text | Holds::Choice(_) => {
            Value::Text(texts.get(value as usize).cloned().unwrap_or_default())
        }
    }
}

/// The hooks that a script has, or what is wrong with it.
pub fn check_script(source: &str, words: &Words) -> Result<Vec<Hook>, Wrong> {
    let found = functions(&Host::new(words)?, source)?;
    let hooks = Hook::ALL.into_iter().zip(found);
    Ok(hooks.filter_map(|(hook, f)| f.map(|_| hook)).collect())
}

/// What is wrong with the script of a shared function.
pub fn check_function(function: &SharedFunction) -> Result<(), Wrong> {
    let words = Words {
        functions: vec![function.clone()],
        ..Words::default()
    };
    Host::new(&words).map(|_| ())
}

/// Whether logic already knows something by this name.
#[must_use]
pub fn is_taken(name: &str) -> bool {
    [
        "entity", "count", "record", "print", "send_to", "message", "is_in",
    ]
    .contains(&name)
        || Function::ALL.iter().any(|(_, it, ..)| *it == name)
        || Hook::ALL.iter().any(|it| it.name() == name)
        || sim_script::is_global(name)
}

fn functions(host: &Host, source: &str) -> Result<Vec<Option<sim_script::Script>>, Wrong> {
    let names = Hook::ALL.map(Hook::name);
    (host.scripts.functions(source, &names)).map_err(|e| problem(&e, SCRIPT))
}

/// What the script of a block is called in messages.
const SCRIPT: &str = "script";

/// Without the place, which hosts show in their own way. A line in another
/// script than `here` stays in the message.
fn problem(error: &ScriptError, here: &str) -> Wrong {
    let place = error.script.as_deref().zip(error.line);
    let start = place.map(|(script, line)| format!("{script}:{line}: "));
    let text = start.and_then(|start| error.message.strip_prefix(&start));
    let text = text.unwrap_or(&error.message);
    let text = if text.contains("readonly table") {
        "Only entity can be changed here. Write \"local\" before a value of your own"
    } else {
        text
    };
    let mut letters = text.chars();
    let first = letters.next().map(|c| c.to_ascii_uppercase());
    let text: String = first.into_iter().chain(letters).collect();
    match place {
        Some((script, line)) if script != here => (None, format!("{script}, line {line}: {text}")),
        _ => (error.line, text),
    }
}

impl Simulation {
    /// Before anything asks for them.
    pub(super) fn set_up_values(&mut self, key: RunKey) {
        let texts = &mut self.program.words.texts;
        if texts.is_empty() {
            texts.push(String::new());
        }
        self.text_at = texts.iter().cloned().zip(0..).collect();
        for at in 0..self.program.variables.len() {
            let (id, start) = &self.program.variables[at];
            let mut stream = Stream::new(StreamKey {
                seed: key.seed,
                replication: key.replication,
                element: id,
                purpose: "start",
            });
            let drawn = self.program.draw(*start, &mut stream, &[], &self.variables);
            let drawn = drawn.unwrap_or_else(|message| {
                self.failed.get_or_insert(RunError {
                    elements: vec![id.clone()],
                    message,
                    line: None,
                });
                0.0
            });
            self.variables.push(drawn);
        }
    }

    /// The number that stands for a text.
    fn text_number(&mut self, text: &str) -> Result<f64, String> {
        if let Some(&at) = self.text_at.get(text) {
            return Ok(at.into());
        }
        let texts = &mut self.program.words.texts;
        if texts.len() >= MOST_TEXTS {
            return Err(format!(
                "The entities have more than {} different texts",
                super::grouped(MOST_TEXTS as u64)
            ));
        }
        let at = texts.len() as u32;
        texts.push(text.to_owned());
        self.text_at.insert(text.to_owned(), at);
        Ok(at.into())
    }

    /// What an attribute or a variable holds. Nothing for other fields.
    fn holds(&self, field: Field) -> Option<&Holds> {
        let words = &self.program.words;
        match field {
            Field::Attribute(at) => words.holds.get(at as usize),
            Field::Variable(at) => words.variables.get(at as usize).map(|it| &it.1),
            _ => None,
        }
    }

    pub(super) fn set_up_logic(&mut self, key: RunKey) {
        let mut host: Option<Rc<Host>> = None;
        let mut host = |words: &Words| match &host {
            Some(host) => Ok(Rc::clone(host)),
            None => Host::new(words).map(|it| Rc::clone(host.insert(Rc::new(it)))),
        };
        for (at, block) in self.program.blocks.iter().enumerate() {
            let Some(logic) = &block.logic else { continue };
            let mut steps = 0;
            let words = &self.program.words;
            let runs = match logic {
                program::Logic::Flow(flow) => {
                    steps = flow.steps.iter().copied().max().unwrap_or(0);
                    let is_script = |op: &Op| matches!(op, Op::Shared { .. });
                    let host = (flow.code.iter().any(is_script)).then(|| host(words));
                    (host.transpose()).map(|host| Runs::Flow(Rc::new(flow.clone()), host))
                }
                program::Logic::Script(source) => host(words)
                    .and_then(|host| compile(&host, source))
                    .map(|it| Runs::Script(Rc::new(it))),
            };
            let runs = match runs {
                Ok(runs) => runs,
                Err((line, message)) => {
                    self.failed = Some(RunError {
                        elements: vec![block.id.clone()],
                        message,
                        line,
                    });
                    continue;
                }
            };
            self.blocks[at].logic = Some(Box::new(Logic::new(runs, key, &block.id, steps)));
        }
        let mut types: Vec<Option<Box<Logic>>> = Vec::new();
        for (of, entity_type) in (0..).zip(&self.program.types) {
            let states = self.program.states.iter().filter(|it| it.of == of);
            if entity_type.start.is_none() {
                types.push(None);
                continue;
            }
            let is_script = |op: &Op| matches!(op, Op::Shared { .. });
            let mut flows = states.flat_map(flows);
            let host =
                (flows.any(|it| it.code.iter().any(is_script))).then(|| host(&self.program.words));
            // The compiler looks at all scripts, so this does not happen.
            let host = host.and_then(Result::ok);
            let runs = Runs::Flow(Rc::default(), host);
            types.push(Some(Box::new(Logic::new(runs, key, &entity_type.id, 0))));
        }
        self.set_up_charts(key, types);
    }

    /// The logic of a block, or of the type that has a state.
    fn logic(&self, site: u32) -> &Logic {
        let logic = match self.blocks.get(site as usize) {
            Some(block) => block.logic.as_ref(),
            None => {
                let of = self.program.states[(site - self.first_state()) as usize].of;
                let charts = self.charts.as_ref().expect("there are states");
                charts.logic[of as usize].as_ref()
            }
        };
        logic.expect("it runs")
    }

    fn logic_mut(&mut self, site: u32) -> &mut Logic {
        let first_state = self.first_state();
        let logic = match self.blocks.get_mut(site as usize) {
            Some(block) => block.logic.as_mut(),
            None => {
                let of = self.program.states[(site - first_state) as usize].of;
                let charts = self.charts.as_mut().expect("there are states");
                charts.logic[of as usize].as_mut()
            }
        };
        logic.expect("it runs")
    }

    pub(super) fn type_tallies(&self, of: usize) -> Vec<Tally> {
        let charts = self.charts.as_ref();
        let logic = charts.and_then(|it| it.logic[of].as_ref());
        logic.map_or(Vec::new(), |it| it.tallies())
    }

    /// Runs steps that take no time and belong to no moment of a block. Returns
    /// the first helper value.
    pub(super) fn run_alone(
        &mut self,
        site: u32,
        flow: &Flow,
        hook: Hook,
        entity: Handle,
    ) -> Option<f64> {
        let mut state = Inside {
            entity,
            at: 0,
            locals: vec![0.0; flow.locals.max(1) as usize],
            wants: None,
        };
        match self.instructions(site, flow, hook, &mut state, &mut 0.0) {
            Ok(_) => Some(state.locals[0]),
            Err(message) => {
                self.fail_at_step(site, flow, state.at, message);
                None
            }
        }
    }

    /// Runs what a block has for this moment. Returns the time that the work
    /// takes, or nothing if the entity is now in timed steps.
    #[inline]
    pub(super) fn run_logic(
        &mut self,
        block: u32,
        hook: Hook,
        entity: Handle,
        work_time: f64,
    ) -> Option<f64> {
        // Most blocks have none, so this must cost next to nothing.
        if self.blocks[block as usize].logic.is_none() {
            return Some(work_time);
        }
        self.run_hook(block, hook, entity, work_time)
    }

    /// Measures the logic from now on. The clock can count in any unit.
    pub fn measure_logic(&mut self, clock: Box<dyn Fn() -> f64>) {
        let spent = vec![[(0, 0.0); 5]; self.blocks.len()];
        self.timer = Some(Box::new(Timer { clock, spent }));
    }

    /// Where there was logic to run since [`Self::measure_logic`].
    #[must_use]
    pub fn logic_times(&self) -> Vec<LogicTime> {
        let spent = self.timer.iter().flat_map(|it| (0..).zip(&it.spent));
        let all = spent.flat_map(|(block, hooks)| {
            (Hook::ALL.into_iter().zip(hooks)).map(move |(hook, &(runs, time))| LogicTime {
                block,
                hook,
                runs,
                time,
            })
        });
        all.filter(|it| it.runs > 0).collect()
    }

    /// Notes how long this takes, if somebody wants to know.
    fn timed<T>(
        &mut self,
        block: u32,
        hook: Hook,
        runs: u64,
        run: impl FnOnce(&mut Self) -> T,
    ) -> T {
        let began = self.timer.as_ref().map(|it| (it.clock)());
        let result = run(self);
        if let (Some(timer), Some(began)) = (&mut self.timer, began) {
            let time = (timer.clock)() - began;
            let spent = &mut timer.spent[block as usize][hook as usize];
            *spent = (spent.0 + runs, spent.1 + time);
        }
        result
    }

    #[inline(never)]
    fn run_hook(&mut self, block: u32, hook: Hook, entity: Handle, work_time: f64) -> Option<f64> {
        let logic = self.blocks[block as usize].logic.as_ref()?;
        let has_any = match &logic.runs {
            Runs::Flow(flow, _) => flow.starts[hook as usize].is_some(),
            Runs::Script(script) => script.hooks[hook as usize].is_some(),
        };
        if !has_any {
            return Some(work_time);
        }
        self.timed(block, hook, 1, |this| {
            let result = this.run_own(block, hook, entity, work_time);
            // A new entity comes into its first state right after this.
            if hook != Hook::Create {
                this.after_logic(entity);
            }
            result
        })
    }

    fn run_own(&mut self, block: u32, hook: Hook, entity: Handle, work_time: f64) -> Option<f64> {
        let logic = self.blocks[block as usize].logic.as_ref()?;
        match &logic.runs {
            Runs::Flow(flow, _) => {
                let at = flow.starts[hook as usize]?;
                let flow = Rc::clone(flow);
                let locals = vec![0.0; flow.locals as usize];
                self.run_steps(block, &flow, hook, (entity, at, locals), work_time)
            }
            Runs::Script(script) => {
                let script = Rc::clone(script);
                let result = self.run_script(block, &script, hook, entity, work_time);
                Some(result.unwrap_or_else(|(line, message)| {
                    self.fail(block, line, message);
                    work_time
                }))
            }
        }
    }

    pub(super) fn fail(&mut self, site: u32, line: Option<u32>, message: String) {
        // The first one explains the others.
        let elements = vec![self.id_of(site)];
        self.failed.get_or_insert(RunError {
            elements,
            message,
            line,
        });
    }

    fn fail_at_step(&mut self, site: u32, flow: &Flow, at: u32, message: String) {
        // The last one that began is the innermost.
        let is_there = |it: &&(String, u32, u32)| (it.1..it.2).contains(&at);
        let message = match flow.inside.iter().rfind(is_there) {
            Some((name, ..)) => format!("{name}: {message}"),
            None => message,
        };
        let step = Some(flow.steps[at as usize]).filter(|&it| it > 0);
        self.fail(site, step, message);
    }

    fn run_steps(
        &mut self,
        block: u32,
        flow: &Flow,
        hook: Hook,
        (entity, at, locals): (Handle, u32, Vec<f64>),
        mut work_time: f64,
    ) -> Option<f64> {
        let mut state = Inside {
            entity,
            at,
            locals,
            wants: None,
        };
        let result = self.instructions(block, flow, hook, &mut state, &mut work_time);
        match result {
            Ok(true) => Some(work_time),
            Ok(false) => {
                let logic = self.blocks[block as usize].logic.as_mut();
                logic.expect("it runs").inside.push_back(state);
                None
            }
            Err(message) => {
                self.fail_at_step(block, flow, state.at, message);
                Some(work_time)
            }
        }
    }

    /// Runs until the end, or false when time has to pass first. After an error,
    /// `state.at` is the instruction that failed.
    fn instructions(
        &mut self,
        block: u32,
        flow: &Flow,
        hook: Hook,
        state: &mut Inside,
        work_time: &mut f64,
    ) -> Result<bool, String> {
        const LEFT: &str = "the compiler puts a value there";
        let entity = state.entity;
        let mut stack: Vec<f64> = Vec::with_capacity(8);
        let stops = (self.watch.as_ref()).is_some_and(|watch| watch.has_stops_in_steps());
        let mut last = None;
        loop {
            let step = Some(flow.steps[state.at as usize]);
            let is_step = !matches!(flow.code[state.at as usize], Op::Jump(_) | Op::End);
            if stops && is_step && step != last {
                last = step;
                let now = self.now();
                if let (Some(watch), Some(step)) = (&mut self.watch, step) {
                    watch.step(now, block, entity, step);
                }
            }
            let mut next = state.at + 1;
            let mut pop = || stack.pop().expect(LEFT);
            match flow.code[state.at as usize] {
                Op::Number(value) => stack.push(value),
                Op::Local(at) => stack.push(state.locals[at as usize]),
                Op::Read(field) => stack.push(self.read(entity, field, *work_time)),
                Op::Name(field) => {
                    let at = self.read(entity, field, *work_time);
                    let words = &self.program.words;
                    let names = if field == Field::State {
                        &words.states
                    } else {
                        &words.types
                    };
                    // Without one it is -1, which is no position.
                    let name = names.get(at as usize).filter(|_| at >= 0.0);
                    let name = name.cloned().unwrap_or_default();
                    stack.push(self.text_number(&name)?);
                }
                Op::IsIn(name) => {
                    let charts = self.charts.as_ref();
                    let is_in = charts.is_some_and(|it| it.names(entity).any(|it| it == name));
                    stack.push(yes_no(is_in));
                }
                Op::Look { table, column } => {
                    let key = pop();
                    let words = &self.program.words;
                    let known = Known {
                        tables: &words.tables,
                        texts: &words.texts,
                        ..Known::default()
                    };
                    stack.push(known.look(table, column, key)?);
                }
                Op::Not => {
                    let value = pop();
                    stack.push(yes_no(value == 0.0));
                }
                Op::Negate => {
                    let value = pop();
                    stack.push(-value);
                }
                Op::Binary(op) => {
                    let (b, a) = (pop(), pop());
                    stack.push(binary(op, a, b));
                }
                Op::Call(function, count) => {
                    let values = stack.split_off(stack.len() - count as usize);
                    let now = self.time_of_day();
                    let exit = |at: usize| self.exit(block, at);
                    let mut stream = self.logic(block).stream.borrow_mut();
                    stack.push(evaluate(function, &values, &mut stream, now, &exit)?);
                }
                Op::AndThen(to) | Op::OrElse(to) => {
                    let stops = matches!(flow.code[state.at as usize], Op::OrElse(_));
                    if (*stack.last().expect(LEFT) != 0.0) == stops {
                        next = to;
                    } else {
                        stack.pop();
                    }
                }
                Op::Decide(to) => {
                    let no = pop() == 0.0;
                    if no {
                        next = to;
                    }
                    let step = flow.steps[state.at as usize];
                    let logic = self.blocks[block as usize].logic.as_mut();
                    logic.expect("it runs").branches[step as usize][usize::from(no)] += 1;
                    let what = if no { What::No } else { What::Yes };
                    self.say(block, what, entity, step.into());
                }
                Op::Choose(to) => {
                    if pop() == 0.0 {
                        next = to;
                    }
                }
                Op::Drop => {
                    pop();
                }
                Op::Shared {
                    function,
                    values,
                    gives,
                } => {
                    let values = stack.split_off(stack.len() - values as usize);
                    let of = (function, gives);
                    let result = self.call_shared(block, hook, entity, of, &values, work_time)?;
                    if gives {
                        stack.push(result);
                    }
                }
                Op::Jump(to) => next = to,
                Op::Set(field) => {
                    let value = pop();
                    self.write(entity, field, value, work_time)?;
                }
                Op::SetLocal(at) => state.locals[at as usize] = pop(),
                Op::SendTo => {
                    let exit = exit_number(pop())?;
                    self.perform(block, hook, entity, Effect::Send(exit))?;
                }
                Op::SendToShortest => {
                    self.perform(block, hook, entity, Effect::Send(SHORTEST))?;
                }
                Op::SendToNearest => self.perform(block, hook, entity, Effect::Send(NEAREST))?,
                Op::Count(name) => self.tally(block, &flow.texts[name as usize], None)?,
                Op::Record(name) => {
                    let value = pop();
                    self.tally(block, &flow.texts[name as usize], Some(value))?;
                }
                Op::Print(what) => {
                    let text = match what {
                        Print::Text(at) => flow.texts[at as usize].clone(),
                        Print::Number => show(&Value::Number(pop())),
                        Print::YesNo => show(&Value::Bool(pop() != 0.0)),
                        Print::Word => self.program.words.texts[pop() as usize].clone(),
                    };
                    self.perform(block, hook, entity, Effect::Print(text))?;
                }
                Op::Message(message) => self.tell(message),
                Op::Wait => {
                    let seconds = time(pop())?;
                    if seconds > 0.0 {
                        self.schedule(block, GOES_ON, entity, duration(seconds));
                        state.at = next;
                        return Ok(false);
                    }
                }
                Op::Seize { pool, each } => {
                    if !self.take_in_steps(block, entity, (pool, each)) {
                        state.wants = Some((pool, each));
                        state.at = next;
                        return Ok(false);
                    }
                }
                Op::Release { pool } => self.release(entity, pool),
                Op::End => return Ok(true),
            }
            state.at = next;
        }
    }

    /// Whoever asked first for this pool here gets it first.
    fn take_in_steps(&mut self, block: u32, entity: Handle, wants: (u32, u32)) -> bool {
        let logic = self.blocks[block as usize].logic.as_ref();
        let mut inside = logic.expect("it runs").inside.iter();
        let is_next = inside.all(|it| it.wants.is_none_or(|(pool, _)| pool != wants.0));
        if !is_next || !self.take_workers(block | IN_STEPS, Some(wants)) {
            return false;
        }
        self.entities.extra(entity).taken.push(wants);
        self.cost_use(block, entity, wants, false, true);
        true
    }

    /// Gives the first in timed steps what it waits for, if that is there.
    #[inline]
    pub(super) fn take_for_steps(&mut self, block: u32) -> bool {
        self.blocks[block as usize].in_steps > 0 && self.take_for_first(block)
    }

    #[inline(never)]
    fn take_for_first(&mut self, block: u32) -> bool {
        let Some(logic) = &self.blocks[block as usize].logic else {
            return false;
        };
        let mut asked = Vec::new();
        let mut wanted = Vec::new();
        for (at, it) in logic.inside.iter().enumerate() {
            if let Some(wants) = it.wants
                && !asked.contains(&wants.0)
            {
                asked.push(wants.0);
                wanted.push((at, it.entity, wants));
            }
        }
        for (at, entity, wants) in wanted {
            if self.take_workers(block | IN_STEPS, Some(wants)) {
                self.entities.extra(entity).taken.push(wants);
                self.cost_use(block, entity, wants, false, true);
                self.resume(block, at);
                return true;
            }
        }
        false
    }

    /// An entity has waited in its steps.
    pub(super) fn go_on_in_steps(&mut self, block: u32, entity: Handle) {
        let logic = self.blocks[block as usize].logic.as_ref();
        let mut inside = logic.expect("it runs").inside.iter();
        let at = inside.position(|it| it.entity == entity);
        self.resume(block, at.expect("only its steps let it go"));
        self.todo.push_back(block);
    }

    fn resume(&mut self, block: u32, at: usize) {
        let logic = self.blocks[block as usize].logic.as_mut();
        let logic = logic.expect("it runs");
        let state = logic.inside.remove(at).expect("the caller found it");
        let Runs::Flow(flow, _) = &logic.runs else {
            unreachable!("scripts take no time")
        };
        let flow = Rc::clone(flow);
        let entity = state.entity;
        let rest = (entity, state.at, state.locals);
        let done = self.timed(block, Hook::Arrive, 0, |this| {
            let done = this.run_steps(block, &flow, Hook::Arrive, rest, 0.0);
            this.after_logic(entity);
            done
        });
        if done.is_some() {
            self.blocks[block as usize].in_steps -= 1;
            self.join_line(block, entity);
        }
    }

    fn run_script(
        &mut self,
        block: u32,
        script: &Compiled,
        hook: Hook,
        entity: Handle,
        mut work_time: f64,
    ) -> Result<f64, Wrong> {
        let Some(function) = &script.hooks[hook as usize] else {
            return Ok(work_time);
        };
        let host = &script.host;
        let moment = (block, hook, entity);
        let asks = script.asks_exits;
        self.with_scripts(host, moment, asks, &mut work_time, |values| {
            (host.scripts).call_with_record(function, &host.order, values)
        })?;
        Ok(work_time)
    }

    /// Runs a function that is a script for a diagram. Returns the number that it
    /// gives back, or 0 if there is none and nobody asks.
    fn call_shared(
        &mut self,
        block: u32,
        hook: Hook,
        entity: Handle,
        (function, gives): (u32, bool),
        values: &[f64],
        work_time: &mut f64,
    ) -> Result<f64, String> {
        let Runs::Flow(_, Some(host)) = &self.logic(block).runs else {
            unreachable!("the diagram has this step")
        };
        let host = Rc::clone(host);
        let inputs: Vec<_> = values.iter().map(|&it| Value::Number(it)).collect();
        let script = &host.shared[function as usize];
        let moment = (block, hook, entity);
        let result = self.with_scripts(&host, moment, host.asks_exits, work_time, |values| {
            (host.scripts).call_defined(script, &inputs, &host.order, values)
        });
        match result.map_err(|(_, message)| message)? {
            Value::Number(number) => Ok(number),
            _ if !gives => Ok(0.0),
            _ => {
                let name = &self.program.words.functions[function as usize].name;
                Err(format!("{name} gives no number back"))
            }
        }
    }

    /// Lets scripts work with an entity, and then does what they asked for.
    fn with_scripts<T>(
        &mut self,
        host: &Host,
        (block, hook, entity): (u32, Hook, Handle),
        asks_exits: bool,
        work_time: &mut f64,
        run: impl FnOnce(&mut [Value]) -> Result<T, ScriptError>,
    ) -> Result<T, Wrong> {
        let stream = Rc::clone(&self.logic(block).stream);
        {
            let mut context = host.context.borrow_mut();
            context.stream = Some(stream);
            context.time_of_day = self.time_of_day();
            context.exits.clear();
            if asks_exits {
                let block_here = self.program.blocks.get(block as usize);
                let count = block_here.map_or(0, |it| it.exits.len());
                context
                    .exits
                    .extend((0..count).filter_map(|at| self.exit(block, at)));
            }
            context.done.clear();
            context.states.clear();
            if let Some(charts) = &self.charts {
                context.states.extend(charts.names(entity));
            }
        }
        let of = self.entities.get(entity).of;
        let number = |this: &mut Self, field| Value::Number(this.read(entity, field, *work_time));
        let mut values = vec![
            Value::Bool(self.entities.get(entity).rush),
            number(self, Field::Age),
            number(self, Field::Number),
            Value::Text(host.types.get(of as usize).cloned().unwrap_or_default()),
            match hook {
                Hook::Start => Value::Number(*work_time),
                _ => Value::Nil,
            },
            {
                let state = self.read(entity, Field::State, 0.0);
                // Without one it is -1, which is no position.
                let name = host.states.get(state as usize).filter(|_| state >= 0.0);
                Value::Text(name.cloned().unwrap_or_default())
            },
        ];
        let words = &self.program.words;
        let attributes = self.entities.all(entity).iter();
        values.extend(attributes.enumerate().map(|(at, &value)| {
            let holds = words.holds.get(at).unwrap_or(&Holds::Number);
            to_script(holds, value, &words.texts)
        }));
        let after = values.len();
        let variables = self.variables.iter().zip(&words.variables);
        values.extend(variables.map(|(&value, (_, holds))| to_script(holds, value, &words.texts)));
        let before = values.clone();
        let result = run(&mut values);
        // A move takes about 0.2 microseconds, a call 1, and 75 checks 1.
        self.work += 5 + host.scripts.last_checks() / 16;
        let done = {
            let mut context = host.context.borrow_mut();
            context.stream = None;
            std::mem::take(&mut context.done)
        };
        let result = result.map_err(|e| problem(&e, SCRIPT))?;
        for (at, (value, before)) in values.iter().zip(&before).enumerate() {
            // 0 and -0 are equal, but 1 // 0 and 1 // -0 are not.
            let is_same = match (value, before) {
                (Value::Number(a), Value::Number(b)) => a.to_bits() == b.to_bits(),
                _ => value == before,
            };
            if is_same {
                continue;
            }
            let field = match at {
                0 => Field::Rush,
                4 => Field::WorkTime,
                _ if at >= after => Field::Variable((at - after) as u32),
                OWN.. => Field::Attribute((at - OWN) as u32),
                _ => {
                    let name = FIELDS[at];
                    return Err((None, format!("entity.{name} can be read but not changed")));
                }
            };
            let value = match (value, field) {
                (Value::Bool(rush), Field::Rush) => yes_no(*rush),
                (_, Field::Rush) => {
                    return Err((None, "entity.high_priority is true or false".into()));
                }
                _ => {
                    let given = self.left_by_script(field, value);
                    given.map_err(|message| (None, message))?
                }
            };
            let written = self.write(entity, field, value, work_time);
            written.map_err(|message| (None, message))?;
        }
        for effect in done {
            let performed = self.perform(block, hook, entity, effect);
            performed.map_err(|message| (None, message))?;
        }
        Ok(result)
    }

    /// The number for what a script has left in an attribute or a variable.
    fn left_by_script(&mut self, field: Field, value: &Value) -> Result<f64, String> {
        let wants = match (self.holds(field), value) {
            (None | Some(Holds::Number), Value::Number(number)) => return Ok(*number),
            (Some(Holds::YesNo), Value::Bool(yes)) => return Ok(yes_no(*yes)),
            (Some(Holds::Text | Holds::Choice(_)), Value::Text(text)) => {
                return self.text_number(text);
            }
            (None | Some(Holds::Number), _) => "a number",
            (Some(Holds::YesNo), _) => "true or false",
            (Some(_), _) => "a text",
        };
        Err(match self.name_of(field) {
            Some(name) => format!("{name} must be {wants}"),
            None => format!("A value of an entity must be {wants}"),
        })
    }

    /// What formulas call an attribute or a variable.
    fn name_of(&self, field: Field) -> Option<String> {
        let words = &self.program.words;
        match field {
            Field::Attribute(at) => {
                let name = words.fields.get(at as usize)?;
                Some(format!("entity.{name}"))
            }
            Field::Variable(at) => words.variables.get(at as usize).map(|it| it.0.clone()),
            _ => None,
        }
    }

    fn read(&mut self, entity: Handle, field: Field, work_time: f64) -> f64 {
        let now = self.now();
        let found = self.entities.get(entity);
        match field {
            Field::Rush => yes_no(found.rush),
            Field::Age => seconds_between(found.created, now),
            Field::Number => found.number as f64,
            Field::Type if found.of == NO_TYPE => -1.0,
            Field::Type => found.of.into(),
            Field::State => {
                let charts = self.charts.as_ref();
                let name = charts.and_then(|it| it.names(entity).next_back());
                name.map_or(-1.0, f64::from)
            }
            Field::WorkTime => work_time,
            Field::Attribute(at) => self.entities.value(entity, at),
            Field::Variable(at) => self.variables[at as usize],
        }
    }

    fn write(
        &mut self,
        entity: Handle,
        field: Field,
        value: f64,
        work_time: &mut f64,
    ) -> Result<(), String> {
        let value = finite(value)?;
        if let Some(Holds::Choice(choices)) = self.holds(field)
            && !choices.contains(&(value as u32))
        {
            let texts = &self.program.words.texts;
            let list: Vec<_> = (choices.iter())
                .map(|&it| format!("\"{}\"", texts[it as usize]))
                .collect();
            let name = self.name_of(field).unwrap_or_default();
            let (last, others) = list.split_last().ok_or("There are no choices")?;
            return Err(if others.is_empty() {
                format!("{name} can only be {last}")
            } else {
                format!("{name} can only be {} or {last}", others.join(", "))
            });
        }
        match field {
            Field::Variable(at) => self.variables[at as usize] = value,
            Field::Rush => {
                let rush = &mut self.entities.get(entity).rush;
                if std::mem::replace(rush, value != 0.0) != *rush {
                    self.note_change();
                }
            }
            Field::WorkTime => *work_time = time(value)?,
            Field::Attribute(at) => {
                let now = &mut self.entities.values(entity)[at as usize];
                if std::mem::replace(now, value).to_bits() != value.to_bits() {
                    self.note_change();
                }
            }
            Field::Age | Field::Number | Field::Type | Field::State => {
                unreachable!("the compiler refuses it")
            }
        }
        Ok(())
    }

    fn perform(
        &mut self,
        block: u32,
        hook: Hook,
        entity: Handle,
        effect: Effect,
    ) -> Result<(), String> {
        match effect {
            Effect::Message(text) => {
                let mut all = (0..).zip(&self.program.words.messages);
                if let Some((message, _)) = all.find(|it| *it.1 == text) {
                    self.tell(message);
                }
            }
            Effect::Send(_) if block as usize >= self.blocks.len() => {
                return Err("A state has no exits. Do this in an object".into());
            }
            Effect::Send(exit) => {
                let exits = self.program.blocks[block as usize].exits.len() as u32;
                let role = self.blocks[block as usize].role;
                let chooses_later = matches!(role, Role::Step(_)) && hook == Hook::Arrive;
                if role == Role::Sink || chooses_later {
                    return Err("Entities cannot be sent to an exit at this moment".into());
                }
                if exit < NEAREST && exit >= exits {
                    let links = if exits == 1 { "link" } else { "links" };
                    return Err(format!(
                        "There is no exit {}. This object has {exits} {links} going out",
                        exit + 1
                    ));
                }
                debug_assert!(exit != ANY_EXIT);
                self.entities.get(entity).exit = exit;
            }
            Effect::Tally(name, value) => self.tally(block, &name, value)?,
            Effect::Print(text) => {
                let now = self.now();
                if let Some(watch) = &mut self.watch {
                    watch.write(now, block, entity, shorten(&text));
                }
            }
        }
        Ok(())
    }

    fn tally(&mut self, block: u32, name: &str, value: Option<f64>) -> Result<(), String> {
        self.logic_mut(block).tally(name, value)
    }

    fn time_of_day(&self) -> f64 {
        const DAY: u64 = 24 * 3600 * 1_000_000_000;
        SimTime((self.program.start.0 + self.now().0) % DAY).as_seconds()
    }

    /// How many wait at an exit, from 0, and how far it is.
    fn exit(&self, block: u32, at: usize) -> Option<(f64, f64)> {
        let block = self.program.blocks.get(block as usize)?;
        let link = *block.exits.get(at)?;
        let link = &self.program.links[link as usize];
        Some((self.line_behind(link.to).0.into(), link.length))
    }

    /// For a block with a diagram, how often each step went on with yes and
    /// with no. The first one is step 0, which does not exist.
    #[must_use]
    pub fn branches(&self, block: u32) -> &[[u64; 2]] {
        let logic = self.blocks[block as usize].logic.as_ref();
        logic.map_or(&[], |it| &it.branches)
    }

    /// The text that logic wrote in a line of the log.
    #[must_use]
    pub fn written(&self, line: usize) -> Option<&str> {
        self.watch.as_ref()?.written(line)
    }
}

fn compile(host: &Rc<Host>, source: &str) -> Result<Compiled, Wrong> {
    Ok(Compiled {
        host: Rc::clone(host),
        hooks: functions(host, source)?,
        asks_exits: host.asks_exits || asks_exits(source),
    })
}

pub(crate) fn evaluate(
    function: Function,
    values: &[f64],
    stream: &mut Stream,
    time_of_day: f64,
    exit: &dyn Fn(usize) -> Option<(f64, f64)>,
) -> Result<f64, String> {
    let at = |i: usize| values[i];
    let about_exit = || {
        let number = exit_number(at(0))?;
        exit(number as usize).ok_or_else(|| format!("There is no exit {}", at(0)))
    };
    check(function, values)?;
    Ok(match function {
        Function::Random => {
            let (low, high) = (values.first().copied(), values.get(1).copied());
            random_number(&mut || stream.bits(), low, high)?
        }
        Function::Exponential => stream.exponential(at(0)),
        Function::Uniform => stream.uniform_between(at(0), at(1)),
        Function::Triangular => stream.triangular(at(0), at(1), at(2)),
        Function::Normal => stream.normal(at(0), at(1)),
        Function::Lognormal => stream.lognormal(at(0), at(1)),
        Function::Gamma => stream.gamma(at(0), at(1)),
        Function::Erlang => stream.erlang(at(0), at(1) as u32),
        Function::Weibull => stream.weibull(at(0), at(1)),
        Function::Poisson => stream.poisson(at(0)),
        Function::Values => stream.one_of(values),
        Function::Seconds => at(0),
        Function::Minutes => at(0) * 60.0,
        Function::Hours => at(0) * 3600.0,
        Function::TimeOfDay => time_of_day,
        Function::WaitingAt => about_exit()?.0,
        Function::DistanceTo => about_exit()?.1,
        // As in Luau, also for something that is no number.
        Function::Min => (values.iter().copied())
            .reduce(|a, b| if b < a { b } else { a })
            .unwrap_or(0.0),
        Function::Max => (values.iter().copied())
            .reduce(|a, b| if b > a { b } else { a })
            .unwrap_or(0.0),
        Function::Floor => at(0).floor(),
        Function::Ceil => at(0).ceil(),
        Function::Round => at(0).round(),
        Function::Abs => at(0).abs(),
        Function::Sqrt => at(0).sqrt(),
    })
}

fn needs(name: &str, count: u32) -> String {
    match count {
        0 => format!("{name} takes no values"),
        1 => format!("{name} needs one number"),
        _ => format!("{name} needs {count} numbers"),
    }
}

/// The same as in Luau, bit for bit.
pub(crate) fn binary(op: Binary, a: f64, b: f64) -> f64 {
    match op {
        Binary::Add => a + b,
        Binary::Subtract => a - b,
        Binary::Multiply => a * b,
        Binary::Divide => a / b,
        Binary::Modulo => a - (a / b).floor() * b,
        Binary::Less => yes_no(a < b),
        Binary::AtMost => yes_no(a <= b),
        Binary::More => yes_no(a > b),
        Binary::AtLeast => yes_no(a >= b),
        Binary::Equal => yes_no(a == b),
        Binary::Different => yes_no(a != b),
    }
}

fn yes_no(yes: bool) -> f64 {
    f64::from(u8::from(yes))
}

pub(crate) fn finite(value: f64) -> Result<f64, String> {
    let message = "This gives no number. Is something divided by 0?";
    if value.is_finite() {
        Ok(value)
    } else {
        Err(message.into())
    }
}

/// The same limits as for times in settings.
fn time(seconds: f64) -> Result<f64, String> {
    if (0.0..1e10).contains(&seconds) {
        Ok(seconds)
    } else {
        Err(format!(
            "A time must be 0 or more, and not extremely large. This one is {seconds} s"
        ))
    }
}

/// From 1 for people, and from 0 for the engine.
fn exit_number(number: f64) -> Result<u32, String> {
    if number.fract() == 0.0 && (1.0..1e6).contains(&number) {
        Ok(number as u32 - 1)
    } else {
        Err(format!("There is no exit {number}"))
    }
}

fn show(value: &Value) -> String {
    match value {
        Value::Nil => "nil".into(),
        Value::Bool(yes) => yes.to_string(),
        // Enough digits for people, and none that only rounding made.
        Value::Number(number) => ((number * 1000.0).round() / 1000.0).to_string(),
        Value::Text(text) => text.clone(),
    }
}

fn shorten(text: &str) -> String {
    text.chars().take(MOST_LETTERS).collect()
}

/// All that runs in a state.
fn flows(state: &program::State) -> impl Iterator<Item = &Flow> {
    let arrows = state.arrows.iter().flat_map(|arrow| {
        let chance = match &arrow.when {
            program::When::Chance(hourly) => Some(hourly),
            _ => None,
        };
        chance.into_iter().chain(&arrow.test).chain(&arrow.steps)
    });
    state.enter.iter().chain(&state.leave).chain(arrows)
}
