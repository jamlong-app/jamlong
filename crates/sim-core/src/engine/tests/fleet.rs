//! Vehicles: whom they fetch, how far they drive, and when they charge.

use super::*;
use crate::program::{Battery, Fleet, NextCall, Ride, Sends};

/// One vehicle at 2 m/s, on a line with its home at 0 m.
fn fleet(pool: u32, stops: &[f64]) -> Fleet {
    let far = stops
        .iter()
        .flat_map(|a| stops.iter().map(move |b| (a - b).abs()));
    Fleet {
        pool,
        speed: 2.0,
        load: fixed(3.0),
        unload: fixed(2.0),
        next: NextCall::Oldest,
        sends: Sends::Nearest,
        goes_home: false,
        battery: None,
        stops: stops.iter().map(|&x| (x, 0.0)).collect(),
        distances: far.collect(),
        ways: None,
    }
}

/// Adds the fleet as the last block, and a pool of its vehicles. `rides` are
/// `(link, pick up, put down)`.
fn with_fleet(mut program: Program, size: u32, fleet: Fleet, rides: &[(u32, u32, u32)]) -> Program {
    let at = program.blocks.len() as u32;
    for &(link, pick_up, put_down) in rides {
        program.links[link as usize].ride = Some(Ride {
            fleet: at,
            pick_up,
            put_down,
            on_paths: true,
        });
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
    program
}

/// These lines of the log: seconds, what, and the number of the entity.
pub(super) fn told(program: Program, wanted: &[What]) -> Vec<(f64, What, u64)> {
    let mut s = Simulation::watched(program, KEY);
    s.run_to_end().unwrap();
    let mut lines: Vec<_> = (s.log(usize::MAX))
        .filter(|(_, l)| wanted.contains(&l.what))
        .map(|(_, l)| (l.time.as_seconds(), l.what, l.number))
        .collect();
    lines.reverse();
    lines
}

const VEHICLE_LINES: [What; 3] = [What::Calls, What::Collected, What::Delivered];

/// An order at 10 and at 20 s. They wait at 10 m and go to 30 m, which takes 20 s.
/// The first: 5 s to get there, 3 to load, 20 to drive and 2 to unload. The
/// vehicle is then at 30 m, so it needs 10 s for the second.
#[test]
fn one_vehicle_by_hand() {
    let mut orders = source(fixed(10.0));
    if let Kind::Source(source) = &mut orders {
        source.stop_after = Some(2);
    }
    let kinds = vec![orders, queue(None), Kind::Sink];
    let program = program(100.0, kinds, &[(0, 1, 0.0), (1, 2, 20.0)]);
    let program = with_fleet(program, 1, fleet(0, &[0.0, 10.0, 30.0]), &[(1, 1, 2)]);
    assert_eq!(
        told(program.clone(), &VEHICLE_LINES),
        [
            (10.0, What::Calls, 1),
            (15.0, What::Collected, 1),
            (20.0, What::Calls, 2),
            (40.0, What::Delivered, 1),
            (50.0, What::Collected, 2),
            (75.0, What::Delivered, 2),
        ]
    );
    let report = run(program).report();
    // Between their arrival and when they were loaded: 8 and 33 s.
    assert_eq!(report.blocks[1].waiting_time.mean(), Some(20.5));
    let fleet = report.blocks[3].fleet.unwrap();
    assert_eq!(fleet.trips, 2);
    assert_eq!(fleet.waited.mean(), Some(17.5));
    assert_eq!(fleet.metres, (10.0 + 20.0, 20.0 + 20.0));
    // Idle, without a load, loading, with a load, charging.
    assert_eq!(fleet.shares, [0.35, 0.15, 0.1, 0.4, 0.0]);
    assert_eq!(fleet.held_up, None);
    assert_eq!(report.pools[0].in_use, 0.65);
}

/// An order for each of three places: the first at 10 s, the others while the
/// only vehicle is on its way.
fn three_calls(next: NextCall, rush: f64) -> Vec<(f64, What, u64)> {
    let order = |at: f64, rush_share: f64| {
        Kind::Source(Source {
            every: fixed(at),
            at_a_time: Sampler::Constant(1.0),
            rush_share,
            start_after: 0.0,
            stop_after: Some(1),
            of: None,
            schedule: None,
            list: None,
        })
    };
    let kinds = vec![
        order(10.0, 0.0),
        order(11.0, 0.0),
        order(12.0, 0.0),
        order(13.0, rush),
        Kind::Sink,
    ];
    let links = [(0, 4, 5.0), (1, 4, 50.0), (2, 4, 10.0), (3, 4, 50.0)];
    let mut fleet = fleet(0, &[0.0, 10.0, 100.0, 30.0]);
    fleet.next = next;
    // The first goes from 0 to 10 m, the second and fourth from 100 m and the
    // third from 30 m.
    let rides = [(0, 0, 1), (1, 2, 0), (2, 3, 1), (3, 2, 0)];
    told(
        with_fleet(program(500.0, kinds, &links), 1, fleet, &rides),
        &[What::Collected],
    )
}

#[test]
fn a_free_vehicle_takes_the_call_it_should() {
    let order = |next, rush| -> Vec<u64> {
        let lines = three_calls(next, rush);
        lines.into_iter().map(|(_, _, number)| number).collect()
    };
    assert_eq!(order(NextCall::Oldest, 1.0), [1, 2, 3, 4]);
    // It stands at 10 m after the first and the third, and then goes to 100 m.
    assert_eq!(order(NextCall::Nearest, 1.0), [1, 3, 2, 4]);
    assert_eq!(order(NextCall::RushFirst, 1.0), [1, 4, 2, 3]);
    assert_eq!(order(NextCall::RushFirst, 0.0), [1, 2, 3, 4]);
}

/// Two vehicles and three orders, each long after the one before. The first
/// goes from 0 to 100 m; the others are fetched at 90 m and go to 0 m.
#[test]
fn the_vehicle_that_should_goes() {
    let order = |at: f64| {
        Kind::Source(Source {
            every: fixed(at),
            at_a_time: Sampler::Constant(1.0),
            rush_share: 0.0,
            start_after: 0.0,
            stop_after: Some(1),
            of: None,
            schedule: None,
            list: None,
        })
    };
    let metres = |sends, goes_home| {
        let kinds = vec![order(10.0), order(200.0), order(400.0), Kind::Sink];
        let links = [(0, 3, 50.0), (1, 3, 45.0), (2, 3, 45.0)];
        let mut fleet = fleet(0, &[0.0, 100.0, 90.0]);
        (fleet.sends, fleet.goes_home) = (sends, goes_home);
        let rides = [(0, 0, 1), (1, 2, 0), (2, 2, 0)];
        let program = with_fleet(program(1000.0, kinds, &links), 2, fleet, &rides);
        run(program).report().blocks[4].fleet.unwrap().metres.0
    };
    // The first vehicle is at 100 m, so it comes from there, and then from 0 m.
    assert_eq!(metres(Sends::Nearest, false), 10.0 + 90.0);
    // The second one, from 0 m. Then the first has waited longest.
    assert_eq!(metres(Sends::LongestIdle, false), 90.0 + 10.0);
    assert_eq!(metres(Sends::LeastUsed, false), 90.0 + 10.0);
    // The first drives back 100 m, and every way starts at 0 m.
    assert_eq!(metres(Sends::Nearest, true), 100.0 + 90.0 + 90.0);
}

/// A battery for 40 s of driving, which takes 80 s to fill. It goes when less
/// than half is left.
#[test]
fn vehicles_charge_by_hand() {
    let kinds = vec![source(fixed(10.0)), queue(None), Kind::Sink];
    let program = program(500.0, kinds, &[(0, 1, 0.0), (1, 2, 20.0)]);
    let mut fleet = fleet(0, &[0.0, 10.0, 30.0]);
    fleet.battery = Some(Battery {
        lasts: duration(40.0),
        charge: 80.0,
        below: 0.5,
        chargers: Some(1),
    });
    let one = with_fleet(program.clone(), 1, fleet.clone(), &[(1, 1, 2)]);
    let mut s = Simulation::watched(one, KEY);
    s.run_to_end().unwrap();
    let mut charges: Vec<_> = (s.log(usize::MAX))
        .filter(|(_, l)| l.what == What::Charges)
        .map(|(_, l)| (l.time.as_seconds(), l.seconds))
        .collect();
    charges.reverse();
    // Delivered at 40 s after 25 s of driving, and 15 more to its home, where
    // nothing is left. Full at 135 s, and the same again: 30 s and 15 s.
    assert_eq!(
        charges,
        [(55.0, 80.0), (180.0, 80.0), (305.0, 80.0), (430.0, 80.0)]
    );

    // Both are empty at almost the same time, and there is one charger.
    let two = with_fleet(program, 2, fleet, &[(1, 1, 2)]);
    let lines = told(two, &[What::Charges]);
    let times: Vec<_> = lines.iter().map(|line| line.0).collect();
    assert_eq!(times[..2], [55.0, 135.0]);
}

/// A place at the other end is kept from the call on, so a full block is not
/// flooded, and the vehicles do not wait there.
#[test]
fn calls_wait_for_a_place() {
    let kinds = vec![
        source(fixed(1.0)),
        queue(None),
        service(Some(1), Workers::Own(1), fixed(50.0), None),
        Kind::Sink,
    ];
    let links = [(0, 1, 0.0), (1, 2, 5.0), (2, 3, 0.0)];
    let fleet = fleet(0, &[0.0, 10.0, 20.0]);
    let program = with_fleet(program(500.0, kinds, &links), 5, fleet, &[(1, 1, 2)]);
    let mut s = Simulation::new(program, KEY);
    while s.step().unwrap() {
        assert!(s.blocks[2].expected() <= 2, "one can start at once");
        assert!(s.blocks[1].leaving.len() <= 2);
        check(&s).unwrap();
    }
    // One every 50 s, with a new one ready in time.
    assert_eq!(s.report().left, 9);
}

/// Without any distance, loading is the only work: a line with three servers.
#[test]
fn vehicles_match_theory() {
    let (arrivals, mean) = (10.0, 24.0);
    let waits = (0..20).map(|replication| {
        let kinds = vec![
            source(Sampler::Exponential { mean: arrivals }),
            queue(None),
            Kind::Sink,
        ];
        let program = program(2e5, kinds, &[(0, 1, 0.0), (1, 2, 0.0)]);
        let mut fleet = fleet(0, &[0.0]);
        fleet.load = Sampler::Exponential { mean };
        fleet.unload = fixed(0.0);
        let program = with_fleet(program, 3, fleet, &[(1, 0, 0)]);
        let key = RunKey {
            seed: 5,
            replication,
        };
        let mut s = Simulation::new(program, key);
        s.run_until(duration(2e4)).unwrap();
        s.restart_statistics();
        s.run_to_end().unwrap();
        let fleet = s.report().blocks[3].fleet.unwrap();
        assert!((fleet.shares[Phase::Handling as usize] - 0.8).abs() < 0.03);
        fleet.waited.mean().unwrap()
    });
    let waits: Observations = waits.collect();
    let interval = confidence_interval(&waits, 0.99).unwrap();
    // Erlang C with a load of 2.4 on 3 servers.
    let load: f64 = mean / arrivals;
    let last = load * load * load / 6.0 / (1.0 - load / 3.0);
    let must_wait = last / (1.0 + load + load * load / 2.0 + last);
    let expected = must_wait * mean / (3.0 - load);
    assert!(
        (interval.mean - expected).abs() < interval.half_width,
        "{expected} is not in {interval:?}"
    );
}
