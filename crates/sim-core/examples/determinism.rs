//! Native half of `pnpm test:golden`. Prints the hashes for a number of events,
//! or with `--window N` every event of that window.

use sim_core::determinism::{events_in_window, hashes};
use std::env::args;

fn main() {
    let args: Vec<String> = args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["--window", window] => print!("{}", events_in_window(number(window))),
        [events] => print!("{}", hashes(number(events))),
        _ => panic!("pass a number of events, or --window and a number"),
    }
}

fn number(text: &str) -> u64 {
    text.parse().expect("a whole number")
}
