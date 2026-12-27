// Rust types -> JSON Schema -> TypeScript. With --check, only reports stale files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "json-schema-to-typescript";
import { must, root } from "./lib.mjs";

const { stdout } = await must(
  "cargo",
  ["run", "--quiet", "--package", "sim-schema", "--example", "print_schema"],
  { echo: false },
);
const schema = JSON.parse(stdout);
const types = await compile(schema, "ModelDocument", {
  bannerComment:
    "// GENERATED from crates/sim-schema by `pnpm gen`. Do not edit.",
  additionalProperties: false,
});

const dir = join(root, "packages/schema-types/src");
const files = {
  "model.schema.json": `${JSON.stringify(schema, null, 2)}\n`,
  "index.ts": types,
};

const stale = Object.entries(files).filter(([name, content]) => {
  const path = join(dir, name);
  return !existsSync(path) || readFileSync(path, "utf8") !== content;
});

if (!process.argv.includes("--check")) {
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of stale) writeFileSync(join(dir, name), content);
  console.log(`Updated ${stale.length} file(s) in packages/schema-types`);
} else if (stale.length > 0) {
  const names = stale.map(([name]) => name).join(", ");
  console.error(`packages/schema-types is stale (${names}). Run: pnpm gen`);
  process.exitCode = 1;
}
