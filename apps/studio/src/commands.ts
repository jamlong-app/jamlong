// Everything a user can do to the model, from any menu, key or panel.

import {
  type Doc,
  linkLength,
  placeOf,
  specOf,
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
import type { Point, Settings } from "@jamlong/schema-types";
import { edit, get, prefer, set } from "./store";
import { text } from "./strings";

export const snap = (value: number) => Math.round(value * 2) / 2;

/** Random, so models can be merged and pasted without clashes. */
const newId = () =>
  [...crypto.getRandomValues(new Uint8Array(5))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

function freeName(doc: Doc, wanted: string) {
  const names = new Set(Object.values(doc.model.blocks).map((b) => b.name));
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
    model.blocks[id] = {
      name: freeName(doc, name),
      settings: { ...defaults, kind } as Settings,
    };
    layout.blocks[id] = place;
    const old = into ? model.connections[into] : undefined;
    if (from && hasIn) model.connections[newId()] = { from, to: id };
    if (old && hasIn && hasOut) {
      model.connections[newId()] = { from: id, to: old.to };
      old.to = id;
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
    model.connections[id] = { from, to };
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
        if (settings.kind === "service" && settings.pool === id)
          delete settings.pool;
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
  const { footprint, kind } = specOf(clip.block.settings.kind);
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
    // In another model the pool may not exist.
    const { settings } = model.blocks[id];
    if (kind === "service" && settings.kind === "service") {
      if (settings.pool && !model.blocks[settings.pool]) {
        model.blocks[id].settings = { ...settings, pool: null };
      }
    }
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
    if (it) [it.from, it.to] = [it.to, it.from];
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
  set({ selected: id, popup: null });
  requestAnimationFrame(() => {
    const field = document.getElementById(`setting-${setting}`);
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
