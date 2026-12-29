// The document that is open, and what the studio works out from it.
import {
  type CrowdSpace,
  type Floor,
  type FloorBlock,
  type FloorLook,
  isStaffed,
  lengthOf,
  line,
  type Place,
  place,
  type Rack,
  starterModels,
} from "@jamlong/renderer";
import type {
  Block,
  BlockLayout,
  BlockSpec,
  Connection,
  ConnectionLayout,
  ExperimentsDocument,
  LayoutDocument,
  ModelDocument,
  Point,
  Quantity,
  ScheduleTime,
  SettingSpec,
  Settings,
  TestsDocument,
} from "@jamlong/schema-types";
import blockSpecs from "@jamlong/schema-types/block-specs.json" with {
  type: "json",
};
import { drawnOn, floorNameOf } from "./floor";
import { metres, metresPerSecond, parseClock } from "./quantity";
import { allStates, stateColor, stateName } from "./states";
import { findIn, viewOf } from "./subsystems";

export const specs = blockSpecs as unknown as BlockSpec[];
const byKind = new Map(specs.map((spec) => [spec.kind, spec]));
export const specOf = (kind: string) => byKind.get(kind) as BlockSpec;

/** The files of a project, with every map present. */
export interface Doc {
  model: ModelDocument & {
    blocks: Record<string, Block>;
    connections: Record<string, Connection>;
    run: { start: string; stop: string };
  };
  layout: LayoutDocument & {
    blocks: Record<string, BlockLayout>;
    connections: Record<string, ConnectionLayout>;
  };
  /** Absent if nothing was ever compared. */
  experiments?: ExperimentsDocument;
  /** Absent if nothing is expected of the model. */
  tests?: TestsDocument;
  /** Pictures by their file name, as data URLs. */
  assets?: Record<string, string>;
}

const VERSION = 1;

export function toDoc(
  model: ModelDocument,
  layout?: LayoutDocument,
  experiments?: ExperimentsDocument | null,
  tests?: TestsDocument | null,
  assets?: Record<string, string> | null,
): Doc {
  return {
    ...(experiments && { experiments }),
    ...(tests && { tests }),
    ...(assets && { assets }),
    model: {
      ...model,
      blocks: model.blocks ?? {},
      connections: model.connections ?? {},
      run: model.run ?? { start: "08:00", stop: "16:00" },
    },
    layout: {
      ...layout,
      schemaVersion: layout?.schemaVersion ?? VERSION,
      blocks: layout?.blocks ?? {},
      connections: layout?.connections ?? {},
    },
  };
}

export const emptyDoc = () =>
  toDoc({ schemaVersion: VERSION, name: "New model" });

export function starterDoc(): Doc {
  const block = (kind: string, name: string): Block => ({
    name,
    settings: { ...specOf(kind).defaults } as Settings,
  });
  return toDoc(
    {
      schemaVersion: VERSION,
      name: "Single server",
      blocks: {
        orders: block("source", "Orders arrive"),
        packing: block("service", "Packing"),
        shipped: block("sink", "Shipped"),
      },
      connections: {
        l1: { from: "orders", to: "packing" },
        l2: { from: "packing", to: "shipped" },
      },
    },
    {
      schemaVersion: VERSION,
      blocks: {
        orders: { x: 0, y: 0 },
        packing: { x: 12, y: 0 },
        shipped: { x: 26, y: 0 },
      },
    },
  );
}

export function placeOf(doc: Doc, id: string): Place | null {
  const block = doc.model.blocks[id];
  const layout = doc.layout.blocks[id];
  if (!block || !layout) return null;
  const { settings } = block;
  const it = place(layout, specOf(settings.kind).footprint);
  if (settings.kind !== "subsystem") return it;
  // The nodes of a subsystem stand below each other, one for each door. As in
  // crates/sim-compiler/src/expand.rs, which measures the links.
  const nodes = (side: "in" | "out") => {
    const ids = waysOf(doc, settings.of, side);
    const x = side === "in" ? it.x : it.x + it.width;
    return ids.map((way, i) => ({
      id: way,
      at: { x, y: it.y + it.length * ((i + 1) / (ids.length + 1)) },
    }));
  };
  const ways = { in: nodes("in"), out: nodes("out") };
  return {
    ...{ ...it, ways },
    inNode: ways.in[0]?.at ?? it.inNode,
    outNode: ways.out[0]?.at ?? it.outNode,
  };
}

