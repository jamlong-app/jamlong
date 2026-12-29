//! Experiments against queueing theory, and against themselves.

use sim_experiments::experiment::{
    Evaluation, Outcome, Prepared, Spread, What, check, check_tests, evaluate, scenario_model,
};
use sim_schema::experiments::ExperimentsDocument;
use sim_schema::tests::TestsDocument;

/// Orders every 5 min and 4 min of work, both exponential, from 8:00 to 16:00.
const MODEL: &str = include_str!("../../../examples/single-server/model.json");
const LAYOUT: &str = include_str!("../../../examples/single-server/layout.json");

fn experiments(text: &str) -> ExperimentsDocument {
    serde_json::from_str(text).unwrap()
}

/// No change, two workers, and one worker that is 5% faster.
fn ideas(replications: u32, more: &str) -> ExperimentsDocument {
    experiments(&format!(
        r#"{{"schemaVersion": 2, "replications": {replications}, {more}
        "factors": [
            {{"id": "w", "block": "packing", "key": "workers"}},
            {{"id": "t", "block": "packing", "key": "time"}}
        ],
        "scenarios": [
            {{"id": "a", "name": "Same", "values": {{}}}},
            {{"id": "b", "name": "Two", "values": {{"w": 2}}}},
            {{"id": "c", "name": "Faster", "values": {{"t": "exponential(3.8 min)"}}}}
        ]}}"#
    ))
}

fn outcomes(experiments: &ExperimentsDocument) -> Vec<Vec<Option<Outcome>>> {
    (0..=experiments.scenarios.len())
        .map(|i| {
            let ready = Prepared::new(MODEL, LAYOUT, experiments, i).unwrap();
            let runs = 0..experiments.replications;
            runs.map(|r| Some(ready.run(r.into()).unwrap())).collect()
        })
        .collect()
}

fn spread(results: &Evaluation, what: What) -> &[Spread] {
    let mut all = results.measures.iter();
    &all.find(|m| m.measure.what == what).unwrap().scenarios
}

#[test]
fn the_same_random_numbers_show_small_differences() {
    let experiments = ideas(20, "");
    let results = evaluate(&experiments, &outcomes(&experiments));
    let time = spread(&results, What::TimeInSystem);
    // A scenario without changes is the model itself, to the last digit.
    assert_eq!(time[0].values, time[1].values);
    let same = time[1].difference.unwrap();
    assert_eq!(
        (same.mean, same.half_width, same.is_clear),
        (0.0, 0.0, false)
    );
    // 5% less work is far less than the spread between days, but every day is
    // compared with itself.
    let faster = time[3].difference.unwrap();
    assert!(faster.mean < 0.0 && faster.is_clear, "{faster:?}");
    assert!(faster.half_width < time[3].kpi.half_width.unwrap() / 2.0);
    assert!(faster.needed.unwrap() <= 20);
    assert!(time[2].difference.unwrap().mean < faster.mean);
}

/// An input and a schedule are not objects, but a scenario changes them too.
#[test]
fn a_scenario_changes_an_input_and_the_hours_of_a_schedule() {
    let mut model: serde_json::Value = serde_json::from_str(MODEL).unwrap();
    model["schemaVersion"] = 3.into();
    model["parameters"] = serde_json::json!({
        "pace": {"name": "Pace", "value": {"value": 4, "unit": "min"}}
    });
    model["schedules"] = serde_json::json!({
        "shift": {"name": "Shift", "hours": [{"times": [{"from": "08:00", "level": 1}]}]}
    });
    let packing = &mut model["blocks"]["packing"]["settings"];
    packing["time"] = "pace".into();
    packing["schedule"] = "shift".into();
    let model = model.to_string();
    let experiments = experiments(
        r#"{"schemaVersion": 3, "replications": 1,
            "factors": [
                {"id": "p", "block": "pace", "key": "value"},
                {"id": "h", "block": "shift", "key": "hours"}
            ],
            "scenarios": [
                {"id": "a", "name": "Two minutes", "values": {"p": {"value": 2, "unit": "min"}}},
                {"id": "b", "name": "From noon", "values": {
                    "h": [{"times": [{"from": "08:00", "level": 0}, {"from": "12:00", "level": 1}]}]
                }}
            ]}"#,
    );
    let first_leaves = |number: usize| {
        let ready = Prepared::new(&model, LAYOUT, &experiments, number).unwrap();
        let out = ready.run(0).unwrap();
        let results = evaluate(&experiments, &[vec![Some(out)]]);
        spread(&results, What::Utilisation)[0].values[0].unwrap()
    };
    let [now, faster, later] = [0, 1, 2].map(first_leaves);
    // The same orders with half the work each.
    assert!((now / faster - 2.0).abs() < 0.05, "{now} {faster}");
    // From noon on, the packer never catches up with the morning.
    assert!(later > 0.98, "{later}");
}

