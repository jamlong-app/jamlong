use criterion::{Criterion, Throughput, criterion_group, criterion_main};
use sim_core::clock::{Clock, Event};
use sim_core::determinism;
use sim_core::engine::{RunKey, Simulation};
use sim_core::program::{
    Block, Kind, Link, Program, Route, Rules, Sampler, Source, Waiting, Workers,
};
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

/// The same 100 lines with the blocks that real models use.
fn block_engine(c: &mut Criterion) {
    const EVENTS: u64 = 10_000;
    let mut program = Program {
        length: SimTime(u64::MAX),
        ..Program::default()
    };
    let waiting = Waiting {
        limit: Some(10),
        ..Waiting::default()
    };
    for line in 0..100_u32 {
        let kinds = [
            Kind::Source(Source {
                every: Sampler::Exponential { mean: 0.95 },
                at_a_time: Sampler::Constant(1.0),
                rush_share: 0.1,
                start_after: 0.0,
                stop_after: None,
                of: None,
                schedule: None,
                list: None,
            }),
            Kind::Queue(waiting),
            Kind::Service {
                waiting,
                time: Sampler::Exponential { mean: 80.0 },
                setup: 0.0,
                workers: Workers::Own(90),
                max_finished: Some(3),
                parts: 0,
                rules: Rules::default(),
            },
            Kind::Sink,
        ];
        let first = program.blocks.len() as u32;
        for (kind, at) in kinds.into_iter().zip(0..) {
            let link = program.links.len() as u32;
            program.blocks.push(Block {
                id: format!("{line}-{at}"),
                kind,
                exits: if at < 3 { vec![link] } else { vec![] },
                route: Route::ShortestQueue,
                logic: None,
            });
            if at < 3 {
                program.links.push(Link {
                    id: format!("link-{line}-{at}"),
                    from: first + at,
                    to: first + at + 1,
                    length: 0.0,
                    travel: SimTime(0),
                    max_moving: None,
                    entrance: 0,
                    ride: None,
                    belt: None,
                });
            }
        }
    }
    let key = RunKey {
        seed: 42,
        replication: 0,
    };
    let mut simulation = Simulation::new(program, key);
    let mut run = |events| {
        for _ in 0..events {
            simulation.step().unwrap();
        }
    };
    run(throughput::WARM_UP);
    let mut group = c.benchmark_group("block engine");
    group.throughput(Throughput::Elements(EVENTS));
    group.bench_function("event", |b| b.iter(|| run(EVENTS)));
    group.finish();
}

criterion_group!(
    benches,
    block_engine,
    trace_hash,
    clock,
    determinism_model,
    throughput_model
);
criterion_main!(benches);
