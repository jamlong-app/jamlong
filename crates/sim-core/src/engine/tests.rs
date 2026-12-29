use super::*;
use crate::program::{
    self, AtStop, Battery, Belt, Binary, Downtime, EntityType, Field, Fleet, Flow, Function, Lane,
    Link, Machines, NextCall, NextJob, Op, Patience, Pool, PutAt, Retrieve, Ride, Roads, Sampler,
    Sends, Source, Stops, Storage, TakeFirst, Term, Waiting, Wants, Way,
};
use proptest::prelude::*;
use sim_stats::{Interval, confidence_interval};
use std::collections::BTreeMap;

mod belt;
mod chart;
mod fleet;
mod hours;
mod storage;

const KEY: RunKey = RunKey {
    seed: 42,
    replication: 0,
};

fn source(every: Sampler) -> Kind {
    Kind::Source(Source {
        every,
        at_a_time: Sampler::Constant(1.0),
        rush_share: 0.0,
        start_after: 0.0,
        stop_after: None,
        of: None,
        schedule: None,
        list: None,
    })
}

fn queue(limit: Option<u32>) -> Kind {
    Kind::Queue(Waiting {
        limit,
        order: Order::FirstCome,
        patience: None,
    })
}

fn service(limit: Option<u32>, workers: Workers, time: Sampler, out: Option<u32>) -> Kind {
    Kind::Service {
        waiting: Waiting {
            limit,
            order: Order::FirstCome,
            patience: None,
        },
        time,
        setup: 0.0,
        workers,
        max_finished: out,
        parts: 0,
        rules: Rules::default(),
    }
}

fn fixed(seconds: f64) -> Sampler {
    Sampler::Constant(seconds)
}

/// Links are `(from, to, seconds)`. Blocks are called `b0`, `b1` and so on.
fn program(seconds: f64, kinds: Vec<Kind>, links: &[(u32, u32, f64)]) -> Program {
    let mut blocks: Vec<Block> = kinds
        .into_iter()
        .enumerate()
        .map(|(i, kind)| Block {
            id: format!("b{i}"),
            kind,
            exits: vec![],
            route: Route::ShortestQueue,
            logic: None,
        })
        .collect();
    for (i, link) in links.iter().enumerate() {
        blocks[link.0 as usize].exits.push(i as u32);
    }
    Program {
        formulas: Vec::new(),
        roads: Roads::default(),
        words: program::Words::default(),
        defaults: Vec::new(),
        statistics: Vec::new(),
        also_stops: Vec::new(),
        asked_names: Vec::new(),
        costs: Vec::new(),
        variables: Vec::new(),
        start: SimTime(0),
        length: duration(seconds),
        blocks,
        links: links
            .iter()
            .enumerate()
            .map(|(i, &(from, to, travel))| Link {
                id: format!("l{i}"),
                from,
                to,
                length: travel,
                travel: duration(travel),
                max_moving: None,
                entrance: u32::from(links[..i].iter().any(|l| l.1 == to)),
                ride: None,
                belt: None,
            })
            .collect(),
        pools: vec![],
        attributes: vec![],
        types: vec![],
        states: vec![],
    }
}

fn run(program: Program) -> Simulation {
    let mut simulation = Simulation::new(program, KEY);
    simulation.run_to_end().unwrap();
    simulation
}

/// A hand-worked trace: one order every 10 s, 25 s of work, one worker.
/// Work ends at 35, 60, 85: three orders leave by 90 s, nine arrived.
#[test]
fn one_worker_by_hand() {
    let kinds = vec![
        source(fixed(10.0)),
        service(None, Workers::Own(1), fixed(25.0), Some(3)),
        Kind::Sink,
    ];
    let report = run(program(95.0, kinds, &[(0, 1, 0.0), (1, 2, 0.0)])).report();
    assert_eq!((report.created, report.left, report.inside), (9, 3, 6));
    // They leave after 25, 40 and 55 s.
    assert_eq!(report.time_in_system.mean(), Some(40.0));
    let work = &report.blocks[1];
    // The fourth order starts at 85 s after 45 s, the others after 0, 15 and 30.
    assert_eq!(work.waiting_time.mean(), Some(22.5));
    assert_eq!(work.utilisation, Some(85.0 / 95.0));
    assert_eq!(work.waiting.1, 5);
}

/// Stopping on the way, as the studio does in every frame, changes nothing.
#[test]
fn running_in_pieces_gives_the_same_trace() {
    let every = Sampler::Exponential { mean: 6.0 };
    let work = Sampler::Exponential { mean: 5.0 };
    let kinds = vec![
        source(every),
        service(None, Workers::Own(1), work, None),
        Kind::Sink,
    ];
    let program = program(1e4, kinds, &[(0, 1, 0.0), (1, 2, 0.0)]);
    let whole = run(program.clone());
    let mut pieces = Simulation::new(program, KEY);
    for i in 1..=1000 {
        pieces.run_until(duration(f64::from(i) * 10.7)).unwrap();
    }
    assert_eq!(pieces.trace_hash(), whole.trace_hash());
    assert_eq!(pieces.report(), whole.report());
    let live: Vec<_> = pieces.live_blocks().collect();
    assert_eq!(live[1].passed, whole.report().blocks[1].left);
    assert_eq!(live[1].average_waiting, whole.report().blocks[1].waiting.0);
    let trips: Vec<_> = pieces.link_trips().collect();
    assert_eq!(trips, [live[0].passed, live[1].passed]);
}

/// With OUT full and the next block full, the worker keeps its order and stops.
#[test]
fn the_log_tells_what_happened_by_hand() {
    // One order each 10 s, 12 s of work, 5 s to the exit.
    let kinds = vec![
        source(fixed(10.0)),
        service(None, Workers::Own(1), fixed(12.0), None),
        Kind::Sink,
    ];
    let program = program(30.0, kinds, &[(0, 1, 0.0), (1, 2, 5.0)]);
    let mut s = Simulation::watched(program, KEY);
    s.run_to_end().unwrap();
    let mut lines: Vec<_> = (s.log(usize::MAX))
        .map(|(_, l)| (l.time.as_seconds(), l.element, l.what, l.number, l.seconds))
        .collect();
    lines.reverse();
    let expected = [
        (0.0, 0, What::NextArrival, 0, 10.0),
        (10.0, 0, What::Arrives, 1, 0.0),
        (10.0, 0, What::NextArrival, 0, 10.0),
        (10.0, 1, What::Enters, 1, 0.0),
        (10.0, 1, What::Starts, 1, 0.0),
        (10.0, 1, What::WorkTime, 1, 12.0),
        (20.0, 0, What::Arrives, 2, 0.0),
        (20.0, 0, What::NextArrival, 0, 10.0),
        (20.0, 1, What::Enters, 2, 0.0),
        (22.0, 1, What::Done, 1, 0.0),
        (22.0, 1, What::Starts, 2, 2.0),
        (22.0, 1, What::WorkTime, 2, 12.0),
        (27.0, 2, What::Leaves, 1, 17.0),
    ];
    assert_eq!(lines, expected);
    let older: Vec<_> = s.log(2).map(|(number, _)| number).collect();
    assert_eq!(older, [1, 0]);

    let mut seen = Vec::new();
    s.seen(9, |e| {
        seen.push((e.element, e.place, e.start.as_seconds(), e.end.as_seconds()))
    });
    assert_eq!(seen, [(1, Where::Working, 22.0, 34.0)]);
}

/// The same model as in the log above.
#[test]
fn a_watched_run_stops_where_it_should_and_goes_on_the_same() {
    let kinds = vec![
        source(fixed(10.0)),
        service(None, Workers::Own(1), fixed(12.0), None),
        Kind::Sink,
    ];
    let program = program(60.0, kinds, &[(0, 1, 0.0), (1, 2, 5.0)]);
    let bit = |what: What| 1 << what as u32;
    let starts = Stop {
        element: Some(1),
        kinds: bit(What::Starts),
        ..Stop::default()
    };
    let second = Stop {
        kinds: u32::MAX,
        number: Some(2),
        ..Stop::default()
    };
    let hits = |stops: Vec<Stop>| {
        let mut s = Simulation::watched(program.clone(), KEY);
        s.stop_at(stops);
        let mut hits = vec![];
        loop {
            s.run_until(SimTime(u64::MAX)).unwrap();
            let Some(hit) = s.take_hit() else {
                return (hits, s.trace_hash());
            };
            assert_eq!(hit.time, s.now());
            hits.push((hit.time.as_seconds(), hit.element, hit.number));
        }
    };
    let (none, hash) = hits(vec![]);
    assert_eq!(none, []);
    let (work, same) = hits(vec![starts]);
    assert_eq!(
        work,
        [
            (10.0, 1, 1),
            (22.0, 1, 2),
            (34.0, 1, 3),
            (46.0, 1, 4),
            (58.0, 1, 5)
        ]
    );
    assert_eq!(same, hash);
    // Its arrival, its work, the end of that, and the exit.
    let (order, same) = hits(vec![second]);
    assert_eq!(
        order,
        [(20.0, 0, 2), (22.0, 1, 2), (34.0, 1, 2), (39.0, 2, 2)]
    );
    assert_eq!(same, hash);
}

#[test]
fn an_entity_can_be_followed_by_its_number() {
    let kinds = vec![
        source(fixed(10.0)),
        service(None, Workers::Own(1), fixed(12.0), None),
        Kind::Sink,
    ];
    let program = program(60.0, kinds, &[(0, 1, 0.0), (1, 2, 5.0)]);
    let mut s = Simulation::watched(program, KEY);
    let place = |s: &Simulation, number| {
        let seen = s.about(number)?.seen?;
        Some((seen.element, seen.place))
    };
    s.run_until(SimTime::from_seconds(21.0).unwrap()).unwrap();
    assert_eq!(place(&s, 1), Some((1, Where::Working)));
    assert_eq!(place(&s, 2), Some((1, Where::Waiting)));
    assert_eq!(s.about(2).unwrap().created.as_seconds(), 20.0);
    s.run_until(SimTime::from_seconds(25.0).unwrap()).unwrap();
    // Elements count links after blocks.
    assert_eq!(place(&s, 1), Some((4, Where::Travelling)));
    s.run_until(SimTime::from_seconds(28.0).unwrap()).unwrap();
    assert_eq!(s.about(1), None, "it left at 27 s");
    assert_eq!(s.about(99), None);
}

