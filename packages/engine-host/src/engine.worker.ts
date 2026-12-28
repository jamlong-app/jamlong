import { namesOf, toDoc } from "@jamlong/document";
import type { Diagnostic, ModelDocument } from "@jamlong/schema-types";
import { canRunEngine, oldBrowserMessage } from "./browser-support";
import init, {
  checkExperiment,
  checkModel,
  describeLogic,
  evaluateExperiment,
  StudioRun,
  selfCheckHash,
} from "./generated/wasm/sim_wasm.js";
import {
  type Command,
  type Frame,
  type FromWorker,
  type Hit,
  type LogLine,
  type LogQuery,
  logKinds,
  type RunStatus,
  type ToWorker,
  type Trial,
} from "./index";
import { describe } from "./words";

const FRAME_MS = 100;
/** The renderer goes on by itself between two of these. */
const MOTION_MS = 33;
/** How long the engine may work before it looks at new commands. */
const SLICE_MS = 30;
/** Most entities to draw in each waiting line. */
const MOST_IN_LINE = 300;
const SEED = 42;

/** Computes up to a time without pausing, and then takes a status. */
interface Goal {
  time: number;
  after: RunStatus;
  /** When a fast-forward began. */
  began?: number;
}

let run: StudioRun | null = null;
let source = { model: "", layout: "", run: "" };
let names: Record<string, string> = {};
let ids = { blocks: [""], links: [""], pools: [""], types: [""] };
let status: RunStatus = "ready";
let speed = 1;
let problems: Diagnostic[] = [];
let goal: Goal | null = null;
let took: number | undefined;
/** Real time of the last tick, frame and motion. */
let last = 0;
let sent = 0;
let moved = 0;
/** As `StudioRun.stopAt` reads them, and those that the run has now. */
let stops = "[]";
let applied = "[]";
let hit: Hit | undefined;
let samples = 0;
let runs = 0;
let timer = 0;
/** Simulated seconds to compute at once. It adapts to the model. */
let piece = 60;

const reply = (message: FromWorker, move: Transferable[] = []) =>
  self.postMessage(message, { transfer: move });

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
    reply({ type: "answer", id: data.id, answer: found });
  } else if (data.type === "log") {
    reply({ type: "answer", id: data.id, answer: search(data.query) });
  } else if (data.type === "logic") {
    const { id, model, block, logic } = data;
    const answer = why ? null : JSON.parse(describeLogic(model, block, logic));
    reply({ type: "answer", id, answer });
  } else if (data.type === "try") {
    reply({ type: "answer", id: data.id, answer: tryOut(data, why) });
  } else if (data.type === "branches") {
    const answer = run ? [...run.branches(data.block)] : [];
    reply({ type: "answer", id: data.id, answer });
  } else if (data.type === "scenarios") {
    const { id, model, layout, experiments } = data;
    const answer = why
      ? [[{ severity: "error", message: why }]]
      : JSON.parse(checkExperiment(model, layout, experiments));
    reply({ type: "answer", id, answer });
  } else if (data.type === "evaluate") {
    const { id, experiments, tests, outcomes } = data;
    let answer = null;
    try {
      answer = JSON.parse(evaluateExperiment(experiments, tests, outcomes));
    } catch {
      // Without an engine there are no outcomes either.
    }
    reply({ type: "answer", id, answer });
  } else if (data.type === "stops") {
    stops = JSON.stringify(
      data.stops.map(({ kinds, element, number, step }) => ({
        ...{ element: element ?? null, number: number ?? null },
        ...{ step: step ?? null },
        kinds: kinds.reduce(
          (bits, it) => bits | (1 << logKinds.indexOf(it)),
          0,
        ),
      })),
    );
  } else if (data.type === "about") {
    const answer = run ? JSON.parse(run.about(data.number)) : null;
    reply({ type: "answer", id: data.id, answer });
  } else if (data.type === "number") {
    const answer = run?.number(data.slot, data.generation) ?? 0;
    reply({ type: "answer", id: data.id, answer });
  } else if (why === null) {
    if (data.type === "load") load(data);
    else command(data.command);
    // Short ways are done at once, so nothing flickers.
    if (goal) tick();
    else send();
  }
};

const problemsOf = (error: unknown): Diagnostic[] =>
  typeof error === "string"
    ? JSON.parse(error)
    : [{ severity: "error", message: String(error) }];

const DAY = 86400;
/** The most time for a trial, in milliseconds. */
const TRIAL_MS = 3000;

