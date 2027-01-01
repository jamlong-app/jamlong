# Architecture

Facts marked "checked" were verified on 27 Dec 2026. Numbers marked "target" are goals to be proven in Phase 0.

## 1. Shape of the system

```text
 Document (JSON, edited in the UI)
      |  sim-compiler: resolve, flatten, type- and unit-check
      v
 Program (dense arrays, integer handles) ---> diagnostics back to the UI
      |  sim-core: run
      +--> motion buffers  --> renderer
      +--> live metrics    --> charts
      +--> results/events  --> sim-stats --> KPIs --> UI, report, CLI
```

The document is for people and Git: names, hierarchy, optional fields. The program is for speed: no strings, no hierarchy, everything pre-resolved. Keeping them separate lets each change without breaking the other.

`EngineHost` (TypeScript) is the only way the UI talks to an engine:

```ts
interface EngineHost {
  check(model, layout): Promise<Diagnostic[]>;
  load(model, layout): void;                    // replaces a run at the same time
  command(cmd: "run" | "pause" | "stop" | "fastForward" | "step" | "clear" | Speed | Jump): void;
  onFrame(cb: (frame: Frame) => void): Unsubscribe;
}
// Joined by motion buffers in 1.5, checkExperiment and evaluate in 2.5, stopAt, about and numberOf in 2.6,
// and log, readLog, limit, onSilence and restart with the limits of docs/LIMITS.md.
// The runs of an experiment have workers of their own: runJob(job) in the same package.
```

`WorkerHost` serves the web and the first desktop builds. `TauriHost` replaces it in Phase 5 with native speed and no UI change.

## 2. Decisions

| ID | Decision | Why |
| :-- | :-- | :-- |
| D1 | Rust engine, compiled to WASM and native | One implementation, predictable memory, both targets |
| D2 | Compile the document to a flat program before running | Speed, and complete error reporting in the editor before a run |
| D3 | Time is `u64` nanoseconds; events order by `(time, priority, sequence)` | Exact comparison; modelers can control ties |
| D4 | Pinned `libm` for transcendental functions | Std results vary by platform (section 4) |
| D5 | One named random stream per use site | Allows common random numbers; adding a block leaves others unchanged |
| D6 | A parameter that can vary is the text of a function, such as `lognormal(5 min, 2 min)`. Logic slots take a preset, a flow or a script | No code required, code always allowed; one text says what the simulation does, and forms read and write it; none of it needs the interpreter |
| D7 | Algorithm-heavy libraries are native kernels; packs only compose | Conveyors, traffic and crowds need speed and proper tests |
| D8 | Moving things are described as motion segments | Exact corners, tiny data volume, independent of run speed |
| D9 | One Three.js scene for 2D and 3D | One editor, one picking system, no drift between views |
| D10 | Statistics in Rust; DuckDB is an optional explorer | Same numbers everywhere; small first load |
| D11 | JSON is the only canonical format | One serialiser, one diff format. YAML adds ambiguity for no gain |
| D12 | JSON Schema from `schemars`; TypeScript generated from it | One pipeline also drives Details forms and file validation |
| D13 | Tauri v2 stable | v3 is in alpha (checked: 3.0.0-alpha.7). Revisit when stable |
| D14 | Luau for scripts, with Rhai as fallback if milestone 0.2 fails | Speed, optional types, large Lua community (section 6) |
| D15 | The floor is the only canvas for process models: objects are placed, linked, run and dressed in one scene (ADR 0004) | Nothing to keep in step between a flowchart and a layout; distance is part of the model from the start |

## 3. Document format

A project is a folder. `.jamlong` is the same folder zipped, for sharing and for browsers without folder access.

```text
my-model/
  model.json         schemaVersion, units, entity types, blocks, connections, parameters
  layout.json        positions, paths, areas, measurements, camera bookmarks
  experiments.json   replications, seed, warm-up, factors, scenarios (objectives later)
  tests.json         expected averages of the experiment, each as a range
  scripts/*.luau
  data/*.csv
  assets/            pictures and models (*.glb)
```

