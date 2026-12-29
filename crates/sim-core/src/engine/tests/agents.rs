//! Populations of agents: what they see, tell and do.

use super::chart::{X, after, arrow, flow, formula, hourly, on_hook, on_message, run_error};
use super::chart::{state, with_states};
use super::*;
use crate::engine::agents::MOST_AT_ONCE;
use crate::engine::space::square;
use crate::program::{Arrow, Contacts, Goal, Placed, Population, Receiver, Space, When};
/// `State` is that of a block here.
type Place = crate::program::State;

const FIELD: Space = Space::Area {
    width: 40.0,
    length: 25.0,
    placed: Placed::Random,
};
const NEAR: Contacts = Contacts::Near {
    reach: 3.0,
    corners: true,
};

fn people(count: u32) -> Population {
    Population {
        of: 0,
        count,
        others: None,
        space: FIELD,
        contacts: NEAR,
        speed: 1.5,
        wander: None,
        every: None,
        shuffled: false,
    }
}

/// Block 0 is the population, and nothing else is there.
fn town(seconds: f64, people: Population, states: Vec<crate::program::State>) -> Program {
    let states = match states.is_empty() {
        true => vec![state(None, None, vec![])],
        false => states,
    };
    with_states(
        program(seconds, vec![Kind::Population(people)], &[]),
        states,
    )
}

fn staying(arrow: Arrow, steps: &[Op]) -> Arrow {
    Arrow {
        stays: true,
        steps: Some(flow(steps)),
        ..arrow
    }
}

fn live(simulation: &Simulation) -> Vec<u32> {
    simulation.live_states().collect()
}

/// Everything about an agent that decides about others, and what others find.
fn check_agents(s: &mut Simulation) {
    let now = s.now();
    let all: Vec<_> = s.agents().collect();
    let Kind::Population(settings) = s.program.blocks[0].kind else {
        unreachable!()
    };
    assert_eq!(all.len(), s.entities.len());
    assert_eq!(all.len() as u32, s.blocks[0].working);
    let members: Vec<_> = s.members(0).collect();
    let numbers: Vec<_> = (members.iter())
        .map(|it| s.entities.slots[*it as u32 as usize].number)
        .collect();
    assert!(numbers.is_sorted());
    let place = |it: &SeenAgent| {
        let (from, to) = (it.from, it.to);
        let (start, end) = (it.start.0 as f64, it.end.0 as f64);
        let share = if now >= it.end {
            1.0
        } else {
            (now.0 as f64 - start) / (end - start)
        };
        let part = |a: f64, b: f64| if share == 1.0 { b } else { a + (b - a) * share };
        (part(from.0, to.0), part(from.1, to.1))
    };
    let (width, length) = settings.space.size();
    for it in &all {
        let (x, y) = place(it);
        assert!((0.0..=width).contains(&x) && (0.0..=length).contains(&y));
    }
    let mut inside = vec![0; s.program.states.len()];
    for it in &all {
        let mut state = it.state;
        while let Some(at) = state {
            inside[at as usize] += 1;
            state = s.program.states[at as usize].inside;
        }
    }
    assert!(s.live_agents().map(|it| it.2).eq(inside.iter().copied()));
    assert_eq!(live(s), inside);
    if let Space::Grid { columns, cell, .. } = settings.space {
        // Everybody has a cell of their own.
        let cells: BTreeSet<_> = (all.iter())
            .map(|it| (it.to.1 / cell) as u32 * columns + (it.to.0 / cell) as u32)
            .collect();
        assert_eq!(cells.len(), all.len());
    }
    let is_near = |a: &SeenAgent, b: &SeenAgent| match (settings.contacts, settings.space) {
        (Contacts::Near { corners, .. }, Space::Grid { cell, .. }) => {
            let steps = |a: f64, b: f64| ((a - b).abs() / cell).round() as u32;
            let (x, y) = (steps(a.to.0, b.to.0), steps(a.to.1, b.to.1));
            x.max(y) == 1 && (corners || x + y == 1)
        }
        (Contacts::Near { reach, .. }, _) => square(place(a), place(b)) <= reach * reach,
        _ => true,
    };
    let has_links = !matches!(
        settings.contacts,
        Contacts::Near { .. } | Contacts::Everyone
    );
    for (it, &entity) in all.iter().zip(&members) {
        if has_links {
            break;
        }
        let others = || all.iter().filter(|other| other.slot != it.slot);
        let near = others().filter(|other| is_near(it, other)).count();
        assert_eq!(s.how_many(entity, true, None), Ok(near as f64));
        let first = |other: &&SeenAgent| {
            let mut state = other.state;
            while state.is_some_and(|it| it != 0) {
                state = s.program.states[state.unwrap() as usize].inside;
            }
            state == Some(0)
        };
        let near = others().filter(|other| is_near(it, other)).filter(first);
        let near = near.count() as f64;
        assert_eq!(s.how_many(entity, true, Some(0)), Ok(near));
        // Scripts learn the same.
        assert_eq!(s.others(entity).unwrap().contacts_in[0], near);
    }
}