#[test]
fn results_do_not_depend_on_what_is_missing() {
    let experiments = ideas(6, "");
    let mut all = outcomes(&experiments);
    let whole = evaluate(&experiments, &all);
    all[0][1] = None;
    all[3][4] = None;
    let part = evaluate(&experiments, &all);
    assert_eq!(part.scenarios[0].runs, 5);
    let [whole, part] = [&whole, &part].map(|r| spread(r, What::TimeInSystem));
    assert_eq!(part[0].values[1], None);
    assert_eq!(part[2].kpi, whole[2].kpi);
    // Only runs that both have are compared: numbers 0, 2, 3 and 5.
    let value = |s: usize, r: usize| whole[s].values[r].unwrap();
    let pairs = [0, 2, 3, 5].map(|r| value(3, r) - value(0, r));
    let mean = pairs.iter().sum::<f64>() / 4.0;
    assert!((part[3].difference.unwrap().mean - mean).abs() < 1e-9);
    // Nothing at all is not a problem either.
    let none = vec![vec![None; 6]; 4];
    assert!(evaluate(&experiments, &none).measures.is_empty());
}

/// A day and a night, without the first 8 hours. In the long run an M/M/1 queue
/// with a load of 0.8 has 4 entities, and each stays for 20 min.
#[test]
fn after_a_warm_up_theory_holds() {
    let long = MODEL.replace("\"16:00\"", "\"08:00\"");
    let experiments = experiments(
        r#"{"schemaVersion": 2, "replications": 400,
            "warmUp": {"value": 8, "unit": "h"}}"#,
    );
    let ready = Prepared::new(&long, LAYOUT, &experiments, 0).unwrap();
    let runs = (0..400).map(|r| Some(ready.run(r).unwrap())).collect();
    let results = evaluate(&experiments, &[runs]);
    let time = &spread(&results, What::TimeInSystem)[0].kpi;
    let (mean, half) = (time.mean.unwrap(), time.half_width.unwrap());
    // The interval of a fixed seed may just miss it, as one in twenty does.
    assert!((mean - 1200.0).abs() < 1.5 * half, "{mean} ± {half}");
    let busy = &spread(&results, What::Utilisation)[0].kpi;
    assert!((busy.mean.unwrap() - 0.8).abs() < 0.01, "{busy:?}");
    // On average over all runs, 4 are inside later on, but 0 at the start.
    let inside = &results.scenarios[0].inside;
    assert_eq!((inside.len(), inside[0]), (241, 0.0));
    let late = inside[120..].iter().sum::<f64>() / 121.0;
    assert!((late - 4.0).abs() < 0.4, "{late}");
    // It takes some hours to fill, but not half of the time.
    let settled = results.scenarios[0].warm_up.unwrap();
    assert!(settled > 0.02 && settled < 0.5, "{settled}");
}

