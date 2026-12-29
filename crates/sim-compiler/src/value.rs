//! Reads the values of settings (D6): `5 min`, `lognormal(5 min, 2 min)` or
//! `1 min + entity.lines * 30 s`. They use the formulas of logic, with units.

use crate::data;
use crate::logic::keys;
use crate::logic::words::{self, Expr, What};
use serde::Serialize;
use sim_core::density;
use sim_core::formula::{Known, check, raw, work_out};
use sim_core::program::{Asked, Binary, Function, Holds, Sampler, Term, Words};
use sim_core::random::{Stream, StreamKey};
use sim_schema::model::{Kind, ModelDocument};
use sim_schema::names::{quote, reference, short};
use sim_schema::units::Dimension;
use sim_stats::Shape;

/// Draws that show what a longer formula gives.
const SAMPLES: usize = 20_000;

/// What a value can use from the model.
pub struct Names<'a> {
    /// What formulas call it, its ID, and what it measures.
    attributes: Vec<(String, String, Kind)>,
    /// Two names, and the value in base units.
    parameters: Vec<([Option<String>; 2], f64, Dimension)>,
    /// What it measures, in the order of the words.
    variables: Vec<Kind>,
    /// What each column of each table measures.
    tables: Vec<Vec<Option<Dimension>>>,
    words: &'a Words,
}

impl<'a> Names<'a> {
    pub fn of(model: &ModelDocument, words: &'a Words) -> Self {
        let attributes = keys(model).into_iter().zip(&model.attributes);
        let parameters = model.parameters.iter().map(|(id, it)| {
            let names = [short(&it.name), Some(id.clone())];
            (names, it.value.in_base_units(), it.value.unit.dimension())
        });
        Self {
            attributes: attributes
                .map(|(key, (id, it))| (key, id.clone(), it.measures))
                .collect(),
            parameters: parameters.collect(),
            variables: model.variables.values().map(|it| it.measures).collect(),
            tables: (model.tables.values())
                .map(|it| {
                    let columns = it.columns.iter();
                    columns.map(|it| data::dimension_of(it.holds)).collect()
                })
                .collect(),
            words,
        }
    }

    /// What does not change during a run.
    pub fn known(&self) -> Known<'a> {
        Known {
            tables: &self.words.tables,
            texts: &self.words.texts,
            ..Known::default()
        }
    }
}

/// Where a value stands.
#[derive(Clone, Copy)]
pub struct Wanted {
    pub dimension: Dimension,
    /// Whether there is an entity that it can depend on.
    pub asks_order: bool,
}

/// Part of a formula. Without a dimension it is 0, which fits everywhere.
struct Part {
    terms: Vec<Term>,
    dimension: Option<Dimension>,
}

impl Part {
    fn number(&self) -> Option<f64> {
        match self.terms[..] {
            [Term::Number(number)] => Some(number),
            _ => None,
        }
    }
}

pub fn read(text: &str, names: &Names, wanted: Wanted) -> Result<Vec<Term>, String> {
    let expr = words::value(text)?;
    let part = Reader {
        names,
        asks_order: wanted.asks_order,
        ask: None,
    }
    .part(&expr)?;
    // Amounts have no unit, because they have a currency of their own.
    let is_plain =
        wanted.dimension == Dimension::Money && part.dimension == Some(Dimension::Number);
    if !is_plain && part.dimension.is_some_and(|it| it != wanted.dimension) {
        return Err(format!("This needs {}", wanted.dimension.description()));
    }
    if part.number().is_some_and(|it| !(0.0..1e10).contains(&it)) {
        return Err("This must be 0 or more, and not extremely large".into());
    }
    if let [Term::Number(mean), _, Term::Call(Function::Normal, _)] = part.terms[..]
        && mean < 0.0
    {
        return Err("The average must be 0 or more".into());
    }
    if !depends(&part.terms) {
        work_out(&part.terms, names.known(), &mut stream())?;
    }
    Ok(part.terms)
}