/// One walks 3 m to the right in 2 s and stays there for 4 s, and so on.
#[test]
fn walks_and_rests_take_their_time() {
    let mut people = people(1);
    people.space = Space::Grid {
        columns: 2,
        rows: 1,
        cell: 3.0,
    };
    people.wander = Some(fixed(4.0));
    let mut simulation = Simulation::new(town(100.0, people, vec![]), KEY);
    let x = |s: &Simulation| {
        let it = s.agents().next().unwrap();
        (
            it.from.0,
            it.to.0,
            it.start.as_seconds(),
            it.end.as_seconds(),
        )
    };
    let (_, home, ..) = x(&simulation);
    let away = 6.0 - home;
    let mut at = |seconds| {
        simulation.run_until(duration(seconds)).unwrap();
        x(&simulation)
    };
    assert_eq!(at(3.9), (home, home, 0.0, 0.0));
    assert_eq!(at(4.1), (home, away, 4.0, 6.0));
    assert_eq!(at(9.9), (home, away, 4.0, 6.0));
    assert_eq!(at(10.1), (away, home, 10.0, 12.0));
}

/// It walks to a place, and hears that it is there. Then it stops for good.
#[test]
fn an_agent_goes_where_steps_send_it() {
    let states = vec![
        Place {
            enter: Some(flow(&[Op::Move(Goal::Anywhere)])),
            ..state(None, None, vec![arrow(1, When::Arrives)])
        },
        state(None, None, vec![after(2, 5.0)]),
        Place {
            enter: Some(flow(&[Op::Number(2.0), Op::Move(Goal::Near)])),
            ..state(None, None, vec![after(3, 0.5)])
        },
        Place {
            enter: Some(flow(&[Op::Move(Goal::Nowhere)])),
            ..state(None, None, vec![arrow(0, When::Arrives)])
        },
    ];
    let mut simulation = Simulation::new(town(500.0, people(200), states), KEY);
    let walks: Vec<_> = simulation.agents().collect();
    for it in &walks {
        let seconds = square(it.from, it.to).sqrt() / 1.5;
        assert!((it.end.as_seconds() - seconds).abs() < 1e-9);
    }
    let first = walks.iter().map(|it| it.end).min().unwrap();
    simulation.run_until(first).unwrap();
    assert_eq!(live(&simulation), [200, 0, 0, 0]);
    simulation.run_until(SimTime(first.0 + 1)).unwrap();
    assert_eq!(live(&simulation), [199, 1, 0, 0]);
    simulation.run_to_end().unwrap();
    // Who has stopped on the way never hears that it is there. Those who were
    // there before heard it in the state before this one.
    assert_eq!(live(&simulation), [0, 0, 0, 200]);
    assert!(
        simulation
            .agents()
            .all(|it| it.from == it.to || it.end < simulation.now())
    );
}