- Every element has a stable random ID plus a display name. References use IDs, so renaming is safe.
- The serialiser sorts keys and elements, so a one-field change is a one-line diff.
- `schemaVersion` is an integer. Each bump ships a migration and an old fixture that must still load.
- The word for what moves is `entity` in formulas and scripts since version 4. The migration changes `order.rush` to `entity.high_priority`, and `order` to `entity`, in formulas, steps and scripts, but not in texts or comments. Keys of the file keep their old names, such as `rushShare` and `eachOrder`, because renaming them would gain nothing on screen.
- Quantities are stored as value and unit: `{ "value": 90, "unit": "s" }`. The compiler converts and checks dimensions.
- A table can say which database it was **copied from** (`copy`: the database, its table, a condition, the time). `databases` has their names and those of their files, and no place for a password. Both are for people: the compiler does not read them, `withoutOrigins` leaves them out where the studio compares models, and so nothing outside the model can change a result.
- A connection stores its distance as `drawn` or as a typed length, plus speed and an optional limit on how many travel at once. **The compiler measures drawn links** from the positions in `layout.json`, never the renderer, so moving an object changes the result the same way on every platform. A link runs from the OUT node of one block, through its turning points in order, to the IN node of the next. Between those points it is `straight` (default), `grid` (right angles) or `curve`. Lengths use only addition, multiplication and `sqrt`, which IEEE 754 rounds exactly, so they match on every platform. A curve is measured and drawn as the same fixed number of straight pieces.
- A link can also follow the **paths** of its floor (`line: "paths"`): from its node straight to the nearest place on a path, the shortest way over the paths (Dijkstra; of two ways of the same length, the one whose points come first by ID), and straight to the other node. `route.rs` and `route.ts` follow the same rules and share a fixture. Without a way, the model does not run.
- Paths, areas, measurements and the picture of the building are in `floor`, for each floor. Only paths can change a result, so the others do not make another scenario or start a run again.
- An object can have a **look** in place of its tile: a supplied model by name, or a file in `assets/`. An imported `.glb` is always written again, as one shape with a colour at each corner. So a file holds no links, scripts or textures, `glb.ts` can read it without a loader, and `readGlb` refuses any other. Nothing in a look reaches the engine or makes another scenario.
- Links have a number at each end (`exitOrder`, `entranceOrder`; absent means 0). They matter only at blocks that tell their links apart, and links with the same number are in the order of their IDs.
- `attributes` says what is known about each entity: a number, a time, a yes or no, a text or one of its `choices`, with a `default`. `entityTypes` gives each type a name, a colour and a value for each attribute, which can vary. A Source names the type of its entities.
- Node places (offsets from the back left corner of the block; absent means the middle of the edge) and turning points (floor positions) are in `layout.json`, beside the positions they belong to.
- `model.json` holds the start and stop time of the run, and for a run of several days the day of the stop. The first day can have a date; without one it is Monday 5 January 2026. Event times count from the start; `period.ts` in `packages/document` adds the start time and the day, for every place that shows or reads a moment.
- `layout.json` also holds each object's size and look: model, colour, picture or `.glb` reference, how many waiting entities to draw, notes shown or not. Size reaches the engine only through link lengths; the look, including the drawn width of a link, never does. Imported files go in `assets/`.
- A block can be turned off. The compiler then replaces it with a pass-through, so its settings and links stay in the document.
- `subsystems` holds parts of the model that can be used many times, each with blocks and links of its own; `layout.json` has a floor for each. A block of the kind `subsystem` is a copy: `of` says of what, and `values` has what this copy sets for itself. `settings` of the subsystem says which settings of the blocks inside it shows. `wayIn` and `wayOut` blocks are its doors, and a link names one with `fromWay` or `toWay`. Attributes, types, parameters and everything else in Definitions and Database belong to the whole model.
- `functions` holds logic with a name and arguments (`inputs`), as steps or as the inside of a Luau function, for the whole model. Formulas, scripts and the step `call` name a function by its text, as they name attributes, so the studio rewrites them all when a name changes. The entity at the block that uses it is `entity` inside it.
- `schedules` and `arrivalRates` hold hours by weekday and `singles` for single dates. They are definitions and not blocks: the migration to version 3 moved the old Schedule blocks there, as one or the other by who followed them.
- `variables` belong to the run and start anew with each one. `tables` have typed columns and rows of text; the compiler turns every cell into a number once (`data.rs`), and texts are numbers in one list of the model. A column can fill the arrival time, the type or an attribute of the entities of a Source.
- `groups` name blocks of the top floor. The compiler puts their members in place of a group: a Downtime takes workers from each at the same event, an Exit gets a jump to each Enter with the rule of the shortest queue. `statistics` say what a run measures; see "Statistics that the user defines" in section 4.
- `costs` of a block or link holds amounts of money, each a number or a formula as text, with the ID of a currency if it is not that of the model. `currencies` have a code, a sign and what one of them is worth in the `currency` of the model. Which amounts a block can have is in its `BlockSpec`. A problem in them is a warning, so no model stops because of its costs.
- `states` of an entity type holds its states by ID, each with its arrows, the state around it, and the steps on entering and leaving. Logic names a state by its text, as it does attributes. State IDs are unique in the model, so problems, log lines and stops name a state like any element: elements are blocks, then links, then states. `layout.json` holds their places in the diagram; a state with others inside has none, since its box goes around them.
- A pack in `packages/domain-packs` is such a model, and nothing more (D7): its subsystems are the parts, and its floor uses each of them once, so it runs and has golden results like an example. The studio copies a part into the model with its ID, which begins with that of the pack. A copy that somebody changed is never overwritten.
- **The compiler expands copies.** The block `packing` in the copy `table1` becomes `table1/packing`, with its own random streams, results and log lines, so the engine knows only plain blocks. Doors become pass-throughs. One entity can stand in a door when what follows is full, so a grouped model can hold one more there than the same model drawn out. The shortest-queue rule looks through pass-throughs at the line behind them.
- Storage in the browser: OPFS for projects, assets and results; the File System Access API where available, otherwise import and export.

