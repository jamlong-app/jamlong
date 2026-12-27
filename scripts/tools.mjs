// Pinned tools that pnpm and rustup do not manage. They live in .tools/.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { root } from "./lib.mjs";

export const toolsDir = join(root, ".tools");

export const cargoTools = {
  "cargo-deny": "0.22.3",
  // Must match the wasm-bindgen crate version in Cargo.toml.
  "wasm-bindgen-cli": "0.2.131",
};

export function toolPath(name) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  const path = join(toolsDir, "bin", exe);
  if (!existsSync(path)) {
    throw new Error(`${name} is not installed. Run: pnpm bootstrap`);
  }
  return path;
}
