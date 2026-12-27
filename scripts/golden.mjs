import { runLanes } from "./lib.mjs";

const node = process.execPath;

await runLanes([
  [
    ["native", "cargo", ["test", "--package", "sim-wasm", "--test", "golden"]],
    ["wasm build", node, ["scripts/build-wasm.mjs"]],
    ["wasm", node, ["scripts/golden-wasm.mjs"]],
  ],
]);
