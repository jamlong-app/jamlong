import { cpSync } from "node:fs";
import { join } from "node:path";
import { must, root } from "./lib.mjs";

/** Builds the documentation, with the landing page on top of it as "/". */
export async function buildPages({ echo, env } = {}) {
  const options = { echo, env: { ASTRO_TELEMETRY_DISABLED: "1", ...env } };
  await Promise.all(
    ["docs", "landing"].map((name) =>
      must("pnpm", ["--filter", `@jamlong/${name}`, "build"], options),
    ),
  );
  const dist = join(root, "apps/docs/dist");
  cpSync(join(root, "apps/landing/dist"), dist, { recursive: true });
  return dist;
}
