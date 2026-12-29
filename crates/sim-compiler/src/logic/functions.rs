//! Functions of a model: logic with a name, which every block can use.

use super::convert::{body_of, to_body};
use super::states::{Parts, messages, names};
use super::{Context, about, lower_function, types, words};
use crate::data;
use sim_core::engine::{check_function, is_taken};
use sim_core::program::{self, Words};
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{FunctionLogic, LogicStep, ModelDocument};
use std::cell::RefCell;

/// The functions of a model that have a name, in the order of their IDs.
pub struct Functions {
    /// The steps of each one that is a diagram.
    steps: Vec<Option<Vec<LogicStep>>>,
    /// After those with a name come the scripts of states.
    words: Words,
    /// Texts that logic has besides those in the words.
    texts: RefCell<Vec<String>>,
}

/// A function as the logic of a block sees it.
pub(super) struct Known<'a> {
    /// Its position in the program.
    pub at: u32,
    pub inputs: &'a [String],
    /// Absent if it is a script.
    pub steps: Option<&'a [LogicStep]>,
}

impl Functions {
    pub(super) fn find(&self, name: &str) -> Option<Known<'_>> {
        let named = &self.words.functions[..self.steps.len()];
        let at = named.iter().position(|it| it.name == name)?;
        Some(Known {
            at: at as u32,
            inputs: &self.words.functions[at].inputs,
            steps: self.steps[at].as_deref(),
        })
    }

    /// The position of the script of a state, if this is one.
    pub(super) fn script_of(&self, label: &str) -> Option<u32> {
        let hidden = &self.words.functions[self.steps.len()..];
        let at = hidden.iter().position(|it| it.name == label)?;
        Some((self.steps.len() + at) as u32)
    }

    /// What scripts know. The body of a function with a mistake is empty.
    #[must_use]
    pub const fn words(&self) -> &Words {
        &self.words
    }

    /// The number that stands for a text during a run.
    pub(crate) fn text(&self, text: &str) -> u32 {
        let known = &self.words.texts;
        if let Some(at) = known.iter().position(|it| it == text) {
            return at as u32;
        }
        let mut more = self.texts.borrow_mut();
        let at = more.iter().position(|it| it == text);
        let at = at.unwrap_or_else(|| {
            more.push(text.to_owned());
            more.len() - 1
        });
        (known.len() + at) as u32
    }

    /// The names that logic can set without making a helper value.
    pub(super) fn variables(&self) -> Vec<String> {
        self.words.variables.iter().map(|it| it.0.clone()).collect()
    }

    #[must_use]
    pub fn into_words(self) -> Words {
        let mut words = self.words;
        words.texts.append(&mut self.texts.into_inner());
        words
    }
}

/// The functions of a model, and what is wrong with them.
#[must_use]
pub fn functions(model: &ModelDocument) -> (Functions, Vec<Diagnostic>) {
    let (words, mut problems) = data::words(model);
    let mut all = Functions {
        steps: Vec::new(),
        words: Words {
            types: types(model),
            states: names(model),
            messages: messages(model),
            ..words
        },
        texts: RefCell::default(),
    };
    let mut ids = Vec::new();
    for (id, function) in &model.functions {
        if let Err((setting, message)) = has_good_names(model, id) {
            problems.push(Diagnostic::error(Some(id), Some(setting), message));
            continue;
        }
        ids.push(id);
        all.steps.push(match &function.logic {
            FunctionLogic::Steps(steps) => Some(steps.clone()),
            FunctionLogic::Script(_) => None,
        });
        all.words.functions.push(program::SharedFunction {
            name: function.name.clone(),
            inputs: function.inputs.clone(),
            body: String::new(),
        });
    }
    // They can use each other, so all of them have to be there first.
    let bodies: Vec<_> = (ids.iter())
        .map(|&id| {
            let (body, wrong) = body(model, id, &all);
            problems.extend(wrong);
            body
        })
        .collect();
    for (function, body) in all.words.functions.iter_mut().zip(bodies) {
        function.body = body.unwrap_or_default();
    }
    for part in Parts::of(model) {
        if let FunctionLogic::Script(source) = part.logic
            && !part.logic.is_empty()
        {
            let mut function = program::SharedFunction {
                name: part.label,
                inputs: Vec::new(),
                body: source.clone(),
            };
            // Whoever looks at the state says what is wrong.
            if check_function(&function).is_err() {
                function.body.clear();
            }
            all.words.functions.push(function);
        }
    }
    (all, problems)
}

