//! Reads the part of Luau that a diagram can show: formulas, and scripts whose
//! every statement is a step.

use sim_core::program::{Binary, Hook};
pub use sim_schema::names::{is_keyword, is_name, quote};
use sim_schema::units::{Quantity, Unit};

/// Deeper formulas and decisions are refused, like in Luau.
const DEEPEST: usize = 30;

/// What is wrong, and in which line.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Problem {
    pub line: u32,
    pub message: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Expr {
    pub what: What,
    pub line: u32,
    /// Where it is in the text, in bytes.
    pub span: (usize, usize),
}

#[derive(Clone, Debug, PartialEq)]
pub enum What {
    Number(f64),
    /// With its unit, which only values of settings have.
    Quantity(Quantity),
    Text(String),
    YesNo(bool),
    /// A helper value.
    Name(String),
    /// Of the entity.
    Field(String),
    /// The value of a column in the row of a table that has this key.
    Cell {
        table: String,
        key: Box<Expr>,
        column: String,
    },
    Not(Box<Expr>),
    Negate(Box<Expr>),
    And(Box<Expr>, Box<Expr>),
    Or(Box<Expr>, Box<Expr>),
    Binary(Binary, Box<Expr>, Box<Expr>),
    /// Rounded down.
    WholeDivide(Box<Expr>, Box<Expr>),
    Join(Box<Expr>, Box<Expr>),
    Call(String, Vec<Expr>),
}

#[derive(Clone, Debug, PartialEq)]
pub enum Statement {
    If {
        /// Each condition with its statements.
        arms: Vec<(Expr, Vec<Self>)>,
        otherwise: Vec<Self>,
    },
    Set {
        local: bool,
        what: Expr,
        /// In `x += 2`, the sign.
        change: Option<char>,
        to: Expr,
    },
    Call(Expr),
    Return(Expr),
}

pub struct Script {
    pub hooks: Vec<(Hook, Vec<Statement>)>,
    /// Without the marks in front.
    pub comments: Vec<String>,
}

