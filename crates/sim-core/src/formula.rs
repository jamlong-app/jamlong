//! Works out the values of settings (D6): from a sampler alone, or from a longer
//! formula such as `1 min + exponential(4 min)`.

use crate::engine::{binary, evaluate, finite};
use crate::program::{Function, Holds, Program, Sampler, Table, Term};
use crate::random::Stream;

/// Above this, `exp(-mean)` gets close to 0.
const MOST_POISSON: f64 = 500.0;
const MOST_STEPS: f64 = 50.0;

/// What a formula can ask for.
#[derive(Clone, Copy, Default)]
pub struct Known<'a> {
    /// The attributes of the entity, if there is one.
    pub order: &'a [f64],
    /// The variables of the model, now.
    pub variables: &'a [f64],
    pub tables: &'a [Table],
    /// See [`crate::program::Words::texts`].
    pub texts: &'a [String],
}

impl Known<'_> {
    pub(crate) fn look(&self, table: u32, column: u32, key: f64) -> Result<f64, String> {
        let table = &self.tables[table as usize];
        let row = table.row(key).ok_or_else(|| {
            let at = table.key.map(|it| &table.columns[it as usize].1);
            let text = match at {
                Some(Holds::Text | Holds::Choice(_)) => self.texts.get(key as usize),
                _ => None,
            };
            table.no_row(&text.map_or_else(|| format!("{key}"), |it| format!("\"{it}\"")))
        })?;
        Ok(row[column as usize])
    }
}

impl Program {
    /// The next value of a setting. It is never below 0. `order` has the values
    /// of the entity, if there is one, and `variables` those of the model.
    pub(crate) fn draw(
        &self,
        sampler: Sampler,
        stream: &mut Stream,
        order: &[f64],
        variables: &[f64],
    ) -> Result<f64, String> {
        match sampler {
            Sampler::Attribute { attribute, times } => Ok(order[attribute as usize] * times),
            Sampler::Formula(at) => {
                let known = Known {
                    order,
                    variables,
                    tables: &self.words.tables,
                    texts: &self.words.texts,
                };
                work_out(&self.formulas[at as usize], known, stream)
            }
            other => Ok(stream.draw(other)),
        }
    }

    /// What a new entity of this type has, or one without a type. Each value has
    /// its own stream.
    pub(crate) fn draw_values(
        &self,
        of: Option<u32>,
        streams: &mut [Stream],
        values: &mut [f64],
        variables: &[f64],
    ) -> Result<(), String> {
        let samplers = of.map_or(&self.defaults, |of| &self.types[of as usize].values);
        for (value, (stream, sampler)) in values.iter_mut().zip(streams.iter_mut().zip(samplers)) {
            *value = self.draw(*sampler, stream, &[], variables)?;
        }
        Ok(())
    }
}

/// The result of a formula, or 0 where that is below 0.
pub fn work_out(terms: &[Term], known: Known, stream: &mut Stream) -> Result<f64, String> {
    let result = finite(raw(terms, known, stream)?)?;
    if result < 1e10 {
        Ok(result.max(0.0))
    } else {
        Err("This gives an extremely large number".into())
    }
}

/// Like [`work_out`], but it can be below 0.
pub fn raw(terms: &[Term], known: Known, stream: &mut Stream) -> Result<f64, String> {
    let mut all: Vec<f64> = Vec::with_capacity(8);
    for term in terms {
        let mut take = || all.pop().expect("the compiler puts them there");
        let next = match *term {
            Term::Number(number) => number,
            Term::Attribute(at) => known.order[at as usize],
            Term::Variable(at) => known.variables[at as usize],
            Term::Look { table, column } => known.look(table, column, take())?,
            Term::Ask(..) => return Err("This works only in a statistic".into()),
            Term::Negate => -take(),
            Term::Binary(op) => {
                let right = take();
                binary(op, take(), right)
            }
            Term::Call(function, count) => {
                let from = all.len() - count as usize;
                let value = evaluate(function, &all[from..], stream, 0.0, &|_| None)?;
                all.truncate(from);
                value
            }
        };
        all.push(next);
    }
    Ok(all.pop().expect("a formula has a result"))
}

/// Whether a function that draws can use these values. If not, what is wrong.
pub fn check(function: Function, values: &[f64]) -> Result<(), String> {
    // Written like this so that something that is no number fails as well.
    let need = |ok: bool, message: &str| ok.then_some(()).ok_or_else(|| message.to_owned());
    let at = |i: usize| values[i];
    let spread = |name: &str| {
        need(at(0) > 0.0, &format!("{name} needs an average above 0"))?;
        let message = format!("The spread of {name} can be 0 to 5 times the average");
        need((0.0..=5.0 * at(0)).contains(&at(1)), &message)
    };
    match function {
        Function::Exponential => need(at(0) > 0.0, "exponential needs an average above 0"),
        Function::Uniform => need(at(0) <= at(1), "uniform needs the lowest value first"),
        Function::Triangular => need(
            at(0) <= at(1) && at(1) <= at(2),
            "triangular needs the lowest, the usual and the highest value",
        ),
        Function::Normal => {
            need(at(0).is_finite(), "normal needs an average")?;
            need(at(1) >= 0.0, "normal needs a spread of 0 or more")
        }
        Function::Lognormal => spread("lognormal"),
        Function::Gamma => spread("gamma"),
        Function::Erlang => {
            need(at(0) > 0.0, "erlang needs an average above 0")?;
            let is_whole = at(1).fract() == 0.0 && (1.0..=MOST_STEPS).contains(&at(1));
            need(is_whole, "erlang needs 1 to 50 steps")
        }
        Function::Weibull => {
            need(at(0) > 0.0, "weibull needs an average above 0")?;
            let is_shape = (0.5..=10.0).contains(&at(1));
            need(is_shape, "The ageing of weibull can be 0.5 to 10")
        }
        Function::Poisson => {
            let is_mean = (0.0..=MOST_POISSON).contains(&at(0));
            need(is_mean, "poisson needs an average from 0 to 500")
        }
        Function::Values => {
            let (pairs, rest) = values.as_chunks::<2>();
            need(
                rest.is_empty(),
                "values needs pairs: a value and its share, then the next value",
            )?;
            let is_share = |it: &[f64; 2]| it[1] >= 0.0 && it[1].is_finite();
            need(pairs.iter().all(is_share), "A share must be 0 or more")?;
            let all: f64 = pairs.iter().map(|it| it[1]).sum();
            need(all > 0.0, "One share of values must be above 0")
        }
        _ => Ok(()),
    }
}
