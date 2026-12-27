// WASM half of `pnpm test:golden`. Takes the same arguments as the native half,
// crates/sim-core/examples/determinism.rs.
import { readFileSync } from "node:fs";
import {
  determinismHashes,
  determinismWindow,
  initSync,
} from "../apps/studio/src/generated/wasm/sim_wasm.js";

const wasm = "../apps/studio/src/generated/wasm/sim_wasm_bg.wasm";
initSync({ module: readFileSync(new URL(wasm, import.meta.url)) });

const [first, second] = process.argv.slice(2);
process.stdout.write(
  first === "--window"
    ? determinismWindow(Number(second))
    : determinismHashes(Number(first)),
);