/** The doors of a subsystem at one side, from the back to the front inside. */
export function waysOf(
  doc: Doc,
  of: string | null | undefined,
  side: "in" | "out",
): string[] {
  const kind = side === "in" ? "wayIn" : "wayOut";
  const { blocks = {} } = doc.model.subsystems?.[of ?? ""] ?? {};
  const places = doc.layout.subsystems?.[of ?? ""]?.blocks ?? {};
  const y = (id: string) => places[id]?.y ?? 0;
  return Object.keys(blocks)
    .filter((id) => blocks[id]?.settings.kind === kind)
    .sort((a, b) => y(a) - y(b) || (a < b ? -1 : 1));
}

export function lineOf(doc: Doc, id: string) {
  const link = doc.model.connections[id];
  const from = link && placeOf(doc, link.from);
  const to = link && placeOf(doc, link.to);
  if (!from || !to) return null;
  const find = (nodes: { id: string; at: Point }[] = [], way?: string | null) =>
    nodes.find((it) => it.id === way)?.at;
  const outNode = find(from.ways?.out, link?.fromWay) ?? from.outNode;
  const inNode = find(to.ways?.in, link?.toWay) ?? to.inNode;
  return line(
    { ...from, outNode },
    { ...to, inNode },
    doc.layout.connections[id] ?? {},
    doc.layout.floor,
  );
}

/** One setting, or its default. Null is a limit that is not there. */
export function settingOf(settings: Settings, key: string): unknown {
  const value = (settings as Record<string, unknown>)[key];
  if (value !== undefined) return value;
  const spec = specOf(settings.kind);
  // New objects start with some limits, but a file without one has none.
  const type = spec.settings.find((it) => it.key === key)?.type;
  return type?.type === "limit" ? null : usualOf(settings.kind, key);
}

/** What a new object has. A choice that is not saved is the first one. */
export function usualOf(kind: string, key: string): unknown {
  const { settings, defaults } = specOf(kind);
  const type = settings.find((it) => it.key === key)?.type;
  return type?.type === "choice"
    ? (defaults[key] ?? type.options[0]?.value)
    : defaults[key];
}

/** The number of a schedule at a time of day. */
export function levelAt(times: ScheduleTime[], clock: string): number {
  const at = parseClock(clock) ?? 0;
  const day = times
    .map(({ from, level }) => ({ from: parseClock(from) ?? 0, level }))
    .sort((a, b) => a.from - b.from);
  // Before the first time, the number of the evening before still holds.
  return (day.findLast(({ from }) => from <= at) ?? day.at(-1))?.level ?? 0;
}

/** The most that a schedule ever gives. */
function mostOf(doc: Doc, id: unknown): number | null {
  const block = doc.model.blocks[id as string];
  if (block?.settings.kind !== "schedule" || block.off) return null;
  return Math.max(0, ...(block.settings.times ?? []).map((it) => it.level));
}

export const DEFAULT_HEIGHT = 0.42;
/** As in the schema. */
export const STANDARD_SPEED: Quantity = { value: 1.2, unit: "m/s" };

/** What the studio gives a new conveyor. */
export const BELT_SPEED: Quantity = { value: 0.5, unit: "m/s" };
/** As in the schema. */
export const STANDARD_ROOM: Quantity = { value: 0.6, unit: "m" };
/** How wide a conveyor is drawn, in metres. */
export const BELT_WIDTH = 0.8;

/** Metres that each order takes up on a conveyor, or null for other links. */
export const roomOn = (link: Connection | undefined) =>
  link?.belt ? metres(link.belt.room ?? STANDARD_ROOM) : null;

/** How many orders have room on a conveyor. The compiler counts in this way. */
export function placesOn(doc: Doc, id: string): number | null {
  const room = roomOn(doc.model.connections[id]);
  if (room === null || room <= 0) return null;
  const length = metres(linkLength(doc, id));
  return Math.max(1, Math.floor((length / room) * (1 + 1e-9)));
}

