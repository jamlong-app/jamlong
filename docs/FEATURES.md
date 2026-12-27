# Feature coverage

What "covers what simulation software does" means here, and when each part lands. Phases refer to `ROADMAP.md`. **v1.0 is the end of Phase 5.** Phases 6 and 7 come after it.

Engine column: **core** = general engine; **kernel** = native Rust module with its own algorithm; **pack** = data built from existing blocks; **app** = UI or host.

## Modeling methods

| Capability | Phase | Engine |
| :-- | :-: | :-- |
| Process flow (discrete-event) | 1-2 | core |
| Hierarchical, reusable subsystems with parameters and ports | 2 | core |
| Entity types with typed attributes; schedules; calendars and shifts | 2 | core |
| Events: timeout, rate, condition | 2 | core |
| Statecharts: composite states, history, timeout / rate / condition / message transitions | 4 | core |
| Agent populations, messaging, networks, continuous and grid space | 4 | core |
| System dynamics: stocks, flows, auxiliaries, delays, table functions, loop labelling | 4 | kernel |
| Hybrids: agents flowing through processes, stocks driven by events | 4 | core |
| Named policy presets | 2 | core |
| Logic flows: flowcharts for decisions and timed processes | 2 | core |
| Scripts in any logic slot | 2 | core |

## Block libraries

| Library | Contents | Phase | Engine |
| :-- | :-- | :-: | :-- |
| Process | Source, Sink, Queue, Delay, Service, Seize/Release, ResourcePool, Select, Split, Combine, Batch/Unbatch, Assemble, Match, Hold, Gate, Schedule, Measure start/end | 1-2 | core |
| Reliability | Failures, repair, planned maintenance, setups and changeovers | 2 | core |
| Transport | Path networks, free movement, vehicle fleets, dispatch rules, charging | 3 | kernel |
| Conveyor | Accumulating and non-accumulating, merges, diverts, stations | 3 | kernel |
| Storage | Racks, slots, putaway and picking policies, cranes / AS-RS | 3 | kernel |
| Warehousing | Docks, receiving, wave and batch picking, packing | 3 | pack |
| Manufacturing | Workstations, cells, buffers, operators, robots, bill of materials | 3 | pack |
| Supply chain | Sites, inventory policies, sourcing, lead times, map view | 5 | pack |
| Fluid and bulk | Tanks, pipes, valves, batches, mixing | 6 | kernel |
| Pedestrian | Walls, services, queues, crowd movement, density maps | 6 | kernel |
| Road traffic | Roads, intersections, signals, car following, parking | 6 | kernel |
| Rail | Track, switches, consists, yard operations | 6 | kernel |

## Experiments

| Capability | Phase |
| :-- | :-: |
| Interactive run: pause, step, speed control, live parameters | 1 |
| Replications with confidence intervals; warm-up detection | 2 |
| Compare scenarios with common random numbers | 2 |
| Parameter sweep; Monte Carlo output distributions | 2 |
| Sensitivity analysis; design of experiments | 5 |
| Optimisation: single objective, constraints, noisy objectives | 5 |
| Multi-objective optimisation; calibration to data | 5 |
| Scripted experiments through the CLI and Python | 5, 7 |
| Reinforcement-learning environment | 7 |

## Data and connectivity

| Capability | Phase |
| :-- | :-: |
| Tables inside the model; CSV import and export | 2 |
| Excel import and export; distribution fitting from data | 5 |
| Parquet export; SQL over results | 5 |
| Database and HTTP sources (desktop and CLI) | 7 |
| Live data feeds for digital twins | 7 |

## Animation, layout and assets

| Capability | Phase |
| :-- | :-: |
| 2D animated layout, live queue and state display | 1 |
| Layout editor with paths, nodes, areas; plan image underlay | 3 |
| 3D view of the same layout; `.glb` import; camera bookmarks | 3 |
| Heatmaps: congestion, utilisation, travel | 3 |
| DXF underlay | 5 |
| Record a run and replay or scrub it; video export | 5 |
| Map tiles, offline-capable | 5 |

## Building and trusting a model

| Capability | Phase |
| :-- | :-: |
| Live validation, unit checking, problem list | 1-2 |
| Inspect entity; breakpoints; event trace viewer | 2 |
| Script editor: completion and errors; per-script timing | 2, 4 |
| Test cases stored with the model ("throughput is 100 +/- 5") | 2 |
| Git-friendly project folder and readable diffs | 1 |

## Sharing

| Capability | Phase |
| :-- | :-: |
| Offline web app; CLI | 1 |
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
- A hosted cloud service. The app stays useful with no server.