#[derive(Clone, Debug, PartialEq)]
enum Token {
    Number(f64),
    Quantity(Quantity),
    Text(String),
    Name(String),
    Sign(&'static str),
    End,
}

struct Placed {
    token: Token,
    line: u32,
    span: (usize, usize),
}

/// The longest first.
const SIGNS: [&str; 34] = [
    "...", "..=", "//=", "==", "~=", "<=", ">=", "..", "//", "+=", "-=", "*=", "/=", "%=", "^=",
    "::", "->", "+", "-", "*", "/", "%", "^", "<", ">", "=", "(", ")", "[", "]", ".", ",", ";",
    "#",
];
fn problem<T>(line: u32, message: impl Into<String>) -> Result<T, Problem> {
    let message = message.into();
    Err(Problem { line, message })
}

/// With `units`, `5 min` is one token.
fn tokens(source: &str, units: bool) -> Result<(Vec<Placed>, Vec<String>), Problem> {
    let bytes = source.as_bytes();
    let (mut at, mut line) = (0, 1);
    let (mut all, mut comments) = (Vec::new(), Vec::new());
    while at < bytes.len() {
        let start = at;
        let rest = &source[at..];
        let c = bytes[at];
        let token = if c == b'\n' {
            line += 1;
            at += 1;
            continue;
        } else if c.is_ascii_whitespace() {
            at += 1;
            continue;
        } else if rest.starts_with("--[") {
            return problem(
                line,
                "A comment over several lines has no place in a diagram",
            );
        } else if rest.starts_with("--") {
            let end = rest.find('\n').unwrap_or(rest.len());
            comments.push(rest[2..end].trim().to_owned());
            at += end;
            continue;
        } else if c.is_ascii_digit()
            || (c == b'.' && bytes.get(at + 1).is_some_and(u8::is_ascii_digit))
        {
            let mut end = at;
            while end < bytes.len() {
                let is_sign =
                    matches!(bytes[end], b'+' | b'-') && matches!(bytes[end - 1], b'e' | b'E');
                if !(bytes[end].is_ascii_alphanumeric()
                    || bytes[end] == b'.'
                    || bytes[end] == b'_'
                    || (is_sign && end > at))
                {
                    break;
                }
                end += 1;
            }
            let mut text = &source[start..end];
            let mut unit = None;
            if units {
                let letters = |c: char| c.is_ascii_alphabetic();
                // "5min" is a number and a unit, but "1e3" is a number.
                if text.parse::<f64>().is_err() {
                    text = text.split(letters).next().unwrap_or(text);
                }
                end = start + text.len();
                let after = source[end..].trim_start_matches(' ');
                if let Some((found, length)) = Unit::at_start(after) {
                    unit = Some(found);
                    end = source.len() - after.len() + length;
                }
            }
            at = end;
            match (text.parse::<f64>(), unit) {
                (Ok(value), Some(unit)) if value.is_finite() => {
                    Token::Quantity(Quantity { value, unit })
                }
                (Ok(number), None) if number.is_finite() => Token::Number(number),
                _ => return problem(line, format!("\"{}\" is not a number", &source[start..end])),
            }
        } else if c == b'"' || c == b'\'' {
            let (text, length) = quoted(rest, line)?;
            at += length;
            Token::Text(text)
        } else if c.is_ascii_alphabetic() || c == b'_' {
            let is_part = |c: &u8| c.is_ascii_alphanumeric() || *c == b'_';
            at += rest.bytes().take_while(|c| is_part(c)).count();
            Token::Name(source[start..at].to_owned())
        } else if let Some(sign) = SIGNS.into_iter().find(|sign| rest.starts_with(sign)) {
            at += sign.len();
            Token::Sign(sign)
        } else {
            let letter = rest.chars().next().unwrap_or(' ');
            return problem(line, format!("\"{letter}\" has no meaning here"));
        };
        all.push(Placed {
            token,
            line,
            span: (start, at),
        });
    }
    all.push(Placed {
        token: Token::End,
        line,
        span: (at, at),
    });
    Ok((all, comments))
}

/// A text, and how long it is with its quotes.
fn quoted(source: &str, line: u32) -> Result<(String, usize), Problem> {
    let mut letters = source.char_indices();
    let (_, quote) = letters.next().expect("the caller saw it");
    let mut text = String::new();
    while let Some((at, letter)) = letters.next() {
        match letter {
            '\n' => break,
            '\\' => match letters.next() {
                Some((_, 'n')) => text.push('\n'),
                Some((_, 't')) => text.push('\t'),
                Some((_, letter @ ('\\' | '"' | '\''))) => text.push(letter),
                _ => return problem(line, "A diagram cannot show this kind of text"),
            },
            _ if letter == quote => return Ok((text, at + 1)),
            _ => text.push(letter),
        }
    }
    problem(line, "This text has no closing quote")
}

pub fn formula(source: &str) -> Result<Expr, String> {
    one(source, false)
}

/// Like [`formula`], but numbers can have a unit.
pub fn value(source: &str) -> Result<Expr, String> {
    one(source, true)
}

fn one(source: &str, units: bool) -> Result<Expr, String> {
    let read = || {
        let (tokens, comments) = tokens(source, units)?;
        let mut reader = Reader { tokens, at: 0 };
        if reader.is_end() {
            return problem(1, "Enter a value");
        }
        let expr = reader.expr(0, 0)?;
        if !reader.is_end() || !comments.is_empty() {
            return problem(1, format!("{} is one thing too many", reader.found()));
        }
        Ok(expr)
    };
    read().map_err(|it| it.message)
}

/// Fails with the first thing that no step can show.
pub fn script(source: &str) -> Result<Script, Problem> {
    let (tokens, comments) = tokens(source, false)?;
    let mut reader = Reader { tokens, at: 0 };
    let mut hooks: Vec<(Hook, Vec<Statement>)> = Vec::new();
    while !reader.is_end() {
        let line = reader.line();
        if !reader.eat_name("function") {
            let message = format!("{} is outside of a function", reader.found());
            return problem(line, message);
        }
        let name = reader.name("the name of a function")?;
        let Some(hook) = Hook::ALL.into_iter().find(|hook| hook.name() == name) else {
            return problem(line, format!("{name} is a function of your own"));
        };
        if hooks.iter().any(|(it, _)| *it == hook) {
            return problem(line, format!("{name} is there twice"));
        }
        reader.need("(")?;
        if !reader.eat(")") {
            if reader.name("entity")? != "entity" {
                return problem(line, format!("Write {name}(entity)"));
            }
            reader.need(")")?;
        }
        let body = reader.block(&["end"], 0)?;
        reader.at += 1;
        hooks.push((hook, body));
    }
    Ok(Script { hooks, comments })
}

/// Like [`script`], for what stands inside one function. With its comments.
pub fn body(source: &str) -> Result<(Vec<Statement>, Vec<String>), Problem> {
    let (tokens, comments) = tokens(source, false)?;
    let mut reader = Reader { tokens, at: 0 };
    let mut all = Vec::new();
    while !reader.is_end() {
        if !reader.eat(";") {
            all.push(reader.statement(0)?);
        }
    }
    Ok((all, comments))
}

struct Reader {
    tokens: Vec<Placed>,
    at: usize,
}

impl Reader {
    fn token(&self) -> &Token {
        &self.tokens[self.at].token
    }