/// Whether it takes something that is only there during a run.
fn depends(terms: &[Term]) -> bool {
    let mut terms = terms.iter();
    terms.any(|it| matches!(it, Term::Attribute(_) | Term::Variable(_)))
}

/// What a formula asks about a statistic with this name: its number in the
/// program, and what it measures.
pub type Ask<'a> = &'a dyn Fn(Asked, &str) -> Result<(u32, Dimension), String>;

/// What each function that asks about statistics is called.
pub const ASKS: [(&str, Asked); 6] = [
    ("average", Asked::Average),
    ("smallest", Asked::Smallest),
    ("largest", Asked::Largest),
    ("entities", Asked::Orders),
    ("within", Asked::Within),
    ("total", Asked::Total),
];

/// Reads a formula of a statistic, and what it measures.
pub fn read_statistic(
    expr: &Expr,
    names: &Names,
    ask: Ask,
) -> Result<(Vec<Term>, Dimension), String> {
    let reader = Reader {
        names,
        asks_order: false,
        ask: Some(ask),
    };
    let part = reader.part(expr)?;
    let is_random = |it: &Term| matches!(it, Term::Call(function, _) if function.is_random());
    if part.terms.iter().any(is_random) {
        return Err("A statistic cannot depend on chance".into());
    }
    match part.dimension.unwrap_or(Dimension::Number) {
        it @ (Dimension::Number | Dimension::Time | Dimension::Money) => Ok((part.terms, it)),
        _ => Err("A statistic is a number, a time or a cost".into()),
    }
}

struct Reader<'a> {
    names: &'a Names<'a>,
    ask: Option<Ask<'a>>,
    asks_order: bool,
}

fn same(a: &Part, b: &Part) -> Result<Option<Dimension>, String> {
    match (a.dimension, b.dimension) {
        (Some(a), Some(b)) if a != b => {
            let [a, b] = [a, b].map(measure);
            let a = a.replacen("a", "A", 1);
            Err(format!(
                "{a} and {b} do not go together. Give both the same kind of unit"
            ))
        }
        (a, b) => Ok(a.or(b)),
    }
}

const fn measure(dimension: Dimension) -> &'static str {
    match dimension {
        Dimension::Time => "a time",
        Dimension::Length => "a length",
        Dimension::Speed => "a speed",
        Dimension::Number => "a number",
        Dimension::Money => "a cost",
    }
}

fn no_number(what: &str) -> String {
    format!("{what} is no number, so this cannot use it")
}

/// What each value of a function is, for messages.
const fn parts_of(function: Function) -> &'static str {
    match function {
        Function::Exponential | Function::Poisson => "the average",
        Function::Uniform => "the lowest and the highest",
        Function::Triangular => "the lowest, the usual and the highest",
        Function::Normal | Function::Lognormal | Function::Gamma => "the average and the spread",
        Function::Erlang => "the average and the number of steps",
        Function::Weibull => "the average and the ageing",
        Function::Values => "a value and its share, then the next value",
        Function::Random => "the fewest and the most",
        _ => "",
    }
}

