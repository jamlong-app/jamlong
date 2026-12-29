// The list of runs. A scenario is a model with its settings: two runs of the
// same model share one scenario and one name.

import {
  countingLayout,
  type Doc,
  settingOf,
  shownOf,
  showQuantity,
  specOf,
  titleOf,
  viewOf,
} from "@jamlong/document";
import type { Crowd, Frame, Results, Samples } from "@jamlong/engine-host";
import type {
  Quantity,
  ScheduleTime,
  SettingSpec,
  Settings,
  ValueSource,
} from "@jamlong/schema-types";
import { openAsEdit } from "./commands";
import { engine, get, type Studio, set } from "./store";
import { text } from "./strings";

export interface Run {
  /** Seven random hex digits, like a short commit hash. */
  id: string;
  /** Real time at which it started. */
  at: number;
  doc: Doc;
  /** Simulated seconds at which it was stopped. Absent if it finished. */
  stopped?: number;
  results: Results;
  /** Since the run before. Null for the first one. */
  changes: string[] | null;
}

/** How full everything was, for the chart. Only the last run has it. */
export interface History {
  run: string;
  blocks: string[];
  links: string[];
  pools: string[];
  crowds: Crowd[];
  rows: Uint32Array;
  count: number;
}

const MOST_RUNS = 30;
const keys = new WeakMap<Doc, string>();

/** Everything that makes two runs differ, as text. */
export function keyOf(doc: Doc): string {
  let key = keys.get(doc);
  if (key === undefined) {
    const { name: _, ...model } = doc.model;
    key = JSON.stringify([model, countingLayout(doc.layout)]);
    keys.set(doc, key);
  }
  return key;
}

export const scenarioOf = (state: Studio, doc: Doc): string =>
  state.scenarios[keyOf(doc)] ??
  text.runs.scenario(Object.keys(state.scenarios).length + 1);

export function renameScenario(doc: Doc, name: string) {
  const now = name.trim();
  if (now) {
    set((s) => ({ scenarios: { ...s.scenarios, [keyOf(doc)]: now } }));
  }
}

export function begin() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  set({ current: { id: hex.slice(0, 7), at: Date.now(), doc: get().root } });
}

/** Keeps a run that has finished or stopped. A replay keeps its row. */
export function record(frame: Frame) {
  const { current, runs, scenarios } = get();
  const { results } = frame;
  if (!current || !results || frame.run !== current.id) return;
  // The floor may hold a later edit that cannot run.
  const { doc } = current;
  const at = runs.findIndex((run) => run.id === current.id);
  const old = runs[at];
  // Stopping a replay does not undo that the run once finished.
  if (old && old.stopped === undefined) return;
  const before = at < 0 ? runs.at(-1) : runs[at - 1];
  const run: Run = {
    ...{ ...current, results },
    ...(frame.status === "stopped" && { stopped: frame.time }),
    changes: before ? changes(before.doc, doc) : null,
  };
  const key = keyOf(doc);
  set({
    runs: old
      ? runs.map((it) => (it === old ? run : it))
      : [...runs, run].slice(-MOST_RUNS),
    ...(!old && { picked: run.id }),
    scenarios: { ...scenarios, [key]: scenarioOf(get(), doc) },
  });
}

/** Brings back the model of a run and plays it again, under its own ID. */
export function replay(id: string) {
  const state = get();
  const run = state.runs.find((it) => it.id === id);
  if (!run) return;
  const isOther = keyOf(state.root) !== keyOf(run.doc);
  engine.clear();
  // Scenarios belong to the model, not to one run of it.
  const { model, layout } = run.doc;
  if (isOther) openAsEdit({ ...state.root, model, layout });
  set({
    current: { id: run.id, at: run.at, doc: run.doc },
    picked: id,
    notice: isOther ? text.runs.replaying(scenarioOf(state, run.doc), id) : "",
  });
  engine.send({ do: "run" });
}

export function addSamples(old: History | null, s: Samples, run: string) {
  const { from, blocks, links, pools, crowds, values } = s;
  const size =
    blocks.length * 3 + links.length + pools.length + statesIn(crowds);
  const count = from + values.length / size;
  const rows =
    old && from > 0 && old.rows.length >= count * size
      ? old.rows
      : new Uint32Array(size * SAMPLES);
  rows.set(values, from * size);
  return { run, blocks, links, pools, crowds, rows, count };
}
/** How many numbers they take in each sample. */
export const statesIn = (crowds: Crowd[]) =>
  crowds.reduce((sum, { states }) => sum + states.length, 0);

/** As in `sim_experiments::Watched`, with the one at the start. */
export const SAMPLES = 241;

