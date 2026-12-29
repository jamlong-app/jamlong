//! Storages: which place, which entity, which machine, and how long it takes.

use super::fleet::told;
use super::*;

/// One rack of 4 bays and 2 levels, each place 2 m wide and 3 m high. One
/// machine: 1 m/s across, 0.5 m/s up, and 5 s to pick up or put down.
fn rack() -> Storage {
    Storage {
        pool: 0,
        sides: 1,
        bays: 4,
        levels: 2,
        width: 2.0,
        height: 3.0,
        put: PutAt::Nearest,
        take: TakeFirst::Oldest,
        stock: 0,
        stock_of: None,
        machines: Some(Machines {
            count: 1,
            across: 1.0,
            up: 0.5,
            lifts_while_moving: true,
            handling: fixed(5.0),
            next: NextJob::Oldest,
        }),
    }
}

fn machines(storage: &mut Storage) -> &mut Machines {
    storage.machines.as_mut().unwrap()
}

/// Without a type, on request, and the one that asks goes on.
fn asks() -> Retrieve {
    Retrieve {
        storage: 0,
        wants: Wants::Any,
        by_itself: false,
        gives_stored: false,
        max_finished: None,
    }
}

fn store() -> Kind {
    step(Step::Store { storage: 0 })
}

/// So many entities at these seconds, all at once.
fn at(seconds: f64, count: u32) -> Kind {
    Kind::Source(Source {
        every: fixed(seconds),
        at_a_time: Sampler::Constant(f64::from(count)),
        rush_share: 0.0,
        start_after: 0.0,
        stop_after: Some(count),
        of: None,
        schedule: None,
        list: None,
    })
}

/// Adds the Storage as the last block, and a pool of its places. Steps that
/// belong to number 0 belong to it.
pub(super) fn with_storage(mut program: Program, mut storage: Storage) -> Program {
    let at = program.blocks.len() as u32;
    storage.pool = program.pools.len() as u32;
    for block in &mut program.blocks {
        if let Kind::Step {
            step: Step::Store { storage } | Step::Retrieve(Retrieve { storage, .. }),
            ..
        } = &mut block.kind
            && *storage == 0
        {
            *storage = at;
        }
    }
    program.pools.push(Pool {
        id: format!("b{at}"),
        size: storage.places(),
        workers: false,
        schedule: None,
    });
    program.blocks.push(Block {
        id: format!("b{at}"),
        kind: Kind::Storage(storage),
        exits: vec![],
        route: Route::default(),
        logic: None,
    });
    program
}

const LINES: [What; 3] = [What::Stored, What::TakenOut, What::Leaves];

/// One puts away what comes at 10 and at 20 s, and what comes at 40 s asks for
/// the oldest one. By hand, with the first two places 1 and 3 m from the front:
/// - 10 to 15: picks up 1. To 16: goes there. To 21: puts it down.
/// - 21 to 22: goes back. To 27: picks up 2. To 30: goes there. To 35: puts it
///   down.
/// - 40 to 42: goes from the second to the first place. To 47: picks up 1. To
///   48: goes back. To 53: puts it down.
#[test]
fn one_machine_by_hand() {
    let mut orders = source(fixed(10.0));
    if let Kind::Source(source) = &mut orders {
        source.stop_after = Some(2);
    }
    let kinds = vec![
        orders,
        store(),
        at(40.0, 1),
        step(Step::Retrieve(asks())),
        Kind::Sink,
    ];
    let links = [(0, 1, 0.0), (2, 3, 0.0), (3, 4, 0.0)];
    let program = with_storage(program(100.0, kinds, &links), rack());
    assert_eq!(
        told(program.clone(), &LINES),
        [
            (21.0, What::Stored, 1),
            (35.0, What::Stored, 2),
            (47.0, What::TakenOut, 1),
            (53.0, What::Leaves, 3),
        ]
    );
    let report = run(program).report();
    // It asked at 40 s and leaves at 53. What it got is a part of it now.
    assert_eq!(report.time_in_system.mean(), Some(13.0));
    assert_eq!((report.created, report.used, report.inside), (3, 1, 1));
    // Until they were picked up, at 15 and 27 s, and until it was there.
    assert_eq!(report.blocks[1].waiting_time.mean(), Some(6.0));
    assert_eq!(report.blocks[3].waiting_time.mean(), Some(13.0));
    let storage = report.blocks[5].storage.unwrap();
    assert_eq!((storage.stored, storage.taken), (2, 1));
    assert_eq!(storage.stays.mean(), Some(47.0 - 21.0));
    assert_eq!(storage.waited.mean(), Some((0.0 + 2.0 + 2.0) / 3.0));
    // Idle, without a load, picking up and putting down, with a load.
    assert_eq!(storage.shares, Some([0.62, 0.03, 0.3, 0.05]));
    // The first place from 10 to 47 s, the second from 21 s on.
    assert_eq!(storage.used, ((37.0 + 79.0) / 100.0, 2));
    assert_eq!(report.pools[0].in_use, storage.used.0);
}

