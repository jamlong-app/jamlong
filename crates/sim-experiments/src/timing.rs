//! How much of the time of a run goes into the logic that users added.

use serde::Serialize;
use sim_core::engine::{Limits, RunError, RunKey, Simulation};
use sim_core::program::Program;
use std::ops::Range;

/// All times are in milliseconds of this computer. A short model runs many times,
/// and then they are the average of one run.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Timing {
    /// Of the whole run, with its logic.
    pub total: f64,
    /// How often the model ran.
    pub repeats: u32,
    /// How far the run came, in simulated seconds. It ends early when it takes
    /// too long or becomes too large.
    pub simulated: f64,
    pub ended: bool,
    pub events: u64,
    /// The one that took longest comes first.
    pub logic: Vec<LogicPart>,
}

/// The logic of one block at one moment.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LogicPart {
    pub element: String,
    /// As in a script, such as `on_arrive`.
    pub hook: &'static str,
    /// How often it ran.
    pub runs: u64,
    pub time: f64,
}

/// Work between two looks at the clock.
const PIECE: u64 = 20_000;
/// How long to try out the clock itself, in milliseconds.
const TRY_CLOCK: f64 = 10.0;

/// Runs a model for as many milliseconds as `span` says: again and again until its
/// start, and never beyond its end. `clock` gives milliseconds since any moment.
/// Browsers give them in steps of 0.1 ms, so one short run says nothing. Over many
/// calls the steps cancel out.
pub fn time_logic<C: Fn() -> f64 + Clone + 'static>(
    program: Program,
    seed: u64,
    clock: C,
    span: Range<f64>,
    limits: Limits,
) -> Result<Timing, RunError> {
    let key = RunKey {
        seed,
        replication: 0,
    };
    let start = clock();
    let (mut total, mut repeats) = (0.0, 0);
    let mut spent: Vec<f64> = Vec::new();
    let (run, ended, times) = loop {
        let mut run = Simulation::new(program.clone(), key);
        run.pause_at(limits);
        run.measure_logic(Box::new(clock.clone()));
        let began = clock();
        let end = run.program().length;
        let mut ended = false;
        while !ended && clock() - start < span.end && run.take_full().is_none() {
            ended = run.run_for(end, PIECE)?;
        }
        total += clock() - began;
        repeats += 1;
        // Each run is the same, so its logic is in the same order.
        let times = run.logic_times();
        spent.resize(times.len(), 0.0);
        for (sum, it) in spent.iter_mut().zip(&times) {
            *sum += it.time;
        }
        if clock() - start >= span.start {
            break (run, ended, times);
        }
    };
    // By now, the clock is as fast as it was during the runs.
    let look = look_of(&clock);
    let average = |sum: f64| sum / f64::from(repeats);
    let blocks = &run.program().blocks;
    let mut looks = 0;
    let mut logic: Vec<_> = (times.iter().zip(spent))
        .map(|(it, sum)| {
            looks += 2 * it.runs;
            LogicPart {
                element: blocks[it.block as usize].id.clone(),
                hook: it.hook.name(),
                runs: it.runs,
                // Half of each look is inside of what it measures.
                time: (average(sum) - look * it.runs as f64).max(0.0),
            }
        })
        .collect();
    logic.sort_by(|a, b| b.time.total_cmp(&a.time));
    let own: f64 = logic.iter().map(|it| it.time).sum();
    Ok(Timing {
        // Never less than its parts, whatever the clock says.
        total: (average(total) - look * looks as f64).max(own),
        repeats,
        simulated: run.now().as_seconds(),
        ended,
        events: run.events(),
        logic,
    })
}

