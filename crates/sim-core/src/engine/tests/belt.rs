//! Conveyors: when entities get on, close up and get off.

use super::*;
use crate::program::Belt;

/// Room for 3, and 2 s for each to move by its own room.
fn belt(closes_up: bool) -> Belt {
    Belt {
        pitch: duration(2.0),
        places: 3,
        closes_up,
    }
}

/// Orders wait in b1, take the belt l1 and are packed in b2.
fn packing(every: f64, pack: f64, belt: Belt) -> Program {
    let kinds = vec![
        source(fixed(every)),
        queue(None),
        service(None, Workers::Own(1), fixed(pack), None),
        Kind::Sink,
    ];
    let links = [(0, 1, 0.0), (1, 2, 4.0), (2, 3, 0.0)];
    let mut program = program(100.0, kinds, &links);
    program.links[1].belt = Some(belt);
    program
}

/// When each entity gets on and off.
fn times(program: Program, count: usize) -> (Vec<f64>, Vec<f64>) {
    let mut s = Simulation::watched(program, KEY);
    let (mut on, mut off) = (Vec::new(), Vec::new());
    let mut before = BTreeSet::new();
    while s.step().unwrap() && off.len() < count {
        let mut now = BTreeSet::new();
        s.riders(1, |_, entity, _, _, _| {
            now.insert(entity);
        });
        let at = s.now().as_seconds();
        on.extend(now.difference(&before).map(|_| at));
        off.extend(before.difference(&now).map(|_| at));
        before = now;
    }
    on.truncate(count);
    (on, off)
}

/// An order every 3 s, and 10 s to pack one. The way takes 4 s.
///
/// The first gets off at 7 s, and packing is busy until 17, 27 and 37 s. The
/// second is at the end at 10 s, the third gets on at 9 s and closes up until 11,
/// and the fourth finds room for itself at 12 s. Then the belt is full. The fifth
/// waits until the others have moved on, 2 s after one has left.
#[test]
fn entities_close_up_by_hand() {
    let (on, off) = times(packing(3.0, 10.0, belt(true)), 4);
    assert_eq!(on, [3.0, 6.0, 9.0, 12.0]);
    assert_eq!(off, [7.0, 17.0, 27.0, 37.0]);
    let (on, _) = times(packing(3.0, 10.0, belt(true)), 6);
    assert_eq!(on[4..], [19.0, 29.0]);
}

/// The same, but the belt stops at 10 s with the second at its end. It has moved
/// the third by 1 s then, so the fourth gets on 1 s after it goes on at 17 s. The
/// third comes to the end at 20 s, when the belt has gone on for 3 s.
#[test]
fn a_belt_stops_as_a_whole_by_hand() {
    let (on, off) = times(packing(3.0, 10.0, belt(false)), 6);
    assert_eq!(on, [3.0, 6.0, 9.0, 18.0, 20.0, 29.0]);
    assert_eq!(off[..4], [7.0, 17.0, 27.0, 37.0]);
}

/// Full, the belt holds as many as have room, and no more.
#[test]
fn a_full_belt() {
    for closes_up in [true, false] {
        let mut s = run(packing(1.0, 1e6, belt(closes_up)));
        let report = s.report();
        // The first is being packed.
        assert_eq!(report.belts[0].riding.1, 3);
        assert_eq!(report.blocks[1].left, 4);
        assert_eq!(s.links[1].moving.value(), 3);
        // The second comes to the end at 1 + 2 + 4 s.
        assert_eq!(report.belts[0].blocked, 0.93);
        s.restart_statistics();
        assert_eq!(s.report().belts[0].trips, 0);
    }
}

