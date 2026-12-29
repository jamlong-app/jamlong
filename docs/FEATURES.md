# Feature coverage

What "covers what simulation software does" means here, and when each part lands. Phases refer to `ROADMAP.md`. The studio's own features, one by one, are in `STUDIO_FEATURES.md`. **v1.0 is the end of Phase 5.** Phases 6 and 7 come after it. Phase 3b lies between 3 and 4.

Engine column: **core** = general engine; **kernel** = native Rust module with its own algorithm; **pack** = data built from existing blocks; **app** = UI or host.

## Modeling methods

| Capability | Phase | Engine |
| :-- | :-: | :-- |
| Process flow (discrete-event) | 1-2 | core |
| Hierarchical, reusable subsystems with parameters and ports | 2 | core |
| Entity types with typed attributes; schedules and shifts that repeat each day | 2 | core |
| Runs over several days; weekly schedules with exceptions | 3 | core |
| Random values: exponential, uniform, triangular | 1 | core |
| Random values: normal, lognormal, gamma, Erlang, Weibull, Poisson, and the user's own values | 3 | core |
| Costs for time, orders and uses | 3 | core |
| Events: timeout, rate, condition | 2 | core |
| Statecharts: composite states, history, timeout / rate / condition / message transitions | 4 | core |
| Time that an order spends in each state, and states as a choice for exits and conditions | 4 | core |
| Agent populations, messaging, networks, continuous and grid space | 4 | core |
| System dynamics: stocks, flows, auxiliaries, delays, table functions, loop labelling | 4 | kernel |
| Hybrids: agents flowing through processes, stocks driven by events | 4 | core |
| Named policy presets | 2 | core |
| Logic flows: flowcharts for decisions and timed processes, added to an object's built-in steps | 2 | core |
| The same logic as a Lua script, converted both ways where possible | 2 | core |
| Functions: logic with a name and inputs that every object can use | 4 | core |
| Time that the logic of each object takes | 4 | core |

## Block libraries

| Library | Contents | Phase | Engine |
| :-- | :-- | :-: | :-- |
| Process | Source, Sink, Queue, Delay, Service, Seize/Release, ResourcePool, Select, Split, Combine, Batch/Unbatch, Assemble, Match, Hold, Gate, Start/Stop timer, Enter/Exit, Pick up/Drop off, Zone start/end, Send, Attach/Detach, Prepare/Wrap up | 1-3 | core |
| Reliability | Failures, repair, planned maintenance, setups and changeovers | 2 | core |
| Transport | Path networks, free movement, vehicle fleets, dispatch rules, charging | 3 | kernel |
| Fleets and cranes, second part | Shifts, breakdowns, acceleration, several orders in a trip, drivers | 3 | kernel |
| Lifts | Vehicles and orders that change to another storey of a building | 5 | kernel |
| Conveyor | Accumulating and non-accumulating, merges, diverts, stations | 3 | kernel |
| Storage | Racks, slots, putaway and picking policies, cranes / AS-RS | 3 | kernel |
| Warehousing | Docks, receiving, wave and batch picking, packing | 3 | pack |
| Manufacturing | Workstations, cells, buffers, operators | 3 | pack |
| Manufacturing, second part | Robots, materials counted as amounts, bill of materials with several levels | 5 | pack |
| Supply chain | Sites, inventory policies, sourcing, lead times, map view | 5 | pack |
| Fluid and bulk | Tanks, pipes, valves, batches, mixing | 6 | kernel |
| Pedestrian | Walls, services, queues, crowd movement, density maps | 6 | kernel |
| Road traffic | Roads, intersections, signals, car following, parking | 6 | kernel |
| Rail | Track, switches, consists, yard operations | 6 | kernel |

## Experiments

