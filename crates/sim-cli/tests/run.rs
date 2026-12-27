//! Runs the program as a user does.

use std::process::{Command, Output};

const MODEL: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../examples/packing/model.json"
);

fn jamlong(args: &[&str]) -> Output {
    let mut command = Command::new(env!("CARGO_BIN_EXE_jamlong"));
    command.args(args).output().unwrap()
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8(bytes.to_vec()).unwrap()
}

#[test]
fn the_same_seed_gives_the_same_results() {
    let run = |seed| {
        let output = jamlong(&[
            "run",
            MODEL,
            "--json",
            "--replications",
            "8",
            "--seed",
            seed,
        ]);
        assert!(output.status.success(), "{}", text(&output.stderr));
        text(&output.stdout)
    };
    assert_eq!(run("1"), run("1"));
    assert_ne!(run("1"), run("2"));
}

#[test]
fn prints_a_table_with_intervals() {
    let output = jamlong(&["run", MODEL, "--replications", "3"]);
    let table = text(&output.stdout);
    assert!(table.contains("packing") && table.contains('±'), "{table}");
}

#[test]
fn compares_the_scenarios_of_an_experiment() {
    const COMPARED: &str = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../examples/steady-machine/model.json"
    );
    let table = |runs| {
        let output = jamlong(&["experiment", COMPARED, "--replications", runs]);
        assert!(output.status.success(), "{}", text(&output.stderr));
        text(&output.stdout)
    };
    let few = table("10");
    assert!(
        few.contains("Steady machine") && few.contains("not clear"),
        "{few}"
    );
    let many = table("200");
    assert!(many.contains(", clear"), "{many}");
}

#[test]
fn explains_what_is_wrong() {
    for (args, expected) in [
        (&["walk"][..], "\"experiment\""),
        (&["run"], "model.json"),
        (&["run", "missing.json"], "missing.json"),
        (&["run", MODEL, "--seed", "x"], "--seed"),
        (&["run", MODEL, "--replications", "0"], "--replications"),
        (&["run", MODEL, "--fast"], "--fast"),
    ] {
        let output = jamlong(args);
        assert!(!output.status.success(), "{args:?}");
        let message = text(&output.stderr);
        assert!(message.contains(expected), "{args:?}: {message}");
    }
}
