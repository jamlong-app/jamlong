//! A diagram as a script, and a script as a diagram.

use super::states::{Part, compile_part};
use super::words::{self, Expr, Problem, Statement, What};
use super::{Context, Functions, functions, hook, lower, lower_function, reference};
use serde::Serialize;
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{FunctionLogic, Hook, Logic, LogicStep, ModelDocument, SharedFunction};
use std::collections::BTreeMap;

type Steps = BTreeMap<Hook, Vec<LogicStep>>;

const ALL: [Hook; 5] = [
    Hook::OnCreate,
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
    /// What formulas can read from an entity here, such as `entity.lines`.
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
            match to_script(context.hooks, steps, &functions.variables()) {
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
            out.has_comments = comments
                .iter()
                .any(|text| !ALL.iter().any(|&hook| about(hook) == text));
        }
    }
    Some(out)
}

/// What formulas can read from an entity.
fn fields(context: &Context, has_work: bool) -> Vec<String> {
    let has_states = !context.functions.words().states.is_empty();
    (["high_priority", "age", "number", "type"].into_iter())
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
            let known = [functions.variables(), function.inputs.clone()].concat();
            match body_of(known, steps) {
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
    let context = Context::in_state(model, &functions);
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
            match body_of(functions.variables(), steps) {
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
/// `known` are the names that it does not make: variables and inputs.
pub(super) fn body_of(mut known: Vec<String>, steps: &[LogicStep]) -> Result<String, String> {
    let mut lines = Vec::new();
    write(steps, 1, &mut known, &mut lines)?;
    Ok(lines.join("\n") + "\n")
}

const fn about(hook: Hook) -> &'static str {
    match hook {
        Hook::OnCreate => "After an entity is created",
        Hook::OnArrive => "When an entity arrives",
        Hook::OnStart => "Before processing starts",
        Hook::OnFinish => "After processing ends",
        Hook::OnLeave => "Before the entity leaves",
    }
}

/// With an empty function for each moment without steps, as a place to begin.
fn to_script(hooks: &[Hook], steps: &Steps, variables: &[String]) -> Result<String, String> {
    let mut out = Vec::new();
    for &it in hooks {
        let mut lines = vec![
            format!("-- {}", about(it)),
            format!("function {}(entity)", hook(it).name()),
        ];
        let none = Vec::new();
        let steps = steps.get(&it).unwrap_or(&none);
        write(steps, 1, &mut variables.to_vec(), &mut lines)?;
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
            LogicStep::Message { text } => format!("message({})", words::quote(text)),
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
        known: functions.variables(),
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
        known: [functions.variables(), inputs.to_vec()].concat(),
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
        known: functions.variables(),
        lines: Vec::new(),
    };
    let steps = reader.steps(&body)?;
    Ok((steps, reader.lines))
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
            ("message", [text]) if let What::Text(text) = &text.what => {
                LogicStep::Message { text: text.clone() }
            }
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