function tryOut(
  { model, layout, block }: { model: string; layout: string; block: string },
  why: string | null,
): Trial {
  const trial: Trial = {
    ...{ problems: [], began: false, time: 0, finished: 0, branches: [] },
  };
  if (why) {
    return { ...trial, problems: [{ severity: "error", message: why }] };
  }
  let one: StudioRun | undefined;
  try {
    one = new StudioRun(model, layout, SEED);
    trial.began = true;
    const end = Math.min(DAY, one.length());
    const start = performance.now();
    while (one.now() < end && performance.now() - start < TRIAL_MS) {
      one.runUntil(Math.min(end, one.now() + 600));
    }
  } catch (error) {
    trial.problems = problemsOf(error);
  }
  if (one) {
    trial.time = one.now();
    trial.finished = JSON.parse(one.report()).left.mean ?? 0;
    trial.branches = [...one.branches(block)];
    one.free();
  }
  return trial;
}

/** Runs something that can fail with a list of problems. */
function attempt(work: () => void) {
  try {
    work();
  } catch (error) {
    problems = problemsOf(error);
    status = "failed";
    goal = null;
  }
}

/** Replaces the run. One that has begun is replayed up to the same time. */
function load(next: typeof source) {
  const time = goal?.time ?? run?.now() ?? 0;
  const after = goal?.after ?? status;
  const began = goal?.began;
  clear();
  source = next;
  const model: ModelDocument = JSON.parse(next.model);
  names = namesOf(toDoc(model));
  attempt(() => {
    start();
    if (after !== "ready" && after !== "failed") {
      status = after === "finished" ? "running" : after;
      goal = { time, after, ...(began !== undefined && { began }) };
    }
  });
}

/** Makes a run at its start time. */
function start() {
  run?.free();
  run = null;
  run = new StudioRun(source.model, source.layout, SEED);
  ids = JSON.parse(run.ids());
  [samples, piece, applied, hit] = [0, 60, "[]", undefined];
  runs++;
}

function clear() {
  run?.free();
  run = null;
  status = "ready";
  problems = [];
  goal = null;
  took = undefined;
  hit = undefined;
}

function resume() {
  last = performance.now();
  status = "running";
  again(0);
}

function again(ms: number) {
  clearTimeout(timer);
  timer = self.setTimeout(tick, ms);
}

function command(command: Command) {
  if (command.do === "speed") speed = command.speed;
  if (command.do === "clear") clear();
  const now = run;
  if (!now || status === "failed") return;
  if (command.do !== "speed") hit = undefined;
  switch (command.do) {
    case "run":
      if (goal) goal.after = "running";
      else if (status !== "running") resume();
      break;
    case "pause":
      if (goal && goal.began === undefined) goal.after = "paused";
      else goal = null;
      if (status === "running") status = "paused";
      break;
    case "stop":
      status = "stopped";
      goal = null;
      break;
    case "fastForward":
      status = "running";
      goal = {
        ...{ time: now.length(), after: "finished" },
        began: performance.now(),
      };
      break;
    case "step":
      goal = null;
      attempt(() => {
        status = now.step() ? "paused" : "finished";
        now.takeHit();
      });
      break;
    case "jump": {
      const runsOn = (goal ? goal.after : status) === "running";
      status = runsOn ? "running" : "paused";
      goal = { time: command.time, after: status };
      // There is no way back in time, so an earlier one is computed again.
      if (command.time < now.now()) attempt(start);
      break;
    }
  }
}

function tick() {
  if (!run || (status !== "running" && !goal)) return;
  const now = run;
  const began = performance.now();
  const paced = now.now() + ((began - last) / 1000) * speed;
  const target = Math.min(now.length(), goal?.time ?? paced);
  attempt(() => {
    // To catch up with a time is not to run.
    const wanted = goal && goal.began === undefined ? "[]" : stops;
    if (wanted !== applied) now.stopAt(wanted);
    applied = wanted;
    let time = now.now();
    while (time < target && performance.now() - began < SLICE_MS) {
      const start = performance.now();
      time = Math.min(target, time + piece);
      now.runUntil(time);
      const found = now.takeHit();
      if (found) {
        const [stop = 0, at = 0, element = 0, number = 0, load] = found;
        const elements = [...ids.blocks, ...ids.links];
        hit = {
          ...{ stop, time: at, number, load: load === 1 },
          element: elements[element] ?? "",
        };
        [status, goal] = ["paused", null];
        return;
      }
      const ms = performance.now() - start;
      if (ms < 4) piece *= 2;
      else if (ms > 12) piece = Math.max(1e-3, piece / 2);
    }
    if (goal && time >= target) {
      status = goal.after;
      if (goal.began !== undefined) took = performance.now() - goal.began;
      goal = null;
    }
    if (time >= now.length() && !goal) status = "finished";
  });
  last = began;
  const goesOn = status === "running" || goal !== null;
  const time = performance.now();
  if (!goesOn || time - sent > FRAME_MS) send();
  else if (!goal && time - moved > MOTION_MS) sendMotion();
  if (goesOn) again(goal ? 0 : 8);
}