impl Reader<'_> {
    fn part(&self, expr: &Expr) -> Result<Part, String> {
        let part = self.unfolded(expr)?;
        let changes = |it: &Term| match it {
            Term::Attribute(_) | Term::Variable(_) | Term::Ask(..) => true,
            Term::Call(function, _) => function.is_random(),
            _ => false,
        };
        if part.terms.len() == 1 || part.terms.iter().any(changes) {
            return Ok(part);
        }
        let number = raw(&part.terms, self.names.known(), &mut stream())?;
        if !number.is_finite() {
            return Err("This gives no number. Is something divided by 0?".into());
        }
        Ok(Part {
            terms: vec![Term::Number(number)],
            ..part
        })
    }

    fn unfolded(&self, expr: &Expr) -> Result<Part, String> {
        let is = |number: f64, dimension| {
            Ok(Part {
                terms: vec![Term::Number(number)],
                dimension: Some(dimension),
            })
        };
        match &expr.what {
            What::Number(0.0) => Ok(Part {
                terms: vec![Term::Number(0.0)],
                dimension: None,
            }),
            What::Number(number) => is(*number, Dimension::Number),
            What::Quantity(it) => is(it.in_base_units(), it.unit.dimension()),
            What::Field(name) => self.field(name),
            What::Cell { table, key, column } => self.cell(table, key, column),
            What::Name(name) if self.variable(name).is_some() => {
                let (at, kind) = self.variable(name).expect("just found");
                let dimension = kind.dimension();
                Ok(Part {
                    terms: vec![Term::Variable(at)],
                    dimension: Some(dimension.ok_or_else(|| no_number(name))?),
                })
            }
            What::Name(name) => {
                let found = (self.names.parameters.iter())
                    .find(|it| it.0.iter().any(|it| it.as_ref() == Some(name)));
                let (_, value, dimension) =
                    found.ok_or_else(|| format!("\"{name}\" is not known here"))?;
                is(*value, *dimension)
            }
            What::Negate(inner) => {
                let mut part = self.part(inner)?;
                part.terms.push(Term::Negate);
                Ok(part)
            }
            What::Binary(op, left, right) => self.binary(*op, left, right),
            What::Call(name, values) => self.call(name, values),
            _ => Err("This needs a number, and not a condition or a text".into()),
        }
    }

    fn field(&self, name: &str) -> Result<Part, String> {
        if !self.asks_order {
            return Err("This cannot depend on an attribute of the entity".into());
        }
        let all = &self.names.attributes;
        let found = (all.iter().position(|it| it.0 == name))
            .or_else(|| all.iter().position(|it| it.1 == name))
            .ok_or_else(|| {
                format!(
                    "{} is no attribute. Only attributes of entities work here",
                    reference(name)
                )
            })?;
        let dimension = all[found].2.dimension();
        Ok(Part {
            terms: vec![Term::Attribute(found as u32)],
            dimension: Some(dimension.ok_or_else(|| no_number(&reference(name)))?),
        })
    }

    fn variable(&self, name: &str) -> Option<(u32, Kind)> {
        let mut all = self.names.words.variables.iter();
        let at = all.position(|it| it.0 == name)?;
        Some((at as u32, self.names.variables[at]))
    }

    fn cell(&self, table: &str, key: &Expr, column: &str) -> Result<Part, String> {
        let tables = &self.names.words.tables;
        let at = (tables.iter().position(|it| it.name == table))
            .ok_or_else(|| format!("There is no table {table}"))?;
        let found = &tables[at];
        let by = found.key.ok_or_else(|| {
            format!("Rows of {table} cannot be looked up, because none of its columns is the key")
        })?;
        let which = (found.columns.iter().position(|it| it.0 == column))
            .ok_or_else(|| format!("There is no column {column} in {table}"))?;
        let dimension = self.names.tables[at][which]
            .ok_or_else(|| no_number(&format!("The column {column}")))?;
        let mut terms = if found.columns[by as usize].1 == Holds::Text {
            vec![self.text(key, found)?]
        } else {
            self.part(key)?.terms
        };
        if let [Term::Number(key)] = terms[..]
            && found.row(key).is_none()
        {
            return Err(found.no_row(&key.to_string()));
        }
        terms.push(Term::Look {
            table: at as u32,
            column: which as u32,
        });
        Ok(Part {
            terms,
            dimension: Some(dimension),
        })
    }

    /// A text that names a row.
    fn text(&self, key: &Expr, table: &sim_core::program::Table) -> Result<Term, String> {
        let is_text = |kind: Kind| matches!(kind, Kind::Text | Kind::Choice);
        match &key.what {
            What::Text(text) => {
                let texts = &self.names.words.texts;
                let at = texts.iter().position(|it| it == text).map(|it| it as f64);
                let at = at.filter(|&it| table.row(it).is_some());
                at.map(Term::Number)
                    .ok_or_else(|| table.no_row(&quote(text)))
            }
            What::Field(name) if self.asks_order => {
                let mut all = self.names.attributes.iter();
                let at = all.position(|it| it.0 == *name && is_text(it.2));
                at.map(|at| Term::Attribute(at as u32))
                    .ok_or_else(|| format!("{} is no attribute with a text", reference(name)))
            }
            What::Field(_) => Err("This cannot depend on an attribute of the entity".into()),
            What::Name(name) => (self.variable(name).filter(|it| is_text(it.1)))
                .map(|it| Term::Variable(it.0))
                .ok_or_else(|| format!("{name} is no variable with a text")),
            _ => Err(format!(
                "Rows of {} have a text as their key, such as {}[entity.product]",
                table.name, table.name
            )),
        }
    }

    fn binary(&self, op: Binary, left: &Expr, right: &Expr) -> Result<Part, String> {
        const NUMBER: Option<Dimension> = Some(Dimension::Number);
        let (a, b) = (self.part(left)?, self.part(right)?);
        let dimension = match op {
            Binary::Add | Binary::Subtract | Binary::Modulo => same(&a, &b)?,
            Binary::Multiply => match (a.dimension, b.dimension) {
                (NUMBER | None, it) | (it, NUMBER | None) => it.or(NUMBER),
                _ => return Err("Only one of the two can have a unit when you multiply".into()),
            },
            Binary::Divide => match (a.dimension, b.dimension) {
                (it, NUMBER | None) => it,
                (Some(a), Some(b)) if a == b => NUMBER,
                (None, _) => NUMBER,
                _ => return Err("Divide by a number without a unit".into()),
            },
            _ => return Err("This needs a number, and not a condition or a text".into()),
        };
        let mut terms = a.terms;
        terms.extend(b.terms);
        terms.push(Term::Binary(op));
        Ok(Part { terms, dimension })
    }

    fn call(&self, name: &str, values: &[Expr]) -> Result<Part, String> {
        use Function as F;
        let known = F::ALL.into_iter().find(|it| it.1 == name);
        if let (Some(ask), Some(&(_, what))) = (self.ask, ASKS.iter().find(|it| it.0 == name)) {
            let [
                Expr {
                    what: What::Text(of),
                    ..
                },
            ] = values
            else {
                return Err(format!(
                    "{name} needs a statistic, such as {name}(\"Time to finish\")"
                ));
            };
            let (at, dimension) = ask(what, of)?;
            return Ok(Part {
                terms: vec![Term::Ask(what, at)],
                dimension: Some(match what {
                    Asked::Orders | Asked::Within => Dimension::Number,
                    _ => dimension,
                }),
            });
        }
        let Some((function, _, least, most)) = known else {
            let math = format!("math.{name}");
            return Err(if F::ALL.iter().any(|it| it.1 == math) {
                format!("Write {math}")
            } else {
                format!("There is no function {name}")
            });
        };
        if matches!(function, F::TimeOfDay | F::WaitingAt | F::DistanceTo) {
            return Err(format!("{name} works only in logic"));
        }
        let count = values.len() as u32;
        if !(least..=most).contains(&count) {
            let needs = match parts_of(function) {
                "" if least == most => format!("{least} value"),
                "" => format!("{least} to {most} values"),
                parts => parts.to_owned(),
            };
            return Err(format!("{name} needs {needs}"));
        }
        let parts: Vec<_> = values
            .iter()
            .map(|it| self.part(it))
            .collect::<Result<_, _>>()?;
        // Those that have to be of one kind, and those that are numbers.
        let is_plain = |i: usize| match function {
            F::Erlang | F::Weibull => i == 1,
            F::Values => i % 2 == 1,
            F::Random | F::Poisson | F::Seconds | F::Minutes | F::Hours | F::Sqrt => true,
            _ => false,
        };
        let mut all = Part {
            terms: Vec::new(),
            dimension: None,
        };
        for (i, part) in parts.iter().enumerate() {
            if !is_plain(i) {
                all.dimension = same(&all, part)?;
            } else if part.dimension.is_some_and(|it| it != Dimension::Number) {
                let which = if count > 1 {
                    format!("Value {} of {name}", i + 1)
                } else {
                    name.to_owned()
                };
                return Err(format!("{which} needs a number without a unit"));
            }
        }
        let numbers: Option<Vec<_>> = parts.iter().map(Part::number).collect();
        if let Some(numbers) = numbers {
            check(function, &numbers)?;
        }
        let dimension = match function {
            F::Seconds | F::Minutes | F::Hours => Some(Dimension::Time),
            F::Random | F::Poisson | F::Sqrt => Some(Dimension::Number),
            _ => all.dimension,
        };
        let mut terms: Vec<_> = parts.into_iter().flat_map(|it| it.terms).collect();
        terms.push(Term::Call(function, count));
        Ok(Part { terms, dimension })
    }
}

