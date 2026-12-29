//! A diagram as a script, and a script as a diagram.

use super::states::{Part, compile_part};
use super::words::{self, Expr, Problem, Statement, What};
use super::{Context, Functions, functions, hook, lower, lower_function, reference};
use serde::Serialize;
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{
    FunctionLogic, Goal, Hook, Logic, LogicStep, ModelDocument, Receiver, SharedFunction,
};
use std::collections::BTreeMap;

type Steps = BTreeMap<Hook, Vec<LogicStep>>;

const ALL: [Hook; 6] = [
    Hook::OnCreate,
    Hook::OnAct,
    Hook::OnArrive,
    Hook::OnStart,
    Hook::OnFinish,
    Hook::OnLeave,
];

/// Both views of the logic of one block or function, and what is wrong with it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Description<S = Steps> {
    /// Absent if it has steps that a script cannot do.
    pub script: Option<String>,
    /// Absent if it does what steps cannot show.
    pub steps: Option<S>,
    /// Why one of the two is absent.
    pub why: Option<String>,
    /// The script has comments, which a diagram does not keep.
    pub has_comments: bool,
    pub problems: Vec<Diagnostic>,
    /// What formulas can read from an entity here, such as `order.lines`.
    pub fields: Vec<String>,
}

/// `logic` as it would be for that block.
#[must_use]
pub fn describe(model: &ModelDocument, id: &str, logic: &Logic) -> Option<Description> {
    let block = model.blocks.get(id)?;
    let pools = |id: &str| {
        let pool = model.blocks.get(id)?;
        match &pool.settings {
            // The compiler of the whole model knows the most of a Schedule.
            sim_schema::model::Settings::ResourcePool(it) => {
                let most = if it.schedule.is_some() {
                    u32::MAX
                } else {
                    it.size
                };
                Some((0, most))
            }
            _ => None,
        }
    };
    let functions = functions(model).0;
    let context = Context::new(model, id, block, &functions, &pools);
    let (_, problems) = super::compile(&context, id, logic);
    let mut out = Description {
        script: None,
        steps: None,
        why: None,
        has_comments: false,
        problems,
        fields: fields(&context, context.hooks.contains(&Hook::OnStart)),
    };
    match logic {
        Logic::Steps(steps) => {
            out.steps = Some(steps.clone());
            match to_script(context.hooks, steps) {
                Ok(script) => out.script = Some(script),
                Err(why) => out.why = Some(why),
            }
        }
        Logic::Script(source) => {
            out.script = Some(source.clone());
            match to_steps(source, &functions) {
                Ok((steps, _)) => {
                    let wrong = lower(&context, &steps).1;
                    match wrong.iter().find(|it| it.only_here) {
                        Some(it) => out.why = Some(it.message.clone()),
                        None => out.steps = Some(steps),
                    }
                }
                Err(it) => out.why = Some(format!("Line {}: {}", it.line, it.message)),
            }
            let comments = words::script(source).map_or(Vec::new(), |it| it.comments);
            out.has_comments = comments.iter().any(|text| {
                !ALL.iter()
                    .any(|&hook| about(hook) == text || text == BEGINS)
            });
        }
    }
    Some(out)
}

/// What formulas can read from an entity.
fn fields(context: &Context, has_work: bool) -> Vec<String> {
    let has_states = !context.functions.words().states.is_empty();
    (["rush", "age", "number", "type"].into_iter())
        .chain(has_states.then_some("state"))
        .chain(has_work.then_some("work_time"))
        .chain(context.keys.iter().map(String::as_str))
        .map(reference)
        .collect()
}

/// `function` as it would be with that ID.
#[must_use]
pub fn describe_function(
    model: &ModelDocument,
    id: &str,
    function: &SharedFunction,
) -> Description<Vec<LogicStep>> {
    let mut model = model.clone();
    model.functions.insert(id.to_owned(), function.clone());
    let (functions, mut problems) = functions(&model);
    problems.retain(|it| it.element.as_deref() == Some(id));
    let context = Context::in_function(&model, &functions);
    let mut out = Description {
        script: None,
        steps: None,
        why: None,
        has_comments: false,
        problems,
        fields: fields(&context, true),
    };
    match &function.logic {
        FunctionLogic::Steps(steps) => {
            out.steps = Some(steps.clone());
            match body_of(&function.inputs, steps) {
                Ok(script) => out.script = Some(script),
                Err(why) => out.why = Some(why),
            }
        }
        FunctionLogic::Script(source) => {
            out.script = Some(source.clone());
            match to_body(source, &function.inputs, &functions) {
                Ok((steps, _)) => {
                    let wrong = lower_function(&context, &function.name, &function.inputs, &steps);
                    match wrong.iter().find(|it| it.only_here) {
                        Some(it) => out.why = Some(it.message.clone()),
                        None => out.steps = Some(steps),
                    }
                }
                Err(it) => out.why = Some(format!("Line {}: {}", it.line, it.message)),
            }
            out.has_comments = words::body(source).is_ok_and(|it| !it.1.is_empty());
        }
    }
    out
}

