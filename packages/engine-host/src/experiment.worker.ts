// Runs scenarios of an experiment, one replication after the other. Several of
// these share the work (`ExperimentPool`).
import type { FromRunner, ToRunner } from "./experiment";
import { initSync, ScenarioRuns } from "./generated/wasm/sim_wasm.js";

let job: Extract<ToRunner, { type: "job" }> | null = null;
const scenarios = new Map<number, ScenarioRuns>();

const reply = (message: FromRunner) => self.postMessage(message);

self.onmessage = ({ data }: MessageEvent<ToRunner>) => {
  if (data.type === "job") {
    initSync({ module: data.module });
    job = data;
    return;
  }
  if (!job) return;
  const { scenario, replication } = data;
  try {
    let runs = scenarios.get(scenario);
    if (!runs) {
      const { model, layout, experiments } = job;
      runs = new ScenarioRuns(model, layout, experiments, scenario);
      scenarios.set(scenario, runs);
    }
    reply({ ...data, outcome: runs.run(replication) });
  } catch (error) {
    // The engine fails with a JSON list of problems.
    const problems =
      typeof error === "string"
        ? JSON.parse(error)
        : [{ severity: "error", message: String(error) }];
    reply({ ...data, problems });
  }
};
