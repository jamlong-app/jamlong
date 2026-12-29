//! States of entities and the arrows between them.

use super::*;
use crate::program::{Arrow, Receiver, State, When, Words};

/// The attribute that all these entities have.
pub(super) const X: Field = Field::Attribute(0);

pub(super) fn flow(code: &[Op]) -> Flow {
    let mut code = code.to_vec();
    code.push(Op::End);
    Flow {
        steps: vec![1; code.len()],
        code,
        locals: 1,
        ..Flow::default()
    }
}

/// A formula leaves its result in the first helper value.
pub(super) fn formula(code: &[Op]) -> Flow {
    flow(&[code, &[Op::SetLocal(0)]].concat())
}

pub(super) fn arrow(to: u32, when: When) -> Arrow {
    Arrow {
        to,
        stays: false,
        when,
        test: None,
        back: false,
        steps: None,
    }
}

pub(super) fn after(to: u32, seconds: f64) -> Arrow {
    arrow(to, When::After(fixed(seconds)))
}

pub(super) fn hourly(to: u32, times: f64) -> Arrow {
    arrow(to, When::Chance(formula(&[Op::Number(times)])))
}

pub(super) fn on_message(to: u32, message: u32) -> Arrow {
    arrow(to, When::Message(message))
}

/// Goes when `x` is at least this much.
pub(super) fn from_x(to: u32, x: f64) -> Arrow {
    Arrow {
        test: Some(formula(&[
            Op::Read(X),
            Op::Number(x),
            Op::Binary(Binary::AtLeast),
        ])),
        ..arrow(to, When::Test)
    }
}

pub(super) fn state(inside: Option<u32>, start: Option<u32>, arrows: Vec<Arrow>) -> State {
    State {
        id: String::new(),
        of: 0,
        name: 0,
        inside,
        start,
        enter: None,
        leave: None,
        arrows,
    }
}

/// Writes a digit behind those that are in `x`.
fn digit(digit: u32) -> Option<Flow> {
    Some(flow(&[
        Op::Read(X),
        Op::Number(10.0),
        Op::Binary(Binary::Multiply),
        Op::Number(digit.into()),
        Op::Binary(Binary::Add),
        Op::Set(X),
    ]))
}

/// All entities are of one type, which begins in the first of these states. They
/// are called `s0`, `s1` and so on.
pub(super) fn with_states(mut program: Program, states: Vec<State>) -> Program {
    let names = (0..).zip(states);
    program.states = names
        .map(|(i, it)| State {
            id: format!("s{i}"),
            name: i,
            ..it
        })
        .collect();
    program.attributes = vec!["x".into()];
    program.types = vec![EntityType {
        id: "t".into(),
        values: vec![fixed(0.0)],
        start: Some(0),
    }];
    program.words = Words {
        fields: vec!["x".into()],
        types: vec!["T".into()],
        states: (0..program.states.len()).map(|i| format!("S{i}")).collect(),
        messages: vec!["one".into(), "two".into()],
        functions: vec![],
    };
    for block in &mut program.blocks {
        if let Kind::Source(source) = &mut block.kind {
            source.of = Some(0);
        }
    }
    program
}

fn some(count: u32, every: Sampler) -> Kind {
    Kind::Source(Source {
        every,
        at_a_time: count,
        rush_share: 0.0,
        start_after: 0.0,
        stop_after: Some(count),
        of: None,
        schedule: None,
    })
}

/// This many come after a second, and stay in a line for good.
fn waiting(count: u32, seconds: f64, states: Vec<State>) -> Program {
    let kinds = vec![some(count, fixed(1.0)), queue(None)];
    with_states(program(seconds, kinds, &[(0, 1, 0.0)]), states)
}

pub(super) fn on_hook(program: &mut Program, block: usize, hook: Hook, code: &[Op]) {
    let mut flow = flow(code);
    flow.starts[hook as usize] = Some(0);
    program.blocks[block].logic = Some(program::Logic::Flow(flow));
}

fn x_of_first(simulation: &Simulation) -> f64 {
    simulation.entities.value(0, 0)
}