/// Steps that run in a state, as they would be with this logic.
#[must_use]
pub fn describe_part(model: &ModelDocument, part: &Part) -> Description<Vec<LogicStep>> {
    let functions = functions(model).0;
    let of = (model.entity_types.iter()).find(|(_, it)| it.states.contains_key(part.state));
    let of = of.map_or("", |it| it.0);
    let context = Context::in_state(model, &functions, of);
    let (_, problems) = compile_part(&context, part);
    let mut out = Description {
        script: None,
        steps: None,
        why: None,
        has_comments: false,
        problems,
        fields: fields(&context, false),
    };
    match part.logic {
        FunctionLogic::Steps(steps) => {
            out.steps = Some(steps.clone());
            match body_of(&[], steps) {
                Ok(script) => out.script = Some(script),
                Err(why) => out.why = Some(why),
            }
        }
        FunctionLogic::Script(source) => {
            out.script = Some(source.clone());
            match to_state(source, &functions) {
                Ok((steps, _)) => {
                    let wrong = lower::lower_state(&context, &part.label, &steps).1;
                    match wrong.iter().find(|it| it.only_here) {
                        Some(it) => out.why = Some(it.message.clone()),
                        None => out.steps = Some(steps),
                    }
                }
                Err(it) => out.why = Some(format!("Line {}: {}", it.line, it.message)),
            }
            out.has_comments = words::body(source).is_ok_and(|it| !it.1.is_empty());
        }
    }
    out
}

/// The steps of a function as a script, without its first and last line.
pub(super) fn body_of(inputs: &[String], steps: &[LogicStep]) -> Result<String, String> {
    let mut lines = Vec::new();
    write(steps, 1, &mut inputs.to_vec(), &mut lines)?;
    Ok(lines.join("\n") + "\n")
}

/// The same moment for an agent.
const BEGINS: &str = "When an agent begins";

const fn about(hook: Hook) -> &'static str {
    match hook {
        Hook::OnCreate => "After an order is created",
        Hook::OnArrive => "When an order arrives",
        Hook::OnStart => "Before work starts",
        Hook::OnFinish => "After work is done",
        Hook::OnLeave => "Before the order leaves",
        Hook::OnAct => "Each time all agents act",
    }
}

/// With an empty function for each moment without steps, as a place to begin.
fn to_script(hooks: &[Hook], steps: &Steps) -> Result<String, String> {
    let mut out = Vec::new();
    let is_crowd = hooks.contains(&Hook::OnAct);
    for &it in hooks {
        let about = match it {
            Hook::OnCreate if is_crowd => BEGINS,
            it => about(it),
        };
        let mut lines = vec![
            format!("-- {about}"),
            format!("function {}(order)", hook(it).name()),
        ];
        let none = Vec::new();
        let steps = steps.get(&it).unwrap_or(&none);
        write(steps, 1, &mut Vec::new(), &mut lines)?;
        lines.push("end".into());
        out.push(lines.join("\n"));
    }
    Ok(out.join("\n\n") + "\n")
}

