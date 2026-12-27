// Recreates vendor/luau0-src: the published crate, without parts we never build,
// plus vendor/luau0-src.patch. Run it after changing the version or the patch.
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { must, root } from "./lib.mjs";
import { toolsDir } from "./tools.mjs";

const version = "0.24.1+luau748";
// The checksum that crates.io lists for this version.
const sha256 =
  "ab2f621c6f730cd6bce953ba86144e1c3acd1e7b4f0032bfac14d31ea2c9fb34";
const unused = [
  ".cargo_vcs_info.json",
  ".github",
  ".gitignore",
  "Cargo.lock",
  "Cargo.toml.orig",
  "update.sh",
  "luau/CodeGen",
];

const url = `https://static.crates.io/crates/luau0-src/luau0-src-${version}.crate`;
const response = await fetch(url);
if (!response.ok) throw new Error(`Download failed: ${response.status}`);
const data = Buffer.from(await response.arrayBuffer());
const actual = createHash("sha256").update(data).digest("hex");
if (actual !== sha256) throw new Error(`Checksum mismatch: ${actual}`);

// Relative paths, because GNU tar on Windows reads "C:" as a host name.
const temp = ".tools/luau-download";
mkdirSync(join(root, temp), { recursive: true });
writeFileSync(join(root, temp, "luau.crate"), data);
await must("tar", ["-xzf", `${temp}/luau.crate`, "-C", temp]);

const source = join(toolsDir, "luau-download", `luau0-src-${version}`);
const target = join(root, "vendor/luau0-src");
for (const path of unused) {
  rmSync(join(source, path), { recursive: true, force: true });
}
rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });
rmSync(join(root, temp), { recursive: true, force: true });
await must("git", ["apply", "vendor/luau0-src.patch"]);
console.log(`Recreated vendor/luau0-src from ${version}`);
