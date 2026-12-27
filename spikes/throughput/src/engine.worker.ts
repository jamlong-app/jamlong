import {
  canRunEngine,
  oldBrowserMessage,
} from "../../../packages/engine-host/src/browser-support";
import init, {
  ThroughputModel,
  throughputScript,
} from "../../../packages/engine-host/src/generated/wasm/sim_wasm.js";

export type Case = "native" | "script" | "slow script";
export type Command =
  | { type: "load"; delays: Case }
  | { type: "measure"; events: number }
  | { type: "run" }
  | { type: "pause" };
export type Reply =
  | { type: "loaded"; hash: string; inside: number; expected: number }
  | { type: "measured"; ms: number }
  | { type: "output"; events: number }
  | { type: "paused"; events: number }
  | { type: "error"; message: string };

/** How long the engine runs before the worker looks for messages. */
const SLICE_MS = 8;

const scripts: Record<Case, () => string | undefined> = {
  native: () => undefined,
  script: throughputScript,
  // About a millisecond per call, or several on a slow computer.
  "slow script": () =>
    "local x = ... for i = 1, 50000 do x = x * 0.5 + i end return 50 + x % 80",
};

const reply = (message: Reply) => self.postMessage(message);
const ready = canRunEngine()
  ? init()
  : Promise.reject(new Error(oldBrowserMessage));

let model: ThroughputModel | undefined;
let running = false;
let events = 0;

// A message to ourselves lets a waiting "pause" in, without the minimum delay of
// a timer.
const next = new MessageChannel();
next.port1.onmessage = () => {
  if (!running || !model) return;
  events += model.step(SLICE_MS);
  reply({ type: "output", events });
  next.port2.postMessage(null);
};

async function handle(command: Command) {
  await ready;
  switch (command.type) {
    case "load": {
      model?.free();
      model = new ThroughputModel(scripts[command.delays]());
      // Filling the model with slow scripts would take minutes.
      if (command.delays !== "slow script") model.warmUp();
      const { traceHash: hash, inside, expectedInside: expected } = model;
      reply({ type: "loaded", hash, inside, expected });
      break;
    }
    case "measure": {
      const started = performance.now();
      model?.run(command.events);
      reply({ type: "measured", ms: performance.now() - started });
      break;
    }
    case "run":
      running = true;
      events = 0;
      next.port2.postMessage(null);
      break;
    case "pause":
      running = false;
      reply({ type: "paused", events });
      break;
  }
}

self.onmessage = ({ data }: MessageEvent<Command>) => {
  handle(data).catch((error: unknown) =>
    reply({ type: "error", message: String(error) }),
  );
};
