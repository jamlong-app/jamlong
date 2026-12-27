// Runs the built page in a real browser through WebDriver and prints the report.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const headless = ["--headless", "--no-sandbox"];
const browsers = {
  chrome: {
    driver: "chromedriver",
    folder: process.env.CHROMEWEBDRIVER,
    port: (p) => [`--port=${p}`],
    options: {
      "goog:chromeOptions": {
        args: headless,
        ...(process.env.CHROME_BIN && { binary: process.env.CHROME_BIN }),
      },
    },
  },
  firefox: {
    driver: "geckodriver",
    folder: process.env.GECKOWEBDRIVER,
    port: (p) => ["--port", `${p}`],
    options: { "moz:firefoxOptions": { args: ["-headless"] } },
  },
  safari: {
    driver: "safaridriver",
    port: (p) => ["--port", `${p}`],
    options: {},
  },
};

const name = process.argv[2];
const browser = browsers[name];
if (!browser) {
  throw new Error(`Choose one of: ${Object.keys(browsers).join(", ")}`);
}

const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
};
// pnpm starts this in the folder of the package, and spikes/throughput uses it too.
const dist = join(process.cwd(), "dist");
const server = createServer((request, response) => {
  const path = request.url === "/" ? "/index.html" : request.url;
  try {
    const body = readFileSync(join(dist, path));
    response.setHeader("content-type", types[extname(path)] ?? "text/plain");
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const driverPort = 9515;
const command = browser.folder
  ? join(browser.folder, browser.driver)
  : browser.driver;
const driver = spawn(command, browser.port(driverPort), { stdio: "inherit" });

async function send(method, path, body) {
  const response = await fetch(`http://127.0.0.1:${driverPort}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
  });
  const { value } = await response.json();
  if (!response.ok) throw new Error(`${path}: ${value.message}`);
  return value;
}

async function until(what, seconds, probe) {
  for (let i = 0; i < seconds * 4; i++) {
    const value = await probe();
    if (value) return value;
    await sleep(250);
  }
  throw new Error(`Timed out: ${what}`);
}

let session;
try {
  await until("driver start", 30, () =>
    send("GET", "/status").then(
      () => true,
      () => false,
    ),
  );
  const created = await send("POST", "/session", {
    capabilities: { alwaysMatch: browser.options },
  });
  session = `/session/${created.sessionId}`;
  const { browserName, browserVersion } = created.capabilities;
  console.log(`${browserName} ${browserVersion} on ${process.platform}`);

  await send("POST", `${session}/url`, {
    url: `http://127.0.0.1:${server.address().port}/`,
  });
  const report = await until("report", 120, () =>
    send("POST", `${session}/execute/sync`, {
      script: "return window.probeReport ?? null",
      args: [],
    }),
  );
  console.log(report.lines.join("\n"));
  if (!report.passed) process.exitCode = 1;
} finally {
  if (session) await send("DELETE", session).catch(() => {});
  driver.kill();
  server.close();
}
