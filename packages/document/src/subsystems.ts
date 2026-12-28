// Subsystems: parts of a model with a floor of their own. A copy is a block of
// the kind "subsystem". The compiler puts the inside in the place of each copy,
// so the engine knows `packing` in the copy `table1` as `table1/packing`.
import type {
  Block,
  Connection,
  FloorPlan,
  Point,
  SettingSpec,
  Settings,
  Subsystem,
  SubsystemLayout,
} from "@jamlong/schema-types";
import {
  type Doc,
  linkLength,
  placeOf,
  settingOf,
  specOf,
  titleOf,
} from "./document";
import { logicPools, withPools } from "./logic";
import { metres } from "./quantity";

/** One copy that was opened, and what it is a copy of. */
export interface Opened {
  copy: string;
  of: string;
}
/** The copies that were opened, from outside to inside. */
export type Path = Opened[];

/** What the engine puts before the IDs of this floor. */
export const prefixOf = (path: Path) =>
  path.map(({ copy }) => `${copy}/`).join("");

/** The floor of an opened subsystem, as if it were the whole model. */
export function viewOf(root: Doc, path: Path): Doc {
  const of = path.at(-1)?.of;
  if (of === undefined) return root;
  const { blocks = {}, connections = {} } = root.model.subsystems?.[of] ?? {};
  const layout = root.layout.subsystems?.[of];
  const { floor: _, ...around } = root.layout;
  return {
    ...root,
    model: { ...root.model, blocks, connections },
    layout: {
      ...around,
      blocks: layout?.blocks ?? {},
      connections: layout?.connections ?? {},
      ...(layout?.floor && { floor: layout.floor }),
    },
  };
}

/** The whole model after a change to that floor. */
export function putBack(root: Doc, path: Path, view: Doc): Doc {
  const of = path.at(-1)?.of;
  const own = of === undefined ? undefined : view.model.subsystems?.[of];
  if (of === undefined || !own) return view;
  const { blocks, connections } = view.model;
  const { model, layout } = root;
  const { floor, ...around } = view.layout;
  return {
    ...view,
    model: {
      ...view.model,
      ...{ blocks: model.blocks, connections: model.connections },
      subsystems: {
        ...view.model.subsystems,
        [of]: { ...own, blocks, connections },
      },
    },
    layout: {
      ...around,
      ...{ blocks: layout.blocks, connections: layout.connections },
      ...(layout.floor && { floor: layout.floor }),
      subsystems: {
        ...view.layout.subsystems,
        [of]: {
          blocks: view.layout.blocks,
          connections: view.layout.connections,
          ...(floor && { floor }),
        },
      },
    },
  };
}

/** The part of a path that still exists. */
export function validPath(root: Doc, path: Path): Path {
  const valid: Path = [];
  for (const step of path) {
    const copy = viewOf(root, valid).model.blocks[step.copy]?.settings;
    const isSame = copy?.kind === "subsystem" && copy.of === step.of;
    if (!isSame || !root.model.subsystems?.[step.of]) break;
    valid.push(step);
  }
  return valid;
}

/** Where an ID of the engine is: the copies around it, and its own ID. */
export function findIn(root: Doc, full: string): { path: Path; id: string } {
  const parts = full.split("/");
  const id = parts.pop() ?? "";
  const path: Path = [];
  for (const copy of parts) {
    const settings = viewOf(root, path).model.blocks[copy]?.settings;
    if (settings?.kind !== "subsystem" || !settings.of) break;
    path.push({ copy, of: settings.of });
  }
  return { path, id };
}

/** Every block by the ID of the engine, with the names of the copies around. */
export function namesOf(root: Doc): Record<string, string> {
  const names: Record<string, string> = {};
  const look = (path: Path, before: string) => {
    for (const [id, block] of Object.entries(viewOf(root, path).model.blocks)) {
      const full = prefixOf(path) + id;
      names[full] = before + block.name;
      const { settings } = block;
      const of = settings.kind === "subsystem" ? settings.of : null;
      const isNew = of && !path.some((it) => it.of === of);
      if (isNew && root.model.subsystems?.[of]) {
        look([...path, { copy: id, of }], `${before}${block.name} › `);
      }
    }
  };
  look([], "");
  return names;
}