    fn line(&self) -> u32 {
        self.tokens[self.at].line
    }

    fn is_end(&self) -> bool {
        *self.token() == Token::End
    }

    fn is(&self, sign: &str) -> bool {
        matches!(self.token(), Token::Sign(it) if *it == sign)
    }

    fn eat(&mut self, sign: &str) -> bool {
        let found = self.is(sign);
        self.at += usize::from(found);
        found
    }

    fn is_word(&self, name: &str) -> bool {
        matches!(self.token(), Token::Name(it) if it == name)
    }

    fn eat_name(&mut self, name: &str) -> bool {
        let found = self.is_word(name);
        self.at += usize::from(found);
        found
    }

    /// The token here, for messages.
    fn found(&self) -> String {
        match self.token() {
            Token::Number(number) => format!("{number}"),
            Token::Quantity(it) => format!("{}", it.value),
            Token::Text(text) => quote(text),
            Token::Name(name) => format!("\"{name}\""),
            Token::Sign(sign) => format!("\"{sign}\""),
            Token::End => "The end".into(),
        }
    }

    fn need(&mut self, sign: &str) -> Result<(), Problem> {
        if self.eat(sign) {
            return Ok(());
        }
        let message = format!("Expected \"{sign}\", but found {}", self.found());
        problem(self.line(), message)
    }

    fn name(&mut self, what: &str) -> Result<String, Problem> {
        if let Token::Name(name) = self.token()
            && !is_keyword(name)
        {
            let name = name.clone();
            self.at += 1;
            return Ok(name);
        }
        let message = format!("Expected {what}, but found {}", self.found());
        problem(self.line(), message)
    }

    /// Up to one of these words, which stays.
    fn block(&mut self, ends: &[&str], depth: usize) -> Result<Vec<Statement>, Problem> {
        if depth > DEEPEST {
            return problem(
                self.line(),
                "There are too many decisions inside each other",
            );
        }
        let mut all = Vec::new();
        while !ends.iter().any(|end| self.is_word(end)) {
            if self.is_end() {
                return problem(self.line(), "An \"end\" is missing");
            }
            if !self.eat(";") {
                all.push(self.statement(depth)?);
            }
        }
        Ok(all)
    }

