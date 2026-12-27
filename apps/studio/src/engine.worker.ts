import type {
  Command,
  Frame,
  FromWorker,
  RunStatus,
  ToWorker,
} from "@jamlong/engine-host";
import type { Diagnostic } from "@jamlong/schema-types";
import { canRunEngine, oldBrowserMessage } from "./browser-support";
import init, {
  checkModel,
  StudioRun,
  selfCheckHash,
} from "./generated/wasm/sim_wasm.js";

const FRAME_MS = 100;
/** How long the engine may work before it looks at new commands. */
const SLICE_MS = 30;

let run: StudioRun | null = null;
let ids = { blocks: [""], links: [""], pools: [""] };
let status: RunStatus = "ready";
let speed = 1;
let problems: Diagnostic[] = [];
/** Real time of the last tick, and when a fast-forward began. */
let last = 0;
let rushing: number | null = null;
let took: number | undefined;
let sent = 0;
/** Simulated seconds to compute at once. It adapts to the model. */
let piece = 60;

const reply = (message: FromWorker) => self.postMessage(message);

const engine = canRunEngine()
  ? init().then(() => {
      reply({ type: "ready", hash: selfCheckHash() });
      return null;
    })
  : Promise.resolve(oldBrowserMessage);
const failure = engine.catch((e: unknown) => `The engine failed to load: ${e}`);

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  const why = await failure;
  if (data.type === "check") {
    const found: Diagnostic[] = why
      ? [{ severity: "error", message: why }]
      : JSON.parse(checkModel(data.model, data.layout));
    reply({ type: "checked", id: data.id, problems: found });
  } else if (why === null) {
    if (data.type === "load") load(data.model, data.layout);
    else command(data.command);
    send();
  }
};

/** Runs something that can fail with a list of problems. */
function attempt(work: () => void) {
  try {
    work();
  } catch (error) {
    problems =
      typeof error === "string"
        ? JSON.parse(error)
        : [{ severity: "error", message: String(error) }];
    status = "failed";
    rushing = null;
  }
}

function load(model: string, layout: string) {
  const time = run?.now() ?? 0;
  const before = status;
  clear();
  attempt(() => {
    run = new StudioRun(model, layout, 42);
    ids = JSON.parse(run.ids());
    if (before !== "ready" && before !== "failed") {
      run.runUntil(time);
      status = before === "finished" && time < run.length() ? "paused" : before;
    }
    if (status === "running") resume();
  });
}

function clear() {
  run?.free();
  run = null;
  status = "ready";
  problems = [];
  rushing = null;
  took = undefined;
}

function resume() {
  last = performance.now();
  status = "running";
  setTimeout(tick);
}

function command(command: Command) {
  if (command.do === "speed") speed = command.speed;
  if (command.do === "clear") clear();
  const now = run;
  if (!now || status === "failed") return;
  switch (command.do) {
    case "run":
      if (status !== "running") resume();
      break;
    case "pause":
      if (status === "running") status = "paused";
      rushing = null;
      break;
    case "stop":
      status = "stopped";
      rushing = null;
      break;
    case "fastForward":
      rushing = performance.now();
      if (status !== "running") resume();
      break;
    case "step":
      rushing = null;
      attempt(() => {
        status = now.step() ? "paused" : "finished";
      });
      break;
    case "jump":
      attempt(() => {
        if (status !== "running") status = "paused";
        now.runUntil(command.time);
        if (now.now() >= now.length()) status = "finished";
      });
      break;
  }
}

function tick() {
  if (!run || status !== "running") return;
  const now = run;
  const began = performance.now();
  const target =
    rushing === null
      ? Math.min(now.length(), now.now() + ((began - last) / 1000) * speed)
      : now.length();
  attempt(() => {
    let time = now.now();
    while (time < target && performance.now() - began < SLICE_MS) {
      const start = performance.now();
      time = Math.min(target, time + piece);
      now.runUntil(time);
      const ms = performance.now() - start;
      if (ms < 4) piece *= 2;
      else if (ms > 12) piece = Math.max(1e-3, piece / 2);
    }
    if (time >= now.length()) {
      status = "finished";
      if (rushing !== null) took = performance.now() - rushing;
      rushing = null;
    }
  });
  last = began;
  if (status !== "running" || performance.now() - sent > FRAME_MS) send();
  if (status === "running") setTimeout(tick, rushing === null ? 16 : 0);
}

function send() {
  sent = performance.now();
  const frame: Frame = {
    ...{ status, problems, took },
    time: run?.now() ?? 0,
    ...{ blocks: {}, links: {}, pools: {} },
  };
  if (run) {
    const values = run.live().values();
    const next = () => values.next().value ?? 0;
    for (const id of ids.blocks) {
      const [waiting, working, blocked] = [next(), next(), next()];
      const [finished, passed] = [next(), next()];
      frame.blocks[id] = { waiting, working, blocked, finished, passed };
    }
    for (const id of ids.links) frame.links[id] = next();
    for (const id of ids.pools) frame.pools[id] = next();
    if (status === "finished" || status === "stopped") {
      frame.results = JSON.parse(run.report());
    }
  }
  reply({ type: "frame", frame });
}
