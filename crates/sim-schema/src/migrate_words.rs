//! Version 4: what moves through a model is an entity. Formulas and scripts say
//! `entity.lines` instead of `order.lines`, and `entity.high_priority` instead
//! of `order.rush`. The studio does the same (`upgrade-words.ts`), and both are
//! tested with the same files.

use crate::names::{field, keys, keys_beside, quote, short};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet};

type Object = Map<String, Value>;

const OLD: &str = "order";
const NEW: &str = "entity";

#[derive(Clone, Copy, PartialEq)]
enum Text {
    /// In a script, the word can stand alone, as in `on_arrive(order)`.
    Script,
    Formula,
    /// Asks for `orders("Name")` as well.
    Statistic,
}

/// What changes in every text of a model.
struct Words {
    /// The attributes that formulas call something else now.
    fields: BTreeMap<String, String>,
    /// For what the model itself called `entity`, which has a meaning now.
    instead: Option<String>,
    /// A setting can name an element, and is no formula then.
    ids: BTreeSet<String>,
}

pub fn to_4(root: &mut Object) {
    let words = Words::of(root);
    if let Some(name) = &words.instead {
        give_way(root, name);
    }
    words.floor(root);
    for floor in each(root, "subsystems") {
        words.floor(floor);
    }
    for kind in each(root, "entityTypes") {
        words.texts(kind.get_mut("values"));
        for state in each(kind, "states") {
            words.state(state);
        }
    }
    for (list, key) in [("attributes", "default"), ("variables", "start")] {
        for it in each(root, list) {
            // All others hold a text as it is.
            let measures = it.get("measures").and_then(Value::as_str);
            if matches!(measures, Some("number" | "time")) {
                words.change(it.get_mut(key), Text::Formula);
            }
        }
    }
    for it in each(root, "statistics") {
        if let Some(Value::Object(measures)) = it.get_mut("measures") {
            words.change(measures.get_mut("formula"), Text::Statistic);
        }
    }
    for it in each(root, "functions") {
        words.logic(it.get_mut("logic"));
    }
    // Of an experiment, which does not know its model.
    if let Some(Value::Array(scenarios)) = root.get_mut("scenarios") {
        for scenario in scenarios {
            words.texts(scenario.get_mut("values"));
        }
    }
}

/// The elements of a list that has them by their ID.
fn each<'a>(of: &'a mut Object, list: &str) -> impl Iterator<Item = &'a mut Object> {
    let all = of.get_mut(list).and_then(Value::as_object_mut);
    (all.into_iter().flat_map(Map::values_mut)).filter_map(Value::as_object_mut)
}

/// Another name for inputs, variables, tables and functions called `entity`.
fn give_way(root: &mut Object, name: &str) {
    let number = name.trim_start_matches("entity_");
    for it in each(root, "parameters") {
        if let Some(Value::String(own)) = it.get_mut("name")
            && short(own).as_deref() == Some(NEW)
        {
            *own = format!("{} {number}", own.trim());
        }
    }
    for list in ["variables", "tables", "functions"] {
        for it in each(root, list) {
            if it.get("name").and_then(Value::as_str) == Some(NEW) {
                it.insert("name".into(), name.into());
            }
            if let Some(Value::Array(inputs)) = it.get_mut("inputs") {
                for input in inputs.iter_mut().filter(|it| it.as_str() == Some(NEW)) {
                    *input = name.into();
                }
            }
        }
    }
}

impl Words {
    fn of(root: &Object) -> Self {
        let mut attributes: Vec<_> = (root.get("attributes").and_then(Value::as_object))
            .into_iter()
            .flatten()
            .collect();
        attributes.sort_by(|a, b| a.0.cmp(b.0));
        let names = || (attributes.iter()).map(|it| it.1["name"].as_str().unwrap_or(""));
        let before = keys_beside("rush", names());
        let mut fields: BTreeMap<_, _> = before.into_iter().zip(keys(names())).collect();
        fields.insert("rush".into(), "high_priority".into());

        let text = Value::Object(root.clone()).to_string();
        let is_free = |name: &String| !text.contains(name.as_str());
        let free = || (2..).map(|n| format!("{NEW}_{n}")).find(is_free);
        let mut ids = BTreeSet::new();
        collect_keys(&Value::Object(root.clone()), &mut ids);
        Self {
            fields,
            instead: calls_something(root).then(free).flatten(),
            ids,
        }
    }

    fn floor(&self, floor: &mut Object) {
        for block in each(floor, "blocks") {
            if let Some(Value::Object(settings)) = block.get_mut("settings") {
                if settings.get("kind").and_then(Value::as_str) == Some("subsystem") {
                    self.texts(settings.get_mut("values"));
                } else {
                    settings.values_mut().for_each(|it| self.setting(it));
                }
            }
            self.logic(block.get_mut("logic"));
            self.costs(block.get_mut("costs"));
        }
        for link in each(floor, "connections") {
            self.costs(link.get_mut("costs"));
        }
    }

