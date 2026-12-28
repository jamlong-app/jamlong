//! What runs in the states of a type, and on the arrows between them.

use super::convert::to_state;
use super::lower::{Wrong, lower_formula, lower_state};
use super::{Context, about};
use sim_core::engine::check_function;
use sim_core::program::{self, Flow, Op};
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{FunctionLogic, ModelDocument, State, When};

/// Steps that a state runs at one moment.
#[derive(Clone, Debug, PartialEq)]
pub struct Part<'a> {
    /// The ID of the state.
    pub state: &'a str,
    /// Where it stands in the state: `enter`, `leave` or `arrows.0.steps`.
    pub setting: String,
    /// The moment, for people. No two parts of a model have the same.
    pub label: String,
    pub logic: &'a FunctionLogic,
}

/// All of them, in the order of the program.
pub struct Parts;

impl Parts {
    #[must_use]
    pub fn of(model: &ModelDocument) -> Vec<Part<'_>> {
        let mut all: Vec<Part> = Vec::new();
        for entity_type in model.entity_types.values() {
            let name = |id: &str| {
                let state = entity_type.states.get(id);
                state.map_or("", |it: &State| it.name.trim())
            };
            for (id, state) in &entity_type.states {
                let own = state.name.trim();
                let mut add = |setting: String, label: String, logic| {
                    let is_same = |it: &str| all.iter().any(|part| part.label == it);
                    let mut numbered = label.clone();
                    let mut count = 2;
                    while is_same(&numbered) {
                        numbered = format!("{label} ({count})");
                        count += 1;
                    }
                    all.push(Part {
                        state: id,
                        setting,
                        label: numbered,
                        logic,
                    });
                };
                add("enter".into(), format!("Coming into {own}"), &state.enter);
                add("leave".into(), format!("Leaving {own}"), &state.leave);
                for (i, arrow) in state.arrows.iter().enumerate() {
                    let label = format!("From {own} to {}", name(&arrow.to));
                    add(format!("arrows.{i}.steps"), label, &arrow.steps);
                }
            }
        }
        all
    }
}

/// The names that states have, without those that come again.
pub(super) fn names(model: &ModelDocument) -> Vec<String> {
    let states = model
        .entity_types
        .values()
        .flat_map(|it| it.states.values());
    once_each(states.map(|it| it.name.trim()))
}

/// The messages that arrows wait for.
pub(super) fn messages(model: &ModelDocument) -> Vec<String> {
    let states = model
        .entity_types
        .values()
        .flat_map(|it| it.states.values());
    let arrows = states.flat_map(|it| &it.arrows);
    once_each(arrows.filter_map(|arrow| match &arrow.when {
        When::Message { text } => Some(text.as_str()),
        _ => None,
    }))
}

fn once_each<'a>(all: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for it in all {
        if !it.is_empty() && !found.iter().any(|known| known == it) {
            found.push(it.to_owned());
        }
    }
    found
}

/// Ready to run, or nothing if there is nothing to do. With what is wrong.
pub fn compile_part(context: &Context, part: &Part) -> (Option<Flow>, Vec<Diagnostic>) {
    let problem = |line: Option<u32>, message: &str, is_warning| {
        let mut problem = about(part.state, line, message, is_warning);
        problem.setting = Some(part.setting.clone());
        problem
    };
    if part.logic.is_empty() {
        return (None, Vec::new());
    }
    match part.logic {
        FunctionLogic::Steps(steps) => {
            let (flow, wrong) = lower_state(context, &part.label, steps);
            let problems = wrong
                .iter()
                .map(|it| problem(Some(it.step), &it.message, it.is_warning));
            (Some(flow), problems.collect())
        }
        FunctionLogic::Script(source) => {
            let checked = check_function(&program::SharedFunction {
                name: part.label.clone(),
                inputs: Vec::new(),
                body: source.clone(),
            });
            if let Err((line, message)) = checked {
                return (None, vec![problem(line, &message, false)]);
            }
            let mut problems = Vec::new();
            // A mistake in a name shows here, and not only when a run gets there.
            if let Ok((steps, lines)) = to_state(source, context.functions) {
                let wrong = lower_state(context, &part.label, &steps).1;
                problems.extend(wrong.iter().filter(|it| !it.only_here).map(|it| {
                    let line = lines.get((it.step as usize).wrapping_sub(1)).copied();
                    problem(line, &it.message, it.is_warning)
                }));
            }
            let run = context.functions.script_of(&part.label).map(|function| {
                let script = Op::Shared {
                    function,
                    values: 0,
                    gives: false,
                };
                Flow {
                    code: vec![script, Op::End],
                    // The message of a script says where it is.
                    steps: vec![0; 2],
                    ..Flow::default()
                }
            });
            (run, problems)
        }
    }
}

/// A yes or no, or a number, that an arrow asks for.
pub fn compile_formula(
    context: &Context,
    label: &str,
    source: &str,
    is_test: bool,
    lasting: bool,
) -> Result<Flow, String> {
    let (flow, wrong) = lower_formula(context, label, source, is_test, lasting);
    let mut errors = wrong.into_iter().filter(|it: &Wrong| !it.is_warning);
    errors.next().map_or(Ok(flow), |it| Err(it.message))
}