fn write(
    steps: &[LogicStep],
    depth: usize,
    known: &mut Vec<String>,
    lines: &mut Vec<String>,
) -> Result<(), String> {
    let pad = "  ".repeat(depth);
    let before = known.len();
    for step in steps {
        let line = match step {
            LogicStep::If { .. } => {
                let mut word = "if";
                let mut rest = step;
                loop {
                    let LogicStep::If { test, yes, no } = rest else {
                        unreachable!("only decisions follow")
                    };
                    lines.push(format!("{pad}{word} {test} then"));
                    write(yes, depth + 1, known, lines)?;
                    match &no[..] {
                        [] => break,
                        [next @ LogicStep::If { .. }] => (word, rest) = ("elseif", next),
                        _ => {
                            lines.push(format!("{pad}else"));
                            write(no, depth + 1, known, lines)?;
                            break;
                        }
                    }
                }
                "end".into()
            }
            LogicStep::Set { what, to } => {
                let is_new = words::is_name(what) && !known.contains(what);
                if is_new {
                    known.push(what.clone());
                }
                let local = if is_new { "local " } else { "" };
                format!("{local}{what} = {to}")
            }
            LogicStep::Count { name } => format!("count({})", words::quote(name)),
            LogicStep::Record { name, value } => {
                format!("record({}, {value})", words::quote(name))
            }
            LogicStep::Print { value } => format!("print({value})"),
            LogicStep::Send { to } => format!("send_to({to})"),
            LogicStep::Message { text, to } => {
                let to = RECEIVERS.iter().find(|it| it.1 == *to);
                let to = to.filter(|it| it.1 != Receiver::Itself);
                let to = to.map_or(String::new(), |it| format!(", \"{}\"", it.0));
                format!("message({}{to})", words::quote(text))
            }
            LogicStep::Move { to, within } => match (to, within) {
                (Goal::Anywhere, _) => "move_to(\"anywhere\")".into(),
                (Goal::Nowhere, _) => "move_to(\"nowhere\")".into(),
                (Goal::Near, None) => "move_to(\"near\")".into(),
                (Goal::Near, Some(within)) => format!("move_to(\"near\", {within})"),
            },
            LogicStep::Create {} => "create()".into(),
            LogicStep::Remove {} => "remove()".into(),
            LogicStep::Wait { .. } | LogicStep::Seize { .. } | LogicStep::Release { .. } => {
                return Err("Scripts take no time, so a diagram with timed steps has none".into());
            }
            LogicStep::Call { function, values } => format!("{function}({})", values.join(", ")),
            LogicStep::Give { value } => format!("return {value}"),
        };
        lines.push(pad.clone() + &line);
    }
    known.truncate(before);
    Ok(())
}

/// With the line of each step, in the order of their numbers.
pub(super) fn to_steps(source: &str, functions: &Functions) -> Result<(Steps, Vec<u32>), Problem> {
    let script = words::script(source)?;
    let mut hooks = script.hooks;
    // Steps are numbered in the order of the moments.
    hooks.sort_by_key(|(hook, _)| *hook);
    let mut reader = ToSteps {
        source,
        functions,
        gives: false,
        known: Vec::new(),
        lines: Vec::new(),
    };
    let mut steps = Steps::new();
    for (found, body) in hooks {
        let body = reader.steps(&body)?;
        if !body.is_empty() {
            let at = ALL.into_iter().find(|&it| hook(it) == found);
            steps.insert(at.expect("they are the same moments"), body);
        }
    }
    Ok((steps, reader.lines))
}

/// Like [`to_steps`], for what stands inside a function.
pub(super) fn to_body(
    source: &str,
    inputs: &[String],
    functions: &Functions,
) -> Result<(Vec<LogicStep>, Vec<u32>), Problem> {
    let (body, _) = words::body(source)?;
    let mut reader = ToSteps {
        source,
        functions,
        gives: true,
        known: inputs.to_vec(),
        lines: Vec::new(),
    };
    let steps = reader.steps(&body)?;
    Ok((steps, reader.lines))
}

/// Like [`to_body`], for what runs in a state and gives nothing back.
pub(super) fn to_state(
    source: &str,
    functions: &Functions,
) -> Result<(Vec<LogicStep>, Vec<u32>), Problem> {
    let (body, _) = words::body(source)?;
    let mut reader = ToSteps {
        source,
        functions,
        gives: false,
        known: Vec::new(),
        lines: Vec::new(),
    };
    let steps = reader.steps(&body)?;
    Ok((steps, reader.lines))
}

/// What scripts call them.
const RECEIVERS: [(&str, Receiver); 5] = [
    ("itself", Receiver::Itself),
    ("contact", Receiver::Contact),
    ("contacts", Receiver::Contacts),
    ("anyone", Receiver::Anyone),
    ("everyone", Receiver::Everyone),
];

fn goal_of(value: &Expr) -> Option<Goal> {
    match &value.what {
        What::Text(text) if text == "anywhere" => Some(Goal::Anywhere),
        What::Text(text) if text == "near" => Some(Goal::Near),
        What::Text(text) if text == "nowhere" => Some(Goal::Nowhere),
        _ => None,
    }
}

struct ToSteps<'a> {
    source: &'a str,
    functions: &'a Functions,
    /// It is inside a function, which can give a value back.
    gives: bool,
    known: Vec<String>,
    lines: Vec<u32>,
}

fn problem<T>(line: u32, message: &str) -> Result<T, Problem> {
    let message = message.to_owned();
    Err(Problem { line, message })
}