/// Where each entity goes, with the numbers of the places.
fn places(storage: Storage, count: u32) -> Vec<u32> {
    let kinds = vec![at(1.0, count), store()];
    let mut s = Simulation::watched(
        with_storage(program(10_000.0, kinds, &[(0, 1, 0.0)]), storage),
        KEY,
    );
    s.run_to_end().unwrap();
    let mut found = Vec::new();
    s.seen(usize::MAX, |it| {
        if it.element == 2 {
            found.push((it.slot, it.index));
        }
    });
    found.sort_unstable();
    found.into_iter().map(|(_, place)| place).collect()
}

/// In the order of the time from the front: 1, 3, 5, then 6 s for all of the
/// upper level up to 5 m, and 7 s for the two at the far end.
#[test]
fn the_nearest_place_is_the_fastest_to_reach() {
    assert_eq!(places(rack(), 8), [0, 1, 2, 4, 5, 6, 3, 7]);
    // Those that do not fit wait in front.
    assert_eq!(places(rack(), 20).len(), 8);
    // A truck lifts only where it stands: 1, 3, 5, 7, and 6 s more above.
    let mut truck = rack();
    machines(&mut truck).lifts_while_moving = false;
    assert_eq!(places(truck, 8), [0, 1, 2, 3, 4, 5, 6, 7]);
    // On two sides, places that face each other are as near.
    let both = Storage { sides: 2, ..rack() };
    assert_eq!(places(both, 5), [0, 1, 2, 3, 4]);
}

#[test]
fn trucks_lower_their_load_before_they_drive() {
    let mut truck = rack();
    machines(&mut truck).lifts_while_moving = false;
    // From 3 m above the floor in the first bay to the same height in the third.
    assert_eq!(truck.travel(4, 6), 6.0 + 4.0 + 6.0);
    assert_eq!(rack().travel(4, 6), 4.0);
    // Straight up and down in front of one bay.
    assert_eq!(truck.travel(0, 4), 6.0);
    assert_eq!(truck.travel(Storage::FRONT, 0), 1.0);
}

/// Any place is as likely as any other.
#[test]
fn random_places_are_spread_evenly() {
    let mut storage = Storage {
        put: PutAt::Random,
        ..rack()
    };
    machines(&mut storage).handling = fixed(0.0);
    let mut counts = [0; 8];
    for seed in 0..800 {
        let kinds = vec![at(1.0, 1), store()];
        let program = with_storage(program(100.0, kinds, &[(0, 1, 0.0)]), storage);
        let mut s = Simulation::watched(
            program,
            RunKey {
                seed,
                replication: 0,
            },
        );
        s.run_to_end().unwrap();
        s.seen(usize::MAX, |it| counts[it.index as usize] += 1);
    }
    // 100 each, with a standard deviation of 9.4.
    assert!(
        counts.iter().all(|&n| (60..=140).contains(&n)),
        "{counts:?}"
    );
}

