// Runs scenarios of an experiment, one replication after the other. Several of
// these share the work (`ExperimentPool`).
import type { FromRunner, ToRunner } from "./experiment";
import {
  initSync,
  ScenarioRuns,
  usedMemory,
} from "./generated/wasm/sim_wasm.js";

let job: Extract<ToRunner, { type: "job" }> | null = null;
const scenarios = new Map<number, ScenarioRuns>();

/** Work between two looks at the memory. */
const PIECE = 100_000;

const reply = (message: FromRunner) => self.postMessage(message);

self.onmessage = ({ data }: MessageEvent<ToRunner>) => {
  if (data.type === "job") {
    job = data;
    return;
  }
  if (!job) return;
  const { scenario, replication } = data;
  const task = { scenario, replication };
  try {
    initSync({ module: job.module });
    let runs = scenarios.get(scenario);
    if (!runs) {
      const { model, layout, experiments } = job;
      runs = new ScenarioRuns(model, layout, experiments, scenario);
      scenarios.set(scenario, runs);
    }
    const run = runs.begin(replication);
    let outcome: string | undefined;
    let bytes = 0;
    while (outcome === undefined) {
      outcome = run.goOn(PIECE);
      if (usedMemory() === bytes) continue;
      bytes = usedMemory();
      reply({ ...task, bytes });
    }
    run.free();
    reply({ ...task, outcome });
  } catch (error) {
    // The engine fails with a JSON list of problems. Anything else is a crash.
    if (typeof error === "string") {
      reply({ ...task, problems: JSON.parse(error) });
    } else reply({ ...task, crash: String(error) });
  }
};