/** Whether a subsystem has a copy of `of` inside, at any depth. */
export function contains(doc: Doc, id: string, of: string): boolean {
  if (id === of) return true;
  const { blocks = {} } = doc.model.subsystems?.[id] ?? {};
  return Object.values(blocks).some(
    ({ settings }) =>
      settings.kind === "subsystem" &&
      settings.of != null &&
      settings.of !== id &&
      contains(doc, settings.of, of),
  );
}

export interface Shown {
  /** Its ID, the key in the values of a copy. */
  id: string;
  name: string;
  /** What kind of setting it is. */
  spec: SettingSpec;
  /** What it is without a value of its own. */
  usual: unknown;
  /** The kind of object that it belongs to. */
  kind: string;
}

/** What the copies of a subsystem can set for themselves. */
export function shownOf(doc: Doc, of: string | null | undefined): Shown[] {
  const subsystem = doc.model.subsystems?.[of ?? ""];
  return Object.entries(subsystem?.settings ?? {}).flatMap(([id, shown]) => {
    const block = subsystem?.blocks?.[shown.block];
    if (!block) return [];
    const { settings } = block;
    if (settings.kind === "subsystem") {
      const inner = shownOf(doc, settings.of).find((it) => it.id === shown.key);
      if (!inner) return [];
      const own = settings.values?.[shown.key];
      const usual = own === undefined ? inner.usual : own;
      return [{ ...inner, id, name: shown.name, usual }];
    }
    const spec = specOf(settings.kind).settings.find(
      (it) => it.key === shown.key,
    );
    const usual = settingOf(settings, shown.key);
    return spec
      ? [{ id, name: shown.name, spec, usual, kind: settings.kind }]
      : [];
  });
}

const typed = (value: number) => ({
  mode: "typed" as const,
  length: { value, unit: "m" as const },
});

/** Settings of a block that name another one. */
export const references = (settings: Settings) =>
  specOf(settings.kind).settings.flatMap(({ key, type, label }) =>
    type.type === "reference" ? [{ key, label, ...type }] : [],
  );

export const allFloors = (doc: Doc): Record<string, Block>[] => [
  doc.model.blocks,
  ...Object.values(doc.model.subsystems ?? {}).map((it) => it.blocks ?? {}),
];

/** Why these blocks cannot become a subsystem: who needs whom. Null if they can. */
export function whyNotGroup(doc: Doc, ids: string[]): [string, string] | null {
  const { blocks } = doc.model;
  const inside = new Set(ids);
  for (const [id, block] of Object.entries(blocks)) {
    if (inside.has(id)) continue;
    const values = block.settings as unknown as Record<string, unknown>;
    const settings =
      block.settings.kind === "subsystem"
        ? shownOf(doc, block.settings.of)
            .filter(({ spec }) => spec.type.type === "reference")
            .map((it) => (block.settings as Copy).values?.[it.id])
        : references(block.settings).map(({ key }) => values[key]);
    const used = [...settings, ...logicPools(block)];
    const other = used.find((it) => inside.has(it as string));
    if (other) return [block.name, blocks[other as string]?.name ?? ""];
  }
  // A copy has settings for what it uses outside, but not for logic.
  for (const id of ids) {
    const block = blocks[id];
    const other = block && logicPools(block).find((it) => !inside.has(it));
    if (other && blocks[other]) return [block.name, blocks[other].name];
  }
  // Vehicles stay on their own floor.
  for (const [id, { from, to, movedBy }] of Object.entries(
    doc.model.connections,
  )) {
    if (!movedBy || !blocks[movedBy]) continue;
    const goesIn = inside.has(from) && inside.has(to);
    if (goesIn !== inside.has(movedBy)) {
      return [titleOf(doc, id), blocks[movedBy].name];
    }
  }
  return null;
}
type Copy = Extract<Settings, { kind: "subsystem" }>;

