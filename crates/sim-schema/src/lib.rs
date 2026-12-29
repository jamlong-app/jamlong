//! Model document types. JSON Schema and TypeScript are generated from here.

pub mod costs;
pub mod diagnostics;
pub mod experiments;
pub mod layout;
pub mod load;
mod migrate;
mod migrate_words;
pub mod model;
pub mod names;
pub mod spec;
pub mod tests;
pub mod units;

use schemars::{JsonSchema, Schema, schema_for};

/// Everything that the studio exchanges with the engine, in one schema, so
/// shared types are generated once.
#[derive(JsonSchema)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code, reason = "only its schema is used")]
struct Documents {
    model: model::ModelDocument,
    layout: layout::LayoutDocument,
    experiments: experiments::ExperimentsDocument,
    tests: tests::TestsDocument,
    diagnostics: Vec<diagnostics::Diagnostic>,
    block_specs: Vec<spec::BlockSpec>,
}

#[must_use]
pub fn documents_schema() -> Schema {
    schema_for!(Documents)
}