/// Nobody is in the way: one gets on every 2 s, also where the belt is shorter
/// than the room of three.
#[test]
fn a_belt_moves_as_many_as_fit_behind_each_other() {
    for (travel, places) in [(4.0, 3), (4.5, 3), (0.0, 1), (0.5, 1)] {
        let mut program = packing(0.5, 0.0, belt(true));
        program.links[1].travel = duration(travel);
        program.links[1].belt = Some(Belt {
            places,
            ..belt(true)
        });
        let report = run(program).report();
        // From 0.5 to 98.5 s.
        assert_eq!(report.belts[0].trips, 50, "{travel}");
    }
}

/// A door between a belt and a block changes nothing, whoever comes through it.
#[test]
fn entities_wait_in_front_of_a_door() {
    for alone in [true, false] {
        let mut plain = packing(3.0, 10.0, belt(true));
        // Others come over a link, in turn with those from the belt.
        let other = plain.blocks.len() as u32;
        if !alone {
            plain.blocks.push(Block {
                id: "other".to_owned(),
                kind: source(fixed(25.0)),
                exits: vec![3],
                ..plain.blocks[0].clone()
            });
            plain.links.push(Link {
                id: "l3".to_owned(),
                from: other,
                ..plain.links[0].clone()
            });
            plain.links[3].to = 2;
        }
        let mut with_door = plain.clone();
        let door = with_door.blocks.len() as u32;
        with_door.links[1].to = door;
        with_door.links.push(Link {
            id: "inner".to_owned(),
            from: door,
            to: 2,
            ..plain.links[2].clone()
        });
        with_door.blocks.push(Block {
            id: "door".to_owned(),
            kind: Kind::PassThrough,
            exits: vec![with_door.links.len() as u32 - 1],
            ..plain.blocks[3].clone()
        });
        assert_eq!(times(plain.clone(), 8), times(with_door.clone(), 8));
        let (plain, with_door) = (run(plain).report(), run(with_door).report());
        assert_eq!(plain.belts, with_door.belts);
        assert_eq!(plain.blocks[2].entered, with_door.blocks[2].entered);
        assert_eq!(with_door.blocks[2].waiting.1, u32::from(!alone));
    }
}

/// Two belts meet at a Select in front of a third one. They take turns, and what
/// has no room stays on the belts.
#[test]
fn belts_merge_in_turn() {
    let select = Kind::Step {
        waiting: Waiting::default(),
        step: Step::Select(Choice::Route),
    };
    let kinds = vec![
        source(fixed(1.0)),
        source(fixed(1.0)),
        select,
        Kind::Sink,
        Kind::Sink,
    ];
    let links = [(0, 2, 4.0), (1, 2, 4.0), (2, 3, 4.0)];
    let mut program = program(1000.0, kinds, &links);
    for link in &mut program.links {
        link.belt = Some(belt(true));
    }
    let mut s = Simulation::watched(program, KEY);
    s.run_to_end().unwrap();
    let report = s.report();
    let [a, b, both] = [0, 1, 2].map(|i| report.belts[i].trips);
    assert!((495..=500).contains(&both), "{both}");
    assert!(a.abs_diff(b) <= 1, "{a} and {b}");
    assert_eq!(report.blocks[2].waiting.1, 1);
    // The two stand most of the time, and the third never does.
    assert!(
        report.belts[0].blocked > 0.45,
        "{}",
        report.belts[0].blocked
    );
    assert_eq!(report.belts[2].blocked, 0.0);
}

/// The belts behind a Select count as lines.
#[test]
fn the_shortest_line_counts_those_on_a_belt() {
    let kinds = vec![
        source(fixed(3.0)),
        service(None, Workers::Own(1), fixed(1e6), None),
        service(None, Workers::Own(1), fixed(1e6), None),
    ];
    let links = [(0, 1, 40.0), (0, 2, 40.0)];
    let mut program = program(31.0, kinds, &links);
    for link in &mut program.links {
        link.belt = Some(Belt {
            places: 20,
            ..belt(true)
        });
    }
    let report = run(program).report();
    assert_eq!([report.belts[0].trips, report.belts[1].trips], [5, 5]);
}

