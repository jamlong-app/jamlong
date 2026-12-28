//! Reads the values of settings (D6): `5 min`, `lognormal(5 min, 2 min)` or
//! `1 min + order.lines * 30 s`. They use the formulas of logic, with units.

use crate::logic::keys;
use crate::logic::words::{self, Expr, What};
use serde::Serialize;
use sim_core::density;
use sim_core::formula::{check, raw, work_out};
use sim_core::program::{Binary, Function, Sampler, Term};
use sim_core::random::{Stream, StreamKey};
use sim_schema::model::ModelDocument;
use sim_schema::names::{reference, short};
use sim_schema::units::Dimension;
use sim_stats::Shape;

/// Draws that show what a longer formula gives.
const SAMPLES: usize = 20_000;

/// What a value can use from the model.
pub struct Names {
    /// What formulas call it, its ID, and what it measures.
    attributes: Vec<(String, String, Dimension)>,
    /// Two names, and the value in base units.
    parameters: Vec<([Option<String>; 2], f64, Dimension)>,
}

impl Names {
    pub fn of(model: &ModelDocument) -> Self {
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
    }
    .part(&expr)?;
    if part.dimension.is_some_and(|it| it != wanted.dimension) {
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
    let depends = |it: &Term| matches!(it, Term::Attribute(_));
    if !part.terms.iter().any(depends) {
        work_out(&part.terms, &[], &mut stream())?;
    }
    Ok(part.terms)
}

struct Reader<'a> {
    names: &'a Names,
    asks_order: bool,
}

fn same(a: &Part, b: &Part) -> Result<Option<Dimension>, String> {
    match (a.dimension, b.dimension) {
        (Some(a), Some(b)) if a != b => {
            let [a, b] = [a, b].map(measure);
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
    }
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
            Term::Attribute(_) => true,
            Term::Call(function, _) => function.is_random(),
            _ => false,
        };
        if part.terms.len() == 1 || part.terms.iter().any(changes) {
            return Ok(part);
        }
        let number = raw(&part.terms, &[], &mut stream())?;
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
            return Err("This cannot depend on an attribute of the order".into());
        }
        let all = &self.names.attributes;
        let found = (all.iter().position(|it| it.0 == name))
            .or_else(|| all.iter().position(|it| it.1 == name))
            .ok_or_else(|| {
                format!(
                    "{} is no attribute. Only attributes of orders work here",
                    reference(name)
                )
            })?;
        Ok(Part {
            terms: vec![Term::Attribute(found as u32)],
            dimension: Some(all[found].2),
        })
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
pub fn samples(terms: &[Term], count: usize) -> Option<Vec<f64>> {
    if terms.iter().any(|it| matches!(it, Term::Attribute(_))) {
        return None;
    }
    let mut stream = stream();
    let sampler = sampler(terms);
    let mut next = || match sampler {
        Some(sampler) => Some(stream.draw(sampler)),
        None => work_out(terms, &[], &mut stream).ok(),
    };
    (0..count).map(|_| next()).collect()
}

/// What is wrong with a number of entities. Those that vary are rounded.
pub fn check_count(terms: &[Term]) -> Result<(), String> {
    match terms {
        [Term::Number(count)] if count.fract() != 0.0 => Err("Enter a whole number".into()),
        [Term::Number(count)] if *count < 1.0 => Err("This must be at least 1".into()),
        [Term::Number(_)] => Ok(()),
        _ => match samples(terms, 1000) {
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
    let read = || {
        let terms = read(text, &Names::of(model), wanted)?;
        if whole {
            check_count(&terms)?;
        }
        Ok(terms)
    };
    match read() {
        Ok(terms) => Description {
            problem: None,
            spread: spread(&terms, whole),
        },
        Err(problem) => Description {
            problem: Some(problem),
            spread: None,
        },
    }
}

fn spread(terms: &[Term], whole: bool) -> Option<Spread> {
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
            let mut all = samples(terms, SAMPLES)?;
            if whole {
                all.iter_mut().for_each(|it| *it = it.round());
            }
            (Shape::from_samples(all)?, share_below(terms))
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

fn share_below(terms: &[Term]) -> f64 {
    let mut stream = stream();
    let all = (0..SAMPLES).filter(|_| raw(terms, &[], &mut stream).is_ok_and(|it| it < 0.0));
    all.count() as f64 / SAMPLES as f64
}
