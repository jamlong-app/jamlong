//! What logic and settings know from the definitions of a model: the kinds of
//! attributes, inputs, variables and tables.

use crate::clock_time::{date_number, parse_clock_time};
use crate::logic::keys;
use crate::{At, Compiler};
use sim_core::engine::{grouped, is_taken};
use sim_core::program::{Arrival, Holds, Table, Words};
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{self, Column, ColumnKind, Fills, Kind, ModelDocument};
use sim_schema::names::{is_name, short};
use sim_schema::units::{Dimension, Quantity, Unit};
use std::collections::{BTreeMap, BTreeSet};

const DAY: f64 = 24.0 * 3600.0;
/// 2026-01-05, the first day of a run without a date.
pub const MONDAY: i64 = 20_458;
const MOST_ROWS: usize = 100_000;
/// Of one table. More would only repeat the same mistake.
const MOST_PROBLEMS: usize = 20;
const HOW: &str = "Use letters, digits and _, such as in_stock";

/// Texts, each with a number. The first one is empty.
struct Texts {
    all: Vec<String>,
    at: BTreeMap<String, u32>,
}

impl Texts {
    fn add(&mut self, text: &str) -> u32 {
        if let Some(&at) = self.at.get(text) {
            return at;
        }
        let at = self.all.len() as u32;
        self.all.push(text.to_owned());
        self.at.insert(text.to_owned(), at);
        at
    }
}

/// Everything except types, states, messages and functions. Something with a
/// mistake has its place in the lists as well.
pub fn words(model: &ModelDocument) -> (Words, Vec<Diagnostic>) {
    let mut texts = Texts {
        all: vec![String::new()],
        at: BTreeMap::from([(String::new(), 0)]),
    };
    let mut problems = Vec::new();
    let mut words = Words {
        fields: keys(model),
        ..Words::default()
    };
    for (id, attribute) in &model.attributes {
        let (kind, choices) = (attribute.measures, &attribute.choices);
        problems.extend(check_choices(id, kind, choices));
        words.holds.push(holds(kind, choices, &mut texts));
    }
    // A name has one meaning, wherever it stands.
    let mut names: BTreeSet<&str> = BTreeSet::new();
    names.extend(model.functions.values().map(|it| it.name.as_str()));
    let inputs: BTreeSet<String> = (model.parameters.values())
        .filter_map(|it| short(&it.name))
        .collect();
    let check = |id: &str, name: &str| {
        let message = if name.is_empty() {
            format!("Enter a name. {HOW}")
        } else if !is_name(name) {
            format!("\"{name}\" cannot be the name that formulas use. {HOW}")
        } else if is_taken(name) {
            format!("{name} already means something else")
        } else if inputs.contains(name) || names.contains(name) {
            format!("Something else already has the name {name}")
        } else {
            return None;
        };
        Some(Diagnostic::error(Some(id), Some("name"), message))
    };
    let mut own: BTreeSet<&str> = BTreeSet::new();
    let all = (model.variables.iter().map(|(id, it)| (id, &it.name)))
        .chain(model.tables.iter().map(|(id, it)| (id, &it.name)));
    let mut wrong = BTreeSet::new();
    for (id, name) in all {
        let problem = check(id, name).or_else(|| {
            let message = format!("Something else already has the name {name}");
            (!own.insert(name)).then(|| Diagnostic::error(Some(id), Some("name"), message))
        });
        if let Some(problem) = problem {
            wrong.insert(id);
            problems.push(problem);
        }
    }
    // Scripts need names that they can write, also while there is a mistake.
    let mut spare = 0;
    let mut usable = |id: &String, name: &str| {
        if wrong.contains(id) {
            spare += 1;
            format!("_wrong_{spare}")
        } else {
            name.to_owned()
        }
    };
    for (id, variable) in &model.variables {
        let (kind, choices) = (variable.measures, &variable.choices);
        problems.extend(check_choices(id, kind, choices));
        let name = usable(id, &variable.name);
        let holds = holds(kind, choices, &mut texts);
        words.variables.push((name, holds));
    }
    let origin = Origin::of(model);
    for (id, it) in &model.tables {
        let (mut made, wrong) = table(id, it, origin, &mut texts);
        made.name = usable(id, &it.name);
        problems.extend(wrong);
        words.tables.push(made);
    }
    names.append(&mut own);
    for (id, input) in &model.parameters {
        for name in [short(&input.name), Some(id.clone())].into_iter().flatten() {
            let is_new = !words.constants.iter().any(|it| it.0 == name);
            if is_new && is_name(&name) && !is_taken(&name) && !names.contains(name.as_str()) {
                words.constants.push((name, input.value.in_base_units()));
            }
        }
    }
    words.texts = texts.all;
    (words, problems)
}