/**
 * Moves blocks into a new subsystem, with a copy of it in their place. Each
 * link that crossed the border gets a door. Travel times stay the same.
 */
export function group(
  doc: Doc,
  ids: string[],
  name: string,
  newId: () => string,
): { doc: Doc; copy: string } {
  const inside = new Set(ids);
  const [of, copy] = [newId(), newId()];
  const { blocks, connections } = doc.model;
  const { blocks: places, connections: lines } = doc.layout;
  const part: Required<Subsystem> = {
    ...{ name, notes: "", settings: {}, blocks: {}, connections: {} },
  };
  const outside = {
    blocks: { ...blocks },
    connections: { ...connections },
    places: { ...places },
    lines: { ...lines },
  };
  const layout = {
    blocks: {} as typeof places,
    connections: {} as typeof lines,
  } as Required<Pick<SubsystemLayout, "blocks" | "connections">> &
    SubsystemLayout;
  const values: Record<string, unknown> = {};
  const areas = ids.flatMap((id) => placeOf(doc, id) ?? []);
  const left = Math.min(...areas.map((p) => p.x));
  const right = Math.max(...areas.map((p) => p.x + p.width));
  const back = Math.min(...areas.map((p) => p.y));
  const front = Math.max(...areas.map((p) => p.y + p.length));

  for (const id of ids) {
    const block = blocks[id];
    const place = places[id];
    if (!block || !place) continue;
    const settings = { ...block.settings } as unknown as Record<
      string,
      unknown
    >;
    // What it uses outside comes in through a setting of the copy.
    const show = (key: string, label: string, value: unknown) => {
      const shown = newId();
      part.settings[shown] = {
        ...{ name: `${block.name}, ${label.toLowerCase()}`, block: id, key },
      };
      values[shown] = value;
    };
    if (block.settings.kind === "subsystem") {
      const own = { ...block.settings.values };
      for (const it of shownOf(doc, block.settings.of)) {
        const value = own[it.id];
        const isName = it.spec.type.type === "reference";
        if (!isName || typeof value !== "string" || inside.has(value)) continue;
        show(it.id, it.name, value);
        delete own[it.id];
      }
      settings.values = own;
    } else {
      for (const { key, label } of references(block.settings)) {
        const value = settings[key];
        if (typeof value !== "string" || inside.has(value)) continue;
        show(key, label, value);
        delete settings[key];
      }
    }
    part.blocks[id] = {
      ...block,
      settings: settings as unknown as Settings,
    };
    layout.blocks[id] = place;
    delete outside.blocks[id];
    delete outside.places[id];
  }

  /** One door for each object at the border, unless its links have numbers. */
  const doors = new Map<string, string>();
  const door = (link: string, enters: boolean) => {
    const it = connections[link] as Connection;
    const [at, way] = enters ? [it.to, it.toWay] : [it.from, it.fromWay];
    const { settings, name: title } = blocks[at] as Block;
    const spec = specOf(settings.kind);
    const isNumbered = enters ? spec.secondIn : spec.numberedOut;
    const key = `${enters} ${at} ${way ?? ""} ${isNumbered ? link : ""}`;
    const known = doors.get(key);
    if (known) return known;
    const id = newId();
    doors.set(key, id);
    const count = [...doors.keys()].filter((k) =>
      k.startsWith(`${enters}`),
    ).length;
    const p = placeOf(doc, at);
    const node = nodeOf(doc, at, enters ? "in" : "out", way);
    const kind = enters ? "wayIn" : "wayOut";
    part.blocks[id] = {
      name: count > 1 ? `${specOf(kind).name}, ${title}` : specOf(kind).name,
      settings: { ...specOf(kind).defaults, kind } as unknown as Settings,
    };
    // Two objects beside each other must not have doors on top of each other.
    const taken = Object.values(layout.blocks);
    let y = (node?.y ?? p?.y ?? back) - specOf(kind).footprint.length / 2;
    const x = enters ? left - 8 : right + 5;
    while (taken.some((t) => t.x === x && Math.abs(t.y - y) < 5)) y += 5;
    layout.blocks[id] = { x, y };
    return id;
  };

  for (const [id, link] of Object.entries(connections)) {
    const [enters, leaves] = [inside.has(link.to), inside.has(link.from)];
    if (!enters && !leaves) continue;
    if (enters && leaves) {
      part.connections[id] = link;
      if (lines[id]) layout.connections[id] = lines[id];
      delete outside.connections[id];
      delete outside.lines[id];
      continue;
    }
    // The way outside is as long as before, and the one inside takes no time.
    const length = round3(metres(linkLength(doc, id)));
    const { exitOrder, entranceOrder, fromWay, toWay, ...rest } = link;
    const way = door(id, enters);
    const inner: Connection = enters
      ? {
          ...{ from: way, to: link.to, distance: typed(0) },
          ...(entranceOrder && { entranceOrder }),
          ...(toWay && { toWay }),
        }
      : {
          ...{ from: link.from, to: way, distance: typed(0) },
          ...(exitOrder && { exitOrder }),
          ...(fromWay && { fromWay }),
        };
    const isThere = Object.values(part.connections).some(
      (it) => it.from === inner.from && it.to === inner.to,
    );
    if (!isThere) part.connections[newId()] = inner;
    outside.connections[id] = {
      ...rest,
      distance: typed(length),
      ...(enters
        ? {
            ...{ to: copy, toWay: way },
            ...(exitOrder && { exitOrder }),
            ...(fromWay && { fromWay }),
          }
        : {
            ...{ from: copy, fromWay: way },
            ...(entranceOrder && { entranceOrder }),
            ...(toWay && { toWay }),
          }),
    };
    delete outside.lines[id];
  }

  // Links inside that follow the paths still need them.
  const { floor } = doc.layout;
  if (Object.values(layout.connections).some((it) => it.line === "paths")) {
    layout.floor = {
      ...(floor?.points && { points: floor.points }),
      ...(floor?.paths && { paths: floor.paths }),
    };
  }

  const { footprint } = specOf("subsystem");
  const wide = footprint.incoming + footprint.model + footprint.outgoing;
  outside.blocks[copy] = {
    name,
    settings: { kind: "subsystem", of, values } as unknown as Settings,
  };
  outside.places[copy] = {
    x: half((left + right - wide) / 2),
    y: half((back + front - footprint.length) / 2),
  };
  return {
    copy,
    doc: {
      ...doc,
      model: {
        ...doc.model,
        ...{ blocks: outside.blocks, connections: outside.connections },
        subsystems: { ...doc.model.subsystems, [of]: part },
      },
      layout: {
        ...doc.layout,
        ...{ blocks: outside.places, connections: outside.lines },
        subsystems: { ...doc.layout.subsystems, [of]: layout },
      },
    },
  };
}
const half = (value: number) => Math.round(value * 2) / 2;
const round3 = (value: number) => Math.round(value * 1000) / 1000;

