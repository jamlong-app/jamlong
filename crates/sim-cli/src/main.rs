//! `jamlong`: runs models without a screen.

use sim_experiments::{Kpi, Summary, describe, prepare, replicate, summarise, to_json};
use std::fmt::Write;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::atomic::{AtomicU64, Ordering};
use std::{env, fs, thread};

const HELP: &str = "\
Runs a Jamlong model and prints its results.

Usage: jamlong run <model.json> [options]

The layout is read from layout.json in the same folder, if it exists.

Options:
  --replications <n>  Independent runs, for confidence intervals (default 1)
  --seed <n>          Start of the random numbers (default 42)
  --json              Print JSON instead of a table
  --help              Show this text
";

struct Options {
    model: PathBuf,
    replications: u64,
    seed: u64,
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
    if args.next().map(String::as_str) != Some("run") {
        return Err("The only command is: jamlong run <model.json>".to_owned());
    }
    let (mut model, mut replications, mut seed, mut json) = (None, 1, 42, false);
    while let Some(arg) = args.next() {
        let mut number = || {
            let text = args.next().ok_or(format!("{arg} needs a number"))?;
            text.parse::<u64>()
                .map_err(|_| format!("{arg} needs a whole number, not \"{text}\""))
        };
        match arg.as_str() {
            "--replications" => replications = number()?,
            "--seed" => seed = number()?,
            "--json" => json = true,
            other if other.starts_with('-') => return Err(format!("Unknown option {other}")),
            _ if model.is_some() => return Err("Give one model at a time".to_owned()),
            path => model = Some(PathBuf::from(path)),
        }
    }
    if !(1..=100_000).contains(&replications) {
        return Err("--replications must be from 1 to 100000".to_owned());
    }
    Ok(Options {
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
    let (program, warnings) = prepare(&model, &layout).map_err(|p| describe(&p))?;
    eprint!("{}", describe(&warnings));

    // Each thread takes the next number, so slow runs do not hold up the others.
    let next = AtomicU64::new(0);
    let threads = thread::available_parallelism().map_or(1, usize::from);
    let threads = threads.min(options.replications as usize);
    let work = || {
        let mut done = Vec::new();
        loop {
            let replication = next.fetch_add(1, Ordering::Relaxed);
            if replication >= options.replications {
                return done;
            }
            let report = replicate(&program, options.seed, replication);
            done.push((replication, report));
        }
    };
    let mut results: Vec<_> = thread::scope(|scope| {
        let threads: Vec<_> = (0..threads).map(|_| scope.spawn(work)).collect();
        (threads.into_iter())
            .flat_map(|t| t.join().expect("a run does not panic"))
            .collect()
    });
    results.sort_by_key(|(replication, _)| *replication);
    let reports = results
        .into_iter()
        .map(|(_, r)| r)
        .collect::<Result<Vec<_>, _>>()?;
    let summary = summarise(options.seed, &reports);
    Ok(if options.json {
        to_json(&summary)
    } else {
        table(&summary)
    })
}

fn table(summary: &Summary) -> String {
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
        "Busy (%)",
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
        let _ = writeln!(text, "{before}Gave up at {id}: {}", value(count));
    }
    for (i, outage) in summary.outages.iter().enumerate() {
        let before = if i == 0 { "\n" } else { "" };
        let (id, count, down) = (&outage.id, value(outage.count), percent(outage.down));
        let _ = writeln!(
            text,
            "{before}Downtime {id}: {count} times, {down} % of the time"
        );
    }
    let _ = write!(
        text,
        "\nLeft the model: {}\nTime in the model (s): {}\n",
        value(summary.left),
        value(summary.time_in_system)
    );
    if let Some(used) = summary.used {
        let _ = writeln!(text, "Became part of another: {}", value(used));
    }
    if let Some(lost) = summary.lost {
        let _ = writeln!(text, "Left because they gave up: {}", value(lost));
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
    for (i, tally) in summary.tallies.iter().enumerate() {
        let before = if i == 0 { "\n" } else { "" };
        let (block, name, count) = (&tally.block, &tally.name, value(tally.count));
        let average = (tally.value).map_or(String::new(), |it| format!(", average {}", value(it)));
        let _ = writeln!(text, "{before}{name} at {block}: {count}{average}");
    }
    text
}
