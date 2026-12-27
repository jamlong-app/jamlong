// Runs every candidate through every view and load, and reports frame times.

import { attempt, height, only, seconds, smoke, width } from "./options";
import {
  type Candidate,
  type Kind,
  kinds,
  makeCandidate,
  titles,
} from "./renderers";
import { entityCount, type Load, makeWorld, type View } from "./scene";
import "./style.css";

interface Report {
  passed: boolean;
  text: string;
}

const allLoads: Load[] = [
  { name: "boxes", triangles: 12, floor: false, turning: false },
  { name: "boxes+floor", triangles: 12, floor: true, turning: false },
  { name: "mid+floor", triangles: 300, floor: true, turning: false },
  { name: "mid+floor, turning", triangles: 300, floor: true, turning: true },
];
const loads = smoke
  ? [{ ...(allLoads[1] as Load), name: "smoke", turning: true }]
  : allLoads;
const views: View[] = ["plan", "3d"];

const stage = document.getElementById("stage") as HTMLElement;
const output = document.getElementById("report") as HTMLElement;
const lines: string[] = [];
let passed = true;

/** Shows a line, and sends it at once so that a log explains a crash. */
function print(line: string) {
  lines.push(line);
  output.textContent = lines.join("\n");
  if (window.__TAURI__) {
    window.__TAURI__.core.invoke("progress", { line });
  } else {
    fetch("/progress", { method: "POST", body: line }).catch(() => {});
  }
}

const attempts = 3;
/**
 * A browser may take the graphics away from a page, such as when its GPU
 * process hangs. The app then starts its scene again, so do the same here: it
 * only fails when it keeps happening. The log shows each time.
 */
async function startAgain(kind: Kind) {
  print(`LOST ${kind}: the browser took the graphics away, try ${attempt}`);
  if (window.__TAURI__ || attempt >= attempts) return false;
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const rest = kinds.slice(kinds.indexOf(kind));
  const next = new URLSearchParams(location.search);
  next.set("only", rest.filter((it) => !only || only.includes(it)).join(","));
  next.set("attempt", `${attempt + 1}`);
  location.search = next.toString();
  return true;
}

/** The next displayed frame. A hidden window gets none, so say so. */
const frame = () =>
  new Promise<number>((resolve, reject) => {
    const late = setTimeout(
      () => reject(new Error("no displayed frame for 10 s; window hidden?")),
      10_000,
    );
    requestAnimationFrame((time) => {
      clearTimeout(late);
      resolve(time);
    });
  });
const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const quantile = (values: number[], q: number) =>
  values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) * q)] ?? 0;

const copy = document.createElement("canvas");
copy.width = width / 2;
copy.height = height / 2;
const copyContext = copy.getContext("2d", {
  willReadFrequently: true,
}) as CanvasRenderingContext2D;

/** Entity-coloured pixels. Call in the same task as the render. */
function entityPixels(canvas: HTMLCanvasElement) {
  copyContext.imageSmoothingEnabled = false;
  copyContext.drawImage(canvas, 0, 0, copy.width, copy.height);
  const { data } = copyContext.getImageData(0, 0, copy.width, copy.height);
  const found = new Set<number>();
  for (let i = 0; i < data.length; i += 4) {
    const [r = 0, g = 0, b = 0] = data.subarray(i, i + 3);
    if (r > 60 && b > 60 && g < r / 3 && g < b / 3) found.add(i);
  }
  return found;
}

