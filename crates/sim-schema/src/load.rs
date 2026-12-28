//! Reads documents from text, bringing old versions up to date.

use crate::diagnostics::Diagnostic;
use crate::experiments::ExperimentsDocument;
use crate::layout::LayoutDocument;
use crate::migrate;
use crate::model::{ModelDocument, SCHEMA_VERSION};
use crate::tests::TestsDocument;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value};

/// Elements stored by ID, which are checked one by one.
const COLLECTIONS: [&str; 7] = [
    "parameters",
    "attributes",
    "entityTypes",
    "functions",
    "subsystems",
    "blocks",
    "connections",
];

/// `migrations()[n]` turns version `n` into `n + 1`.
const MIGRATIONS: [fn(&mut Map<String, Value>); SCHEMA_VERSION as usize] = [
    // Version 0 had only a name. Everything new has a default.
    |_| {},
    migrate::to_2,
];

pub fn load_model(text: &str) -> Result<ModelDocument, Vec<Diagnostic>> {
    load(text, "model.json")
}

pub fn load_layout(text: &str) -> Result<LayoutDocument, Vec<Diagnostic>> {
    load(text, "layout.json")
}

pub fn load_experiments(text: &str) -> Result<ExperimentsDocument, Vec<Diagnostic>> {
    load(text, "experiments.json")
}

pub fn load_tests(text: &str) -> Result<TestsDocument, Vec<Diagnostic>> {
    load(text, "tests.json")
}

/// Formats a document for saving. Keys of elements are sorted.
pub fn save<T: serde::Serialize>(document: &T) -> String {
    let text = serde_json::to_string_pretty(document);
    text.expect("documents hold no maps with other keys than text") + "\n"
}

fn load<T: DeserializeOwned>(text: &str, file: &str) -> Result<T, Vec<Diagnostic>> {
    let whole = |message: String| vec![Diagnostic::error(None, None, message)];
    let value: Value =
        serde_json::from_str(text).map_err(|e| whole(format!("{file} is not valid JSON: {e}")))?;
    let Value::Object(mut root) = value else {
        return Err(whole(format!("{file} does not hold a document")));
    };
    update(&mut root, file).map_err(whole)?;

    // One problem would otherwise hide all others, and its place is unknown.
    let mut problems = Vec::new();
    for name in COLLECTIONS {
        let Some(Value::Object(elements)) = root.get(name) else {
            continue;
        };
        for (id, element) in elements {
            let mut only = Map::new();
            only.insert(id.clone(), element.clone());
            let mut probe = Map::new();
            for required in ["schemaVersion", "name"] {
                if let Some(value) = root.get(required) {
                    probe.insert(required.to_owned(), value.clone());
                }
            }
            probe.insert(name.to_owned(), Value::Object(only));
            if let Err(error) = T::deserialize(Value::Object(probe)) {
                problems.push(Diagnostic::error(Some(id), None, error.to_string()));
            }
        }
    }
    if !problems.is_empty() {
        return Err(problems);
    }
    T::deserialize(Value::Object(root)).map_err(|e| whole(format!("{file}: {e}")))
}

fn update(root: &mut Map<String, Value>, file: &str) -> Result<(), String> {
    let version = root
        .get("schemaVersion")
        .and_then(Value::as_u64)
        .ok_or_else(|| format!("{file} has no schemaVersion"))?;
    if version > SCHEMA_VERSION.into() {
        return Err(format!(
            "{file} was made with a newer version of Jamlong. Update the app to open it"
        ));
    }
    for step in &MIGRATIONS[version as usize..] {
        step(root);
    }
    root.insert("schemaVersion".to_owned(), SCHEMA_VERSION.into());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_0_still_loads() {
        let model = load_model(include_str!("../fixtures/v0/model.json")).unwrap();
        assert_eq!(model.schema_version, SCHEMA_VERSION);
        assert_eq!(model.name, "Empty");
        assert_eq!(model.run.start, "08:00");
    }

    /// Each file of version 1 with the same in version 2.
    macro_rules! both {
        ($name:literal) => {
            (
                include_str!(concat!("../fixtures/v1/", $name)),
                include_str!(concat!("../fixtures/v2/", $name)),
            )
        };
    }

    #[test]
    fn version_1_becomes_version_2() {
        let (old, new) = both!("model.json");
        assert_eq!(save(&load_model(old).unwrap()), new);
        let (old, new) = both!("values.json");
        assert_eq!(save(&load_model(old).unwrap()), new);
        let (old, new) = both!("layout.json");
        assert_eq!(save(&load_layout(old).unwrap()), new);
        let (old, new) = both!("experiments.json");
        assert_eq!(save(&load_experiments(old).unwrap()), new);
        let (old, new) = both!("tests.json");
        assert_eq!(save(&load_tests(old).unwrap()), new);
    }

    #[test]
    fn saving_and_loading_changes_nothing() {
        let text = both!("model.json").1;
        assert_eq!(save(&load_model(text).unwrap()), text);
        let text = both!("values.json").1;
        assert_eq!(save(&load_model(text).unwrap()), text);
        let text = both!("layout.json").1;
        assert_eq!(save(&load_layout(text).unwrap()), text);
        let text = both!("experiments.json").1;
        assert_eq!(save(&load_experiments(text).unwrap()), text);
        let text = both!("tests.json").1;
        assert_eq!(save(&load_tests(text).unwrap()), text);
    }

    #[test]
    fn problems_name_their_element() {
        let problems = load_model(
            r#"{"schemaVersion": 1, "name": "Broken", "blocks": {
                "a": {"name": "A", "settings": {"kind": "queue", "maxWaitin": 3}},
                "b": {"name": "B", "settings": {"kind": "sink"}},
                "c": {"name": "C", "settings": {"kind": "teleporter"}}
            }}"#,
        )
        .unwrap_err();
        let elements: Vec<_> = problems.iter().map(|p| p.element.as_deref()).collect();
        assert_eq!(elements, [Some("a"), Some("c")]);
        assert!(problems[0].message.contains("maxWaitin"));
    }

    #[test]
    fn refuses_what_it_cannot_read() {
        for text in [
            "{",
            "[]",
            r#"{"name": "No version"}"#,
            r#"{"schemaVersion": 99, "name": "New"}"#,
            r#"{"schemaVersion": 1, "name": "Typo", "nmae": 1}"#,
        ] {
            assert_eq!(load_model(text).unwrap_err().len(), 1, "{text}");
        }
    }
}