/// The one that hears something tells the next one after a second.
#[test]
fn news_goes_round_a_ring() {
    let mut people = people(11);
    people.contacts = Contacts::Ring {
        links: 2,
        rewired: 0.0,
    };
    people.others = Some((1, 1));
    let tell = Arrow {
        steps: Some(flow(&[Op::Message(0, Receiver::Contacts)])),
        ..after(2, 1.0)
    };
    let states = vec![
        state(None, None, vec![on_message(1, 0)]),
        state(None, None, vec![tell]),
        state(None, None, vec![]),
    ];
    let mut simulation = Simulation::new(town(100.0, people, states), KEY);
    for step in 0..6_u32 {
        simulation
            .run_until(duration(f64::from(step) + 0.5))
            .unwrap();
        let known = if step == 0 { 1 } else { 2 };
        assert_eq!(live(&simulation)[1], known, "{step}");
        assert_eq!(live(&simulation)[0], 10 - 2 * step);
    }
    simulation.run_to_end().unwrap();
    assert_eq!(live(&simulation), [0, 0, 11]);
}

/// All of them hear it at once, and one of them does.
#[test]
fn messages_reach_whom_they_should() {
    let reached = |to| {
        let mut people = people(50);
        people.contacts = Contacts::Everyone;
        people.others = Some((1, 1));
        let tell = Arrow {
            steps: Some(flow(&[Op::Message(0, to)])),
            ..after(2, 1.0)
        };
        let states = vec![
            state(None, None, vec![on_message(3, 0)]),
            state(None, None, vec![tell]),
            state(None, None, vec![on_message(4, 0)]),
            state(None, None, vec![]),
            state(None, None, vec![]),
        ];
        live(&run(town(10.0, people, states)))
    };
    assert_eq!(reached(Receiver::Everyone), [0, 0, 1, 49, 0]);
    assert_eq!(reached(Receiver::Contacts), [0, 0, 1, 49, 0]);
    assert_eq!(reached(Receiver::Anyone), [48, 0, 1, 1, 0]);
    assert_eq!(reached(Receiver::Contact), [48, 0, 1, 1, 0]);
    // A message to itself counts right after the steps, in the new state.
    assert_eq!(reached(Receiver::Itself), [49, 0, 0, 0, 1]);
}

/// While it stays, the clock of the other arrow goes on.
#[test]
fn an_arrow_that_stays_leaves_the_others_alone() {
    let count = [
        Op::Read(X),
        Op::Number(1.0),
        Op::Binary(Binary::Add),
        Op::Set(X),
    ];
    let states = vec![
        state(
            None,
            None,
            vec![after(1, 10.5), staying(after(0, 2.0), &count)],
        ),
        state(None, None, vec![]),
    ];
    let simulation = run(town(60.0, people(1), states));
    assert_eq!(simulation.entities.value(0, 0), 5.0);
    let report = simulation.report();
    assert_eq!(report.states[0].entered, 1);
    assert_eq!(report.states[0].time.mean(), Some(10.5));
    assert!(simulation.arrows_taken().eq([1, 5]));
}