#[test]
fn a_full_block_blocks_the_one_before() {
    let kinds = vec![
        source(fixed(1.0)),
        service(Some(2), Workers::Own(1), fixed(1.0), Some(1)),
        service(Some(1), Workers::Own(1), fixed(1000.0), Some(1)),
        Kind::Sink,
    ];
    let simulation = run(program(
        100.0,
        kinds,
        &[(0, 1, 0.0), (1, 2, 0.0), (2, 3, 0.0)],
    ));
    let [_, first, second, _] = &simulation.blocks[..] else {
        panic!()
    };
    assert_eq!((second.working, second.waiting.len()), (1, 1));
    assert_eq!((first.finished.len(), first.held.len()), (1, 1));
    assert_eq!((first.working, first.waiting.len()), (0, 2));
    let report = simulation.report();
    assert!(report.blocks[1].blocked > 0.9, "{report:?}");
    assert_eq!(report.created, 99);
    assert_eq!(report.inside, 99);
}

/// Without room in OUT, an order leaves straight from its worker.
#[test]
fn outgoing_capacity_of_zero_works() {
    let kinds = vec![
        source(fixed(10.0)),
        service(None, Workers::Own(1), fixed(5.0), Some(0)),
        Kind::Sink,
    ];
    let report = run(program(101.0, kinds, &[(0, 1, 0.0), (1, 2, 0.0)])).report();
    assert_eq!((report.created, report.left), (10, 9));
    assert_eq!(report.blocks[1].blocked, 0.0);
}

/// A place is reserved during travel, so a limit holds on arrival too.
#[test]
fn travel_reserves_a_place() {
    let kinds = vec![
        source(fixed(1.0)),
        queue(Some(3)),
        queue(Some(2)),
        Kind::Sink,
    ];
    let mut program = program(60.0, kinds, &[(0, 1, 0.0), (1, 2, 10.0), (2, 3, 7.0)]);
    program.links[2].max_moving = Some(1);
    let mut simulation = Simulation::new(program, KEY);
    let mut on_the_way = 0;
    while simulation.step().unwrap() {
        let state = &simulation.blocks[2];
        assert!(state.expected() <= 2);
        on_the_way = on_the_way.max(state.on_the_way);
        assert!(simulation.links[2].moving.value() <= 1);
    }
    assert_eq!(on_the_way, 2);
    // From 11 s on, one leaves every 7 s and arrives 7 s later.
    assert_eq!(simulation.report().left, 6);
}

/// Two services share three workers and need two each, so one has to wait.
#[test]
fn a_pool_serves_in_the_order_of_asking() {
    let shared = |pool| {
        service(
            None,
            Workers::FromPool {
                pool,
                per_entity: 2,
            },
            fixed(10.0),
            None,
        )
    };
    let kinds = vec![source(fixed(1.0)), shared(0), shared(0), Kind::Sink];
    let links = [(0, 1, 0.0), (0, 2, 0.0), (1, 3, 0.0), (2, 3, 0.0)];
    let mut program = program(200.5, kinds, &links);
    program.blocks[0].route = Route::TakeTurns;
    program.pools.push(Pool {
        id: "crew".to_owned(),
        size: 3,
        workers: true,
        schedule: None,
    });
    let report = run(program).report();
    // One order at a time, from 1 s on.
    assert_eq!(report.left, 19);
    assert!(report.blocks[1].left.abs_diff(report.blocks[2].left) <= 1);
    assert!((report.pools[0].in_use - 2.0 * 199.5 / 200.5).abs() < 1e-9);
}

/// The block has no waiting room and its pool is busy elsewhere. It must accept
/// again as soon as the pool is free, although nothing changed in the block.
#[test]
fn a_block_accepts_again_when_its_pool_is_free() {
    let from_pool = Workers::FromPool {
        pool: 0,
        per_entity: 1,
    };
    let kinds = vec![
        source(fixed(1.0)),
        service(Some(0), from_pool, fixed(5.0), None),
        service(Some(0), from_pool, fixed(5.0), None),
        Kind::Sink,
    ];
    let links = [(0, 1, 0.0), (1, 2, 0.0), (2, 3, 0.0)];
    let mut program = program(1000.0, kinds, &links);
    program.pools.push(Pool {
        id: "crew".to_owned(),
        size: 1,
        workers: true,
        schedule: None,
    });
    let report = run(program).report();
    assert!(report.pools[0].utilisation > 0.99, "{report:?}");
    assert!(report.left > 90, "{report:?}");
}

#[test]
fn space_is_given_first_come_first_served() {
    let kinds = vec![
        source(fixed(1.0)),
        source(fixed(1.0)),
        service(Some(0), Workers::Own(1), fixed(10.0), None),
        Kind::Sink,
    ];
    let simulation = run(program(
        1000.0,
        kinds,
        &[(0, 2, 0.0), (1, 2, 0.0), (2, 3, 0.0)],
    ));
    let sent = |i: usize| simulation.blocks[i].left;
    assert!(sent(0).abs_diff(sent(1)) <= 1, "{} {}", sent(0), sent(1));
}

#[test]
fn queue_orders_and_routes() {
    let kinds = |order| {
        let waiting = Waiting {
            order,
            ..Waiting::default()
        };
        let mut source = Source {
            every: fixed(1.0),
            at_a_time: Sampler::Constant(4.0),
            rush_share: 0.5,
            start_after: 0.0,
            stop_after: Some(4),
            of: None,
            schedule: None,
            list: None,
        };
        source.start_after = 1.0;
        vec![Kind::Source(source), Kind::Queue(waiting)]
    };
    let taken = |order| {
        let mut simulation = run(program(10.0, kinds(order), &[(0, 1, 0.0)]));
        let line = &mut simulation.blocks[1].waiting;
        std::iter::from_fn(|| line.take_first()).collect::<Vec<_>>()
    };
    let rush: Vec<bool> = {
        let simulation = run(program(10.0, kinds(Order::FirstCome), &[(0, 1, 0.0)]));
        simulation.entities.slots.iter().map(|e| e.rush).collect()
    };
    assert!(rush.contains(&true) && rush.contains(&false));
    assert_eq!(taken(Order::FirstCome), [0, 1, 2, 3]);
    assert_eq!(taken(Order::NewestFirst), [3, 2, 1, 0]);
    let mut expected: Vec<u64> = (0..4).collect();
    expected.sort_by_key(|&i| !rush[i as usize]);
    assert_eq!(taken(Order::RushFirst), expected);

    for (route, expected) in [
        (Route::FirstWithSpace, [2, 7]),
        (Route::TakeTurns, [2, 2]),
        (Route::ShortestQueue, [2, 7]),
    ] {
        let mut program = program(
            9.5,
            vec![source(fixed(1.0)), queue(Some(2)), queue(None)],
            &[(0, 1, 0.0), (0, 2, 0.0)],
        );
        program.blocks[0].route = route;
        let simulation = run(program);
        let got = [1, 2].map(|i| simulation.blocks[i].waiting.len());
        assert_eq!(got, expected, "{route:?}");
    }
}

/// The line behind a door counts as if there were no door.
#[test]
fn the_shortest_queue_is_seen_through_doors() {
    let waiting = |doors: bool| {
        let first = if doors {
            Kind::PassThrough
        } else {
            queue(None)
        };
        let kinds = vec![
            source(fixed(1.0)),
            first,
            Kind::PassThrough,
            queue(None),
            queue(None),
            Kind::Sink,
        ];
        let mut links = vec![(0, 2, 0.0), (2, 4, 0.0), (0, 1, 0.0)];
        if doors {
            links.push((1, 3, 0.0));
        }
        let simulation = run(program(20.5, kinds, &links));
        let line = |i: usize| simulation.blocks[i].waiting.len();
        [line(if doors { 3 } else { 1 }), line(4)]
    };
    assert_eq!(waiting(true), [10, 10]);
    assert_eq!(waiting(false), [10, 10]);

    // A door that only leads back to itself has no line to look at.
    let kinds = vec![source(fixed(1.0)), Kind::PassThrough, queue(None)];
    let simulation = run(program(
        5.5,
        kinds,
        &[(0, 1, 0.0), (0, 2, 0.0), (1, 1, 1.0)],
    ));
    assert!(simulation.blocks[2].waiting.len() > 0);
}

#[test]
fn a_loop_without_time_is_an_error() {
    let kinds = vec![source(fixed(1.0)), queue(None), queue(None)];
    let links = [(0, 1, 0.0), (1, 2, 0.0), (2, 1, 0.0)];
    let mut simulation = Simulation::new(program(10.0, kinds, &links), KEY);
    let error = simulation.run_to_end().unwrap_err();
    assert_eq!(error.elements, ["b1", "b2"]);
}

/// Adding a block leaves the draws of all others as they were (D5).
#[test]
fn blocks_do_not_share_random_numbers() {
    let work = Sampler::Exponential { mean: 5.0 };
    let every = Sampler::Exponential { mean: 6.0 };
    let base = vec![
        source(every),
        service(None, Workers::Own(1), work, None),
        Kind::Sink,
    ];
    let mut longer = base.clone();
    longer.push(source(every));
    longer.push(service(None, Workers::Own(1), work, None));
    let before = run(program(1e5, base, &[(0, 1, 0.0), (1, 2, 0.0)])).report();
    let links = [(0, 1, 0.0), (1, 2, 0.0), (3, 4, 0.0), (4, 2, 0.0)];
    let after = run(program(1e5, longer, &links)).report();
    assert_eq!(before.blocks[..2], after.blocks[..2]);
}