/** The node of a block at one side. A subsystem has one for each door. */
export function nodeOf(
  doc: Doc,
  id: string,
  side: "in" | "out",
  way?: string | null,
) {
  const place = placeOf(doc, id);
  if (!place) return null;
  const list = place.ways?.[side];
  if (!list) return side === "in" ? place.inNode : place.outNode;
  return (list.find((it) => it.id === way) ?? list[0])?.at ?? null;
}

/** Puts the inside of one copy in its place, and takes its doors away. */
export function ungroup(
  doc: Doc,
  copy: string,
  newId: () => string,
): { doc: Doc; ids: string[] } | null {
  const block = doc.model.blocks[copy];
  const at = placeOf(doc, copy);
  if (block?.settings.kind !== "subsystem" || !at) return null;
  const { of, values = {} } = block.settings;
  const part = doc.model.subsystems?.[of ?? ""];
  if (!of || !part) return null;
  const view = viewOf(doc, [{ copy, of }]);
  const { blocks, connections } = view.model;
  const isDoor = (id: string) =>
    ["wayIn", "wayOut"].includes(blocks[id]?.settings.kind ?? "");
  const kept = Object.keys(blocks).filter((id) => !isDoor(id));
  const names = new Map(kept.map((id) => [id, newId()]));
  const areas = kept.flatMap((id) => placeOf(view, id) ?? []);
  const middle = (low: "x" | "y", size: "width" | "length") =>
    (Math.min(...areas.map((p) => p[low])) +
      Math.max(...areas.map((p) => p[low] + p[size]))) /
    2;
  const dx = areas.length
    ? half(at.x + at.width / 2 - middle("x", "width"))
    : 0;
  const dy = areas.length
    ? half(at.y + at.length / 2 - middle("y", "length"))
    : 0;

  const next = structuredClone(doc);
  const { model, layout } = next;
  delete model.blocks[copy];
  delete layout.blocks[copy];
  for (const [id, now] of names) {
    const old = structuredClone(blocks[id]) as Block;
    const own = old.settings as unknown as Record<string, unknown>;
    if (old.logic) {
      old.logic = withPools(old.logic, (pool) => names.get(pool) ?? pool);
    }
    if (old.settings.kind !== "subsystem") {
      for (const { key } of references(old.settings)) {
        const name = names.get(own[key] as string);
        if (name) own[key] = name;
      }
    } else {
      const inner = { ...old.settings.values } as Record<string, unknown>;
      for (const it of shownOf(doc, old.settings.of)) {
        const name = names.get(inner[it.id] as string);
        if (it.spec.type.type === "reference" && name) inner[it.id] = name;
      }
      own.values = inner;
    }
    for (const [key, shown] of Object.entries(part.settings ?? {})) {
      if (shown.block !== id || !(key in values)) continue;
      if (old.settings.kind === "subsystem") {
        (own.values as Record<string, unknown>)[shown.key] = values[key];
      } else own[shown.key] = values[key];
    }
    model.blocks[now] = old;
    const place = view.layout.blocks[id];
    if (place) {
      layout.blocks[now] = { ...place, x: place.x + dx, y: place.y + dy };
    }
  }

  const inner = Object.entries(connections);
  for (const [id, link] of inner) {
    const [from, to] = [names.get(link.from), names.get(link.to)];
    if (!from || !to) continue;
    const now = newId();
    const { movedBy, ...rest } = structuredClone(link);
    const fleet = names.get(movedBy ?? "");
    model.connections[now] = {
      ...{ ...rest, from, to },
      ...(fleet && { movedBy: fleet }),
    };
    const line = view.layout.connections[id];
    if (line) {
      layout.connections[now] = {
        ...line,
        turns: (line.turns ?? []).map((t) => ({ x: t.x + dx, y: t.y + dy })),
      };
    }
  }
  bringFloor(layout, view.layout.floor, dx, dy, newId);
  // Through a door, a way outside and a way inside become one.
  const join = (
    outer: string,
    link: Connection,
    id: string,
    enters: boolean,
  ) => {
    const list = inner.filter(([, it]) =>
      enters ? it.from === id : it.to === id,
    );
    for (const [key, it] of list) {
      const end = names.get(enters ? it.to : it.from);
      if (!end) continue;
      const total =
        metres(linkLength(doc, outer)) + metres(linkLength(view, key));
      const { fromWay, toWay, exitOrder, entranceOrder, ...rest } = link;
      const [first, last] = enters ? [link, it] : [it, link];
      // Both parts become one link, so only one of them can say how it moves.
      const isOwn = link.movedBy || link.belt || !(it.movedBy || it.belt);
      const fleet = isOwn ? link.movedBy : names.get(it.movedBy ?? "");
      model.connections[newId()] = {
        ...structuredClone(rest),
        ...(!isOwn && it.belt && structuredClone({ belt: it.belt })),
        ...(!isOwn && it.belt && it.speed && { speed: { ...it.speed } }),
        ...(enters ? { to: end } : { from: end }),
        distance: typed(round3(total)),
        ...(fleet && { movedBy: fleet }),
        ...(first.exitOrder && { exitOrder: first.exitOrder }),
        ...(first.fromWay && { fromWay: first.fromWay }),
        ...(last.entranceOrder && { entranceOrder: last.entranceOrder }),
        ...(last.toWay && { toWay: last.toWay }),
      };
    }
  };
  const ways = at.ways;
  for (const [id, link] of Object.entries(doc.model.connections)) {
    if (link.from !== copy && link.to !== copy) continue;
    delete model.connections[id];
    delete layout.connections[id];
    if (link.to === copy) {
      const way = link.toWay ?? ways?.in[0]?.id;
      if (way) join(id, link, way, true);
    } else {
      const way = link.fromWay ?? ways?.out[0]?.id;
      if (way) join(id, link, way, false);
    }
  }
  return { doc: next, ids: [...names.values()] };
}