/// Susceptible, infectious, recovered: with many agents who meet anybody, the
/// shares follow the equations of Kermack and McKendrick.
#[test]
fn an_epidemic_follows_the_equations() {
    const PEOPLE: u32 = 10_000;
    const SICK: u32 = 200;
    // Times an hour.
    const MEETS: f64 = 0.5;
    const HEALS: f64 = 0.2;
    let mean = 3600.0 / HEALS;
    let states = vec![
        state(None, None, vec![on_message(1, 0)]),
        state(
            None,
            None,
            vec![
                arrow(2, When::After(Sampler::Exponential { mean })),
                staying(hourly(1, MEETS), &[Op::Message(0, Receiver::Anyone)]),
            ],
        ),
        state(None, None, vec![]),
    ];
    let mut people = people(PEOPLE);
    people.others = Some((SICK, 1));
    let program = town(100.0 * 3600.0, people, states);
    // Fourth-order Runge-Kutta.
    let slope = |[s, i]: [f64; 2]| [-MEETS * s * i, MEETS * s * i - HEALS * i];
    let first = f64::from(SICK) / f64::from(PEOPLE);
    let (mut now, step) = ([1.0 - first, first], 0.01);
    let mut theory = vec![now];
    for _ in 0..10 {
        for _ in 0..500 {
            let plus = |k: [f64; 2], by: f64| [now[0] + k[0] * by, now[1] + k[1] * by];
            let a = slope(now);
            let b = slope(plus(a, step / 2.0));
            let c = slope(plus(b, step / 2.0));
            let d = slope(plus(c, step));
            let all = |at: usize| (a[at] + 2.0 * b[at] + 2.0 * c[at] + d[at]) / 6.0;
            now = plus([all(0), all(1)], step);
        }
        theory.push(now);
    }
    let mut shares = vec![[0.0; 2]; theory.len()];
    const RUNS: u64 = 10;
    for replication in 0..RUNS {
        let key = RunKey { replication, ..KEY };
        let mut simulation = Simulation::new(program.clone(), key);
        for (hours, share) in (0..).zip(&mut shares) {
            let time = f64::from(hours * 5) * 3600.0;
            simulation.run_until(duration(time)).unwrap();
            for (state, share) in simulation.live_states().zip(share) {
                *share += f64::from(state) / f64::from(PEOPLE) / RUNS as f64;
            }
        }
    }
    for (hours, (found, theory)) in (0..).zip(shares.iter().zip(&theory)) {
        for (found, theory) in found.iter().zip(theory) {
            let hours = hours * 5;
            assert!(
                (found - theory).abs() < 0.012,
                "{hours} h: {found} {theory}"
            );
        }
    }
    // Most of them fell ill, and it was over in the end.
    assert!(theory[10][0] < 0.12 && theory[10][1] < 0.01, "{theory:?}");
}

/// Each one doubles after a time that chance decides (Yule), and some leave.
#[test]
fn a_population_grows_as_it_should() {
    let grow = |born: f64, goes: f64| {
        let states = vec![state(
            None,
            None,
            vec![
                staying(hourly(0, born), &[Op::Create]),
                staying(hourly(0, goes), &[Op::Remove]),
            ],
        )];
        town(2.0 * 3600.0, people(500), states)
    };
    for (born, goes) in [(1.0, 0.0), (1.0, 0.5), (0.0, 1.0)] {
        let program = grow(born, goes);
        let counts: Observations = (0..20)
            .map(|replication| {
                let key = RunKey { replication, ..KEY };
                let mut simulation = Simulation::new(program.clone(), key);
                simulation.run_to_end().unwrap();
                let report = simulation.report();
                assert_eq!(report.created - report.left, report.inside);
                let (_, most, last) = report.blocks[0].agents.unwrap();
                assert!(most >= last);
                assert_eq!(u64::from(last), report.inside);
                check_agents(&mut simulation);
                last.into()
            })
            .collect();
        let theory = 500.0 * crate::math::exp((born - goes) * 2.0);
        let found = confidence_interval(&counts, 0.99).unwrap();
        assert!(found.contains(theory), "{found:?} without {theory}");
        assert!(found.half_width < 0.1 * theory, "{found:?}");
    }
}

/// In the order of their numbers, or in another order each time.
#[test]
fn agents_act_one_after_the_other() {
    let order = |shuffled| {
        let mut people = people(20);
        people.every = Some(fixed(10.0));
        people.shuffled = shuffled;
        let mut program = town(35.0, people, vec![]);
        let print = [Op::Read(Field::Number), Op::Print(program::Print::Number)];
        on_hook(&mut program, 0, Hook::Act, &print);
        let mut simulation = Simulation::watched(program, KEY);
        simulation.run_to_end().unwrap();
        let mut numbers: Vec<_> = (simulation.log(usize::MAX))
            .filter(|(_, it)| it.what == What::Writes)
            .map(|(_, it)| it.number)
            .collect();
        numbers.reverse();
        assert_eq!(numbers.len(), 60);
        numbers
    };
    let sorted: Vec<_> = (1..=20).collect();
    let by_number = order(false);
    assert!(by_number.chunks(20).all(|it| it == sorted));
    let shuffled = order(true);
    let turns: BTreeSet<_> = shuffled.chunks(20).collect();
    assert_eq!(turns.len(), 3);
    for turn in turns {
        assert_ne!(turn, sorted);
        let mut turn = turn.to_vec();
        turn.sort_unstable();
        assert_eq!(turn, sorted);
    }
}