**Values that vary** (`Varying` in `sim-schema`) are stored as text: `5 min`, `exponential(4 min)`, `1 min + gamma(4 min, 2 min)`, `entity.lines * 30 s`. Before version 2 of the format they were objects; the migration rewrites them, and results stay the same.

- `sim_compiler::value` reads them with the formula parser of logic. A number has a unit, dimensions must fit, constant parts are worked out, and parameters and attributes have the names of formulas.
- A function that the engine draws by itself becomes that `Sampler`. Anything else becomes a `Sampler::Formula`: steps in postfix order that `sim-core` works out, without Luau. Both draw from the random stream of their use site.
- Averages are given directly: `lognormal(mean, sd)`, not the parameters of the logarithm. Values are never below 0: a single `normal` is drawn again, and a longer formula counts as 0.
- `value::describe` says what is wrong with a text, or how it varies: the average, the median, 95%, and a picture. Known functions use their formulas, longer ones are tried out. The studio asks for this through the worker and has no such maths of its own.
- A Source also draws how many arrive (`atATime`), from its own stream, when it plans the arrival.
- Later: a table of the model as a source of values (5.3).

**Logic flows** (`UX.md`, "Building logic") are attached to fixed hooks of a block: `on_create`, `on_arrive`, `on_start`, `on_finish`, `on_leave`. The steps between the hooks belong to the block and are not stored; `BlockSpec` lists them for the diagram.

- The document keeps one form, the one the user applied last: a typed graph of steps, or script text. Never both, so they cannot disagree.
- The other view is generated on demand. A script opens as a diagram only if every statement matches a step; otherwise it stays a script. Diagram to script and back must give the same graph.
- The compiler checks types, unreachable steps and missing branches, then lowers a graph to a compact instruction list run natively. A graph and the script generated from it must give the same trace hash.

- A *decision flow* runs to completion inside one event and returns a value.
- A *process flow* is a suspendable instance: instruction position, local values and held resources. `Wait` and `Seize` park it and an event resumes it. An interrupted instance releases what it holds. This is the same mechanism that agents use, so build it once in `sim-core`.
- Scripts are instant. They run at a hook, or as a function that a flow uses.
- A function that is a graph is **inlined** wherever a flow uses it, so it costs nothing and cannot use itself. One that is a script runs in the script host. A script sees every function as a Luau function. All four combinations give the same trace hash.

Named policies (dispatch, queue order, picking) are enums with parameters.

**Block definitions.** `BlockSpec` is written once per block, in Rust next to the document types in `sim-schema`, and exported with the generated types. It holds everything the UI, validation and reference docs need:

| Part | Content |
| :-- | :-- |
| Identity | Kind, display name, one-line description, search words |
| Library | Group and symbol name. The group decides the tile shape and colour |
| Footprint | Size in metres: incoming zone, model, outgoing zone |
| Ports | How many links in and out, and whether their order matters |
| Settings | Section, label, type, unit, default, limits, help text, when to show it |
| References | Settings that point at another block, and which kinds they accept |
| Live values | The counts on the label and the facts in Details |
| Logic | Which hooks it offers, and the built-in steps between them |

The drawing of each symbol lives in `packages/renderer`, found by name. A test fails if a symbol is missing.

## 4. Engine core

**Event queue.** Start with a binary heap plus a slab of event records. A handle is `(index, generation)`. Cancel marks the record dead and the loop skips it; compact the heap when more than half is dead. Cancellation is required for timeouts, preemption, failures and statecharts. Keep the queue behind a small interface so a 4-ary heap or calendar queue can be benchmarked later.

**Livelock guard.** Stop with an error naming the blocks involved after 1,000,000 events at one timestamp (configurable).

**Block protocol.** Entities move by offer and accept:

1. A block with a finished entity offers it to its output port.
2. The downstream block accepts, or refuses if it is full.
3. After a refusal the entity stays put and its block is *blocked*. The downstream block records the waiter and wakes it, first come first served, when space appears.

A Service has an incoming queue, workers and an outgoing area. Both waiting places have a capacity the user can see and set; with an outgoing capacity of 0 the finished entity stays with its worker.

A connection with travel time is part of this protocol: an entity enters the link only when the downstream block has accepted it, so its place is reserved while it travels.

