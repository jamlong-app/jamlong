use criterion::{Criterion, Throughput, criterion_group, criterion_main};
use sim_core::clock::{Clock, Event};
use sim_core::determinism;
use sim_core::engine::{RunKey, Simulation};
use sim_core::program::{
    Arrow, Binary, Block, Contacts, EntityType, Flow, Kind, Link, Op, Placed, Population, Program,
    Route, Rules, Sampler, Source, Space, State, Waiting, When, Words, Workers,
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
                at_a_time: 1,
                rush_share: 0.1,
                start_after: 0.0,
                stop_after: None,
                of: None,
                schedule: None,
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

/// The budget row "agents with a simple statechart and neighbour query": 10,000
/// who walk around, and who look 10 times a second how many within 2 m are ill.
/// At 10 times real time, a second may take 100 ms.
fn agents(c: &mut Criterion) {
    let arrow = |to, when| Arrow {
        to,
        when,
        stays: false,
        test: None,
        back: false,
        steps: None,
    };
    let after = |mean| When::After(Sampler::Exponential { mean });
    let code = vec![
        Op::HowMany {
            contacts: true,
            state: Some(1),
        },
        Op::Number(6.0),
        Op::Binary(Binary::Multiply),
        Op::SetLocal(0),
        Op::End,
    ];
    let catches = When::Chance(Flow {
        steps: vec![1; code.len()],
        code,
        locals: 1,
        ..Flow::default()
    });
    let names = ["Well", "Ill", "Over it"].map(str::to_owned);
    let arrows = [
        arrow(1, catches),
        arrow(2, after(300.0)),
        arrow(0, after(600.0)),
    ];
    let states = (0..).zip(&names).zip(arrows);
    let people = Population {
        of: 0,
        count: 10_000,
        others: Some((1000, 1)),
        space: Space::Area {
            width: 200.0,
            length: 125.0,
            placed: Placed::Random,
        },
        contacts: Contacts::Near {
            reach: 2.0,
            corners: true,
        },
        speed: 1.2,
        wander: Some(Sampler::Constant(0.0)),
        every: Some(Sampler::Constant(0.1)),
        shuffled: false,
    };
    let program = Program {
        length: SimTime(u64::MAX),
        blocks: vec![Block {
            id: "people".into(),
            kind: Kind::Population(people),
            exits: vec![],
            route: Route::default(),
            logic: None,
        }],
        types: vec![EntityType {
            id: "person".into(),
            values: vec![],
            start: Some(0),
        }],
        states: states
            .map(|((i, id), arrow)| State {
                id: id.clone(),
                of: 0,
                name: i,
                inside: None,
                start: None,
                enter: None,
                leave: None,
                arrows: vec![arrow],
            })
            .collect(),
        words: Words {
            types: vec!["Person".into()],
            states: names.to_vec(),
            ..Words::default()
        },
        ..Program::default()
    };
    let key = RunKey {
        seed: 42,
        replication: 0,
    };
    let mut simulation = Simulation::new(program, key);
    let mut second = |seconds: u64| {
        let end = SimTime(simulation.now().0 + seconds * 1_000_000_000);
        simulation.run_until(end).unwrap();
    };
    second(60);
    let mut group = c.benchmark_group("10,000 agents");
    group.sample_size(20);
    group.bench_function("second", |b| b.iter(|| second(1)));
    group.finish();
}

criterion_group!(
    benches,
    agents,
    block_engine,
    trace_hash,
    clock,
    determinism_model,
    throughput_model
);
criterion_main!(benches);