/// 30 replications of a queue with random arrivals and work, after a warm-up.
fn replicate(servers: u32, arrivals: f64, mean_work: f64) -> [Interval; 3] {
    let kinds = vec![
        source(Sampler::Exponential {
            mean: 1.0 / arrivals,
        }),
        service(
            None,
            Workers::Own(servers),
            Sampler::Exponential { mean: mean_work },
            None,
        ),
        Kind::Sink,
    ];
    let program = program(40_000.0, kinds, &[(0, 1, 0.0), (1, 2, 0.0)]);
    let mut results = [Observations::default(); 3];
    for replication in 0..30 {
        let key = RunKey {
            seed: 42,
            replication,
        };
        let mut simulation = Simulation::new(program.clone(), key);
        while simulation.now().as_seconds() < 2_000.0 {
            simulation.step().unwrap();
        }
        simulation.restart_statistics();
        simulation.run_to_end().unwrap();
        let report = simulation.report();
        let work = &report.blocks[1];
        results[0].add(work.waiting.0);
        results[1].add(work.waiting_time.mean().unwrap());
        results[2].add(work.utilisation.unwrap());
    }
    results.map(|r| confidence_interval(&r, 0.95).unwrap())
}

/// M/M/1 at 80%: 3.2 waiting, for 4 s each.
#[test]
fn matches_theory_with_one_server() {
    let [waiting, time, busy] = replicate(1, 0.8, 1.0);
    assert!(waiting.contains(3.2), "{waiting:?}");
    assert!(time.contains(4.0), "{time:?}");
    assert!(busy.contains(0.8), "{busy:?}");
}

/// M/M/3 at 80%, by the Erlang C formula.
#[test]
fn matches_theory_with_three_servers() {
    let load: f64 = 2.4;
    let all_busy = load * load * load / 6.0 / (1.0 - 0.8);
    let wait_chance = all_busy / (1.0 + load + load * load / 2.0 + all_busy);
    let expected = wait_chance * 0.8 / (1.0 - 0.8);
    let [waiting, time, busy] = replicate(3, 2.4, 1.0);
    assert!(waiting.contains(expected), "{waiting:?} {expected}");
    assert!(time.contains(expected / 2.4), "{time:?}");
    assert!(busy.contains(0.8), "{busy:?}");
}

fn step(step: Step) -> Kind {
    Kind::Step {
        waiting: Waiting::default(),
        step,
    }
}

/// Orders at 1, 2, 3 ... s, and `middle` between them and the end.
fn steps_by_hand(seconds: f64, middle: Vec<Step>, links: &[(u32, u32, f64)]) -> Simulation {
    let mut kinds = vec![source(fixed(1.0))];
    kinds.extend(middle.into_iter().map(step));
    kinds.extend([Kind::Sink, Kind::Sink]);
    run(program(seconds, kinds, links))
}

/// Waits 3, 2, 1 and 0 s for a group of 4, and nothing is lost on the way.
#[test]
fn packs_and_unpacks_by_hand() {
    let line = [(0, 1, 0.0), (1, 2, 0.0), (2, 3, 0.0)];
    let middle = vec![Step::Batch { size: 4 }, Step::Unbatch];
    let report = steps_by_hand(10.5, middle, &line).report();
    assert_eq!((report.created, report.left, report.inside), (10, 8, 2));
    assert_eq!(report.time_in_system.mean(), Some(1.5));
    // Two loads go from one block to the other, and count nowhere else.
    assert_eq!((report.blocks[1].left, report.blocks[2].entered), (2, 2));
    assert_eq!(report.blocks[2].left, 8);

    // A load that leaves takes its orders with it.
    let middle = vec![Step::Batch { size: 4 }];
    let report = steps_by_hand(10.5, middle, &[(0, 1, 0.0), (1, 2, 0.0)]).report();
    assert_eq!((report.left, report.blocks[2].left), (8, 8));

    // All that wait go at once, not only as many as it needs.
    let middle = vec![Step::Hold { release_at: 4 }];
    let report = steps_by_hand(10.5, middle, &[(0, 1, 0.0), (1, 2, 0.0)]).report();
    assert_eq!((report.left, report.time_in_system.mean()), (8, Some(1.5)));
}

#[test]
fn copies_pairs_and_parts_by_hand() {
    // Copies take the second exit, or the only one.
    let split = || vec![Step::Split { copies: 2 }];
    let s = steps_by_hand(5.5, split(), &[(0, 1, 0.0), (1, 2, 0.0), (1, 3, 0.0)]).report();
    assert_eq!((s.created, s.left), (15, 15));
    assert_eq!((s.blocks[2].left, s.blocks[3].left), (5, 10));
    let s = steps_by_hand(5.5, split(), &[(0, 1, 0.0), (1, 2, 0.0)]).report();
    assert_eq!(s.blocks[2].left, 15);

    // An order goes straight to b2, and its copy arrives there 10 s later.
    let paired = |second| {
        let middle = vec![Step::Split { copies: 1 }, second];
        let links = [
            (0, 1, 0.0),
            (1, 2, 0.0),
            (1, 2, 10.0),
            (2, 3, 0.0),
            (2, 4, 0.0),
        ];
        steps_by_hand(20.5, middle, &links).report()
    };
    let s = paired(Step::Combine);
    assert_eq!((s.created, s.left, s.used, s.inside), (40, 10, 10, 20));
    // Those that wait to become a part count as well: ten waited 10 s, ten 0 s.
    assert_eq!(s.blocks[2].waiting_time.mean(), Some(5.0));
    assert_eq!(s.time_in_system.mean(), Some(10.0));
    let s = paired(Step::Match);
    assert_eq!((s.blocks[3].left, s.blocks[4].left, s.used), (10, 10, 0));
    // Nobody waits for something to pick up: the first ten find nothing, and
    // each of the others takes the copy that came just before.
    let s = paired(Step::PickUp { most: 5 });
    assert_eq!((s.left, s.blocks[2].left), (30, 20));
}

#[test]
fn drops_off_what_it_picked_up() {
    let kinds = vec![
        source(fixed(5.0)),
        source(fixed(1.0)),
        step(Step::PickUp { most: 3 }),
        step(Step::DropOff),
        Kind::Sink,
        Kind::Sink,
    ];
    let links = [
        (0, 2, 0.0),
        (1, 2, 0.0),
        (2, 3, 0.0),
        (3, 4, 0.0),
        (3, 5, 0.0),
    ];
    let report = run(program(20.5, kinds, &links)).report();
    assert_eq!((report.blocks[4].left, report.blocks[5].left), (4, 12));
    assert_eq!(report.inside, 8);
}

/// One frame and two wheels make one bike in 3 s. Wheels come every second.
#[test]
fn assembles_by_hand() {
    let work = Kind::Service {
        waiting: Waiting::default(),
        time: fixed(3.0),
        setup: 0.0,
        workers: Workers::Own(1),
        max_finished: None,
        parts: 2,
        rules: Rules::default(),
    };
    let kinds = vec![source(fixed(1.0)), source(fixed(1.0)), work, Kind::Sink];
    let links = [(0, 2, 0.0), (1, 2, 0.0), (2, 3, 0.0)];
    let report = run(program(20.5, kinds, &links)).report();
    // It starts at 2, 5, 8, 11, 14, 17 and 20 s.
    assert_eq!((report.left, report.used, report.inside), (6, 14, 20));
    assert_eq!(report.blocks[2].working, 18.5 / 20.5);
}

#[test]
fn a_gate_opens_and_closes_by_hand() {
    let gate = |open: f64| Step::Gate {
        every: duration(10.0),
        open: duration(open),
    };
    let middle = vec![Step::StartTimer, gate(3.0), Step::StopTimer { start: 1 }];
    let links = [(0, 1, 0.5), (1, 2, 0.0), (2, 3, 0.0), (3, 4, 0.0)];
    let report = steps_by_hand(20.0, middle, &links).report();
    // They come at 1.5, 2.5 ... 18.5 s. It is open to 3 s and from 10 to 13 s.
    assert_eq!(report.left, 12);
    let waits = (4..=10).map(|i| f64::from(i) - 0.5);
    let expected = waits.map(|at| 10.0 - at).sum::<f64>() / 12.0;
    let timed = report.blocks[3].timed;
    assert!((timed.mean().unwrap() - expected).abs() < 1e-9);
    // Always open: nothing waits, and there are no events for it.
    let links = [(0, 1, 0.0), (1, 2, 0.0)];
    assert_eq!(
        steps_by_hand(20.5, vec![gate(10.0)], &links).report().left,
        20
    );
}

#[test]
fn select_uses_the_exit_it_says() {
    let share = |choice, rush_share| {
        let mut first = Source {
            every: fixed(1.0),
            at_a_time: Sampler::Constant(1.0),
            rush_share,
            start_after: 0.0,
            stop_after: None,
            of: None,
            schedule: None,
            list: None,
        };
        first.at_a_time = Sampler::Constant(5.0);
        let kinds = vec![
            Kind::Source(first),
            step(Step::Select(choice)),
            Kind::Sink,
            Kind::Sink,
            Kind::Sink,
        ];
        let links = [(0, 1, 0.0), (1, 2, 0.0), (1, 3, 0.0), (1, 4, 0.0)];
        let report = run(program(20_000.5, kinds, &links)).report();
        [2, 3, 4].map(|i| report.blocks[i].left as f64 / 100_000.0)
    };
    let near = |got: [f64; 3], expected: [f64; 3]| {
        // Four standard errors of a share of 100,000.
        let ok = got
            .iter()
            .zip(expected)
            .all(|(a, b)| (a - b).abs() < 0.0064);
        assert!(ok, "{got:?} {expected:?}");
    };
    near(share(Choice::Chance { share: 0.5 }, 0.0), [0.5, 0.25, 0.25]);
    near(share(Choice::RushFirst, 0.3), [0.3, 0.7, 0.0]);
    assert_eq!(share(Choice::Chance { share: 1.0 }, 0.0), [1.0, 0.0, 0.0]);
}

/// Mean of a result over 30 runs with random arrivals, one a second.
fn theory(middle: Vec<Kind>, pools: Vec<Pool>, result: impl Fn(&Report) -> f64) -> Interval {
    theory_with(Sampler::Constant(1.0), middle, pools, vec![], result)
}

