//! A diagram as a script, and a script as a diagram.

use super::words::{self, Expr, Problem, Statement, What};
use super::{Context, hook, lower, reference};
use serde::Serialize;
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{Hook, Logic, LogicStep, ModelDocument};
use std::collections::BTreeMap;

type Steps = BTreeMap<Hook, Vec<LogicStep>>;

const ALL: [Hook; 5] = [
    Hook::OnCreate,
    Hook::OnArrive,
    Hook::OnStart,
    Hook::OnFinish,
    Hook::OnLeave,
];

/// Both views of the logic of one block, and what is wrong with it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Description {
    /// Absent if it has steps that a script cannot do.
    pub script: Option<String>,
    /// Absent if it does what steps cannot show.
    pub steps: Option<Steps>,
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
    let context = Context::new(model, id, block, &pools);
    let (_, problems) = super::compile(&context, id, logic);
    let mut out = Description {
        script: None,
        steps: None,
        why: None,
        has_comments: false,
        problems,
        fields: (["rush", "age", "number", "type"].into_iter())
            .chain(
                context
                    .hooks
                    .contains(&Hook::OnStart)
                    .then_some("work_time"),
            )
            .chain(context.keys.iter().map(String::as_str))
            .map(reference)
            .collect(),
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
            match to_steps(source) {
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

const fn about(hook: Hook) -> &'static str {
    match hook {
        Hook::OnCreate => "After an order is created",
        Hook::OnArrive => "When an order arrives",
        Hook::OnStart => "Before work starts",
        Hook::OnFinish => "After work is done",
        Hook::OnLeave => "Before the order leaves",
    }
}

/// With an empty function for each moment without steps, as a place to begin.
fn to_script(hooks: &[Hook], steps: &Steps) -> Result<String, String> {
    let mut out = Vec::new();
    for &it in hooks {
        let mut lines = vec![
            format!("-- {}", about(it)),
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
            LogicStep::Wait { .. } | LogicStep::Seize { .. } | LogicStep::Release { .. } => {
                return Err("Scripts take no time, so a diagram with timed steps has none".into());
            }
        };
        lines.push(pad.clone() + &line);
    }
    known.truncate(before);
    Ok(())
}

/// With the line of each step, in the order of their numbers.
pub(super) fn to_steps(source: &str) -> Result<(Steps, Vec<u32>), Problem> {
    let script = words::script(source)?;
    let mut hooks = script.hooks;
    // Steps are numbered in the order of the moments.
    hooks.sort_by_key(|(hook, _)| *hook);
    let mut reader = ToSteps {
        source,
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

struct ToSteps<'a> {
    source: &'a str,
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
            _ => {
                let message = format!("{name} has no step in a diagram like this");
                return problem(call.line, &message);
            }
        })
    }
}
