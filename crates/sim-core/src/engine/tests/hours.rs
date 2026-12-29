//! Schedules, downtime, interruptions and changeovers.

use super::*;

fn once(at: f64) -> Source {
    Source {
        every: fixed(at),
        at_a_time: Sampler::Constant(1.0),
        rush_share: 0.0,
        start_after: 0.0,
        stop_after: Some(1),
        of: None,
        schedule: None,
        list: None,
    }
}

fn schedule(steps: &[(f64, f64)]) -> Kind {
    Kind::Schedule(steps.iter().map(|&(at, n)| (duration(at), n)).collect())
}

fn downtime(stops: Stops, every: f64, lasts: f64) -> Downtime {
    Downtime {
        also: (0, 0),
        stops,
        units: None,
        every: fixed(every),
        lasts: fixed(lasts),
        while_working: false,
        at_stop: AtStop::Resume,
        crew: None,
    }
}

/// One worker, or as many as a rule says.
fn worker(time: Sampler, order: Order, rules: Rules) -> Kind {
    Kind::Service {
        waiting: Waiting {
            order,
            ..Waiting::default()
        },
        time,
        setup: 0.0,
        workers: Workers::Own(1),
        max_finished: Some(0),
        parts: 0,
        rules,
    }
}

const STRAIGHT: [(u32, u32, f64); 2] = [(0, 1, 0.0), (1, 2, 0.0)];

/// An order comes at 10 s for 25 s of work. Nobody is there from 20 to 50 s.
#[test]
fn the_end_of_a_shift_by_hand() {
    for (at_end, time, there) in [
        (AtStop::Finish, 25.0, 20.0 + 15.0 + 150.0),
        (AtStop::Resume, 55.0, 20.0 + 150.0),
        (AtStop::Restart, 65.0, 20.0 + 150.0),
    ] {
        let rules = Rules {
            schedule: Some(3),
            at_end,
            ..Rules::default()
        };
        let kinds = vec![
            Kind::Source(once(10.0)),
            worker(fixed(25.0), Order::FirstCome, rules),
            Kind::Sink,
            schedule(&[(0.0, 1.0), (20.0, 0.0), (50.0, 1.0)]),
        ];
        let report = run(program(200.0, kinds, &STRAIGHT)).report();
        assert_eq!(report.time_in_system.mean(), Some(time), "{at_end:?}");
        // Work that is done again is work, too.
        let worked = if at_end == AtStop::Restart {
            35.0
        } else {
            25.0
        };
        let share = report.blocks[1].utilisation.unwrap();
        assert!((share - worked / there).abs() < 1e-12, "{at_end:?} {share}");
    }
}

/// A pool of two forklifts, of which one goes at 12 s. Both are busy until 20 s.
#[test]
fn a_pool_follows_a_schedule_by_hand() {
    let source = Source {
        at_a_time: Sampler::Constant(4.0),
        ..once(10.0)
    };
    let mut kinds = vec![Kind::Source(Source {
        stop_after: Some(4),
        ..source
    })];
    let crew = Workers::FromPool {
        pool: 0,
        per_entity: 1,
    };
    kinds.push(service(None, crew, fixed(10.0), None));
    kinds.push(Kind::Sink);
    kinds.push(schedule(&[(0.0, 2.0), (12.0, 1.0)]));
    let mut program = program(100.0, kinds, &STRAIGHT);
    program.pools.push(Pool {
        id: "p".into(),
        size: 9,
        workers: true,
        schedule: Some(3),
    });
    let report = run(program).report();
    // Done at 20, 20, 30 and 40.
    assert_eq!(report.time_in_system.mean(), Some(17.5));
    // Two are there until 20 s, because one stays to finish.
    assert_eq!(report.pools[0].in_use, 0.4);
    assert!((report.pools[0].utilisation - 40.0 / 120.0).abs() < 1e-12);
}

/// Orders at 50, 100 and 150 s, for 25 s each. A stop lasts 10 s.
#[test]
fn breakdowns_by_hand() {
    let kinds = |downtime| {
        vec![
            source(fixed(50.0)),
            worker(fixed(25.0), Order::FirstCome, Rules::default()),
            Kind::Sink,
            Kind::Downtime(downtime),
        ]
    };
    let every = downtime(Stops::Block(1), 60.0, 10.0);
    let report = run(program(140.0, kinds(every), &STRAIGHT)).report();
    // Down from 60 to 70 s, and from 130 to 140 s.
    assert_eq!(report.time_in_system.mean(), Some((35.0 + 25.0) / 2.0));
    assert_eq!(report.blocks[3].outage, Some((2, 20.0 / 140.0)));

    // After every 15 s of work: at 65, 105, 130 and 160 s.
    let work = Downtime {
        while_working: true,
        every: fixed(15.0),
        ..every
    };
    let report = run(program(155.0, kinds(work), &STRAIGHT)).report();
    assert_eq!(report.time_in_system.mean(), Some((35.0 + 45.0) / 2.0));
    assert_eq!(report.blocks[3].outage, Some((3, 30.0 / 155.0)));
}