/// The sampler that does the same as a formula, if there is one.
pub fn sampler(terms: &[Term]) -> Option<Sampler> {
    use Function as F;
    use Term::{Attribute, Call, Number};
    // A formula that can go below 0 has to look at its result.
    let some = |least: f64, it: Sampler| (least >= 0.0).then_some(it);
    match *terms {
        [Number(value)] => Some(Sampler::Constant(value)),
        [Number(mean), Call(F::Exponential, _)] => Some(Sampler::Exponential { mean }),
        [Number(min), Number(max), Call(F::Uniform, _)] => some(min, Sampler::Uniform { min, max }),
        [
            Number(min),
            Number(mode),
            Number(max),
            Call(F::Triangular, _),
        ] => some(min, Sampler::Triangular { min, mode, max }),
        [Number(mean), Number(deviation), Call(F::Normal, _)] => {
            some(mean, Sampler::Normal { mean, deviation })
        }
        [Attribute(attribute)] => Some(Sampler::Attribute {
            attribute,
            times: 1.0,
        }),
        [
            Attribute(attribute),
            Number(times),
            Term::Binary(Binary::Multiply),
        ]
        | [
            Number(times),
            Attribute(attribute),
            Term::Binary(Binary::Multiply),
        ] => some(times, Sampler::Attribute { attribute, times }),
        _ => None,
    }
}