/**
 * Puts the paths, areas and measurements of one floor on another. What is there
 * already, such as the paths that a group took along, does not come twice.
 */
function bringFloor(
  layout: Doc["layout"],
  from: FloorPlan | undefined,
  dx: number,
  dy: number,
  newId: () => string,
) {
  if (!from) return;
  const floor = { ...layout.floor };
  const move = <T extends Point>(it: T): T => ({
    ...it,
    ...{ x: it.x + dx, y: it.y + dy },
  });
  const points = { ...floor.points };
  const names = new Map<string, string>();
  for (const [id, old] of Object.entries(from.points ?? {})) {
    const point = move(old);
    const same = Object.keys(points).find(
      (it) => points[it]?.x === point.x && points[it]?.y === point.y,
    );
    const now = same ?? newId();
    names.set(id, now);
    if (!same) points[now] = point;
  }
  const paths = { ...floor.paths };
  for (const path of Object.values(from.paths ?? {})) {
    const [a, b] = [names.get(path.from), names.get(path.to)];
    const isThere = Object.values(paths).some(
      (it) => (it.from === a && it.to === b) || (it.from === b && it.to === a),
    );
    if (a && b && !isThere) paths[newId()] = { ...path, from: a, to: b };
  }
  const areas = { ...floor.areas };
  for (const area of Object.values(from.areas ?? {}))
    areas[newId()] = move(area);
  const measures = { ...floor.measures };
  for (const it of Object.values(from.measures ?? {})) {
    measures[newId()] = { from: move(it.from), to: move(it.to) };
  }
  layout.floor = { ...floor, points, paths, areas, measures };
}

