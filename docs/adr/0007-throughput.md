# 0007: Throughput

Date: 28 December 2026. Milestone: 0.5. Status: proposed, until the reference laptop is measured.

## Question

Does the engine reach the events per second in `ARCHITECTURE.md` section 10 in a worker, also when every Delay runs a script, and does it pause within 100 ms?

## Test

`sim_core::throughput` has 100 lines of Source, Queue, Delay and Sink, with 10,000 entities inside, about 9,000 of them in a Delay. Arrivals exceed what the Delays let through, so blocks keep refusing and waking each other. An event is an arrival or the end of a Delay: two per entity, and one script call per two events.

The script computes the same formula as the native Delay, with one random draw and one logarithm. Both must give the same trace hash, natively and as WASM, so the difference in time is the cost of the script.

`spikes/throughput` runs the model in a worker as section 7 describes: 8 ms of work, one small message out, then a look at incoming messages. It pauses 20 times per case and times each answer from the main thread. The "slow script" case calls a loop of 50,000 steps, about 1 to 2 ms per call.

## Results

Release build. The desktop PC is an i7-14700 with Linux under WSL 2, much faster than the reference laptop. The other rows are GitHub runners, 27 December 2026. Median of five rounds in browsers; `cargo bench` for native.

| Host | Native values, events/s | Script in every Delay, events/s | Time that scripts add | Longest pause |
| :-- | --: | --: | --: | --: |
| Desktop PC, native | 8.6 M | 5.1 M | 41% | |
| Desktop PC, Chrome 159 | 7.5 M | 3.6 M | 51% | 9 ms |
| Desktop PC, Firefox 162 | 7.1 M | 3.2 M | 55% | 9 ms |
| Linux runner, native | 7.9 M | 4.6 M | 41% | |
| Linux runner, Chrome 159 | 6.4 M | 3.0 M | 53% | 8 ms |
| Linux runner, Firefox 162 | 5.8 M | 2.7 M | 54% | 9 ms |
| Windows runner, native | 4.7 M | 2.2 M | 53% | |
| Windows runner, Chrome 159 | 4.0 M | 1.8 M | 54% | 11 ms |
| Windows runner, Firefox 162 | 3.3 M | 1.5 M | 56% | 9 ms |
| macOS runner, native | 3.4 M | 2.1 M | 38% | |
| macOS runner, Chrome 159 | 3.0 M | 1.4 M | 53% | 11 ms |
| macOS runner, Safari 27.2 | 2.8 M | 1.6 M | 43% | 11 ms |

The budgets are 1 M native, 0.5 M WASM and 100 ms. Working in slices costs under 3%.

The reference laptop has not been measured.

## Findings

- The model has only what a block needs at least: two statistics, no resources, no output to a renderer. Real blocks will be slower, so the margin is needed.
- A Queue must keep offering until it is refused or empty. The first version stopped after one entity, so nobody was waiting when the next place came free, and 2% of the flow was lost without any error. The block contract in milestone 1.2 needs a test for this: a free place and a waiting entity never exist together.
- `step(budget_ms)` must adapt how many events it runs between looks at the clock. A fixed number that suits fast events could overrun by seconds when each event runs a slow script.

## Decision

- Keep the loop of section 7, with slices of 8 ms.
- Scripts take more than half of the run time in every browser, and natively on Windows, so compiling the arithmetic subset to native instructions is scheduled as milestone 4.6. It is not urgent: scripted runs are far above the budget.
