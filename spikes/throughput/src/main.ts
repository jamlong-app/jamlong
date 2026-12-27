import golden from "../../../crates/sim-core/goldens/throughput.txt?raw";
import type { Case, Command, Reply } from "./engine.worker";

interface Report {
  passed: boolean;
  lines: string[];
}

declare global {
  interface Window {
    probeReport?: Report;
  }
}

const ROUNDS = 5;
const ROUND_MS = 700;
const PAUSES = 20;
const PAUSE_LIMIT_MS = 100;

const report: Report = { passed: true, lines: [] };

function check(name: string, passed: boolean, detail = "") {
  report.passed &&= passed;
  report.lines.push(`${passed ? "ok  " : "FAIL"} ${name} ${detail}`.trimEnd());
}

const whole = (value: number) => Math.round(value).toLocaleString("en");
const sorted = (values: number[]) => values.toSorted((a, b) => a - b);
const median = (values: number[]) =>
  sorted(values)[Math.floor(values.length / 2)] ?? Number.NaN;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

class Engine {
  #worker = new Worker(new URL("./engine.worker.ts", import.meta.url), {
    type: "module",
  });
  #waiting?: { type: string; done(reply: Reply): void; fail(e: Error): void };
  /** Messages that arrived while running. */
  outputs = 0;

  constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.type === "output") this.outputs++;
      else if (data.type === "error") {
        this.#waiting?.fail(new Error(data.message));
      } else if (data.type === this.#waiting?.type) this.#waiting.done(data);
    };
    this.#worker.onerror = (event) =>
      this.#waiting?.fail(new Error(`worker: ${event.message}`));
  }

  send(command: Command) {
    this.#worker.postMessage(command);
  }

  ask<T extends Reply["type"]>(command: Command, type: T) {
    return new Promise<Extract<Reply, { type: T }>>((resolve, fail) => {
      const done = (reply: Reply) =>
        resolve(reply as Extract<Reply, { type: T }>);
      this.#waiting = { type, done, fail };
      this.send(command);
    });
  }
}

async function load(delays: Case) {
  const engine = new Engine();
  const loaded = await engine.ask({ type: "load", delays }, "loaded");
  return { engine, loaded };
}

/** Events per second without a break, from alternating rounds. */
async function measureSpeed() {
  const cases = await Promise.all(
    (["native", "script"] as const).map(async (name) => {
      const { engine, loaded } = await load(name);
      const { hash, inside, expected } = loaded;
      check(`${name}: golden hash`, hash === golden.trim(), hash);
      check(
        `${name}: full`,
        Math.abs(inside / expected - 1) < 0.02,
        `${whole(inside)} entities`,
      );
      return { name, engine, events: 50_000, rates: [] as number[] };
    }),
  );
  // Round 0 lets the browser finish optimising and shows how long rounds are.
  for (let round = 0; round <= ROUNDS; round++) {
    for (const c of cases) {
      const command = { type: "measure", events: c.events } as const;
      const { ms } = await c.engine.ask(command, "measured");
      const rate = c.events / ms;
      if (round > 0) c.rates.push(rate * 1000);
      c.events = Math.ceil(rate * ROUND_MS);
    }
  }
  const [native = 0, script = 0] = cases.map(({ name, rates }) => {
    const [low = 0] = sorted(rates);
    const high = sorted(rates).at(-1) ?? 0;
    report.lines.push(
      `     ${name}: ${whole(median(rates))} events/s (${whole(low)} to ${whole(high)})`,
    );
    return median(rates);
  });
  const share = ((1 - script / native) * 100).toFixed(0);
  report.lines.push(`     share of the run time that scripts add: ${share}%`);
  return cases;
}

/** From sending "pause" to the answer, at moments spread over the slices. */
async function measurePause(name: string, engine: Engine) {
  const waits: number[] = [];
  let events = 0;
  let running = 0;
  engine.outputs = 0;
  for (let i = 0; i < PAUSES; i++) {
    const started = performance.now();
    engine.send({ type: "run" });
    await sleep(60 + ((i * 7) % 30));
    const asked = performance.now();
    const paused = await engine.ask({ type: "pause" }, "paused");
    const answered = performance.now();
    waits.push(answered - asked);
    running += answered - started;
    events += paused.events;
  }
  const outputs = engine.outputs;
  await sleep(50);
  check(`${name}: stays paused`, engine.outputs === outputs && outputs > 0);
  const longest = Math.max(...waits);
  check(
    `${name}: pause`,
    longest < PAUSE_LIMIT_MS,
    `median ${median(waits).toFixed(1)} ms, longest ${longest.toFixed(1)} ms`,
  );
  report.lines.push(
    `     ${name}: ${whole((events / running) * 1000)} events/s in slices`,
  );
}

async function main() {
  for (const { name, engine } of await measureSpeed()) {
    await measurePause(name, engine);
  }
  const slow = await load("slow script");
  await measurePause("slow script", slow.engine);
}

main()
  .catch((error: unknown) => check("finished", false, String(error)))
  .finally(() => {
    const text = [navigator.userAgent, ...report.lines].join("\n");
    const element = document.getElementById("report");
    if (element) element.textContent = text;
    window.probeReport = report;
  });