/// The same with several at a time, and with formulas.
fn theory_with(
    at_a_time: Sampler,
    middle: Vec<Kind>,
    pools: Vec<Pool>,
    formulas: Vec<Vec<Term>>,
    result: impl Fn(&Report) -> f64,
) -> Interval {
    let mut first = source(Sampler::Exponential { mean: 1.0 });
    if let Kind::Source(it) = &mut first {
        it.at_a_time = at_a_time;
    }
    let mut kinds = vec![first];
    kinds.extend(middle);
    kinds.push(Kind::Sink);
    let links: Vec<_> = (1..kinds.len() as u32).map(|i| (i - 1, i, 0.0)).collect();
    let mut program = program(10_000.0, kinds, &links);
    program.pools = pools;
    program.formulas = formulas;
    let runs = (0..30).map(|replication| {
        let key = RunKey {
            seed: 42,
            replication,
        };
        let mut simulation = Simulation::new(program.clone(), key);
        simulation.run_until(duration(1_000.0)).unwrap();
        simulation.restart_statistics();
        simulation.run_to_end().unwrap();
        result(&simulation.report())
    });
    confidence_interval(&runs.collect(), 0.95).unwrap()
}

/// M/G/1 by the formula of Pollaczek and Khinchine: how long an order waits
/// follows from the average of the work and from how much it varies.
#[test]
fn varying_work_matches_theory() {
    use Term::{Call, Number};
    let number = Number;
    let waits = |terms: Vec<Term>| {
        let work = service(None, Workers::Own(1), Sampler::Formula(0), None);
        let wait = |r: &Report| r.blocks[1].waiting_time.mean().unwrap();
        theory_with(
            Sampler::Constant(1.0),
            vec![work],
            vec![],
            vec![terms],
            wait,
        )
    };
    let wanted = |mean: f64, variance: f64| (mean * mean + variance) / 2.0 / (1.0 - mean);
    let two = |function| vec![number(0.6), number(0.3), Call(function, 2)];
    for function in [Function::Gamma, Function::Lognormal] {
        let found = waits(two(function));
        assert!(found.contains(wanted(0.6, 0.09)), "{function:?} {found:?}");
    }
    // Three steps have a third of the variance of one.
    let found = waits(vec![number(0.6), number(3.0), Call(Function::Erlang, 2)]);
    assert!(found.contains(wanted(0.6, 0.12)), "{found:?}");
    // 0.2 always, and 0.4 on average that varies.
    let found = waits(vec![
        number(0.2),
        number(0.4),
        Call(Function::Exponential, 1),
        Term::Binary(Binary::Add),
    ]);
    assert!(found.contains(wanted(0.6, 0.16)), "{found:?}");
}

/// Each arrival brings 1 to 5. Orders wait for the arrivals before them, and
/// for those of their own arrival.
#[test]
fn arrivals_of_any_size_match_theory() {
    let size = vec![
        Term::Number(1.0),
        Term::Number(5.0),
        Term::Call(Function::Random, 2),
    ];
    let work = service(None, Workers::Own(1), fixed(0.2), None);
    let wait = |r: &Report| r.blocks[1].waiting_time.mean().unwrap();
    let found = theory_with(Sampler::Formula(0), vec![work], vec![], vec![size], wait);
    let (load, each) = (0.6, 0.2);
    let before = load * each / 2.0 / (1.0 - load);
    // The average of n(n - 1) is 8, and that of n is 3.
    let own = 8.0 * each / 2.0 / 3.0 / (1.0 - load);
    assert!(found.contains(before + own), "{found:?} {}", before + own);
}

/// The engine names the block whose value cannot be worked out.
#[test]
fn a_value_that_cannot_be_worked_out_stops_the_run() {
    let kinds = vec![
        source(fixed(1.0)),
        service(None, Workers::Own(1), Sampler::Formula(0), None),
        Kind::Sink,
    ];
    let mut program = program(100.0, kinds, &[(0, 1, 0.0), (1, 2, 0.0)]);
    program.formulas = vec![vec![
        Term::Number(1.0),
        Term::Number(0.0),
        Term::Binary(Binary::Divide),
    ]];
    let mut simulation = Simulation::new(
        program,
        RunKey {
            seed: 1,
            replication: 0,
        },
    );
    let error = simulation.run_to_end().unwrap_err();
    assert!(format!("{error:?}").contains('1'), "{error:?}");
}

/// Seize, stay and Release is the same as three servers at 80% load, and the
/// average order waits (n - 1) / 2 arrivals for a group of n.
#[test]
fn steps_match_theory() {
    let pool = Pool {
        id: "crew".to_owned(),
        size: 3,
        workers: true,
        schedule: None,
    };
    let stay = Kind::Delay {
        waiting: Waiting::default(),
        time: Sampler::Exponential { mean: 2.4 },
        at_once: None,
    };
    let middle = vec![
        step(Step::Seize { pool: 0, each: 1 }),
        stay,
        step(Step::Release { pool: 0 }),
    ];
    let wait = |block: usize| move |r: &Report| r.blocks[block].waiting_time.mean().unwrap();
    let load: f64 = 2.4;
    let all_busy = load * load * load / 6.0 / (1.0 - 0.8);
    let chance = all_busy / (1.0 + load + load * load / 2.0 + all_busy);
    let found = theory(middle.clone(), vec![pool.clone()], wait(1));
    assert!(found.contains(chance * 0.8 / 0.2), "{found:?}");
    let found = theory(middle, vec![pool], |r| r.pools[0].utilisation);
    assert!(found.contains(0.8), "{found:?}");

    let found = theory(vec![step(Step::Batch { size: 6 })], vec![], wait(1));
    assert!(found.contains(2.5), "{found:?}");
    // Who comes in the 6 s that it is closed, waits half of that on average.
    let gate = Step::Gate {
        every: duration(10.0),
        open: duration(4.0),
    };
    let found = theory(vec![step(gate)], vec![], wait(1));
    assert!(found.contains(6.0 * 6.0 / 2.0 / 10.0), "{found:?}");
}

fn impatient(time: Sampler, to: Option<u32>) -> Waiting {
    Waiting {
        patience: Some(Patience { time, to }),
        ..Waiting::default()
    }
}

/// One order needs 3 of 2 workers, from 10 s on, and gives up at 22 s. Until
/// then nobody overtakes it. The other comes at 15 s to a block without space
/// to wait, works from 22 to 27 s, and has then been there for 12 s.
#[test]
fn giving_up_lets_others_ask_the_pool() {
    let once = |at| match source(fixed(at)) {
        Kind::Source(it) => Kind::Source(Source {
            stop_after: Some(1),
            ..it
        }),
        _ => unreachable!("it is a source"),
    };
    let seize = Kind::Step {
        waiting: impatient(fixed(12.0), None),
        step: Step::Seize { pool: 0, each: 3 },
    };
    let workers = Workers::FromPool {
        pool: 0,
        per_entity: 1,
    };
    let work = service(Some(0), workers, fixed(5.0), None);
    let kinds = vec![once(10.0), once(15.0), seize, work, Kind::Sink];
    let links = [(0, 2, 0.0), (1, 3, 0.0), (2, 4, 0.0), (3, 4, 0.0)];
    let mut program = program(100.0, kinds, &links);
    program.pools.push(Pool {
        id: "p0".to_owned(),
        size: 2,
        workers: true,
        schedule: None,
    });
    let report = run(program).report();
    assert_eq!((report.left, report.blocks[2].gave_up), (1, 1));
    assert_eq!(report.time_in_system.mean(), Some(12.0));
}

/// One order every 10 s, 25 s of work, and nobody waits longer than 12 s.
/// Work starts at 10, 35, 60 and 85. Those of 20, 40, 60 and 70 s give up.
#[test]
fn giving_up_by_hand() {
    let trace = |to| {
        let mut work = service(None, Workers::Own(1), fixed(25.0), None);
        if let Kind::Service { waiting, .. } = &mut work {
            *waiting = impatient(fixed(12.0), to);
        }
        let kinds = vec![source(fixed(10.0)), work, Kind::Sink, Kind::PassThrough];
        run(program(
            95.0,
            kinds,
            &[(0, 1, 0.0), (1, 2, 0.0), (3, 2, 0.0)],
        ))
        .report()
    };
    let report = trace(None);
    assert_eq!((report.created, report.left), (9, 3));
    assert_eq!((report.lost, report.inside), (4, 2));
    let work = &report.blocks[1];
    assert_eq!((work.left, work.gave_up), (3, 4));
    // After 0, 12, 5, 12, 10, 12, 12 and 5 s.
    assert_eq!(work.waiting_time.mean(), Some(68.0 / 8.0));
    // The same ones go on in another block, and leave there.
    let report = trace(Some(3));
    assert_eq!((report.left, report.lost, report.inside), (7, 0, 2));
    assert_eq!((report.blocks[1].gave_up, report.blocks[3].left), (4, 4));
}

/// When patience and work have the same mean, everybody inside leaves at the
/// same rate, whether served or not. Their number then has a Poisson
/// distribution, and with one arrival per work time, 1/e of them give up.
#[test]
fn giving_up_matches_theory() {
    let mean = Sampler::Exponential { mean: 60.0 };
    let shares: Observations = (0..20)
        .map(|replication| {
            let mut work = service(None, Workers::Own(1), mean, None);
            if let Kind::Service { waiting, .. } = &mut work {
                *waiting = impatient(mean, None);
            }
            let kinds = vec![source(mean), work, Kind::Sink];
            let program = program(1e6, kinds, &[(0, 1, 0.0), (1, 2, 0.0)]);
            let key = RunKey {
                seed: 7,
                replication,
            };
            let mut simulation = Simulation::new(program, key);
            simulation.run_to_end().unwrap();
            let report = simulation.report();
            report.lost as f64 / report.created as f64
        })
        .collect();
    let found = confidence_interval(&shares, 0.99).unwrap();
    assert!(found.contains(crate::math::exp(-1.0)), "{found:?}");
}

/// Two types of orders: 3 lines each, and 1 to 9 lines.
fn with_types(mut program: Program) -> Program {
    program.attributes = vec!["lines".into()];
    for (id, lines) in [
        ("a", fixed(3.0)),
        ("b", Sampler::Uniform { min: 1.0, max: 9.0 }),
    ] {
        program.types.push(EntityType {
            id: id.to_owned(),
            values: vec![lines],
            start: None,
        });
    }
    program
}

