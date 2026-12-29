//! `jamlong`: runs models without a screen.

use sim_experiments::experiment::{self, Evaluation, Measure, Outcome, Prepared, What};
use sim_experiments::{ExperimentsDocument, TestsDocument, load_experiments, load_tests};
use sim_experiments::{Kpi, Limits, Summary, Timing, describe, explain, prepare, replicate};
use sim_experiments::{summarise, time_logic, to_json};
use std::fmt::Write;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;
use std::{env, fs, thread};

const HELP: &str = "\
Runs a Jamlong model and prints its results.

Usage: jamlong run <model.json> [options]
       jamlong experiment <model.json> [options]
       jamlong test <model.json> [options]
       jamlong time <model.json> [options]

The layout is read from layout.json in the same folder, if it exists.
\"experiment\" compares the scenarios of experiments.json in that folder. Its
number of runs and its seed count, unless you give others here.
\"test\" runs the same, and compares the results with tests.json. It fails if a
result is not as expected.
\"time\" says how long the logic of each object takes on this computer. A short
model runs many times for that.

Options:
  --replications <n>  Independent runs, for confidence intervals (default 1)
  --seed <n>          Start of the random numbers (default 42)
  --json              Print JSON instead of a table
  --help              Show this text
";

#[derive(Clone, Copy, PartialEq)]
enum Task {
    Run,
    Experiment,
    Test,
    Time,
}

struct Options {
    task: Task,
    model: PathBuf,
    replications: Option<u64>,
    seed: Option<u64>,
    json: bool,
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() || args.iter().any(|a| a == "--help" || a == "-h") {
        print!("{HELP}");
        return ExitCode::SUCCESS;
    }
    match parse(&args).and_then(|options| run(&options)) {
        Ok(output) => {
            println!("{}", output.trim_end());
            ExitCode::SUCCESS
        }
        Err(message) => {
            eprintln!("{}", message.trim_end());
            ExitCode::FAILURE
        }
    }
}

fn parse(args: &[String]) -> Result<Options, String> {
    let mut args = args.iter();
    let task = match args.next().map(String::as_str) {
        Some("run") => Task::Run,
        Some("experiment") => Task::Experiment,
        Some("test") => Task::Test,
        Some("time") => Task::Time,
        _ => {
            return Err(
                "The commands are \"run\", \"experiment\", \"test\" and \"time\". See --help"
                    .to_owned(),
            );
        }
    };
    let (mut model, mut replications, mut seed, mut json) = (None, None, None, false);
    while let Some(arg) = args.next() {
        let mut number = || {
            let text = args.next().ok_or(format!("{arg} needs a number"))?;
            text.parse::<u64>()
                .map_err(|_| format!("{arg} needs a whole number, not \"{text}\""))
        };
        match arg.as_str() {
            "--replications" => replications = Some(number()?),
            "--seed" => seed = Some(number()?),
            "--json" => json = true,
            other if other.starts_with('-') => return Err(format!("Unknown option {other}")),
            _ if model.is_some() => return Err("Give one model at a time".to_owned()),
            path => model = Some(PathBuf::from(path)),
        }
    }
    if replications.is_some_and(|n| !(1..=100_000).contains(&n)) {
        return Err("--replications must be from 1 to 100000".to_owned());
    }
    Ok(Options {
        task,
        model: model.ok_or("Which model? Give the path of its model.json")?,
        replications,
        seed,
        json,
    })
}