/// Whoever is next to somebody who knows learns it when all act. In the order
/// of their numbers, each one sees what those before it did.
#[test]
fn agents_look_at_others_when_they_act() {
    let mut people = people(6);
    people.contacts = Contacts::Ring {
        links: 2,
        rewired: 0.0,
    };
    people.every = Some(fixed(1.0));
    let look = Arrow {
        test: Some(formula(&[
            Op::HowMany {
                contacts: true,
                state: Some(1),
            },
            Op::Number(1.0),
            Op::Binary(Binary::AtLeast),
        ])),
        ..arrow(1, When::Test)
    };
    let states = vec![
        state(None, None, vec![look]),
        state(None, None, vec![]),
        // The third one knows it at 0.5 s.
        state(None, None, vec![after(1, 0.5)]),
    ];
    let mut program = town(10.0, people, states);
    let third = [
        Op::Read(Field::Number),
        Op::Number(3.0),
        Op::Binary(Binary::Equal),
        Op::Choose(5),
        Op::Message(1, Receiver::Itself),
    ];
    on_hook(&mut program, 0, Hook::Create, &third);
    program.states[0].arrows.push(on_message(2, 1));
    let mut simulation = Simulation::new(program, KEY);
    simulation.run_until(duration(0.9)).unwrap();
    assert_eq!(live(&simulation), [5, 1, 0]);
    // 1 is not next to 3. 2 is, then 4 and so 5 and 6, but 1 was too early.
    simulation.run_until(duration(1.1)).unwrap();
    assert_eq!(live(&simulation), [1, 5, 0]);
    simulation.run_until(duration(2.1)).unwrap();
    assert_eq!(live(&simulation), [0, 6, 0]);
}

/// The chance to fall ill grows with those around who are.
#[test]
fn a_chance_can_depend_on_others() {
    let mut people = people(1000);
    people.contacts = Contacts::Everyone;
    people.every = Some(fixed(60.0));
    people.others = Some((300, 1));
    let around = [
        Op::HowMany {
            contacts: true,
            state: Some(1),
        },
        Op::HowMany {
            contacts: false,
            state: None,
        },
        Op::Binary(Binary::Divide),
    ];
    let states = vec![
        state(None, None, vec![arrow(1, When::Chance(formula(&around)))]),
        state(None, None, vec![]),
    ];
    // Logistic growth: dI/dt = I (1 - I).
    let simulation = run(town(3600.0, people, states));
    let odds = 0.3 / 0.7 * crate::math::exp(1.0);
    let theory = odds / (1.0 + odds);
    let share = f64::from(live(&simulation)[1]) / 1000.0;
    assert!((share - theory).abs() < 0.03, "{share} {theory}");
}

#[test]
fn only_agents_can_do_what_agents_do() {
    for code in [
        vec![Op::Create],
        vec![Op::Remove],
        vec![Op::Move(Goal::Anywhere)],
        vec![Op::Message(0, Receiver::Anyone)],
        vec![
            Op::HowMany {
                contacts: true,
                state: None,
            },
            Op::Drop,
        ],
    ] {
        let kinds = vec![source(fixed(1.0)), queue(None)];
        let states = vec![state(None, None, vec![])];
        let mut program = with_states(program(5.0, kinds, &[(0, 1, 0.0)]), states);
        on_hook(&mut program, 1, Hook::Arrive, &code);
        let error = run_error(program);
        assert_eq!(error.elements, ["b1"]);
        assert!(error.message.contains("agent of a Population"), "{error}");
    }
    let mut lost = town(5.0, people(1), vec![]);
    on_hook(
        &mut lost,
        0,
        Hook::Create,
        &[Op::Number(0.0), Op::Move(Goal::Near)],
    );
    let error = run_error(lost);
    assert!(error.message.contains("needs the most metres"), "{error}");
}

