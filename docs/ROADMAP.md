# Roadmap

**Current milestone: 3.9.** 3.8, 3.8c, 3.8d and the files of 3.8b are built. What follows is in [Order from here](#order-from-here). Phases 1 to 3, 4.1 and 4.2 are built, except for 3.9 and 3.10, which were added in the last days of December 2026. What else is left needs other computers or other people: measurements on real machines (0.4, 0.5, 1.5, 3.7), three people who try lesson 1 (1.6), somebody new who compares fleets in the warehouse (3.7), and release 0.1 alpha. Update this line when a milestone closes.

Each milestone is a vertical slice with a "Done when" test. Finish one before starting the next. Split a milestone into tasks small enough for one Claude Code session; keep the task list in this file under the milestone.

Full parity with a mature commercial tool is a map, not the first release. The order below gets one audience (warehouse and manufacturing analysts) to a useful tool first, then widens.

## Order from here

The numbers say where a milestone belongs, not when it is built. Milestones with a star were added on 30 December 2026.

| Order | Milestone | Why at this point |
| --: | :-- | :-- |
| 1 | 3.9, after 3.8 and 3.8b to 3.8d | Finishes what is begun. The database servers of 3.8b wait for the desktop app (5.1) |
| 2 | 3.10* Realistic fleets and cranes | Analysts judge a warehouse tool by this first, so it comes before they are asked |
| 3 | Release 0.5 beta, with five analysts | Their answers may change the order of everything below |
| 4 | 3b.1* Ride along | Small, and the film (5.4b) needs its cameras |
| 5 | 3b.2* Commands for tools, and downloads | Assistants and Python need the same commands, and something to install |
| 6 | 3b.3* AI assistants | The smallest use of those commands, and it needs no code from the user |
| 7 | 3b.4* Realistic models | Before agents, who need people to look at, and before the film |
| 8 | 3b.5* Python, first part | Builds on the same commands, with results as tables |
| 9 | 4.3 to 4.6 | Agents, system dynamics and hybrids, as planned |
| 10 | 5.1, 5.2, 5.2b* Python, second part | Optimisation first in the studio, then the same goals and limits from Python |
| 11 | 5.3, 5.4, 5.4b* Film | A film is made from a recording, with the cameras and models from before |
| 12 | 5.5, 5.6, release 1.0 | As planned |

## Phase 0: Prove the risky parts

Throwaway code is fine here; the findings are the output. Record each result in `docs/adr/`.

**0.1 Repository.** Cargo and pnpm workspaces, the commands listed in `CLAUDE.md`, CI on Linux, Windows and macOS, licence checks (`cargo-deny` plus an npm checker), clippy `disallowed-methods`. Set package names as described in `CLAUDE.md`.
- Done when: `pnpm check && pnpm test` passes on all three systems from a clean clone.
- Tasks:
  - [x] Repository basics: pinned versions, licences, README, line endings
  - [x] Rust workspace: `sim-schema`, `sim-core`, `sim-wasm`, ban on platform maths
  - [x] pnpm workspace: studio page that loads the WASM module, `schema-types`
  - [x] Tool scripts: `pnpm bootstrap`, WASI SDK download
  - [x] Type generation with a stale-file check
  - [x] `check`, `test`, `test:golden`, `test:e2e`, `bench`
  - [x] CI workflow
  - [x] CI passes on Linux, Windows and macOS

**0.2 Luau in the browser.** The riskiest dependency, so it goes first. Build a small Rust crate with `mlua` (`luau`, `vendored`) for `wasm32-unknown-unknown` and call it from a page. Start from `docs/wasm32.md` and `tests/wasm/` in the `mlua` repository. Details and known problems: `ARCHITECTURE.md` section 6.
- Done when, with a release build in a Web Worker:
  1. Rust exports made with `wasm-bindgen` and Luau calls work in the same module, in current Chrome, Firefox and Safari, and in Tauri on Windows, macOS and Linux.
  2. A script error and an exceeded time or memory limit both return a normal error, and the engine keeps running.
  3. A million calls with allocations on both sides show no corruption or steady memory growth.
  4. CI builds it from a clean clone on Linux, Windows and macOS with one command.
  5. Speed, module size and minimum browser versions are recorded.
- If only `wasm-bindgen` fails: try plain `extern "C"` exports with a thin hand-written JavaScript layer before giving up.
- If any point still fails: switch to Rhai, record why in an ADR, and update D14. Do not run Luau in a separate WASM module; the cost per call removes its advantage.
- Tasks:
  - [x] `sim-script` crate: compile, call, limits, errors, reduced globals
  - [x] WASM build with the WASI SDK, from one command
  - [x] System calls answered in Rust, message for old browsers
  - [x] Test page (`spikes/luau`) with checks and speed tests in a worker
  - [x] Chrome, Firefox and Safari runner; Tauri test app
  - [x] CI passes on Linux, Windows and macOS, with every browser and Tauri
  - [x] Results recorded in `docs/adr/0002-luau-in-the-browser.md`

**0.3 Determinism.** A minimal clock, queue, named streams and exponential sampler, plus a Luau script that uses maths, random draws and table iteration, built native and as WASM.
- Done when: 10 million events give the same trace hash on Linux, Windows, macOS ARM and WASM.
- If not: find the first differing event, and widen `sim_core::math` (or the script API) until hashes match.
- Tasks:
  - [x] Clock and event queue: ties, cancelling, livelock guard
  - [x] Named random streams and exponential sampler
  - [x] Script maths and `math.random` go through our library and streams
  - [x] Patched Luau (`vendor/`): table order, addresses and weak tables
  - [x] 10 million events, native and WASM, with a report of the first difference
  - [x] CI passes on Linux, Windows and macOS
  - [x] Results recorded in `docs/adr/0003-determinism.md`

**0.4 Rendering.** 10,000 entities moving along paths from synthetic motion segments, in one orthographic and one perspective view. The floor in `UX.md` depends on this renderer, so the scene also has 300 default tiles with links and HTML labels.
- Done when: budgets in `ARCHITECTURE.md` section 10 are measured in Chrome, Firefox, Safari, and Tauri on Windows, macOS and Linux, with WebGPU and with WebGL 2.
- If WebGPURenderer misses on the fallback: use `WebGLRenderer` for v1 and hide it behind the renderer package.
- Tasks:
  - [x] Motion segments, paths and the test scene in Plan and 3D (`spikes/rendering`)
  - [x] Three renderers side by side: WebGPU, its WebGL 2 fallback, `WebGLRenderer`
  - [x] Frame times, main-thread time and a check of the picture
  - [x] Chrome and Firefox runner; address to open by hand on a real machine
  - [ ] CI passes on Linux, Windows and macOS, with every browser and Tauri
  - [ ] Budgets measured on real GPUs: the reference laptop, a Mac, Tauri on each system
  - [ ] Renderer chosen, and results recorded in `docs/adr/0005-rendering.md`

**0.5 Throughput.** Source, Queue, Delay and Sink with 10,000 entities inside, in a worker, once with native values and once with a Luau script in every Delay.
- Done when: events per second are recorded for WASM and native, and pause answers within 100 ms.
- If scripts still exceed half the run time in the scripted case: schedule native compilation of the arithmetic subset (`ARCHITECTURE.md`, end of section 6) for Phase 4.
- Tasks:
  - [x] Model with blocks that refuse and wake, checked against theory (`sim_core::throughput`)
  - [x] Same trace with native values and with a script, native and WASM
  - [x] Worker page with run and pause (`spikes/throughput`), measured in Chrome and Firefox
  - [x] Native benchmark in `pnpm bench`
  - [x] Scripts exceed half the run time in the browser: milestone 4.6 added
  - [ ] CI passes on Linux, Windows and macOS, and its numbers are in `docs/adr/0007-throughput.md`

## Phase 1: One queue, end to end

The features agreed for the studio are listed in [STUDIO_FEATURES.md](STUDIO_FEATURES.md), each with its milestone. Read the rows of a milestone before starting it, and tick them as they work in the studio.

The UI is designed in Claude Design before it is built (`design/README.md`, "Changing the design"). A UI task starts when its design is agreed.

**1.1 Schema and compiler.** Document types for Source, Queue, Delay, Service, ResourcePool, Sink; units; `ValueSource`; diagnostics; migrations; type generation. `BlockSpec` as described in `ARCHITECTURE.md` section 3, for these six blocks. Connections with drawn or typed distance, nodes and turning points. Start and stop time of the run.
- Done when: a hand-written `model.json` compiles, ten broken variants each give an error naming the right element, and moving a block, a node or a turning point changes the compiled link length.
- Tasks:
  - [x] Documents: units, `ValueSource`, six blocks, connections, layout, run period (`sim-schema`)
  - [x] `BlockSpec` for the six blocks, tested against the document types
  - [x] Loading with migrations; every problem names its element
  - [x] `sim-compiler`: checks, link lengths, flat program for the engine
  - [x] Generated TypeScript types and `block-specs.json`
- Not in the format yet, although the prototype shows them: "by chance" routes and "highest priority" order (2.1), and tables, schedules, logic and scripts as a value (from 2.1).

**1.2 Engine.** Offer/accept protocol, incoming and outgoing capacity, travel time on connections, state times, resource requests, distributions, `sim-stats` basics.
- Done when: M/M/1 and M/M/3 match theory inside a 95% interval over 30 replications, and conservation holds on 1,000 random models.
- Tasks:
  - [x] `sim-stats`: levels over time, observations, confidence intervals
  - [x] Samplers: uniform and triangular beside exponential
  - [x] Blocks, links with travel time, shared pools (`sim_core::engine`)
  - [x] Hand-worked traces, M/M/1 and M/M/3, 1,000 random models checked after every event

**1.3 CLI.** `jamlong run model.json --replications 30 --seed 42 --json`.
- Done when: the CLI and a WASM test print identical KPIs.
- Tasks:
  - [x] `sim-experiments`: replications and their summary with confidence intervals
  - [x] `jamlong run`, on all processor cores, as a table or JSON
  - [x] `pnpm test:golden` compares the CLI, WASM and the stored results of every example

**1.4 Studio.** The workspace in `UX.md`, in Plan view: floor with default tiles and links, movable nodes and turning points, Objects and Details panels generated from `BlockSpec`, collapsible panels, menu bar, right-click menu and shortcuts, quick add, resizing, the three line types, undo/redo, autosave, problem strip, outline, run controls (run, pause, stop, fast-forward, step), start and stop time, status bar, logo. Parts are named as in `docs/design/COMPONENTS.md`. All colours, sizes and type from one token file.
- Done when: a Playwright test builds M/M/1 from an empty floor, runs it, undoes every step and redoes them, and every row for 1.4 in `STUDIO_FEATURES.md` is ticked.
- Tasks:
  - [x] `sim-wasm`: a run that the studio controls, with live counts
  - [x] `packages/engine-host`: the engine in a worker; an edit during a run replays the same period
  - [x] `packages/renderer`: one scene for Plan and 3D; its links have the length that the compiler measures (shared fixture)
  - [x] Document store with undo, autosave, `.jamlong` files, copy and paste between windows
  - [x] Floor, Objects, Details, menus, keys, outline, run controls, status bar, About
  - [x] Speed, timeline and jumping to a time came early from 1.5, because a run is of little use without them
  - [x] Browser tests: build M/M/1, run it, undo and redo every step

**1.5 Live view.** Moving orders, workers, zones and status lights; the 3D camera with default tiles; live charts; the Output tab; timeline; clock to the millisecond with jump to a typed time; the Runs tab with scenario names and replay; speed control; offline PWA. Licence texts of every library in the build, generated and shown from the About window, with a link to the source code.
- Done when: the single-server template runs with the network off in Plan and 3D, the UI budget holds, and every row for 1.5 in `STUDIO_FEATURES.md` is ticked.
  - [x] Orders, workers, rings and lights move; places in a zone are marked when it has a limit
  - [x] Results with a chart, Output with filters and search, Runs with scenarios, comparison and replay
  - [x] Works with the network off, and lists the licences of everything it contains
  - [ ] The UI budget on a laptop with an integrated GPU; the numbers so far are in ADR 0005

**1.6 Interactive documentation.** `packages/learn` with `<LiveModel>`, `<Predict>` and the lesson runner; the website; generated block reference; lessons 1 and 2; deployment to GitHub Pages.
- Tasks:
  - [x] Lessons as data, with checks that look at the model and its results
  - [x] Lesson panel in the studio, resumable, with hints and "Do it for me"
  - [x] An automated run finishes lessons 1 and 2
  - [x] `<LiveModel>` and `<Predict>`, with a picture and text without scripts
  - [x] Website with quick start, guides, concepts, examples and generated reference
  - [x] `pnpm docs:check`: object pages, examples, links, basic accessibility
  - [x] Publishing workflow, switched off until the owner turns on GitHub Pages
  - [ ] Three people who have never used the app finish lesson 1
- Done when: an automated run completes both lessons, `pnpm docs:check` passes, and three people who have never used the app finish lesson 1 without help.

**Release 0.1 alpha.** Public demo with two templates and the docs website.

From here on, every phase includes its lessons and reference pages from `DOCUMENTATION.md`. A phase is not done while they are missing.

## Phase 2: A trustworthy process simulator

**2.1** Remaining objects of the default library (`UX.md`, "Default models"), entity types and attributes, queue policies, reneging. Objects that need another part of the engine come with it: Schedule and Downtime in 2.2, Send, Attach, Detach, Prepare and Wrap up in 3.9 (they were planned for 3.3), Storage, Store and Retrieve in 3.5.

- Tasks:
  - [x] 19 objects for routing, grouping, workers, timers and zones, each with a page and an example
  - [x] Numbered links, for objects that tell their links apart
  - [x] Types with a colour and attributes; attributes decide times, order, exits and patience
  - [x] Order by the highest or lowest value, and orders that give up waiting
  - [x] Results for each type
- Done when: every object above has a hand-worked or theoretical check, random models that mix them lose no entity, and each runs in an example with fixed-seed results.

**2.2** The Schedule and Downtime objects: schedules, shifts, failures, maintenance, setups, preemption.

- Tasks:
  - [x] Schedule: workers, pools, gates and arrivals that change during the day
  - [x] Downtime: breakdowns and maintenance, by the clock or by time worked, with a repair crew
  - [x] Setup only when the type changes, and urgent orders that interrupt work
  - [x] Live numbers, results, log lines and drawing for all of them
  - [x] Lesson 3, a guide, and six examples
- Done when: availability, preemptive priority and arrivals at a varying rate match theory, random models that mix them lose no entity, and each runs in an example with fixed-seed results.

**2.3** Subsystems with parameters and ports; "Group into subsystem"; reusable blocks saved to a project library.

- Tasks:
  - [x] Subsystems in the file format, with doors and settings for each copy, at any depth
  - [x] The compiler puts the inside in the place of each copy, so the engine needs no change for them
  - [x] Group, ungroup, open, copy between models; selecting several objects
  - [x] Live numbers, chart, Output and motion inside each copy
  - [x] Lesson 6, a guide, three object pages, and five examples
- Done when: a model with subsystems gives the same results as the same model drawn out, grouping and ungrouping keep every travel time, and a subsystem inside another one runs in an example with fixed-seed results.

**2.4** Advanced logic (`UX.md`, "Building logic"): presets, the logic pop-up with instant steps, the script view with completion, inline errors and conversion both ways, Validate, then timed steps. Build in that order.
- Done when: "send rush orders to the shortest queue, otherwise the nearest" is drawn as a flowchart, saved, reopened and edited without typing code, and the script generated from it gives the same trace hash and converts back to the same diagram. A process flow that seizes a worker, waits and releases passes the same tests as the Service block.
- Built: decision, chance, set, count, record, write, send, wait, seize and release, in diagrams; everything instant also in scripts. Open, for when a template needs them: Switch, table lookup, find best or all, for each, while, wait until, create, remove, messages, a script step inside a flow, and flows that several objects share. Breakpoints on a step belong to 2.6.

**2.5** Experiments: worker pool, replications, warm-up, intervals, sweeps, Monte Carlo, paired comparison, cancel and resume.

- Tasks:
  - [x] `experiments.json`: scenarios that change settings of the model, also inside subsystems
  - [x] Statistics in `sim-stats`, checked against theory: paired differences, runs needed, warm-up suggestion
  - [x] A pool of workers with cancel and resume; `jamlong experiment` with the same numbers
  - [x] The experiment window: scenarios, ranges, comparison, spread of the runs, orders over time
  - [x] Lesson 5, a guide, a concept page and an example with a golden of its experiment
- Done when: the browser, the CLI and native code give the same numbers for the same experiment, an experiment can be cancelled and taken up without repeating a run, and lesson 5 can be finished in the browser.
- Open: objectives and optimisation (later phase), and random values for a setting in each run. Monte Carlo is many runs with other random numbers, shown as a histogram.

**2.6** Entity inspector, breakpoints, trace viewer, model tests, CSV, HTML report.

- Tasks:
  - [x] Follow one order: what it is, where it is, everything that happened to it, and back to any of these moments
  - [x] Stops at events of an object, at the next event of one order, and at a step of a diagram; none of them changes the run
  - [x] `tests.json`: ranges for averages of the experiment, checked in Rust for the studio and `jamlong test`
  - [x] CSV out of every table, CSV into a Schedule, and a report as one HTML file
  - [x] The call-centre and production-line templates, offered in the studio, with tests that run in `cargo test`
  - [x] Guides for finding out why, for tests, and for tables and reports
- Open: tables inside the model and their lookup in logic, now in 3.8. Stops at a line of a script.
- Phase done when: the call-centre and production-line templates each use subsystems, shifts, failures and a two-scenario comparison, all built without a script, and their model tests pass in CI.

## Phase 3: Layout, 3D and material flow

**3.1** Layout tools on the floor: path networks, nodes, areas, dimensions, plan underlay.

- Tasks:
  - [x] Paths with points where they meet, one way or both ways; a link can take the shortest way over them, and its length counts
  - [x] The same route in Rust, which measures it, and in TypeScript, which draws it, with one fixture and a check against trying every way
  - [x] Areas with a name and a colour, and measurements, which never change a result
  - [x] A picture of the building below the model, put to scale with one known length, saved in the `.jamlong` file
  - [x] Example with one-way aisles, and a guide
- Vehicles and people that move freely over the paths come with the transport kernel (3.3).

**3.2** Picture and `.glb` import with triangle report and simplification, starter asset set with clear licences (CC0 or our own), heatmaps.

- Tasks:
  - [x] Pictures and `.glb` models for objects, read in a worker, with a report of their triangles and a choice of detail
  - [x] Ten starter models of our own, made of boxes, so they need no files and no other licence
  - [x] Heatmaps of waiting, busy and trips, from the live numbers of the engine
  - [x] Pictures and models of the open project in IndexedDB, because the local storage is too small
  - [x] Lesson 8, Find the bottleneck, with its examples, and a guide
  - [x] Limits on drawing, output and computing, so that the studio never freezes, with measurements ([`LIMITS.md`](LIMITS.md)); added at the owner's request
- Textures become colours at the corners of triangles. Models for types of orders and for workers are not done; they can come with the vehicles of 3.3.

**3.3** Transport kernel: free movement, networks, fleets, dispatch rules, charging.

- Tasks:
  - [x] Fleet, an object whose vehicles carry the orders of the links that name it
  - [x] The way without a load, over the paths or straight, with the same route as the links
  - [x] Rules: whom to fetch next, which vehicle to send, and where to wait without work
  - [x] Batteries, chargers, and charging at the Fleet
  - [x] Vehicles on the floor with their loads, in 2D and 3D, with models of a forklift, a robot and a person with a cart
  - [x] Results of each Fleet, measures for experiments and tests, and lines in the output
  - [x] Checks against hand-worked trips and a closed-form answer, two examples and a guide
- Vehicles have one speed. They pass through each other unless they keep apart (3.6). A Fleet has no Schedule and no Downtime yet, and works on one floor.
- The Fleet's form and the vehicles were built before a design in Claude Design.

**3.4** Conveyor kernel.

- Tasks:
  - [x] A link can be a conveyor, with room for each order and a speed
  - [x] Orders keep their order and close up, or the whole conveyor stops, as two kinds of real ones do
  - [x] Orders wait on it until the next object has a use for them, also through the doors of a subsystem
  - [x] Merges, diverts and stations from the objects that exist already
  - [x] Conveyors on the floor with their orders, in 2D and 3D
  - [x] Results of each conveyor, measures for experiments and tests, and lines in the output
  - [x] Checks against hand-worked traces and a simulation in small steps, an example and a guide
- All orders on a conveyor need the same room. It has no Downtime and no acceleration, and nothing can join it halfway.
- The form of a conveyor and its drawing were built before a design in Claude Design.

**3.5** Storage kernel, with the Storage, Store and Retrieve objects.

- Tasks:
  - [x] Storage: racks on one or both sides of an aisle, with stock at the start, and rules for where to put and what to take
  - [x] Store and Retrieve, on demand or by itself, for any order, the same type or one type
  - [x] Machines that lift while they move or standing still, with a rule for what to do next, or nobody
  - [x] Racks, stored orders and machines on the floor, in 2D and 3D
  - [x] Results of each Storage, measures for experiments and tests, and lines in the output
  - [x] Checks against hand-worked traces and the formulas of Bozer and White, an example and a guide
- Places hold one order each. Machines pass each other in the aisle, and wait where they are. A Storage has no Schedule and no Downtime, and pool workers cannot be its machines.
- Tiles, colour and symbols are from the design. The racks, the machines and the forms were built before a design in Claude Design. In the prototype a Store has a way out; here orders stay in the Storage until a Retrieve takes them.

**3.6** Traffic reservation, deadlock detection and display.

- Tasks:
  - [x] A Fleet whose vehicles keep apart, with the room that each needs
  - [x] Path sections, crossings and narrow aisles that a vehicle gets before it drives in, all at once or not at all
  - [x] Vehicles that take turns in a narrow aisle, and let others go first who waited longer
  - [x] Deadlocks found the moment they arise, with the vehicles by number, in a run and in an experiment
  - [x] Lanes, vehicles that are held up, and vehicles that are stuck, on the floor in 2D and 3D
  - [x] The share of time held up, in results, experiments, tests and the CLI
  - [x] Checks against hand-worked traces, a known rule for traffic on a ring, and an independent search on random roads; an example and a guide
- Vehicles do not take another way around a jam. Nobody is in the way beside a path, and who gets on or off a path does not hold up the other lane. All Fleets of a floor keep the largest room of them.
- A deadlock ends the run. It is found, not avoided, except that vehicles which only let others go first go themselves.
- The new settings, the lights and marks on the floor were built before a design in Claude Design.

**3.7** Warehousing and manufacturing packs, made only from kernels and blocks.

- Tasks:
  - [x] A pack is a model file whose subsystems are its parts, so it runs and is tested like any example
  - [x] Warehousing: receiving dock, wave picking, batch picking, packing, shipping dock
  - [x] Manufacturing: workstation, machine with an operator, work cell, inspection with rework, assembly station
  - [x] Parts in the Objects panel and in search; one that was added belongs to the model and can be changed
  - [x] The template Warehouse, with an experiment and tests, and a warning where only one order at a time can call a vehicle
  - [x] Names on the floor that do not cover each other, and stored orders that are drawn again only when they change
  - [x] Every part checked against results worked out by hand; lesson 7 with its examples, a guide, and a page for each pack made from the pack itself
- Of the phase test below: the template has no scripts, gives the same results natively and in WASM, and runs at the full rate of a 180 Hz screen on a fast computer ([`LIMITS.md`](LIMITS.md)). **Not done:** a measurement on the reference laptop, and somebody new with a clock.
- Robots and a bill of materials with several levels are not in the manufacturing pack. They are in 5.5.
- The groups of the packs, their wider tiles and the names that hide were built before a design in Claude Design.
- Phase done when: the warehouse template (receiving, putaway, picking, packing, shipping, 30 vehicles, 10,000 stored loads plus moving entities) meets the frame-rate and determinism budgets, the whole template contains no scripts, and someone new to the tool changes the fleet size and compares results in under five minutes.

**3.8** Real input data: what an analyst needs to put their own numbers into a model. Found by comparing with AnyLogic and Simio, which both have most of it.

- Tasks:
  - [x] Design in Claude Design, agreed before the UI is built: for distributions, runs over several days, the bottom bar with its calendar, and the three tabs Workspace, Definitions and Database with everything in them, and costs with currencies and reports
  - [x] Distributions: normal, lognormal, gamma, Erlang, Weibull, Poisson, and a list of the user's own values with how often each occurs. Times cannot be negative. A setting holds the function as text, or a formula with several, and the Details form reads and writes it
  - [x] Runs over several days: the start and stop of a run have a day, and the clock, timeline, results and output show it
  - [x] Three tabs. What a model is made with moves out of Details into Definitions: Settings, Inputs (now Parameters), Order types (now Entity types), Attributes, Variables, Functions, Schedules, Arrival rates, Object groups and Statistics
  - [x] Schedules and arrival rates for a week, with single days such as holidays, in the format and the engine. They belong to the model and are no longer objects on the floor
  - [x] Attributes that are a time, a yes or no, one of several choices or a text, with a default
  - [x] Inputs in logic, and as something that an experiment varies. Variables that logic changes during a run
  - [x] Object groups: measured, stopped and chosen as one. Only objects on the floor of the model, not those inside a subsystem
  - [x] Tables inside the model, filled by hand or from CSV, with lookup in settings, logic flows and scripts
  - [x] Arrivals from a table: each row is an order, with its time, type and attributes
  - [x] Statistics that the user defines: times, levels and formulas, with percentiles and a target, in Results, experiments, tests and the CLI
  - [x] Costs: for each hour of a worker, machine or vehicle, for each order, and for each use, added up in the results and usable as a measure in experiments and tests. A currency for each amount, with rates typed in the model, and seven built-in reports
  - [x] A migration of the format, an example, a lesson or guide, and reference pages. Done for distributions: format version 2, the example `parcel-desk`, and the guide "Use your own times and numbers". Done for definitions and tables: format version 3, the example `order-list`, the guide "Run the model with your own order list", and the page "Definitions and Database". Done for costs: the example `order-costs`, the guide "See what an order costs", and the page "Costs". They only add optional fields, so the format needs no migration
  - [x] Three business cases that use these features together, as templates with an experiment and tests: `online-shop`, `furniture-workshop` and `support-centre`
- Done when: each sampler has a golden test and matches its moments and a goodness-of-fit test, a Service with gamma times matches the M/G/1 formula, a run of two weeks with a free day matches a hand-worked trace, statistics match a hand-worked trace, costs match a hand-worked example, and an order list from CSV runs in an example without a script.
- Excel files and fitting a distribution to data stay in 5.3.
- Parts of Definitions that come later are not shown before they work: setup times (to be decided), events, messages and agent types (4.3), curves (4.4), distributions with a name (5.3), materials and recipes (5.5).

**3.8b** Databases outside the model. Part of the design agreed for 3.8, and a milestone of its own because it needs a connection from each host.

- Tasks:
  - [x] Files in the browser: SQLite, and CSV that is read again. The desktop app will use the same, with its own access to files
  - [ ] Servers in the desktop app: PostgreSQL, MySQL and SQL Server, only to read. The password stays on the computer, and opening a model never connects by itself. Built with the desktop app (5.1), because a browser cannot reach a server
  - [x] The tree with databases, tables and columns, and a copy of a table in the model, with a condition and "Copy again"
  - [x] The example `orders-from-database`, the guide "Take orders from a database", and the reference page
- Done when: a table of a database becomes orders in a run, the run gives the same trace without the connection, and nothing in the model file holds a password.

**3.8c** A smoother studio for any process. Asked for by the owner on 29 December 2026, who agreed the design the same day.

- Tasks:
  - [x] Design in Claude Design, agreed before the UI is built, with a list of all words and movements in `design/prototype/Terms.dc.html`
  - [x] The words of simulation in settings, results, formulas and reference pages: entity, ranking rule, capacity, utilisation. Format version 4: `order.` became `entity.` in formulas and scripts, and older models are changed when they are opened. No result and no golden hash changed
  - [x] Every location is one field, (x, y)
  - [x] The 3D view turns and tilts freely, with a compass
  - [x] Small animations, none of them when the system asks for less motion
- Done when: every example gives the same results as before, a model of version 3 opens and runs the same, and the whole studio works by keyboard and with reduced motion.

**3.8d** Several models open at once. Asked for by the owner on 31 December 2026, who agreed the design the same day.

- Tasks:
  - [x] Design in Claude Design, agreed before the UI is built
  - [x] A tab for each open model, with its own selection, view, undo steps, runs, results and databases. Nothing that is opened replaces a model with work in it
  - [x] A mark for changes that are in no file, and a question before a model with such changes is closed
  - [x] A run or an experiment waits while another model is in front
  - [x] Every open model is there again after the browser was closed, with its pictures and its mark, also when two windows are open
- Done when: two models that share their IDs never mix, a run goes on from where it was left, and no way of opening or closing a model loses work without a question.

**3.9** Objects of the default library that are still missing: Send, Attach, Detach, Prepare and Wrap up.

- Tasks:
  - [ ] What each of them does with pool workers and with Fleets, written down in `ARCHITECTURE.md`, and their design agreed
  - [ ] The five objects, each with a page and an example
- Done when: each has a hand-worked or theoretical check, random models that mix them lose no entity, and the library holds every object in `UX.md`, "Default models".

**3.10** Realistic fleets and cranes. Closes gaps that 3.3 to 3.6 left open.

- Tasks:
  - [ ] What happens to a load, a charger and the way ahead when a vehicle stops for a shift or breaks down, written down in `ARCHITECTURE.md`, and the design of the forms agreed
  - [ ] A Schedule and Downtimes for a Fleet and for the machines of a Storage, and Downtimes for a conveyor
  - [ ] Speeding up and braking, for vehicles and for machines in the racks, and a lower speed in corners. The motion segments have a place for it already
  - [ ] Several orders in one trip, for tugger trains and picking carts
  - [ ] Vehicles that need a driver from a Resource pool, and pool workers as the machines of a Storage
  - [ ] Results, measures for experiments and tests, an example and a guide. The template Warehouse uses shifts and breakdowns
- Done when: trips with acceleration match times worked out by hand, a fleet with breakdowns is available for the share that its mean times give, a vehicle that breaks down on a path holds up those behind it and never makes them stuck without a message, random models lose no entity, and models that use none of this keep their golden hashes.
- Not in it: another way around a jam, and rules that avoid deadlocks.

**Release 0.5 beta.** After 3.8, 3.9 and 3.10. Get feedback from at least five practising analysts before Phase 3b.

## Phase 3b: See it and connect it

Added at the owner's request on 30 December 2026. Nothing here changes a result: cameras and models are only looks, and assistants and Python are hosts beside the CLI, never inside the engine.

**3b.1** Ride along: a camera that goes with an entity or a vehicle.

- What exists: a click follows an order in Details, with a mark on the floor (2.6). The camera stays where it is, and vehicles cannot be followed. Camera bookmarks were planned for Phase 3 and are not built.
- Tasks:
  - [ ] Design in Claude Design
  - [ ] Vehicles and rack machines can be followed like orders, with what they do and carry
  - [ ] Three cameras: from the driver's seat, from behind, and from above. An order that changes to a vehicle, a conveyor or a rack keeps the camera, which passes over smoothly
  - [ ] Walking through the building at eye height, with the keyboard
  - [ ] Camera bookmarks, saved with the layout
- Done when: one order can be followed from arrival to shipping in the template Warehouse without the camera jumping or passing through a rack, at x1 and at x60, within the frame budget. With reduced motion the camera cuts and does not fly.

**3b.2** One set of commands for tools, and something to download.

- Tasks:
  - [ ] The commands that every tool shares, in Rust, on top of `sim-experiments`: read what a model holds, check it, change it by ID, run it, compare scenarios, and read results. The CLI uses them first
  - [ ] Changes are all or nothing, are checked before they are written, and come back as a list of what changed
  - [ ] Results as tables with fixed columns and units (runs, objects, entity types, statistics, events), as CSV and as Arrow or Parquet files. Brings the native part of Parquet forward from 5.3
  - [ ] The CLI as a signed download for Windows, macOS and Linux, made by CI
- Done when: a model is built from nothing, checked, run and compared from a terminal alone, its results are the same as in the studio, and the download runs on a clean computer of each system.

**3b.3** AI assistants, through the Model Context Protocol (MCP).

- Tasks:
  - [ ] `jamlong mcp`: a server on the user's own computer, over standard input and output, that offers the commands of 3b.2
  - [ ] The reference of objects, formulas and scripts as something an assistant can look up, made from `BlockSpec` like the website
  - [ ] It only sees the folder it was started with, never connects to a network by itself, and shows each change before and after. Text inside a model is data and never an instruction
  - [ ] Results come with their number of runs and confidence interval, so that an assistant cannot pass off one lucky run as an answer
  - [ ] A guide, and a set of tasks with known answers that measures how often an assistant gets them right
- Done when: an assistant builds the single-server model from a description, its waiting time matches theory within the interval, it finds the bottleneck of the template Warehouse, and a model with hostile text in its notes makes it do nothing else.
- Any assistant that speaks MCP works. The studio stays complete without one. A chat inside the studio is not part of this.

**3b.4** Realistic models for general use, in the app from the start.

- What exists: ten models made of boxes (3.2), and import of `.glb` without textures.
- Tasks:
  - [ ] Design in Claude Design: one look for all of them, realistic in shape and material, in both themes
  - [ ] Materials and textures in the renderer, for supplied models and for the user's own, with a limit on their size
  - [ ] Three levels of detail for each model, chosen by distance, and the plain tiles where a computer is too slow
  - [ ] About forty models. Vehicles: forklift, reach truck, pallet truck, tugger train, transport robot, truck. Building: rack, rack crane, conveyor, dock door, packing table, machine, robot arm, desk, counter. Loads: pallet, carton, tote, roll cage. People who walk, stand, carry and drive
  - [ ] Every object, vehicle and entity type can use them, and a Fleet, a Storage and a conveyor choose a fitting one by themselves
  - [ ] A list with source and licence of each model, checked by `pnpm check`. Only CC0 or our own
  - [ ] They load after the studio, not with it, and are kept for use without a network
- Done when: the template Warehouse runs with realistic models at 60 frames per second on the reference laptop with 10,000 entities, the first load stays under 3 MB, all of the models together stay under 25 MB, and everything shows with the network off.

**3b.5** Python, first part: build, run and read models.

- Python is a host like the CLI. A new thin crate, `sim-python`, uses PyO3 on top of the commands of 3b.2. The engine never calls Python, so a run stays repeatable and as fast as before, and the studio never needs Python.
- Tasks:
  - [ ] The package `jamlong` for `pip`, with ready builds for Windows, macOS and Linux
  - [ ] Structure: make and change models in Python, with the names and checks of the file format, and types that an editor can complete
  - [ ] Pipeline: orders and tables from pandas, Polars or a database into a model, and results back as Arrow tables without a copy. Runs use all cores and do not hold up other Python code
  - [ ] Data to and from SimPy and other simulators, as tables of arrivals and results
  - [ ] A guide with notebooks that run in CI
- Done when: a notebook builds a model, runs 1,000 replications and draws the result; the numbers and the trace hashes are those of the CLI; and a table of a million events arrives in pandas or Polars in under a second.

## Phase 4: Agents, continuous models, hybrids

**4.1** Shared functions, and how long logic takes.

- Tasks:
  - [x] Functions of the model: logic with a name and inputs, as a diagram or a script, used by every object as a step or in a formula
  - [x] The same trace, whichever of the function and the logic that uses it is a diagram or a script
  - [x] An editor for functions, a list in Details, names that follow a change, and functions that come along with a copied object
  - [x] The time of the logic of each object, in the studio and in the CLI, measured in a run of its own
  - [x] Checks of both forms against each other on random functions, an example and a guide
- The logic-flow steps for agents (messages, neighbours, movement) moved to 4.3, where there are agents that can use them.
- Functions are given numbers only. A text such as a type is asked for with `entity.type`. There is no way yet to keep functions outside of a model, other than to copy an object that uses them.
- The list of functions, their editor and the window for the times were built before a design in Claude Design.

**4.2** Statecharts: editor, compiler, live state highlighting.

- Tasks:
  - [x] States of a type of orders, with states inside states, a way back to the last one, and arrows after a time, by chance, on a condition and on a message
  - [x] Steps on entering, on leaving and on the way, as a diagram or a script, with the same trace
  - [x] `entity.state`, `is_in` and `message` in logic; Select chooses by state
  - [x] An editor with `@xyflow/react`: drag to connect, to add and to group; undo; problems that lead to their place
  - [x] Live: orders in each state, how often each arrow was taken, the state of the followed order, colours on the floor, stops at a state
  - [x] Results of each state in the studio, the CSV file and the CLI, and measures for experiments and tests
  - [x] Checks against hand-worked traces, the balance of two states and the share that spoils in an M/M/1 line; an example in two versions, a guide and a reference page
- States belong to types of orders. Objects and populations of agents get them in 4.3, with lesson 9, which needs both.
- The time of the logic (4.1) counts the steps of states to the object whose logic set them off. Steps that a timed arrow sets off are not in it.
- The window with the states and its form were built before a design in Claude Design.

**4.3** Populations, messages, networks, space, neighbour queries, and the logic-flow steps for them.
**4.4** System dynamics: stock-and-flow editor, solver, table functions.
**4.5** Hybrid links: agents as entities, events that change stocks, thresholds that raise events.
**4.6** Native compilation of the arithmetic subset of scripts, sharing the instruction list of logic flows (`docs/adr/0007-throughput.md`).
- Phase done when: the epidemic, stock-and-flow and hybrid supply-chain templates pass the checks in `ARCHITECTURE.md` section 13, and 10,000 agents meet the budget.

## Phase 5: Version 1.0

**5.1** Desktop: native file access, `TauriHost`, Rayon experiments, signing, updates. The database servers of 3.8b.
**5.2** Optimisation and calibration with noisy objectives: replication-aware search, constraints, multi-objective front, sensitivity and design of experiments. Choosing the best of several scenarios with a stated certainty (ranking and selection), which adds runs only where they help.
**5.2b** Python, second part: optimisation with other tools.

- Tasks:
  - [ ] The goals, limits and ranges of 5.2 from Python, saved in the same `experiments.json`, so that the studio shows and repeats them
  - [ ] Ask and tell: another program proposes settings, Jamlong runs them with as many replications as they need, and gives back the mean and its uncertainty
  - [ ] Examples with a MILP solver, in both directions: a plan or a schedule from the solver is tested in the simulation, and what the simulation measures goes back as a limit for the solver. HiGHS and OR-Tools, neither shipped with Jamlong
- Done when: a staffing plan from a solver, which looks best on paper, is corrected by the simulation in a notebook, and the search of 5.2 and one from Python find the same best scenario on a problem with a known answer.

**5.3** Results explorer: DuckDB-WASM on demand with self-hosted extensions, Parquet, Excel, distribution fitting. A distribution taken from a table of the model, chosen under Variation. A Gantt view of what each worker, machine and order did over time.
**5.4** Record, scrub runs too large to replay, video export, read-only player.
**5.4b** Film: a recording made to be shown.

- Tasks:
  - [ ] Design in Claude Design
  - [ ] Shots on a timeline: the cameras of 3b.1 and its bookmarks, moves between them, cuts, and slow and fast motion
  - [ ] Depth of field, soft shadows, light by time of day, titles, and numbers from the results
  - [ ] Every picture is worked out for its moment of the simulation, however long that takes, so a slow computer makes the same smooth film
  - [ ] A suggested film of a run: the building, one order on its way, the bottleneck, the result
- Done when: a one-minute film of the template Warehouse in 1080p at 60 frames per second has no missing picture on the reference laptop, and making it twice gives the same pictures on the same computer.

**5.5** Supply-chain pack, materials counted as amounts, bill of materials with several levels, map view, DXF underlay. Lifts between storeys of a building, and robots for the manufacturing pack.
**5.6** Documentation review with real users, example gallery, accessibility audit, format frozen at `schemaVersion` 1 with a compatibility promise.
- Phase done when: every row in `FEATURES.md` marked 1 to 5 is demonstrated by an example, and all budgets pass.

## Phase 6: Specialist libraries

Separate kernels in any order, chosen by user demand: fluid and bulk, pedestrian, road traffic, rail. Each needs a published reference model to validate against before its UI is built.

## Phase 7: Ecosystem

Community packs, Python that decides during a run (for reinforcement learning, a solver in the loop, or a SimPy model running alongside), which stops the engine at each decision and so is slower, databases and live feeds, self-hosted run server, live collaboration.

## Open decisions for the project owner

| Decision | Needed by | Default if undecided |
| :-- | :-- | :-- |
| Trademark search for "Jamlong" | 0.1 alpha release | Keep the name; web, npm and crates.io searches on 27 Dec 2026 found no software using it |
| Lawyer's review of the licence choice, `CLA.md`, `TRADEMARK.md` and the logo licence (ADR 0006) | First outside contribution or paid service | No outside code is merged |
| MPL-2.0 packages inside Tauri, not on the allowed list (`CLAUDE.md`, invariant 10) | 5.1 | Accept them for the desktop app; MPL covers changes to its own files only |
| Licence of the Python package. It contains the engine, so it would be AGPL-3.0, and programs that import it and are passed on or hosted may fall under it too (ADR 0006) | 3b.5 | AGPL-3.0, with this question added to the lawyer's review. Other programs can always call the CLI |
| How real the supplied models look. `UX.md` asks for clean low-poly models, and imports lose their textures on purpose | 3b.4 | Realistic shapes and materials, few triangles. `UX.md` changes together with the design |
| UI languages beyond English | 0.5 beta | English only, strings ready for translation |
| Changing a setting during a run, and dragging the timeline back: replay the day from the start with the same seed, or apply changes from this moment | 1.5 | Replay, as in the prototype. A replay that takes long shows that it is catching up, and can be interrupted |
| Interface font: Barlow uses the SIL Open Font License, which is not on the allowed list (`CLAUDE.md`, invariant 10) | 1.4 | The system font. For the landing page alone, Barlow is agreed (ADR 0001) |
| First real model to rebuild as the reference case | Phase 3 | A generic pick-and-pack warehouse |