/// For trying out a value. It has nothing to do with those of a run.
fn stream() -> Stream {
    Stream::new(StreamKey {
        seed: 0,
        replication: 0,
        element: "",
        purpose: "preview",
    })
}

/// Some values as the simulation would draw them. Nothing if they depend on the
/// entity, or if one of them cannot be found.
pub fn samples(terms: &[Term], known: Known, count: usize) -> Option<Vec<f64>> {
    if depends(terms) {
        return None;
    }
    let mut stream = stream();
    let sampler = sampler(terms);
    let mut next = || match sampler {
        Some(sampler) => Some(stream.draw(sampler)),
        None => work_out(terms, known, &mut stream).ok(),
    };
    (0..count).map(|_| next()).collect()
}

/// What is wrong with a number of entities. Those that vary are rounded.
pub fn check_count(terms: &[Term], known: Known) -> Result<(), String> {
    match terms {
        [Term::Number(count)] if count.fract() != 0.0 => Err("Enter a whole number".into()),
        [Term::Number(count)] if *count < 1.0 => Err("This must be at least 1".into()),
        [Term::Number(_)] => Ok(()),
        _ => match samples(terms, known, 1000) {
            Some(all) if all.iter().all(|it| it.round() == 0.0) => {
                Err("This is always 0, so nothing would come".into())
            }
            _ => Ok(()),
        },
    }
}