fn holds(kind: Kind, choices: &[String], texts: &mut Texts) -> Holds {
    match kind {
        Kind::Number | Kind::Time => Holds::Number,
        Kind::YesNo => Holds::YesNo,
        Kind::Text => Holds::Text,
        Kind::Choice => Holds::Choice(choices.iter().map(|it| texts.add(it)).collect()),
    }
}

fn check_choices(id: &str, kind: Kind, choices: &[String]) -> Option<Diagnostic> {
    if kind != Kind::Choice {
        return None;
    }
    let message = if choices.is_empty() {
        "Add what it can be".to_owned()
    } else if choices.iter().any(|it| it.trim().is_empty()) {
        "A choice is empty".to_owned()
    } else {
        let mut seen = BTreeSet::new();
        let twice = choices.iter().find(|it| !seen.insert(*it))?;
        format!("The choice {twice} is there twice")
    };
    Some(Diagnostic::error(Some(id), Some("choices"), message))
}

/// When the run starts.
#[derive(Clone, Copy)]
struct Origin {
    day: i64,
    /// Seconds after midnight.
    time: f64,
}

impl Origin {
    fn of(model: &ModelDocument) -> Self {
        let run = &model.run;
        let date = run.date.as_deref().and_then(date_number);
        Self {
            day: date.unwrap_or(MONDAY),
            time: parse_clock_time(&run.start).map_or(0.0, |it| it.as_seconds()),
        }
    }
}

fn table(
    id: &str,
    table: &model::Table,
    origin: Origin,
    texts: &mut Texts,
) -> (Table, Vec<Diagnostic>) {
    let mut problems = Vec::new();
    let mut wrong = |setting: String, message: String| {
        if problems.len() < MOST_PROBLEMS {
            problems.push(Diagnostic::error(Some(id), Some(&setting), message));
        }
    };
    let columns = &table.columns;
    if columns.is_empty() {
        wrong("columns".into(), "Add a column".into());
    }
    if table.rows.len() > MOST_ROWS {
        let most = grouped(MOST_ROWS as u64);
        wrong("rows".into(), format!("A table can have {most} rows"));
    }
    let mut names = BTreeSet::new();
    for Column { id, name, .. } in columns {
        let message = if !is_name(name) {
            format!("\"{name}\" cannot be the name of a column. {HOW}")
        } else if !names.insert(name) {
            format!("There are two columns with the name {name}")
        } else {
            continue;
        };
        wrong(format!("columns.{id}"), message);
    }
    let key = columns.iter().position(|it| it.key);
    if let Some(second) = columns.iter().filter(|it| it.key).nth(1) {
        let message = "Only one column can be the key".to_owned();
        wrong(format!("columns.{}", second.id), message);
    }
    let mut made = Table {
        name: String::new(),
        columns: (columns.iter())
            .map(|it| (it.name.clone(), holds_in(it.holds)))
            .collect(),
        key: key.map(|it| it as u32),
        values: Vec::with_capacity(columns.len() * table.rows.len().min(MOST_ROWS)),
        rows: BTreeMap::new(),
    };
    for (row, cells) in table.rows.iter().take(MOST_ROWS).enumerate() {
        for (at, column) in columns.iter().enumerate() {
            let text = cells.get(at).map_or("", |it| it.trim());
            let mut wrong = |message: String| {
                let message = format!("Row {}, {}: {message}", row + 1, column.name);
                wrong(format!("rows.{row}.{}", column.id), message);
            };
            let value = match cell(column.holds, text, origin) {
                _ if text.is_empty() => {
                    if column.required || column.key {
                        wrong("This cannot be empty".into());
                    }
                    0.0
                }
                Ok(Cell::Number(number)) => number,
                Ok(Cell::Text) => texts.add(text).into(),
                Err(message) => {
                    wrong(message);
                    0.0
                }
            };
            made.values.push(value);
            if Some(at) == key && !text.is_empty() {
                let bits = (value + 0.0).to_bits();
                if made.rows.insert(bits, row as u32).is_some() {
                    wrong(format!("Another row also has {text}, but this is the key"));
                }
            }
        }
    }
    (made, problems)
}

