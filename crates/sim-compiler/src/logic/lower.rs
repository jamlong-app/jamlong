//! Checks the steps of a diagram, and turns them into instructions.

use super::words::{self, Expr, What, is_name, quote};
use super::{Context, reference};
use sim_core::program::{Binary, Field, Flow, Function, Hook, Op, Print};
use sim_schema::model::{self, LogicStep};
use std::collections::BTreeMap;

const DEEPEST: usize = 40;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Type {
    YesNo,
    Number,
    Text,
}

impl Type {
    const fn name(self) -> &'static str {
        match self {
            Self::YesNo => "yes or no",
            Self::Number => "a number",
            Self::Text => "a text",
        }
    }
}

/// Something wrong with a step.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Wrong {
    pub step: u32,
    pub message: String,
    /// Not in a diagram, but a script may do it.
    pub only_here: bool,
    pub is_warning: bool,
}

/// A message, and whether only a diagram has the problem.
type Fault = (String, bool);

fn fault<T>(message: impl Into<String>) -> Result<T, Fault> {
    Err((message.into(), false))
}

fn only_here<T>(message: impl Into<String>) -> Result<T, Fault> {
    Err((message.into(), true))
}

pub fn lower(
    context: &Context,
    hooks: &BTreeMap<model::Hook, Vec<LogicStep>>,
) -> (Flow, Vec<Wrong>) {
    let mut out = Lower {
        context,
        flow: Flow::default(),
        wrong: Vec::new(),
        hook: Hook::Arrive,
        step: 0,
        locals: Vec::new(),
    };
    for (hook, steps) in hooks {
        out.hook = super::hook(*hook);
        if !context.hooks.contains(hook) {
            if !steps.is_empty() {
                out.step += 1;
                let name = out.hook.name();
                out.note(&fault::<()>(format!("This object has no {name}")));
            }
            continue;
        }
        if steps.is_empty() {
            continue;
        }
        out.flow.starts[out.hook as usize] = Some(out.flow.code.len() as u32);
        out.locals.clear();
        out.steps(steps, 0);
        out.emit(Op::End);
    }
    (out.flow, out.wrong)
}

struct Lower<'a> {
    context: &'a Context<'a>,
    flow: Flow,
    wrong: Vec<Wrong>,
    hook: Hook,
    step: u32,
    /// Helper values that can be used here, with their place.
    locals: Vec<(String, u32, Type)>,
}

