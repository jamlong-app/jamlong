// Checks the documentation: links between Markdown files, and the built website
// (its links, headings, pictures and names of fields). Building it also checks
// that every object has a page, and that every model and number it names exists.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { must, root } from "./lib.mjs";

const problems = [];

/* Markdown in the repository */

const { stdout } = await must(
  "git",
  [
    ...["ls-files", "--cached", "--others", "--exclude-standard", "*.md"],
    ...[":!vendor/luau0-src", ":!apps/docs"],
  ],
  { echo: false },
);
let checked = 0;
for (const file of stdout.split("\n").filter(Boolean)) {
  if (!existsSync(join(root, file))) continue;
  const text = readFileSync(join(root, file), "utf8");
  for (const [, link] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^([a-z]+:|#)/i.test(link)) continue;
    checked++;
    const target = decodeURI(link.split("#")[0]);
    if (!existsSync(join(root, dirname(file), target))) {
      problems.push(`${file}: broken link ${link}`);
    }
  }
}

/* The website */

if (!existsSync(join(root, "packages/engine-host/src/generated/wasm"))) {
  await must(process.execPath, ["scripts/build-wasm.mjs"], { echo: false });
}
await must("pnpm", ["--filter", "@jamlong/docs", "build"], {
  echo: false,
  env: { ASTRO_TELEMETRY_DISABLED: "1", BASE: "/" },
});
const dist = join(root, "apps/docs/dist");
const pages = readdirSync(dist, { recursive: true })
  .map((name) => join(dist, name))
  .filter(
    (name) => name.endsWith(".html") && !name.includes(`${sep}studio${sep}`),
  );
const html = new Map(pages.map((name) => [name, readFileSync(name, "utf8")]));
const hasId = (page, id) =>
  html.get(page)?.includes(`id="${decodeURIComponent(id)}"`);

for (const [page, text] of html) {
  const name = relative(dist, page);
  const say = (what) => problems.push(`website, ${name}: ${what}`);
  const address = new URL(
    name.replaceAll(sep, "/").replace(/index\.html$/, ""),
    "https://site/",
  );
  for (const [, link] of text.matchAll(/<a\s[^>]*?href="([^"]*)"/g)) {
    const url = new URL(link.replaceAll("&amp;", "&"), address);
    if (url.origin !== address.origin || url.pathname.startsWith("/studio/")) {
      continue;
    }
    checked++;
    let target = join(dist, decodeURIComponent(url.pathname));
    if (existsSync(target) && statSync(target).isDirectory()) {
      target = join(target, "index.html");
    }
    if (!existsSync(target)) say(`broken link ${link}`);
    else if (url.hash.length > 1 && !hasId(target, url.hash.slice(1))) {
      say(`link to a missing part ${link}`);
    }
  }

  const main = /<main[\s\S]*<\/main>/.exec(text)?.[0] ?? "";
  if (!/<html[^>]*\slang="/.test(text)) say("no language");
  const levels = [...text.matchAll(/<h([1-6])[\s>]/g)].map(([, n]) => +n);
  if (levels.filter((n) => n === 1).length !== 1) say("needs one main heading");
  const inMain = [...main.matchAll(/<h([1-6])[\s>]/g)].map(([, n]) => +n);
  if (inMain.some((n, i) => i > 0 && n > inMain[i - 1] + 1)) {
    say("skips a level of headings");
  }
  for (const [image] of text.matchAll(/<img\s[^>]*>/g)) {
    if (!/\salt[\s=>]/.test(image)) say(`picture without a text: ${image}`);
  }
  for (const [picture] of text.matchAll(/<svg\s[^>]*role="img"[^>]*>/g)) {
    if (!/aria-label="[^"]+"/.test(picture)) say("drawing without a name");
  }
}

console.log(`Checked ${checked} links on ${pages.length} pages and in docs/`);
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