No block buffers silently. State time (idle, busy, blocked, starved, failed, setup) falls out of this protocol and feeds every utilisation chart. Write this contract as tests before writing the second block.

**Resources.** Requests may name several pools and are granted all at once, so partial holds cannot deadlock. Support priority, preemption (resume, restart or discard), shifts and failures. Queues support FIFO, LIFO, rush first and the order of an attribute, with reneging and capacity. A line that is ordered by an attribute reads it when the entity enters. An entity that gives up leaves the line at its own event, and takes the place of nobody.

**Working hours and stops.** A schedule is a definition that blocks follow, and a Downtime is a block that no entity enters. The number of workers of a block or pool is what its schedule gives, less what its downtimes take. When it falls, workers without work go first; the others finish, or put their work aside to go on or begin again, as the setting says. Work that is put aside waits in front of the line with its remaining time. Workers of a pool always finish. Utilisation compares the work with the hours of the schedule, with overtime on both sides, and downtime is not taken off: it has a share of its own. Arrivals that follow a schedule are a Poisson process with a rate that changes, inverted exactly and not thinned, so a change of the schedule leaves the draws of the stream as they were.

**Statistics that the user defines.** `engine/measure.rs` keeps them, and `sim-stats` does the maths (`sample.rs`): times are a sample with an exact average, the smallest, the largest, and the values that half, 90% and 95% stay below, which are thinned beyond 50,000 values; levels are weighted by time. The hooks change no event and draw nothing, so a model has the same trace with and without them, and a model without statistics pays for one check. A time between two places is measured once for each entity, from its first visit to the first place. Formulas over other statistics are worked out when somebody asks. They are found in `Report.statistics`, and as measures in experiments and tests.

**Costs.** `engine/costs.rs` counts them during a run, and `sim-stats` makes the totals, the reports and the comparison of two runs (`costs.rs`). They plan no event and draw nothing, so a model has the same trace with and without them. The hours of workers follow from the levels that every block and pool keeps; only what depends on single entities is counted at events. An entity carries what it has cost so far, and a load shares its cost between what is in it. Amounts are converted by the compiler, so the engine knows one currency. After a change that touches only costs, the studio runs the same model and seed again under the same run ID.

**Entities.** Reused slots with a generation. All entities have the same attributes, in one flat list by slot; types differ only in how the values are drawn, so an entity needs no table of its own when it is packed, copied or joined with others. Attributes are resolved to positions at compile time. No allocation per event in steady state.

**Randomness.** `ChaCha8` streams keyed by `(experiment seed, replication, element ID, purpose)`. Streams belong to blocks and agent types, not to individual entities. Changing one block must leave every other block's draws unchanged; test this.