export function toFloorData(
  doc: Doc,
  selected: string | null,
  dark: boolean,
  pulling: Floor["pulling"],
  also: string[] = [],
): Floor {
  const blocks = Object.entries(doc.model.blocks).flatMap(([id, block]) => {
    const where = placeOf(doc, id);
    if (!where) return [];
    const { settings } = block;
    const layout = doc.layout.blocks[id];
    const count = (key: string) =>
      (settingOf(settings, key) as number | null | undefined) ?? null;
    const staff = mostOf(doc, settingOf(settings, "schedule"));
    return {
      ...{ id, place: where, off: block.off ?? false },
      spec: specOf(settings.kind),
      color: layout?.color ?? null,
      height: layout?.height ?? DEFAULT_HEIGHT,
      tall: layout?.height ?? null,
      // The vehicles of a Fleet have its look, and it keeps its tile.
      look: settings.kind === "fleet" ? null : lookOf(doc, id),
      limits: {
        incoming: count("maxWaiting"),
        outgoing: count("maxFinished"),
      },
      draw: {
        waiting: layout?.drawWaiting ?? null,
        finished: layout?.drawFinished ?? null,
      },
      workers: staff ?? count(isStaffed(settings.kind) ? "workers" : "size"),
      stops: (settings.kind === "downtime" && settings.stops) || null,
      vehicles: vehiclesOf(doc, id),
      rack: rackOf(settings),
      crowd: crowdOf(settings),
      ...(settings.kind === "service" && settings.pool && { workers: null }),
    };
  });
  const links = Object.keys(doc.model.connections).flatMap((id) => {
    const points = lineOf(doc, id);
    const layout = doc.layout.connections[id];
    const link = doc.model.connections[id];
    const room = roomOn(link);
    // A typed distance is longer or shorter than the line on the screen.
    const length = metres(linkLength(doc, id));
    const drawn = points && length > 0 ? lengthOf(points) / length : 1;
    return points
      ? {
          ...{ id, points },
          turns: (layout?.line !== "paths" && layout?.turns) || [],
          color: layout?.color ?? null,
          laneWidth: layout?.laneWidth ?? (room === null ? null : BELT_WIDTH),
          movedBy: link?.movedBy ?? null,
          room: room === null ? null : room * drawn,
        }
      : [];
  });
  const types = Object.entries(doc.model.entityTypes ?? {});
  const colors = Object.fromEntries([
    ...types.map(([id, it]) => [id, it.color]),
    ...allStates(doc.model).map(({ id, type }) => [id, stateColor(type, id)]),
  ]);
  const drawn = drawnOn(doc);
  return { blocks, links, colors, selected, also, pulling, dark, ...drawn };
}

/** The places of a Storage, and what moves orders there. */
function rackOf(settings: Settings): Rack | null {
  if (settings.kind !== "storage") return null;
  const get = <T>(key: string) => settingOf(settings, key) as T;
  const at = (key: string) => metresPerSecond(get<Quantity>(key));
  return {
    sides: get("sides") === "both" ? 2 : 1,
    ...{ bays: get<number>("bays"), levels: get<number>("levels") },
    width: metres(get<Quantity>("placeWidth")),
    height: metres(get<Quantity>("levelHeight")),
    machines:
      get("movedBy") === "nobody"
        ? null
        : {
            count: get<number>("machines"),
            ...{ across: at("speed"), up: at("liftSpeed") },
            liftsWhileMoving: get("lifts") !== "standing",
          },
  };
}

/** Where the agents of a Population live. */
function crowdOf(settings: Settings): CrowdSpace | null {
  if (settings.kind !== "population") return null;
  const get = <T>(key: string) => settingOf(settings, key) as T;
  const size = (key: string) => metres(get<Quantity>(key));
  const count = get<number>("count");
  if (get("space") !== "grid") {
    return {
      ...{ width: size("width"), length: size("length") },
      cells: null,
      count,
    };
  }
  const cells = { columns: get<number>("columns"), rows: get<number>("rows") };
  const cell = size("cell");
  return {
    ...{ width: cells.columns * cell, length: cells.rows * cell },
    ...{ cells, count },
  };
}

