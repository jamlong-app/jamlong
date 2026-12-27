// WASM half of `pnpm test:golden`. The native half is crates/sim-wasm/tests/golden.rs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  initSync,
  selfCheckHash,
} from "../apps/studio/src/generated/wasm/sim_wasm.js";

const read = (path) => readFileSync(new URL(path, import.meta.url));

initSync({
  module: read("../apps/studio/src/generated/wasm/sim_wasm_bg.wasm"),
});
const golden = read("../crates/sim-core/goldens/self_check.txt");
assert.equal(selfCheckHash(), golden.toString().trim());
