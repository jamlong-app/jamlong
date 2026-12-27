import {
  canRunEngine,
  oldBrowserMessage,
} from "../../../apps/studio/src/browser-support";
import init, {
  determinismHashes,
  ScriptProbe,
  scriptChecks,
} from "../../../apps/studio/src/generated/wasm/sim_wasm.js";
import golden from "../../../crates/sim-core/goldens/determinism.txt?raw";

export interface Report {
  passed: boolean;
  lines: string[];
}

const MILLION = 1_000_000;
const report: Report = { passed: true, lines: [] };

function check(name: string, passed: boolean, detail = "") {
  report.passed &&= passed;
  report.lines.push(`${passed ? "ok  " : "FAIL"} ${name} ${detail}`.trimEnd());
}

function speed(name: string, calls: number, run: () => void) {
  const started = performance.now();
  run();
  const seconds = (performance.now() - started) / 1000;
  const rate = Math.round(calls / seconds).toLocaleString("en");
  report.lines.push(`     ${name}: ${rate} calls/s`);
}

async function main() {
  if (!canRunEngine()) throw new Error(oldBrowserMessage);

  let started = performance.now();
  const { memory } = await init();
  const loading = performance.now() - started;
  report.lines.push(`     load: ${loading.toFixed(0)} ms`);

  started = performance.now();
  const hashes = determinismHashes(MILLION);
  const seconds = (performance.now() - started) / 1000;
  check(
    "a million events match the golden hashes",
    hashes !== "" && golden.startsWith(hashes),
    `${hashes.trim().split("\n").at(-1)}, ${seconds.toFixed(1)} s`,
  );

  const failures = scriptChecks();
  check("errors and limits, engine keeps running", failures === "", failures);

  const formula = new ScriptProbe(
    "local x = ... if x > 5 then return x * 2 + 1 end return x / 2",
  );
  speed("formula", MILLION, () => {
    // 0 to 5 give 7.5, 6 to 9 give 64.
    check("formula result", formula.sum(MILLION) === 71.5 * (MILLION / 10));
  });

  const loop = new ScriptProbe(
    "local x = ... for i = 1, 200 do x = x * 0.5 + i end return x",
  );
  speed("200-step loop", 20_000, () => loop.sum(20_000));

  // Text and tables on both sides of the script, and text across JavaScript.
  const text = new ScriptProbe(
    "local n, s = ... local t = {s, label(n)} return table.concat(t, ' ')",
  );
  const sizes: number[] = [];
  let wrong = 0;
  started = performance.now();
  for (let round = 0; round < 5; round++) {
    for (let i = 0; i < MILLION / 5; i++) {
      if (text.call(i, "กล่อง") !== `กล่อง item ${i}`) wrong++;
    }
    sizes.push(memory.buffer.byteLength);
  }
  const rate = Math.round((MILLION / (performance.now() - started)) * 1000);
  report.lines.push(
    `     text from JavaScript: ${rate.toLocaleString("en")} calls/s`,
  );
  check("a million calls, no corruption", wrong === 0, `${wrong} wrong`);
  check(
    "a million calls, no memory growth",
    sizes.at(-1) === sizes[1],
    sizes.map((bytes) => `${(bytes / 2 ** 20).toFixed(1)} MB`).join(", "),
  );
}

main()
  .catch((error: unknown) => check("finished", false, String(error)))
  .finally(() => self.postMessage(report));
