// Builds the whole website into apps/docs/dist: the documentation, and the
// studio under /studio/. Set SITE and BASE for another address.
import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";
import { must, root } from "./lib.mjs";

const studio = join(root, "apps/studio/dist");
if (!existsSync(join(studio, "index.html"))) await must("pnpm", ["build"]);
await must("pnpm", ["--filter", "@jamlong/docs", "build"], {
  env: { ASTRO_TELEMETRY_DISABLED: "1" },
});
cpSync(studio, join(root, "apps/docs/dist/studio"), { recursive: true });
console.log("The website is in apps/docs/dist");