/// Four are there from the start. Which ones go out first?
fn taken(take: TakeFirst) -> Vec<u64> {
    let storage = Storage { take, ..rack() };
    // Two more come in, to the fifth and sixth place, before three are asked for.
    let kinds = vec![
        at(1.0, 2),
        store(),
        at(100.0, 3),
        step(Step::Retrieve(asks())),
        Kind::Sink,
    ];
    let links = [(0, 1, 0.0), (2, 3, 0.0), (3, 4, 0.0)];
    let program = with_storage(
        program(1000.0, kinds, &links),
        Storage {
            stock: 4,
            ..storage
        },
    );
    let lines = told(program, &[What::TakenOut]);
    lines.into_iter().map(|(_, _, number)| number).collect()
}

#[test]
fn the_right_one_goes_out() {
    assert_eq!(taken(TakeFirst::Oldest), [1, 2, 3]);
    assert_eq!(taken(TakeFirst::Newest), [6, 5, 4]);
    assert_eq!(taken(TakeFirst::Nearest), [1, 2, 3]);
}

/// What the machine does with two to put away and two to fetch, all at 10 s.
/// Those to put away come first.
fn jobs(next: NextJob) -> Vec<What> {
    let mut storage = Storage { stock: 2, ..rack() };
    machines(&mut storage).next = next;
    let kinds = vec![
        at(10.0, 2),
        store(),
        at(10.0, 2),
        step(Step::Retrieve(asks())),
        Kind::Sink,
    ];
    let links = [(0, 1, 0.0), (2, 3, 0.0), (3, 4, 0.0)];
    let program = with_storage(program(1000.0, kinds, &links), storage);
    let lines = told(program, &[What::Stored, What::TakenOut]);
    let later = lines.into_iter().filter(|line| line.0 > 0.0);
    later.map(|(_, what, _)| what).collect()
}

#[test]
fn a_machine_does_the_right_job_next() {
    let (put, fetch) = (What::Stored, What::TakenOut);
    assert_eq!(jobs(NextJob::Oldest), [put, put, fetch, fetch]);
    // At the moment when the first one came, there was nothing to fetch yet.
    assert_eq!(jobs(NextJob::FetchFirst), [put, fetch, fetch, put]);
    assert_eq!(jobs(NextJob::TakeTurns), [put, fetch, put, fetch]);
}

/// The second machine stands in front, so it is nearer to what comes in.
#[test]
fn the_nearest_machine_goes() {
    let mut storage = rack();
    machines(&mut storage).count = 2;
    let kinds = vec![at(10.0, 1), at(50.0, 1), store()];
    let links = [(0, 2, 0.0), (1, 2, 0.0)];
    let mut s = Simulation::watched(with_storage(program(52.0, kinds, &links), storage), KEY);
    s.run_to_end().unwrap();
    let busy: Vec<_> = (s.machines()).map(|it| it.phase != Phase::Idle).collect();
    assert_eq!(busy, [false, true]);
}

/// Types take turns in the stock at the start: 0, 1, 0, 1.
fn with_two_types(mut program: Program) -> Program {
    for id in ["t0", "t1"] {
        program.types.push(EntityType {
            id: id.to_owned(),
            values: vec![],
            start: None,
        });
    }
    program
}

fn of_type(seconds: f64, count: u32, of: u32) -> Kind {
    let Kind::Source(source) = at(seconds, count) else {
        unreachable!()
    };
    Kind::Source(Source {
        of: Some(of),
        ..source
    })
}

/// Three of the first type ask at 10 s, but only two are there. One of the
/// second type asks at 11 s and does not wait for them. The third gets what
/// comes at 200 s.
#[test]
fn nobody_waits_for_another_type() {
    let retrieve = Retrieve {
        wants: Wants::SameType,
        ..asks()
    };
    let kinds = vec![
        of_type(10.0, 3, 0),
        of_type(11.0, 1, 1),
        step(Step::Retrieve(retrieve)),
        Kind::Sink,
        of_type(200.0, 1, 0),
        store(),
    ];
    let links = [(0, 2, 0.0), (1, 2, 0.0), (2, 3, 0.0), (4, 5, 0.0)];
    let storage = Storage { stock: 4, ..rack() };
    let program = with_storage(with_two_types(program(1000.0, kinds, &links)), storage);
    let taken = told(program.clone(), &[What::TakenOut, What::Leaves]);
    let numbers = |what| -> Vec<u64> {
        let lines = taken.iter().filter(|line| line.1 == what);
        lines.map(|line| line.2).collect()
    };
    // 1 to 4 were there, 5 to 7 are the first type and 8 is the second.
    assert_eq!(numbers(What::TakenOut), [1, 3, 2, 9]);
    assert_eq!(numbers(What::Leaves), [5, 6, 8, 7]);
    let report = run(program).report();
    assert_eq!(report.types[0].created, 2 + 3 + 1);
}

