//! Problems in a document, each tied to the element that causes it.

use crate::model::Id;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Severity {
    /// The model cannot run.
    Error,
    Warning,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct Diagnostic {
    pub severity: Severity,
    /// The block, connection or parameter. Absent for the model as a whole.
    pub element: Option<Id>,
    /// Name of the setting in the document, if one is to blame.
    pub setting: Option<String>,
    /// In the logic of a block: the line of a script, or the number of a step.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    /// For the user: what is wrong and what to do.
    pub message: String,
}

impl Diagnostic {
    #[must_use]
    pub fn error(element: Option<&str>, setting: Option<&str>, message: String) -> Self {
        Self {
            severity: Severity::Error,
            element: element.map(str::to_owned),
            setting: setting.map(str::to_owned),
            line: None,
            message,
        }
    }

    #[must_use]
    pub fn warning(element: &str, message: String) -> Self {
        Self {
            severity: Severity::Warning,
            ..Self::error(Some(element), None, message)
        }
    }
}
