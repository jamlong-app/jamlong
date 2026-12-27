// Installs the pinned tools into .tools/. Safe to run again.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { must } from "./lib.mjs";
import { cargoTools, toolsDir } from "./tools.mjs";

const build = join(toolsDir, "build");

for (const [name, version] of Object.entries(cargoTools)) {
  await must("cargo", [
    "install",
    "--locked",
    "--root",
    toolsDir,
    // A shared build folder lets the tools reuse each other's dependencies.
    "--target-dir",
    build,
    "--version",
    version,
    name,
  ]);
}
rmSync(build, { recursive: true, force: true });