#[test]
fn problems_belong_to_their_scenario() {
    let mut wrong = ideas(2, "");
    wrong.scenarios[1].values.insert("w".into(), "many".into());
    let found = check(MODEL, LAYOUT, &wrong);
    let counts: Vec<_> = found.iter().map(Vec::len).collect();
    assert_eq!(counts, [0, 0, 1, 0]);
    assert_eq!(found[2][0].element.as_deref(), Some("packing"));

    let mut gone = ideas(2, "");
    gone.factors[0].block = "elsewhere".into();
    assert!(scenario_model(MODEL, &gone, 1).is_ok());
    assert!(scenario_model(MODEL, &gone, 2).is_err());
    let mut inside = ideas(2, "");
    inside.factors[0].subsystem = Some("nowhere".into());
    assert!(scenario_model(MODEL, &inside, 2).is_err());

    let long = ideas(2, r#""warmUp": {"value": 2, "unit": "d"},"#);
    let found = check(MODEL, LAYOUT, &long);
    assert_eq!(found[0][0].setting.as_deref(), Some("warmUp"));
    let metres = ideas(2, r#""warmUp": {"value": 2, "unit": "m"},"#);
    assert_eq!(check(MODEL, LAYOUT, &metres)[0].len(), 1);
}

#[test]
fn tests_of_a_model_compare_averages_and_wait_for_all_runs() {
    let experiments = ideas(5, "");
    let mut outcomes = outcomes(&experiments);
    let results = evaluate(&experiments, &outcomes);
    let mean = spread(&results, What::TimeInSystem)[2].kpi.mean.unwrap();
    let time = r#""measure": {"what": "timeInSystem"}"#;
    let tests: TestsDocument = serde_json::from_str(&format!(
        r#"{{"schemaVersion": 2, "tests": [
            {{"id": "in", "scenario": "b", {time}, "min": {mean}, "max": {mean}}},
            {{"id": "over", "scenario": "b", {time}, "max": {}}},
            {{"id": "other", {time}, "max": {mean}}},
            {{"id": "gone", "scenario": "z", {time}}},
            {{"id": "never", "measure": {{"what": "count", "name": "No"}}, "min": 0}}
        ]}}"#,
        mean - 1.0
    ))
    .unwrap();
    let passes = |results: &Evaluation| -> Vec<Option<bool>> {
        let all = check_tests(&tests, &experiments, results);
        all.iter().map(|it| it.passes).collect()
    };
    let no = Some(false);
    assert_eq!(passes(&results), [Some(true), no, no, no, no]);
    outcomes[2][4] = None;
    let partly = evaluate(&experiments, &outcomes);
    assert_eq!(passes(&partly), [None, None, no, no, no]);
}

#[test]
fn an_outcome_does_not_depend_on_the_pieces() {
    let warm_up = r#""warmUp": {"value": 1, "unit": "h"},"#;
    let experiments = ideas(2, warm_up);
    let ready = Prepared::new(MODEL, LAYOUT, &experiments, 0).unwrap();
    let whole = serde_json::to_string(&ready.run(1).unwrap()).unwrap();
    for most in [1, 7, 1000] {
        let mut run = ready.begin(1);
        let mut pieces = 1;
        let outcome = loop {
            if let Some(outcome) = run.go_on(most).unwrap() {
                break outcome;
            }
            pieces += 1;
        };
        assert!(pieces > 1 || most == 1000, "{pieces}");
        assert_eq!(serde_json::to_string(&outcome).unwrap(), whole);
    }
}

/// The example of a shared function. An order takes 60 s and 20 s for each of its
/// 1 to 10 lines, so 170 s on average, and a fifth of them half of that: 153 s.
/// One comes every 120 s for two tables.
#[test]
fn a_shared_function_gives_the_work_that_it_says() {
    let (program, _) = sim_experiments::prepare(
        include_str!("../../../examples/pack-time/model.json"),
        include_str!("../../../examples/pack-time/layout.json"),
    )
    .unwrap();
    let reports: Vec<_> = (0..200)
        .map(|n| sim_experiments::replicate(&program, 42, n).unwrap())
        .collect();
    let busy = sim_experiments::summarise(42, &reports).utilisation;
    let mean = busy.unwrap().mean.unwrap();
    assert!((mean - 153.0 / 240.0).abs() < 0.01, "{mean}");
}