/// Two that answer each other at once would never end.
#[test]
fn answers_without_time_are_an_error() {
    let answer = staying(on_message(0, 0), &[Op::Message(0, Receiver::Anyone)]);
    let mut program = town(5.0, people(2), vec![state(None, None, vec![answer])]);
    let start = [Op::Message(0, Receiver::Anyone)];
    on_hook(&mut program, 0, Hook::Create, &start);
    let error = run_error(program);
    assert_eq!(error.elements, ["b0"]);
    let count = format!("{MOST_AT_ONCE} things");
    assert!(error.message.contains(&count), "{error}");
    assert!(error.message.contains("agents that answer"), "{error}");
}

/// The same in steps and in a script.
#[test]
fn scripts_do_what_steps_do() {
    let states = || {
        vec![
            state(None, None, vec![on_message(1, 1)]),
            state(None, None, vec![after(0, 30.0)]),
        ]
    };
    let how_many = |contacts, state| Op::HowMany { contacts, state };
    let steps = [
        // More than 2 around it: tell one of them, and go away.
        how_many(true, None),
        Op::Number(2.0),
        Op::Binary(Binary::More),
        Op::Choose(9),
        Op::Message(1, Receiver::Contact),
        Op::Number(4.0),
        Op::Move(Goal::Near),
        how_many(true, Some(1)),
        Op::Set(X),
        // Less than 100: make one more. If a quarter is in the second state, go.
        how_many(false, None),
        Op::Number(100.0),
        Op::Binary(Binary::Less),
        Op::Choose(14),
        Op::Create,
        how_many(false, Some(1)),
        how_many(false, None),
        Op::Number(0.25),
        Op::Binary(Binary::Multiply),
        Op::Binary(Binary::More),
        Op::Choose(21),
        Op::Remove,
    ];
    let script = "function on_act(order)\n\
         if contacts() > 2 then\n\
         message(\"two\", \"contact\")\nmove_to(\"near\", 4)\norder.x = contacts_in(\"S1\")\nend\n\
         if agents() < 100 then create() end\n\
         if agents_in(\"S1\") > agents() * 0.25 then remove() end\nend";
    let mut people = people(80);
    people.every = Some(fixed(7.0));
    people.shuffled = true;
    let mut program = town(2000.0, people, states());
    on_hook(&mut program, 0, Hook::Act, &steps);
    let by_steps = run(program.clone());
    program.blocks[0].logic = Some(program::Logic::Script(script.into()));
    let by_script = run(program);
    assert_eq!(by_steps.trace_hash(), by_script.trace_hash());
    let report = by_steps.report();
    assert!(report.created > 100 && report.left > 50, "{report:?}");
    assert_eq!(report.types, by_script.report().types);
    let ends = [&by_steps, &by_script].map(|it| it.agents().collect::<Vec<_>>());
    assert_eq!(ends[0], ends[1]);
}