const fn holds_in(kind: ColumnKind) -> Holds {
    match kind {
        ColumnKind::Text => Holds::Text,
        ColumnKind::YesNo => Holds::YesNo,
        _ => Holds::Number,
    }
}

/// What a number of this column measures.
pub const fn dimension_of(kind: ColumnKind) -> Option<Dimension> {
    match kind {
        ColumnKind::Text | ColumnKind::YesNo => None,
        ColumnKind::Whole | ColumnKind::Number => Some(Dimension::Number),
        ColumnKind::Time | ColumnKind::DateTime | ColumnKind::TimeOfDay => Some(Dimension::Time),
    }
}

enum Cell {
    Number(f64),
    Text,
}

fn cell(kind: ColumnKind, text: &str, origin: Origin) -> Result<Cell, String> {
    let number = || text.parse::<f64>().ok().filter(|it| it.is_finite());
    let found = match kind {
        ColumnKind::Text => return Ok(Cell::Text),
        ColumnKind::YesNo => return yes_no(text).map(Cell::Number),
        ColumnKind::Number => number().ok_or("Enter a number, such as 3"),
        ColumnKind::Whole => number()
            .filter(|it| it.fract() == 0.0)
            .ok_or("Enter a whole number, such as 3"),
        ColumnKind::Time => quantity(text).ok_or("Enter a time, such as 4 h"),
        ColumnKind::TimeOfDay => {
            let time = parse_clock_time(text).map(|it| it.as_seconds());
            time.ok_or("Enter a time of day, such as 08:30")
        }
        ColumnKind::DateTime => {
            let (date, time) = text.split_once([' ', 'T']).unwrap_or((text, "00:00"));
            let moment = date_number(date).zip(parse_clock_time(time));
            let after = moment.map(|(day, time)| {
                (day - origin.day) as f64 * DAY + time.as_seconds() - origin.time
            });
            after.ok_or("Enter a date and a time, such as 2026-01-05 08:30")
        }
    };
    found.map(Cell::Number).map_err(str::to_owned)
}

pub fn yes_no(text: &str) -> Result<f64, String> {
    match text {
        "yes" => Ok(1.0),
        "no" => Ok(0.0),
        _ => Err("Enter yes or no".into()),
    }
}

/// A time with its unit, in seconds.
fn quantity(text: &str) -> Option<f64> {
    let digits = text.find(|c: char| c.is_ascii_alphabetic())?;
    let value: f64 = text[..digits].trim().parse().ok()?;
    let (unit, length) = Unit::at_start(&text[digits..])?;
    let is_time = unit.dimension() == Dimension::Time && digits + length == text.len();
    (is_time && value.is_finite() && value >= 0.0).then(|| Quantity { value, unit }.in_base_units())
}