**Portable maths.** Rust documents the precision of `f64::ln`, `exp`, `sin` and similar as varying by platform and compiler version (https://doc.rust-lang.org/std/primitive.f64.html). Measured on Linux x86-64: the platform functions and the `libm` crate gave different bits for 3-10% of inputs. One different bit in an inter-arrival time can reorder events. Therefore wrap a pinned `libm`, and write samplers against it. Scripts follow the same rules (section 6): our copy of Luau in `vendor/` is patched to use the same `libm`, and to keep memory addresses and garbage collection from affecting results.

**Trace hash.** A rolling 64-bit hash of `(time, element, event kind, entity)`. Every example has a golden hash checked on Linux x86-64, Windows, macOS ARM and WASM.

**Continuous models.** System dynamics runs as a kernel that schedules its own integration events: fixed-step Euler and RK4 first. Threshold crossings are located by bisection inside the step, then raise a normal event. Algebraic loops are a compile error that lists the cycle.

**States of entities.** `states` of an entity type is a statechart: states inside states, and arrows that go after a time, by chance, on a condition or on a message. The compiler turns those of all types into one flat table, and `engine/chart.rs` keeps for each entity its path from the outermost state to the innermost, the pending event of each timed arrow, and the last state inside each group. An arrow leaves the state where it begins, also when it leads back into it. Steps run on leaving from the inside out, then on the arrow, then on entering from the outside in. A condition is looked at only when a state is entered or logic changed the entity, so it may not ask for the age, the clock or chance; the compiler refuses that. What follows at the same moment is done before the next event, up to 1,000 arrows. Each timed arrow has a random stream of its own, named by its state and position. A run without states has no chart, and gives the same trace as before there were any.

**Agents.** They use the same charts. Neighbour queries use a uniform grid; static geometry may use an R-tree. Agents act in a defined order: by ID, or shuffled from a named stream.

## 5. Movement

Two channels:

| Channel | Used by | Content |
| :-- | :-- | :-- |
| Segments | Vehicles, conveyors, people on paths | "Entity E follows path P from distance s0 with speed v0 and acceleration a, from t0 to t1" |
| Samples | Free-space crowds, agents steering every step | Position and heading at time t |

A segment is sent only when motion changes. The renderer evaluates it at display time, which gives exact cornering and smooth slow motion.

**Fleets.** A link names the Fleet that carries its orders. The compiler gives each Fleet a table of the ways between its stops, measured over the paths, so the engine only looks up lengths. An order that is ready takes its place at the far end, then calls. One rule picks the order, another the vehicle, both in a fixed order with ties broken by who called or stood there first. A vehicle has one event at a time: arrive, loaded, delivered, unloaded, or charged. The renderer gets 13 numbers for each vehicle with each frame, and finds the way itself, with the route that the links use.

**Traffic.** Vehicles of a Fleet that keeps apart reserve their way. The compiler joins paths that follow each other to a stretch, and cuts each direction of it into sections with room for one vehicle. Where three or more ends of paths meet is a crossing, with free space before it. A narrow stretch for both directions is an aisle, which has one direction at a time. A way is a list of legs, from the end of one section to the end of the next. Before a leg a vehicle gets its section, the crossing before it and the direction of the aisle together, or nothing; it gives back what is behind it when the leg is done. So nobody stops on a crossing, and trips without anybody in the way take exactly as long as without traffic. A vehicle that cannot go on stands in the line of everything it needs. Whoever comes later lets those go first who waited longer for the other direction of an aisle. Each time somebody starts or goes on waiting, the engine looks for a ring of vehicles in each other's way. If one of them only lets others go first, it goes. If not, the run ends with an error that names the vehicles.

**Conveyors.** A conveyor is a link with a belt: a room for each order (`pitch`, as the time to move by it), how many fit, and whether they close up or the whole belt stops. Because all need the same room, the place of an order follows from three times: when it got on, when the last one got off, and how many are ahead of it. So an order costs one event, when it comes to the end, and one more only if somebody waits to get on. A belt that stops as a whole uses the same formulas with a clock that stands still meanwhile. An order is not accepted by the next block while it is on the belt. It gets off when that block has a use for it, and a door between them changes nothing. The renderer gets the share of the way where an order has to stand, and moves it up to there by itself.

**Storage.** A Storage is a block beside the flow with a pool of places, counted over the sides first, then along the aisle, then upwards. Free places are kept in the order of their travel time from the front, and stored orders in the order in which they go out, so a choice costs the logarithm of the places. Stores and Retrieves ask for a job; a free machine takes the next one by one rule, and has one event at a time: there, picked up, there with it, put down. A place is taken when a machine sets out for it, and a stored order is promised as soon as somebody gets it, so nobody gets the same one twice. The renderer gets the number of the place of each stored order, and for each machine the same 13 numbers as for a vehicle, with places in metres along the aisle and up. It works out where a machine is with the formula of the engine.

Transport kernels, in order of difficulty:

1. Free movement and shortest path (A*, with cached routes per network version).
2. Conveyors: entities ordered along the belt, next-event computation of collisions and gaps.
3. Vehicle fleets: crossings and path sections are reserved before entry. A deadlock is a cycle in the wait-for graph, and is reported on the layout. Rules that avoid deadlocks can follow.

## 6. Scripting

**Luau, through `mlua`.** Chosen over Rhai for speed, optional types that help the editor catch mistakes, one number type, and the large body of Lua learning material. Saved models depend on the language, so it is fixed before any release. Rhai is the fallback only if milestone 0.2 fails.

Measured natively on one 2.1 GHz server core, without JIT:

| Test | Luau | Rhai |
| :-- | :-- | :-- |
| Small conditional formula | 10.1 M/s | 3.0 M/s |
| 200-step loop | 139,000/s | 16,000/s |
| For scale: bare event queue, 10,000 pending | 9.8 M events/s | same |

Browser speed is unmeasured until milestone 0.2. JIT stays off everywhere, so all platforms run the same way.

**Script API.** A function for each hook gets the entity as `order`: `rush`, `age`, `number`, `type`, `work_time` before work starts, and its attributes. Functions ask for the line and distance behind an exit, the time of day, states and random draws, and count, record, print, send and tell the entity a message. Times are in seconds. Formulas in diagrams are the same text and call the same functions, so both give the same trace hash. The website lists all of it (`reference/logic.md`). Compile each script once and reuse the function.

**Sandbox.** Models come from strangers. Use Luau's sandbox mode, a memory limit, and an interrupt that stops a script after a fixed count of interrupt checks rather than wall time, so a stop is repeatable. Remove `os`, `debug`, `require`, `loadstring` and coroutines from what scripts can see. Load source text only, never bytecode.

Three limits that Luau does not apply by itself (ADR 0002):

- Globals are read-only, so one script cannot leave data behind for the next.
- Garbage is collected after a call that ends near the memory limit. Otherwise one greedy script makes every later one fail.
- Nesting stops at 32 levels of brackets, 49 of blocks and 97 of chains such as `elseif` in source text, and at 30 levels of calls through built-in functions such as `pcall`. Luau's defaults of 1,000 and 200 overflow the stack of a browser worker, which stops the engine. Safari on macOS gives a worker only 512 KB.

**Determinism.** Replace `math.sin`, `exp`, `log`, `pow` and similar with `sim_core::math`, and `math.random` with the block's named stream. The `^` operator also reaches the C maths library: route it through our function or reject it with a suggestion to use `math.pow`. Test that table iteration order is the same on every platform, including tables keyed by objects; if it is not, provide an ordered iterator and reject `pairs` on such tables.

**Building for the browser.** Rust and C++ are linked into one WASM module (guide: https://github.com/mlua-rs/mlua/blob/main/docs/wasm32.md).

| Need | Approach |
| :-- | :-- |
| C++ compiler for WASM | WASI SDK, pinned version, fetched by `pnpm build:wasm` or `pnpm bootstrap`. Works natively on Linux, Windows and macOS, so no container is needed |
| System calls the C runtime imports | Defined in Rust (`sim-script/src/browser.rs`), so none reaches JavaScript. The clock stands still; there are no files. The build fails if one is missing |
| Luau's C++ exceptions | WASM exceptions enabled in compiler and browser. Detect support at start-up and show a clear message if missing |
| Memory | One shared allocator for Rust and C, as in `mlua`'s test crate |
| Calls to and from JavaScript | `wasm-bindgen`. The module's start function must call `sim_script::init_runtime()`, or the linker makes every export rerun the C++ start-up code |

Native desktop and CLI builds need only a normal C++ compiler.

`sim-script` exposes its own small interface (compile, call, limits, errors), so a different language could replace Luau without touching the engine.

**Time of logic.** `sim_experiments::time_logic` runs a model apart from any other run and measures each hook of each block. The host passes the clock, since the engine has none. The time that the clock itself takes is measured and taken off. Browsers give the time in steps of about 0.1 ms, so a short model runs again and again for half a second; the steps cancel out over many calls. Without this, a run never looks at a clock.

If scripts still miss the budget, compile the arithmetic subset to native instructions, using the same instruction list as logic flows.

## 7. Running in the browser

**Loop.** Without shared memory, a worker cannot receive "pause" while it is busy. The worker computes in slices of at most about 30 ms, in pieces of work that adapt to the model, and looks at new messages between two slices. A piece counts what the engine does and not simulated time, so one busy second cannot hold up a pause.

**Limits.** [`LIMITS.md`](LIMITS.md) has all of them, with measurements. They count entities and events, so a run pauses at the same event everywhere, and they never change a trace hash.

**Crashes.** The engine reports problems as text. Anything else that it throws is a crash, after which its memory cannot be trusted: `WorkerHost` ends that worker, opens another one, tells it what the old one knew, and answers every open question. While the engine is busy it also has to answer a ping, so the studio can say when it does not.

**Pacing.** Output follows wall-clock time, never simulated time; otherwise a 1000x run floods the UI.

- While a run is paced, send about 30 times a second where everybody is, with the start and end of their trip or work. The renderer works out the places in between for each frame, so it needs no news to keep things moving.
- Fast-forward, a jump, and an edit during a run all have a goal: a time to compute to without pausing. Send no motion on the way, then once at the goal.
- There is no way back in time. An earlier moment, and every edit, is computed again from the start with the same seed. The screen shows that it is catching up, and any other command can interrupt it.

**Buffers.** WASM memory cannot be transferred. Copy once from WASM memory into an `ArrayBuffer` and transfer it. The rate and the names of the elements travel beside it in the same message. Times are `f32` offsets from now. Entity references carry a generation so a reused slot is never mistaken for the old entity.

**Several models.** Each open model with a run has an engine worker of its own, so the run waits there and nothing is computed again when the model comes back (`apps/studio/src/run.ts`). A model without a run hands its worker to the next one. What a worker says while its model is behind is taken when the model comes in front. The store holds the state of the model in front; that of the others is in `models`, and `Shared` in `store.ts` names what all of them have in common. The browser keeps each model under a key of its own in the local storage, and its pictures in IndexedDB. The list of open models is merged when it is written, because another window can have models of its own.

**Experiments.** A pool of `hardwareConcurrency - 1` workers, one engine each. Compile the WASM module once and post the `WebAssembly.Module` to each worker. Aggregate by replication index, not by arrival order. Replication 0 of every scenario runs first, then 1 and so on, so pairs are there from the start. Workers return one `Outcome` for each run; `sim-experiments` evaluates them in the engine worker, the same code as the CLI. How many run side by side also depends on the memory that finished runs needed; a run whose worker crashed is tried once more alone. Cancelling ends the workers and keeps the finished outcomes. An outcome is kept for as long as its model, settings, seed and warm-up are the same, so only missing runs are made.

**Memory.** The engine keeps the last 100,000 lines of the log. Ten million events at 40 bytes would be 400 MB, so older lines are computed again when somebody asks for them (section 9).

## 8. Rendering

- Three.js `WebGPURenderer`, with its WebGL 2 backend as an equal, tested target. WebGPU coverage differs between browsers and webviews (https://web.dev/blog/webgpu-supported-major-browsers); Tauri uses WebKitGTK on Linux, where graphics problems are documented (https://v2.tauri.app/develop/debug/linux-graphics/).
- One `InstancedMesh` per asset and detail level. Update matrices from segments on the CPU first; move to a compute shader only if the benchmark requires it.
- `BatchedMesh` on the WebGL 2 path ran at half the speed of the alternatives in one public test at 100,000 objects (https://digitalgarden.si/benchmarks/threejs-webgpu-vs-webgl-instancing/), so prefer `InstancedMesh`.
- Instancing cuts draw calls, not triangles. In that test 100,000 plants of 6,056 triangles ran at about 20 FPS on an RTX 5070 Ti. Budget for moving entities: 1,500 triangles near, 300 mid, a box or sprite far. The importer reports triangle counts and offers simplification.
- Skinned characters do not instance simply. Use rigid parts or baked vertex animation.
- Plan is the same scene with an orthographic top camera and flat materials. 3D uses a raised camera that turns in steps.
- The floor is where models are built, so the renderer also draws links, nodes, turning points, zones, default tiles and the selection, and answers "what is under the pointer". It takes plain data and returns element IDs; it never edits the document.
- Labels are HTML over the scene, so they stay sharp and reachable by keyboard. Update their live counts at most 10 times a second. Each is an element of the page, so only a few hundred show at once.
- `Pace` measures how long frames take and asks for fewer entities on a slow computer. Those beyond a limit move 10 times a second instead of gliding.
- Logic flows are plain HTML and SVG in the studio (`LogicDiagram.tsx`): the app places every step, so there is nothing to drag. The code field is CodeMirror 6 and loads only when a script opens.
- `@xyflow/react` is for diagrams that have no place on the floor and that people arrange themselves: statecharts, stock-and-flow. Memoise nodes, and keep live values out of React Flow's node state: draw them on an overlay.

## 9. Results

`sim-stats` computes:

- Time-weighted averages for levels (queue length, utilisation): the integral of value over time, divided by time.
- Per-observation statistics (waiting time): Welford mean and variance, plus a quantile sketch or a full sample for small runs.
- Warm-up: a user-set cut-off, with MSER-5 as a suggestion shown on a plot. The suggestion looks at the first half of the run only; without a minimum there, it says that the run does not settle.
- Confidence intervals **across independent replications** using Student's t. Observations inside one run are correlated, so an interval built from them is misleadingly narrow.
- Scenario comparison: paired differences under common random numbers, each with the model as it is. With several scenarios the intervals are wider (Bonferroni), so that all of them hold together with 95%.
- How many replications are needed for a requested precision.
- Costs: totals by kind for each block, link and pool, and the built-in reports. The studio only draws them.

**Output log.** For an interactive run the engine can record what happened: time, element ID, kind (event, calculation, logic, written, warning, error) and values. The records are data, and the host turns them into text, so the engine formats nothing. Recording is off for experiments, has a size limit, and never changes the trace hash. Lines beyond that limit come from running the same model and seed again in a worker of its own.

**Stops and following an entity** use the same records. A stop names an element, kinds of events, an entity or a step of a diagram; the engine ends `run_for` right after the first event that fits, so a run goes on exactly as it would have. Catching up with a time (a jump, a replay after an edit) ignores stops. Stops belong to the session, not to the model.

**Model tests** compare averages over the runs of the experiment with a range (`tests.json`). They have no runs of their own: `check_tests` reads the evaluation, so the studio and `jamlong test` agree. A test of something that is gone fails.

**Data from outside.** `@jamlong/engine-host/data` opens SQLite and CSV files in a worker of its own, which starts when somebody connects the first one. SQLite (`sql.js`, 0.3 MB compressed) works on a copy in memory, so it cannot change the file. CSV files become tables there too, so a condition in SQL works for both. A copy that takes longer than a minute is ended together with the worker. Data types come from what the database says and from the values. Browsers without `showOpenFilePicker` ask for the file each time a table is copied again.

DuckDB-WASM arrives in Phase 5 and loads only when the SQL explorer opens. Checked facts that drive this:

- Its engine file is 36 MB, about 8 MB compressed. Bundling it breaks the original "~10 MB desktop app" target.
- It fetches extensions such as Parquet and JSON from `extensions.duckdb.org` when first used (https://duckdb.org/docs/api/wasm/extensions). Self-host them and test with the network off.
- npm's `latest` tag points to a development build. Pin an exact version.

Reports are self-contained HTML with a print stylesheet and no scripts; users print to PDF. Tables leave as CSV with seconds and shares. Text that a spreadsheet would run as a formula gets an apostrophe.

## 10. Budgets

Reference machine: four-core laptop, integrated GPU, 16 GB, current Chrome, 1920 x 1080.

| Measure | Target |
| :-- | :-- |
| Moving entities on screen at 60 FPS | 10,000 |
| Same, WebGL 2 fallback | 10,000 at 30 FPS or better |
| Process-block events per second, WASM | 500,000 |
| Same, native | 1,000,000 |
| Agents with a simple statechart and neighbour query, 10 steps per simulated second | 10,000 at 10x real time |
| Main-thread work per frame while running | under 4 ms |
| Pause response | under 100 ms |
| Compile a 1,000-block model | under 200 ms |
| First load of the studio, compressed, without 3D assets or DuckDB | under 3 MB |
| Desktop installer (Windows, macOS) | under 25 MB |

`pnpm bench` prints this table with actual values. A regression over 10% fails CI on the engine rows. Renderer rows run on a real machine before each milestone closes.

## 11. Desktop

- Tauri v2 with capability files in `src-tauri/capabilities/`. The app's own commands are open to every window by default; restrict them through `AppManifest::commands` in `build.rs` (https://v2.tauri.app/security/capabilities/).
- Commands that do I/O are `async`. Simulation is CPU-bound, so it runs on dedicated threads and Rayon, never on the async runtime.
- Motion buffers go to the webview as raw bytes over a channel, not JSON.

## 12. Safety of shared models

A model is untrusted input: strict schema validation, size limits on every file, script limits, a content security policy without `unsafe-eval` (allow `wasm-unsafe-eval`), no remote URLs loaded from a model without asking, and zip extraction that rejects path traversal.

## 13. Testing

| Layer | How |
| :-- | :-- |
| Samplers | Fixed-seed golden values; moments and goodness-of-fit over large samples |
| Queues | M/M/1, M/M/c, M/G/1 and Little's law, inside the confidence interval |
| Any flow model | Conservation: entered = left + inside, by property tests on random models |
| Kernels | Hand-worked traces: two AGVs meeting, a full conveyor, a preempted repair |
| System dynamics | Closed-form decay, logistic and harmonic oscillator |
| Agents | SIR agents against the SIR equations for large populations |
| Determinism | Golden trace hashes on four platforms |
| Screen against engine | `apps/studio/src/screen.test.ts`: every example, also with other settings, runs in the engine and is drawn by the renderer. Everybody is drawn once and where the engine says, trips take their length by their speed, loads stay on their vehicle, and live numbers end as the results |
| Results against engine | `apps/studio/src/results.test.tsx`: every number in the Results panel, its chart, the list of runs, the report and the CSV files, for every example, is read back and compared with the JSON of the engine. A total without a line in the file fails. Totals are also counted again from the log |
| UI | Playwright: template to result, undo of every action, offline reload |

## 14. Stack

Versions seen as stable on 27 Dec 2026, as a starting point. Pin exact versions on install.

| Area | Choice | Version |
| :-- | :-- | :-- |
| UI | React, TypeScript, Vite | 19.3, 7.1, 8.4 |
| Diagram editors for statecharts and stock-and-flow | `@xyflow/react` | 13.1 |
| Code field | CodeMirror | 6 |
| Rendering | `three` | 0.188 |
| Styling | Plain CSS from the agreed prototype, with every colour, size and type value in `tokens.css` | |
| State | Zustand; document edits with Immer. Undo keeps earlier versions, which share every part that did not change | 5.1, 11.2 |
| `.jamlong` files | `fflate` | 0.8 |
| Charts | ECharts, imported by module | 6.1 |
| Auto-layout | `@dagrejs/dagre` (elkjs is EPL/GPL) | 3.1 |
| Offline | Our own service worker (`apps/studio/offline.ts`), limited to `/studio/` | |
| Docs website | Astro Starlight (Astro 7.5) | 0.43 |
| Maps | MapLibre GL with PMTiles for offline tiles | 6.23, 4.5 |
| Desktop | Tauri | 2.13 |
| Scripting | Luau through `mlua` (feature `luau`), patched in `vendor/` | 0.12.3 |
| C++ for WASM | WASI SDK | 34, as in the `mlua` guide |
| Random | `rand_chacha` | 0.10 |
| Maths | `libm` | 0.2.16 |
| Schema | `schemars`, `json-schema-to-typescript` | 1.2, 17.0 |
| Files | `arrow`, `parquet` (native; WASM only if size allows) | 60.3 |
| Tests | proptest, criterion, Vitest, Playwright | 1.12, 0.8, 5.1, 1.66 |