/// Two machines stop after 10 s. One mechanic needs 5 s for each.
#[test]
fn a_repair_waits_for_its_crew_by_hand() {
    let stop = |block| {
        Kind::Downtime(Downtime {
            crew: Some((0, 1)),
            ..downtime(Stops::Block(block), 10.0, 5.0)
        })
    };
    let machine = || worker(fixed(1.0), Order::FirstCome, Rules::default());
    let kinds = vec![
        source(fixed(99.0)),
        machine(),
        machine(),
        Kind::Sink,
        stop(1),
        stop(2),
    ];
    let mut program = program(29.0, kinds, &[(0, 1, 0.0), (1, 2, 0.0), (2, 3, 0.0)]);
    program.pools.push(Pool {
        id: "p".into(),
        size: 1,
        workers: true,
        schedule: None,
    });
    let report = run(program).report();
    // Down from 10 to 15 and 25 to 30 s, and from 10 to 20 s.
    assert_eq!(report.blocks[4].outage.unwrap().1, 9.0 / 29.0);
    assert_eq!(report.blocks[5].outage.unwrap().1, 10.0 / 29.0);
    assert_eq!(report.pools[0].in_use, 14.0 / 29.0);
}

/// Work of 20 s begins at 10 s. A rush order comes at 15 s.
#[test]
fn a_rush_order_interrupts_by_hand() {
    for (again, first) in [(AtStop::Resume, 40.0), (AtStop::Restart, 45.0)] {
        let rules = Rules {
            interrupts: Some(again),
            ..Rules::default()
        };
        let rush = Source {
            rush_share: 1.0,
            ..once(15.0)
        };
        let kinds = vec![
            Kind::Source(once(10.0)),
            Kind::Source(rush),
            worker(fixed(20.0), Order::RushFirst, rules),
            Kind::Sink,
        ];
        let links = [(0, 2, 0.0), (1, 2, 0.0), (2, 3, 0.0)];
        let report = run(program(100.0, kinds, &links)).report();
        assert_eq!(report.time_in_system.mean(), Some((first + 20.0) / 2.0));
    }
}

/// Two orders of one type and one of another, 5 s of setup and 10 s of work.
#[test]
fn setup_only_when_the_type_changes_by_hand() {
    for (workers, times) in [(1, [15.0, 24.0, 38.0]), (2, [15.0, 15.0, 28.0])] {
        let two = Source {
            stop_after: Some(2),
            of: Some(0),
            ..once(1.0)
        };
        let other = Source {
            of: Some(1),
            ..once(3.0)
        };
        let kinds = vec![
            Kind::Source(two),
            Kind::Source(other),
            Kind::Service {
                waiting: Waiting::default(),
                time: fixed(10.0),
                setup: 5.0,
                workers: Workers::Own(workers),
                max_finished: None,
                parts: 0,
                rules: Rules {
                    changeover: true,
                    ..Rules::default()
                },
            },
            Kind::Sink,
        ];
        let links = [(0, 2, 0.0), (1, 2, 0.0), (2, 3, 0.0)];
        let report = run(with_types(program(100.0, kinds, &links))).report();
        let mean = times.iter().sum::<f64>() / 3.0;
        assert_eq!(report.time_in_system.mean(), Some(mean), "{workers}");
    }
}

/// One a second for 10 s, nobody for 10 s, then one every 2 s.
#[test]
fn arrivals_follow_a_schedule_by_hand() {
    let coming = Source {
        stop_after: None,
        schedule: Some(1),
        list: None,
        ..once(1.0)
    };
    let steps = schedule(&[(0.0, 3600.0), (10.0, 0.0), (20.0, 1800.0)]);
    let mut simulation = Simulation::new(
        program(
            27.0,
            vec![Kind::Source(coming), steps, Kind::Sink],
            &[(0, 2, 0.0)],
        ),
        KEY,
    );
    let mut times = vec![];
    let mut created = 0;
    while simulation.step().unwrap() {
        if simulation.report().created > created {
            created += 1;
            times.push(simulation.now().as_seconds());
        }
    }
    let expected: Vec<f64> = (1..=10).map(f64::from).chain([22.0, 24.0, 26.0]).collect();
    assert_eq!(times, expected);
}

