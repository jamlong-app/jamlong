//! Prints the JSON Schema of all documents, with `--specs` the block specs,
//! or with `--link-costs` what can cost money at a link. Used by `pnpm gen`.

use sim_schema::{
    documents_schema,
    spec::{block_specs, link_costs},
};

fn main() {
    let asks = |name: &str| std::env::args().any(|a| a == name);
    let text = if asks("--specs") {
        serde_json::to_string_pretty(&block_specs())
    } else if asks("--link-costs") {
        serde_json::to_string_pretty(&link_costs())
    } else {
        serde_json::to_string_pretty(&documents_schema())
    };
    println!("{}", text.expect("always valid JSON"));
}
