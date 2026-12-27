// WASM half of `pnpm test:golden`. Takes the same arguments as the native half,
// crates/sim-core/examples/determinism.rs. `--model <folder> <replications>`
// prints what `jamlong run --json` does.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  determinismHashes,
  determinismWindow,
  initSync,
  runModel,
} from "../packages/engine-host/src/generated/wasm/sim_wasm.js";

const wasm = "../packages/engine-host/src/generated/wasm/sim_wasm_bg.wasm";
initSync({ module: readFileSync(new URL(wasm, import.meta.url)) });

const [first, second, third] = process.argv.slice(2);
const text = (name) => readFileSync(join(second, name), "utf8");
const outputs = {
  "--window": () => determinismWindow(Number(second)),
  "--model": () =>
    `${runModel(text("model.json"), text("layout.json"), Number(third), 42)}\n`,
};
process.stdout.write(outputs[first]?.() ?? determinismHashes(Number(first)));
