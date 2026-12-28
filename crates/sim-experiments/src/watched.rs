//! One run that people watch: it also keeps how full everything was over time.

use sim_core::engine::{Hit, RunError, RunKey, Simulation, Stop};
use sim_core::program::Program;
use sim_core::time::SimTime;

/// Samples after the one at the start, evenly over the run.
pub const SAMPLES: usize = 240;

pub struct Watched {
    simulation: Simulation,
    /// For each sample: waiting, with a worker and finished of each block, then
    /// the number on each link, then the workers in use of each pool.
    history: Vec<u32>,
    row: Vec<u32>,
}

impl Watched {
    #[must_use]
    pub fn new(program: Program, key: RunKey) -> Self {
        let simulation = Simulation::watched(program, key);
        let row = row_of(&simulation);
        Self {
            simulation,
            history: row.clone(),
            row,
        }
    }

    #[must_use]
    pub fn simulation(&self) -> &Simulation {
        &self.simulation
    }

    pub fn stop_at(&mut self, stops: Vec<Stop>) {
        self.simulation.stop_at(stops);
    }

    pub fn take_hit(&mut self) -> Option<Hit> {
        self.simulation.take_hit()
    }

    /// Runs every event before `time`, and leaves the clock there. Ends early at
    /// a stop.
    pub fn run_until(&mut self, time: SimTime) -> Result<(), RunError> {
        while let Some(next) = self.next_sample().filter(|&next| next <= time) {
            self.simulation.run_until(next)?;
            if self.simulation.is_stopped() {
                return Ok(());
            }
            self.history.extend(row_of(&self.simulation));
        }
        self.simulation.run_until(time)
    }

    /// Runs one event. False when the run has reached its end.
    pub fn step(&mut self) -> Result<bool, RunError> {
        self.row = row_of(&self.simulation);
        let more = self.simulation.step()?;
        // Samples show the state before the events of that moment.
        while (self.next_sample()).is_some_and(|next| next <= self.simulation.now()) {
            self.history.extend(&self.row);
        }
        Ok(more)
    }

    /// Samples from number `from` on.
    #[must_use]
    pub fn history(&self, from: usize) -> &[u32] {
        self.history.get(from * self.row.len()..).unwrap_or(&[])
    }

    fn next_sample(&self) -> Option<SimTime> {
        let taken = self.history.len().checked_div(self.row.len())?;
        let length = u128::from(self.simulation.program().length.0);
        (taken <= SAMPLES).then(|| SimTime((length * taken as u128 / SAMPLES as u128) as u64))
    }
}

fn row_of(simulation: &Simulation) -> Vec<u32> {
    (simulation.live_blocks())
        .flat_map(|b| [b.waiting, b.working + b.blocked, b.finished])
        .chain(simulation.live_links())
        .chain(simulation.live_pools())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::prepare;

    const MODEL: &str = include_str!("../../../examples/packing/model.json");
    const LAYOUT: &str = include_str!("../../../examples/packing/layout.json");

    fn packing() -> Watched {
        let (program, _) = prepare(MODEL, LAYOUT).unwrap();
        let key = RunKey {
            seed: 42,
            replication: 0,
        };
        Watched::new(program, key)
    }

    #[test]
    fn samples_do_not_depend_on_how_it_was_run() {
        let mut whole = packing();
        let length = whole.simulation.program().length;
        whole.run_until(length).unwrap();
        assert_eq!(whole.history.len(), (SAMPLES + 1) * whole.row.len());

        let mut steps = packing();
        while steps.step().unwrap() {}
        assert_eq!(steps.history, whole.history);

        let mut pieces = packing();
        for i in 1..=77 {
            pieces.run_until(SimTime(length.0 / 77 * i)).unwrap();
        }
        pieces.run_until(length).unwrap();
        assert_eq!(pieces.history, whole.history);
        assert_eq!(
            pieces.history(SAMPLES),
            &whole.history[SAMPLES * whole.row.len()..]
        );
    }

    #[test]
    fn stops_do_not_change_the_samples() {
        let mut whole = packing();
        let length = whole.simulation.program().length;
        whole.run_until(length).unwrap();
        let mut stopping = packing();
        stopping.stop_at(vec![Stop {
            element: Some(1),
            kinds: u32::MAX,
            ..Stop::default()
        }]);
        let mut hits = 0;
        loop {
            stopping.run_until(length).unwrap();
            if stopping.take_hit().is_none() {
                break;
            }
            hits += 1;
        }
        assert!(hits > 50, "{hits}");
        assert_eq!(stopping.history, whole.history);
    }
}