/// The same day worked out in steps of 1 ns: everybody moves by one, unless
/// whoever is ahead is in the way. One that has left moves on as well, until it
/// is out of the way.
fn in_small_steps(
    arrivals: &[u64],
    works: &[u64],
    (pitch, length, closes_up): (i64, i64, bool),
) -> Vec<u64> {
    let mut riders: VecDeque<i64> = VecDeque::new();
    let mut gone: Option<i64> = None;
    let (mut waiting, mut next, mut busy_until) = (0, 0, 0);
    let mut starts = Vec::new();
    for now in 0..100_000 {
        while arrivals.get(next).is_some_and(|&at| at <= now) {
            (next, waiting) = (next + 1, waiting + 1);
        }
        if riders.front() == Some(&length) && busy_until <= now {
            gone = riders.pop_front();
            starts.push(now);
            if starts.len() == works.len() {
                return starts;
            }
            busy_until = now + works[starts.len() - 1];
        }
        // An entity gets on with all of its room, so its front is at `pitch`.
        let last = riders.back().copied().or(gone);
        let has_room = (riders.len() as i64 + 1) * pitch <= length;
        if waiting > 0 && has_room && last.is_none_or(|last| last >= 2 * pitch) {
            riders.push_back(pitch);
            waiting -= 1;
        }
        // Whoever has just got on may be there already.
        if riders.front() == Some(&length) && busy_until <= now {
            gone = riders.pop_front();
            starts.push(now);
            if starts.len() == works.len() {
                return starts;
            }
            busy_until = now + works[starts.len() - 1];
        }
        let stands = !closes_up && riders.front() == Some(&length);
        gone = gone.map(|at| at + 1);
        let mut ahead = gone.unwrap_or(i64::MAX);
        for (i, rider) in riders.iter_mut().enumerate() {
            let limit = if i == 0 { length } else { i64::MAX };
            if !stands && *rider < limit && *rider < ahead - pitch {
                *rider += 1;
            }
            ahead = *rider;
        }
    }
    starts
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(400))]

    #[test]
    fn belts_are_the_same_in_small_steps(
        arrivals in 0..20_u32,
        work in 0..20_u32,
        pitch in 1..6_u64,
        length in 0..25_u64,
        closes_up in any::<bool>(),
        replication in 0..1000_u64,
    ) {
        let length = length.max(pitch);
        let up_to = |most: u32| Sampler::Uniform { min: 0.0, max: f64::from(most) * 1e-9 };
        let kinds = vec![
            source(Sampler::Uniform { min: 1e-9, max: f64::from(arrivals + 1) * 1e-9 }),
            queue(None),
            service(None, Workers::Own(1), up_to(work), None),
            Kind::Sink,
        ];
        let mut program = program(1.0, kinds, &[(0, 1, 0.0), (1, 2, 0.0), (2, 3, 0.0)]);
        program.length = SimTime(3000);
        program.links[1].travel = SimTime(length - pitch);
        program.links[1].belt = Some(Belt {
            pitch: SimTime(pitch),
            places: (length / pitch) as u32,
            closes_up,
        });
        let key = RunKey { seed: 1, replication };
        let mut s = Simulation::watched(program, key);
        s.run_to_end().unwrap();
        let mut lines: Vec<_> = s.log(usize::MAX).map(|(_, line)| *line).collect();
        lines.reverse();
        let of = |element, what| lines.iter().filter(move |l| l.element == element && l.what == what);
        let nanos = |seconds: f64| (seconds * 1e9).round() as u64;
        let arrivals: Vec<_> = of(1, What::Enters).map(|l| l.time.0).collect();
        let works: Vec<_> = of(2, What::WorkTime).map(|l| nanos(l.seconds)).collect();
        let starts: Vec<_> = of(2, What::Starts).map(|l| l.time.0).collect();
        prop_assert!(starts.len() > 20);
        let expected = in_small_steps(&arrivals, &works, (pitch as i64, length as i64, closes_up));
        prop_assert_eq!(starts, expected);
    }
}
