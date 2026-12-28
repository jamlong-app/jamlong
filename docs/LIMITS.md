# Limits

What keeps the studio from freezing, how far each limit goes, and why. Built on 28 December 2026.

A limit has two values. The **standard** suits a normal laptop, and people can change it in View, Limits. The **hard cap** cannot be passed. Limits never change what a simulation computes: the same model and seed give the same trace hash, with any limits. Limits on the engine count events and orders, not time, so a run pauses at the same event on every computer.

## The limits

| What | Standard | Hard cap | Above it |
| :-- | --: | --: | :-- |
| Orders that glide on screen | 10,000 | 50,000 | The others still show, but move 10 times a second instead of in each frame |
| Orders on screen, moving and standing | 20,000 | 100,000 | An even part shows, with "Showing 20,000 of 64,000 moving orders". Orders in the places of a Storage count too. All counts stay right |
| Names of objects and links in view | 300 | 1,000 | First the links lose theirs, then the objects, except for what is selected. Zooming in brings them back |
| Objects in a model, with all copies of subsystems | 3,000 | 20,000 | Above the standard a warning, above the cap the model does not run |
| Live output | 500 events/s | 5,000 events/s | The output waits, and says that all lines come when the run pauses or ends |
| Orders in the model at once | 1 million | 5 million | The run pauses, selects the object with most of them, and can go on up to the cap. There it ends with an error |
| Events in one run | 100 million | 5 billion | The same |
| Memory of all runs of an experiment together | 2 GB | 4 GB | Fewer runs side by side. The runs that are done show how much each needs |
| Orders at a time in a Source, copies in a Split | 10,000 | 100,000 | Above the first a warning, above the second an error at the setting. Not in the window, since it belongs to the model |
| Vehicles in a Fleet, and links that it serves | | 1,000 and 500 | An error at the setting. Not in the window, since they belong to the model |
| Links of a Fleet that keeps apart, and sections of all paths | | 200 and 100,000 | The same |
| Arrows between states that one order takes at the same moment | | 1,000 | The run ends with an error at the state, since they lead round in a circle |
| Places in a Storage, and its machines | | 20,000 and 100 | The same |

"Events/s" is events in each real second. A fast-forward is always above it.

The hard caps for orders, events, orders at a time and copies hold in every host, so the CLI ends such a run with the same error. The CLI takes 100,000 objects, because nobody waits for a floor there. The standards are in [`limits.ts`](../apps/studio/src/limits.ts) and in the `limits.ts` of `engine-host`, the hard caps for runs in `Limits::MOST` of `sim-core`.

**Drawing adapts.** No fixed number suits both a graphics card and a computer without one. When frames take longer than 25 ms for a second, the studio draws half as many orders, or a quarter above 100 ms, down to 500. If that does not help, something else is slow, and the orders come back. After some good seconds it tries more again, and less often each time that was too much. See `Pace` in `packages/renderer`.

Which orders show depends on their slot in the engine, so nobody flickers: those in the first half of a hash stay when the number is halved.

## The output stays complete

The engine keeps the last 100,000 lines. A run of 12 hours with 863,440 events makes 3,022,035, and until December 2026 the others were lost without a word.

Keeping every line needs too much memory. Running the model again does not: the same seed gives the same lines, at 2.9 million lines per second, text included. So:

1. During the run, the last 100,000 lines stay in memory.
2. Once it pauses or ends, the output says how many lines there are, and pages through all of them. Older ones come from a second engine that runs the model again in its own worker (`log.worker.ts`). Search and filters go through all lines in the same way. It shows how far it is, and can be cancelled.
3. The CSV file has all lines, written part by part while the model runs again.

After a crash there is no run to read from, so its lines are gone.

## Never freeze, never fail in silence

| Case | Before | Now |
| :-- | :-- | :-- |
| The engine crashes, such as with no memory left | The studio said "Running" for ever. Run and Stop did nothing until the page was loaded again | Another engine takes over, the model stays, and a message says what happened and where most orders were |
| The worker fails to load or to answer | Every question waited for ever | Each question ends with an error. After 2 s without an answer, a message offers to stop the engine |
| Too many events in one piece of time | Pause waited 2 s at 100,000 orders per second | Pieces are counted in work, not in time, and take about 8 ms, so Pause answers within 40 ms |
| Too many orders at once | The engine crashed between 10 and 20 million | It pauses at the limit |
| 4 billion orders at a time, or copies | The engine crashed in 2 s | An error at the setting |
| 2 million orders at a time | "Time stands still", which sends people to look for a circle that is not there | An error at the setting |
| 100,000 objects | Checking took 21 s and starting 55 s, with no way to stop it | An error above 20,000, and any slow check can be stopped |
| An experiment on all cores | One engine for each core but one, each up to 4 GB | Fewer side by side, by memory. If one crashes, its run is tried once more alone |
| The graphics stop | Starts again up to 5 times, then a message | The same |
| No graphics card | 3 frames per second with 10,000 orders | Drawing adapts, and a message says why |
| Scripts without end, or that take all memory | Stopped with a clear message | The same |
| Work without time, in a circle | Stopped with a clear message | The same |