fn four_of(of: u32) -> Kind {
    Kind::Source(Source {
        every: fixed(1.0),
        at_a_time: Sampler::Constant(4.0),
        rush_share: 0.0,
        start_after: 0.0,
        stop_after: Some(4),
        of: Some(of),
        schedule: None,
        list: None,
    })
}

#[test]
fn attributes_decide_time_order_and_exit() {
    let lines = Sampler::Attribute {
        attribute: 0,
        times: 2.0,
    };
    // Four orders of 3 lines, 2 s for each line: 6, 12, 18 and 24 s.
    let kinds = vec![
        four_of(0),
        service(None, Workers::Own(1), lines, None),
        Kind::Sink,
    ];
    let report = run(with_types(program(
        100.0,
        kinds,
        &[(0, 1, 0.0), (1, 2, 0.0)],
    )))
    .report();
    assert_eq!(report.time_in_system.mean(), Some(15.0));
    let types = &report.types;
    assert_eq!((types[0].created, types[0].left), (4, 4));
    assert_eq!(types[0].time_in_system, report.time_in_system);
    assert_eq!((types[1].created, types[1].left), (0, 0));

    for (order, sign) in [(Order::HighestFirst(0), -1.0), (Order::LowestFirst(0), 1.0)] {
        let waiting = Waiting {
            order,
            ..Waiting::default()
        };
        let kinds = vec![four_of(1), Kind::Queue(waiting)];
        let simulation = run(with_types(program(10.0, kinds, &[(0, 1, 0.0)])));
        let line = simulation.blocks[1].waiting.iter();
        let values: Vec<f64> = line
            .map(|e| sign * simulation.entities.value(e, 0))
            .collect();
        assert_eq!(values.len(), 4);
        assert!(values.is_sorted(), "{order:?}: {values:?}");
    }

    let waiting = Waiting::default();
    let sent = |choice| {
        let step = Step::Select(choice);
        let kinds = vec![
            four_of(0),
            four_of(1),
            Kind::Step { waiting, step },
            queue(None),
            queue(None),
        ];
        let links = [(0, 2, 0.0), (1, 2, 0.0), (2, 3, 0.0), (2, 4, 0.0)];
        let simulation = run(with_types(program(10.0, kinds, &links)));
        [3, 4].map(|i| {
            let line = simulation.blocks[i].waiting.iter();
            line.map(|e| {
                let of = simulation.entities.slots[e as u32 as usize].of;
                (of, simulation.entities.value(e, 0))
            })
            .collect::<Vec<_>>()
        })
    };
    let [first, second] = sent(Choice::Type { of: 1 });
    assert!(first.iter().all(|e| e.0 == 1) && second.iter().all(|e| e.0 == 0));
    assert_eq!((first.len(), second.len()), (4, 4));
    let [first, second] = sent(Choice::AtLeast {
        attribute: 0,
        value: 3.0,
    });
    assert!(first.iter().all(|e| e.1 >= 3.0) && second.iter().all(|e| e.1 < 3.0));
    assert_eq!(first.len() + second.len(), 8);
}

/// A load has the total of its orders, and a copy is like the first.
#[test]
fn loads_and_copies_have_attributes() {
    let made = |step| {
        let waiting = Waiting::default();
        let kinds = vec![four_of(0), Kind::Step { waiting, step }, queue(None)];
        let program = with_types(program(10.0, kinds, &[(0, 1, 0.0), (1, 2, 0.0)]));
        let simulation = run(program);
        let line = simulation.blocks[2].waiting.iter();
        line.map(|e| simulation.entities.value(e, 0))
            .collect::<Vec<_>>()
    };
    assert_eq!(made(Step::Batch { size: 4 }), [12.0]);
    assert_eq!(made(Step::Split { copies: 1 }), [3.0; 8]);
}

fn any_sampler() -> impl Strategy<Value = Sampler> {
    prop_oneof![
        (1..20_u32).prop_map(|s| fixed(s.into())),
        (1..20_u32).prop_map(|s| Sampler::Exponential { mean: s.into() }),
        (0..10_u32, 0..10_u32).prop_map(|(a, b)| Sampler::Uniform {
            min: a.into(),
            max: (a + b).into()
        }),
        (0..2_u32).prop_map(|attribute| Sampler::Attribute {
            attribute,
            times: 2.0
        }),
    ]
}

fn any_waiting() -> impl Strategy<Value = Waiting> {
    let order = prop_oneof![
        Just(Order::FirstCome),
        Just(Order::NewestFirst),
        Just(Order::RushFirst),
        (0..2_u32).prop_map(Order::HighestFirst),
        (0..2_u32).prop_map(Order::LowestFirst),
    ];
    let patience = prop::option::weighted(0.3, (any_sampler(), prop::option::of(Just(0))));
    (prop::option::of(0..4_u32), order, patience).prop_map(|(limit, order, patience)| Waiting {
        limit,
        order,
        patience: patience.map(|(time, to)| Patience { time, to }),
    })
}

fn any_rules() -> impl Strategy<Value = Rules> {
    let again = prop_oneof![Just(AtStop::Resume), Just(AtStop::Restart)];
    let at_end = prop_oneof![
        Just(AtStop::Finish),
        Just(AtStop::Resume),
        Just(AtStop::Restart)
    ];
    let interrupts = prop::option::of(again);
    (any::<bool>(), interrupts, at_end).prop_map(|(changeover, interrupts, at_end)| Rules {
        changeover,
        interrupts,
        schedule: None,
        at_end,
    })
}

/// What it stops is chosen later.
fn any_downtime() -> impl Strategy<Value = (prop::sample::Index, Downtime)> {
    let at_stop = prop_oneof![
        Just(AtStop::Finish),
        Just(AtStop::Resume),
        Just(AtStop::Restart)
    ];
    (
        any::<prop::sample::Index>(),
        prop::option::of(1..3_u32),
        1..40_u32,
        1..20_u32,
        any::<bool>(),
        at_stop,
        prop::option::of((0..2_u32).prop_map(|pool| (pool, 1))),
    )
        .prop_map(|(at, units, every, lasts, while_working, at_stop, crew)| {
            let downtime = Downtime {
                also: (0, 0),
                stops: Stops::Pool(0),
                units,
                every: Sampler::Exponential { mean: every.into() },
                lasts: fixed(lasts.into()),
                while_working,
                at_stop,
                crew,
            };
            (at, downtime)
        })
}

fn any_kind() -> impl Strategy<Value = Kind> {
    let workers = prop_oneof![
        (1..4_u32).prop_map(Workers::Own),
        (0..2_u32, 1..3_u32).prop_map(|(pool, per_entity)| Workers::FromPool { pool, per_entity }),
    ];
    let limit = || prop::option::of(1..4_u32);
    prop_oneof![
        2 => any_waiting().prop_map(|w| Kind::Queue(Waiting { limit: w.limit.map(|l| l + 1), ..w })),
        2 => (any_waiting(), any_sampler(), limit()).prop_map(|(waiting, time, at_once)| Kind::Delay {
            waiting,
            time,
            at_once
        }),
        4 => (any_waiting(), any_sampler(), workers, prop::option::of(0..3_u32), any_rules()).prop_map(
            |(waiting, time, workers, max_finished, rules)| Kind::Service {
                waiting,
                time,
                setup: 2.0,
                workers,
                max_finished,
                parts: 0,
                rules,
            }
        ),
        1 => Just(Kind::PassThrough),
        8 => (any_waiting(), any_step()).prop_map(|(w, step)| {
            let limit = w.limit.map(|l| l + 1);
            // Those that wait for a group would never get it with less space.
            let gathers = matches!(
                step,
                Step::Hold { .. } | Step::Batch { .. } | Step::Combine | Step::Match | Step::PickUp { .. }
            );
            Kind::Step { waiting: Waiting { limit: limit.filter(|_| !gathers), ..w }, step }
        }),
        1 => (any_sampler(), 1..3_u32).prop_map(|(time, parts)| Kind::Service {
            waiting: Waiting::default(),
            time,
            setup: 0.0,
            workers: Workers::Own(2),
            max_finished: Some(1),
            parts,
            rules: Rules::default(),
        }),
    ]
}

fn any_step() -> impl Strategy<Value = Step> {
    prop_oneof![
        Just(Step::Select(Choice::RushFirst)),
        Just(Step::Select(Choice::Chance { share: 0.4 })),
        Just(Step::Select(Choice::Type { of: 1 })),
        Just(Step::Select(Choice::AtLeast {
            attribute: 0,
            value: 3.0
        })),
        (1..5_u32).prop_map(|release_at| Step::Hold { release_at }),
        (1..9_u32, 1..9_u32).prop_map(|(open, closed)| Step::Gate {
            every: duration((open + closed).into()),
            open: duration(open.into()),
        }),
        (1..4_u32).prop_map(|size| Step::Batch { size }),
        Just(Step::Unbatch),
        Just(Step::Split { copies: 1 }),
        Just(Step::Combine),
        Just(Step::Match),
        (1..4_u32).prop_map(|most| Step::PickUp { most }),
        Just(Step::DropOff),
        (0..2_u32, 1..3_u32).prop_map(|(pool, each)| Step::Seize { pool, each }),
        (0..2_u32).prop_map(|pool| Step::Release { pool }),
        Just(Step::StartTimer),
        (0..6_u32).prop_map(|start| Step::StopTimer { start }),
        // 0 and 1 until the storages have their place in the program.
        (0..2_u32).prop_map(|storage| Step::Store { storage }),
        any_retrieve(),
        any_retrieve(),
    ]
}

fn any_retrieve() -> impl Strategy<Value = Step> {
    let wants = prop_oneof![
        Just(Wants::Any),
        Just(Wants::SameType),
        (0..2_u32).prop_map(Wants::Type),
    ];
    (0..2_u32, wants, any::<[bool; 2]>(), limits()).prop_map(
        |(storage, wants, [by_itself, gives_stored], max_finished)| {
            Step::Retrieve(Retrieve {
                storage,
                wants,
                by_itself,
                gives_stored,
                max_finished: max_finished.or(by_itself.then_some(1)),
            })
        },
    )
}

