// Builds the whole website into apps/docs/dist: the landing page as "/", the
// documentation, and the studio under /studio/. Set SITE and BASE for another
// address.
import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";
import { buildPages } from "./build-pages.mjs";
import { must, root } from "./lib.mjs";

const studio = join(root, "apps/studio/dist");
if (!existsSync(join(studio, "index.html"))) await must("pnpm", ["build"]);
const dist = await buildPages();
cpSync(studio, join(dist, "studio"), { recursive: true });
console.log("The website is in apps/docs/dist");