/// One order every 10 s, 25 s of work, one worker. They spoil after 40 s. They
/// leave after 25, 40, 55 and 70 s, and the second one spoils at the very moment
/// at which it leaves, because that was planned before its work began.
#[test]
fn spoils_by_hand() {
    let kinds = vec![
        source(fixed(10.0)),
        service(None, Workers::Own(1), fixed(25.0), None),
        Kind::Sink,
    ];
    let line = program(115.0, kinds, &[(0, 1, 0.0), (1, 2, 0.0)]);
    let states = vec![
        state(None, None, vec![after(1, 40.0)]),
        state(None, None, vec![]),
    ];
    let simulation = run(with_states(line, states));
    let report = simulation.report();
    assert_eq!((report.created, report.left), (11, 4));
    let [fresh, spoiled] = &report.states[..] else {
        panic!("there are two")
    };
    assert_eq!((fresh.id.as_str(), fresh.of.as_str()), ("s0", "t"));
    // The second to the seventh spoil at 60, 70, 80, 90, 100 and 110 s.
    assert_eq!((fresh.entered, spoiled.entered), (11, 6));
    assert_eq!(fresh.ended + spoiled.ended, report.left);
    assert_eq!(spoiled.ended, 3);
    // Three of them leave, at 60, 85 and 110 s, after 0, 15 and 30 s.
    assert_eq!(spoiled.time.mean(), Some(15.0));
    assert_eq!(fresh.time.count(), 7);
    let all = 15.0 + 30.0 + 25.0 + 15.0 + 5.0;
    assert!((spoiled.inside.0 - all / 115.0).abs() < 1e-12);
    // At 110 s, one spoils just before another one leaves.
    assert_eq!(spoiled.inside.1, 4);
}

/// Goes to and fro by chance, 6 and 2 times an hour. In the long run a quarter
/// of the time is in the first state.
#[test]
fn two_states_follow_theory() {
    let states = vec![
        state(None, None, vec![hourly(1, 6.0)]),
        state(None, None, vec![hourly(0, 2.0)]),
    ];
    let program = waiting(20, 200.0 * 3600.0, states);
    let shares: Observations = (0..20)
        .map(|replication| {
            let key = RunKey { replication, ..KEY };
            let mut simulation = Simulation::new(program.clone(), key);
            simulation.run_until(duration(3600.0)).unwrap();
            simulation.restart_statistics();
            simulation.run_to_end().unwrap();
            simulation.report().states[0].inside.0 / 20.0
        })
        .collect();
    let found = confidence_interval(&shares, 0.99).unwrap();
    assert!(found.contains(0.25), "{found:?}");
    assert!(found.half_width < 0.01, "{found:?}");
}

/// In a line with one worker, the time in the system is exponential with the
/// rate at which work ends, less the rate at which orders come.
#[test]
fn share_that_spoils_follows_theory() {
    let kinds = vec![
        source(Sampler::Exponential { mean: 10.0 }),
        service(
            None,
            Workers::Own(1),
            Sampler::Exponential { mean: 6.0 },
            None,
        ),
        Kind::Sink,
    ];
    let line = program(2e5, kinds, &[(0, 1, 0.0), (1, 2, 0.0)]);
    let states = vec![
        state(None, None, vec![after(1, 20.0)]),
        state(None, None, vec![]),
    ];
    let program = with_states(line, states);
    let shares: Observations = (0..20)
        .map(|replication| {
            let key = RunKey { replication, ..KEY };
            let mut simulation = Simulation::new(program.clone(), key);
            simulation.run_until(duration(1e4)).unwrap();
            simulation.restart_statistics();
            simulation.run_to_end().unwrap();
            let report = simulation.report();
            report.states[1].ended as f64 / report.left as f64
        })
        .collect();
    let found = confidence_interval(&shares, 0.99).unwrap();
    let theory = crate::math::exp(-(1.0 / 6.0 - 1.0 / 10.0) * 20.0);
    assert!(found.contains(theory), "{found:?} without {theory}");
    assert!(found.half_width < 0.01, "{found:?}");
}

/// The chance doubles after half an hour, because the logic of the first state
/// changes what the formula reads.
#[test]
fn chance_follows_what_it_reads() {
    let twice = [Op::Number(1.0), Op::Read(X), Op::Binary(Binary::Add)];
    let states = vec![
        state(None, Some(1), vec![arrow(3, When::Chance(formula(&twice)))]),
        state(Some(0), None, vec![after(2, 1800.0)]),
        State {
            enter: Some(flow(&[Op::Number(1.0), Op::Set(X)])),
            ..state(Some(0), None, vec![])
        },
        state(None, None, vec![]),
    ];
    let simulation = run(waiting(20_000, 1.0 + 3600.0, states));
    let left = simulation.live_states().next().unwrap();
    // One time an hour for half an hour, and two for another half.
    let theory = crate::math::exp(-1.5);
    let deviation = (theory * (1.0 - theory) / 20_000.0).sqrt();
    let share = f64::from(left) / 20_000.0;
    assert!((share - theory).abs() < 3.0 * deviation, "{share}");
}

