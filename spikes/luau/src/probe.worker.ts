import golden from "../../../crates/sim-core/goldens/determinism.txt?raw";
import {
  canRunEngine,
  oldBrowserMessage,
} from "../../../packages/engine-host/src/browser-support";
import init, {
  determinismHashes,
  ScriptChecks,
  ScriptProbe,
} from "../../../packages/engine-host/src/generated/wasm/sim_wasm.js";

export interface Report {
  passed: boolean;
  lines: string[];
}

// Browsers record 10 to 100 stack frames by default.
(Error as { stackTraceLimit?: number }).stackTraceLimit = 10_000;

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

/** Calls itself `depth` times, then runs `then` with that much stack in use. */
function atDepth(depth: number, then: () => void) {
  if (depth > 0) atDepth(depth - 1, then);
  else then();
}

/** How deep plain JavaScript can recurse: a measure of the worker's stack. */
function stackDepth(): number {
  let depth = 0;
  try {
    for (depth = 256; ; depth += 256) atDepth(depth, () => {});
  } catch {
    return depth;
  }
}

/**
 * Runs every check. If one stops the engine, says which one and why.
 *
 * A quarter of the stack is already in use. Browsers need a different amount on each
 * run, so a check that only just fits would otherwise fail now and then.
 */
function runScriptChecks(stack: number): string {
  const checks = new ScriptChecks();
  for (let i = 0; i < checks.count; i++) {
    const name = checks.name(i);
    try {
      atDepth(Math.floor(stack / 4), () => checks.run(i));
    } catch (error) {
      const frames = (error instanceof Error && error.stack?.split("\n")) || [];
      report.lines.push(
        `     engine stopped at check ${i}: ${name}`,
        `     ${error}, ${frames.length} stack frames, innermost first:`,
        ...frames.slice(0, 40).map((frame) => `       ${frame.trim()}`),
      );
      throw error;
    }
  }
  return checks.failures;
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

  const stack = stackDepth();
  report.lines.push(`     JavaScript stack depth: ${stack} calls`);
  const failures = runScriptChecks(stack);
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