    fn statement(&mut self, depth: usize) -> Result<Statement, Problem> {
        let line = self.line();
        if self.eat_name("if") {
            let mut arms = Vec::new();
            loop {
                let test = self.expr(0, 0)?;
                if !self.eat_name("then") {
                    let message = format!("Expected \"then\", but found {}", self.found());
                    return problem(self.line(), message);
                }
                let depth = depth + 1 + arms.len();
                arms.push((test, self.block(&["elseif", "else", "end"], depth)?));
                if !self.eat_name("elseif") {
                    break;
                }
            }
            let otherwise = if self.eat_name("else") {
                self.block(&["end"], depth + arms.len())?
            } else {
                Vec::new()
            };
            self.at += 1;
            return Ok(Statement::If { arms, otherwise });
        }
        if self.eat_name("return") {
            let ends = |it: &Self| {
                it.is_end() || ["end", "else", "elseif"].iter().any(|end| it.is_word(end))
            };
            if ends(self) {
                return problem(line, "\"return\" has no step in a diagram without a value");
            }
            let value = self.expr(0, 0)?;
            self.eat(";");
            if !ends(self) {
                return problem(self.line(), "Nothing can stand after \"return\"");
            }
            return Ok(Statement::Return(value));
        }
        let local = self.eat_name("local");
        if let Token::Name(word) = self.token()
            && is_keyword(word)
        {
            return problem(line, format!("\"{word}\" has no step in a diagram"));
        }
        let what = self.value(0)?;
        if matches!(what.what, What::Call(..)) && !local {
            return Ok(Statement::Call(what));
        }
        if !matches!(what.what, What::Name(_) | What::Field(_)) {
            return problem(line, "This does nothing");
        }
        let change = ["+=", "-=", "*=", "/=", "%="]
            .into_iter()
            .find(|sign| self.eat(sign));
        if change.is_none() {
            self.need("=")?;
        }
        let to = self.expr(0, 0)?;
        if self.is(",") {
            return problem(line, "Several values at once have no step in a diagram");
        }
        Ok(Statement::Set {
            local,
            what,
            change: change.and_then(|sign| sign.chars().next()),
            to,
        })
    }

    /// `level` is how tightly the signs around it bind.
    fn expr(&mut self, level: usize, depth: usize) -> Result<Expr, Problem> {
        const TIGHTEST: usize = 6;
        if depth > DEEPEST {
            return problem(
                self.line(),
                "This formula is too long. Split it into several steps",
            );
        }
        if level == TIGHTEST {
            return self.unary(depth);
        }
        let mut left = self.expr(level + 1, depth)?;
        let mut length = 0;
        loop {
            let (line, start) = (self.line(), left.span.0);
            type Join = fn(Box<Expr>, Box<Expr>) -> What;
            let sign = |op: &'static str| -> Option<Join> {
                Some(match (level, op) {
                    (0, "or") => What::Or,
                    (1, "and") => What::And,
                    (2, "<") => |a, b| What::Binary(Binary::Less, a, b),
                    (2, "<=") => |a, b| What::Binary(Binary::AtMost, a, b),
                    (2, ">") => |a, b| What::Binary(Binary::More, a, b),
                    (2, ">=") => |a, b| What::Binary(Binary::AtLeast, a, b),
                    (2, "==") => |a, b| What::Binary(Binary::Equal, a, b),
                    (2, "~=") => |a, b| What::Binary(Binary::Different, a, b),
                    (3, "..") => What::Join,
                    (4, "+") => |a, b| What::Binary(Binary::Add, a, b),
                    (4, "-") => |a, b| What::Binary(Binary::Subtract, a, b),
                    (5, "*") => |a, b| What::Binary(Binary::Multiply, a, b),
                    (5, "/") => |a, b| What::Binary(Binary::Divide, a, b),
                    (5, "%") => |a, b| What::Binary(Binary::Modulo, a, b),
                    (5, "//") => What::WholeDivide,
                    _ => return None,
                })
            };
            let join = match self.token() {
                Token::Sign(it) => sign(it),
                Token::Name(it) if it == "or" => sign("or"),
                Token::Name(it) if it == "and" => sign("and"),
                _ => None,
            };
            let Some(join) = join else {
                return Ok(left);
            };
            self.at += 1;
            // A long sum is a deep tree as well.
            length += 1;
            let right = self.expr(level + 1, depth + length)?;
            let span = (start, right.span.1);
            left = Expr {
                what: join(Box::new(left), Box::new(right)),
                line,
                span,
            };
        }
    }