impl Lower<'_> {
    fn emit(&mut self, op: Op) {
        self.flow.code.push(op);
        self.flow.steps.push(self.step);
    }

    /// Where the next instruction goes.
    fn here(&self) -> u32 {
        self.flow.code.len() as u32
    }

    fn note(&mut self, result: &Result<(), Fault>) {
        if let Err((message, only_here)) = result {
            self.wrong.push(Wrong {
                step: self.step,
                message: message.clone(),
                only_here: *only_here,
                is_warning: false,
            });
        }
    }

    fn steps(&mut self, steps: &[LogicStep], depth: usize) {
        for step in steps {
            self.step += 1;
            if let LogicStep::If { test, yes, no } = step {
                self.decision(test, yes, no, depth);
            } else {
                let result = self.plain(step);
                self.note(&result);
            }
        }
    }

    fn decision(&mut self, test: &str, yes: &[LogicStep], no: &[LogicStep], depth: usize) {
        if depth > DEEPEST {
            let message = "There are too many decisions inside each other";
            return self.note(&fault(message));
        }
        let step = self.step;
        if yes.is_empty() && no.is_empty() {
            self.wrong.push(Wrong {
                step,
                message: "This decision does nothing, because both sides are empty".into(),
                only_here: false,
                is_warning: true,
            });
        }
        let test = self.formula(test, Type::YesNo);
        self.note(&test);
        let decide = self.here();
        self.emit(Op::Decide(0));
        let known = self.locals.len();
        self.steps(yes, depth + 1);
        self.locals.truncate(known);
        let jump = self.here();
        self.emit(Op::Jump(0));
        self.flow.code[decide as usize] = Op::Decide(self.here());
        self.steps(no, depth + 1);
        self.locals.truncate(known);
        self.flow.code[jump as usize] = Op::Jump(self.here());
    }

    fn plain(&mut self, step: &LogicStep) -> Result<(), Fault> {
        match step {
            LogicStep::If { .. } => unreachable!("handled by the caller"),
            LogicStep::Set { what, to } => self.set(what, to),
            LogicStep::Count { name } => {
                let name = self.name(name)?;
                self.emit(Op::Count(name));
                Ok(())
            }
            LogicStep::Record { name, value } => {
                let name = self.name(name)?;
                self.formula(value, Type::Number)?;
                self.emit(Op::Record(name));
                Ok(())
            }
            LogicStep::Print { value } => {
                let value = read(value)?;
                let print = if let What::Text(text) = &value.what {
                    Print::Text(self.text(text))
                } else {
                    match self.expr(&value)? {
                        Type::Number => Print::Number,
                        Type::YesNo => Print::YesNo,
                        Type::Text => return only_here("A diagram writes one text or one number"),
                    }
                };
                self.emit(Op::Print(print));
                Ok(())
            }
            LogicStep::Send { to } => self.send(to),
            LogicStep::Wait { time } => {
                self.takes_time()?;
                self.formula(time, Type::Number)?;
                self.emit(Op::Wait);
                Ok(())
            }
            LogicStep::Seize { pool, count } => {
                self.takes_time()?;
                let (pool, most) = self.pool(pool.as_deref())?;
                if *count == 0 {
                    return fault("Take at least 1");
                }
                if *count > most {
                    return fault(format!(
                        "It needs {count} at once, but there are never more than {most}"
                    ));
                }
                let each = *count;
                self.emit(Op::Seize { pool, each });
                Ok(())
            }
            LogicStep::Release { pool } => {
                let (pool, _) = self.pool(pool.as_deref())?;
                self.emit(Op::Release { pool });
                Ok(())
            }
        }
    }

    fn takes_time(&self) -> Result<(), Fault> {
        if self.hook == Hook::Arrive && self.context.has_line {
            Ok(())
        } else {
            fault("No time can pass here. Steps that take time go below \"Order arrives\"")
        }
    }

    fn pool(&self, id: Option<&str>) -> Result<(u32, u32), Fault> {
        let Some(id) = id else {
            return fault("Choose a Resource pool");
        };
        (self.context.pools)(id).ok_or(("This Resource pool no longer exists".into(), false))
    }

    fn name(&mut self, name: &str) -> Result<u32, Fault> {
        if name.trim().is_empty() {
            return fault("Enter a name for it");
        }
        Ok(self.text(name))
    }

    fn text(&mut self, text: &str) -> u32 {
        let texts = &mut self.flow.texts;
        let at = texts.iter().position(|it| it == text);
        at.unwrap_or_else(|| {
            texts.push(text.to_owned());
            texts.len() - 1
        }) as u32
    }

    fn set(&mut self, what: &str, to: &str) -> Result<(), Fault> {
        let target = read(what)?;
        match target.what {
            What::Field(key) => {
                let (field, wanted) = self.field(&key)?;
                if matches!(field, Field::Age | Field::Number | Field::Type) {
                    return fault(format!("{} can be read but not changed", reference(&key)));
                }
                self.formula(to, wanted)?;
                self.emit(Op::Set(field));
            }
            What::Name(name) if is_name(&name) => {
                let is_taken = Function::ALL.iter().any(|(_, it, ..)| *it == name)
                    || ["order", "math", "count", "record", "print", "send_to"].contains(&&*name);
                if is_taken {
                    return fault(format!("{name} already means something else"));
                }
                let found = self.locals.iter().rfind(|(it, ..)| *it == name).cloned();
                if let Some((_, at, wanted)) = found {
                    self.formula(to, wanted)?;
                    self.emit(Op::SetLocal(at));
                } else {
                    let value = read(to)?;
                    let kind = self.expr(&value)?;
                    if kind == Type::Text {
                        return only_here("A helper value is a number, or yes or no");
                    }
                    let at = self.flow.locals;
                    self.flow.locals += 1;
                    self.emit(Op::SetLocal(at));
                    self.locals.push((name, at, kind));
                }
            }
            _ => return fault("Only a value of the order or a helper value can be set"),
        }
        Ok(())
    }

    fn send(&mut self, to: &str) -> Result<(), Fault> {
        if !self.context.has_out {
            return fault("Orders leave the model here, so there is no exit");
        }
        if self.hook == Hook::Arrive && self.context.chooses_later {
            return fault(
                "It is too early to choose an exit here. Do that before the order leaves",
            );
        }
        let to = read(to)?;
        match &to.what {
            What::Text(text) if text == "shortest" => self.emit(Op::SendToShortest),
            What::Text(text) if text == "nearest" => self.emit(Op::SendToNearest),
            What::Text(_) => return fault("Send to a number, \"shortest\" or \"nearest\""),
            _ => {
                self.is_exit(&to)?;
                self.typed(&to, Type::Number)?;
                self.emit(Op::SendTo);
            }
        }
        Ok(())
    }

    /// If the number is known, it must be there.
    fn is_exit(&self, number: &Expr) -> Result<(), Fault> {
        let What::Number(number) = number.what else {
            return Ok(());
        };
        let exits = self.context.exits;
        if number.fract() == 0.0 && (1.0..=exits as f64).contains(&number) {
            return Ok(());
        }
        let links = if exits == 1 { "link" } else { "links" };
        fault(format!(
            "There is no exit {number}. This object has {exits} {links} going out"
        ))
    }

    fn formula(&mut self, source: &str, wanted: Type) -> Result<(), Fault> {
        let value = read(source)?;
        self.typed(&value, wanted)
    }

    fn typed(&mut self, value: &Expr, wanted: Type) -> Result<(), Fault> {
        let found = self.expr(value)?;
        if found == wanted {
            return Ok(());
        }
        let (wanted, found) = (wanted.name(), found.name());
        only_here(format!("This must be {wanted}, but it is {found}"))
    }

    fn field(&self, key: &str) -> Result<(Field, Type), Fault> {
        let at = self.context.keys.iter().position(|it| it == key);
        Ok(match key {
            "rush" => (Field::Rush, Type::YesNo),
            "age" => (Field::Age, Type::Number),
            "number" => (Field::Number, Type::Number),
            "type" => (Field::Type, Type::Text),
            "work_time" if self.hook == Hook::Start => (Field::WorkTime, Type::Number),
            "work_time" => return fault("order.work_time is only known before work starts"),
            _ => match at {
                Some(at) => (Field::Attribute(at as u32), Type::Number),
                None => {
                    return fault(format!(
                        "There is no {}. Add it to the attributes of the model",
                        reference(key)
                    ));
                }
            },
        })
    }

    fn expr(&mut self, value: &Expr) -> Result<Type, Fault> {
        match &value.what {
            What::Number(number) => self.emit(Op::Number(*number)),
            What::YesNo(yes) => {
                self.emit(Op::Number(f64::from(u8::from(*yes))));
                return Ok(Type::YesNo);
            }
            What::Text(text) => {
                let message = format!("The text {} has no use here", quote(text));
                return only_here(message);
            }
            What::Name(name) => {
                let found = self.locals.iter().rfind(|(it, ..)| it == name).cloned();
                let Some((_, at, kind)) = found else {
                    return fault(format!("{name} is not known here"));
                };
                self.emit(Op::Local(at));
                return Ok(kind);
            }
            What::Field(key) => {
                let (field, kind) = self.field(key)?;
                if kind == Type::Text {
                    let message = "Compare order.type with a name, such as order.type == \"Red\"";
                    return only_here(message);
                }
                self.emit(Op::Read(field));
                return Ok(kind);
            }
            What::Not(inner) => {
                self.typed(inner, Type::YesNo)?;
                self.emit(Op::Not);
                return Ok(Type::YesNo);
            }
            What::Negate(inner) => {
                self.typed(inner, Type::Number)?;
                self.emit(Op::Negate);
            }
            What::And(a, b) | What::Or(a, b) => {
                self.typed(a, Type::YesNo)?;
                let jump = self.here() as usize;
                self.emit(Op::End);
                self.typed(b, Type::YesNo)?;
                let to = self.here();
                self.flow.code[jump] = match value.what {
                    What::And(..) => Op::AndThen(to),
                    _ => Op::OrElse(to),
                };
                return Ok(Type::YesNo);
            }
            What::Binary(op, a, b) => return self.binary(*op, a, b),
            What::WholeDivide(a, b) => {
                self.typed(a, Type::Number)?;
                self.typed(b, Type::Number)?;
                self.emit(Op::Binary(Binary::Divide));
                self.emit(Op::Call(Function::Floor, 1));
            }
            What::Join(..) => return only_here("A diagram cannot join texts"),
            What::Call(name, values) => self.call(name, values)?,
        }
        Ok(Type::Number)
    }

    fn binary(&mut self, op: Binary, a: &Expr, b: &Expr) -> Result<Type, Fault> {
        let is_same = matches!(op, Binary::Equal | Binary::Different);
        if is_same {
            let is_type = |it: &Expr| matches!(&it.what, What::Field(key) if key == "type");
            let name = match (&a.what, &b.what) {
                (_, What::Text(name)) if is_type(a) => Some(name),
                (What::Text(name), _) if is_type(b) => Some(name),
                _ => None,
            };
            if let Some(name) = name {
                let at = self.context.types.iter().position(|it| it == name);
                let at = match at {
                    Some(at) => at as f64,
                    None if name.is_empty() => -1.0,
                    None => return only_here(format!("There is no type {}", quote(name))),
                };
                self.emit(Op::Read(Field::Type));
                self.emit(Op::Number(at));
                self.emit(Op::Binary(op));
                return Ok(Type::YesNo);
            }
            let kind = self.expr(a)?;
            self.typed(b, kind)?;
            self.emit(Op::Binary(op));
            return Ok(Type::YesNo);
        }
        self.typed(a, Type::Number)?;
        self.typed(b, Type::Number)?;
        self.emit(Op::Binary(op));
        Ok(match op {
            Binary::Less | Binary::AtMost | Binary::More | Binary::AtLeast => Type::YesNo,
            _ => Type::Number,
        })
    }

    fn call(&mut self, name: &str, values: &[Expr]) -> Result<(), Fault> {
        let known = Function::ALL.iter().find(|(_, it, ..)| *it == name);
        let Some(&(function, _, least, most)) = known else {
            let is_step = ["count", "record", "print", "send_to"].contains(&name);
            if is_step {
                return fault(format!("{name} is a step of its own, and gives no value"));
            }
            let message = format!("There is no function {name} for a diagram");
            // Luau has more than these.
            return if name.contains('.') {
                only_here(message)
            } else {
                fault(message)
            };
        };
        let count = values.len() as u32;
        if !(least..=most).contains(&count) {
            let message = match (least, most) {
                (0, 0) => format!("{name} takes no values. Write {name}()"),
                (1, 1) => format!("{name} takes 1 value"),
                _ if least == most => format!("{name} takes {least} values"),
                _ => format!("{name} takes {least} to {most} values"),
            };
            return fault(message);
        }
        for value in values {
            self.typed(value, Type::Number)?;
        }
        if matches!(function, Function::WaitingAt | Function::DistanceTo) {
            self.is_exit(&values[0])?;
        }
        self.emit(Op::Call(function, count));
        Ok(())
    }
}

fn read(formula: &str) -> Result<Expr, Fault> {
    words::formula(formula).map_err(|message| (message, false))
}