export function showValue(value: unknown, spec: SettingSpec, doc: Doc): string {
  const { type } = spec;
  if (value === null || value === undefined) {
    if (type.type === "limit") return type.empty.toLowerCase();
    const empty = "empty" in type ? type.empty : null;
    return empty?.toLowerCase() ?? text.details.nobody;
  }
  if (type.type === "choice") {
    return type.options.find((o) => o.value === value)?.label ?? `${value}`;
  }
  if (["reference", "entityType", "attribute", "state"].includes(type.type)) {
    return titleOf(doc, `${value}`);
  }
  if (type.type === "subsystem") {
    return doc.model.subsystems?.[`${value}`]?.name ?? "";
  }
  if (type.type === "times") {
    const times = value as ScheduleTime[];
    return times.map((it) => `${it.from}: ${it.level}`).join(", ");
  }
  if (type.type === "percent") return `${value}%`;
  if (type.type === "quantity" || type.type === "attributeValue") {
    return showQuantity(value as Quantity);
  }
  if (type.type !== "value") return `${value}`;
  const source = value as ValueSource;
  const numbers = Object.entries(source).flatMap(([key, part]) =>
    key !== "from" && part && typeof part === "object"
      ? showQuantity(part)
      : [],
  );
  if (source.from === "constant") return numbers.join("");
  if (source.from === "attribute") {
    return [titleOf(doc, source.id), ...numbers].join(" × ");
  }
  const how = text.details.variations[source.from];
  return `${numbers.join(", ")} (${how.toLowerCase()})`;
}

/** What differs between two models, one sentence each. */
export function changes(was: Doc, is: Doc): string[] {
  const list = changesOn(was, is);
  const c = text.runs.changes;
  const [old, now] = [was.model.subsystems ?? {}, is.model.subsystems ?? {}];
  for (const [of, { name }] of Object.entries(now)) {
    const inside = [{ copy: "", of }];
    if (!(of in old)) list.push(c.added(name));
    else {
      // Everything else belongs to the model, which was compared above.
      const [a, b] = [viewOf(was, inside), viewOf(is, inside)];
      const whole = { ...a, model: { ...b.model, blocks: a.model.blocks } };
      whole.model.connections = a.model.connections;
      list.push(...changesOn(whole, b).map((it) => c.inside(name, it)));
    }
  }
  for (const [of, { name }] of Object.entries(old)) {
    if (!(of in now)) list.push(c.removed(name));
  }
  return list;
}

function changesOn(was: Doc, is: Doc): string[] {
  const c = text.runs.changes;
  const list: string[] = [];
  const arrow = (a: unknown, b: unknown) => `${a} → ${b}`;
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  for (const key of ["start", "stop"] as const) {
    const [a, b] = [was.model.run[key], is.model.run[key]];
    if (a !== b) list.push(`${c[key]} ${arrow(a, b)}`);
  }
  if (!same(was.model.parameters, is.model.parameters)) list.push(c.parameters);
  for (const key of ["entityTypes", "attributes", "functions"] as const) {
    if (!same(was.model[key], is.model[key])) list.push(c[key]);
  }

  const paths = ({ layout }: Doc) => countingLayout(layout).floor;
  if (!same(paths(was), paths(is))) list.push(c.paths);

  for (const [id, block] of Object.entries(is.model.blocks)) {
    const old = was.model.blocks[id];
    if (!old) {
      list.push(c.added(block.name));
      continue;
    }
    const [a, b] = [was.layout.blocks[id], is.layout.blocks[id]];
    if (a?.x !== b?.x || a?.y !== b?.y) list.push(c.moved(block.name));
    if (a?.width !== b?.width || a?.length !== b?.length) {
      list.push(c.resized(block.name));
    }
    if (!same([a?.inNode, a?.outNode], [b?.inNode, b?.outNode])) {
      list.push(c.nodes(block.name));
    }
    if ((old.off ?? false) !== (block.off ?? false)) {
      list.push((block.off ? c.off : c.on)(block.name));
    }
    if (!same(old.logic, block.logic)) list.push(c.logic(block.name));
    const shown =
      block.settings.kind === "subsystem"
        ? shownOf(is, block.settings.of).map((it) => ({
            ...it.spec,
            ...{ key: it.id, label: it.name },
          }))
        : [];
    const specs = specOf(block.settings.kind).settings.filter(
      ({ type }) => type.type !== "shown",
    );
    for (const spec of [...specs, ...shown]) {
      const value = (from: Settings) =>
        from.kind === "subsystem" && spec.key !== "of"
          ? from.values?.[spec.key]
          : settingOf(from, spec.key);
      const [x, y] = [value(old.settings), value(block.settings)];
      if (same(x, y)) continue;
      const say = arrow(showValue(x, spec, was), showValue(y, spec, is));
      list.push(`${block.name}, ${spec.label.toLowerCase()} ${say}`);
    }
  }
  for (const [id, link] of Object.entries(is.model.connections)) {
    const old = was.model.connections[id];
    const title = titleOf(is, id);
    if (!old) list.push(c.added(title));
    else {
      const line = (doc: Doc) => {
        const { line, turns } = doc.layout.connections[id] ?? {};
        return [line ?? "straight", turns ?? []];
      };
      const order = (it: typeof link) => [
        it.exitOrder ?? 0,
        it.entranceOrder ?? 0,
      ];
      if (!same(order(old), order(link))) list.push(c.order(title));
      const travel = (it: typeof link) => [
        ...[it.distance, it.speed, it.maxMoving, it.movedBy, it.belt],
      ];
      if (!same(line(was), line(is))) list.push(c.line(title));
      if (!same(travel(old), travel(link))) list.push(c.travel(title));
      if (old.from !== link.from || old.to !== link.to)
        list.push(c.line(title));
    }
  }
  const gone = (key: "blocks" | "connections") =>
    Object.keys(was.model[key]).filter((id) => !(id in is.model[key]));
  for (const id of [...gone("blocks"), ...gone("connections")]) {
    list.push(c.removed(titleOf(was, id)));
  }
  return list;
}