/** Numbers in groups, from one flat list. */
function reader(list: ArrayLike<number>) {
  let at = 0;
  const next = () => list[at++] ?? 0;
  const share = () => {
    const value = next();
    return Number.isNaN(value) ? null : value;
  };
  return { next, share, more: () => at < list.length };
}

function send() {
  sent = performance.now();
  const frame: Frame = {
    ...{ status, problems, took },
    time: run?.now() ?? 0,
    ...{ blocks: {}, links: {}, trips: {}, pools: {} },
    ...(goal && { goal: goal.time }),
    ...(hit && { hit }),
  };
  if (run) {
    frame.run = source.run;
    const { next, share } = reader(run.live());
    const heat = reader(run.heat());
    for (const id of ids.blocks) {
      frame.blocks[id] = {
        waiting: next(),
        working: next(),
        blocked: next(),
        finished: next(),
        passed: next(),
        busyShare: share(),
        blockedShare: share(),
        waitingTime: share(),
        averageWaiting: heat.next(),
        timed: share(),
        gaveUp: next(),
        capacity: share(),
        level: next(),
      };
    }
    for (const id of ids.links) frame.links[id] = next();
    for (const id of ids.links) frame.trips[id] = heat.next();
    const used = ids.pools.map(next);
    const shares = ids.pools.map(() => share() ?? 0);
    const sizes = ids.pools.map(next);
    ids.pools.forEach((id, i) => {
      const [size = 0, part = 0] = [sizes[i], shares[i]];
      frame.pools[id] = { used: used[i] ?? 0, share: part, size };
    });
    if (status === "finished" || status === "stopped") {
      frame.results = JSON.parse(run.report());
    }
    const values = run.history(samples);
    if (values.length > 0) {
      const { blocks, links, pools } = ids;
      frame.samples = { from: samples, blocks, links, pools, values };
      const size = blocks.length * 3 + links.length + pools.length;
      samples += values.length / size;
    }
  }
  reply({ type: "frame", frame });
  if (!goal) sendMotion();
}

function sendMotion() {
  moved = performance.now();
  if (!run) return reply({ type: "motion", motion: null });
  const values = run.motion(MOST_IN_LINE) as Float32Array<ArrayBuffer>;
  const { next, share } = reader(run.staff());
  const staff: Record<string, number> = {};
  const inUse: Record<string, number> = {};
  const down: string[] = [];
  for (const id of ids.blocks) {
    const count = share();
    if (count !== null) staff[id] = count;
    if (next() === 1) down.push(id);
  }
  for (const id of ids.pools) {
    inUse[id] = next();
    staff[id] = next();
  }
  const motion = {
    rate: status === "running" ? speed : 0,
    elements: [...ids.blocks, ...ids.links],
    types: ids.types,
    run: runs,
    ...{ inUse, staff, down },
    values,
  };
  reply({ type: "motion", motion }, [values.buffer]);
}

function search({
  kinds,
  element,
  find,
  most,
  number = 0,
}: LogQuery): LogLine[] {
  const elements = [...ids.blocks, ...ids.links];
  const only = element === null ? -1 : elements.indexOf(element);
  // A subsystem is not in the run itself, but what is inside it is.
  const inside = only < 0 && element !== null ? `${element}/` : "";
  if (!run || !elements.some((id) => id.startsWith(inside))) return [];
  let bits = 0;
  for (const kind of kinds) bits |= 1 << logKinds.indexOf(kind);
  const word = find.trim().toLowerCase();
  const found: LogLine[] = [];
  let before = Number.MAX_SAFE_INTEGER;
  while (found.length < most) {
    const part = run.log(
      before,
      bits,
      only,
      number,
      word || inside ? 2000 : most,
    );
    if (part.length === 0) break;
    const { next, more } = reader(part);
    while (more() && found.length < most) {
      const line: LogLine = {
        ...{ line: next(), time: next(), element: elements[next()] ?? "" },
        ...{ kind: logKinds[next()] ?? "enters", number: next() },
        ...{ seconds: next(), load: next() === 1 },
      };
      before = line.line;
      if (line.kind === "writes") line.text = run.written(line.line) ?? "";
      if (!line.element.startsWith(inside)) continue;
      const words = () => `${names[line.element] ?? ""} ${describe(line)}`;
      if (!word || words().toLowerCase().includes(word)) found.push(line);
    }
  }
  return found;
}
