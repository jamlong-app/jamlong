// Serves the built page, opens it in a real browser and prints what it reports.
// `serve` only prints the address, to open by hand in any browser.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

// Machines without a GPU, such as CI runners, need software rendering by name.
// SOFTWARE_GPU=1 turns it on. Its frame times say nothing about real machines.
const chromeFlags = [
  "--no-sandbox",
  "--window-size=1920,1200",
  "--enable-unsafe-webgpu",
  ...(process.env.SOFTWARE_GPU
    ? [
        "--use-angle=swiftshader",
        "--use-webgpu-adapter=swiftshader",
        "--ignore-gpu-blocklist",
        ...(process.platform === "linux"
          ? ["--use-vulkan=swiftshader", "--enable-features=Vulkan"]
          : []),
      ]
    : []),
];
const browsers = {
  chrome: {
    driver: "chromedriver",
    folder: process.env.CHROMEWEBDRIVER,
    port: (p) => [`--port=${p}`],
    options: {
      "goog:chromeOptions": {
        args: ["--headless", ...chromeFlags],
        ...(process.env.CHROME_BIN && { binary: process.env.CHROME_BIN }),
      },
    },
  },
  firefox: {
    driver: "geckodriver",
    folder: process.env.GECKOWEBDRIVER,
    port: (p) => ["--port", `${p}`],
    options: {
      "moz:firefoxOptions": {
        args: ["-headless"],
        prefs: {
          "dom.webgpu.enabled": true,
          "gfx.webgpu.ignore-blocklist": true,
          ...(process.env.SOFTWARE_GPU && {
            "webgl.force-enabled": true,
            "webgl.forbid-software": false,
            // Only Windows reads this one.
            "webgl.angle.force-warp": true,
          }),
        },
      },
    },
  },
  safari: {
    driver: "safaridriver",
    port: (p) => ["--port", `${p}`],
    options: {},
  },
};

const name = process.argv[2];
const query = process.argv[3] ?? "";
const browser = browsers[name];
if (!browser && name !== "serve") {
  throw new Error(`Choose one of: serve, ${Object.keys(browsers).join(", ")}`);
}

const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
};
const dist = join(import.meta.dirname, "dist");
const { promise: finished, resolve: finish } = Promise.withResolvers();
const server = createServer(async (request, response) => {
  if (request.method === "POST") {
    let body = "";
    for await (const chunk of request) body += chunk;
    if (request.url === "/progress") console.log(body);
    if (request.url === "/finish") finish(JSON.parse(body));
    response.end();
    return;
  }
  const { pathname } = new URL(request.url, "http://localhost");
  try {
    const body = readFileSync(
      join(dist, pathname === "/" ? "index.html" : pathname),
    );
    response.setHeader("content-type", types[extname(pathname)] ?? "text/html");
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
const port = Number(process.env.PORT ?? 0);
await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
const url = `http://localhost:${server.address().port}/?${query}`;

const driverPort = Number(process.env.DRIVER_PORT ?? 9515);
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

async function open() {
  const command = browser.folder
    ? join(browser.folder, browser.driver)
    : browser.driver;
  const driver = spawn(command, browser.port(driverPort), { stdio: "inherit" });
  let session;
  const close = async () => {
    if (session) await send("DELETE", session).catch(() => {});
    driver.kill();
  };
  try {
    for (let i = 0; ; i++) {
      const ready = await send("GET", "/status").catch(() => null);
      if (ready) break;
      if (i === 120) throw new Error("Timed out: driver start");
      await sleep(250);
    }
    const created = await send("POST", "/session", {
      capabilities: { alwaysMatch: browser.options },
    });
    session = `/session/${created.sessionId}`;
    const { browserName, browserVersion } = created.capabilities;
    console.log(`${browserName} ${browserVersion} on ${process.platform}`);
    if (name === "safari") {
      await send("POST", `${session}/window/rect`, {
        width: 1920,
        height: 1200,
      });
    }
    await send("POST", `${session}/url`, { url });
    if (process.env.SHOT) {
      await sleep(Number(process.env.SHOT_AFTER ?? 5) * 1000);
      const image = await send("GET", `${session}/screenshot`);
      writeFileSync(process.env.SHOT, Buffer.from(image, "base64"));
    }
  } catch (error) {
    await close();
    throw error;
  }
  return close;
}

let close = async () => {};
try {
  if (browser) close = await open();
  else console.log(`Open ${url}`);
  const late = sleep(600_000, null, { ref: false });
  const report = await Promise.race([finished, late]);
  if (!report) throw new Error("Timed out: the page sent no report");
  if (!report.passed) process.exitCode = 1;
} finally {
  await close();
  server.closeAllConnections();
  server.close();
}