fn run(options: &Options) -> Result<String, String> {
    let read = |path: &Path| {
        fs::read_to_string(path).map_err(|e| format!("Cannot read {}: {e}", path.display()))
    };
    let model = read(&options.model)?;
    let layout = options.model.with_file_name("layout.json");
    let layout = if layout.exists() {
        read(&layout)?
    } else {
        r#"{ "schemaVersion": 1 }"#.to_owned()
    };
    let beside = |name: &str| read(&options.model.with_file_name(name));
    if options.task == Task::Experiment {
        let experiments = beside("experiments.json")?;
        let experiments = load_experiments(&experiments).map_err(|p| describe(&p))?;
        let (_, results) = compare(&model, &layout, experiments, options)?;
        return Ok(if options.json {
            experiment::to_json(&results)
        } else {
            comparison(&results)
        });
    }
    if options.task == Task::Test {
        let tests = load_tests(&beside("tests.json")?).map_err(|p| describe(&p))?;
        let experiments = match beside("experiments.json") {
            Ok(text) => load_experiments(&text).map_err(|p| describe(&p))?,
            Err(_) => ExperimentsDocument::default(),
        };
        let (experiments, mut results) = compare(&model, &layout, experiments, options)?;
        results.tests = experiment::check_tests(&tests, &experiments, &results);
        let text = if options.json {
            experiment::to_json(&results)
        } else {
            test_table(&tests, &experiments, &results)
        };
        let is_good = results.tests.iter().all(|it| it.passes == Some(true));
        return if is_good { Ok(text) } else { Err(text) };
    }
    let (program, warnings) = prepare(&model, &layout).map_err(|p| describe(&p))?;
    eprint!("{}", describe(&warnings));
    let seed = options.seed.unwrap_or(42);
    if options.task == Task::Time {
        let start = Instant::now();
        let clock = move || start.elapsed().as_secs_f64() * 1000.0;
        let timing = time_logic(
            program,
            seed,
            clock,
            LEAST_TIMED..f64::INFINITY,
            Limits::NONE,
        )
        .map_err(|e| explain(&e))?;
        return Ok(if options.json {
            to_json(&timing)
        } else {
            time_table(&timing)
        });
    }
    let count = options.replications.unwrap_or(1);
    let reports = on_all_threads(count, |replication| replicate(&program, seed, replication))?;
    let summary = summarise(seed, &reports);
    Ok(if options.json {
        to_json(&summary)
    } else {
        table(&summary, &currency(&model))
    })
}

/// The code of the currency of a model, such as " EUR". Empty without one.
fn currency(model: &str) -> String {
    let load = sim_experiments::currency_of(model);
    load.map_or(String::new(), |code| format!(" {code}"))
}

/// Milliseconds to measure logic for, if one run takes less.
const LEAST_TIMED: f64 = 500.0;

fn time_table(timing: &Timing) -> String {
    let share = |time: f64| format!("{:.1} %", time / timing.total.max(1e-9) * 100.0);
    let mut text = format!(
        "One run took {:.2} ms for {} events. Average of {} runs.\n\n{:<24}{:<12}{:>12}{:>16}{:>12}\n",
        timing.total, timing.events, timing.repeats, "", "", "Times", "Each (µs)", "Of the run"
    );
    for it in &timing.logic {
        let each = it.time / it.runs as f64 * 1000.0;
        let _ = writeln!(
            text,
            "{:<24}{:<12}{:>12}{each:>16.2}{:>12}",
            it.element,
            it.hook,
            it.runs,
            share(it.time)
        );
    }
    let own: f64 = timing.logic.iter().map(|it| it.time).sum();
    let rest = share(timing.total - own);
    let _ = writeln!(text, "{:<64}{rest:>12}", "Everything else");
    text
}

/// Gives each thread the next number, so slow runs do not hold up the others.
/// The results are in the order of the numbers.
fn on_all_threads<T: Send>(
    count: u64,
    work: impl Fn(u64) -> Result<T, String> + Sync,
) -> Result<Vec<T>, String> {
    let next = AtomicU64::new(0);
    let threads = thread::available_parallelism().map_or(1, usize::from);
    let threads = threads.min(count as usize);
    let take = || {
        let mut done = Vec::new();
        loop {
            let number = next.fetch_add(1, Ordering::Relaxed);
            if number >= count {
                return done;
            }
            done.push((number, work(number)));
        }
    };
    let mut results: Vec<_> = thread::scope(|scope| {
        let threads: Vec<_> = (0..threads).map(|_| scope.spawn(take)).collect();
        (threads.into_iter())
            .flat_map(|t| t.join().expect("a run does not panic"))
            .collect()
    });
    results.sort_by_key(|(number, _)| *number);
    results.into_iter().map(|(_, result)| result).collect()
}

