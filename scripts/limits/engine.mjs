// Measures what the engine can do in WASM, as the worker of the studio uses it.
// `node scripts/limits/engine.mjs [part...]`
import { readFileSync } from "node:fs";
import {
  checkModel,
  initSync,
  runModel,
  StudioRun,
} from "../../packages/engine-host/src/generated/wasm/sim_wasm.js";
import { lines, texts } from "./models.mjs";

const wasm = "../../packages/engine-host/src/generated/wasm/sim_wasm_bg.wasm";
const { memory } = initSync({
  module: readFileSync(new URL(wasm, import.meta.url)),
});
const ALL = 0xffffffff;
/** Work without an end, and the most orders on screen. */
const [ANY, MOST] = [Number.MAX_SAFE_INTEGER, 20_000];
const megabytes = () => memory.buffer.byteLength / 2 ** 20;
const round = (n, digits = 3) => Number(n.toPrecision(digits));
const time = (work, times = 1) => {
  const start = performance.now();
  for (let i = 0; i < times; i++) work();
  return (performance.now() - start) / times;
};
const table = (title, rows) => {
  console.log(`\n${title}`);
  console.table(rows);
};

const parts = {
  /** Events per second, with nobody watching and as in the studio. */
  speed() {
    const rows = [];
    for (const [count, every, workers] of [
      [1, 0.01, 1],
      [10, 0.1, 1],
      [100, 1, 1],
      [1000, 10, 1],
      [5000, 50, 1],
    ]) {
      const texted = texts(
        lines({ count, every, work: every / 2, workers, hours: 1 }),
      );
      const plain = time(() => runModel(...texted, 1, 42));
      const run = new StudioRun(...texted, 42);
      const watched = time(() => run.runFor(3600, ANY));
      // Arrival and end of work.
      const orders = JSON.parse(run.report()).created.mean;
      const events = orders * 2;
      rows.push({
        blocks: count * 3,
        events: Math.round(events),
        "unwatched, events/s": Math.round(events / (plain / 1000)),
        "watched, events/s": Math.round(events / (watched / 1000)),
      });
      run.free();
    }
    table("Speed", rows);
  },

  /** What one picture costs the worker. */
  frame() {
    const rows = [];
    for (const [count, travel] of [
      [10, 100],
      [10, 1000],
      [100, 1000],
      [1000, 1000],
      [3000, 1000],
    ]) {
      const every = 10;
      const texted = texts(lines({ count, every, work: 5, travel, hours: 4 }));
      const run = new StudioRun(...texted, 42);
      run.runFor(3600, ANY);
      const motion = run.motion(MOST);
      rows.push({
        blocks: count * 3,
        entities: motion.length / 7,
        "motion, ms": round(time(() => run.motion(MOST), 5)),
        "motion, MB": round((motion.length * 4) / 2 ** 20),
        "live and heat, ms": round(time(() => [run.live(), run.heat()], 5)),
        "report, ms": round(time(() => run.report())),
        "log, ms": round(
          time(() => run.log(Number.MAX_SAFE_INTEGER, ALL, -1, 0, 150), 5),
        ),
      });
      run.free();
    }
    table("One picture", rows);
  },

  /** Checking and starting a model. */
  compile() {
    const rows = [];
    for (const count of [33, 333, 1666, 3333, 6666]) {
      const texted = texts(lines({ count }));
      const check = time(() => checkModel(...texted, 3000));
      let run;
      const start = time(() => {
        run = new StudioRun(...texted, 42);
      });
      run.free();
      rows.push({
        blocks: count * 3,
        "text, MB": round(texted.join("").length / 2 ** 20),
        "check, ms": Math.round(check),
        "start, ms": Math.round(start),
      });
    }
    table("Models", rows);
  },

  /** Entities that wait, until the memory is full. */
  memory() {
    const rows = [];
    // One line in which nobody is served: work takes longer than the run.
    const texted = texts(
      lines({ every: 1, atATime: 1000, work: 1e6, steady: true, hours: 12 }),
    );
    const before = megabytes();
    const run = new StudioRun(...texted, 42);
    for (const at of [100, 1000, 3000, 10000, 20000, 40000]) {
      let failed = "";
      const ms = time(() => {
        try {
          run.runFor(at + 0.5, ANY);
        } catch (error) {
          failed = String(error).slice(0, 60);
        }
      });
      rows.push({
        "entities inside": at * 1000,
        "memory, MB": Math.round(megabytes() - before),
        "ms since the row above": Math.round(ms),
        failed,
      });
      if (failed) break;
    }
    table("Memory", rows);
  },

  /** Lines of the log: how many there are, and what reading them costs. */
  log() {
    const texted = texts(lines({ every: 0.1, work: 0.05, hours: 12 }));
    const run = new StudioRun(...texted, 42);
    run.runFor(43200, ANY);
    const events = JSON.parse(run.report()).created.mean * 2;
    const last = run.log(Number.MAX_SAFE_INTEGER, ALL, -1, 0, 1);
    const made = (last[0] ?? 0) + 1;
    let kept = 0;
    let before = Number.MAX_SAFE_INTEGER;
    const all = time(() => {
      for (;;) {
        const part = run.log(before, ALL, -1, 0, 2000);
        if (part.length === 0) break;
        kept += part.length / 7;
        before = part[part.length - 7];
      }
    });
    // A filter that nothing fits looks at every line that is kept.
    const none = time(
      () => run.log(Number.MAX_SAFE_INTEGER, ALL, -1, 1e12, 150),
      5,
    );
    table("Log", [
      {
        events,
        "lines made": made,
        "lines per event": round(made / events),
        "lines kept": kept,
        "read all kept, ms": round(all),
        "filter without a match, ms": round(none),
      },
    ]);
    run.free();
  },

  /** All lines of a long run, by running it again, as text for a file. */
  replay() {
    const texted = texts(lines({ every: 0.1, work: 0.05, hours: 3 }));
    const run = new StudioRun(...texted, 42);
    const piece = 600;
    let [rows, size, after] = [0, 0, -1];
    const ms = time(() => {
      for (let at = piece; at <= 10_800; at += piece) {
        run.runFor(at, ANY);
        const found = [];
        let before = Number.MAX_SAFE_INTEGER;
        while (before > after + 1) {
          const part = run.log(before, ALL, -1, 0, 2000);
          for (let i = 0; i < part.length && part[i] > after; i += 7) {
            const [, clock, element, what, number, seconds] = part.subarray(
              i,
              i + 7,
            );
            found.push(`${clock},${element},${what},${number},${seconds}\n`);
          }
          before = part[part.length - 7] ?? 0;
        }
        after += found.length;
        rows += found.length;
        size += found.reverse().join("").length;
      }
    });
    table("All lines again", [
      {
        lines: rows,
        "text, MB": round(size / 2 ** 20),
        ms: Math.round(ms),
        "lines/s": Math.round(rows / (ms / 1000)),
      },
    ]);
    run.free();
  },

  /** The longest time until the worker can look at a Pause, as it goes on. */
  pause() {
    const rows = [];
    for (const every of [1e-2, 1e-3, 1e-4, 1e-5]) {
      const texted = texts(lines({ every, work: every / 2, hours: 1 }));
      const run = new StudioRun(...texted, 42);
      let [piece, longest] = [16, 0];
      const end = performance.now() + 1000;
      while (performance.now() < end && !run.runFor(3600, 0)) {
        const ms = time(() => run.runFor(3600, piece));
        longest = Math.max(longest, ms);
        // As in `engine.worker.ts`.
        if (ms < 4) piece *= 2;
        else if (ms > 12) piece = Math.max(16, (piece * 8) / ms);
      }
      rows.push({
        "orders per second": 1 / every,
        "longest piece, ms": round(longest),
      });
      run.free();
    }
    table("Pause", rows);
  },
};

const wanted = process.argv.slice(2);
for (const [name, part] of Object.entries(parts)) {
  if (wanted.length === 0 || wanted.includes(name)) part();
}
