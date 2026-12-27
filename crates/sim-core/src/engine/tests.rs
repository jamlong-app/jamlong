use super::*;
use crate::program::{Link, Pool, Sampler, Source};
use proptest::prelude::*;
use sim_stats::{Interval, confidence_interval};

const KEY: RunKey = RunKey {
    seed: 42,
    replication: 0,
};

fn source(every: Sampler) -> Kind {
    Kind::Source(Source {
        every,
        at_a_time: 1,
        rush_share: 0.0,
        start_after: 0.0,
        stop_after: None,
    })
}

fn queue(limit: Option<u32>) -> Kind {
    Kind::Queue(Waiting {
        limit,
        order: Order::FirstCome,
    })
}

fn service(limit: Option<u32>, workers: Workers, time: Sampler, out: Option<u32>) -> Kind {
    Kind::Service {
        waiting: Waiting {
            limit,
            order: Order::FirstCome,
        },
        time,
        setup: 0.0,
        workers,
        max_finished: out,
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
        })
        .collect();
    for (i, link) in links.iter().enumerate() {
        blocks[link.0 as usize].exits.push(i as u32);
    }
    Program {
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
            })
            .collect(),
        pools: vec![],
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
        let waiting = Waiting { limit: None, order };
        let mut source = Source {
            every: fixed(1.0),
            at_a_time: 4,
            rush_share: 0.5,
            start_after: 0.0,
            stop_after: Some(4),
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

fn any_sampler() -> impl Strategy<Value = Sampler> {
    prop_oneof![
        (1..20_u32).prop_map(|s| fixed(s.into())),
        (1..20_u32).prop_map(|s| Sampler::Exponential { mean: s.into() }),
        (0..10_u32, 0..10_u32).prop_map(|(a, b)| Sampler::Uniform {
            min: a.into(),
            max: (a + b).into()
        }),
    ]
}

fn any_waiting() -> impl Strategy<Value = Waiting> {
    let order = prop_oneof![
        Just(Order::FirstCome),
        Just(Order::NewestFirst),
        Just(Order::RushFirst)
    ];
    (prop::option::of(0..4_u32), order).prop_map(|(limit, order)| Waiting { limit, order })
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
        4 => (any_waiting(), any_sampler(), workers, prop::option::of(0..3_u32)).prop_map(
            |(waiting, time, workers, max_finished)| Kind::Service {
                waiting,
                time,
                setup: 0.0,
                workers,
                max_finished
            }
        ),
        1 => Just(Kind::PassThrough),
    ]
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
    let routes = prop::collection::vec(0..3_usize, 10);
    (
        sources,
        prop::collection::vec(any_kind(), 1..6),
        links,
        routes,
    )
        .prop_map(|(sources, middle, extra, routes)| {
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
                            other => other,
                        },
                        at_a_time,
                        rush_share: 0.3,
                        start_after: 0.0,
                        stop_after: None,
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
            let mut program = program(300.0, kinds, &links);
            for (link, limit) in program.links.iter_mut().zip(limits) {
                link.max_moving = limit;
            }
            for (block, route) in program.blocks.iter_mut().zip(routes) {
                block.route = [
                    Route::ShortestQueue,
                    Route::TakeTurns,
                    Route::FirstWithSpace,
                ][route];
            }
            for (id, size) in [("p0", 2), ("p1", 3)] {
                program.pools.push(Pool {
                    id: id.to_owned(),
                    size,
                });
            }
            program
        })
}

fn limits() -> impl Strategy<Value = Option<u32>> {
    prop::option::of(1..3_u32)
}

/// What must hold after every event, whatever the model.
fn check(s: &Simulation) -> Result<(), TestCaseError> {
    let in_blocks: usize = (s.blocks.iter())
        .map(|b| b.waiting.len() as usize + b.working as usize + b.held.len() + b.finished.len())
        .sum();
    let on_links: u32 = s.links.iter().map(|l| l.moving.value()).sum();
    prop_assert_eq!(s.entities.len(), in_blocks + on_links as usize);
    prop_assert_eq!(s.created, s.left + s.entities.len() as u64);
    let mut taken = vec![0; s.pools.len()];
    for (i, state) in s.blocks.iter().enumerate() {
        if let Role::Work {
            servers,
            pool,
            max_finished,
        } = state.role
        {
            prop_assert!(servers.is_none_or(|most| state.busy() <= most));
            prop_assert!(max_finished.is_none_or(|most| state.finished.len() as u32 <= most));
            if let Some((pool, each)) = pool {
                taken[pool as usize] += each * state.busy();
            } else {
                // Nobody waits next to a free worker.
                prop_assert!(state.waiting.len() == 0 || !state.has_free_server());
            }
        }
        if state.role == Role::Store {
            prop_assert!(state.limit.is_none_or(|most| state.expected() <= most));
        }
        // Nobody waits for a block that would accept it: no lost wake-up.
        let stuck = match state.role {
            Role::Store => state.waiting.len() > 0,
            _ => !state.finished.is_empty() || !state.held.is_empty(),
        };
        if stuck {
            let block = &s.program.blocks[i];
            let mut exits = block.exits.iter();
            let open = if block.route == Route::TakeTurns {
                exits.nth(state.next_exit).is_some_and(|&l| s.is_open(l))
            } else {
                exits.any(|&l| s.is_open(l))
            };
            prop_assert!(!open, "block {} could send", i);
        }
    }
    for (pool, state) in s.pools.iter().enumerate() {
        prop_assert_eq!(state.used.value(), taken[pool]);
        prop_assert!(state.used.value() <= s.program.pools[pool].size);
        // The first in line really does not fit.
        if let Some(&first) = state.refused.front() {
            let Role::Work {
                pool: Some((_, each)),
                ..
            } = s.blocks[first as usize].role
            else {
                panic!("only blocks with a pool ask")
            };
            prop_assert!(state.used.value() + each > s.program.pools[pool].size);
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
            prop_assert_eq!(seen.len(), simulation.entities.len());
            prop_assert!(more.is_ok(), "{more:?}");
            check(&simulation)?;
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