/** The subsystem that has an object of a kind inside, and that object. */
export function insideOf(doc: Doc, kind: string): [string, string] | null {
  for (const [of, part] of Object.entries(doc.model.subsystems ?? {})) {
    const blocks = Object.entries(part.blocks ?? {});
    const found = blocks.find(([, it]) => it.settings.kind === kind);
    if (found) return [of, found[0]];
  }
  return null;
}

/** Puts a second object below the first one, with the same links. */
export function copyLinked(doc: Doc, id: string, newId: () => string): Doc {
  const next = structuredClone(doc);
  const { model, layout } = next;
  const block = structuredClone(doc.model.blocks[id]);
  const place = placeOf(doc, id);
  const own = doc.layout.blocks[id];
  if (!block || !place || !own) return doc;
  const copy = newId();
  model.blocks[copy] = { ...block, name: `${block.name} 2` };
  layout.blocks[copy] = { ...own, y: place.y + place.length + 5 };
  const order = (side: "exit" | "entrance", at: string) => {
    const [key, end] =
      side === "exit"
        ? (["exitOrder", "from"] as const)
        : (["entranceOrder", "to"] as const);
    const used = Object.values(model.connections)
      .filter((it) => it[end] === at)
      .map((it) => it[key] ?? 0);
    return Math.max(...used) + 1;
  };
  for (const link of Object.values(doc.model.connections)) {
    const { exitOrder: _, entranceOrder: __, ...rest } = link;
    if (link.to === id) {
      const exitOrder = order("exit", link.from);
      model.connections[newId()] = { ...rest, to: copy, exitOrder };
    } else if (link.from === id) {
      const entranceOrder = order("entrance", link.to);
      model.connections[newId()] = { ...rest, from: copy, entranceOrder };
    }
  }
  return next;
}