#[test]
fn a_certain_type_goes_out() {
    let retrieve = Retrieve {
        wants: Wants::Type(1),
        by_itself: true,
        max_finished: Some(1),
        ..asks()
    };
    let kinds = vec![step(Step::Retrieve(retrieve)), Kind::Sink];
    let storage = Storage { stock: 6, ..rack() };
    let program = with_storage(
        with_two_types(program(1000.0, kinds, &[(0, 1, 0.0)])),
        storage,
    );
    let taken = told(program, &[What::Leaves]);
    let numbers: Vec<_> = taken.into_iter().map(|line| line.2).collect();
    assert_eq!(numbers, [2, 4, 6]);
}

/// The worker behind it needs 100 s for each. One is with the worker, one waits
/// in front, and two are ready: the others stay where they are.
#[test]
fn it_fetches_by_itself_as_long_as_there_is_space() {
    let retrieve = Retrieve {
        by_itself: true,
        max_finished: Some(2),
        ..asks()
    };
    let kinds = vec![
        step(Step::Retrieve(retrieve)),
        service(Some(1), Workers::Own(1), fixed(100.0), None),
        Kind::Sink,
    ];
    let links = [(0, 1, 0.0), (1, 2, 0.0)];
    let program = with_storage(program(99.0, kinds, &links), Storage { stock: 8, ..rack() });
    let s = run(program);
    assert_eq!(s.blocks[3].storage.as_ref().unwrap().inside(), 4);
    assert_eq!(s.blocks[0].finished.len(), 2);
    let report = s.report();
    assert_eq!(report.blocks[0].entered, 4);
    assert_eq!(report.blocks[3].storage.unwrap().taken, 4);
}

/// The one that was stored goes on, and the one that asked is used up.
#[test]
fn what_was_stored_can_go_on() {
    let retrieve = Retrieve {
        gives_stored: true,
        ..asks()
    };
    let kinds = vec![at(10.0, 1), step(Step::Retrieve(retrieve)), Kind::Sink];
    let links = [(0, 1, 0.0), (1, 2, 0.0)];
    let program = with_storage(
        program(100.0, kinds, &links),
        Storage { stock: 1, ..rack() },
    );
    // 1 m there, 5 s, 1 m back and 5 s.
    let lines = told(program.clone(), &[What::Leaves, What::UsedUp]);
    assert_eq!(lines, [(22.0, What::UsedUp, 2), (22.0, What::Leaves, 1)]);
    // It was there since 0 s.
    assert_eq!(run(program).report().time_in_system.mean(), Some(22.0));
}

/// Nothing takes time. Two ask at 10 s for the only one, and the second gets
/// what comes at 30 s. A third gives up after 5 s.
#[test]
fn without_machines_only_the_stock_counts() {
    let storage = Storage {
        machines: None,
        stock: 1,
        ..rack()
    };
    let impatient = Kind::Step {
        waiting: impatient(fixed(5.0), None),
        step: Step::Retrieve(asks()),
    };
    let kinds = vec![
        at(10.0, 2),
        step(Step::Retrieve(asks())),
        Kind::Sink,
        at(30.0, 1),
        store(),
        at(12.0, 1),
        impatient,
    ];
    let links = [
        (0, 1, 0.0),
        (1, 2, 0.0),
        (3, 4, 0.0),
        (5, 6, 0.0),
        (6, 2, 0.0),
    ];
    let program = with_storage(program(100.0, kinds, &links), storage);
    let lines = told(program.clone(), &[What::Leaves, What::GivesUp]);
    assert_eq!(
        lines,
        [
            (10.0, What::Leaves, 2),
            (17.0, What::GivesUp, 4),
            (30.0, What::Leaves, 3),
        ]
    );
    let report = run(program).report();
    assert_eq!((report.lost, report.inside), (1, 0));
    let storage = report.blocks[7].storage.unwrap();
    assert_eq!(
        (storage.stored, storage.taken, storage.shares),
        (1, 2, None)
    );
}

