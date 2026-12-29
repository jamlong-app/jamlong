//! Checks the steps of a diagram, and turns them into instructions.

use super::functions::Known;
use super::words::{self, Expr, What, is_name, quote};
use super::{Context, reference, short_list};
use sim_core::engine::is_taken;
use sim_core::formula::check;
use sim_core::program::{Binary, Field, Flow, Function, Holds, Hook, Op, Print};
use sim_schema::model::{self, LogicStep};
use std::collections::BTreeMap;

const DEEPEST: usize = 40;
/// Instructions of one block, because each use of a function repeats its steps.
const MOST_OPS: usize = 20_000;
/// Functions that one block uses, with those that they use.
const MOST_USED: usize = 1000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Type {
    YesNo,
    Number,
    Text,
}

impl Type {
    const fn of(holds: &Holds) -> Self {
        match holds {
            Holds::Number => Self::Number,
            Holds::YesNo => Self::YesNo,
            Holds::Text | Holds::Choice(_) => Self::Text,
        }
    }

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
    let mut out = Lower::new(context, Hook::Arrive);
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

/// What is wrong with the steps of a function, wherever it is used. A problem
/// with step 0 is about all of them.
pub fn lower_function(
    context: &Context,
    name: &str,
    inputs: &[String],
    steps: &[LogicStep],
) -> Vec<Wrong> {
    // Then the work time is known, and nothing is too early.
    let mut out = Lower::new(context, Hook::Start);
    out.within.push(name.to_owned());
    out.locals = out.places(inputs);
    out.body(steps);
    out.wrong
}

/// Steps that run in a state. `label` says when, for messages.
pub fn lower_state(context: &Context, label: &str, steps: &[LogicStep]) -> (Flow, Vec<Wrong>) {
    let mut out = Lower::new(context, Hook::Finish);
    out.steps(steps, 0);
    out.finish(label)
}

/// A formula that belongs to an arrow between states. Its value is the first
/// helper value. If it is `lasting`, nothing looks at it again before something
/// of the entity changes, so only that can decide.
pub fn lower_formula(
    context: &Context,
    label: &str,
    source: &str,
    is_test: bool,
    lasting: bool,
) -> (Flow, Vec<Wrong>) {
    let mut out = Lower::new(context, Hook::Finish);
    out.lasting = lasting;
    out.flow.locals = 1;
    let wanted = if is_test { Type::YesNo } else { Type::Number };
    let result = out.formula(source, wanted);
    out.note(&result);
    out.emit(Op::SetLocal(0));
    out.finish(label)
}

/// Whether every way through these steps gives a value back.
fn always_gives(steps: &[LogicStep]) -> bool {
    steps.iter().any(|step| match step {
        LogicStep::Give { .. } => true,
        LogicStep::If { yes, no, .. } => always_gives(yes) && always_gives(no),
        _ => false,
    })
}

struct Lower<'a> {
    context: &'a Context<'a>,
    flow: Flow,
    wrong: Vec<Wrong>,
    hook: Hook,
    step: u32,
    /// Helper values that can be used here, with their place.
    locals: Vec<(String, u32, Type)>,
    /// The functions whose steps these are, the innermost last.
    within: Vec<String>,
    /// The step of the block that uses the first one of them.
    used_by: Option<u32>,
    /// What the function gives back.
    gives: Option<Type>,
    /// Jumps to the end of the function.
    ends: Vec<usize>,
    /// Only what logic can change may decide here.
    lasting: bool,
}

impl<'a> Lower<'a> {
    fn new(context: &'a Context<'a>, hook: Hook) -> Self {
        Self {
            context,
            flow: Flow::default(),
            wrong: Vec::new(),
            hook,
            step: 0,
            locals: Vec::new(),
            within: Vec::new(),
            used_by: None,
            gives: None,
            ends: Vec::new(),
            lasting: false,
        }
    }