fn compare(
    model: &str,
    layout: &str,
    mut experiments: ExperimentsDocument,
    options: &Options,
) -> Result<(ExperimentsDocument, Evaluation), String> {
    let number = |n: u64| u32::try_from(n).map_err(|_| "This number is too large".to_owned());
    if let Some(count) = options.replications {
        experiments.replications = number(count)?;
    }
    if let Some(seed) = options.seed {
        experiments.seed = number(seed)?;
    }
    let scenarios = (0..=experiments.scenarios.len())
        .map(|i| Prepared::new(model, layout, &experiments, i).map_err(|p| describe(&p)))
        .collect::<Result<Vec<_>, _>>()?;
    let runs = u64::from(experiments.replications);
    let outcomes = on_all_threads(runs * scenarios.len() as u64, |i| {
        let (scenario, run) = ((i / runs) as usize, i % runs);
        scenarios[scenario].run(run).map(Some).map_err(|p| {
            let name = match scenario {
                0 => "As it is",
                _ => &experiments.scenarios[scenario - 1].name,
            };
            format!("{name}, run {}: {}", run + 1, describe(&[p]))
        })
    })?;
    let mut rest = outcomes.into_iter();
    let outcomes: Vec<Vec<Option<Outcome>>> = (scenarios.iter())
        .map(|_| rest.by_ref().take(runs as usize).collect())
        .collect();
    let results = experiment::evaluate(&experiments, &outcomes);
    Ok((experiments, results))
}

fn test_table(
    tests: &TestsDocument,
    experiments: &ExperimentsDocument,
    results: &Evaluation,
) -> String {
    let mut text = format!(
        "{} run(s), seed {}\n",
        experiments.replications, results.seed
    );
    for (test, result) in tests.tests.iter().zip(&results.tests) {
        let (about, scale) = say_measure(&test.measure);
        let number = |v: f64| format!("{:.2}", v * scale);
        let id = test.scenario.as_ref();
        let scenario = id.map_or("As it is", |id| {
            let found = experiments.scenarios.iter().find(|it| it.id == *id);
            found.map_or("a scenario that is gone", |it| &it.name)
        });
        let expected = match (test.min, test.max) {
            (Some(min), Some(max)) => format!("{} to {}", number(min), number(max)),
            (Some(min), None) => format!("{} or more", number(min)),
            (None, Some(max)) => format!("{} or less", number(max)),
            (None, None) => "anything".to_owned(),
        };
        let mark = if result.passes == Some(true) {
            "ok  "
        } else {
            "FAIL"
        };
        let mean = result.mean.map_or("no result".to_owned(), number);
        let _ = writeln!(
            text,
            "{mark} {scenario}: {about}: {mean}, expected {expected}"
        );
    }
    text
}