impl ToSteps<'_> {
    /// Its text, on one line.
    fn text(&self, value: &Expr) -> Result<String, Problem> {
        let text = &self.source[value.span.0..value.span.1];
        if !text.contains('\n') {
            return Ok(text.to_owned());
        }
        if text.contains("--") {
            return problem(
                value.line,
                "A comment inside a formula has no place in a diagram",
            );
        }
        Ok(text.lines().map(str::trim).collect::<Vec<_>>().join(" "))
    }

    fn steps(&mut self, statements: &[Statement]) -> Result<Vec<LogicStep>, Problem> {
        let before = self.known.len();
        let steps = statements.iter().map(|it| self.step(it)).collect();
        self.known.truncate(before);
        steps
    }

    fn step(&mut self, statement: &Statement) -> Result<LogicStep, Problem> {
        match statement {
            Statement::If { arms, otherwise } => self.decision(arms, otherwise),
            Statement::Set {
                local,
                what,
                change,
                to,
            } => {
                self.lines.push(what.line);
                let name = self.text(what)?;
                if let What::Name(name) = &what.what {
                    let is_known = self.known.contains(name);
                    if *local && is_known {
                        return problem(
                            what.line,
                            "A second value with the same name has no step in a diagram",
                        );
                    }
                    if !*local && !is_known {
                        // Luau would look for it outside of the function.
                        let message = format!("Write \"local {name}\" for a value of your own");
                        return problem(what.line, &message);
                    }
                    if !is_known {
                        self.known.push(name.clone());
                    }
                }
                let mut value = self.text(to)?;
                if let Some(sign) = change {
                    let is_plain =
                        matches!(to.what, What::Number(_) | What::Field(_) | What::Name(_));
                    value = if is_plain {
                        format!("{name} {sign} {value}")
                    } else {
                        format!("{name} {sign} ({value})")
                    };
                }
                Ok(LogicStep::Set {
                    what: name,
                    to: value,
                })
            }
            Statement::Call(call) => {
                self.lines.push(call.line);
                self.call(call)
            }
            Statement::Return(value) => {
                if !self.gives {
                    return problem(value.line, "\"return\" has no step in a diagram like this");
                }
                self.lines.push(value.line);
                let value = self.text(value)?;
                Ok(LogicStep::Give { value })
            }
        }
    }

    fn decision(
        &mut self,
        arms: &[(Expr, Vec<Statement>)],
        otherwise: &[Statement],
    ) -> Result<LogicStep, Problem> {
        let ((test, yes), rest) = arms.split_first().expect("a decision has a condition");
        self.lines.push(test.line);
        let test = self.text(test)?;
        let yes = self.steps(yes)?;
        let no = if rest.is_empty() {
            self.steps(otherwise)?
        } else {
            vec![self.decision(rest, otherwise)?]
        };
        Ok(LogicStep::If { test, yes, no })
    }

    fn call(&self, call: &Expr) -> Result<LogicStep, Problem> {
        let What::Call(name, values) = &call.what else {
            unreachable!("the reader found a call")
        };
        Ok(match (name.as_str(), &values[..]) {
            ("count", [name]) if let What::Text(name) = &name.what => {
                LogicStep::Count { name: name.clone() }
            }
            ("record", [name, value]) if let What::Text(name) = &name.what => LogicStep::Record {
                name: name.clone(),
                value: self.text(value)?,
            },
            ("print", [value]) => LogicStep::Print {
                value: self.text(value)?,
            },
            ("send_to", [to]) => LogicStep::Send { to: self.text(to)? },
            ("message", [text]) if let What::Text(text) = &text.what => LogicStep::Message {
                text: text.clone(),
                to: Receiver::Itself,
            },
            ("message", [text, to])
                if let (What::Text(text), What::Text(to)) = (&text.what, &to.what)
                    && let Some(&(_, to)) = RECEIVERS.iter().find(|it| it.0 == to) =>
            {
                LogicStep::Message {
                    text: text.clone(),
                    to,
                }
            }
            ("move_to", [goal]) if let Some(to) = goal_of(goal) => {
                LogicStep::Move { to, within: None }
            }
            ("move_to", [goal, within]) if goal_of(goal) == Some(Goal::Near) => LogicStep::Move {
                to: Goal::Near,
                within: Some(self.text(within)?),
            },
            ("create", []) => LogicStep::Create {},
            ("remove", []) => LogicStep::Remove {},
            _ if self.functions.find(name).is_some() => LogicStep::Call {
                function: name.clone(),
                values: (values.iter())
                    .map(|it| self.text(it))
                    .collect::<Result<_, _>>()?,
            },
            _ => {
                let message = format!("{name} has no step in a diagram like this");
                return problem(call.line, &message);
            }
        })
    }
}
