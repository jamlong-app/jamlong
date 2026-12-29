//! The states of each type, and the arrows between them.

use crate::logic::{self, Context, Parts, compile_formula, compile_part};
use crate::{At, Compiler};
use sim_core::program;
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{Arrow, EntityType, Settings, State, When};
use std::collections::BTreeMap;

type States = BTreeMap<String, State>;

impl Compiler<'_> {
    /// Every state that a block or an arrow can mean, in the order of the
    /// program.
    fn position(&self, id: &str) -> Option<u32> {
        let types = self.model.entity_types.values();
        let mut all = types.flat_map(|it| it.states.keys());
        all.position(|it| it == id).map(|at| at as u32)
    }

    /// The state in which entities of a type begin.
    pub(crate) fn first_state(&mut self, of: &str) -> Option<u32> {
        let EntityType { states, start, .. } = &self.model.entity_types[of];
        if states.is_empty() {
            return None;
        }
        let at = At {
            element: of,
            setting: "start",
        };
        match start {
            Some(start) if states.contains_key(start) => return self.position(start),
            Some(_) => self.error(at, "The state in which orders begin no longer exists"),
            None => self.error(at, "Choose the state in which orders of this type begin"),
        }
        None
    }

    /// The state that a setting of a block means.
    pub(crate) fn state(&mut self, element: &str, setting: &str, id: Option<&str>) -> u32 {
        let found = id.and_then(|id| self.position(id));
        if found.is_none() {
            let message = match id {
                Some(_) => "The state that it uses no longer exists",
                None => "Choose a state",
            };
            self.error(At { element, setting }, message);
        }
        found.unwrap_or(0)
    }

    pub(crate) fn states(&mut self, functions: &logic::Functions) -> Vec<program::State> {
        let model = self.model;
        let mut parts = Parts::of(model).into_iter();
        let mut part = |this: &mut Self, context: &Context| {
            let part = parts.next().expect("there is one for each");
            let (flow, problems) = compile_part(context, &part);
            this.diagnostics.extend(problems);
            (part.label, flow)
        };
        let mut all = Vec::new();
        for (of, (type_id, entity_type)) in (0..).zip(&model.entity_types) {
            let states = &entity_type.states;
            let context = Context::in_state(model, functions, type_id);
            for (id, state) in states {
                self.check_state(type_id, entity_type, id);
                let inside = state
                    .inside
                    .as_deref()
                    .filter(|it| states.contains_key(*it));
                let has_inside = states.values().any(|it| it.inside.as_deref() == Some(id));
                let start = state.start.as_deref().filter(|_| has_inside);
                let (_, enter) = part(self, &context);
                let (_, leave) = part(self, &context);
                let arrows = (state.arrows.iter().enumerate())
                    .map(|(i, arrow)| {
                        let (label, steps) = part(self, &context);
                        self.arrow(&context, states, (id, i, &label), arrow, steps)
                    })
                    .collect();
                let names = &functions.words().states;
                let name = names.iter().position(|it| it == state.name.trim());
                all.push(program::State {
                    id: id.clone(),
                    of,
                    name: name.unwrap_or(0) as u32,
                    inside: inside.and_then(|it| self.position(it)),
                    start: start.and_then(|it| self.position(it)),
                    enter,
                    leave,
                    arrows,
                });
            }
        }
        all
    }

    fn arrow(
        &mut self,
        context: &Context,
        states: &States,
        (id, i, label): (&str, usize, &str),
        arrow: &Arrow,
        steps: Option<program::Flow>,
    ) -> program::Arrow {
        let setting = |name: &str| format!("arrows.{i}.{name}");
        let wrong = |this: &mut Self, name: &str, message: &str| {
            let setting = &setting(name);
            let at = At {
                element: id,
                setting,
            };
            this.error(at, message);
        };
        if !states.contains_key(&arrow.to) {
            wrong(
                self,
                "to",
                "The state where this arrow leads no longer exists",
            );
        }
        let mut test = None;
        let lasting = arrow.when == When::Test;
        match &arrow.test {
            Some(source) => match compile_formula(context, label, source, true, lasting) {
                Ok(flow) => test = Some(flow),
                Err(message) => wrong(self, "test", &message),
            },
            None if lasting => wrong(self, "test", "Say when orders take this arrow"),
            None => {}
        }
        if arrow.stay && arrow.to != id {
            wrong(
                self,
                "to",
                "Only an arrow back to its own state can stay in it",
            );
        }
        let when = match &arrow.when {
            When::After { time } => program::When::After(self.sampler(id, &setting("when"), time)),
            When::Chance { hourly } => {
                let flow = compile_formula(context, label, hourly, false, true);
                program::When::Chance(flow.unwrap_or_else(|message| {
                    wrong(self, "when", &message);
                    program::Flow::default()
                }))
            }
            When::Test => program::When::Test,
            When::Message { text } => {
                let messages = &context.words().messages;
                let at = messages.iter().position(|it| it == text);
                if at.is_none() {
                    wrong(self, "when", "Enter the message that this arrow waits for");
                }
                program::When::Message(at.unwrap_or(0) as u32)
            }
            When::Arrives => {
                if !context.with_agents() {
                    let message = "Only agents of a Population go somewhere by themselves";
                    wrong(self, "when", message);
                }
                program::When::Arrives
            }
        };
        program::Arrow {
            to: self.position(&arrow.to).unwrap_or(0),
            stays: arrow.stay,
            when,
            test,
            back: arrow.back,
            steps,
        }
    }

    /// Its name, and how it stands among the others.
    fn check_state(&mut self, of: &str, entity_type: &EntityType, id: &str) {
        let EntityType { states, start, .. } = entity_type;
        let state = &states[id];
        let mut wrong = |setting, message: &str| {
            let at = At {
                element: id,
                setting,
            };
            self.error(at, message);
        };
        let name = state.name.trim();
        if name.is_empty() {
            wrong("name", "A state needs a name");
        }
        let mut others = states.iter().filter(|(it, _)| *it != id);
        if others.any(|(_, it)| it.name.trim() == name) && !name.is_empty() {
            wrong(
                "name",
                &format!("There are two states with the name {name}"),
            );
        }
        let mut around = state.inside.as_deref();
        for _ in 0..=states.len() {
            let Some(it) = around else { break };
            let Some(outer) = states.get(it) else {
                wrong("inside", "The state around this one no longer exists");
                break;
            };
            if it == id {
                wrong("inside", "This state is inside of itself");
                break;
            }
            around = outer.inside.as_deref();
        }
        let is_inside = |it: &State| it.inside.as_deref() == Some(id);
        if states.values().any(is_inside) {
            match state.start.as_deref().map(|it| states.get(it)) {
                Some(Some(it)) if is_inside(it) => {}
                Some(_) => wrong("start", "The state in which it begins is not inside of it"),
                None => wrong("start", "Choose which of the states inside comes first"),
            }
        }
        let begin_here = self
            .model
            .blocks
            .values()
            .any(|block| match &block.settings {
                Settings::Population(it) if it.others.is_some() && !block.off => {
                    it.entity_type.as_deref() == Some(of)
                        && (it.other_state.as_deref()).is_some_and(|it| is_within(states, it, id))
                }
                _ => false,
            });
        if !begin_here && !is_reached(states, start.as_deref(), id) {
            self.diagnostics.push(Diagnostic::warning(
                id,
                format!("No arrow leads to {name}, so nothing comes into it"),
            ));
        }
    }
}

/// Whether some way leads into a state, or into one inside of it.
fn is_reached(states: &States, first: Option<&str>, id: &str) -> bool {
    // Those that begin in it do not bring anybody into it.
    let outside = states.iter().filter(|(it, _)| !is_within(states, it, id));
    let arrows = outside.flat_map(|(_, it)| &it.arrows);
    let starts = states.values().filter_map(|it| it.start.as_deref());
    first
        .into_iter()
        .chain(starts)
        .chain(arrows.map(|it| it.to.as_str()))
        .any(|it| is_within(states, it, id))
}

/// Whether a state is this other one, or inside of it.
fn is_within<'a>(states: &'a States, mut state: &'a str, outer: &str) -> bool {
    // Ends even if states are inside of each other in a circle.
    for _ in 0..=states.len() {
        if state == outer {
            return true;
        }
        match states.get(state).and_then(|it| it.inside.as_deref()) {
            Some(it) => state = it,
            None => return false,
        }
    }
    false
}