    fn unary(&mut self, depth: usize) -> Result<Expr, Problem> {
        let (line, start) = (self.line(), self.tokens[self.at].span.0);
        type Change = fn(Box<Expr>) -> What;
        let change: Change = if self.eat_name("not") {
            What::Not
        } else if self.eat("-") {
            What::Negate
        } else {
            return self.value(depth);
        };
        if depth > DEEPEST {
            return problem(
                line,
                "This formula is too long. Split it into several steps",
            );
        }
        let inner = self.unary(depth + 1)?;
        let span = (start, inner.span.1);
        let what = change(Box::new(inner));
        Ok(Expr { what, line, span })
    }

    fn value(&mut self, depth: usize) -> Result<Expr, Problem> {
        let (line, start) = (self.line(), self.tokens[self.at].span.0);
        let what = match self.token().clone() {
            Token::Number(number) => {
                self.at += 1;
                What::Number(number)
            }
            Token::Quantity(quantity) => {
                self.at += 1;
                What::Quantity(quantity)
            }
            Token::Text(text) => {
                self.at += 1;
                What::Text(text)
            }
            Token::Name(name) if name == "true" || name == "false" => {
                self.at += 1;
                What::YesNo(name == "true")
            }
            Token::Name(name) if !is_keyword(&name) => {
                self.at += 1;
                self.named(name, depth)?
            }
            Token::Sign("(") => {
                self.at += 1;
                let inner = self.expr(0, depth + 1)?;
                self.need(")")?;
                // With its brackets, so that its text means the same elsewhere.
                inner.what
            }
            _ => {
                let message = format!("Expected a value, but found {}", self.found());
                return problem(line, message);
            }
        };
        if self.is("^") {
            let message = "\"^\" has no step in a diagram. Multiply instead, or write a script";
            return problem(line, message);
        }
        if self.is(".") || self.is("[") {
            return problem(line, format!("{} has no meaning here", self.found()));
        }
        let span = (start, self.tokens[self.at - 1].span.1);
        Ok(Expr { what, line, span })
    }

    fn named(&mut self, mut name: String, depth: usize) -> Result<What, Problem> {
        if name == "entity" {
            if self.eat("[") {
                let Token::Text(key) = self.token().clone() else {
                    return problem(self.line(), "Expected a name in quotes after entity[");
                };
                self.at += 1;
                self.need("]")?;
                return Ok(What::Field(key));
            }
            if !self.eat(".") {
                return problem(
                    self.line(),
                    "Say what of the entity, such as entity.high_priority",
                );
            }
            return Ok(What::Field(self.name("a name after entity.")?));
        }
        if self.eat("[") {
            let key = Box::new(self.expr(0, depth + 1)?);
            self.need("]")?;
            if !self.eat(".") {
                let message = format!("Say which column of {name}, such as {name}[...].time");
                return problem(self.line(), message);
            }
            let column = self.name("the name of a column")?;
            let table = name;
            return Ok(What::Cell { table, key, column });
        }
        while self.eat(".") {
            name = format!("{name}.{}", self.name("a name after the dot")?);
        }
        if !self.eat("(") {
            return Ok(What::Name(name));
        }
        let mut values = Vec::new();
        while !self.eat(")") {
            if !values.is_empty() {
                self.need(",")?;
            }
            values.push(self.expr(0, depth + 1)?);
        }
        Ok(What::Call(name, values))
    }
}