`apps/studio/e2e/limits.spec.ts`, `worker-host.test.ts`, `experiment.test.ts` and the engine tests under "Limits" cover these.

## Measurements

Windows, Core i7-14700 (28 threads), GeForce RTX 5070 Ti, 16 GB for Linux. The studio ran in Edge 159 at 1894 x 987 on a 180 Hz screen. The engine ran as WASM in Node 26. "Page busy" is the share of the time in which the page could not react. "Before" is the state of the plan, without any limit.

**Orders that move** (10 lines, 30 objects)

| Moving | Frames per second | Page busy | With the hard caps | Before | Without a graphics card | Before |
| --: | --: | --: | --: | --: | --: | --: |
| 1,000 | 180 | 7% | | 180 | 11 | 11 |
| 10,000 | 179 | 41% | | 179 | 13 | 3 |
| 20,000 | 180 | 48% | | 180 | 13 | 2 |
| 50,000 | 179 | 50% | 179, 97% busy | 176, 96% busy | | |
| 100,000 | | | 135, 100% busy | 83, 100% busy | | |

**Orders that lie in racks.** The template Warehouse: 10,170 pallets in racks, 30 forklifts, 6 cranes and 100 to 200 other orders, at 60 times real time, measured on the same computer at 2002 x 994. Until 3.7 the pallets in the racks were placed again in each frame, like those that move. Now that happens only when one is put away or taken out, and they do not count as orders that glide.

| | Frames per second | Drawing, each frame | 95% of frames below | Page busy |
| :-- | --: | --: | --: | --: |
| Plan | 179 | 0.9 ms | 3.5 ms | 26% |
| Before | 179 | 2.0 ms | 5.7 ms | 53% |
| 3D | 180 | 0.8 ms | 2.6 ms | 25% |
| Before | 179 | 1.9 ms | 5.6 ms | 51% |

Without a graphics card each picture takes about 75 ms before the first order, at this size of the window. So fewer orders cannot bring more than 13 frames per second. In a window of 1280 x 720 it was 30.

**Objects.** Before, each name plate looked through all objects, 10 times a second.

| Objects | Frames per second | Before | Zooming | Before | Page busy |
| --: | --: | --: | --: | --: | --: |
| 300 | 180 | 174 | 125 | 35 | 13% |
| 999 | 179 | 40-59 | 55 | 7 | 14% |
| 1,500 | 179 | | 40 | | 18% |
| 3,000 | 179 | Not done in the time of the test | 28 | | 30% |

With full waiting lines, 999 objects keep the page 35% busy. Before it was 99%: the engine sent up to 300 orders for each line, and about 18 fit on the floor.

**Output.** An open Output panel takes 22% of the page's time at 100 lines per second, and 7% at 1,000,000, where it waits. So its speed never froze anything. It only stops being readable: above 1,500 lines per second, about 430 events, lines pass that nobody can see. That is where the standard comes from.

**Engine**

| Objects | Events per second, watched | Check the model | Before | Start it | Before |
| --: | --: | --: | --: | --: | --: |
| 3 | 5.2 million | | | | |
| 300 | 4.4 million | | | | |
| 3,000 | 3.1 million | | | | |
| 9,999 | | 0.09 s | 0.16 s | 0.08 s | 0.25 s |
| 19,998 | 1.4 million at 15,000 | 0.17 s | 0.8 s | 0.18 s | 1.0 s |

| Orders that wait | Memory |
| --: | --: |
| 1 million | 128 MB |
| 3 million | 544 MB |
| 10 million | 1.7 GB, only before |
| 20 million | Crash, only before |

A script that loops 900,000 times takes 13 ms for each order. The longest piece of work took 7.5 ms, from 100 to 100,000 orders per second. Fast-forward keeps the page at 175 to 180 frames per second and pauses within 31 ms.

## Not known yet

- **Weaker computers.** This machine is far faster than the reference laptop. The standards assume a page that is 4 times slower: 10,000 moving orders then take 8 ms of the 16.7 ms in a frame. Nobody has measured that.
- **macOS, Safari, Firefox and phones.** Only Edge on Windows and Chromium on Linux were measured. Safari may give a page less memory.
- **The desktop app** does not exist yet. A native engine has no 4 GB border, so its caps for orders and events may be higher.

To measure another computer, build the studio with `pnpm build`, then run `node scripts/limits/browser.mjs --serve` and open the address in its browser. `node scripts/limits/engine.mjs` and `node scripts/limits/failures.mjs` do the rest.
