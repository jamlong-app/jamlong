//! Statistics of a run and across runs. The only place where they are computed,
//! so every host shows the same numbers.

mod interval;
mod level;
mod observations;

pub use interval::{Interval, confidence_interval, student_t_quantile};
pub use level::Level;
pub use observations::Observations;