/// Its machines always take some time, or there are none.
fn any_storage() -> impl Strategy<Value = Storage> {
    let machines = prop::option::of((1..3_u32, any::<bool>(), any_sampler(), 0..3_usize));
    let size = (1..3_u32, 1..4_u32, 1..3_u32);
    let rules = (any::<bool>(), 0..3_usize);
    let stock = (0..5_u32, prop::option::of(0..2_u32));
    (machines, size, rules, stock).prop_map(
        |(machines, (sides, bays, levels), (random, take), (stock, stock_of))| Storage {
            pool: 0,
            sides,
            bays,
            levels,
            width: 2.0,
            height: 3.0,
            put: if random {
                PutAt::Random
            } else {
                PutAt::Nearest
            },
            take: [TakeFirst::Oldest, TakeFirst::Newest, TakeFirst::Nearest][take],
            stock,
            stock_of,
            machines: machines.map(|(count, lifts_while_moving, handling, next)| Machines {
                count,
                across: 1.0,
                up: 0.5,
                lifts_while_moving,
                handling,
                next: [NextJob::Oldest, NextJob::FetchFirst, NextJob::TakeTurns][next],
            }),
        },
    )
}

/// Without machines, a Storage could lead back in no time.
fn add_storages(program: &mut Program, storages: Vec<Storage>) {
    let first = program.blocks.len() as u32;
    let mut leads_back = [false; 2];
    let mut fetches = [false; 2];
    for block in &mut program.blocks {
        let Kind::Step { step, .. } = &mut block.kind else {
            continue;
        };
        match step {
            Step::Store { storage } => {
                leads_back[*storage as usize] = fetches[*storage as usize];
                *storage += first;
            }
            Step::Retrieve(Retrieve { storage, .. }) => {
                fetches[*storage as usize] = true;
                *storage += first;
            }
            _ => {}
        }
    }
    // Two of them can lead back together.
    let any_back = leads_back.contains(&true) || fetches == [true; 2];
    for mut storage in storages {
        let id = format!("b{}", program.blocks.len());
        storage.pool = program.pools.len() as u32;
        if any_back && storage.machines.is_none() {
            storage.machines = Some(Machines {
                count: 1,
                across: 1.0,
                up: 1.0,
                lifts_while_moving: true,
                handling: fixed(0.0),
                next: NextJob::Oldest,
            });
        }
        program.pools.push(Pool {
            id: id.clone(),
            size: storage.places(),
            workers: false,
            schedule: None,
        });
        program.blocks.push(Block {
            id,
            kind: Kind::Storage(storage),
            exits: vec![],
            route: Route::default(),
            logic: None,
        });
    }
}

/// Steps that rush entities take on arrival: seize, wait and perhaps release.
/// Before work, one that halves it. Afterwards, one that chooses the exit.
fn any_flow() -> impl Strategy<Value = Option<Flow>> {
    prop::option::weighted(0.3, (0..2_u32, 0..3_u32, any::<bool>(), 0..3_u32)).prop_map(|it| {
        let (pool, wait, releases, send) = it?;
        let timed = [
            (Op::Read(Field::Rush), 1),
            (Op::Decide(6), 1),
            (Op::Seize { pool, each: 1 }, 2),
            (Op::Number(wait.into()), 3),
            (Op::Wait, 3),
            (
                if releases {
                    Op::Release { pool }
                } else {
                    Op::Jump(6)
                },
                4,
            ),
            (Op::End, 4),
        ];
        let halves = [
            (Op::Read(Field::WorkTime), 5),
            (Op::Number(0.5), 5),
            (Op::Binary(Binary::Multiply), 5),
            (Op::Set(Field::WorkTime), 5),
            (Op::End, 5),
        ];
        let sends = match send {
            0 => vec![(Op::SendToShortest, 6)],
            1 => vec![(Op::SendToNearest, 6)],
            _ => vec![(Op::Number(1.0), 6), (Op::SendTo, 6)],
        };
        let all = timed.into_iter().chain(halves).chain(sends);
        let (code, steps) = all.chain([(Op::End, 6)]).unzip();
        Some(Flow {
            starts: [None, Some(0), Some(7), Some(12), Some(12)],
            code,
            steps,
            ..Flow::default()
        })
    })
}

/// Sources first, then other blocks, then a Sink. Links go forward at any speed,
/// and back only with travel time, so that no loop is free.
fn any_program() -> impl Strategy<Value = Program> {
    let sources = prop::collection::vec((any_sampler(), 1..4_u32), 1..3);
    let links = prop::collection::vec(
        (
            any::<prop::sample::Index>(),
            any::<prop::sample::Index>(),
            0..8_u32,
            limits(),
        ),
        0..8,
    );
    let routes = prop::collection::vec((0..3_usize, any_flow()), 10);
    (
        sources,
        prop::collection::vec(any_kind(), 1..6),
        links,
        routes,
        prop::collection::vec(any_downtime(), 0..3),
        (prop::collection::vec(0..4_u32, 1..8), any::<[bool; 4]>()),
        prop::collection::vec(any_fleet(), 0..3),
        (
            prop::collection::vec(prop::option::of((1..5_u32, 1..5_u32, any::<bool>())), 14),
            prop::collection::vec(any_storage(), 2),
        ),
    )
        .prop_map(
            |(
                sources,
                middle,
                extra,
                routes,
                stops,
                (levels, follow),
                fleets,
                (belts, storages),
            )| {
                let first = sources.len();
                let mut kinds: Vec<Kind> = sources
                    .into_iter()
                    .map(|(every, at_a_time)| {
                        Kind::Source(Source {
                            every: match every {
                                Sampler::Uniform { max, .. } => Sampler::Uniform {
                                    min: 1.0,
                                    max: max + 1.0,
                                },
                                // Nobody is there yet to know it.
                                Sampler::Attribute { .. } => fixed(5.0),
                                other => other,
                            },
                            at_a_time: Sampler::Constant(f64::from(at_a_time)),
                            rush_share: 0.3,
                            start_after: 0.0,
                            stop_after: None,
                            of: None,
                            schedule: None,
                            list: None,
                        })
                    })
                    .collect();
                kinds.extend(middle);
                kinds.push(Kind::Sink);
                let last = kinds.len() - 1;
                // Every block leads to the next one, so there is always a way out.
                let mut links: Vec<_> = (0..last)
                    .map(|i| (i as u32, (i + 1).max(first) as u32, 0.0))
                    .collect();
                let mut limits = vec![None; links.len()];
                for (from, to, travel, limit) in extra {
                    let from = from.index(last);
                    let to = first + to.index(last + 1 - first);
                    let travel = if to <= from { travel + 1 } else { travel };
                    links.push((from as u32, to as u32, travel.into()));
                    limits.push(limit);
                }
                // Copies that go round make more and more copies.
                if links.iter().any(|&(from, to, _)| to <= from) {
                    for kind in &mut kinds {
                        if matches!(
                            kind,
                            Kind::Step {
                                step: Step::Split { .. },
                                ..
                            }
                        ) {
                            *kind = Kind::PassThrough;
                        }
                    }
                }
                let mut program = program(300.0, kinds, &links);
                for (link, limit) in program.links.iter_mut().zip(limits) {
                    link.max_moving = limit;
                }
                for (block, (route, flow)) in program.blocks.iter_mut().zip(routes) {
                    let waits = match &block.kind {
                        Kind::Queue(_) | Kind::Delay { .. } => true,
                        Kind::Service { parts, .. } => *parts == 0,
                        Kind::Step { step, .. } => {
                            !matches!(step, Step::Combine | Step::Match | Step::PickUp { .. })
                        }
                        _ => false,
                    };
                    block.logic = flow.filter(|_| waits).map(program::Logic::Flow);
                    block.route = [
                        Route::ShortestQueue,
                        Route::TakeTurns,
                        Route::FirstWithSpace,
                    ][route];
                }
                program.attributes = vec!["size".into(), "due".into()];
                let whole = Sampler::Uniform { min: 1.0, max: 5.0 };
                for (id, values) in [("t0", [fixed(4.0), whole]), ("t1", [whole, fixed(2.0)])] {
                    program.types.push(EntityType {
                        id: id.to_owned(),
                        values: values.to_vec(),
                        start: None,
                    });
                }
                // Those that give up go on where nothing holds them, or leave.
                // Always forwards, because without patience a loop would be free.
                let straight = |b: &Block| matches!(b.kind, Kind::PassThrough);
                let to = program.blocks.iter().rposition(straight);
                for (i, block) in program.blocks.iter_mut().enumerate() {
                    if let Kind::Queue(waiting)
                    | Kind::Delay { waiting, .. }
                    | Kind::Service { waiting, .. }
                    | Kind::Step { waiting, .. } = &mut block.kind
                        && let Some(patience) = &mut waiting.patience
                    {
                        patience.to = patience.to.and(to).filter(|&to| to > i).map(|to| to as u32);
                    }
                }
                for (id, size) in [("p0", 2), ("p1", 3)] {
                    program.pools.push(Pool {
                        id: id.to_owned(),
                        size,
                        workers: true,
                        schedule: None,
                    });
                }
                let hours = program.blocks.len() as u32;
                let steps = (0..).zip(&levels);
                let steps = steps.map(|(i, &n)| (duration(f64::from(i) * 31.0), f64::from(n)));
                let mut aside = vec![Kind::Schedule(steps.collect())];
                for (at, mut downtime) in stops {
                    let target = at.index(program.blocks.len() + 2);
                    let works =
                        |b: &Block| matches!(b.kind, Kind::Service { .. } | Kind::Delay { .. });
                    match program.blocks.get(target) {
                        Some(block) if works(block) => downtime.stops = Stops::Block(target as u32),
                        Some(_) => continue,
                        None => {
                            downtime.stops = Stops::Pool((target - program.blocks.len()) as u32);
                            downtime.while_working = false;
                        }
                    }
                    aside.push(Kind::Downtime(downtime));
                }
                for block in &mut program.blocks {
                    match &mut block.kind {
                        Kind::Source(source) if follow[0] => {
                            source.schedule = Some(hours);
                            source.every = Sampler::Exponential { mean: 0.02 };
                        }
                        Kind::Service { rules, workers, .. } => {
                            let is_own = matches!(workers, Workers::Own(_));
                            rules.schedule = (follow[1] && is_own).then_some(hours);
                        }
                        Kind::Step { step, .. }
                            if follow[2] && matches!(step, Step::Gate { .. }) =>
                        {
                            *step = Step::OpenWhile { schedule: hours };
                        }
                        _ => {}
                    }
                }
                program.pools[1].schedule = follow[3].then_some(hours);
                for kind in aside {
                    program.blocks.push(Block {
                        id: format!("b{}", program.blocks.len()),
                        kind,
                        exits: vec![],
                        route: Route::default(),
                        logic: None,
                    });
                }
                for (size, fleet, links) in fleets {
                    add_fleet(&mut program, size, fleet, &links);
                }
                for (link, belt) in program.links.iter_mut().zip(belts) {
                    if let Some((pitch, more, closes_up)) = belt
                        && link.ride.is_none()
                    {
                        let pitch = duration(f64::from(pitch) / 2.0);
                        link.travel.0 += pitch.0 * u64::from(more - 1);
                        link.belt = Some(Belt {
                            pitch,
                            places: (link.travel.0 / pitch.0) as u32 + 1,
                            closes_up,
                        });
                    }
                }
                add_storages(&mut program, storages);
                program
            },
        )
}