    fn finish(mut self, label: &str) -> (Flow, Vec<Wrong>) {
        self.emit(Op::End);
        let all = (label.to_owned(), 0, self.here());
        // Functions inside of it come after it.
        self.flow.inside.insert(0, all);
        (self.flow, self.wrong)
    }

    /// New places for the inputs of a function.
    fn places(&mut self, inputs: &[String]) -> Vec<(String, u32, Type)> {
        let start = self.flow.locals;
        self.flow.locals += inputs.len() as u32;
        (inputs.iter().zip(start..))
            .map(|(name, at)| (name.clone(), at, Type::Number))
            .collect()
    }

    /// The steps of a function.
    fn body(&mut self, steps: &[LogicStep]) {
        self.steps(steps, 0);
        if self.gives.is_some() && !always_gives(steps) {
            self.step = 0;
            self.note(&only_here(
                "On some ways through the steps, no value is given back",
            ));
        }
        let end = self.here();
        for jump in std::mem::take(&mut self.ends) {
            self.flow.code[jump] = Op::Jump(end);
        }
    }

    fn emit(&mut self, op: Op) {
        self.flow.code.push(op);
        self.flow.steps.push(self.used_by.unwrap_or(self.step));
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
        for (at, step) in steps.iter().enumerate() {
            self.step += 1;
            if always_gives(&steps[..at]) && !always_gives(&steps[..at - 1]) {
                self.wrong.push(Wrong {
                    step: self.step,
                    message: "This never runs, because a value is given back before".into(),
                    only_here: false,
                    // A script cannot even say this.
                    is_warning: !matches!(steps[at - 1], LogicStep::Give { .. }),
                });
            }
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
        let op = if self.within.is_empty() && !self.context.in_state {
            Op::Decide
        } else {
            Op::Choose
        };
        self.emit(op(0));
        let known = self.locals.len();
        self.steps(yes, depth + 1);
        self.locals.truncate(known);
        let jump = self.here();
        self.emit(Op::Jump(0));
        self.flow.code[decide as usize] = op(self.here());
        self.steps(no, depth + 1);
        self.locals.truncate(known);
        self.flow.code[jump as usize] = Op::Jump(self.here());
    }

    fn plain(&mut self, step: &LogicStep) -> Result<(), Fault> {
        let is_function = !self.within.is_empty();
        match step {
            LogicStep::Wait { .. } | LogicStep::Seize { .. } | LogicStep::Release { .. }
                if is_function =>
            {
                fault(
                    "A function takes no time and no resources. Do this in the object that uses it",
                )
            }
            LogicStep::Wait { .. } | LogicStep::Seize { .. } | LogicStep::Release { .. }
                if self.context.in_state =>
            {
                fault(
                    "These steps take no time and no resources. To let time pass, use an arrow \
                     that goes after a time",
                )
            }
            LogicStep::Call { function, values } => {
                let values: Vec<_> = (values.iter())
                    .map(|it| read(it))
                    .collect::<Result<_, _>>()?;
                let Some(known) = self.context.functions.find(function) else {
                    return fault(if function.is_empty() {
                        "Choose a function".into()
                    } else {
                        format!("There is no function {function}")
                    });
                };
                if known.steps.is_none() {
                    return self.script(function, &known, &values, false);
                }
                if self.inline(function, &known, &values)?.is_some() {
                    self.emit(Op::Drop);
                }
                Ok(())
            }
            LogicStep::Give { .. } if !is_function => {
                fault("Only a function can give a value back")
            }
            LogicStep::Give { value } => {
                let value = read(value)?;
                let found = self.expr(&value)?;
                let wanted = *self.gives.get_or_insert(found);
                if found != wanted {
                    let (wanted, found) = (wanted.name(), found.name());
                    return only_here(format!(
                        "The function gives {wanted} back at another place, and {found} here"
                    ));
                }
                self.ends.push(self.flow.code.len());
                self.emit(Op::Jump(0));
                Ok(())
            }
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
                        Type::Text => Print::Word,
                    }
                };
                self.emit(Op::Print(print));
                Ok(())
            }
            LogicStep::Send { to } => self.send(to),
            LogicStep::Message { text } => {
                if text.trim().is_empty() {
                    return fault("Enter the text of the message");
                }
                let messages = &self.context.functions.words().messages;
                if let Some(at) = messages.iter().position(|it| it == text) {
                    self.emit(Op::Message(at as u32));
                } else {
                    self.wrong.push(Wrong {
                        step: self.step,
                        message: format!("No arrow between states waits for {}", quote(text)),
                        only_here: false,
                        is_warning: true,
                    });
                }
                Ok(())
            }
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
            fault("No time can pass here. Steps that take time go below \"Entity arrives\"")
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
            What::Field(ref key) => {
                let (field, wanted) = self.field(key)?;
                if field == Field::State {
                    return fault(
                        "entity.state can be read but not changed. Send a message, and let an \
                         arrow wait for it",
                    );
                }
                if matches!(field, Field::Age | Field::Number | Field::Type) {
                    return fault(format!("{} can be read but not changed", reference(key)));
                }
                let value = read(to)?;
                self.typed(&value, wanted)?;
                self.is_choice(&target, &value)?;
                self.emit(Op::Set(field));
            }
            What::Name(ref name) if is_name(name) => {
                let name = name.clone();
                let words = self.context.functions.words();
                let is_table = words.tables.iter().any(|it| it.name == name);
                if is_taken(&name) || is_table || self.context.functions.find(&name).is_some() {
                    return fault(format!("{name} already means something else"));
                }
                let found = self.locals.iter().rfind(|(it, ..)| *it == name).cloned();
                if found.is_none()
                    && let Some((field, wanted)) = self.variable(&name)
                {
                    let value = read(to)?;
                    self.typed(&value, wanted)?;
                    self.is_choice(&target, &value)?;
                    self.emit(Op::Set(field));
                    return Ok(());
                }
                if found.is_none() && words.constants.iter().any(|it| it.0 == name) {
                    self.wrong.push(Wrong {
                        step: self.step,
                        message: format!(
                            "This makes a helper value. The parameter {name} stays the same during a run"
                        ),
                        only_here: false,
                        is_warning: true,
                    });
                }
                if let Some((_, at, wanted)) = found {
                    self.formula(to, wanted)?;
                    self.emit(Op::SetLocal(at));
                } else {
                    let value = read(to)?;
                    let kind = self.expr(&value)?;
                    let at = self.flow.locals;
                    self.flow.locals += 1;
                    self.emit(Op::SetLocal(at));
                    self.locals.push((name, at, kind));
                }
            }
            _ => {
                return fault(
                    "Only a value of the entity, a variable or a helper value can be set",
                );
            }
        }
        Ok(())
    }

    fn send(&mut self, to: &str) -> Result<(), Fault> {
        if self.context.in_state {
            return fault("A state has no exits. Choose the exit in an object");
        }
        if !self.context.has_out {
            return fault("Entities leave the model here, so there is no exit");
        }
        if self.hook == Hook::Arrive && self.context.chooses_later {
            return fault(
                "It is too early to choose an exit here. Do that before the entity leaves",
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

    /// A value of the whole model.
    fn variable(&self, name: &str) -> Option<(Field, Type)> {
        let variables = &self.context.functions.words().variables;
        let at = variables.iter().position(|it| it.0 == name)?;
        Some((Field::Variable(at as u32), Type::of(&variables[at].1)))
    }

    /// What an attribute or a variable can be, if it is a choice.
    fn choices(&self, of: &Expr) -> Option<&[u32]> {
        let words = self.context.functions.words();
        let holds = match &of.what {
            What::Field(key) => {
                let at = self.context.keys.iter().position(|it| it == key)?;
                words.holds.get(at)?
            }
            What::Name(name) if !self.locals.iter().any(|it| it.0 == *name) => {
                &words.variables.iter().find(|it| it.0 == *name)?.1
            }
            _ => return None,
        };
        match holds {
            Holds::Choice(choices) => Some(choices),
            _ => None,
        }
    }

    /// If `value` is a text in quotes, it must be one of what `of` can be.
    fn is_choice(&self, of: &Expr, value: &Expr) -> Result<(), Fault> {
        let (Some(choices), What::Text(text)) = (self.choices(of), &value.what) else {
            return Ok(());
        };
        let texts = &self.context.functions.words().texts;
        let all: Vec<_> = (choices.iter())
            .map(|&it| texts[it as usize].clone())
            .collect();
        if all.contains(text) {
            return Ok(());
        }
        let what = match &of.what {
            What::Field(key) => reference(key),
            What::Name(name) => name.clone(),
            _ => unreachable!("only these have choices"),
        };
        fault(match short_list(&all) {
            Some(all) => format!("{what} is never {}, only {all}", quote(text)),
            None => format!("{what} is never {}", quote(text)),
        })
    }

    /// Looks a value up in a table.
    fn cell(&mut self, table: &str, key: &Expr, column: &str) -> Result<Type, Fault> {
        let words = self.context.functions.words();
        let tables = &words.tables;
        let Some(at) = tables.iter().position(|it| it.name == table) else {
            return fault(format!("There is no table {table}"));
        };
        let found = &tables[at];
        let Some(by) = found.key else {
            return fault(format!(
                "Rows of {table} cannot be looked up, because none of its columns is the key"
            ));
        };
        let Some(which) = found.columns.iter().position(|it| it.0 == column) else {
            return fault(format!("There is no column {column} in {table}"));
        };
        let wanted = Type::of(&found.columns[by as usize].1);
        let kind = Type::of(&found.columns[which].1);
        let literal = match &key.what {
            What::Text(text) if wanted == Type::Text => {
                let at = words.texts.iter().position(|it| it == text);
                Some((quote(text), at.map(|it| it as f64)))
            }
            What::Number(number) if wanted == Type::Number => {
                Some((number.to_string(), Some(*number)))
            }
            _ => None,
        };
        if let Some((name, key)) = literal
            && key.and_then(|it| found.row(it)).is_none()
        {
            return fault(found.no_row(&name));
        }
        self.typed(key, wanted)?;
        self.emit(Op::Look {
            table: at as u32,
            column: which as u32,
        });
        Ok(kind)
    }

    fn field(&self, key: &str) -> Result<(Field, Type), Fault> {
        let at = self.context.keys.iter().position(|it| it == key);
        Ok(match key {
            "high_priority" => (Field::Rush, Type::YesNo),
            "age" if self.lasting => {
                return fault(
                    "Nothing looks at entity.age again as time goes by. Use an arrow that goes \
                     after a time",
                );
            }
            "age" => (Field::Age, Type::Number),
            "number" => (Field::Number, Type::Number),
            "type" => (Field::Type, Type::Text),
            "state" => (Field::State, Type::Text),
            "work_time" if self.hook == Hook::Start => (Field::WorkTime, Type::Number),
            "work_time" => return fault("entity.work_time is only known before work starts"),
            _ => match at {
                Some(at) => {
                    let holds = self.context.functions.words().holds.get(at);
                    let kind = holds.map_or(Type::Number, Type::of);
                    (Field::Attribute(at as u32), kind)
                }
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
            What::Quantity(_) => unreachable!("formulas of logic have no units"),
            What::YesNo(yes) => {
                self.emit(Op::Number(f64::from(u8::from(*yes))));
                return Ok(Type::YesNo);
            }
            What::Text(text) => {
                let at = self.context.functions.text(text);
                self.emit(Op::Number(at.into()));
                return Ok(Type::Text);
            }
            What::Cell { table, key, column } => return self.cell(table, key, column),
            What::Name(name) => {
                let found = self.locals.iter().rfind(|(it, ..)| it == name).cloned();
                if let Some((_, at, kind)) = found {
                    self.emit(Op::Local(at));
                    return Ok(kind);
                }
                if let Some((field, kind)) = self.variable(name) {
                    if self.lasting {
                        return fault(format!(
                            "Nothing looks at {name} again when it changes. Use an arrow that \
                             waits for a message"
                        ));
                    }
                    self.emit(Op::Read(field));
                    return Ok(kind);
                }
                let words = self.context.functions.words();
                let Some(input) = words.constants.iter().find(|it| it.0 == *name) else {
                    return fault(if words.tables.iter().any(|it| it.name == *name) {
                        format!("Say which row of {name}, such as {name}[entity.product]")
                    } else {
                        format!("{name} is not known here")
                    });
                };
                self.emit(Op::Number(input.1));
            }
            What::Field(key) => {
                let (field, kind) = self.field(key)?;
                self.emit(match field {
                    Field::Type | Field::State => Op::Name(field),
                    _ => Op::Read(field),
                });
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
            What::Call(name, values) if name == "is_in" => {
                let [
                    Expr {
                        what: What::Text(state),
                        ..
                    },
                ] = &values[..]
                else {
                    return fault("is_in needs the name of a state, such as is_in(\"Ready\")");
                };
                let at = self.name_of_state(state)?;
                self.emit(Op::IsIn(at));
                return Ok(Type::YesNo);
            }
            What::Call(name, values) => {
                let Some(known) = self.context.functions.find(name) else {
                    self.call(name, values)?;
                    return Ok(Type::Number);
                };
                if known.steps.is_none() {
                    self.script(name, &known, values, true)?;
                    return Ok(Type::Number);
                }
                let Some(kind) = self.inline(name, &known, values)? else {
                    return fault(format!("{name} gives no value back. Use it as a step"));
                };
                return Ok(kind);
            }
        }
        Ok(Type::Number)
    }

    /// The values for a function, on the stack.
    fn inputs(&mut self, name: &str, known: &Known, values: &[Expr]) -> Result<(), Fault> {
        if values.len() != known.inputs.len() {
            return only_here(match known.inputs {
                [] => format!("{name} takes no values. Write {name}()"),
                [one] => format!("{name} takes 1 value: {one}"),
                all => format!("{name} takes {} values: {}", all.len(), all.join(", ")),
            });
        }
        (values.iter()).try_for_each(|value| self.typed(value, Type::Number))
    }

    /// Runs a function that is a script.
    fn script(
        &mut self,
        name: &str,
        known: &Known,
        values: &[Expr],
        gives: bool,
    ) -> Result<(), Fault> {
        if self.within.iter().any(|it| it == name) {
            return only_here(format!("{name} uses itself. Only a script can do that"));
        }
        self.inputs(name, known, values)?;
        self.emit(Op::Shared {
            function: known.at,
            values: values.len() as u32,
            gives,
        });
        Ok(())
    }

    /// Puts the steps of a function here. Returns what is on the stack then.
    fn inline(
        &mut self,
        name: &str,
        known: &Known,
        values: &[Expr],
    ) -> Result<Option<Type>, Fault> {
        if self.within.iter().any(|it| it == name) {
            return fault(format!("{name} uses itself. Only a script can do that"));
        }
        self.inputs(name, known, values)?;
        let is_too_long = self.flow.code.len() > MOST_OPS || self.flow.inside.len() >= MOST_USED;
        if is_too_long || self.within.len() >= DEEPEST {
            return fault("Too many functions use each other here");
        }
        let start = self.here();
        let at = self.flow.inside.len();
        self.flow.inside.push((name.to_owned(), start, start));
        let locals = self.places(known.inputs);
        for &(_, place, _) in locals.iter().rev() {
            self.emit(Op::SetLocal(place));
        }
        let mut within = self.within.clone();
        within.push(name.to_owned());
        let mut inner = Lower {
            flow: std::mem::take(&mut self.flow),
            locals,
            within,
            used_by: Some(self.used_by.unwrap_or(self.step)),
            lasting: self.lasting,
            ..Lower::new(self.context, self.hook)
        };
        inner.body(known.steps.unwrap_or_default());
        self.flow = inner.flow;
        self.flow.inside[at].2 = self.here();
        match inner.wrong.into_iter().find(|it| !it.is_warning) {
            Some(it) if it.step > 0 => fault(format!("{name}, step {}: {}", it.step, it.message)),
            Some(it) => fault(format!("{name}: {}", it.message)),
            None => Ok(inner.gives),
        }
    }

    fn binary(&mut self, op: Binary, a: &Expr, b: &Expr) -> Result<Type, Fault> {
        let is_same = matches!(op, Binary::Equal | Binary::Different);
        if is_same {
            let field = |it: &Expr| match &it.what {
                What::Field(key) if key == "type" => Some(Field::Type),
                What::Field(key) if key == "state" => Some(Field::State),
                _ => None,
            };
            let found = match (&a.what, &b.what) {
                (_, What::Text(name)) => field(a).map(|it| (it, name)),
                (What::Text(name), _) => field(b).map(|it| (it, name)),
                _ => None,
            };
            if let Some((field, name)) = found {
                let at = if name.is_empty() {
                    -1.0
                } else if field == Field::State {
                    f64::from(self.name_of_state(name)?)
                } else {
                    let at = self.context.types.iter().position(|it| it == name);
                    let Some(at) = at else {
                        return only_here(format!("There is no type {}", quote(name)));
                    };
                    at as f64
                };
                self.emit(Op::Read(field));
                self.emit(Op::Number(at));
                self.emit(Op::Binary(op));
                return Ok(Type::YesNo);
            }
            // A load of different ones has none of the choices.
            let is_empty = |it: &Expr| matches!(&it.what, What::Text(text) if text.is_empty());
            if !is_empty(a) && !is_empty(b) {
                self.is_choice(a, b)?;
                self.is_choice(b, a)?;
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

    /// Its position among the names that states have.
    fn name_of_state(&self, name: &str) -> Result<u32, Fault> {
        let states = &self.context.functions.words().states;
        let at = states.iter().position(|it| it == name);
        at.map(|at| at as u32).ok_or_else(|| {
            let others = short_list(states);
            let message = match others {
                Some(others) => format!("There is no state {}, only {others}", quote(name)),
                None => format!("There is no state {}", quote(name)),
            };
            (message, false)
        })
    }

    fn call(&mut self, name: &str, values: &[Expr]) -> Result<(), Fault> {
        let known = Function::ALL.iter().find(|(_, it, ..)| *it == name);
        let Some(&(function, _, least, most)) = known else {
            let is_step = ["count", "record", "print", "send_to", "message"].contains(&name);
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
        let is_exit = matches!(function, Function::WaitingAt | Function::DistanceTo);
        if is_exit && self.context.in_state {
            return fault("A state has no exits. Ask for them in an object");
        }
        let changes_by_itself = function.is_random() || function == Function::TimeOfDay;
        if self.lasting && changes_by_itself {
            return fault(format!(
                "{name} changes, but nothing looks at it again before a value of the entity \
                 does. Use an arrow that goes after a time or by chance"
            ));
        }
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
        // The engine would only find this out during a run.
        let numbers: Option<Vec<f64>> = (values.iter())
            .map(|it| match it.what {
                What::Number(number) => Some(number),
                _ => None,
            })
            .collect();
        if let Some(numbers) = numbers {
            check(function, &numbers).map_err(|message| (message, false))?;
        }
        if is_exit {
            self.is_exit(&values[0])?;
        }
        self.emit(Op::Call(function, count));
        Ok(())
    }
}

fn read(formula: &str) -> Result<Expr, Fault> {
    words::formula(formula).map_err(|message| (message, false))
}