/// Whether it is the name of something that logic can change or use.
fn means_something(model: &ModelDocument, name: &str) -> bool {
    model.functions.values().any(|it| it.name == name)
        || model.variables.values().any(|it| it.name == name)
        || model.tables.values().any(|it| it.name == name)
}

/// The setting that is wrong, and why.
fn has_good_names(model: &ModelDocument, id: &str) -> Result<(), (&'static str, String)> {
    const HOW: &str = "Use letters, digits and _, such as walk_time";
    let function = &model.functions[id];
    let name = &function.name;
    let wrong = |message: String| Err(("name", message));
    if name.is_empty() {
        return wrong(format!("A function needs a name. {HOW}"));
    }
    if !words::is_name(name) {
        return wrong(format!(
            "\"{name}\" cannot be the name of a function. {HOW}"
        ));
    }
    if is_taken(name) {
        return wrong(format!("{name} already means something else"));
    }
    let mut others = model.functions.iter().filter(|(it, _)| *it != id);
    if others.any(|(_, it)| it.name == *name) {
        return wrong(format!("There are two functions with the name {name}"));
    }
    for (i, input) in function.inputs.iter().enumerate() {
        let message = if !words::is_name(input) {
            format!("\"{input}\" cannot be the name of an argument. {HOW}")
        } else if is_taken(input) || means_something(model, input) {
            format!("{input} already means something else")
        } else if function.inputs[..i].contains(input) {
            format!("There are two arguments with the name {input}")
        } else {
            continue;
        };
        return Err(("inputs", message));
    }
    Ok(())
}

/// Luau that does what the function does, if nothing is wrong with it.
fn body(model: &ModelDocument, id: &str, all: &Functions) -> (Option<String>, Vec<Diagnostic>) {
    let function = &model.functions[id];
    let context = Context::in_function(model, all);
    let check =
        |steps: &[LogicStep]| lower_function(&context, &function.name, &function.inputs, steps);
    match &function.logic {
        FunctionLogic::Steps(steps) => {
            let wrong = check(steps);
            let problems = (wrong.iter())
                .map(|it| {
                    let step = (it.step > 0).then_some(it.step);
                    about(id, step, &it.message, it.is_warning)
                })
                .collect();
            let is_good = wrong.iter().all(|it| it.is_warning);
            let known = [all.variables(), function.inputs.clone()].concat();
            let body = is_good.then(|| body_of(known, steps).ok());
            (body.flatten(), problems)
        }
        FunctionLogic::Script(source) => {
            let result = check_function(&program::SharedFunction {
                name: function.name.clone(),
                inputs: function.inputs.clone(),
                body: source.clone(),
            });
            if let Err((line, message)) = result {
                return (None, vec![about(id, line, &message, false)]);
            }
            let mut problems = Vec::new();
            // A mistake in a name shows here, and not only when a run gets there.
            if let Ok((steps, lines)) = to_body(source, &function.inputs, all) {
                let wrong = check(&steps);
                let wrong = wrong.iter().filter(|it| !it.only_here);
                problems.extend(wrong.map(|it| {
                    let line = lines.get((it.step as usize).wrapping_sub(1)).copied();
                    about(id, line, &it.message, it.is_warning)
                }));
            }
            (Some(source.clone()), problems)
        }
    }
}