    fn costs(&self, costs: Option<&mut Value>) {
        let costs = costs.and_then(Value::as_object_mut);
        for it in costs.into_iter().flat_map(Map::values_mut) {
            if let Value::Object(it) = it {
                self.change(it.get_mut("amount"), Text::Formula);
            }
        }
    }

    fn state(&self, state: &mut Object) {
        for key in ["enter", "leave"] {
            self.logic(state.get_mut(key));
        }
        let arrows = state.get_mut("arrows").and_then(Value::as_array_mut);
        for arrow in arrows.into_iter().flatten() {
            self.change(arrow.get_mut("test"), Text::Formula);
            self.logic(arrow.get_mut("steps"));
            if let Some(when) = arrow.get_mut("when") {
                self.change(when.get_mut("time"), Text::Formula);
                self.change(when.get_mut("hourly"), Text::Formula);
            }
        }
    }

    fn logic(&self, logic: Option<&mut Value>) {
        let Some(Value::Object(logic)) = logic else {
            return;
        };
        self.change(logic.get_mut("script"), Text::Script);
        match logic.get_mut("steps") {
            Some(Value::Array(steps)) => self.steps(steps),
            // Those of a block, for each moment.
            Some(Value::Object(moments)) => {
                for steps in moments.values_mut().filter_map(Value::as_array_mut) {
                    self.steps(steps);
                }
            }
            _ => {}
        }
    }

    fn steps(&self, steps: &mut [Value]) {
        for step in steps.iter_mut().filter_map(Value::as_object_mut) {
            for key in ["test", "what", "to", "value", "time"] {
                self.change(step.get_mut(key), Text::Formula);
            }
            if let Some(Value::Array(values)) = step.get_mut("values") {
                for value in values {
                    self.change(Some(value), Text::Formula);
                }
            }
            if step.get("function").and_then(Value::as_str) == Some(NEW)
                && let Some(name) = &self.instead
            {
                step.insert("function".into(), name.as_str().into());
            }
            for side in ["yes", "no"] {
                if let Some(Value::Array(steps)) = step.get_mut(side) {
                    self.steps(steps);
                }
            }
        }
    }

    /// Settings, by their keys.
    fn texts(&self, values: Option<&mut Value>) {
        let values = values.and_then(Value::as_object_mut);
        for it in values.into_iter().flat_map(Map::values_mut) {
            self.setting(it);
        }
    }

    fn setting(&self, value: &mut Value) {
        if !value.as_str().is_some_and(|it| self.ids.contains(it)) {
            self.change(Some(value), Text::Formula);
        }
    }

    fn change(&self, value: Option<&mut Value>, what: Text) {
        if let Some(Value::String(text)) = value {
            *text = self.text(text, what);
        }
    }

    fn text(&self, source: &str, what: Text) -> String {
        let mut reader = Reader {
            words: self,
            what,
            source,
            at: 0,
            out: String::with_capacity(source.len()),
        };
        reader.code(false);
        reader.out
    }
}

/// Whether the model has something called `entity`, also inside a script.
fn calls_something(root: &Object) -> bool {
    fn look(value: &Value) -> bool {
        match value {
            Value::String(text) => {
                short(text).as_deref() == Some(NEW) || words_of(text).any(|word| word == NEW)
            }
            Value::Array(all) => all.iter().any(look),
            Value::Object(all) => all.values().any(look),
            _ => false,
        }
    }
    root.values().any(look)
}

fn words_of(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
}

fn collect_keys(value: &Value, to: &mut BTreeSet<String>) {
    match value {
        Value::Object(all) => {
            for (key, it) in all {
                to.insert(key.clone());
                collect_keys(it, to);
            }
        }
        Value::Array(all) => all.iter().for_each(|it| collect_keys(it, to)),
        _ => {}
    }
}

/// Goes through Luau, and changes words where they stand for a value.
struct Reader<'a> {
    words: &'a Words,
    what: Text,
    source: &'a str,
    at: usize,
    out: String,
}