/// Both wait for what comes every 100 s.
#[test]
fn two_that_wait_take_turns() {
    let mut every = source(fixed(100.0));
    if let Kind::Source(source) = &mut every {
        source.stop_after = Some(4);
    }
    let kinds = vec![
        at(1.0, 5),
        step(Step::Retrieve(asks())),
        at(2.0, 5),
        step(Step::Retrieve(asks())),
        Kind::Sink,
        every,
        store(),
    ];
    let links = [
        (0, 1, 0.0),
        (2, 3, 0.0),
        (1, 4, 0.0),
        (3, 4, 0.0),
        (5, 6, 0.0),
    ];
    let lines = told(
        with_storage(program(1000.0, kinds, &links), rack()),
        &[What::Leaves],
    );
    let numbers: Vec<_> = lines.into_iter().map(|line| line.2).collect();
    // 1 to 5 ask at the first, 6 to 10 at the second.
    assert_eq!(numbers, [1, 6, 2, 7]);
}

/// Nobody can put anything into a full Storage until a place is free. The one
/// that waits in front takes the place of the first that is fetched.
#[test]
fn a_full_storage_takes_nobody() {
    let storage = Storage { stock: 8, ..rack() };
    let mut waits = store();
    if let Kind::Step { waiting, .. } = &mut waits {
        waiting.limit = Some(1);
    }
    let kinds = vec![
        at(10.0, 3),
        queue(None),
        waits,
        at(50.0, 1),
        step(Step::Retrieve(asks())),
        Kind::Sink,
    ];
    let links = [(0, 1, 0.0), (1, 2, 0.0), (3, 4, 0.0), (4, 5, 0.0)];
    let program = with_storage(program(200.0, kinds, &links), storage);
    let mut s = Simulation::new(program, KEY);
    s.run_until(duration(49.0)).unwrap();
    assert_eq!(
        (s.blocks[1].waiting.len(), s.blocks[2].waiting.len()),
        (2, 1)
    );
    s.run_to_end().unwrap();
    assert_eq!(
        (s.blocks[1].waiting.len(), s.blocks[2].waiting.len()),
        (1, 1)
    );
    let report = s.report();
    let storage = report.blocks[6].storage.unwrap();
    assert_eq!((storage.stored, storage.taken, storage.used.1), (1, 1, 8));
}