/// What a number is, and by how much to multiply it for people.
fn say_measure(measure: &Measure) -> (String, f64) {
    let (what, scale) = match measure.what {
        What::TimeInSystem => ("Time in system (s)", 1.0),
        What::Left => ("Left the model", 1.0),
        What::Lost => ("Reneged and left", 1.0),
        What::MostWaiting => ("Maximum queue length", 1.0),
        What::Utilisation => ("Utilisation (%)", 100.0),
        What::TypeTime => ("Time in system (s) of type", 1.0),
        What::TypeLeft => ("Left the model of type", 1.0),
        What::StateShare => ("Left (%) in state", 100.0),
        What::StateTime => ("Time (s) in state", 1.0),
        What::InState => ("Entities in state", 1.0),
        What::WaitingTime => ("Waiting time (s) at", 1.0),
        What::AverageWaiting => ("Average waiting at", 1.0),
        What::BlockUtilisation => ("Utilisation (%) at", 100.0),
        What::GaveUp => ("Reneged at", 1.0),
        What::Timed => ("Measured (s) at", 1.0),
        What::PoolUtilisation => ("Utilisation (%) in", 100.0),
        What::VehicleWait => ("Waiting for a vehicle (s) of", 1.0),
        What::Delivered => ("Delivered by", 1.0),
        What::DrivenEmpty => ("Driven empty (m) by", 1.0),
        What::HeldUp => ("Held up by others (%)", 100.0),
        What::OnBelt => ("Entities on the conveyor", 1.0),
        What::BeltBlocked => ("First one waits (%) on the conveyor", 100.0),
        What::StayTime => ("Time in storage (s) in", 1.0),
        What::TakenOut => ("Taken out of", 1.0),
        What::MachineWait => ("Waiting for a machine (s) of", 1.0),
        What::MachinesBusy => ("Machines busy (%) in", 100.0),
        What::Down => ("Down (%) by", 100.0),
        What::Count => ("Counted at", 1.0),
        What::Recorded => ("Average at", 1.0),
        What::Statistic => ("Statistic", 1.0),
        What::StatisticTime => ("Statistic (s)", 1.0),
        What::StatisticShare => ("Statistic (%)", 100.0),
        What::StatisticMost => ("95th percentile in statistic", 1.0),
        What::StatisticMostTime => ("95th percentile (s) in statistic", 1.0),
        What::StatisticWithin => ("In target (%) of statistic", 100.0),
        What::StatisticCost => ("Statistic (money)", 1.0),
        What::StatisticMostCost => ("95th percentile (money) in statistic", 1.0),
        What::TotalCost => ("Total cost", 1.0),
        What::CostPerOrder => ("Cost per completed entity", 1.0),
        What::IdleCost => ("Paid while idle", 1.0),
        What::CostAt => ("Cost at", 1.0),
    };
    let about = [&measure.element, &measure.name].into_iter().flatten();
    let about: String = about.map(|it| format!(" {it}")).collect();
    (format!("{what}{about}"), scale)
}

fn comparison(results: &Evaluation) -> String {
    let mut text = format!(
        "{} run(s) of each scenario, seed {}. ± gives the 95% confidence interval.\n",
        results.scenarios[0].runs, results.seed
    );
    for of in &results.measures {
        let (about, scale) = say_measure(&of.measure);
        let _ = writeln!(text, "\n{about}");
        for (scenario, spread) in results.scenarios.iter().zip(&of.scenarios) {
            let name = if scenario.name.is_empty() {
                "As it is"
            } else {
                &scenario.name
            };
            let number = |v: f64| format!("{:.2}", v * scale);
            let kpi = match (spread.kpi.mean, spread.kpi.half_width) {
                (Some(mean), Some(half)) => format!("{} ± {}", number(mean), number(half)),
                (Some(mean), None) => number(mean),
                (None, _) => "-".to_owned(),
            };
            let difference = spread.difference.map_or(String::new(), |d| {
                let clear = if d.is_clear { "clear" } else { "not clear" };
                let sign = if d.mean < 0.0 { "" } else { "+" };
                format!(
                    "{sign}{} ± {}, {clear}",
                    number(d.mean),
                    number(d.half_width)
                )
            });
            let line = format!("  {name:<28}{kpi:>22}   {difference}");
            let _ = writeln!(text, "{}", line.trim_end());
        }
    }
    text
}

