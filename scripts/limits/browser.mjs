// Measures the studio in a real browser, with models of growing size.
//
// `node scripts/limits/browser.mjs [moving|objects|log|results] [--slow=4]`
// runs in the Chromium of Playwright, where `--slow` makes the page as slow as
// on a weaker computer. With `--serve`, open the address in any browser.
// `--only=300,999` leaves out other sizes, `--most` sets the hard caps for
// drawing, `--warm=12000` waits longer before it measures moving orders, and
// `--profile` shows what takes the time. Needs `pnpm build` first.
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { lines } from "./models.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const dist = join(root, "apps/studio/dist");
const args = process.argv.slice(2);
const option = (name) =>
  args.find((it) => it.startsWith(`--${name}=`))?.split("=")[1];
const wanted = args.filter((it) => !it.startsWith("--"));

const hashOf = (made) => {
  const text = Buffer.from(JSON.stringify(made)).toString("base64url");
  return `#open=${text}`;
};
const labels = option("labels") !== "off";
// The hard caps for drawing, in place of the standard.
const limits = args.includes("--most")
  ? { gliding: 50_000, shown: 100_000, labels: 1000 }
  : {};
const base = { dark: false, tab: "results", speed: 600, labels, limits };
const TRAVEL = 1000;

const groups = {
  /** Orders on links, all of them moving. */
  moving: () =>
    [100, 1000, 5000, 10_000, 20_000, 50_000, 100_000].map((count) => {
      const every = (20 * TRAVEL) / count;
      const made = { count: 10, every, work: every / 2, travel: TRAVEL };
      return {
        name: `${count} moving`,
        hash: hashOf(lines({ ...made, hours: 23, steady: true })),
        preferences: base,
        // Without a graphics card, the studio needs some seconds to adapt.
        warm: Number(option("warm") ?? 4500),
      };
    }),
  /** Orders that stand in full waiting lines, up to 18 at each object. */
  standing: () =>
    [33, 100, 333].map((count) => ({
      name: `${count * 3} objects, full lines`,
      hash: hashOf(lines({ count, every: 1, work: 1e5, hours: 23 })),
      preferences: { ...base, speed: 60, labels: false },
      warm: 2500,
    })),
  /** Objects on the floor, with little to do. */
  objects: () =>
    [10, 33, 100, 333, 500, 1000].map((count) => ({
      name: `${count * 3} objects`,
      hash: hashOf(
        lines({ count, every: 60, work: 30, travel: 10, hours: 23 }),
      ),
      preferences: { ...base, speed: 60 },
      warm: 1500,
      zoom: true,
    })),
  /** Lines of the log in each second, with the Output panel open. */
  log: (tab = "output") =>
    [100, 1000, 10_000, 100_000, 1_000_000].map((perSecond) => {
      // At speed 60, with 7 lines for each order.
      const every = 420 / perSecond;
      return {
        name: `${perSecond} lines/s, ${tab}`,
        hash: hashOf(lines({ every, work: every / 2, hours: 23 })),
        preferences: { ...base, speed: 60, tab },
        warm: 1500,
      };
    }),
  /** Fast-forward, with many events or many objects. */
  forward: () =>
    [
      [1, 0.004, "results"],
      [1, 0.004, "output"],
      [100, 0.4, "results"],
    ].map(([count, every, tab]) => ({
      name: `${count * 3} objects, ${tab}`,
      hash: hashOf(lines({ count, every, work: every / 2, hours: 23 })),
      preferences: { ...base, tab },
      warm: 300,
      press: "fast-forward",
    })),
  /** The same with another panel, to compare. */
  results: () => groups.log("results"),
};
const names = wanted.length > 0 ? wanted : Object.keys(groups);
const only = option("only");
const cases = names
  .flatMap((name) => groups[name]())
  .filter(({ name }) => !only || only.split(",").includes(name.split(" ")[0]))
  .map((it) => ({ ...it, profile: args.includes("--profile") }));

const page = `<!doctype html><meta charset="utf-8"><title>Limits</title>
<style>body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}
p{position:fixed;right:8px;top:2px;margin:0;font:12px sans-serif}</style>
<iframe></iframe><p></p><script type="module" src="/page.js"></script>`;
const kinds = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};
const rows = [];
let finish = () => {};
const done = new Promise((resolve) => {
  finish = resolve;
});
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const send = (text, kind) => {
    // Allows `--profile`.
    const more = { "document-policy": "js-profiling" };
    response.writeHead(200, { "content-type": kind, ...more });
    response.end(text);
  };
  if (request.method === "POST") {
    let body = "";
    for await (const part of request) body += part;
    const value = JSON.parse(body);
    if (pathname === "/machine") console.log(value);
    if (pathname === "/result") {
      rows.push(value);
    }
    send("", "text/plain");
    if (pathname === "/done") finish();
    return;
  }
  if (pathname === "/") return send(page, "text/html");
  if (pathname === "/cases")
    return send(JSON.stringify(cases), "application/json");
  if (pathname === "/page.js")
    return send(
      readFileSync(new URL("page.js", import.meta.url)),
      "text/javascript",
    );
  const name = normalize(pathname.replace(/^\/studio\//, "/"));
  const file = join(dist, name === "/" ? "index.html" : name);
  if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404);
    return response.end();
  }
  send(readFileSync(file), kinds[extname(file)] ?? "application/octet-stream");
});
await new Promise((resolve) =>
  server.listen(Number(option("port") ?? 4180), "127.0.0.1", resolve),
);
const address = `http://localhost:${server.address().port}/`;

let browser;
if (args.includes("--serve")) {
  console.log(`Open ${address} and keep its window in front.`);
} else {
  const require = createRequire(join(root, "apps/studio/package.json"));
  const { chromium } = require("@playwright/test");
  browser = await chromium.launch({
    channel: "chromium",
    args: ["--enable-unsafe-swiftshader"],
  });
  const tab = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
  });
  tab.on("pageerror", (error) => console.log(`page error: ${error.message}`));
  tab.on("console", (message) => {
    if (message.type() === "error") console.log(`console: ${message.text()}`);
  });
  const slow = Number(option("slow") ?? 1);
  if (slow > 1) {
    const session = await tab.context().newCDPSession(tab);
    await session.send("Emulation.setCPUThrottlingRate", { rate: slow });
  }
  await tab.goto(address);
}
// A page that hangs is a result too.
const seconds = Number(option("seconds") ?? (browser ? 90 : 900));
const isDone = await Promise.race([
  done.then(() => true),
  new Promise((resolve) => setTimeout(resolve, seconds * 1000, false)),
]);
if (!isDone) console.log(`Not done after ${seconds} s: ${rows.length} rows`);
await browser?.close();
server.close();
for (const { name, profile } of rows) {
  if (!profile) continue;
  console.log(name);
  console.table(profile);
}
console.table(rows.map(({ profile: _, ...rest }) => rest));
process.exit(0);
