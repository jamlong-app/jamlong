import { must } from "./lib.mjs";
import { toolPath } from "./tools.mjs";

const target = "wasm32-unknown-unknown";
const bindgen = toolPath("wasm-bindgen");

await must("cargo", [
  "build",
  "--release",
  "--package",
  "sim-wasm",
  "--target",
  target,
]);
await must(bindgen, [
  "--target",
  "web",
  "--out-dir",
  "apps/studio/src/generated/wasm",
  `target/${target}/release/sim_wasm.wasm`,
]);
