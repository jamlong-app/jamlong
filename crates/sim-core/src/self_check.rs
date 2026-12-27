//! A small fixed calculation that must give the same hash on every platform.
//!
//! It stands in for a real model until the clock and queue exist (milestone 0.3).

use crate::math;
use crate::trace::{TraceEvent, TraceHash};

/// Hashes 1,000 events whose times depend on `math`.
#[must_use]
pub fn hash() -> u64 {
    let mut trace = TraceHash::new();
    let mut seconds = 0.0_f64;
    for i in 1..=1000_u32 {
        let u = f64::from(i) / 1001.0;
        seconds += -math::ln(u) + math::pow(u, 1.7) + math::sin(u) * math::exp(-u);
        trace.record(TraceEvent {
            time: (seconds * 1e9) as u64,
            element: i % 7,
            kind: i % 3,
            entity: u64::from(i),
        });
    }
    trace.finish()
}
