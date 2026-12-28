// Gives the engine settings that could freeze it, each in a process of its own,
// and tells how it ends. `node scripts/limits/failures.mjs [case...]`
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  initSync,
  StudioRun,
} from "../../packages/engine-host/src/generated/wasm/sim_wasm.js";
import { lines, texts } from "./models.mjs";

const wasm = "../../packages/engine-host/src/generated/wasm/sim_wasm_bg.wasm";
const PATIENCE = 15_000;
/** Work without an end. */
const ANY = Number.MAX_SAFE_INTEGER;
const HUGE = 4_000_000_000;
const seconds = (value) => ({ value, unit: "s" });

/** One line, with changes to the settings of its Source and Service. */
const line = (change, options = {}) => {
  const made = lines({ steady: true, hours: 1, ...options });
  change(made.model.blocks, made.model);
  return texts(made);
};
const between = (blocks, model, settings) => {
  blocks.extra = { name: "Extra", settings };
  const { b0 } = model.connections;
  model.connections.c0 = { ...b0, from: "extra", to: "out0" };
  b0.to = "extra";
};
/** Text of a model, and the time that the first piece runs to. */
const cases = {
  "4 billion orders at a time": () =>
    line(({ in0 }) => {
      in0.settings.atATime = HUGE;
    }),
  "2 million orders at a time": () =>
    line(({ in0 }) => {
      in0.settings.atATime = 2_000_000;
      in0.settings.every.value = seconds(30);
    }),
  "4 billion copies": () =>
    line((blocks, model) =>
      between(blocks, model, { kind: "split", copies: HUGE }),
    ),
  "4 billion workers": () =>
    line(({ work0 }) => {
      work0.settings.workers = HUGE;
    }),
  "an order each nanosecond": () =>
    line(({ in0 }) => {
      in0.settings.every.value = seconds(1e-9);
    }),
  "work without time, in a circle": () =>
    line((blocks, model) => {
      blocks.work0.settings.time.value = seconds(0);
      model.connections.b0.to = "work0";
    }),
  "a script that never ends": () =>
    line(({ work0 }) => {
      work0.logic = {
        script: "function on_start(order)\nwhile true do end\nend",
      };
    }),
  "a script of 5 ms for each order": () =>
    line(
      ({ work0 }) => {
        const loop = "local n = 0 for i = 1, 900000 do n = n + i end";
        work0.logic = { script: `function on_start(order)\n${loop}\nend` };
      },
      { every: 0.1, work: 0.05 },
    ),
  "a script that uses all memory": () =>
    line(({ work0 }) => {
      const loop = "local t = {} for i = 1, 1e9 do t[i] = 'x' .. i end";
      work0.logic = { script: `function on_start(order)\n${loop}\nend` };
    }),
  "a script that prints for each order": () =>
    line(
      ({ work0 }) => {
        const loop = "for i = 1, 1000 do print(string.rep('x', 1000)) end";
        work0.logic = { script: `function on_start(order)\n${loop}\nend` };
      },
      { every: 1, work: 0.5 },
    ),
};

const one = process.argv[3];
if (process.argv[2] === "--one") {
  const { memory } = initSync({
    module: readFileSync(new URL(wasm, import.meta.url)),
  });
  let run;
  const start = performance.now();
  const say = (what) => {
    const ms = Math.round(performance.now() - start);
    const mb = Math.round(memory.buffer.byteLength / 2 ** 20);
    process.stdout.write(JSON.stringify({ what, ms, mb }));
  };
  try {
    run = new StudioRun(...cases[one](), 42);
    run.runFor(60, ANY);
    say(`ran to ${run.now()} s`);
  } catch (error) {
    let what = String(error);
    if (typeof error === "string") what = JSON.parse(error)[0].message;
    // Whether the engine still answers after this.
    let after = "answers after it";
    try {
      new StudioRun(...line(() => {}), 42).runFor(60, ANY);
    } catch (next) {
      after = `then: ${next}`;
    }
    say(`${what.slice(0, 90)} (${after.slice(0, 60)})`);
  }
} else {
  const wanted = process.argv.slice(2);
  const names = Object.keys(cases).filter(
    (name) => wanted.length === 0 || wanted.some((it) => name.includes(it)),
  );
  const ask = (name) =>
    new Promise((resolve) => {
      const file = fileURLToPath(import.meta.url);
      const child = spawn(process.execPath, [file, "--one", name]);
      let said = "";
      child.stdout.on("data", (data) => {
        said += data;
      });
      const timer = setTimeout(() => child.kill("SIGKILL"), PATIENCE);
      child.on("close", () => {
        clearTimeout(timer);
        const found = said ? JSON.parse(said) : { what: "FROZEN, killed" };
        resolve({ case: name, ms: `over ${PATIENCE}`, ...found });
      });
    });
  // Each can take 4 GB, so there are never more than two.
  const rows = [];
  const next = async () => {
    for (let name = names.shift(); name; name = names.shift())
      rows.push(await ask(name));
  };
  await Promise.all([next(), next()]);
  console.table(rows);
}
