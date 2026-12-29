//! What users add to a block: checks it, runs diagrams as instructions, and
//! turns a diagram into a script and back.

mod convert;
mod functions;
mod lower;
mod states;
mod words;

pub use convert::{Description, describe, describe_function, describe_part};
pub use functions::{Functions, functions};

use lower::{lower, lower_function};
use sim_core::engine::check_script;
use sim_core::program;
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{Block, Hook, Logic, ModelDocument, Population, Settings, Space};
use sim_schema::spec::spec_of;
pub use states::{Part, Parts};
pub(crate) use states::{compile_formula, compile_part};

/// What logic can use at one block.
pub struct Context<'a> {
    hooks: &'static [Hook],
    /// What formulas call each attribute.
    keys: Vec<String>,
    /// The name of each type.
    types: Vec<String>,
    exits: usize,
    has_out: bool,
    /// Its own work decides about the exit, after an entity has arrived.
    chooses_later: bool,
    /// Timed steps can stand before its line.
    has_line: bool,
    /// Not at a block, but in a state of a type.
    in_state: bool,
    /// Of the entities here, if some of them can be agents.
    agents: Option<Agents>,
    functions: &'a Functions,
    /// The position of a pool, and the most that it ever has.
    pools: &'a dyn Fn(&str) -> Option<(u32, u32)>,
}

/// What the populations have in common whose agents can be here.
#[derive(Clone, Copy)]
struct Agents {
    /// They all act now and then, and look around again.
    act: bool,
    /// Some live in an area, where "near" needs a distance.
    in_area: bool,
}

impl Agents {
    fn of<'a>(mut populations: impl Iterator<Item = &'a Population>) -> Option<Self> {
        let first = populations.next()?;
        let mut found = Self {
            act: first.every.is_some(),
            in_area: first.space == Space::Area,
        };
        for it in populations {
            found.act &= it.every.is_some();
            found.in_area |= it.space == Space::Area;
        }
        Some(found)
    }
}

impl<'a> Context<'a> {
    pub fn new(
        model: &ModelDocument,
        id: &str,
        block: &Block,
        functions: &'a Functions,
        pools: &'a dyn Fn(&str) -> Option<(u32, u32)>,
    ) -> Self {
        let spec = spec_of(&block.settings);
        Self {
            hooks: spec.hooks,
            keys: keys(model),
            types: types(model),
            exits: model
                .connections
                .values()
                .filter(|it| it.from == id)
                .count(),
            has_out: spec.has_out,
            chooses_later: spec.hooks.contains(&Hook::OnLeave),
            has_line: spec.second_in.is_none()
                && spec.settings.iter().any(|s| s.key == "maxWaiting"),
            in_state: false,
            agents: match &block.settings {
                Settings::Population(it) => Agents::of(std::iter::once(it)),
                _ => None,
            },
            functions,
            pools,
        }
    }

    /// Inside a function, before anybody uses it: what is wrong only at some
    /// objects shows there.
    fn in_function(model: &ModelDocument, functions: &'a Functions) -> Self {
        Self {
            hooks: &[],
            keys: keys(model),
            types: types(model),
            exits: usize::MAX,
            has_out: true,
            chooses_later: false,
            has_line: false,
            in_state: false,
            agents: Some(Agents {
                act: true,
                in_area: false,
            }),
            functions,
            pools: &|_| None,
        }
    }

    /// Whether entities here can be agents of a population.
    pub(crate) const fn with_agents(&self) -> bool {
        self.agents.is_some()
    }

    /// What scripts know here.
    #[must_use]
    pub const fn words(&self) -> &program::Words {
        self.functions.words()
    }

    /// For the states of the type `of`.
    pub(crate) fn in_state(model: &ModelDocument, functions: &'a Functions, of: &str) -> Self {
        // Until a population has a type, it can be this one.
        let is_its = |it: &Population| match &it.entity_type {
            Some(it) if model.entity_types.contains_key(it) => it == of,
            _ => true,
        };
        let populations = (model.blocks.values()).filter_map(|block| match &block.settings {
            Settings::Population(it) if is_its(it) => Some(it),
            _ => None,
        });
        Self {
            agents: Agents::of(populations),
            exits: 0,
            has_out: false,
            in_state: true,
            ..Self::in_function(model, functions)
        }
    }
}

/// Texts in quotes with commas, if they are few enough to help.
fn short_list(all: &[String]) -> Option<String> {
    let quoted: Vec<_> = all.iter().map(|it| words::quote(it)).collect();
    (1..=6).contains(&all.len()).then(|| quoted.join(", "))
}

