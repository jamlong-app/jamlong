// Following one order through a run, and the places where a run stops by itself.
// Neither is part of the model.

import {
  findIn,
  findState,
  periodOf,
  populationsOf,
  showClock,
  viewOf,
} from "@jamlong/document";
import {
  type Full,
  type Hit,
  type LogKind,
  type LogLine,
  logKinds,
  type Stop,
} from "@jamlong/engine-host";
import type { Mover } from "@jamlong/renderer";
import type { BlockSpec } from "@jamlong/schema-types";
import { fullId, goTo, nameOf } from "./scope";
import { engine, get, set, showTab, useStudio } from "./store";
import { text } from "./strings";

const f = text.follow;

/** Without the plans of the engine for later. */
export const events = logKinds.filter(
  (kind) => !["nextArrival", "workTime"].includes(kind),
);

export function followOrder(number: number) {
  set({ followed: number, about: null, selected: null, popup: null });
  refresh();
}

export async function followMover({ slot, generation }: Mover) {
  const number = await engine.numberOf(slot, generation);
  if (number > 0) followOrder(number);
}

export const unfollow = () => {
  const { followed, stops, output } = get();
  set({
    ...{ followed: null, about: null },
    stops: stops.filter(({ number }) => !number || number !== followed),
    output: { ...output, number: null },
  });
};

let isAsking = false;
let isStale = false;
/** One question at a time, and always about the latest state. */
async function refresh() {
  isStale = true;
  if (isAsking) return;
  isAsking = true;
  while (isStale) {
    isStale = false;
    const { followed } = get();
    if (followed === null) break;
    const about = await engine.about(followed);
    if (get().followed === followed) set({ about });
  }
  isAsking = false;
}

/** What happened to one order so far, the oldest first. */
export async function journeyOf(number: number): Promise<LogLine[]> {
  const lines = await engine.log({
    ...{ kinds: [...logKinds], element: null, find: "", number },
    most: MOST_LINES,
  });
  return lines.reverse();
}
const MOST_LINES = 200;

export const showInOutput = (number: number) => {
  set({ output: { ...get().output, number, only: false } });
  showTab("output");
};

/* Stops */

const isSame = (a: Stop, b: Stop) =>
  a.element === b.element &&
  a.number === b.number &&
  a.step === b.step &&
  // Of an object at a step, or of an order, there is one.
  (a.step !== undefined || a.kinds.join() === b.kinds.join());

export const hasStop = (stops: Stop[], stop: Stop) =>
  stops.some((it) => isSame(it, stop));

export function toggleStop(stop: Stop) {
  const { stops } = get();
  const others = stops.filter((it) => !isSame(it, stop));
  set({
    stops: others.length < stops.length ? others : [...stops, stop],
  });
}

/** What can happen at an object, for a stop there. */
export function kindsFor(spec: BlockSpec): LogKind[] {
  const own: Record<string, LogKind[]> = {
    source: ["arrives"],
    sink: ["leaves"],
    schedule: ["changes"],
    downtime: ["breaks", "repaired"],
    fleet: ["calls", "collected", "delivered", "charges"],
    storage: ["stored", "takenOut"],
    service: ["enters", "starts", "done", "blocked", "givesUp"],
    assemble: ["enters", "starts", "done", "blocked"],
    hold: ["enters", "opens", "closes"],
    gate: ["opens", "closes"],
  };
  const others: LogKind[] = spec.hasIn && spec.hasOut ? ["enters"] : [];
  return own[spec.kind] ?? others;
}

export const stopAt = (id: string, kind: LogKind): Stop => ({
  ...{ element: fullId(id), kinds: [kind] },
});

/** Whether agents have this type. */
export const isOfAgents = (type: string) =>
  populationsOf(get().root.model, type).length > 0;

/** Whether an element is a Population, or a state of the agents of one. */
function hasAgents(element: string): boolean {
  const { root } = get();
  const state = findState(root.model, element);
  if (state) return isOfAgents(state.of);
  const { path, id } = findIn(root, element);
  const block = viewOf(root, path).model.blocks[id];
  return block?.settings.kind === "population";
}

export function sayStop({ element, kinds, number, step }: Stop): string {
  if (number) {
    // Only what is followed has such a stop.
    const isAgent = isOfAgents(get().about?.type ?? "");
    return (isAgent ? f.nextOfAgent : f.nextOf)(number);
  }
  const name = element ? nameOf(element) : "";
  const state = element && findState(get().root.model, element);
  if (state) return (isOfAgents(state.of) ? f.agentIn : f.inState)(name);
  if (step !== undefined) return f.atStep(name, step);
  return `${name}: ${kinds.map((kind) => f.kinds[kind] ?? kind).join(", ")}`;
}

function sayHit(hit: Hit): string {
  const { root, stops } = get();
  const time = showClock(periodOf(root.model.run).start + hit.time);
  const stop = stops[hit.stop];
  const isState = findState(root.model, hit.element) !== null;
  const one = hasAgents(hit.element) ? f.agent : hit.load ? f.load : f.order;
  const who = hit.number ? one(hit.number) : "";
  const what = isState
    ? (f.kinds.state ?? "")
    : stop?.step !== undefined
      ? f.step(stop.step)
      : stop?.kinds.length === 1 && stop.kinds[0]
        ? (f.kinds[stop.kinds[0]] ?? "")
        : "";
  return f.stopped(time, nameOf(hit.element), who, what);
}

function sayFull({ what, most, element, wasFast }: Full): string {
  const { fastForward, continue: goOn } = text.commands;
  const next = wasFast ? fastForward : goOn;
  return text.limits.paused[what](most, nameOf(element), next);
}

/** Says why a run paused at a limit, and where to look. */
function showFull(full: Full | undefined, old: Full | undefined) {
  if (!full) {
    if (old && get().notice === sayFull(old)) set({ notice: "" });
    return;
  }
  if (old?.what === full.what && old.most === full.most) return;
  set({ notice: sayFull(full) });
  if (get().followed === null) set({ selected: goTo(full.element) });
}

/** Keeps the followed order fresh, and shows where a run stopped by itself. */
export function watchFollowed(): () => void {
  return useStudio.subscribe((now, before) => {
    if (now.stops !== before.stops) engine.stopAt(now.stops);
    if (now.opened !== before.opened) {
      set({ stops: [], followed: null, about: null });
      return;
    }
    if (now.frame === before.frame) return;
    if (now.followed !== null) refresh();
    showFull(now.frame.full, before.frame.full);
    const { hit } = now.frame;
    const old = before.frame.hit;
    if (!hit) {
      // The run goes on, so what stopped it is over.
      if (old && now.notice === sayHit(old)) set({ notice: "" });
      return;
    }
    if (hit.time === old?.time && hit.stop === old.stop) return;
    set({ notice: sayHit(hit) });
    if (now.followed !== null) return;
    // A state is nowhere on the floor, but the order is.
    if (findState(now.root.model, hit.element)) {
      followOrder(hit.number);
      // Somebody who looks at the states sees it there.
      if (now.popup?.type === "states") set({ popup: now.popup });
    } else set({ selected: goTo(hit.element) });
  });
}
