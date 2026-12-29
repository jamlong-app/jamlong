import type { Diagnostic } from "@jamlong/schema-types";
import { canRunEngine, oldBrowserMessage } from "./browser-support";
import init, {
  checkExperiment,
  checkModel,
  describeFunction,
  describeLogic,
  describePart,
  evaluateExperiment,
  StudioRun,
  selfCheckHash,
  timeLogic,
} from "./generated/wasm/sim_wasm.js";
import {
  bitsOf,
  type Command,
  type Crowd,
  type Frame,
  type FromWorker,
  type Full,
  type Hit,
  type LogicTimes,
  type RunStatus,
  type ToWorker,
  type Trial,
} from "./index";
import { standardLimits } from "./limits";
import { elementsOf, namesFrom, reader, search } from "./search";
import { SEED } from "./seed";

const FRAME_MS = 100;
/** The renderer goes on by itself between two of these. */
const MOTION_MS = 33;
/** Fixed links between agents seldom change, and all are drawn anew. */
const LINKED_MS = 500;
/** More of them would be one dark spot. */
const MOST_LINKS = 6000;
/** How long the engine may work before it looks at new commands. */
const SLICE_MS = 30;
/** Work to do at once at first, as `StudioRun.runFor` counts it. Little, because
 * a script can take 13 ms for each order. */
const FIRST_PIECE = 16;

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
let ids = {
  ...{ blocks: [""], links: [""], pools: [""], types: [""], states: [""] },
  /** How many each state has. */
  arrows: [0],
  crowds: [] as Crowd[],
};
let limits = { ...standardLimits };
/** Limits that the run passed, because somebody let it go on. */
let passed = { orders: false, events: false };
let full: Full | undefined;
/** Events in each real second, and what that was counted from. */
let rate = 0;
let counted = { time: 0, events: 0 };
/** After a crash nothing works any more, until the host opens another one. */
let isDead = false;
let memory: WebAssembly.Memory | undefined;
let status: RunStatus = "ready";
let speed = 1;
let problems: Diagnostic[] = [];
let goal: Goal | null = null;
let took: number | undefined;
/** How many moving and stored orders were in the last motion, how many are on
 * links, and how many in storages. Then the same for agents: in the last motion,
 * and all. */
let drawn: Uint32Array = new Uint32Array(5);
/** The fixed links between agents that were sent last, and when. */
let linked = { version: -1, time: 0 };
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
/** Work to do before the engine looks at the clock. It adapts to the model. */
let piece = FIRST_PIECE;

const reply = (message: FromWorker, move: Transferable[] = []) =>
  self.postMessage(message, { transfer: move });

const engine = canRunEngine()
  ? init().then((engine) => {
      memory = engine.memory;
      reply({ type: "ready", hash: selfCheckHash() });
      return null;
    })
  : Promise.resolve(oldBrowserMessage);
const failure = engine.catch((e: unknown) => `The engine failed to load: ${e}`);

/**
 * The engine says with a text what is wrong with a model. Anything else is a
 * crash, after which no call works any more.
 */
function crash(error: unknown) {
  if (isDead) return;
  isDead = true;
  clearTimeout(timer);
  const bytes = memory?.buffer.byteLength ?? 0;
  reply({ type: "crashed", message: String(error), bytes });
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  const why = await failure;
  if (isDead) return;
  try {
    answer(data, why);
  } catch (error) {
    crash(error);
  }
};