async function measure(candidate: Candidate, view: View, load: Load) {
  const world = makeWorld(view, load, stage);
  const draw = (time: number) => {
    world.update(time);
    candidate.render(world.scene, world.camera);
  };
  try {
    // First frames compile shaders and upload geometry.
    const cold = performance.now();
    draw(0);
    await candidate.finish();
    const first = performance.now() - cold;
    if (candidate.isLost()) {
      throw new Error(`lost in the first frame, after ${first.toFixed(0)} ms`);
    }
    draw(0.1);
    const before = entityPixels(candidate.canvas);
    draw(2);
    const after = entityPixels(candidate.canvas);
    const moved = [...after].filter((pixel) => !before.has(pixel)).length;
    if (before.size < (smoke ? 500 : 2000) || moved < (smoke ? 100 : 500)) {
      throw new Error(`picture: ${before.size} entity pixels, ${moved} moved`);
    }
    await candidate.finish();

    // As the app runs: one update and one render for each displayed frame.
    let start = await frame();
    const warm = start + 250;
    while (start < warm) {
      draw(2 + start / 1000);
      start = await frame();
    }
    const intervals: number[] = [];
    const work: number[] = [];
    let last = start;
    let calls = 0;
    world.motionTime = 0;
    while (last - start < seconds * 1000) {
      const began = performance.now();
      draw(2 + last / 1000);
      work.push(performance.now() - began);
      calls = candidate.drawCalls();
      const now = await frame();
      intervals.push(now - last);
      last = now;
    }

    const motion = world.motionTime / work.length;

    // Flat out: as fast as possible, to see past the display's refresh rate.
    const batch = smoke ? 1 : 4;
    let frames = 0;
    await candidate.finish();
    const began = performance.now();
    while (performance.now() - began < 500) {
      for (let i = 0; i < batch; i++) {
        draw(2 + last / 1000 + frames / 60);
        frames++;
      }
      await candidate.finish();
    }
    const flatOut = (performance.now() - began) / frames;

    const cells = [
      `${view.padEnd(4)} ${load.name.padEnd(18)}`,
      `${(1000 / mean(intervals)).toFixed(1).padStart(6)} fps`,
      `p95 ${quantile(intervals, 0.95).toFixed(1).padStart(6)} ms`,
      `main thread ${mean(work).toFixed(2).padStart(6)} ms`,
      `p95 ${quantile(work, 0.95).toFixed(1).padStart(6)} ms`,
      `motion ${motion.toFixed(2).padStart(6)} ms`,
      `flat out ${flatOut.toFixed(2).padStart(7)} ms`,
      `first ${first.toFixed(0).padStart(5)} ms`,
      `${calls} calls`,
      `${(world.drawnTriangles / 1e6).toFixed(2)} M triangles`,
    ];
    print(cells.join(" | "));
  } finally {
    world.dispose();
  }
}

async function run() {
  if (attempt > 1) print(`Try ${attempt}`);
  print(navigator.userAgent);
  if (smoke) print("Short run: frame times do not count");
  print(
    `${entityCount} entities, canvas ${width} x ${height}, window ${innerWidth} x ${innerHeight}, pixel ratio ${devicePixelRatio}, ${navigator.hardwareConcurrency} threads, visible: ${document.visibilityState}`,
  );
  for (const kind of kinds) {
    if (only && !only.includes(kind)) continue;
    // Software WebGPU is not something users have, so it cannot fail a run.
    const optional = smoke && kind === "webgpu";
    let candidate: Candidate;
    try {
      candidate = await makeCandidate(kind);
    } catch (error) {
      // WebGPU may be missing. WebGL 2 may not.
      print(`-- ${titles[kind]}: not available: ${error}`);
      // Right after a loss, a browser may refuse new graphics for a while.
      if (kind !== "webgpu") {
        if (await startAgain(kind)) return new Promise<never>(() => {});
        passed = false;
      }
      continue;
    }
    print(`-- ${titles[kind]} on ${candidate.device}`);
    stage.append(candidate.canvas);
    try {
      for (const view of views) {
        for (const load of loads) await measure(candidate, view, load);
      }
    } catch (error) {
      const detail =
        error instanceof Error ? `${error.message}\n${error.stack}` : error;
      // Safari gives back empty pictures first, and tells of the loss later.
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (candidate.isLost()) {
        print(`${detail}`);
        // The new page goes on from here, and sends the report.
        if (await startAgain(kind)) return new Promise<never>(() => {});
      }
      if (!optional) passed = false;
      print(`${optional ? "WARN" : "FAIL"} ${kind}: ${detail}`);
    }
    candidate.canvas.remove();
    candidate.dispose();
  }
}

addEventListener("error", (event) => {
  passed = false;
  print(`FAIL page: ${event.message}`);
});

run()
  .catch((error) => {
    passed = false;
    print(`FAIL ${error}`);
  })
  .then(async () => {
    const report: Report = { passed, text: lines.join("\n") };
    print(passed ? "Done" : "Done, with failures");
    if (window.__TAURI__) {
      await window.__TAURI__.core.invoke("finish", { passed });
    } else {
      await fetch("/finish", { method: "POST", body: JSON.stringify(report) });
    }
  });