/// A fleet, how many vehicles it has, and the links that it serves.
fn any_fleet() -> impl Strategy<Value = (u32, Fleet, Vec<prop::sample::Index>)> {
    let battery = prop::option::of((1..60_u32, 0..60_u32, 0..=4_u32, limits()));
    let times = prop::collection::vec(any_sampler(), 2);
    // Whether its vehicles keep apart, on a ring or in an aisle.
    let roads = prop::option::of(any::<bool>());
    let rules = (0..3_usize, 0..3_usize, any::<bool>(), roads);
    let links = prop::collection::vec(any::<prop::sample::Index>(), 1..4);
    (1..4_u32, times, rules, battery, links).prop_map(
        |(size, times, (next, sends, goes_home, roads), battery, links)| {
            let fleet = Fleet {
                pool: 0,
                speed: 1.5,
                load: times[0],
                unload: times[1],
                next: [NextCall::Oldest, NextCall::Nearest, NextCall::RushFirst][next],
                sends: [Sends::Nearest, Sends::LongestIdle, Sends::LeastUsed][sends],
                goes_home,
                battery: battery.map(|(lasts, charge, below, chargers)| Battery {
                    lasts: duration(lasts.into()),
                    charge: charge.into(),
                    below: f64::from(below) / 4.0,
                    chargers,
                }),
                stops: vec![],
                distances: vec![],
                ways: roads.map(|is_ring| {
                    let lane = if is_ring { 0 } else { 1 };
                    let way = Way {
                        lanes: vec![(lane, 0.0, 0.0)],
                        ..Way::default()
                    };
                    BTreeMap::from([((0, 0), way)]).into()
                }),
            };
            (size, fleet, links)
        },
    )
}

/// Links from a Source count too, but not those that take no time and go back.
fn add_fleet(program: &mut Program, size: u32, mut fleet: Fleet, links: &[prop::sample::Index]) {
    let at = program.blocks.len() as u32;
    fleet.pool = program.pools.len() as u32;
    for link in links {
        let link = link.index(program.links.len());
        let stop = 1 + 2 * link as u32;
        let link = &mut program.links[link];
        if link.ride.is_none() {
            link.max_moving = None;
            link.ride = Some(Ride {
                fleet: at,
                pick_up: stop,
                put_down: stop + 1,
                on_paths: true,
            });
        }
    }
    // Every seventh metre is a stop, in no order.
    let places = 0..=2 * program.links.len();
    fleet.stops = places.map(|i| ((i * 5 % 7) as f64, 0.0)).collect();
    let stops = &fleet.stops;
    let far = (stops.iter()).flat_map(|a| stops.iter().map(move |b| (a.0 - b.0).abs()));
    fleet.distances = far.collect();
    if let Some(ways) = &mut fleet.ways {
        let is_ring = ways[&(0, 0)].lanes[0].0 == 0;
        let mut all = BTreeMap::new();
        for (from, a) in (0..).zip(stops) {
            for (to, b) in (0..).zip(stops) {
                let (a, b) = (a.0, b.0);
                let lanes = match (is_ring, a <= b) {
                    (true, true) => vec![(0, a, b)],
                    (true, false) => vec![(0, a, 7.0), (0, 0.0, b)],
                    (false, true) => vec![(1, a, b)],
                    (false, false) => vec![(2, 7.0 - a, 7.0 - b)],
                };
                let far = lanes.iter().map(|(_, on, off)| off - on).sum();
                fleet.distances[from as usize * stops.len() + to as usize] = far;
                let way = Way {
                    lanes,
                    ..Way::default()
                };
                all.insert((from, to), way);
            }
        }
        *ways = all.into();
        program.roads = small_roads();
    }
    program.pools.push(Pool {
        id: format!("b{at}"),
        size,
        workers: false,
        schedule: None,
    });
    program.blocks.push(Block {
        id: format!("b{at}"),
        kind: Kind::Fleet(fleet),
        exits: vec![],
        route: Route::default(),
        logic: None,
    });
}

/// A one-way ring of 7 m, with less room than there can be vehicles, and an
/// aisle of 7 m in both directions.
fn small_roads() -> Roads {
    let lane = |first, sections: u32, aisle| Lane {
        length: 7.0,
        start: 0.0,
        section: 7.0 / f64::from(sections),
        sections,
        first,
        crossings: [None; 2],
        aisle,
    };
    Roads {
        lanes: vec![
            lane(0, 4, None),
            lane(4, 3, Some((0, true))),
            lane(7, 3, Some((0, false))),
        ],
        sections: 10,
        crossings: 0,
        aisles: 1,
    }
}

fn limits() -> impl Strategy<Value = Option<u32>> {
    prop::option::of(1..3_u32)
}

fn fleet_pool(s: &Simulation, block: usize) -> usize {
    let Kind::Fleet(fleet) = &s.program.blocks[block].kind else {
        panic!("only a Fleet has vehicles")
    };
    fleet.pool as usize
}

