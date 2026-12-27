use criterion::{Criterion, Throughput, criterion_group, criterion_main};
use sim_core::clock::{Clock, Event};
use sim_core::determinism;
use sim_core::throughput;
use sim_core::time::SimTime;
use sim_core::trace::{TraceEvent, TraceHash};
use std::hint::black_box;

fn trace_hash(c: &mut Criterion) {
    const EVENTS: u64 = 100_000;
    let mut group = c.benchmark_group("trace_hash");
    group.throughput(Throughput::Elements(EVENTS));
    group.bench_function("record", |b| {
        b.iter(|| {
            let mut hash = TraceHash::new();
            for i in 0..EVENTS {
                hash.record(black_box(TraceEvent {
                    time: i,
                    element: 1,
                    kind: 2,
                    entity: i,
                }));
            }
            hash.finish()
        });
    });
    group.finish();
}

/// The bare clock, with 10,000 events waiting.
fn clock(c: &mut Criterion) {
    let mut clock = Clock::default();
    for i in 0..10_000 {
        clock.schedule(SimTime(i), 0, Event::default());
    }
    let mut group = c.benchmark_group("clock");
    group.throughput(Throughput::Elements(1));
    group.bench_function("advance and schedule", |b| {
        b.iter(|| {
            clock.advance().unwrap();
            let delay = SimTime(clock.now().0 % 7919 + 1);
            clock.schedule(delay, 0, Event::default());
        });
    });
    group.finish();
}

fn determinism_model(c: &mut Criterion) {
    let mut model = determinism::Model::new();
    let mut group = c.benchmark_group("determinism model");
    group.throughput(Throughput::Elements(1));
    group.bench_function("event", |b| b.iter(|| model.step()));
    group.finish();
}

/// The budget row "process-block events per second", with 10,000 entities inside.
fn throughput_model(c: &mut Criterion) {
    const EVENTS: u64 = 10_000;
    let mut group = c.benchmark_group("throughput model");
    group.throughput(Throughput::Elements(EVENTS));
    for (name, script) in [
        ("native delays", None),
        ("scripted delays", Some(throughput::DELAY_SCRIPT)),
    ] {
        let mut model = throughput::Model::new(script);
        model.run(throughput::WARM_UP);
        group.bench_function(name, |b| b.iter(|| model.run(EVENTS)));
    }
    group.finish();
}

criterion_group!(
    benches,
    trace_hash,
    clock,
    determinism_model,
    throughput_model
);
criterion_main!(benches);