fn types(model: &ModelDocument) -> Vec<String> {
    let types = model.entity_types.values();
    types.map(|it| it.name.clone()).collect()
}

/// A problem in the logic of a block or function.
fn about(id: &str, line: Option<u32>, message: &str, is_warning: bool) -> Diagnostic {
    let mut problem = if is_warning {
        Diagnostic::warning(id, message.to_owned())
    } else {
        Diagnostic::error(Some(id), None, message.to_owned())
    };
    problem.setting = Some("logic".into());
    problem.line = line;
    problem
}

pub const fn hook(hook: Hook) -> program::Hook {
    match hook {
        Hook::OnCreate => program::Hook::Create,
        Hook::OnArrive => program::Hook::Arrive,
        Hook::OnStart => program::Hook::Start,
        Hook::OnFinish => program::Hook::Finish,
        Hook::OnLeave => program::Hook::Leave,
        Hook::OnAct => program::Hook::Act,
    }
}

/// What formulas call each attribute, in the order of their IDs: "Number of
/// lines" is `order.number_of_lines`. A name that cannot be written like that
/// stands in brackets as it is. The studio does the same (`logic.ts`).
#[must_use]
pub fn keys(model: &ModelDocument) -> Vec<String> {
    let names = model.attributes.values().map(|it| it.name.trim());
    let mut taken = ["rush", "age", "number", "type", "work_time", "state"]
        .map(str::to_owned)
        .to_vec();
    let mut all = Vec::new();
    for name in names {
        let short = short(name).filter(|it| !taken.contains(it));
        let mut key = short.unwrap_or_else(|| name.to_owned());
        let mut count = 2;
        while taken.contains(&key) {
            key = format!("{name} {count}");
            count += 1;
        }
        taken.push(key.clone());
        all.push(key);
    }
    all
}

fn short(name: &str) -> Option<String> {
    if !name.is_ascii() {
        return None;
    }
    let words = name.split(|c: char| !c.is_ascii_alphanumeric());
    let words: Vec<_> = (words.filter(|it| !it.is_empty()))
        .map(str::to_ascii_lowercase)
        .collect();
    Some(words.join("_")).filter(|it| words::is_name(it))
}

fn reference(key: &str) -> String {
    if words::is_name(key) {
        format!("order.{key}")
    } else {
        format!("order[{}]", words::quote(key))
    }
}

/// A block with logic that is ready to run, or what is wrong with it.
pub fn compile(
    context: &Context,
    id: &str,
    logic: &Logic,
) -> (Option<program::Logic>, Vec<Diagnostic>) {
    let about = |line, message: &str, is_warning| about(id, line, message, is_warning);
    match logic {
        Logic::Steps(hooks) => {
            let (flow, wrong) = lower(context, hooks);
            let problems = wrong
                .iter()
                .map(|it| about(Some(it.step), &it.message, it.is_warning));
            let has_steps = !flow.code.is_empty();
            (
                has_steps.then_some(program::Logic::Flow(flow)),
                problems.collect(),
            )
        }
        Logic::Script(source) => {
            if source.trim().is_empty() {
                return (None, Vec::new());
            }
            let found = match check_script(source, context.functions.words()) {
                Ok(found) => found,
                Err((line, message)) => return (None, vec![about(line, &message, false)]),
            };
            let mut problems = Vec::new();
            for hook in found {
                if !context.hooks.iter().any(|&it| self::hook(it) == hook) {
                    let name = hook.name();
                    let line = (1..)
                        .zip(source.lines())
                        .find(|(_, text)| text.contains(name));
                    let message = format!("This object has no {name}");
                    problems.push(about(line.map(|it| it.0), &message, false));
                }
            }
            // A mistake in a name shows here, and not only when a run gets there.
            if let Ok((hooks, lines)) = convert::to_steps(source, context.functions) {
                let wrong = lower(context, &hooks).1;
                let wrong = wrong.iter().filter(|it| !it.only_here);
                problems.extend(wrong.map(|it| {
                    let line = lines.get(it.step as usize - 1).copied();
                    about(line, &it.message, it.is_warning)
                }));
            }
            (Some(program::Logic::Script(source.clone())), problems)
        }
    }
}

/// Whether blocks of this kind can have logic.
#[must_use]
pub fn has_hooks(settings: &Settings) -> bool {
    !spec_of(settings).hooks.is_empty()
}
