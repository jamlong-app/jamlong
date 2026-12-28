// Opens the studio in a frame, once for each case, and measures how smooth it
// is. It drives the page by itself, so it works in every browser.
const frame = document.querySelector("iframe");
const say = (text) => {
  document.querySelector("p").textContent = text;
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const inside = () => frame.contentDocument;
const press = (name) =>
  inside()?.querySelector(`[data-tour="${name}"]`)?.click();
const status = () =>
  inside()?.querySelector("[data-testid=status]")?.textContent ?? "";

async function until(test, most = 20_000) {
  const start = performance.now();
  while (!test()) {
    if (performance.now() - start > most) return null;
    await wait(4);
  }
  return performance.now() - start;
}

/** Frames, and how long the page could do nothing else. */
async function watch(ms) {
  const { port1, port2 } = new MessageChannel();
  const frames = [];
  let [busy, worst, on] = [0, 0, true];
  const start = performance.now();
  let last = start;
  port1.onmessage = () => {
    const now = performance.now();
    if (now - last > 1) busy += now - last;
    worst = Math.max(worst, now - last);
    last = now;
    if (on) port2.postMessage(0);
  };
  const count = (time) => {
    frames.push(time);
    if (on) frame.contentWindow.requestAnimationFrame(count);
  };
  port2.postMessage(0);
  frame.contentWindow.requestAnimationFrame(count);
  await wait(ms);
  on = false;
  const took = performance.now() - start;
  const gaps = frames.slice(1).map((time, i) => time - frames[i]);
  gaps.sort((a, b) => a - b);
  const round = (n) => Math.round(n * 10) / 10;
  return {
    fps: round((gaps.length / took) * 1000),
    "slow frame, ms": round(gaps[Math.floor(gaps.length * 0.95)] ?? took),
    "page busy, %": round((busy / took) * 100),
    "ms per frame": round(busy / Math.max(1, frames.length)),
    "longest block, ms": round(worst),
  };
}

/** Names of functions with the share of the time spent in each. */
async function profiled(work) {
  const { Profiler } = frame.contentWindow;
  if (!Profiler) return { found: await work() };
  const profiler = new Profiler({ sampleInterval: 1, maxBufferSize: 100_000 });
  const found = await work();
  const { samples, stacks, frames } = await profiler.stop();
  const own = new Map();
  const all = new Map();
  const add = (map, i) => {
    const name = frames[i].name || "(no name)";
    map.set(name, (map.get(name) ?? 0) + 100 / samples.length);
  };
  for (const { stackId } of samples) {
    if (stackId === undefined) continue;
    add(own, stacks[stackId].frameId);
    const seen = new Set();
    for (let id = stackId; id !== undefined; id = stacks[id].parentId) {
      seen.add(stacks[id].frameId);
    }
    for (const i of seen) add(all, i);
  }
  const top = (map) =>
    [...map]
      .sort((a, b) => b[1] - a[1])
      .map(([name, share]) => `${share.toFixed(1)}% ${name}`);
  const [first, second] = [top(own), top(all)];
  const profile = Array.from({ length: 22 }, (_, i) => ({
    ...{ alone: first[i], "with all that it calls": second[i] },
  }));
  return { found, profile };
}

async function measure(one) {
  const { name, hash, preferences, warm, zoom, profile } = one;
  say(name);
  localStorage.clear();
  localStorage.setItem("jamlong.preferences", JSON.stringify(preferences));
  frame.src = "about:blank";
  await wait(100);
  const start = performance.now();
  frame.src = `/studio/${hash}`;
  const shown = await until(() => inside()?.querySelector(".plate, canvas"));
  if (shown === null) return { name, failed: "did not open in 20 s" };
  // Ready is when the page has had nothing to do for a while.
  let quiet = performance.now();
  let before = quiet;
  await until(() => {
    const now = performance.now();
    if (now - before > 40) quiet = now;
    before = now;
    return now - quiet > 400;
  });
  const opened = Math.round(quiet - start);
  press(one.press ?? "run");
  await wait(warm);
  const run = () => watch(3000);
  const { found, ...more } = profile
    ? await profiled(run)
    : { found: await run() };
  let zoomed = {};
  if (zoom) {
    const floor = inside().querySelector("[data-testid=floor]");
    let step = 0;
    const turn = setInterval(() => {
      const deltaY = step++ % 20 < 10 ? 20 : -20;
      const { WheelEvent } = frame.contentWindow;
      const at = { clientX: 700, clientY: 400, bubbles: true };
      floor.dispatchEvent(
        new WheelEvent("wheel", { deltaY, cancelable: true, ...at }),
      );
    }, 16);
    const work = () => watch(2000);
    const during = profile ? await profiled(work) : { found: await work() };
    clearInterval(turn);
    zoomed = { "fps, zooming": during.found.fps };
    more.profile?.push(
      { alone: "ZOOMING", "with all that it calls": "ZOOMING" },
      ...(during.profile ?? []),
    );
  }
  press("pause");
  const paused = await until(() => !status().startsWith("Running"), 5000);
  return {
    ...{ name, "open, ms": opened, ...found, ...zoomed, ...more },
    "pause, ms": paused === null ? "over 5000" : Math.round(paused),
    status: status().slice(0, 40),
  };
}

const gl = document.createElement("canvas").getContext("webgl2");
const info = gl?.getExtension("WEBGL_debug_renderer_info");
const adapter = await navigator.gpu?.requestAdapter();
const post = (path, body) =>
  fetch(path, { method: "POST", body: JSON.stringify(body) });
await post("/machine", {
  browser: navigator.userAgent.split(" ").slice(-2).join(" "),
  cores: navigator.hardwareConcurrency,
  screen: `${innerWidth} x ${innerHeight}`,
  webgl: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
  webgpu: adapter ? adapter.info.vendor : "none",
});
gl?.getExtension("WEBGL_lose_context")?.loseContext();
for (const one of await (await fetch("/cases")).json()) {
  await post(
    "/result",
    await measure(one).catch((e) => ({
      name: one.name,
      failed: String(e),
    })),
  );
}
say("Done");
await post("/done", {});
