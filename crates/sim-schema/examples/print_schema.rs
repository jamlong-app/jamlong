//! Prints the JSON Schema of all documents, or with `--specs` the block specs.
//! Used by `pnpm gen`.

use sim_schema::{documents_schema, spec::block_specs};

fn main() {
    let text = if std::env::args().any(|a| a == "--specs") {
        serde_json::to_string_pretty(&block_specs())
    } else {
        serde_json::to_string_pretty(&documents_schema())
    };
    println!("{}", text.expect("always valid JSON"));
}
