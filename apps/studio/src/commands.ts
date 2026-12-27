// Everything a user can do to the model, from any menu, key or panel.

import {
  type Doc,
  linkLength,
  linksAt,
  placeOf,
  specOf,
  standardUnits,
  titleOf,
  toDoc,
  toFloorData,
} from "@jamlong/document";
import {
  distance,
  extent,
  fit,
  standardWidth,
  toFloor,
  turnIndex,
  zoomAt,
} from "@jamlong/renderer";
import type {
  Connection,
  Dimension,
  Point,
  Quantity,
  Settings,
  ValueSource,
} from "@jamlong/schema-types";
import { edit, get, prefer, set } from "./store";
import { text } from "./strings";

export const snap = (value: number) => Math.round(value * 2) / 2;

/** Random, so models can be merged and pasted without clashes. */
const newId = () =>
  [...crypto.getRandomValues(new Uint8Array(5))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

/** The number after the last link at one side of an object. */
function nextOrder(doc: Doc, block: string, side: "exit" | "entrance") {
  const key = side === "exit" ? "exitOrder" : "entranceOrder";
  const last = linksAt(doc, block, side).at(-1);
  return last ? (doc.model.connections[last]?.[key] ?? 0) + 1 : 0;
}

/** A link that comes after the others at both ends. */
const newLink = (doc: Doc, from: string, to: string): Connection => {
  const exitOrder = nextOrder(doc, from, "exit");
  const entranceOrder = nextOrder(doc, to, "entrance");
  return {
    ...{ from, to },
    ...(exitOrder > 0 && { exitOrder }),
    ...(entranceOrder > 0 && { entranceOrder }),
  };
};

/** Gives a link another number, from 1, and moves the others up or down. */
export function renumber(id: string, side: "exit" | "entrance", to: number) {
  const { doc } = get();
  const link = doc.model.connections[id];
  if (!link) return;
  const at = side === "exit" ? link.from : link.to;
  const key = side === "exit" ? "exitOrder" : "entranceOrder";
  const list = linksAt(doc, at, side).filter((it) => it !== id);
  list.splice(to - 1, 0, id);
  edit(({ model }) => {
    for (const [i, it] of list.entries()) {
      const other = model.connections[it];
      if (other) other[key] = i;
    }
  });
}

/** Settings of an object that name another one. */
const references = (settings: Settings) =>
  specOf(settings.kind).settings.flatMap(({ key, type }) =>
    type.type === "reference" ? [{ key, ...type }] : [],
  );
/** Takes away what an object says about others, where `gone` says so. */
function forget(settings: Settings, gone: (id: string) => boolean) {
  const values = settings as unknown as Record<string, unknown>;
  const { settings: list, defaults } = specOf(settings.kind);
  for (const { key, type } of list) {
    const value = values[key];
    if (type.type === "value") {
      const source = value as ValueSource | null | undefined;
      if (source && "id" in source && gone(source.id)) {
        values[key] = defaults[key] ?? null;
      }
    } else if (naming.has(type.type) && typeof value === "string") {
      if (gone(value)) delete values[key];
    }
  }
}
const naming = new Set(["reference", "entityType", "attribute"]);

function freeName(
  doc: Doc,
  wanted: string,
  among: Record<string, { name: string }> = doc.model.blocks,
) {
  const names = new Set(Object.values(among).map((it) => it.name));
  let name = wanted;
  for (let i = 2; names.has(name); i++) name = `${wanted} ${i}`;
  return name;
}

/** The nearest place where a new object covers nothing. */
function freePlace(
  doc: Doc,
  want: Point,
  width: number,
  length: number,
): Point {
  const taken = Object.keys(doc.model.blocks).flatMap(
    (id) => placeOf(doc, id) ?? [],
  );
  const free = ({ x, y }: Point) =>
    taken.every(
      (p) =>
        x >= p.x + p.width + 1 ||
        x + width + 1 <= p.x ||
        y >= p.y + p.length + 2 ||
        y + length + 2 <= p.y,
    );
  const start = { x: snap(want.x), y: snap(want.y) };
  for (let ring = 0; ring < 60; ring++) {
    for (const [dx, dy] of [
      [0, 1],
      [0, -1],
      [1, 0],
      [1, 1],
      [1, -1],
      [-1, 0],
    ]) {
      const at = {
        x: start.x + (dx ?? 0) * ring * 2,
        y: start.y + (dy ?? 0) * ring * 2,
      };
      if (free(at)) return at;
    }
  }
  return start;
}

export const centreOfView = () => {
  const { view, size } = get();
  return toFloor(view, { x: size.width / 2, y: size.height / 2 });
};

/**
 * Adds an object with its middle at `at`, and links it: after `from`, or into
 * the link `into`.
 */
export function addObject(
  kind: string,
  at: Point = centreOfView(),
  { from, into }: { from?: string | undefined; into?: string | undefined } = {},
) {
  const { footprint, defaults, name, hasIn, hasOut } = specOf(kind);
  const id = newId();
  const { doc, preferences } = get();
  const width = standardWidth(footprint);
  const place = freePlace(
    doc,
    { x: at.x - width / 2, y: at.y - footprint.length / 2 },
    ...([width, footprint.length] as const),
  );
  edit(({ model, layout }) => {
    const settings = { ...defaults, kind } as Settings;
    for (const { key, kinds, empty } of references(settings)) {
      // With only one that fits, there is nothing to choose.
      const fits = Object.entries(doc.model.blocks).filter(([, it]) =>
        kinds.includes(it.settings.kind),
      );
      if (empty == null && fits.length === 1) {
        Object.assign(settings, { [key]: fits[0]?.[0] });
      }
    }
    model.blocks[id] = { name: freeName(doc, name), settings };
    layout.blocks[id] = place;
    const old = into ? model.connections[into] : undefined;
    if (from && hasIn) model.connections[newId()] = newLink(doc, from, id);
    if (old && hasIn && hasOut) {
      const { entranceOrder } = old;
      model.connections[newId()] = {
        ...{ from: id, to: old.to },
        ...(entranceOrder && { entranceOrder }),
      };
      old.to = id;
      delete old.entranceOrder;
      delete old.distance;
      const own = layout.connections[into as string];
      if (own) own.turns = [];
    }
  });
  const recent = [kind, ...preferences.recent.filter((k) => k !== kind)];
  prefer({ recent: recent.slice(0, 3) });
  set({ selected: id, popup: null, notice: "" });
}

/** Adds an object to the right of another one, already linked. */
export function addNext(from: string, kind: string) {
  const { doc } = get();
  const place = placeOf(doc, from);
  if (!place) return;
  const { footprint } = specOf(kind);
  const x = place.x + place.width + 4 + standardWidth(footprint) / 2;
  addObject(kind, { x, y: place.y + place.length / 2 }, { from });
}

/** Why two objects cannot be linked, or null. */
export function linkProblem(doc: Doc, from: string, to: string): string | null {
  const [a, b] = [doc.model.blocks[from], doc.model.blocks[to]];
  if (!a || !b || from === to) return text.link.itself;
  if (!specOf(a.settings.kind).hasOut) return text.link.noWayOut(a.name);
  if (!specOf(b.settings.kind).hasIn) return text.link.noWayIn(b.name);
  const twice = Object.values(doc.model.connections).some(
    (l) => l.from === from && l.to === to,
  );
  return twice ? text.link.twice : null;
}

export function addLink(from: string, to: string) {
  const notice = linkProblem(get().doc, from, to);
  if (notice) return set({ notice, linking: null });
  const id = newId();
  edit(({ model }) => {
    model.connections[id] = newLink(get().doc, from, to);
  });
  set({ selected: id, linking: null, notice: "" });
}

export function remove(id = get().selected) {
  if (!id) return;
  edit(({ model, layout }) => {
    const gone = Object.keys(model.connections).filter((key) => {
      const link = model.connections[key];
      return key === id || link?.from === id || link?.to === id;
    });
    for (const key of gone) {
      delete model.connections[key];
      delete layout.connections[key];
    }
    if (model.blocks[id]) {
      delete model.blocks[id];
      delete layout.blocks[id];
      for (const { settings } of Object.values(model.blocks)) {
        forget(settings, (it) => it === id);
      }
    }
  });
  set({ selected: null, popup: null });
}

export function copy() {
  const { doc, selected } = get();
  const block = selected ? doc.model.blocks[selected] : undefined;
  const layout = selected ? doc.layout.blocks[selected] : undefined;
  if (!block || !layout) return false;
  const clip = { block, layout };
  set({ clip });
  // Another window can paste it too. Without permission, it stays in this one.
  navigator.clipboard
    ?.writeText(JSON.stringify({ jamlong: 1, ...clip }))
    .catch(() => {});
  return true;
}

export const cut = () => copy() && remove();

export function paste(at?: Point) {
  const { clip, doc } = get();
  if (!clip) return;
  const id = newId();
  const { footprint } = specOf(clip.block.settings.kind);
  const [width, length] = [
    clip.layout.width ?? standardWidth(footprint),
    clip.layout.length ?? footprint.length,
  ];
  const want = at
    ? { x: at.x - width / 2, y: at.y - length / 2 }
    : { x: clip.layout.x, y: clip.layout.y + length + 2 };
  const place = freePlace(doc, want, width, length);
  edit(({ model, layout }) => {
    model.blocks[id] = { ...clip.block, name: freeName(doc, clip.block.name) };
    layout.blocks[id] = { ...clip.layout, ...place, locked: false };
    // In another model, the objects that it names may not exist.
    const settings = { ...clip.block.settings };
    const { parameters, attributes, entityTypes } = model;
    const all = { ...parameters, ...attributes, ...entityTypes };
    forget(settings, (it) => !model.blocks[it] && !all[it]);
    model.blocks[id].settings = settings;
  });
  set({ selected: id, popup: null });
}

/** Takes over an object that was copied in another window. */
export function readClipboard(content: string) {
  try {
    const { jamlong, block, layout } = JSON.parse(content);
    const known = jamlong === 1 && specOf(block.settings.kind);
    if (known && typeof layout.x === "number" && typeof layout.y === "number") {
      set({ clip: { block, layout } });
    }
  } catch {
    // Other text on the clipboard is not for us.
  }
}

export function duplicate() {
  const { clip } = get();
  if (copy()) paste();
  set({ clip });
}

export const rename = (id: string, name: string) => {
  const clean = name.trim();
  if (clean) {
    edit(({ model }) => {
      const it = model.blocks[id] ?? model.connections[id];
      if (it) it.name = clean;
    });
  }
};

const typeColors = ["#2b6cab", "#38804a", "#c8582b", "#1f7a76", "#e0ad1a"];

/** Adds a type of orders, or something to know about each order. */
export function addType() {
  edit(({ model }) => {
    model.entityTypes ??= {};
    const all = model.entityTypes;
    const color = typeColors[Object.keys(all).length % typeColors.length];
    const name = freeName(get().doc, text.details.newType, all);
    all[newId()] = { name, color: color as string };
  });
}

export function addAttribute() {
  edit(({ model }) => {
    model.attributes ??= {};
    const all = model.attributes;
    const name = freeName(get().doc, text.details.newAttribute, all);
    all[newId()] = { name, measures: "number" };
  });
}

/** Removes a type or an attribute, and everything that asks for it. */
export function removeFromAll(id: string) {
  edit(({ model }) => {
    delete model.entityTypes?.[id];
    delete model.attributes?.[id];
    for (const type of Object.values(model.entityTypes ?? {})) {
      delete type.values?.[id];
    }
    for (const { settings } of Object.values(model.blocks)) {
      forget(settings, (it) => it === id);
    }
  });
}

/** One of whatever it measures. */
export const oneOf = (dimension: Dimension): Quantity => ({
  value: 1,
  unit: standardUnits[dimension],
});

/** Makes an attribute a number or a time. Values in the other unit start anew. */
export function changeMeasure(id: string, measures: Dimension) {
  edit(({ model }) => {
    const attribute = model.attributes?.[id];
    if (!attribute || attribute.measures === measures) return;
    attribute.measures = measures;
    for (const type of Object.values(model.entityTypes ?? {})) {
      delete type.values?.[id];
    }
    for (const { settings } of Object.values(model.blocks)) {
      const values = settings as unknown as Record<string, unknown>;
      for (const { key, type } of specOf(settings.kind).settings) {
        const source = values[key] as ValueSource | null | undefined;
        if (type.type === "value" && source?.from === "attribute") {
          if (source.id === id) values[key] = fromAttribute(id, measures);
        } else if (type.type === "attributeValue") {
          if (values[type.attribute] === id) values[key] = oneOf(measures);
        }
      }
    }
  });
}

/** A time that follows from an attribute. A number needs a time for each. */
export const fromAttribute = (
  id: string,
  measures: Dimension | undefined,
  each = oneOf("time"),
): ValueSource => ({
  ...{ from: "attribute", id },
  ...(measures === "number" && { each }),
});

/** Changes how an object lies on the floor. */
export function changeLayout(
  id: string,
  change: (layout: Doc["layout"]["blocks"][string], doc: Doc) => void,
  step?: string,
) {
  edit(({ layout }) => {
    const it = layout.blocks[id];
    if (it) change(it, get().doc);
  }, step);
}

export function changeLinkLayout(
  id: string,
  change: (layout: Doc["layout"]["connections"][string]) => void,
  step?: string,
) {
  edit(({ layout }) => {
    layout.connections[id] ??= {};
    change(layout.connections[id]);
  }, step);
}

export const move = (id: string, dx: number, dy: number, step: string) =>
  changeLayout(
    id,
    (it) => {
      if (it.locked) return;
      it.x += dx;
      it.y += dy;
    },
    step,
  );

export function addTurn(id: string, at: Point, step?: string): number {
  const { doc } = get();
  const link = doc.model.connections[id];
  const [from, to] = [
    link && placeOf(doc, link.from),
    link && placeOf(doc, link.to),
  ];
  if (!from || !to) return -1;
  const turns = doc.layout.connections[id]?.turns ?? [];
  const index = turnIndex(at, [from.outNode, ...turns, to.inNode]);
  changeLinkLayout(
    id,
    (it) => {
      it.turns = turns.toSpliced(index, 0, { x: snap(at.x), y: snap(at.y) });
    },
    step,
  );
  return index;
}

export const removeTurn = (id: string, index: number) =>
  changeLinkLayout(id, (it) => {
    it.turns = it.turns?.toSpliced(index, 1) ?? [];
  });

/** The turning point within reach of a place, or -1. */
export function turnNear(id: string, at: Point): number {
  const { doc, view } = get();
  const turns = doc.layout.connections[id]?.turns ?? [];
  return turns.findIndex((t) => distance(t, at) < 12 / view.zoom);
}

export function reverse(id: string) {
  const { doc } = get();
  const link = doc.model.connections[id];
  if (!link) return;
  const notice = linkProblem(doc, link.to, link.from);
  if (notice) return set({ notice, popup: null });
  edit(({ model, layout }) => {
    const it = model.connections[id];
    if (it) {
      const { exitOrder: _, entranceOrder: __, ...rest } = it;
      const { from, to } = it;
      model.connections[id] = { ...rest, ...newLink(doc, to, from) };
    }
    layout.connections[id]?.turns?.reverse();
  });
}

/** Changes from the drawn to a typed distance and back. */
export const setTyped = (id: string, typed: boolean) => {
  const length = linkLength(get().doc, id);
  const value = Math.round(length.value * 10) / 10;
  edit(({ model }) => {
    const link = model.connections[id];
    if (link) {
      link.distance = typed
        ? { mode: "typed", length: { ...length, value } }
        : { mode: "drawn" };
    }
  });
};

export function zoomToFit(only?: string) {
  const { doc, view, size } = get();
  const floor = toFloorData(doc, null, false, null);
  set({ view: fit(view, extent(floor, only), size), popup: null });
}

export function zoom(factor: number) {
  const { view, size } = get();
  set({
    view: zoomAt(view, factor, { x: size.width / 2, y: size.height / 2 }),
  });
}

export function look(change: { plan?: boolean; turn?: number }) {
  set(({ view }) => ({ view: { ...view, ...change } }));
  zoomToFit();
}

/** Opens Details at the name of an object or link. */
export function openProperty(id: string, setting = "name") {
  const { panels, folded } = get().preferences;
  prefer({
    panels: { ...panels, details: true },
    folded: folded.filter((name) => !name.startsWith("section.")),
  });
  // Types and attributes are in Details while nothing is selected.
  const { blocks, connections } = get().doc.model;
  const isOnFloor = id in blocks || id in connections;
  const name = isOnFloor ? setting : `${id}-${setting}`;
  set({ selected: isOnFloor ? id : null, popup: null });
  requestAnimationFrame(() => {
    const field = document.getElementById(`setting-${name}`);
    field?.focus();
    if (field instanceof HTMLInputElement) field.select();
  });
}

/** Puts another model in place of this one, as a change that can be undone. */
export function openAsEdit(doc: Doc) {
  edit((draft) => {
    Object.assign(draft, doc);
  });
  const { selected } = get();
  if (selected && !titleOf(doc, selected)) set({ selected: null });
}

export function openDoc(doc: Doc) {
  set({
    opened: get().opened + 1,
    ...{
      doc: toDoc(doc.model, doc.layout),
      past: [],
      future: [],
      editing: null,
    },
    ...{ selected: null, popup: null, linking: null, notice: "" },
  });
  zoomToFit();
}