/// Some of everything that agents can do.
fn all_they_can(people: Population) -> Program {
    let near = |state| Op::HowMany {
        contacts: true,
        state,
    };
    let crowded = Arrow {
        test: Some(formula(&[
            near(None),
            Op::Number(5.0),
            Op::Binary(Binary::More),
        ])),
        steps: Some(flow(&[Op::Move(Goal::Anywhere)])),
        ..arrow(3, When::Test)
    };
    let catches = [
        near(Some(1)),
        Op::Number(30.0),
        Op::Binary(Binary::Multiply),
    ];
    let states = vec![
        state(
            None,
            None,
            vec![
                on_message(1, 0),
                arrow(1, When::Chance(formula(&catches))),
                crowded,
            ],
        ),
        state(
            None,
            None,
            vec![
                staying(hourly(1, 60.0), &[Op::Message(0, Receiver::Contact)]),
                staying(hourly(1, 6.0), &[Op::Create]),
                arrow(2, When::After(Sampler::Exponential { mean: 200.0 })),
            ],
        ),
        state(
            None,
            None,
            vec![
                staying(hourly(2, 12.0), &[Op::Remove]),
                Arrow {
                    steps: Some(flow(&[Op::Number(6.0), Op::Move(Goal::Near)])),
                    ..after(0, 300.0)
                },
            ],
        ),
        state(None, None, vec![arrow(0, When::Arrives), after(0, 60.0)]),
    ];
    town(1500.0, people, states)
}

#[test]
fn golden_agents() {
    let mut people = people(300);
    people.others = Some((20, 1));
    people.wander = Some(Sampler::Uniform {
        min: 0.0,
        max: 20.0,
    });
    people.every = Some(fixed(5.0));
    people.shuffled = true;
    let mut simulation = run(all_they_can(people));
    check_agents(&mut simulation);
    let report = simulation.report();
    let entered: Vec<_> = report.states.iter().map(|it| it.entered).collect();
    let found = (
        format!("{:016x}", simulation.trace_hash()),
        report.created,
        report.left,
        entered,
    );
    let known = (
        "f0a7da7c0573f6a8".to_owned(),
        447,
        254,
        vec![16102, 497, 446, 15584],
    );
    assert_eq!(found, known, "a change here needs a reason");
}

fn any_population() -> impl Strategy<Value = Population> {
    let space = prop_oneof![
        prop_oneof![
            Just(Placed::Random),
            Just(Placed::Evenly),
            Just(Placed::Circle)
        ]
        .prop_map(|placed| Space::Area {
            width: 30.0,
            length: 12.0,
            placed,
        }),
        Just(Space::Grid {
            columns: 11,
            rows: 7,
            cell: 1.5,
        }),
    ];
    let contacts = prop_oneof![
        3 => (0.5..5.0, any::<bool>())
            .prop_map(|(reach, corners)| Contacts::Near { reach, corners }),
        1 => Just(Contacts::Everyone),
        1 => (1..6_u32).prop_map(|links| Contacts::Random { links }),
        1 => (1..3_u32, 0.0..=1.0)
            .prop_map(|(half, rewired)| Contacts::Ring { links: half * 2, rewired }),
        1 => (1..4_u32).prop_map(|links| Contacts::Hubs { links }),
    ];
    (
        (1..70_u32, 0.0..1.0),
        space,
        contacts,
        prop::option::of(0..30_u32),
        prop::option::of(1..30_u32),
        any::<bool>(),
    )
        .prop_map(
            |((count, others), space, contacts, wander, every, shuffled)| Population {
                of: 0,
                count,
                others: Some(((f64::from(count) * others) as u32, 1)),
                space,
                contacts,
                speed: 1.2,
                wander: wander.map(|it| fixed(it.into())),
                every: every.map(|it| fixed(it.into())),
                shuffled,
            },
        )
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(200))]

    #[test]
    fn agents_find_the_same_as_a_look_at_everybody(people in any_population()) {
        let program = all_they_can(people);
        let mut simulation = Simulation::watched(program.clone(), KEY);
        for step in 1..=30_u32 {
            simulation.run_until(duration(f64::from(step) * 47.3)).unwrap();
            check_agents(&mut simulation);
            let links: Vec<_> = simulation.known().collect();
            let area = people.space.size();
            for (_, a, b) in links {
                prop_assert!(a.0 <= area.0 && b.1 <= area.1);
            }
        }
        simulation.run_to_end().unwrap();
        let alone = run(program);
        prop_assert_eq!(alone.trace_hash(), simulation.trace_hash());
        prop_assert_eq!(alone.report(), simulation.report());
    }
}
