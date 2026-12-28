// Runs the determinism model and every example natively and as WASM, and compares
// both with golden files. With --update, writes those from the native run.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { must, root } from "./lib.mjs";

const EVENTS = 10_000_000;
const REPLICATIONS = 30;
const update = process.argv.includes("--update");
const golden = join(root, "crates/sim-core/goldens/determinism.txt");
const quiet = { echo: false };

const native = async (...args) =>
  (
    await must(
      "cargo",
      [
        ...["run", "--release", "--quiet", "--package", "sim-core"],
        ...["--example", "determinism", "--", ...args],
      ],
      quiet,
    )
  ).stdout;
const wasm = async (...args) =>
  (await must(process.execPath, ["scripts/golden-wasm.mjs", ...args], quiet))
    .stdout;

/** Index of the first line that differs, or -1. */
function firstDifference(a, b) {
  const [left, right] = [a.split("\n"), b.split("\n")];
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) if (left[i] !== right[i]) return i;
  return -1;
}

await must(process.execPath, ["scripts/build-wasm.mjs"], quiet);
await must(
  "cargo",
  ["build", "--release", "--package", "sim-core", "--example", "determinism"],
  quiet,
);
await must("cargo", ["build", "--release", "--package", "sim-cli"], quiet);
const [nativeHashes, wasmHashes] = await Promise.all([
  native(`${EVENTS}`),
  wasm(`${EVENTS}`),
]);

const between = firstDifference(nativeHashes, wasmHashes);
if (between >= 0) {
  const args = ["--window", `${between}`];
  const [a, b] = await Promise.all([native(...args), wasm(...args)]);
  const line = firstDifference(a, b);
  const event = (between * 10_000 + line + 1).toLocaleString("en");
  console.error(`Native and WASM first differ at event ${event}:`);
  console.error(`  native: ${a.split("\n")[line]}`);
  console.error(`  WASM:   ${b.split("\n")[line]}`);
  process.exitCode = 1;
} else if (update) {
  writeFileSync(golden, nativeHashes);
  console.log("Updated the golden file. Explain why in the commit message.");
} else {
  const window = firstDifference(nativeHashes, readFileSync(golden, "utf8"));
  if (window >= 0) {
    console.error(
      `Native and WASM agree here, but differ from the golden file in window ${window}.\n` +
        "To see its events, run this on both systems and compare:\n" +
        `  cargo run --release -p sim-core --example determinism -- --window ${window}`,
    );
    process.exitCode = 1;
  } else {
    const last = nativeHashes.trim().split("\n").at(-1);
    console.log(
      `ok   ${EVENTS.toLocaleString("en")} events, native and WASM: ${last}`,
    );
  }
}

const jamlong = join(root, "target/release/jamlong");
const compare = async (name, file, what, cli, inWasm) => {
  const [{ stdout: a }, b] = await Promise.all([
    must(jamlong, cli, quiet),
    wasm(...inWasm),
  ]);
  const path = join(root, name, file);
  if (update && a === b) writeFileSync(path, a);
  const expected = existsSync(path) ? readFileSync(path, "utf8") : "";
  const problem =
    a !== b
      ? ["the CLI and WASM", a, b]
      : a !== expected && [`this run and ${file}`, a, expected];
  if (problem) {
    const [pair, left, right] = problem;
    const line = firstDifference(left, right);
    console.error(
      `${name}: ${pair} differ at line ${line + 1}:\n` +
        `  ${left.split("\n")[line]}\n  ${right.split("\n")[line]}`,
    );
    process.exitCode = 1;
  } else {
    console.log(`ok   ${name}: ${what}, CLI and WASM`);
  }
};
const inside = (folder) =>
  readdirSync(join(root, folder))
    .sort()
    .map((name) => `${folder}/${name}`)
    .filter((it) => existsSync(join(root, it, "model.json")));
for (const name of [
  ...inside("examples"),
  ...inside("packages/domain-packs"),
]) {
  const folder = join(root, name);
  const model = join(folder, "model.json");
  await compare(
    ...[name, "results.json", `${REPLICATIONS} runs`],
    [
      ...["run", model, "--json", "--seed", "42"],
      ...["--replications", `${REPLICATIONS}`],
    ],
    ["--model", folder, `${REPLICATIONS}`],
  );
  if (!existsSync(join(folder, "experiments.json"))) continue;
  await compare(
    ...[name, "experiment-results.json", "its experiment"],
    ["experiment", model, "--json"],
    ["--experiment", folder],
  );
}