/// The formulas of Bozer and White (1984) for a crane in front of a rack where
/// every place is as likely as any other. Times are in units of the longer way,
/// and `b` is the shorter way as a share of it. A trip to one place and back
/// takes 1 + b²/3, and to one place, from there to another and back
/// 4/3 + b²/2 - b³/30.
#[test]
fn trips_take_as_long_as_the_theory_says() {
    // 100 s along the rack, and `b` times that to the top.
    let rack_of = |b: f64, across: u32, levels: u32| Storage {
        bays: across,
        levels,
        width: 100.0 / f64::from(across),
        height: 50.0 * b / f64::from(levels),
        ..rack()
    };
    for b in [1.0, 0.5] {
        let storage = rack_of(b, 40, 40);
        let all = 0..storage.places();
        let count = f64::from(storage.places());
        let there: f64 = (all.clone())
            .map(|place| storage.travel(Storage::FRONT, place))
            .sum();
        let between: f64 = (all.clone())
            .flat_map(|a| all.clone().map(move |c| storage.travel(a, c)))
            .sum();
        let single = 2.0 * there / count / 100.0;
        let both = single + between / count / count / 100.0;
        let theory = (
            1.0 + b * b / 3.0,
            4.0 / 3.0 + b * b / 2.0 - b * b * b / 30.0,
        );
        // Places are not points, so it is a little less exact.
        assert!(
            (single / theory.0 - 1.0).abs() < 0.02,
            "{single} {theory:?}"
        );
        assert!((both / theory.1 - 1.0).abs() < 0.02, "{both} {theory:?}");
    }

    // The same with a machine that always has something to put away and to
    // fetch: how many trips are there in a million seconds?
    let mut storage = Storage {
        put: PutAt::Random,
        stock: 800,
        ..rack_of(1.0, 40, 40)
    };
    machines(&mut storage).next = NextJob::TakeTurns;
    let mut waits = store();
    if let Kind::Step { waiting, .. } = &mut waits {
        waiting.limit = Some(3);
    }
    let retrieve = Retrieve {
        by_itself: true,
        max_finished: Some(3),
        ..asks()
    };
    let kinds = vec![
        source(fixed(10.0)),
        waits,
        step(Step::Retrieve(retrieve)),
        Kind::Sink,
    ];
    let links = [(0, 1, 0.0), (2, 3, 0.0)];
    let program = with_storage(program(100_000.0, kinds, &links), storage);
    let trips = (0..20).map(|replication| {
        let key = RunKey {
            seed: 42,
            replication,
        };
        let mut s = Simulation::new(program.clone(), key);
        s.run_to_end().unwrap();
        let storage = s.report().blocks[4].storage.unwrap();
        // One of each, with four times 5 s to pick up and put down.
        100_000.0 / storage.taken as f64 - 20.0
    });
    let found = confidence_interval(&trips.collect(), 0.99).unwrap();
    // As exact as the sum over all places above.
    let theory = 100.0 * (4.0 / 3.0 + 0.5 - 1.0 / 30.0);
    assert!(
        found.low() < theory * 1.005 && found.high() > theory * 0.985,
        "{found:?} {theory}"
    );
}

/// All four come at 10 s, and one is put away at a time, in 11 s or more. The
/// rush order goes first, and the others leave after 15 s.
#[test]
fn the_line_of_a_store_decides_who_is_next() {
    let mut orders = [at(10.0, 3), at(10.0, 1)];
    if let Kind::Source(source) = &mut orders[1] {
        source.rush_share = 1.0;
    }
    let store = Kind::Step {
        waiting: Waiting {
            order: Order::RushFirst,
            ..impatient(fixed(15.0), None)
        },
        step: Step::Store { storage: 0 },
    };
    let [normal, rush] = orders;
    let kinds = vec![normal, rush, store];
    let links = [(0, 2, 0.0), (1, 2, 0.0)];
    let program = with_storage(program(100.0, kinds, &links), rack());
    let lines = told(program, &[What::Stored, What::GivesUp]);
    // The machine sets out for the first one before the rush order comes.
    assert_eq!(
        lines,
        [
            (21.0, What::Stored, 1),
            (25.0, What::GivesUp, 2),
            (25.0, What::GivesUp, 3),
            // Back at 22, picked up at 27, there at 30.
            (35.0, What::Stored, 4),
        ]
    );
}

/// They ask for the first type at 10 and 12 s, and wait for 20 s at most. So the
/// second gets what comes at 31 s.
#[test]
fn who_gives_up_asks_for_nothing() {
    let retrieve = Kind::Step {
        waiting: Waiting {
            order: Order::RushFirst,
            ..impatient(fixed(20.0), None)
        },
        step: Step::Retrieve(Retrieve {
            wants: Wants::SameType,
            ..asks()
        }),
    };
    let arrives = |seconds| of_type(seconds, 1, 0);
    let kinds = vec![
        arrives(10.0),
        arrives(12.0),
        retrieve,
        Kind::Sink,
        arrives(31.0),
        store(),
    ];
    let links = [(0, 2, 0.0), (1, 2, 0.0), (2, 3, 0.0), (4, 5, 0.0)];
    let storage = Storage {
        machines: None,
        ..rack()
    };
    let program = with_storage(with_two_types(program(100.0, kinds, &links)), storage);
    assert_eq!(
        told(program, &[What::GivesUp, What::Leaves]),
        [(30.0, What::GivesUp, 1), (31.0, What::Leaves, 2)]
    );
}
