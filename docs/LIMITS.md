# Limits

Status: **plan, not built yet.** The measurements are from 28 December 2026, on the branch `performance-limits`.

A limit has two values. The **default** suits a normal laptop, and people can change it in Preferences. The **hard cap** cannot be passed. Limits never change what a simulation computes: the same model and seed give the same trace hash, with any limits. Limits on the engine count events and orders, not time, so a run stops at the same event on every computer.

## Proposed limits

| What | Default | Hard cap | Above it |
| :-- | --: | --: | :-- |
| Orders that glide on screen | 10,000 | 50,000 | The others still show, but move 10 times a second instead of in each frame |
| Orders on screen, moving and standing | 20,000 | 100,000 | An even part of each link and line shows, with "Showing 20,000 of 64,000". All counts stay right |
| Name plates and link labels in view | 300 | 1,000 | Only those of selected objects show. Zooming in brings the others back |
| Objects in a model, with all copies of subsystems | 3,000 | 20,000 | Above the default a warning, above the cap the model does not run |
| Live log | 500 events/s | 5,000 events/s | The log stops, and says that all lines come when the run ends or pauses |
| Orders in the model at once | 1 million | 5 million | The run pauses, names the object with the longest line, and can go on up to the cap |
| Events in one run | 100 million | 5 billion | The same |
| Orders at a time in a Source, copies in a Split | 10,000 | 100,000 | Above the default a warning, above the cap an error at the setting |
| Memory of all runs of an experiment together | 2 GB | 4 GB | Fewer runs side by side. The first run shows how much each needs |

"Events/s" is events in each real second. Fast-forward is always above it, so there the log is never live.

**Drawing limits adapt.** No fixed number suits both a graphics card and a computer without one. When frames take longer than 25 ms for a second, the studio halves what it draws, down to 500 orders. When they take less than 10 ms, it goes back up to the value in Preferences.

## The log stays complete

Today the engine keeps the last 100,000 lines and drops the others without a word. A run of 12 hours with 863,440 events made 3,022,035 lines, so 97% were lost.

Keeping every line needs too much memory. Running the model again does not: the same seed gives the same lines, at 2.7 million lines per second, text included. So:

1. During the run, the last 100,000 lines stay in memory, as now.
2. After the run, the output says how many lines there are, and shows any part of them. Older ones come from a second engine that runs the model again in its own worker. Search and filters go through all lines in the same way.
3. The CSV file has all lines, written in pieces while the model runs again. Today it ends at 100,000 without saying so.

## Never freeze, never fail in silence

| Case | Today | Planned |
| :-- | :-- | :-- |
| The engine crashes, such as with no memory left | The studio says "Running" for ever. Run and Stop do nothing until the page is loaded again | The engine starts again by itself, the model stays, and a message says what happened and at which object |
| The worker fails to load or to answer | Nothing listens, so every question waits for ever | Each question ends with an error. After 2 s without an answer, a message offers to stop the engine and start it again |
| Too many events in one piece of time | Pause waits: 2 s at 100,000 orders per second | Pieces are counted in events and begin small, so Pause answers within 100 ms |
| Too many orders at once | The engine crashes between 10 and 20 million | It pauses at the limit |
| 4 billion orders at a time, or copies | The engine crashes in 2 s | An error at the setting |
| 2 million orders at a time | "Time stands still", which sends people to look for a circle that is not there | An error at the setting |
| 100,000 objects | Checking takes 21 s and starting 55 s, with no way to stop it | An error above 20,000, and a slow check can be stopped |
| An experiment on all cores | One engine for each core but one, each up to 4 GB | Fewer side by side, by memory. If one crashes, its run is tried once more alone |
| The graphics stop | Starts again up to 5 times, then a message | The same |
| No graphics card | 14 frames per second at best, 3 with 10,000 orders | Drawing adapts, and a message says why |
| Scripts without end, or that take all memory | Stopped with a clear message | The same |
| Work without time, in a circle | Stopped with a clear message | The same |