/** How to draw the vehicles of a Fleet. */
function vehiclesOf(doc: Doc, id: string): FloorBlock["vehicles"] {
  const block = doc.model.blocks[id];
  if (block?.settings.kind !== "fleet" || block.off) return null;
  const { floor } = doc.layout;
  const isStraight =
    settingOf(block.settings, "drives") === "straight" ||
    Object.keys(floor?.paths ?? {}).length === 0;
  return {
    look: lookOf(doc, id),
    plan: isStraight ? null : (floor ?? null),
    keepsApart:
      !isStraight && settingOf(block.settings, "meet") === "keepApart",
  };
}

/** What an object looks like. Null for its standard tile, or if a file is gone. */
export function lookOf(doc: Doc, id: string): FloorLook | null {
  const look = doc.layout.blocks[id]?.look;
  if (!look) return null;
  const { turn = 0 } = look;
  if (look.from === "supplied") {
    const { name } = look;
    return name in starterModels ? { is: "supplied", name, turn } : null;
  }
  const url = doc.assets?.[look.file];
  if (!url) return null;
  return { is: look.file.endsWith(".glb") ? "model" : "picture", url, turn };
}

export const linkLength = (doc: Doc, id: string) => {
  const typed = doc.model.connections[id]?.distance;
  if (typed?.mode === "typed") return typed.length;
  return { value: lengthOf(lineOf(doc, id) ?? []), unit: "m" as const };
};

/** The links at one side of an object, in the order of their numbers. */
export function linksAt(doc: Doc, block: string, side: "exit" | "entrance") {
  const [end, order] = (
    side === "exit" ? ["from", "exitOrder"] : ["to", "entranceOrder"]
  ) as ["from" | "to", "exitOrder" | "entranceOrder"];
  return Object.entries(doc.model.connections)
    .filter(([, link]) => link[end] === block)
    .sort(
      ([a, x], [b, y]) =>
        (x[order] ?? 0) - (y[order] ?? 0) || (a < b ? -1 : a > b ? 1 : 0),
    )
    .map(([id]) => id);
}

/** The numbers of a link at the objects that tell their links apart, from 1. */
export function numbersOf(doc: Doc, id: string) {
  const link = doc.model.connections[id];
  const spec = (block = "") => {
    const kind = doc.model.blocks[block]?.settings.kind;
    return kind && specOf(kind);
  };
  const number = (block: string, side: "exit" | "entrance") =>
    linksAt(doc, block, side).indexOf(id) + 1;
  if (!link) return { exit: null, entrance: null };
  const [from, to] = [spec(link.from), spec(link.to)];
  return {
    exit: from?.numberedOut ? number(link.from, "exit") : null,
    // All links after the first bring the same.
    entrance: to?.secondIn ? Math.min(2, number(link.to, "entrance")) : null,
  };
}

/** Whether a setting applies, given the others. */
export const isShown = ({ when }: SettingSpec, settings: Settings) => {
  return when.every(({ key, filled, values }) => {
    const other = settingOf(settings, key);
    const fits = values.length === 0 || values.includes(other as string);
    return filled === (other != null) && fits;
  });
};

export const titleOf = (doc: Doc, id: string): string => {
  if (id.includes("/")) {
    const { path, id: own } = findIn(doc, id);
    const around = path.map(
      ({ copy }, i) => viewOf(doc, path.slice(0, i)).model.blocks[copy]?.name,
    );
    return [...around, titleOf(viewOf(doc, path), own)].join(" › ");
  }
  const block = doc.model.blocks[id];
  if (block) return block.name;
  const link = doc.model.connections[id];
  const { attributes, entityTypes, functions } = doc.model;
  if (!link) {
    return (
      (entityTypes?.[id] ?? attributes?.[id] ?? functions?.[id])?.name ??
      stateName(doc.model, id) ??
      floorNameOf(doc, id) ??
      ""
    );
  }
  const end = (at: string) => doc.model.blocks[at]?.name ?? "?";
  return link.name || `${end(link.from)} → ${end(link.to)}`;
};
