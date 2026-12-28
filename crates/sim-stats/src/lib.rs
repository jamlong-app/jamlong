//! Statistics of a run and across runs. The only place where they are computed,
//! so every host shows the same numbers.

mod experiment;
mod interval;
mod level;
mod observations;
mod shape;

pub use experiment::{quantile, runs_needed, warm_up};
pub use interval::{Interval, confidence_interval, student_t_quantile};
pub use level::Level;
pub use observations::Observations;
pub use shape::{Picture, Shape};