impl<'a> Compiler<'a> {
    /// The entities that a table brings to a Source, in the order of their times.
    pub(crate) fn arrivals(&mut self, element: &str, id: &str) -> Option<Vec<Arrival>> {
        let at = At {
            element,
            setting: "table",
        };
        let model = self.model;
        let Some(table) = model.tables.get(id) else {
            self.error(at, "The table that it uses no longer exists");
            return None;
        };
        let place = model.tables.keys().position(|it| it == id)?;
        let made = &self.functions.words().tables[place];
        let name = &table.name;
        let columns = || table.columns.iter().enumerate();
        let Some((when, column)) = columns().find(|(_, it)| it.fills == Some(Fills::Arrival))
        else {
            self.error(
                at,
                format!("No column of {name} says when each entity arrives. Set what a column fills in the Database tab"),
            );
            return None;
        };
        if dimension_of(column.holds) != Some(Dimension::Time) {
            let message = format!(
                "{} cannot say when an entity arrives, because it holds no time",
                column.name
            );
            self.fills_wrong(id, column, message);
            return None;
        }
        // The next one after the start of the run.
        let start = Origin::of(model).time;
        let is_clock = column.holds == ColumnKind::TimeOfDay;
        let after = |value: f64| {
            if is_clock && value < start {
                value - start + DAY
            } else if is_clock {
                value - start
            } else {
                value
            }
        };
        let types = columns().find(|(_, it)| it.fills == Some(Fills::Type));
        let fills = self.filled(id, table);
        let length = self.run.1.as_seconds();
        let (mut all, mut outside) = (Vec::new(), 0);
        for (row, cells) in table.rows.iter().take(MOST_ROWS).enumerate() {
            let text = |column: usize| cells.get(column).map_or("", |it| it.trim());
            let values = &made.values[row * table.columns.len()..];
            if text(when).is_empty() {
                let message = format!("Row {}, {}: This cannot be empty", row + 1, column.name);
                self.cell_wrong(id, row, column, message);
                continue;
            }
            let at = after(values[when]);
            if !(0.0..length).contains(&at) {
                outside += 1;
                continue;
            }
            let of = types
                .filter(|it| !text(it.0).is_empty())
                .and_then(|(i, column)| {
                    let name = text(i);
                    let found = model
                        .entity_types
                        .values()
                        .position(|it| it.name.trim() == name);
                    if found.is_none() {
                        let message =
                            format!("Row {}, {}: There is no type {name}", row + 1, column.name);
                        self.cell_wrong(id, row, column, message);
                    }
                    found.map(|it| it as u32)
                });
            let mut own = Vec::new();
            for &(i, attribute, choices) in &fills {
                if text(i).is_empty() {
                    continue;
                }
                if !choices.is_empty() && !choices.iter().any(|it| it == text(i)) {
                    let column = &table.columns[i];
                    let message = format!(
                        "Row {}, {}: Enter one of the choices of entity.{}",
                        row + 1,
                        column.name,
                        self.functions.words().fields[attribute as usize]
                    );
                    self.cell_wrong(id, row, column, message);
                }
                own.push((attribute, values[i]));
            }
            all.push(Arrival {
                at,
                of,
                values: own,
            });
        }
        all.sort_by(|a, b| a.at.total_cmp(&b.at));
        if all.is_empty() {
            let message = format!("None of the rows of {name} arrive during the run");
            self.diagnostics.push(Diagnostic::warning(element, message));
        } else if outside > 0 {
            let message = format!(
                "{outside} rows of {name} do not arrive, because they are outside of the run"
            );
            self.diagnostics.push(Diagnostic::warning(element, message));
        }
        Some(all)
    }

    /// For each column that fills an attribute: its place, the attribute, and
    /// what that can be if it is a choice.
    fn filled(&mut self, id: &str, table: &model::Table) -> Vec<(usize, u32, &'a [String])> {
        let mut all = Vec::new();
        for (i, column) in table.columns.iter().enumerate() {
            let Some(Fills::Attribute(attribute)) = &column.fills else {
                continue;
            };
            let mut found = (0..).zip(&self.model.attributes);
            let Some((at, (_, it))) = found.find(|it| it.1.0 == attribute) else {
                let message = "The attribute that it fills no longer exists".to_owned();
                self.fills_wrong(id, column, message);
                continue;
            };
            let fits = match it.measures {
                Kind::Number | Kind::Time => dimension_of(column.holds) == it.measures.dimension(),
                Kind::YesNo => column.holds == ColumnKind::YesNo,
                Kind::Choice | Kind::Text => column.holds == ColumnKind::Text,
            };
            if !fits {
                let what = match it.measures {
                    Kind::Number => "a number",
                    Kind::Time => "a time",
                    Kind::YesNo => "yes or no",
                    Kind::Choice | Kind::Text => "a text",
                };
                let message = format!(
                    "{} cannot fill {}, because that is {what}",
                    column.name, it.name
                );
                self.fills_wrong(id, column, message);
                continue;
            }
            let choices: &[String] = if it.measures == Kind::Choice {
                &it.choices
            } else {
                &[]
            };
            all.push((i, at, choices));
        }
        all
    }

    fn fills_wrong(&mut self, id: &str, column: &Column, message: String) {
        let setting = &format!("columns.{}", column.id);
        self.error(
            At {
                element: id,
                setting,
            },
            message,
        );
    }

    fn cell_wrong(&mut self, id: &str, row: usize, column: &Column, message: String) {
        let setting = &format!("rows.{row}.{}", column.id);
        let is_same = |it: &&Diagnostic| it.element.as_deref() == Some(id);
        if self.diagnostics.iter().filter(is_same).count() < MOST_PROBLEMS {
            self.error(
                At {
                    element: id,
                    setting,
                },
                message,
            );
        }
    }
}
