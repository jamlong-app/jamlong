//! Model document types. JSON Schema and TypeScript are generated from here.

use schemars::{JsonSchema, Schema, schema_for};
use serde::{Deserialize, Serialize};

/// The contents of `model.json`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ModelDocument {
    /// Version of the document format. Older versions are migrated on load.
    pub schema_version: u32,
    /// Name shown to the user.
    pub name: String,
}

/// JSON Schema for [`ModelDocument`].
#[must_use]
pub fn model_schema() -> Schema {
    schema_for!(ModelDocument)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips() {
        let json = r#"{"schemaVersion":0,"name":"Empty"}"#;
        let doc: ModelDocument = serde_json::from_str(json).unwrap();
        assert_eq!(serde_json::to_string(&doc).unwrap(), json);
    }

    #[test]
    fn rejects_unknown_fields() {
        let json = r#"{"schemaVersion":0,"name":"Empty","nmae":"typo"}"#;
        assert!(serde_json::from_str::<ModelDocument>(json).is_err());
    }
}