impl<'a> Reader<'a> {
    fn rest(&self) -> &'a str {
        &self.source[self.at..]
    }

    fn take(&mut self, length: usize) {
        self.out.push_str(&self.rest()[..length]);
        self.at += length;
    }

    /// Up to the end, or up to the `}` that ends a value inside of a text.
    fn code(&mut self, inside_text: bool) {
        // Open brackets. A name in `{ order = 1 }` is a key.
        let mut open: Vec<char> = Vec::new();
        while let Some(c) = self.rest().chars().next() {
            let rest = self.rest();
            match c {
                '-' if rest.starts_with("--") => {
                    let long = long_bracket(&rest[2..]).map(|length| length + 2);
                    self.take(long.unwrap_or_else(|| rest.find('\n').unwrap_or(rest.len())));
                }
                '"' | '\'' => self.take(quoted(rest, c)),
                '`' => self.pieces(),
                '[' if long_bracket(rest).is_some() => {
                    self.take(long_bracket(rest).unwrap_or(1));
                }
                '(' | '[' | '{' => {
                    open.push(c);
                    self.take(1);
                }
                '}' if inside_text && open.is_empty() => return,
                ')' | ']' | '}' => {
                    open.pop();
                    self.take(1);
                }
                _ if c.is_ascii_alphabetic() || c == '_' => {
                    let word = word_at(rest);
                    self.word(word, open.last() == Some(&'{'));
                }
                // `2e5` and `0x1f` are no words.
                _ if c.is_ascii_digit() => self.take(word_at(rest).len()),
                _ => self.take(c.len_utf8()),
            }
        }
    }

    /// `` `Text with {values}` ``.
    fn pieces(&mut self) {
        self.take(1);
        while let Some(c) = self.rest().chars().next() {
            match c {
                '\\' => {
                    let next = self.rest().chars().nth(1).map_or(0, char::len_utf8);
                    self.take(1 + next);
                }
                '{' => {
                    self.take(1);
                    self.code(true);
                }
                _ => {
                    self.take(c.len_utf8());
                    if c == '`' {
                        return;
                    }
                }
            }
        }
    }

    fn word(&mut self, word: &'a str, in_table: bool) {
        let before = self.out.trim_end();
        let is_part = (before.ends_with('.') && !before.ends_with("..")) || before.ends_with(':');
        let after = self.rest()[word.len()..].trim_start();
        let is_key = in_table && after.starts_with('=') && !after.starts_with("==");
        let asks = after.starts_with(['.', '[']) && !after.starts_with("..");
        let is_old = word == OLD && (asks || self.what == Text::Script);
        if is_part || is_key {
            self.take(word.len());
        } else if is_old {
            self.at += word.len();
            self.out.push_str(NEW);
            self.field();
        } else if word == NEW
            && let Some(name) = &self.words.instead
        {
            self.at += word.len();
            self.out.push_str(name);
        } else if word == "orders" && self.what == Text::Statistic && after.starts_with('(') {
            self.at += word.len();
            self.out.push_str("entities");
        } else {
            self.take(word.len());
        }
    }

    /// `.lines` or `["Number of lines"]`, if formulas call it something else.
    fn field(&mut self) {
        let rest = self.rest();
        let trimmed = rest.trim_start();
        let found = if let Some(after) = trimmed.strip_prefix('.') {
            let key = word_at(after.trim_start());
            let end = after.trim_start()[key.len()..].len();
            self.words.fields.get(key).map(|it| (it, end))
        } else if let Some(after) = trimmed.strip_prefix('[') {
            let text = after.trim_start();
            let quoted = match text.chars().next() {
                Some(sign @ ('"' | '\'')) => &text[..quoted(text, sign)],
                _ => return,
            };
            let end = text[quoted.len()..].trim_start().strip_prefix(']');
            let mut fields = self.words.fields.iter();
            let is_it = |key: &str| quote(key)[1..] == quoted[1..] || key == inner(quoted);
            end.and_then(|end| {
                let (_, now) = fields.find(|(key, _)| is_it(key))?;
                Some((now, end.len()))
            })
        } else {
            None
        };
        if let Some((now, end)) = found {
            self.out.push_str(&field(now));
            self.at = self.source.len() - end;
        }
    }
}

/// Between the quotes.
fn inner(quoted: &str) -> &str {
    quoted.get(1..quoted.len() - 1).unwrap_or("")
}

fn word_at(text: &str) -> &str {
    let is_letter = |c: char| c.is_ascii_alphanumeric() || c == '_';
    let end = text.find(|c| !is_letter(c)).unwrap_or(text.len());
    &text[..end]
}

/// The length of a text in quotes, with both of them.
fn quoted(text: &str, sign: char) -> usize {
    let mut letters = text.char_indices().skip(1);
    while let Some((at, c)) = letters.next() {
        if c == '\\' {
            letters.next();
        } else if c == sign || c == '\n' {
            return at + 1;
        }
    }
    text.len()
}

/// The length of `[[ ... ]]` or `[==[ ... ]==]`.
fn long_bracket(text: &str) -> Option<usize> {
    let after = text.strip_prefix('[')?;
    let level = after.len() - after.trim_start_matches('=').len();
    after[level..].strip_prefix('[')?;
    let end = format!("]{}]", "=".repeat(level));
    let found = text.find(&end).map(|at| at + end.len());
    Some(found.unwrap_or(text.len()))
}