/// Two states inside of one, and a third outside. Each writes a digit when an
/// entity comes and goes.
#[test]
fn leaves_from_the_inside_and_enters_from_the_outside() {
    let written = |state: State, enter, leave| State {
        enter: digit(enter),
        leave: digit(leave),
        ..state
    };
    let there = Arrow {
        steps: digit(9),
        ..after(3, 5.0)
    };
    let states = |back| {
        let home = Arrow {
            back,
            ..after(0, 5.0)
        };
        vec![
            written(state(None, Some(1), vec![there.clone()]), 1, 2),
            written(state(Some(0), None, vec![after(2, 1.0)]), 3, 4),
            written(state(Some(0), None, vec![]), 5, 6),
            written(state(None, None, vec![home]), 7, 8),
        ]
    };
    // From the first to the second at 2 s, out at 6 s, and back at 11 s.
    for (back, digits) in [(false, 13_456_297_813.0), (true, 13_456_297_815.0)] {
        let simulation = run(waiting(1, 11.5, states(back)));
        assert_eq!(x_of_first(&simulation), digits, "{back}");
    }
    // An arrow from the outer state to an inner one leaves both.
    let mut inwards = states(false);
    inwards[0].arrows = vec![after(2, 5.0)];
    let simulation = run(waiting(1, 6.5, inwards));
    assert_eq!(x_of_first(&simulation), 13_456_215.0);
}

#[test]
fn a_message_takes_the_innermost_arrow_that_may_go() {
    let never = Arrow {
        test: Some(formula(&[Op::Number(0.0)])),
        ..on_message(3, 0)
    };
    let states = vec![
        state(None, Some(1), vec![on_message(3, 0), on_message(4, 1)]),
        state(Some(0), None, vec![never, on_message(2, 0)]),
        state(Some(0), None, vec![]),
        state(None, None, vec![]),
        state(None, None, vec![]),
    ];
    let after_messages = |messages: &[u32]| {
        let mut program = waiting(1, 10.0, states.clone());
        let tell: Vec<_> = messages
            .iter()
            .map(|&it| Op::Message(it, Receiver::Itself))
            .collect();
        on_hook(&mut program, 1, Hook::Arrive, &tell);
        let simulation = run(program);
        let inside: Vec<_> = simulation.live_states().collect();
        inside
    };
    assert_eq!(after_messages(&[]), [1, 1, 0, 0, 0]);
    assert_eq!(after_messages(&[0]), [1, 0, 1, 0, 0]);
    // The inner state has no arrow for it any more, but the outer one does.
    assert_eq!(after_messages(&[0, 0]), [0, 0, 0, 1, 0]);
    assert_eq!(after_messages(&[1, 0]), [0, 0, 0, 0, 1]);
}

/// Without its test, an arrow waits for the same time again.
#[test]
fn tries_again_when_the_test_fails() {
    let mut check = after(1, 10.0);
    check.test = from_x(1, 1.0).test;
    let states = vec![
        state(None, Some(2), vec![check]),
        state(None, None, vec![]),
        // Sets `x` after 25 s.
        state(Some(0), None, vec![after(3, 25.0)]),
        State {
            enter: Some(flow(&[Op::Number(1.0), Op::Set(X)])),
            ..state(Some(0), None, vec![])
        },
    ];
    let simulation = run(waiting(1, 100.0, states));
    assert_eq!(simulation.report().states[0].time.mean(), Some(30.0));
}

#[test]
fn a_test_goes_as_soon_as_it_is_true() {
    let states = vec![
        state(None, None, vec![from_x(1, 5.0)]),
        state(None, None, vec![from_x(2, 5.0)]),
        state(None, None, vec![from_x(0, 6.0)]),
    ];
    for (x, inside) in [(4.0, [1, 0, 0]), (5.0, [0, 0, 1])] {
        let mut program = waiting(1, 10.0, states.clone());
        on_hook(&mut program, 1, Hook::Arrive, &[Op::Number(x), Op::Set(X)]);
        let simulation = run(program);
        assert!(simulation.live_states().eq(inside), "{x}");
    }
    // Now they lead round in a circle.
    let mut program = waiting(1, 10.0, states);
    on_hook(
        &mut program,
        1,
        Hook::Arrive,
        &[Op::Number(6.0), Op::Set(X)],
    );
    let error = Simulation::new(program, KEY).run_to_end().unwrap_err();
    assert_eq!(error.elements.len(), 1);
    assert!(error.elements[0].starts_with('s'), "{error:?}");
    assert!(error.message.contains("circle"), "{error}");
}

