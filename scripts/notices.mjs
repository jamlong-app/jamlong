// Writes the licences of everything that ships in the studio and the website to
// one text file. The app shows it from the About window, also offline.
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { must, root } from "./lib.mjs";

const target = join(root, "apps/studio/public/licences.txt");
// They have no licence file of their own, but belong to a package that has.
const partOf = { "mlua-sys": "mlua", "react-compiler-runtime": "react" };

const read = (path) =>
  readFileSync(path, "utf8").replaceAll("\r\n", "\n").trim();

/** Every licence file in a folder, without repeating the same text. */
function licenceIn(folder) {
  const names = readdirSync(folder)
    .filter((name) => /^(licen[cs]e|copying|notice|unlicense)/i.test(name))
    .filter((name) => !name.endsWith(".spdx"))
    .sort();
  const texts = names.flatMap((name) => {
    const path = join(folder, name);
    if (!statSync(path).isDirectory()) return read(path);
    return readdirSync(path)
      .sort()
      .map((file) => read(join(path, file)));
  });
  return [...new Set(texts)].join("\n\n");
}

/** Crates in the WASM file. Build tools and macros leave no code in it. */
async function crates() {
  const { stdout } = await must(
    "cargo",
    [
      ...["metadata", "--format-version", "1", "--locked"],
      ...["--filter-platform", "wasm32-unknown-unknown"],
    ],
    { echo: false },
  );
  const { packages, resolve } = JSON.parse(stdout);
  const byId = new Map(packages.map((it) => [it.id, it]));
  const nodes = new Map(resolve.nodes.map((it) => [it.id, it]));
  const isMacro = (it) => it.targets.some((t) => t.kind.includes("proc-macro"));
  const seen = new Set();
  const visit = (id) => {
    if (seen.has(id) || isMacro(byId.get(id))) return;
    seen.add(id);
    for (const { pkg, dep_kinds } of nodes.get(id).deps) {
      if (dep_kinds.some(({ kind }) => kind === null)) visit(pkg);
    }
  };
  visit(packages.find((it) => it.name === "sim-wasm").id);
  const used = [...seen].map((id) => byId.get(id)).filter((it) => it.source);
  return used.map(({ name, version, license, manifest_path }) => {
    const other = packages.find((it) => it.name === partOf[name]);
    const folder = dirname(other?.manifest_path ?? manifest_path);
    return { name, version, license, text: licenceIn(folder) };
  });
}

/** Where a package is, as seen from another one. */
function folderOf(name, from) {
  const base = createRequire(join(from, "package.json"))
    .resolve.paths(name)
    .map((path) => join(path, name))
    .find((path) => existsSync(join(path, "package.json")));
  if (!base) throw new Error(`${name} is not installed`);
  return realpathSync(base);
}
function npmPackage(name, base) {
  const { version, license } = JSON.parse(read(join(base, "package.json")));
  const folder = partOf[name] ? folderOf(partOf[name], base) : base;
  return { name, version, license, text: licenceIn(folder) };
}

/** npm packages that the studio and its own packages need to run. */
function npmPackages() {
  const found = new Map();
  const visit = (folder) => {
    const { dependencies = {} } = JSON.parse(
      read(join(folder, "package.json")),
    );
    for (const name of Object.keys(dependencies)) {
      if (found.has(name)) continue;
      const base = folderOf(name, folder);
      const isOurs = name.startsWith("@jamlong/");
      found.set(name, isOurs ? null : npmPackage(name, base));
      visit(base);
    }
  };
  visit(join(root, "apps/studio"));
  return [...found.values()].filter(Boolean);
}

/** Packages that put code of their own into the pages of the website. Their
 * dependencies only work while the pages are built. */
function websitePackages() {
  const docs = join(root, "apps/docs");
  const starlight = folderOf("@astrojs/starlight", docs);
  return [
    npmPackage("astro", folderOf("astro", docs)),
    npmPackage("@astrojs/react", folderOf("@astrojs/react", docs)),
    npmPackage("@astrojs/starlight", starlight),
    // Its search box, @pagefind/default-ui, comes without a file of its own.
    npmPackage("pagefind", folderOf("pagefind", starlight)),
  ];
}

const own = (name, license, file) => ({
  ...{ name, license, version: "" },
  text: read(join(root, file)),
});
const parts = [
  ...(await crates()),
  ...npmPackages(),
  ...websitePackages(),
  own("Luau", "MIT", "vendor/luau0-src/LICENSE"),
  own("Rust standard library", "MIT OR Apache-2.0", "scripts/notices/rust.txt"),
  own("wasi-libc", "MIT and others", "scripts/notices/wasi-libc.txt"),
  own(
    "LLVM runtime libraries (libc++, libc++abi, libunwind)",
    "Apache-2.0 WITH LLVM-exception",
    "scripts/notices/llvm.txt",
  ),
];
const without = parts.filter(({ text }) => !text).map(({ name }) => name);
if (without.length > 0) {
  throw new Error(`No licence text found for ${without.join(", ")}`);
}
parts.sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1));

// Many packages share the same text, such as Apache-2.0, so print each once.
const byText = Map.groupBy(parts, ({ text }) => text);
const title = ({ name, version, license }) =>
  `${[name, version].filter(Boolean).join(" ")} (${license})`;
const line = "=".repeat(78);
const page = [
  "Jamlong is free software under the GNU Affero General Public License,\nversion 3. Its source code: https://github.com/jamlong-app/jamlong\n\nIt contains the libraries below, each under its own licence.",
  parts.map(title).join("\n"),
  ...[...byText].map(
    ([text, users]) =>
      `${line}\n${users.map(title).join("\n")}\n${line}\n\n${text}`,
  ),
].join("\n\n");
writeFileSync(target, `${page}\n`);
console.log(`Wrote the licences of ${parts.length} libraries`);