function answer(data: ToWorker, why: string | null) {
  if (data.type === "ping") {
    reply({ type: "pong" });
  } else if (data.type === "limits") {
    limits = data.limits;
    if (run) applyLimits(run);
  } else if (data.type === "check") {
    const found: Diagnostic[] = why
      ? [{ severity: "error", message: why }]
      : JSON.parse(checkModel(data.model, data.layout, limits.objects));
    reply({ type: "answer", id: data.id, answer: found });
  } else if (data.type === "log") {
    const found = run
      ? search(run, ids, names, data.query)
      : { lines: [], isAll: true };
    reply({ type: "answer", id: data.id, answer: found });
  } else if (data.type === "logic") {
    const { id, model, block, logic } = data;
    const answer = why ? null : JSON.parse(describeLogic(model, block, logic));
    reply({ type: "answer", id, answer });
  } else if (data.type === "function") {
    const { id, model, of, it } = data;
    const answer = why ? null : JSON.parse(describeFunction(model, of, it));
    reply({ type: "answer", id, answer });
  } else if (data.type === "part") {
    const { id, model, state, setting, logic } = data;
    const say = () => JSON.parse(describePart(model, state, setting, logic));
    reply({ type: "answer", id, answer: why ? null : say() });
  } else if (data.type === "time") {
    reply({ type: "answer", id: data.id, answer: timed(data, why) });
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
    } catch (error) {
      // Without an engine there are no outcomes either.
      if (!why && typeof error !== "string") throw error;
    }
    reply({ type: "answer", id, answer });
  } else if (data.type === "stops") {
    stops = JSON.stringify(
      data.stops.map(({ kinds, element, number, step }) => ({
        ...{ element: element ?? null, number: number ?? null },
        ...{ step: step ?? null },
        kinds: bitsOf(kinds),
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
    // The speed says nothing about a run. After a crash it is the first command,
    // and a frame would take the message away.
    else if (data.type === "load" || data.command.do !== "speed") send();
  }
}

function problemsOf(error: unknown): Diagnostic[] {
  if (typeof error !== "string") throw error;
  return JSON.parse(error);
}

/** Pauses a run before it becomes too large, unless somebody let it go on. */
function applyLimits(to: StudioRun) {
  const at = (key: "orders" | "events") =>
    passed[key] ? Number.POSITIVE_INFINITY : limits[key];
  to.pauseAt(at("orders"), at("events"));
}

const DAY = 86400;
/** The most time for a trial, in milliseconds. */
const TRIAL_MS = 3000;
/** The least and the most to measure logic. A short model runs many times. */
const TIMED_MS = [500, 1500] as const;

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
    one.pauseAt(limits.orders, limits.events);
    const start = performance.now();
    let isDone = false;
    while (!isDone && performance.now() - start < TRIAL_MS) {
      isDone = one.runFor(end, 1000) || one.takeFull() !== undefined;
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

/** Measures the logic of a model. */
function timed(
  { model, layout }: { model: string; layout: string },
  why: string | null,
): LogicTimes {
  if (why) return { problems: [{ severity: "error", message: why }] };
  const { orders, events } = limits;
  try {
    const found = timeLogic(model, layout, SEED, ...TIMED_MS, orders, events);
    return { problems: null, ...JSON.parse(found) };
  } catch (error) {
    return { problems: problemsOf(error) };
  }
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
  names = namesFrom(next.model);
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
  [samples, piece, applied] = [0, FIRST_PIECE, "[]"];
  [hit, full, rate] = [undefined, undefined, 0];
  counted = { time: performance.now(), events: 0 };
  linked = { version: -1, time: 0 };
  applyLimits(run);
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
  full = undefined;
  passed = { orders: false, events: false };
}

function resume() {
  last = performance.now();
  counted = { time: last, events: run?.events() ?? 0 };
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
  if (command.do !== "speed") [hit, full] = [undefined, undefined];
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
        now.takeFull();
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
  if (isDead) return;
  try {
    goOn();
  } catch (error) {
    crash(error);
  }
}

function goOn() {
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
    let isThere = now.now() >= target;
    while (!isThere && performance.now() - began < SLICE_MS) {
      const start = performance.now();
      isThere = now.runFor(target, piece);
      if (tookStop(now)) {
        [status, goal] = ["paused", null];
        return;
      }
      const ms = performance.now() - start;
      if (ms < 4) piece = Math.min(piece * 2, 2 ** 40);
      else if (ms > 12) piece = Math.max(FIRST_PIECE, (piece * 8) / ms);
    }
    if (!isThere) return;
    if (goal) {
      status = goal.after;
      if (goal.began !== undefined) took = performance.now() - goal.began;
      goal = null;
    }
    if (target >= now.length()) status = "finished";
  });
  last = began;
  const goesOn = status === "running" || goal !== null;
  const time = performance.now();
  if (!goesOn || time - sent > FRAME_MS) send();
  else if (!goal && time - moved > MOTION_MS) sendMotion();
  if (goesOn) again(goal ? 0 : 8);
}

/** Whether the run stopped by itself, at a stop or at a limit. */
function tookStop(now: StudioRun): boolean {
  const elements = () => elementsOf(ids);
  const found = now.takeHit();
  if (found) {
    const [stop = 0, at = 0, element = 0, number = 0, load] = found;
    hit = {
      ...{ stop, time: at, number, load: load === 1 },
      element: elements()[element] ?? "",
    };
  }
  const reached = now.takeFull();
  if (reached) {
    const [isEvents, element = 0] = reached;
    const what = isEvents === 1 ? "events" : "orders";
    full = {
      ...{ what, most: limits[what], element: elements()[element] ?? "" },
      wasFast: goal?.began !== undefined,
    };
    passed[what] = true;
  }
  return found !== undefined || reached !== undefined;
}

/** Events in each real second, evened out over some frames. */
function countEvents(now: StudioRun) {
  const [time, events] = [performance.now(), now.events()];
  const seconds = (time - counted.time) / 1000;
  if (seconds < 0.05) return;
  const latest = (events - counted.events) / seconds;
  rate = rate === 0 ? latest : rate + (latest - rate) * 0.3;
  counted = { time, events };
}

function send() {
  sent = performance.now();
  // First, so that the frame can tell how many of these orders are drawn.
  if (!goal) sendMotion();
  const frame: Frame = {
    ...{ status, problems, took },
    time: run?.now() ?? 0,
    ...{ blocks: {}, links: {}, trips: {}, pools: {} },
    ...(goal && { goal: goal.time }),
    ...(hit && { hit }),
    ...(full && { full }),
  };
  if (run) {
    frame.run = source.run;
    countEvents(run);
    const [first = 0, count = 0] = run.lineNumbers();
    frame.log = { first, count, rate };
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
    const [shown = 0, moving = 0, stored = 0, agents = 0, all = 0] = drawn;
    if (!goal && all > agents) frame.drawnAgents = { shown: agents, all };
    if (!goal && moving + stored > shown) {
      frame.drawn = { shown, moving, stored };
    }
    for (const id of ids.links) frame.trips[id] = heat.next();
    const used = ids.pools.map(next);
    const shares = ids.pools.map(() => share() ?? 0);
    const sizes = ids.pools.map(next);
    ids.pools.forEach((id, i) => {
      const [size = 0, part = 0] = [sizes[i], shares[i]];
      frame.pools[id] = { used: used[i] ?? 0, share: part, size };
    });
    if (ids.states.length > 0) {
      const all = reader(run.states());
      const now = ids.states.map(all.next);
      frame.states = Object.fromEntries(
        ids.states.map((id, i) => {
          const taken = Array.from({ length: ids.arrows[i] ?? 0 }, all.next);
          return [id, { now: now[i] ?? 0, taken }];
        }),
      );
    }
    if (status === "finished" || status === "stopped") {
      frame.results = JSON.parse(run.report());
    }
    const values = run.history(samples);
    if (values.length > 0) {
      const { blocks, links, pools, crowds } = ids;
      frame.samples = { from: samples, blocks, links, pools, crowds, values };
      const counts = crowds.reduce((sum, { states }) => sum + states.length, 0);
      const size = blocks.length * 3 + links.length + pools.length + counts;
      samples += values.length / size;
    }
  }
  reply({ type: "frame", frame });
}

function sendMotion() {
  moved = performance.now();
  if (!run) return reply({ type: "motion", motion: null });
  const values = run.motion(limits.shown) as Float32Array<ArrayBuffer>;
  const vehicles = run.vehicles(limits.shown) as Float64Array<ArrayBuffer>;
  const agents = run.agents() as Float32Array<ArrayBuffer>;
  drawn = run.drawn();
  const contacts = contactsOf(run);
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
    types: [...ids.types, ...ids.states],
    run: runs,
    ...{ inUse, staff, down },
    ...{ values, vehicles, agents },
    ...(contacts && { contacts }),
  };
  const all = [values, vehicles, agents, ...(contacts ? [contacts] : [])];
  reply(
    { type: "motion", motion },
    all.map((it) => it.buffer),
  );
}

/** The fixed links between agents, if others are drawn now. */
function contactsOf(now: StudioRun): Float32Array<ArrayBuffer> | null {
  const [version, time] = [now.contactsVersion(), performance.now()];
  if (version === linked.version) return null;
  const isNew = linked.version < 0;
  const isSoon = time - linked.time < LINKED_MS;
  if (!isNew && isSoon && status === "running") return null;
  linked = { version, time };
  return now.contacts(MOST_LINKS) as Float32Array<ArrayBuffer>;
}
