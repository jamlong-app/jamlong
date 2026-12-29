//! What formulas call the things of a model.

const KEYWORDS: [&str; 21] = [
    "and", "break", "do", "else", "elseif", "end", "false", "for", "function", "if", "in", "local",
    "nil", "not", "or", "repeat", "return", "then", "true", "until", "while",
];

#[must_use]
pub fn is_keyword(name: &str) -> bool {
    KEYWORDS.contains(&name)
}

/// Whether Luau reads it as one name.
#[must_use]
pub fn is_name(text: &str) -> bool {
    let mut letters = text.bytes();
    let first = letters
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == b'_');
    first && letters.all(|c| c.is_ascii_alphanumeric() || c == b'_') && !is_keyword(text)
}

/// Writes a text as a formula has it.
#[must_use]
pub fn quote(text: &str) -> String {
    let mut out = String::from("\"");
    for letter in text.chars() {
        match letter {
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            '\\' | '"' => out.extend(['\\', letter]),
            _ => out.push(letter),
        }
    }
    out + "\""
}

/// What formulas call each attribute, from their names in the order of their
/// IDs: "Number of lines" is `entity.number_of_lines`. A name that cannot be
/// written like that stands in brackets as it is. The studio does the same
/// (`logic.ts`).
pub fn keys<'a>(names: impl Iterator<Item = &'a str>) -> Vec<String> {
    keys_beside("high_priority", names)
}

/// The same, where formulas know the priority of an entity by another name, as
/// they did before version 4.
pub(crate) fn keys_beside<'a>(priority: &str, names: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut taken = [priority, "age", "number", "type", "work_time", "state"]
        .map(str::to_owned)
        .to_vec();
    let mut all = Vec::new();
    for name in names.map(str::trim) {
        let short = short(name).filter(|it| !taken.contains(it));
        let mut key = short.unwrap_or_else(|| name.to_owned());
        let mut count = 2;
        while taken.contains(&key) {
            key = format!("{name} {count}");
            count += 1;
        }
        taken.push(key.clone());
        all.push(key);
    }
    all
}

/// A name as one word, if it can be: "Packing time" is `packing_time`.
#[must_use]
pub fn short(name: &str) -> Option<String> {
    if !name.is_ascii() {
        return None;
    }
    let words = name.split(|c: char| !c.is_ascii_alphanumeric());
    let words: Vec<_> = (words.filter(|it| !it.is_empty()))
        .map(str::to_ascii_lowercase)
        .collect();
    Some(words.join("_")).filter(|it| is_name(it))
}

/// The attribute with this key.
#[must_use]
pub fn reference(key: &str) -> String {
    format!("entity{}", field(key))
}

/// What stands behind the word for the entity.
pub(crate) fn field(key: &str) -> String {
    if is_name(key) {
        format!(".{key}")
    } else {
        format!("[{}]", quote(key))
    }
}