/// What becomes urgent while it waits goes to the front.
#[test]
fn a_state_can_change_the_line() {
    let hurry = |code: &[Op]| {
        let late = State {
            enter: Some(flow(code)),
            ..state(None, None, vec![])
        };
        // Only the third one is late.
        let mut third = after(1, 5.0);
        third.test = Some(formula(&[
            Op::Read(Field::Number),
            Op::Number(3.0),
            Op::Binary(Binary::Equal),
        ]));
        vec![state(None, None, vec![third]), late]
    };
    let cases = [
        (
            Order::RushFirst,
            vec![Op::Number(1.0), Op::Set(Field::Rush)],
        ),
        (Order::HighestFirst(0), vec![Op::Number(1.0), Op::Set(X)]),
        (Order::LowestFirst(0), vec![Op::Number(-1.0), Op::Set(X)]),
    ];
    for (order, code) in cases {
        let line = Kind::Queue(Waiting {
            order,
            ..Waiting::default()
        });
        let kinds = vec![some(4, fixed(1.0)), line];
        let program = with_states(program(10.0, kinds, &[(0, 1, 0.0)]), hurry(&code));
        let simulation = run(program);
        let numbers: Vec<_> = (simulation.blocks[1].waiting.iter())
            .map(|it| simulation.entities.slots[it as usize].number)
            .collect();
        assert_eq!(numbers, [3, 1, 2, 4], "{order:?}");
    }
}

/// A copy after 4 s goes on at 10 s, like the first one.
#[test]
fn a_copy_is_in_the_same_state() {
    let waiting = Waiting::default();
    let kinds = vec![
        some(1, fixed(1.0)),
        Kind::Delay {
            waiting,
            time: fixed(4.0),
            at_once: None,
        },
        Kind::Step {
            waiting,
            step: Step::Split { copies: 2 },
        },
        queue(None),
        queue(None),
    ];
    let links = [(0, 1, 0.0), (1, 2, 0.0), (2, 3, 0.0), (2, 4, 0.0)];
    let states = vec![
        state(None, None, vec![after(1, 2.0)]),
        state(None, None, vec![after(2, 7.0)]),
        state(None, None, vec![]),
    ];
    let mut simulation = Simulation::new(with_states(program(100.0, kinds, &links), states), KEY);
    simulation.run_until(duration(9.0)).unwrap();
    assert!(simulation.live_states().eq([0, 3, 0]));
    simulation.run_until(duration(10.5)).unwrap();
    assert!(simulation.live_states().eq([0, 0, 3]));
    let report = simulation.report();
    assert_eq!(report.states[0].entered, 1);
    assert_eq!(report.states[1].entered, 3);
}

/// Whoever has left the model takes no arrow. Nothing of it stays behind.
#[test]
fn nothing_happens_after_the_end() {
    let kinds = vec![source(fixed(1.0)), Kind::Sink];
    let line = program(1000.5, kinds, &[(0, 1, 0.0)]);
    let states = vec![state(None, None, vec![after(0, 50.0), hourly(0, 9.0)])];
    let simulation = run(with_states(line, states));
    // A thousand arrivals, and as many trips that take no time.
    assert!(simulation.events() <= 2000, "{}", simulation.events());
    assert_eq!(simulation.report().states[0].ended, 1000);
    assert_eq!(simulation.live_states().next(), Some(0));
}