fn table(summary: &Summary, currency: &str) -> String {
    let value = |kpi: Kpi| match (kpi.mean, kpi.half_width) {
        (Some(mean), Some(half)) => format!("{mean:.2} ± {half:.2}"),
        (Some(mean), None) => format!("{mean:.2}"),
        (None, _) => "-".to_owned(),
    };
    let mut text = format!(
        "{} run(s), seed {}. ± gives the 95% confidence interval.\n\n",
        summary.replications, summary.seed
    );
    let mut row = |cells: [&str; 5]| {
        let [name, rest @ ..] = cells;
        let _ = write!(text, "{name:<20}");
        rest.iter().for_each(|cell| {
            let _ = write!(text, "{cell:>20}");
        });
        text.push('\n');
    };
    row([
        "",
        "Entered",
        "Average waiting",
        "Waiting time (s)",
        "Utilisation (%)",
    ]);
    let percent = |kpi: Kpi| {
        value(Kpi {
            mean: kpi.mean.map(|v| v * 100.0),
            half_width: kpi.half_width.map(|v| v * 100.0),
        })
    };
    let pool_of = |id: &String| {
        let pool = summary.pools.iter().find(|p| p.id == *id)?;
        Some(pool.utilisation)
    };
    for block in &summary.blocks {
        row([
            &block.id,
            &value(block.entered),
            &value(block.average_waiting),
            &value(block.waiting_time),
            // For an area with a limit, how full it was.
            &(block
                .utilisation
                .or(pool_of(&block.id))
                .map_or("-".to_owned(), percent)),
        ]);
    }
    let is_block = |id: &String| summary.blocks.iter().any(|b| b.id == *id);
    for pool in summary.pools.iter().filter(|p| !is_block(&p.id)) {
        row([&pool.id, "-", "-", "-", &percent(pool.utilisation)]);
    }
    let timed = summary
        .blocks
        .iter()
        .filter_map(|b| Some((&b.id, b.timed?)));
    for (i, (id, time)) in timed.enumerate() {
        let before = if i == 0 { "\n" } else { "" };
        let _ = writeln!(text, "{before}Measured at {id} (s): {}", value(time));
    }
    let gave_up = summary
        .blocks
        .iter()
        .filter_map(|b| Some((&b.id, b.gave_up?)));
    for (i, (id, count)) in gave_up.enumerate() {
        let before = if i == 0 { "\n" } else { "" };
        let _ = writeln!(text, "{before}Reneged at {id}: {}", value(count));
    }
    for (i, outage) in summary.outages.iter().enumerate() {
        let before = if i == 0 { "\n" } else { "" };
        let (id, count, down) = (&outage.id, value(outage.count), percent(outage.down));
        let _ = writeln!(
            text,
            "{before}Downtime {id}: {count} times, {down} % of the time"
        );
    }
    for fleet in &summary.fleets {
        let _ = writeln!(
            text,
            "\nFleet {}: {} trips, {} s until a vehicle comes, {} m without a load and {} m with one",
            fleet.id,
            value(fleet.trips),
            value(fleet.waiting_time),
            value(fleet.empty_distance),
            value(fleet.loaded_distance)
        );
        let _ = writeln!(
            text,
            "  free {} %, empty {} %, loading and unloading {} %, with a load {} %, charging {} %",
            percent(fleet.idle),
            percent(fleet.empty),
            percent(fleet.handling),
            percent(fleet.loaded),
            percent(fleet.charging)
        );
        if let Some(held_up) = fleet.held_up {
            let _ = writeln!(text, "  held up by others {} %", percent(held_up));
        }
    }
    for storage in &summary.storages {
        let _ = writeln!(
            text,
            "\nStorage {}: {} places in use on average, {} at most, {} put away, {} taken out after {} s",
            storage.id,
            value(storage.average),
            value(storage.most),
            value(storage.stored),
            value(storage.taken),
            value(storage.stay_time)
        );
        if let Some(machines) = &storage.machines {
            let _ = writeln!(
                text,
                "  {} s until a machine comes, free {} %, empty {} %, picking up and putting down {} %, with a load {} %",
                value(machines.waiting_time),
                percent(machines.idle),
                percent(machines.empty),
                percent(machines.handling),
                percent(machines.loaded)
            );
        }
    }
    for (i, belt) in summary.belts.iter().enumerate() {
        let before = if i == 0 { "\n" } else { "" };
        let _ = writeln!(
            text,
            "{before}Conveyor {}: {} got on, {} on it on average, {} at most, the first one waits {} % of the time",
            belt.id,
            value(belt.trips),
            value(belt.average),
            value(belt.most),
            percent(belt.blocked)
        );
    }
    let _ = write!(
        text,
        "\nLeft the model: {}\nTime in system (s): {}\n",
        value(summary.left),
        value(summary.time_in_system)
    );
    if let Some(used) = summary.used {
        let _ = writeln!(text, "Became part of another: {}", value(used));
    }
    if let Some(lost) = summary.lost {
        let _ = writeln!(text, "Reneged and left: {}", value(lost));
    }
    for (i, of) in summary.types.iter().enumerate() {
        let before = if i == 0 { "\n" } else { "" };
        let _ = writeln!(
            text,
            "{before}Type {}: {} of {} left the model, after {} s",
            of.id,
            value(of.left),
            value(of.created),
            value(of.time_in_system)
        );
    }
    for (i, state) in summary.states.iter().enumerate() {
        let before = if i == 0 { "\n" } else { "" };
        let _ = writeln!(
            text,
            "{before}State {} of {}: {} came in and stayed {} s, {} in it on average, {} at most, {} % left in it",
            state.id,
            state.of,
            value(state.entered),
            value(state.time),
            value(state.average),
            value(state.most),
            percent(state.share)
        );
    }
    for (i, tally) in summary.tallies.iter().enumerate() {
        let before = if i == 0 { "\n" } else { "" };
        let (block, name, count) = (&tally.block, &tally.name, value(tally.count));
        let average = (tally.value).map_or(String::new(), |it| format!(", average {}", value(it)));
        let _ = writeln!(text, "{before}{name} at {block}: {count}{average}");
    }
    for (i, it) in summary.statistics.iter().enumerate() {
        let before = if i == 0 { "\n" } else { "" };
        let (say, unit): (&dyn Fn(Kpi) -> String, _) = match it.shows {
            "time" => (&value, " s"),
            "share" => (&percent, " %"),
            "money" => (&value, currency),
            _ => (&value, ""),
        };
        let _ = write!(text, "{before}{}: {}{unit}", it.id, say(it.average));
        if let Some(count) = it.orders {
            let _ = write!(text, " on average, of {}", value(count));
        }
        if let Some([_, _, most]) = it.below {
            let _ = write!(text, ", 95th percentile {}{unit}", say(most));
        }
        if let Some(within) = it.within {
            let _ = write!(text, ", {} % in target", percent(within));
        }
        text.push('\n');
    }
    if let Some(costs) = &summary.costs {
        let _ = writeln!(
            text,
            "\nTotal cost: {}{currency}, {} per completed entity\n\n{:<20}{:>18}{:>18}{:>18}{:>18}{:>18}",
            value(costs.total),
            value(costs.each),
            "Cost",
            "Busy",
            "Idle",
            "Entities",
            "Holding",
            "Total"
        );
        let mut row = |name: &str, all: [Kpi; 5]| {
            let _ = write!(text, "{name:<20}");
            for it in all {
                let _ = write!(text, "{:>18}", value(it));
            }
            text.push('\n');
        };
        for it in &costs.rows {
            row(&it.id, [it.work, it.idle, it.orders, it.keep, it.total]);
        }
        let all = [costs.work, costs.idle, costs.orders, costs.keep];
        row("Whole model", [all[0], all[1], all[2], all[3], costs.total]);
        for it in &costs.rows {
            if let Some(budget) = it.budget {
                let over = it.total.mean.map(|mean| mean - budget);
                let _ = writeln!(
                    text,
                    "Budget of {}: {budget:.2}, difference {:+.2}",
                    it.id,
                    over.unwrap_or(0.0)
                );
            }
        }
    }
    text
}