## Measurements

Windows, Core i7-14700 (28 threads), GeForce RTX 5070 Ti, 16 GB for Linux. The studio ran in Edge 159 at 1894 x 987 on a 180 Hz screen. The engine ran as WASM in Node 26. "Page busy" is the share of the time in which the page could not react.

**Orders that move** (10 lines, 30 objects)

| Moving | Frames per second | Page work per frame | Page busy | Without a graphics card |
| --: | --: | --: | --: | --: |
| 1,000 | 180 | 0.4 ms | 8% | 11 fps |
| 10,000 | 179 | 2.0 ms | 36% | 3 fps |
| 20,000 | 180 | 3.1 ms | 55% | 2 fps |
| 50,000 | 176 | 5.4 ms | 96% | |
| 100,000 | 83 | 12 ms | 100% | |

**Objects.** This is what slows the studio down first, and not the orders. Each name plate looks through all objects, 10 times a second. A trial that looks once for all plates gave the last columns; it is not in the code yet.

| Objects | Frames per second | Zooming | After the trial | Zooming | Without labels | Zooming |
| --: | --: | --: | --: | --: | --: | --: |
| 300 | 174 | 35 | 180 | 69 | 179 | 172 |
| 999 | 40-59 | 7 | 170 | 19 | 179 | 44 |
| 1,500 | | | 158 | 12 | 180 | 28 |
| 3,000 | Not done in the time of the test | | 102 | 6 | | |

With full waiting lines and no labels, 999 objects keep the page 99% busy: the engine sends up to 300 orders for each line, and about 18 fit on the floor.

**Log.** An open Output panel takes 15 to 19% of the page's time, the same at 100 and at 1,000,000 lines per second, because it draws 150 rows 10 times a second. So the speed of the log does not freeze anything. It only stops being readable: above 1,500 lines per second, about 430 events, lines pass that nobody can see. That is where the default comes from.

**Engine**

| Objects | Events per second, watched | Check the model | Start it |
| --: | --: | --: | --: |
| 3 | 5.3 million | | |
| 300 | 4.4 million | | |
| 3,000 | 2.6 million | | |
| 9,999 | | 0.16 s | 0.25 s |
| 19,998 | 0.9 million at 15,000 | 0.8 s | 1.0 s |
| 30,000 | | 1.9 s | 4.2 s |
| 99,000 | | 21 s | 55 s |

| Orders that wait | Memory |
| --: | --: |
| 1 million | 128 MB |
| 3 million | 544 MB |
| 10 million | 1.7 GB |
| 20 million | Crash |

A script that loops 900,000 times takes 13 ms for each order. Fast-forward keeps the page at 168 to 180 frames per second and pauses within 43 ms.

## Not known yet

- **Weaker computers.** This machine is far faster than the reference laptop. The defaults assume a page that is 4 times slower: 10,000 moving orders then take 8 ms of the 16.7 ms in a frame. Nobody has measured that.
- **macOS, Safari, Firefox and phones.** Only Edge on Windows and Chromium on Linux were measured. Safari may give a page less memory.
- **The desktop app** does not exist yet. A native engine has no 4 GB border, so its caps for orders and events may be higher. The CLI keeps today's limit of 100,000 objects.

To measure another computer, build the studio with `pnpm build`, then run `node scripts/limits/browser.mjs --serve` and open the address in its browser. `node scripts/limits/engine.mjs` and `node scripts/limits/failures.mjs` do the rest.

## Steps

1. **Never freeze.** Engine errors, starting again, pieces counted in events, limits on orders and events, limits on settings, memory of experiments. Each row of the table above becomes a test.
2. **A complete log.** The live limit, all lines after the run, and all lines in the file.
3. **Drawing.** The name plates, labels by number, limits on orders, and drawing that adapts.
4. **Preferences.** A page for the limits, with the hard caps shown, and a page about them on the website.
