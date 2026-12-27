import { runLanes } from "./lib.mjs";
import { toolPath } from "./tools.mjs";

const node = process.execPath;
const deny = toolPath("cargo-deny");

// Steps that compile Rust share one lane, because cargo locks its build folder.
await runLanes([
  [
    [
      "clippy",
      "cargo",
      ["clippy", "--workspace", "--all-targets", "--", "-D", "warnings"],
    ],
    ["generated files", node, ["scripts/gen.mjs", "--check"]],
    ["wasm build", node, ["scripts/build-wasm.mjs"]],
    // The studio imports the types that the WASM build generates.
    ["tsc", "pnpm", ["--recursive", "run", "typecheck"]],
  ],
  [["rustfmt", "cargo", ["fmt", "--all", "--check"]]],
  [["biome", "pnpm", ["exec", "biome", "check", "--error-on-warnings", "."]]],
  [["npm licences", node, ["scripts/licences.mjs"]]],
  [["cargo licences", deny, ["check", "licenses", "bans", "sources"]]],
]);