| Capability | Phase |
| :-- | :-: |
| Interactive run: pause, stop, step, fast-forward, speed control, timeline, live parameters | 1 |
| Start and stop time; clock to the millisecond; jump to a typed time | 1 |
| List of all runs, with ID, scenario name and what changed since the run before; replay of any of them | 1 |
| Replications with confidence intervals; warm-up detection | 2 |
| Compare scenarios with common random numbers | 2 |
| Parameter sweep; Monte Carlo output distributions | 2 |
| Sensitivity analysis; design of experiments | 5 |
| Choosing the best scenario with a stated certainty | 5 |
| Optimisation: single objective, constraints, noisy objectives | 5 |
| Multi-objective optimisation; calibration to data | 5 |
| Scripted experiments through the CLI and Python | 3b |
| Optimisation from Python, with solvers such as HiGHS and OR-Tools | 5 |
| Python that decides during a run; reinforcement-learning environment | 7 |

## Data and connectivity

| Capability | Phase |
| :-- | :-: |
| CSV export of results, CSV import into a schedule | 2 |
| Tables inside the model, from CSV; arrivals from a table | 3 |
| Tables copied from SQLite and CSV files, with a condition, and copied again on request | 3 |
| The same from PostgreSQL, MySQL and SQL Server (desktop) | 5 |
| Results as tables with fixed columns: CSV, Arrow, Parquet, from the CLI and Python | 3b |
| Models built and changed from Python; data from and to pandas, Polars and SimPy | 3b |
| Models built, run and explained by AI assistants (MCP) | 3b |
| Excel import and export; distribution fitting from data | 5 |
| Parquet export in the studio; SQL over results | 5 |
| Gantt view of workers, machines and orders | 5 |
| Database and HTTP sources (desktop and CLI) | 7 |
| Live data feeds for digital twins | 7 |

## Animation, layout and assets

| Capability | Phase |
| :-- | :-: |
| Floor to scale: objects, links with real distance, live queues and states | 1 |
| Movable IN and OUT nodes; turning points on links | 1 |
| Resizable objects; straight, right-angle and curved links; colours; notes on the floor | 1 |
| Default 2D and 3D model for every object | 1-3 |
| Plan and 3D views of the same floor | 1 |
| Path networks, nodes, areas; plan image underlay | 3 |
| Own pictures and models (`.glb`), and a starter set | 3 |
| Riding along with an order or vehicle; walking through the building; camera bookmarks | 3b |
| Realistic models for general use, with materials, supplied with the app | 3b |
| Heatmaps: congestion, utilisation, travel | 3 |
| DXF underlay | 5 |
| Record a run and replay or scrub it; video export | 5 |
| Films with shots, camera moves, titles and depth of field | 5 |
| Map tiles, offline-capable | 5 |

## Building and trusting a model

| Capability | Phase |
| :-- | :-: |
| Live validation, unit checking, problem list | 1-2 |
| Output tab: events, calculations, logic, warnings and errors, up to the current time | 1 |
| Inspect entity; breakpoints; event trace viewer | 2 |
| Script editor: completion and errors; per-script timing | 2, 4 |
| Test cases stored with the model ("throughput is 100 +/- 5") | 2 |
| Git-friendly project folder and readable diffs | 1 |

## Sharing

| Capability | Phase |
| :-- | :-: |
| Offline web app; CLI | 1 |
| CLI as a signed download | 3b |
| Self-contained HTML report | 2 |
| Read-only model player for a stakeholder (static page) | 5 |
| Desktop app, signed and auto-updating | 5 |
| Community packs with a versioned format | 7 |
| Self-hosted run server; live collaboration | 7 |

## Learning

| Capability | Phase |
| :-- | :-: |
| Docs website with runnable models; generated reference | 1 |
| Guided lessons in the studio, checked automatically | 1-5 |
| Offline help panel for the selected block | 2 |

## Left out on purpose

- Importing AnyLogic `.alp` files. Models contain Java, so faithful conversion is not realistic.
- Physics-grade rigid bodies, finite elements and robot kinematics.
- A hosted cloud service in this repository. The app stays useful with no server. A paid service that runs simulations in the cloud may be built separately (ADR 0006).
