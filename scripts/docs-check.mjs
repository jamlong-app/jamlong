// Checks that relative links in Markdown files point at files that exist.
// Coverage, example results and lessons join in milestone 1.6.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { must, root } from "./lib.mjs";

const { stdout } = await must(
  "git",
  [
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "*.md",
    ":!vendor/luau0-src",
  ],
  { echo: false },
);

let checked = 0;
const broken = [];
for (const file of stdout.split("\n").filter(Boolean)) {
  const text = readFileSync(join(root, file), "utf8");
  for (const [, link] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^([a-z]+:|#)/i.test(link)) continue;
    checked++;
    const target = decodeURI(link.split("#")[0]);
    if (!existsSync(join(root, dirname(file), target))) {
      broken.push(`${file}: ${link}`);
    }
  }
}

console.log(`Checked ${checked} relative links`);
if (broken.length > 0) {
  console.error(`Broken links:\n${broken.join("\n")}`);
  process.exitCode = 1;
}