/// How long one look at the clock takes.
fn look_of(clock: &impl Fn() -> f64) -> f64 {
    const MOST_LOOKS: u32 = 1_000_000;
    let began = clock();
    for count in 1..=MOST_LOOKS {
        let time = clock() - began;
        if time >= TRY_CLOCK {
            return time / f64::from(count);
        }
    }
    0.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::prepare;
    use std::cell::Cell;
    use std::rc::Rc;

    fn program(script: &str) -> Program {
        let typed = serde_json::json!({"mode": "typed", "length": {"value": 6, "unit": "m"}});
        let model = serde_json::json!({
            "schemaVersion": 1, "name": "One desk",
            "blocks": {
                "in": {"name": "In", "settings": {"kind": "source"}},
                "desk": {"name": "Desk", "settings": {"kind": "queue"},
                    "logic": {"script": script}},
                "out": {"name": "Out", "settings": {"kind": "sink"}},
            },
            "connections": {
                "a": {"from": "in", "to": "desk", "distance": typed},
                "b": {"from": "desk", "to": "out", "distance": typed},
            },
        });
        prepare(&model.to_string(), r#"{"schemaVersion": 1}"#)
            .unwrap()
            .0
    }

    /// Each look takes 0.25 ms and nothing else takes any time, so what is left
    /// for the logic is nothing.
    #[test]
    fn the_time_of_the_clock_itself_does_not_count() {
        let now = Rc::new(Cell::new(0.0));
        let clock = move || {
            now.set(now.get() + 0.25);
            now.get()
        };
        let program = program("function on_arrive(entity) count(\"A\") end");
        let timing = time_logic(program, 42, clock, 0.0..1e9, Limits::NONE).unwrap();
        assert!(timing.ended);
        assert_eq!(timing.repeats, 1);
        assert_eq!(timing.simulated.to_bits(), 28800f64.to_bits());
        let [part] = &timing.logic[..] else {
            panic!("{timing:?}")
        };
        assert_eq!((part.element.as_str(), part.hook), ("desk", "on_arrive"));
        assert!(part.runs > 50, "{part:?}");
        assert!(part.time < 1e-6, "{part:?}");
    }

    /// With a real clock, a script with a long loop takes nearly all of the time.
    #[test]
    fn a_slow_script_takes_most_of_the_run() {
        let slow = "function on_arrive(entity)\n  local n = 0\n  \
            for i = 1, 20000 do n += i % 7 end\n  count(\"A\")\nend";
        let start = std::time::Instant::now();
        let clock = move || start.elapsed().as_secs_f64() * 1000.0;
        let timing = time_logic(program(slow), 42, clock, 0.0..1e9, Limits::NONE).unwrap();
        let share = timing.logic[0].time / timing.total;
        assert!((0.8..=1.0).contains(&share), "{timing:?}");
    }

    /// A clock with steps of 0.1 ms, as browsers have it, is as good as any.
    #[test]
    fn a_short_model_runs_often_enough_for_a_rough_clock() {
        let source = "function on_arrive(entity)\n  local n = 0\n  \
            for i = 1, 200 do n += i % 7 end\n  count(\"A\")\nend";
        let start = std::time::Instant::now();
        let fine = move || start.elapsed().as_secs_f64() * 1000.0;
        let rough = move || (fine() * 10.0).floor() / 10.0;
        let share = |timing: &Timing| timing.logic[0].time / timing.total;
        let span = 300.0..1e9;
        let a = time_logic(program(source), 42, fine, span.clone(), Limits::NONE).unwrap();
        let b = time_logic(program(source), 42, rough, span, Limits::NONE).unwrap();
        assert!(a.repeats > 1 && b.repeats > 1, "{a:?} {b:?}");
        assert_eq!(a.logic[0].runs, b.logic[0].runs);
        assert!((share(&a) - share(&b)).abs() < 0.15, "{a:?} {b:?}");
    }

    #[test]
    fn it_ends_when_the_time_is_over() {
        let now = Rc::new(Cell::new(0.0));
        let clock = move || {
            now.set(now.get() + 1.0);
            now.get()
        };
        let timing = time_logic(program(""), 42, clock, 0.0..0.5, Limits::NONE).unwrap();
        assert!(!timing.ended);
        assert_eq!(timing.logic, []);
    }
}
