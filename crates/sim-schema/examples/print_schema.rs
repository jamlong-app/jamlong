//! Prints the model JSON Schema. Used by `pnpm gen`.

fn main() {
    let schema = serde_json::to_string_pretty(&sim_schema::model_schema());
    println!("{}", schema.expect("a schema is always valid JSON"));
}
