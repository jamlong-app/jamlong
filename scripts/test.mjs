import { runLanes } from "./lib.mjs";

await runLanes([
  [["cargo test", "cargo", ["test", "--workspace"]]],
  [["vitest", "pnpm", ["exec", "vitest", "run"]]],
]);