/// What must hold after every event, whatever the model.
fn check(s: &Simulation) -> Result<(), TestCaseError> {
    let in_blocks: usize = (s.blocks.iter())
        // Whoever calls a vehicle still waits in its own block.
        .filter(|b| b.role != Role::Aside)
        .map(|b| {
            let waiting = b.all_waiting();
            (waiting + b.working) as usize + b.held.len() + b.finished.len()
        })
        .sum();
    let storages = s.blocks.iter().filter_map(|b| b.storage.as_ref());
    let stored: u32 = storages.map(|it| it.inside()).sum();
    let on_links: u32 = s.links.iter().map(|l| l.moving.value()).sum();
    let extras = &s.entities.extras;
    let inside_others: usize = extras.iter().map(|e| e.contents.len()).sum();
    prop_assert_eq!(
        s.entities.len() + s.entities.loads,
        in_blocks + stored as usize + on_links as usize + inside_others
    );
    prop_assert_eq!(
        s.created,
        s.left + s.used + s.lost + s.entities.len() as u64
    );
    let mut taken = vec![0; s.pools.len()];
    for (pool, units) in extras.iter().flat_map(|e| &e.taken) {
        taken[*pool as usize] += units;
    }
    for (i, state) in s.blocks.iter().enumerate() {
        if let Role::Work {
            pool,
            max_finished,
            parts,
        } = state.role
        {
            prop_assert!(state.can_stop || state.hours.now.is_none_or(|n| state.busy() <= n));
            prop_assert!(state.busy() <= state.places);
            if state.can_stop {
                prop_assert_eq!(state.jobs.len() as u32, state.working);
            } else {
                prop_assert!(state.jobs.is_empty() && state.paused.is_empty());
            }
            prop_assert!(max_finished.is_none_or(|most| state.finished.len() as u32 <= most));
            if let Some((pool, each)) = pool {
                taken[pool as usize] += each * state.busy();
            } else {
                // Nobody waits next to a free worker.
                prop_assert!(
                    !state.has_free_server()
                        || state.paused.is_empty()
                            && (state.waiting.len() == 0 || state.second.len() < parts)
                );
            }
        }
        if let Kind::Downtime(downtime) = &s.program.blocks[i].kind
            && state.outage.down.value() > 0
            && !state.outage.needs_crew
            && let Some((pool, units)) = downtime.crew
        {
            taken[pool as usize] += units;
        }
        if let Role::Step(step) = state.role
            && state.finished.is_empty()
            && state.waiting.len() > 0
        {
            // Only these wait, and only for what is missing.
            let has_reason = match step {
                Step::Hold { release_at } => {
                    state.releasing == 0 && state.waiting.len() < release_at
                }
                Step::Gate { .. } | Step::OpenWhile { .. } => !state.open,
                Step::Batch { size } => state.waiting.len() < size,
                Step::Combine | Step::Match => state.second.len() == 0,
                Step::Seize { pool, .. } => s.pools[pool as usize].refused.contains(&(i as u32)),
                // Checked with their Storage, or below.
                Step::Store { .. } | Step::Retrieve(_) => true,
                _ => false,
            };
            prop_assert!(has_reason, "block {i} could take a step");
        }
        if matches!(state.role, Role::Store | Role::Step(_)) {
            prop_assert!(state.limit.is_none_or(|most| state.expected() <= most));
        }
        if let Some(fleet) = &state.fleet {
            prop_assert_eq!(s.pools[fleet_pool(s, i)].used.value(), fleet.check());
        }
        if let Kind::Storage(storage) = &s.program.blocks[i].kind {
            let used = state.storage.as_ref().unwrap().check(storage);
            prop_assert_eq!(s.pools[storage.pool as usize].used.value(), used);
        }
        if let Role::Step(Step::Retrieve(it)) = state.role {
            let asking = state.asking.as_ref().unwrap();
            let ready = asking.coming + state.finished.len() as u32;
            prop_assert!(it.max_finished.is_none_or(|most| ready <= most));
            let storage = s.blocks[it.storage as usize].storage.as_ref().unwrap();
            let of = |entity: Handle| s.entities.slots[entity as u32 as usize].of;
            let could = match it.wants {
                Wants::SameType => (state.waiting.iter()).any(|e| storage.has(Some(of(e)))),
                _ if state.waiting.len() == 0 && !it.by_itself => false,
                Wants::Any => storage.has(None),
                Wants::Type(of) => storage.has(Some(of)),
            };
            let has_space = it.max_finished.is_none_or(|most| ready < most);
            // At the very start, it looks for the first time.
            let is_start = s.now() == SimTime(0);
            prop_assert!(!(could && has_space) || is_start, "block {i} could ask");
        }
        // Nobody waits for a block that would accept it: no lost wake-up.
        prop_assert!(state.called <= state.finished.len() + state.held.len());
        if let Some(next) = s.next_to_go(i as u32) {
            let block = &s.program.blocks[i];
            let mut exits = block.exits.iter();
            let is_open = |link| s.is_open(link) && !s.is_about_to_open(link);
            let wanted = s.entities.slots[next as u32 as usize].exit;
            let open = if wanted != ANY_EXIT {
                let last = block.exits.len() - 1;
                is_open(block.exits[last.min(wanted as usize)])
            } else if block.route == Route::TakeTurns {
                exits.nth(state.next_exit).is_some_and(|&l| is_open(l))
            } else {
                exits.any(|&l| is_open(l))
            };
            prop_assert!(!open, "block {} could send", i);
        }
    }
    for (i, link) in (0..).zip(&s.links) {
        let Some(belt) = s.program.links[i as usize].belt else {
            continue;
        };
        prop_assert!(link.moving.value() <= belt.places);
        prop_assert!(
            !(s.waits_at_end(i) && s.takes_from_belt(i)),
            "link {i} could hand one over"
        );
        // Everybody has all of their room.
        let travel = s.program.links[i as usize].travel;
        let mut last = None;
        s.riders(i, |_, _, start, end, most| {
            let share = (s.now().0 - start.0) as f64 / (end.0 - start.0).max(1) as f64;
            let at = share.min(most) * travel.0 as f64;
            let room = last.replace(at).map(|ahead: f64| ahead - at);
            assert!(
                room.is_none_or(|room| room > belt.pitch.0 as f64 - 1.0),
                "{room:?}"
            );
        });
    }
    let on_belts: u32 = s.blocks.iter().map(|b| b.on_belts).sum();
    let riding = s.links.iter().filter(|l| l.belt.is_some());
    prop_assert_eq!(on_belts, riding.map(|l| l.moving.value()).sum::<u32>());
    // Those that have reserved something in a Storage are also in `leaving`.
    // Of a Store and a Retrieve, those that a machine cares for.
    let leaving = |b: &State| match b.role {
        Role::Store => b.leaving.len(),
        _ => 0,
    };
    let calls: usize = s.blocks.iter().map(|b| b.called + leaving(b)).sum();
    let fleets = s.blocks.iter().filter_map(|b| b.fleet.as_ref());
    prop_assert_eq!(calls, fleets.map(|fleet| fleet.not_loaded()).sum::<usize>());
    for (pool, state) in s.pools.iter().enumerate() {
        if s.blocks
            .iter()
            .enumerate()
            .any(|(i, b)| b.fleet.is_some() && fleet_pool(s, i) == pool)
            // Checked with their Storage.
            || s.blocks.iter().zip(&s.program.blocks).any(|(_, b)| {
                matches!(&b.kind, Kind::Storage(storage) if storage.pool as usize == pool)
            })
        {
            continue;
        }
        prop_assert_eq!(state.used.value(), taken[pool]);
        prop_assert!(state.used.value() <= state.places);
        // The first in line really does not fit.
        if let Some(&first) = state.refused.front() {
            let in_steps = first & logic::IN_STEPS != 0;
            let first = first & !logic::IN_STEPS;
            let each = match s.blocks[first as usize].role {
                _ if in_steps => 1,
                Role::Work {
                    pool: Some((_, each)),
                    ..
                }
                | Role::Step(Step::Seize { each, .. }) => each,
                Role::Aside => {
                    prop_assert!(s.blocks[first as usize].outage.needs_crew);
                    1
                }
                _ => panic!("only blocks with a pool ask"),
            };
            let found = &s.blocks[first as usize];
            prop_assert!(found.role == Role::Aside || found.all_waiting() > 0);
            prop_assert!(state.used.value() + each > state.hours.now.unwrap());
        }
    }
    Ok(())
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(1000))]

    #[test]
    fn random_models_lose_nobody_and_never_stall(program in any_program()) {
        let mut simulation = Simulation::watched(program.clone(), KEY);
        loop {
            let more = simulation.step();
            // Everybody is on screen, and nobody twice.
            let mut seen = BTreeSet::new();
            simulation.seen(usize::MAX, |e| { seen.insert(e.slot); });
            let entities = &simulation.entities;
            let inside: usize = entities.extras.iter().map(|e| e.contents.len()).sum();
            prop_assert_eq!(seen.len(), entities.len() + entities.loads - inside);
            check(&simulation)?;
            if simulation.vehicles().any(|it| it.is_stuck) {
                let error = more.unwrap_err();
                prop_assert_eq!(Simulation::new(program, KEY).run_to_end(), Err(error));
                return Ok(());
            }
            prop_assert!(more.is_ok(), "{more:?}");
            if more == Ok(false) {
                break;
            }
        }
        // Watching changes nothing.
        let alone = run(program);
        prop_assert_eq!(alone.trace_hash(), simulation.trace_hash());
        prop_assert_eq!(alone.report(), simulation.report());
    }
}

/* Limits */

/// `at_a_time` arrive each second, and one worker needs a day for each.
fn flood(at_a_time: u32) -> Program {
    let mut arrivals = source(fixed(1.0));
    let Kind::Source(it) = &mut arrivals else {
        unreachable!()
    };
    it.at_a_time = Sampler::Constant(f64::from(at_a_time));
    let work = service(None, Workers::Own(1), fixed(86_400.0), None);
    let kinds = vec![arrivals, work, Kind::Sink];
    program(1000.0, kinds, &[(0, 1, 0.0), (1, 2, 0.0)])
}

#[test]
fn a_run_with_too_many_entities_names_the_longest_line() {
    let mut run = Simulation::new(flood(10), KEY);
    run.fail_at(Limits {
        entities: 95,
        ..Limits::MOST
    });
    let error = run.run_to_end().unwrap_err();
    // The tenth arrival makes the 100th entity.
    assert_eq!(run.now(), SimTime(10_000_000_000));
    assert_eq!(error.elements, ["b1"]);
    assert!(
        error.message.starts_with("More than 95 entities"),
        "{error}"
    );
}

#[test]
fn entities_that_multiply_at_one_moment_reach_the_limit() {
    let split = |copies| Kind::Step {
        waiting: Waiting::default(),
        step: Step::Split { copies },
    };
    let kinds = vec![source(fixed(1.0)), split(1000), split(1000), split(1000)];
    let mut kinds = kinds;
    kinds.push(Kind::Sink);
    let links = [(0, 1, 0.0), (1, 2, 0.0), (2, 3, 0.0), (3, 4, 0.0)];
    let mut run = Simulation::new(program(100.0, kinds, &links), KEY);
    run.fail_at(Limits {
        entities: 20_000,
        ..Limits::MOST
    });
    let error = run.run_to_end().unwrap_err();
    assert!(error.message.starts_with("More than 20,000"), "{error}");
}

#[test]
fn a_run_with_too_many_events_ends() {
    let mut run = Simulation::new(flood(1), KEY);
    run.fail_at(Limits {
        events: 500,
        ..Limits::MOST
    });
    let error = run.run_to_end().unwrap_err();
    assert_eq!(run.events(), 500);
    assert!(error.message.starts_with("This run has 500 events"));
}

/// Where it pauses does not depend on how it is run, and the trace is the same.
#[test]
fn a_run_pauses_at_a_limit_and_goes_on() {
    let mut whole = Simulation::new(flood(10), KEY);
    whole.run_to_end().unwrap();
    for most in [1, 100, u64::MAX] {
        let mut run = Simulation::new(flood(10), KEY);
        run.pause_at(Limits {
            entities: 505,
            events: 600,
        });
        let end = SimTime(u64::MAX);
        let mut found = Vec::new();
        while !run.run_for(end, most).unwrap() {
            if let Some(full) = run.take_full() {
                found.push((full.events, full.element, run.events(), run.now().0));
            }
        }
        assert_eq!(found.len(), 2, "{found:?}");
        assert_eq!((found[0].0, found[0].1), (false, 1));
        assert_eq!(found[0].3, 51_000_000_000);
        assert_eq!((found[1].0, found[1].2), (true, 600));
        assert_eq!(run.trace_hash(), whole.trace_hash());
    }
}

#[test]
fn a_piece_of_a_run_counts_what_happens_and_not_the_time() {
    let mut run = Simulation::new(flood(1000), KEY);
    assert!(!run.run_for(SimTime(u64::MAX), 10).unwrap());
    // One arrival is one event, but a lot of work.
    assert_eq!(run.events(), 1);
    assert!(run.work() > 1000, "{}", run.work());
}

#[test]
fn lines_that_are_kept_are_those_that_were_dropped() {
    let mut all = Simulation::watched(flood(1000), KEY);
    all.keep_lines();
    all.run_to_end().unwrap();
    let (first, next) = all.line_numbers();
    assert_eq!(first, 0);
    assert!(next > 1_000_000, "{next}");

    let mut short = Simulation::watched(flood(1000), KEY);
    short.run_to_end().unwrap();
    assert_eq!(short.line_numbers(), (next - 100_000, next));
    let some = |run: &Simulation| -> Vec<_> {
        let lines = run.log(usize::MAX).take(50_000);
        lines.map(|(number, line)| (number, *line)).collect()
    };
    assert_eq!(some(&short), some(&all));
    all.forget_lines();
    assert_eq!(all.line_numbers(), (next, next));
    assert_eq!(all.log(usize::MAX).count(), 0);
}