fn all_kinds() -> Program {
    let kinds = vec![
        source(Sampler::Exponential { mean: 10.0 }),
        service(
            None,
            Workers::Own(1),
            Sampler::Exponential { mean: 8.0 },
            None,
        ),
        Kind::Step {
            waiting: Waiting::default(),
            step: Step::Select(Choice::State { state: 3 }),
        },
        Kind::Sink,
        Kind::Sink,
    ];
    let links = [(0, 1, 2.0), (1, 2, 0.0), (2, 3, 0.0), (2, 4, 0.0)];
    let grow = State {
        enter: Some(flow(&[
            Op::Read(X),
            Op::Number(1.0),
            Op::Binary(Binary::Add),
            Op::Set(X),
            Op::Count(0),
        ])),
        ..state(Some(0), None, vec![hourly(1, 200.0)])
    };
    let mut grow = grow;
    if let Some(enter) = &mut grow.enter {
        enter.texts = vec!["grown".into()];
    }
    let when = When::After(Sampler::Triangular {
        min: 5.0,
        mode: 10.0,
        max: 60.0,
    });
    let states = vec![
        state(None, Some(1), vec![on_message(3, 0), from_x(3, 3.0)]),
        state(Some(0), None, vec![arrow(2, when)]),
        grow,
        state(None, None, vec![]),
    ];
    let mut program = with_states(program(20_000.0, kinds, &links), states);
    let long = [
        Op::Read(Field::Age),
        Op::Number(60.0),
        Op::Binary(Binary::More),
        Op::Choose(5),
        Op::Message(0, Receiver::Itself),
    ];
    on_hook(&mut program, 1, Hook::Start, &long);
    program
}

#[test]
fn golden_states() {
    let simulation = run(all_kinds());
    let report = simulation.report();
    let entered: Vec<_> = report.states.iter().map(|it| it.entered).collect();
    let found = (
        format!("{:016x}", simulation.trace_hash()),
        entered,
        report.states[3].ended,
        report.types[0].tallies[0].count,
    );
    // All that is in the last state when it leaves takes the first exit.
    assert_eq!(report.blocks[3].left, report.states[3].ended);
    let sum: f64 = report.states.iter().map(|it| it.inside.0).sum();
    let outer = report.states[0].inside.0 + report.states[3].inside.0;
    let inner = sum - report.states[0].inside.0;
    assert!((inner - outer).abs() < 1e-9);
    let known = (
        "1db4cd74b8ea3ca8".to_owned(),
        vec![2030, 3362, 2068, 519],
        519,
        2068,
    );
    assert_eq!(found, known, "a change here needs a reason");
}

#[test]
fn watching_changes_nothing_and_shows_the_states() {
    let mut simulation = Simulation::watched(all_kinds(), KEY);
    simulation.run_until(duration(5000.0)).unwrap();
    let mut states = [0; 4];
    simulation.seen(usize::MAX, |it| {
        states[it.state.expect("all have one") as usize] += 1;
        let number = simulation.number_of(it.slot, it.generation);
        assert_eq!(simulation.about(number).unwrap().state, it.state);
    });
    let live: Vec<_> = simulation.live_states().collect();
    assert_eq!(states[1..], live[1..]);
    assert_eq!(states[0], 0, "only the innermost one shows");
    let first = simulation.first_state();
    let changes: Vec<_> = (simulation.log(usize::MAX))
        .filter(|(_, it)| it.what == What::Changes)
        .collect();
    assert!(changes.len() > 100);
    let is_state = |it: &LogLine| it.element >= first && it.number > 0;
    assert!(changes.iter().all(|(_, it)| is_state(it)));
    simulation.run_to_end().unwrap();
    assert_eq!(simulation.trace_hash(), run(all_kinds()).trace_hash());
}

/// Scripts know the states too, and see the same as steps.
#[test]
fn scripts_know_the_states() {
    let mut program = waiting(
        1,
        10.0,
        vec![
            state(None, Some(1), vec![]),
            state(Some(0), None, vec![on_message(2, 1)]),
            state(Some(0), None, vec![]),
        ],
    );
    let source = "function on_arrive(order)\n\
         if order.state == \"S1\" and is_in(\"S0\") and not is_in(\"S2\") then\n\
         message(\"two\")\nend\nend";
    program.blocks[1].logic = Some(program::Logic::Script(source.into()));
    let simulation = run(program.clone());
    assert!(simulation.live_states().eq([1, 0, 1]));

    for (source, message) in [
        ("is_in(\"S9\")", "There is no state \"S9\""),
        (
            "order.state = \"S2\"",
            "order.state can be read but not changed",
        ),
    ] {
        let source = format!("function on_arrive(order)\n{source}\nend");
        program.blocks[1].logic = Some(program::Logic::Script(source));
        let error = run_error(program.clone());
        assert!(error.message.contains(message), "{error}");
    }
}

pub(super) fn run_error(program: Program) -> RunError {
    Simulation::new(program, KEY).run_to_end().unwrap_err()
}