/// 500 orders in the first half and 1500 in the second.
#[test]
fn scheduled_arrivals_match_theory() {
    let source = Source {
        every: Sampler::Exponential { mean: 1.0 },
        stop_after: None,
        schedule: Some(1),
        list: None,
        ..once(1.0)
    };
    let steps = schedule(&[(0.0, 360.0), (5000.0, 1080.0)]);
    let program = program(
        1e4,
        vec![Kind::Source(source), steps, Kind::Sink],
        &[(0, 2, 0.0)],
    );
    let mut counts = [Observations::default(); 2];
    for replication in 0..30 {
        let key = RunKey {
            seed: 42,
            replication,
        };
        let mut simulation = Simulation::new(program.clone(), key);
        simulation.run_until(duration(5000.0)).unwrap();
        let first = simulation.report().created as f64;
        simulation.run_to_end().unwrap();
        counts[0].add(first);
        counts[1].add(simulation.report().created as f64 - first);
    }
    for (counts, expected) in counts.iter().zip([500.0, 1500.0]) {
        let interval = confidence_interval(counts, 0.95).unwrap();
        assert!(interval.contains(expected), "{interval:?}");
        // The variance of a Poisson process is its mean.
        let ratio = counts.variance().unwrap() / expected;
        assert!((0.5..1.7).contains(&ratio), "{ratio}");
    }
}

/// Up for 90 s and down for 10 s on average is down for a tenth of the time. A
/// worker who always has something to do then does nine tenths of the work.
#[test]
fn availability_matches_theory() {
    let stop = Kind::Downtime(Downtime {
        every: Sampler::Exponential { mean: 90.0 },
        lasts: Sampler::Exponential { mean: 10.0 },
        ..downtime(Stops::Block(1), 0.0, 0.0)
    });
    let work = Sampler::Exponential { mean: 2.0 };
    let kinds = vec![
        source(Sampler::Exponential { mean: 1.0 }),
        worker(work, Order::FirstCome, Rules::default()),
        Kind::Sink,
        stop,
    ];
    let program = program(20_000.0, kinds, &STRAIGHT);
    let (mut down, mut rate) = (Observations::default(), Observations::default());
    for replication in 0..30 {
        let key = RunKey {
            seed: 42,
            replication,
        };
        let mut simulation = Simulation::new(program.clone(), key);
        simulation.run_until(duration(2_000.0)).unwrap();
        simulation.restart_statistics();
        simulation.run_to_end().unwrap();
        let report = simulation.report();
        down.add(report.blocks[3].outage.unwrap().1);
        rate.add(report.left as f64 / 18_000.0);
    }
    let [down, rate] = [down, rate].map(|it| confidence_interval(&it, 0.95).unwrap());
    assert!(down.contains(0.1), "{down:?}");
    assert!(rate.contains(0.45), "{rate:?}");
}

/// M/M/1 with two classes and preemptive resume. The urgent ones do not notice
/// the others: 1 / (1 - 0.32). The others take 1 / (1 - 0.32) / (1 - 0.8).
#[test]
fn interruptions_match_theory() {
    let coming = |rate: f64, of| {
        Kind::Source(Source {
            every: Sampler::Exponential { mean: 1.0 / rate },
            stop_after: None,
            of: Some(of),
            ..once(1.0)
        })
    };
    let rules = Rules {
        interrupts: Some(AtStop::Resume),
        ..Rules::default()
    };
    let work = Sampler::Exponential { mean: 1.0 };
    let kinds = vec![
        coming(0.32, 0),
        coming(0.48, 1),
        worker(work, Order::LowestFirst(0), rules),
        Kind::Sink,
    ];
    let mut program = program(20_000.0, kinds, &[(0, 2, 0.0), (1, 2, 0.0), (2, 3, 0.0)]);
    program.attributes = vec!["class".into()];
    for (id, class) in [("urgent", 1.0), ("normal", 2.0)] {
        program.types.push(EntityType {
            id: id.into(),
            values: vec![fixed(class)],
            start: None,
        });
    }
    let mut times = [Observations::default(); 2];
    for replication in 0..30 {
        let key = RunKey {
            seed: 42,
            replication,
        };
        let mut simulation = Simulation::new(program.clone(), key);
        simulation.run_until(duration(2_000.0)).unwrap();
        simulation.restart_statistics();
        simulation.run_to_end().unwrap();
        for (times, found) in times.iter_mut().zip(simulation.report().types) {
            times.add(found.time_in_system.mean().unwrap());
        }
    }
    for (times, expected) in times.iter().zip([1.0 / 0.68, 1.0 / 0.68 / 0.2]) {
        let interval = confidence_interval(times, 0.95).unwrap();
        assert!(interval.contains(expected), "{interval:?} {expected}");
    }
}
