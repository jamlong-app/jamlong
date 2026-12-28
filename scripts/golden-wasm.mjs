// WASM half of `pnpm test:golden`. Takes the same arguments as the native half,
// crates/sim-core/examples/determinism.rs. `--model <folder> <replications>`
// prints what `jamlong run --json` does, and `--experiment <folder>` what
// `jamlong experiment --json` does.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  determinismHashes,
  determinismWindow,
  evaluateExperiment,
  initSync,
  runModel,
  ScenarioRuns,
} from "../packages/engine-host/src/generated/wasm/sim_wasm.js";

const wasm = "../packages/engine-host/src/generated/wasm/sim_wasm_bg.wasm";
initSync({ module: readFileSync(new URL(wasm, import.meta.url)) });

const [first, second, third] = process.argv.slice(2);
const text = (name) => readFileSync(join(second, name), "utf8");
function experiment() {
  const files = ["model.json", "layout.json", "experiments.json"].map(text);
  const { replications = 10, scenarios = [] } = JSON.parse(files[2]);
  const outcomes = [null, ...scenarios].map((_, number) => {
    const runs = new ScenarioRuns(...files, number);
    // In pieces, as in the studio. The CLI does each run at once.
    return Array.from({ length: replications }, (_, i) => {
      const run = runs.begin(i);
      for (;;) {
        const outcome = run.goOn(1000);
        if (outcome !== undefined) return outcome;
      }
    });
  });
  const lists = outcomes.map((list) => `[${list.join()}]`);
  return `${evaluateExperiment(files[2], '{"schemaVersion":1}', `[${lists.join()}]`)}\n`;
}
const outputs = {
  "--window": () => determinismWindow(Number(second)),
  "--experiment": experiment,
  "--model": () =>
    `${runModel(text("model.json"), text("layout.json"), Number(third), 42)}\n`,
};
process.stdout.write(outputs[first]?.() ?? determinismHashes(Number(first)));