/// What people see of a value: what is wrong with it, or how it varies. Numbers
/// are in base units.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Description {
    pub problem: Option<String>,
    /// Absent if it is always the same, or if it depends on the entity.
    pub spread: Option<Spread>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Spread {
    pub average: f64,
    /// Half of all values are not above it.
    pub half: f64,
    /// 95% of all values are not above it.
    pub most: f64,
    /// Found by trying out a longer formula.
    pub is_estimate: bool,
    /// The share that would be below 0.
    pub below: f64,
    /// Those are drawn again. Otherwise they count as 0.
    pub is_redrawn: bool,
    /// It can have all values in between. Otherwise only those in `points`.
    pub is_smooth: bool,
    /// The largest value of the picture.
    pub end: f64,
    /// Values with their heights, from 0 to 1.
    pub points: Vec<(f64, f64)>,
}

/// `whole` is for a number of entities.
#[must_use]
pub fn describe(model: &ModelDocument, text: &str, wanted: Wanted, whole: bool) -> Description {
    let words = data::words(model).0;
    let names = Names::of(model, &words);
    let read = || {
        let terms = read(text, &names, wanted)?;
        if whole {
            check_count(&terms, names.known())?;
        }
        Ok(terms)
    };
    match read() {
        Ok(terms) => Description {
            problem: None,
            spread: spread(&terms, names.known(), whole),
        },
        Err(problem) => Description {
            problem: Some(problem),
            spread: None,
        },
    }
}

fn spread(terms: &[Term], given: Known, whole: bool) -> Option<Spread> {
    if let [Term::Number(_)] = terms {
        return None;
    }
    let (function, values) = match terms {
        [values @ .., Term::Call(function, _)] => (Some(*function), values),
        _ => (None, terms),
    };
    let numbers: Option<Vec<_>> = (values.iter())
        .map(|it| match it {
            Term::Number(number) if *number >= 0.0 => Some(*number),
            _ => None,
        })
        .collect();
    let known = function.zip(numbers).and_then(|(function, numbers)| {
        if function == Function::Random {
            return whole_numbers(&numbers).map(|it| (it, 0.0));
        }
        density::shape(function, &numbers)
    });
    let is_whole = |it: &Shape| {
        let mut points = it.picture.points.iter();
        !it.picture.smooth && points.all(|it| it.0.fract() == 0.0)
    };
    let is_redrawn = function == Some(Function::Normal) && sampler(terms).is_some();
    let known = known.filter(|(shape, _)| !whole || is_whole(shape));
    let is_estimate = known.is_none();
    let (shape, below) = match known {
        Some(known) => known,
        None => {
            let mut all = samples(terms, given, SAMPLES)?;
            if whole {
                all.iter_mut().for_each(|it| *it = it.round());
            }
            (Shape::from_samples(all)?, share_below(terms, given))
        }
    };
    Some(Spread {
        average: shape.average,
        half: shape.quantile(0.5),
        most: shape.quantile(0.95),
        is_estimate,
        below,
        is_redrawn,
        is_smooth: shape.picture.smooth,
        end: shape.picture.end,
        points: shape.picture.points,
    })
}

/// All that `math.random` can give, if it is not a fraction.
fn whole_numbers(values: &[f64]) -> Option<Shape> {
    let (low, high) = match *values {
        [high] => (1.0, high),
        [low, high] => (low, high),
        _ => return None,
    };
    let is_right = low.fract() == 0.0 && high.fract() == 0.0 && low <= high && high - low < 1000.0;
    is_right.then(|| {
        let count = (high - low) as u32;
        Shape::from_values((0..=count).map(|i| (low + f64::from(i), 1.0)).collect())
    })
}

fn share_below(terms: &[Term], known: Known) -> f64 {
    let mut stream = stream();
    let all = (0..SAMPLES).filter(|_| raw(terms, known, &mut stream).is_ok_and(|it| it < 0.0));
    all.count() as f64 / SAMPLES as f64
}
