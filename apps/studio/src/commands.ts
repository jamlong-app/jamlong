// Everything a user can do to the model, from any menu, key or panel.

import {
  allFloors,
  allStates,
  BELT_SPEED,
  contains,
  copyLinked,
  type Doc,
  findState,
  floorItem,
  functionsFor,
  group,
  lineOf,
  linkLength,
  linksAt,
  logicOf,
  nodeOf,
  placeOf,
  references,
  STANDARD_ROOM,
  STANDARD_SPEED,
  settingOf,
  shownOf,
  specOf,
  standardUnits,
  titleOf,
  toDoc,
  toFloorData,
  ungroup,
  usesFunction,
  waysOf,
  whyNotGroup,
  withPools,
} from "@jamlong/document";
import type { Part } from "@jamlong/domain-packs";
import {
  along,
  distance,
  extent,
  fit,
  standardWidth,
  toFloor,
  turnIndex,
  zoomAt,
} from "@jamlong/renderer";
import type {
  Block,
  Connection,
  Dimension,
  ModelDocument,
  Point,
  Quantity,
  Settings,
  ValueSource,
} from "@jamlong/schema-types";
import { removeDrawn } from "./drawing";
import { isPart, partOf } from "./offers";
import { goTo } from "./scope";
import {
  type Clip,
  edit,
  editAll,
  endStep,
  get,
  openPath,
  prefer,
  set,
} from "./store";
import { text } from "./strings";

export const snap = (value: number) => Math.round(value * 2) / 2;

/**
 * Random, so models can be merged and pasted without clashes. It starts with a
 * letter, since JavaScript lists keys of only digits before all others.
 */
export const newId = () => {
  const [first = 0, ...others] = crypto.getRandomValues(new Uint8Array(5));
  return [0xa0 + (first % 0x60), ...others]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

/** The number after the last link at one side of an object. */
function nextOrder(doc: Doc, block: string, side: "exit" | "entrance") {
  const key = side === "exit" ? "exitOrder" : "entranceOrder";
  const last = linksAt(doc, block, side).at(-1);
  return last ? (doc.model.connections[last]?.[key] ?? 0) + 1 : 0;
}

/** The doors of a subsystem that a link uses. */
export interface Ways {
  fromWay?: string | null | undefined;
  toWay?: string | null | undefined;
}

/** A door that has no link yet, or the first one. Nothing for other objects. */
function freeWay(doc: Doc, id: string, side: "in" | "out") {
  const settings = doc.model.blocks[id]?.settings;
  if (settings?.kind !== "subsystem") return undefined;
  const ways = waysOf(doc, settings.of, side);
  const taken = Object.values(doc.model.connections).map((it) =>
    side === "in" ? it.to === id && it.toWay : it.from === id && it.fromWay,
  );
  return ways.find((way) => !taken.includes(way)) ?? ways[0];
}

/** A link that comes after the others at both ends. */
const newLink = (
  doc: Doc,
  from: string,
  to: string,
  ways: Ways = {},
): Connection => {
  const exitOrder = nextOrder(doc, from, "exit");
  const entranceOrder = nextOrder(doc, to, "entrance");
  const fromWay = ways.fromWay ?? freeWay(doc, from, "out");
  const toWay = ways.toWay ?? freeWay(doc, to, "in");
  return {
    ...{ from, to },
    ...(fromWay && { fromWay }),
    ...(toWay && { toWay }),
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

/** Takes away what an object says about others, where `gone` says so. */
function forget(doc: Doc, settings: Settings, gone: (id: string) => boolean) {
  const isCopy = settings.kind === "subsystem";
  if (isCopy) settings.values ??= {};
  const values = (isCopy ? settings.values : settings) as unknown as Record<
    string,
    unknown
  >;
  // Without a value of its own, a copy has what is inside.
  const defaults = isCopy ? {} : specOf(settings.kind).defaults;
  const list = isCopy
    ? shownOf(doc, settings.of).map(({ id, spec }) => ({ ...spec, key: id }))
    : specOf(settings.kind).settings;
  for (const { key, type } of list) {
    const value = values[key];
    if (type.type === "value") {
      const source = value as ValueSource | null | undefined;
      if (source && "id" in source && gone(source.id)) {
        if (isCopy) delete values[key];
        else values[key] = defaults[key] ?? null;
      }
    } else if (naming.has(type.type) && typeof value === "string") {
      if (gone(value)) delete values[key];
    }
  }
}
const naming = new Set(["reference", "entityType", "attribute", "state"]);

/** The same for the objects on all floors. */
export function forgetAll(root: Doc, gone: (id: string) => boolean) {
  for (const { settings } of allFloors(root).flatMap(Object.values<Block>)) {
    forget(root, settings, gone);
  }
}

/** Takes away what names a part of a subsystem that is no longer there. */
function tidy(root: Doc) {
  const { subsystems = {} } = root.model;
  for (const part of Object.values(subsystems)) {
    for (const [id, shown] of Object.entries(part.settings ?? {})) {
      if (!part.blocks?.[shown.block]) delete part.settings?.[id];
    }
  }
  const floors = [
    [root.model, root.layout] as const,
    ...Object.entries(subsystems).map(
      ([of, part]) => [part, root.layout.subsystems?.[of]] as const,
    ),
  ];
  for (const [{ blocks = {}, connections = {} }, layout] of floors) {
    for (const { settings } of Object.values(blocks)) {
      if (settings.kind !== "subsystem") continue;
      const shown = subsystems[settings.of ?? ""]?.settings ?? {};
      for (const key of Object.keys(settings.values ?? {})) {
        if (!(key in shown)) delete settings.values?.[key];
      }
    }
    const isGone = (id: string, way: string | null | undefined) => {
      const settings = blocks[id]?.settings;
      return (
        way != null &&
        settings?.kind === "subsystem" &&
        !subsystems[settings.of ?? ""]?.blocks?.[way]
      );
    };
    for (const [id, link] of Object.entries(connections)) {
      if (isGone(link.from, link.fromWay) || isGone(link.to, link.toWay)) {
        delete connections[id];
        delete layout?.connections?.[id];
      }
    }
  }
}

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
  wanted: string,
  at: Point = centreOfView(),
  {
    from,
    way,
    into,
  }: {
    from?: string | undefined;
    way?: string | undefined;
    into?: string | undefined;
  } = {},
  step?: string,
) {
  // A subsystem of this model is "subsystem:" with its ID, and a part of a pack
  // is "pack:" with its own.
  const [what = "", known] = wanted.split(":");
  const part = what === "pack" ? partOf(known) : undefined;
  const kind = part ? "subsystem" : what;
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
    if (settings.kind === "subsystem") {
      settings.of = part
        ? bringPart(part, model, layout)
        : (known ?? newSubsystem(model, layout));
      settings.values = {};
    }
    for (const { key, kinds, empty } of references(settings)) {
      // With only one that fits, there is nothing to choose.
      const fits = Object.entries(doc.model.blocks).filter(([, it]) =>
        kinds.includes(it.settings.kind),
      );
      if (empty == null && fits.length === 1) {
        Object.assign(settings, { [key]: fits[0]?.[0] });
      }
    }
    if (settings.kind === "population") {
      settings.entityType = typeForAgents(doc, model);
    }
    // Others may have waited for the first one of its kind.
    const isFirst = Object.values(doc.model.blocks).every(
      (it) => it.settings.kind !== kind,
    );
    for (const other of isFirst ? Object.values(model.blocks) : []) {
      for (const { key, kinds, empty } of references(other.settings)) {
        if (empty != null || !kinds.includes(kind)) continue;
        if (settingOf(other.settings, key)) continue;
        Object.assign(other.settings, { [key]: id });
      }
    }
    const own = settings.kind === "subsystem" && settings.of;
    const title = model.subsystems?.[own || ""]?.name ?? name;
    model.blocks[id] = { name: freeName(doc, title), settings };
    layout.blocks[id] = place;
    const old = into ? model.connections[into] : undefined;
    if (from && hasIn) {
      const now = { model, layout } as Doc;
      model.connections[newId()] = newLink(now, from, id, { fromWay: way });
    }
    if (old && hasIn && hasOut) {
      const { entranceOrder, toWay } = old;
      const now = { model, layout } as Doc;
      const [enters, leaves] = [
        freeWay(now, id, "in"),
        freeWay(now, id, "out"),
      ];
      model.connections[newId()] = {
        ...{ from: id, to: old.to },
        ...(entranceOrder && { entranceOrder }),
        ...(leaves && { fromWay: leaves }),
        ...(toWay && { toWay }),
      };
      old.to = id;
      old.toWay = enters ?? null;
      if (!enters) delete old.toWay;
      delete old.entranceOrder;
      delete old.distance;
      const own = layout.connections[into as string];
      if (own) own.turns = [];
    }
  }, step);
  if (kind !== "subsystem") {
    const recent = [kind, ...preferences.recent.filter((k) => k !== kind)];
    prefer({ recent: recent.slice(0, 3) });
  }
  set({ selected: id, popup: null, notice: "" });
}

/** One with a door on each side, and nothing between them yet. */
function newSubsystem(model: Doc["model"], layout: Doc["layout"]) {
  const [of, wayIn, wayOut, link] = [newId(), newId(), newId(), newId()];
  const door = (kind: "wayIn" | "wayOut") => ({
    name: specOf(kind).name,
    settings: { ...specOf(kind).defaults, kind } as Settings,
  });
  model.subsystems ??= {};
  const name = freeName(get().doc, specOf("subsystem").name, model.subsystems);
  model.subsystems[of] = {
    name,
    blocks: { [wayIn]: door("wayIn"), [wayOut]: door("wayOut") },
    connections: { [link]: { from: wayIn, to: wayOut } },
  };
  layout.subsystems ??= {};
  layout.subsystems[of] = {
    blocks: { [wayIn]: { x: 0, y: 0 }, [wayOut]: { x: 20, y: 0 } },
    connections: {},
  };
  return of;
}

/**
 * Puts a part of a pack into the model, unless it is there already. One that
 * somebody changed stays as it is, and is another subsystem from then on.
 */
function bringPart(part: Part, model: Doc["model"], layout: Doc["layout"]) {
  const { doc, path } = get();
  const open = path.at(-1)?.of;
  const there = Object.keys(doc.model.subsystems ?? {}).find(
    (of) =>
      isPart(doc, of, part) &&
      // One that contains itself would never end.
      !(open && contains(doc, of, open)),
  );
  if (there) return there;
  model.subsystems ??= {};
  layout.subsystems ??= {};
  const of = part.id in model.subsystems ? newId() : part.id;
  model.subsystems[of] = structuredClone(part.subsystem);
  layout.subsystems[of] = structuredClone(part.places);
  return of;
}

/** Removes a subsystem that has no copies. */
export function removeSubsystem(of: string) {
  editAll((root) => {
    delete root.model.subsystems?.[of];
    delete root.layout.subsystems?.[of];
  });
}

/** The selected objects, without links. */
export const chosen = () => {
  const { doc, selected, also } = get();
  const all = selected ? [selected, ...also] : [];
  return all.filter((id) => id in doc.model.blocks);
};

/** Adds an object to the selection, or takes it out again. */
export function toggleChosen(id: string) {
  const all = chosen();
  const [selected = null, ...also] = all.includes(id)
    ? all.filter((it) => it !== id)
    : [...all, id];
  set({ selected, also, popup: null, notice: "" });
}

export function choose(ids: string[]) {
  const [selected = null, ...also] = ids;
  set({ selected, also, popup: null, notice: "" });
}

/** Puts the selected objects into a new subsystem, with a copy in their place. */
export function groupChosen() {
  const { doc } = get();
  const ids = chosen();
  if (ids.length === 0) return;
  const why = whyNotGroup(doc, ids);
  if (why) return set({ notice: text.subsystem.isUsed(...why), popup: null });
  const isDoor = (id: string) =>
    ["wayIn", "wayOut"].includes(doc.model.blocks[id]?.settings.kind ?? "");
  if (ids.some(isDoor)) {
    return set({ notice: text.subsystem.isDoor, popup: null });
  }
  const names = doc.model.subsystems ?? {};
  const name = freeName(doc, specOf("subsystem").name, names);
  const next = group(doc, ids, name, newId);
  edit((draft) => {
    Object.assign(draft, next.doc);
  });
  choose([next.copy]);
}

/** Puts the inside of a copy back on this floor. */
export function ungroupCopy(id: string) {
  const next = ungroup(get().doc, id, newId);
  if (!next) return;
  edit((draft) => {
    Object.assign(draft, next.doc);
  });
  choose(next.ids);
}

/** A second object below the first one, with the same links. */
export function duplicateLinked(id: string) {
  const { doc } = get();
  const next = copyLinked(doc, id, newId);
  edit((draft) => {
    Object.assign(draft, next);
  });
  const added = Object.keys(next.model.blocks).find(
    (it) => !(it in doc.model.blocks),
  );
  set({ selected: added ?? null });
}

/** Gives other copies of the same subsystem the links that this one has. */
export function linkLike(id: string) {
  const { blocks, connections } = get().doc.model;
  const of = (it: string) => {
    const settings = blocks[it]?.settings;
    return settings?.kind === "subsystem" ? settings.of : null;
  };
  const others = Object.keys(blocks).filter(
    (it) => it !== id && of(it) !== null && of(it) === of(id),
  );
  for (const link of Object.values(connections)) {
    for (const other of others) {
      const ends =
        link.to === id
          ? ([link.from, other] as const)
          : link.from === id
            ? ([other, link.to] as const)
            : null;
      const ways = { fromWay: link.fromWay, toWay: link.toWay };
      if (ends && !linkProblem(get().doc, ...ends, ways))
        addLink(...ends, ways);
    }
  }
}

export function openCopy(id: string) {
  const { doc, path } = get();
  const settings = doc.model.blocks[id]?.settings;
  if (settings?.kind !== "subsystem" || !settings.of) return;
  openPath([...path, { copy: id, of: settings.of }]);
  zoomToFit();
}

/** Goes out of the open subsystem, to the copy that was opened. */
export function goOut(to = get().path.length - 1) {
  const { path } = get();
  if (path.length === 0) return;
  openPath(path.slice(0, to), path[to]?.copy ?? null);
  zoomToFit();
}

/** Makes a block a copy of another subsystem. */
export function changeCopy(id: string, of: string) {
  edit(({ model }) => {
    const settings = model.blocks[id]?.settings;
    if (settings?.kind !== "subsystem") return;
    settings.of = of;
    settings.values = {};
    // Its doors are others now.
    for (const link of Object.values(model.connections)) {
      if (link.from === id) delete link.fromWay;
      if (link.to === id) delete link.toWay;
    }
  });
}

/** Lets copies of the open subsystem set this for themselves, or not. */
export function toggleShown(block: string, key: string, name: string) {
  const of = get().path.at(-1)?.of;
  if (!of) return;
  editAll((root) => {
    const part = root.model.subsystems?.[of];
    if (!part) return;
    part.settings ??= {};
    const old = Object.entries(part.settings).find(
      ([, it]) => it.block === block && it.key === key,
    );
    if (old) delete part.settings[old[0]];
    else part.settings[newId()] = { name, block, key };
    tidy(root as Doc);
  });
}

/** Adds an object to the right of another one, already linked. */
export function addNext(from: string, kind: string, way?: string) {
  const { doc } = get();
  const place = placeOf(doc, from);
  if (!place) return;
  const { footprint } = specOf(kind);
  const x = place.x + place.width + 4 + standardWidth(footprint) / 2;
  addObject(kind, { x, y: place.y + place.length / 2 }, { from, way });
}

/** Why two objects cannot be linked, or null. */
export function linkProblem(
  doc: Doc,
  from: string,
  to: string,
  ways: Ways = {},
): string | null {
  const [a, b] = [doc.model.blocks[from], doc.model.blocks[to]];
  if (!a || !b || from === to) return text.link.itself;
  const noDoor = (it: Settings, side: "in" | "out") =>
    it.kind === "subsystem" && waysOf(doc, it.of, side).length === 0;
  if (!specOf(a.settings.kind).hasOut || noDoor(a.settings, "out")) {
    return text.link.noWayOut(a.name);
  }
  if (!specOf(b.settings.kind).hasIn || noDoor(b.settings, "in")) {
    return text.link.noWayIn(b.name);
  }
  const { fromWay, toWay } = newLink(doc, from, to, ways);
  const twice = Object.values(doc.model.connections).some(
    (l) =>
      l.from === from &&
      l.to === to &&
      (l.fromWay ?? undefined) === (fromWay ?? undefined) &&
      (l.toWay ?? undefined) === (toWay ?? undefined),
  );
  return twice ? text.link.twice : null;
}

export function addLink(from: string, to: string, ways: Ways = {}) {
  const notice = linkProblem(get().doc, from, to, ways);
  if (notice) return set({ notice, linking: null });
  const id = newId();
  edit(({ model }) => {
    model.connections[id] = newLink(get().doc, from, to, ways);
  });
  set({ selected: id, linking: null, notice: "" });
}

/** The Fleets of the open floor, which can carry orders over its links. */
export const fleetsOf = ({ model }: Doc) =>
  Object.entries(model.blocks).filter(
    ([, { settings }]) => settings.kind === "fleet",
  );

/** Orders on a link move with the vehicles of a Fleet, or by themselves. */
export const moveBy = (link: string, fleet: string | null, step?: string) =>
  edit(({ model }) => {
    const it = model.connections[link];
    if (!it) return;
    leaveBelt(it);
    if (fleet) it.movedBy = fleet;
    else delete it.movedBy;
  }, step);

/** Makes a link a conveyor, which is slower than people walk. */
export const moveOnBelt = (link: string) =>
  edit(({ model }) => {
    const it = model.connections[link];
    if (!it || it.belt) return;
    delete it.movedBy;
    it.belt = { room: STANDARD_ROOM, whenBlocked: "closeUp" };
    it.speed ??= BELT_SPEED;
  });

function leaveBelt(it: Connection) {
  if (!it.belt) return;
  delete it.belt;
  const { value, unit } = it.speed ?? STANDARD_SPEED;
  if (value === BELT_SPEED.value && unit === BELT_SPEED.unit) delete it.speed;
}

/** Adds a Fleet beside a link, which it serves. */
export function addFleetFor(link: string) {
  const line = lineOf(get().doc, link) ?? [];
  const { x, y } = along(line, 0.5);
  const step = `fleet.${newId()}`;
  addObject("fleet", { x, y: y + 6 }, {}, step);
  const fleet = get().selected;
  if (fleet) moveBy(link, fleet, step);
  endStep();
  set({ selected: link });
}

export function remove(id = get().selected) {
  if (!id || removeDrawn(id)) return;
  const ids = id === get().selected ? [id, ...get().also] : [id];
  const step = `remove.${newId()}`;
  edit((doc) => {
    const { model, layout } = doc;
    const gone = Object.keys(model.connections).filter((key) => {
      const { from = "", to = "" } = model.connections[key] ?? {};
      return [key, from, to].some((it) => ids.includes(it));
    });
    for (const key of gone) {
      delete model.connections[key];
      delete layout.connections[key];
    }
    for (const it of ids) {
      delete model.blocks[it];
      delete layout.blocks[it];
    }
    for (const { settings } of Object.values(model.blocks)) {
      forget(doc as Doc, settings, (it) => ids.includes(it));
    }
    for (const link of Object.values(model.connections)) {
      if (link.movedBy && ids.includes(link.movedBy)) delete link.movedBy;
    }
  }, step);
  // Copies may name what was inside.
  editAll((root) => tidy(root as Doc), step);
  endStep();
  set({ selected: null, popup: null });
}

export function copy() {
  const { doc, selected } = get();
  const block = selected ? doc.model.blocks[selected] : undefined;
  const layout = selected ? doc.layout.blocks[selected] : undefined;
  if (!block || !layout) return false;
  const clip: Clip = { block, layout, from: get().opened };
  const { subsystems = {}, functions } = doc.model;
  const needed = Object.keys(subsystems).filter(
    (of) =>
      block.settings.kind === "subsystem" &&
      contains(doc, block.settings.of ?? "", of),
  );
  if (needed.length > 0) {
    const pick = <T>(all: Record<string, T> = {}) =>
      Object.fromEntries(
        Object.entries(all).filter(([k]) => needed.includes(k)),
      );
    clip.subsystems = pick(subsystems);
    clip.places = pick(doc.layout.subsystems);
  }
  if (functions) {
    const inside = Object.values(clip.subsystems ?? {}).flatMap((it) =>
      Object.values(it.blocks ?? {}),
    );
    const all = [block, ...inside].map((it) => it.logic);
    clip.functions = functionsFor(doc.model, all);
  }
  set({ clip });
  // Another window can paste it too. Without permission, it stays in this one.
  navigator.clipboard
    ?.writeText(JSON.stringify({ jamlong: 1, ...clip }))
    .catch(() => {});
  return true;
}

export const cut = () => copy() && remove();

/**
 * Brings the subsystems that an object needs into this model. One that is here
 * already is used, and a different one with the same ID gets another ID.
 */
function bring(clip: Clip, root: Doc): Clip {
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const { subsystems = {}, places = {} } = clip;
  const here = root.model.subsystems ?? {};
  // In the window that it came from, it may have changed since. That is still
  // the same subsystem, and the one in the model counts.
  const isOwn = clip === get().clip && clip.from === get().opened;
  const ids = new Map(
    Object.keys(subsystems).map((of) => {
      const isSame =
        isOwn ||
        !(of in here) ||
        (same(here[of], subsystems[of]) &&
          same(root.layout.subsystems?.[of], places[of]));
      return [of, isSame ? of : newId()];
    }),
  );
  const renamed = <T extends { settings: Settings }>(block: T): T =>
    block.settings.kind === "subsystem"
      ? {
          ...block,
          settings: {
            ...block.settings,
            of: ids.get(block.settings.of ?? "") ?? block.settings.of ?? null,
          },
        }
      : block;
  const next: Clip = { ...clip, block: renamed(clip.block) };
  next.subsystems = {};
  next.places = {};
  for (const [old, of] of ids) {
    const part = subsystems[old];
    if (!part || of in here) continue;
    const blocks = Object.entries(part.blocks ?? {}).map(([id, block]) => [
      id,
      renamed(block),
    ]);
    next.subsystems[of] = { ...part, blocks: Object.fromEntries(blocks) };
    next.places[of] = places[old] ?? {};
  }
  return next;
}

export function paste(at?: Point) {
  const { doc, root, path } = get();
  const old = get().clip;
  if (!old) return;
  const clip = bring(old, root);
  const { settings: pasted } = clip.block;
  const open = path.at(-1)?.of;
  if (pasted.kind === "subsystem" && open) {
    const all = { ...doc.model.subsystems, ...clip.subsystems };
    const later = { ...doc, model: { ...doc.model, subsystems: all } };
    if (contains(later, pasted.of ?? "", open)) {
      return set({ notice: text.subsystem.itself, popup: null });
    }
  }
  if (["wayIn", "wayOut"].includes(pasted.kind) && !open) {
    return set({ notice: text.subsystem.onlyInside, popup: null });
  }
  const id = newId();
  const { footprint } = specOf(clip.block.settings.kind);
  const [width, length] = [
    clip.layout.width ?? standardWidth(footprint),
    clip.layout.length ?? footprint.length,
  ];
  const want = at
    ? { x: at.x - width / 2, y: at.y - length / 2 }
    : { x: clip.layout.x, y: clip.layout.y + length + 4 };
  const place = freePlace(doc, want, width, length);
  edit((draft) => {
    const { model, layout } = draft;
    if (Object.keys(clip.subsystems ?? {}).length > 0) {
      model.subsystems = { ...model.subsystems, ...clip.subsystems };
      layout.subsystems = { ...layout.subsystems, ...clip.places };
    }
    // One with the same name is there already, and this model's own counts.
    const known = Object.values(model.functions ?? {}).map((it) => it.name);
    for (const it of Object.values(clip.functions ?? {})) {
      if (known.includes(it.name)) continue;
      model.functions = { ...model.functions, [newId()]: it };
    }
    model.blocks[id] = { ...clip.block, name: freeName(doc, clip.block.name) };
    layout.blocks[id] = { ...clip.layout, ...place, locked: false };
    // In another model, the objects that it names may not exist.
    const settings = structuredClone(clip.block.settings);
    if (clip.block.logic) {
      model.blocks[id].logic = withPools(clip.block.logic, (pool) =>
        model.blocks[pool] ? pool : null,
      );
    }
    const { parameters, attributes, entityTypes, functions } = model;
    const states = allStates(model as ModelDocument).map((it) => it.id);
    const all = {
      ...{ ...parameters, ...attributes, ...entityTypes, ...functions },
      ...Object.fromEntries(states.map((it) => [it, true])),
    };
    forget(draft as Doc, settings, (it) => !model.blocks[it] && !all[it]);
    model.blocks[id].settings = settings;
  });
  set({ selected: id, popup: null });
}

/** Takes over an object that was copied in another window. */
export function readClipboard(content: string) {
  try {
    const { jamlong, ...clip } = JSON.parse(content);
    const { block, layout } = clip;
    const known = jamlong === 1 && specOf(block.settings.kind);
    if (known && typeof layout.x === "number" && typeof layout.y === "number") {
      const { subsystems, places, functions } = clip;
      const own = get().clip;
      // What this window copied itself, it still knows better.
      const isOwn =
        own &&
        JSON.stringify([own.block, own.layout]) ===
          JSON.stringify([block, layout]);
      const parts = subsystems && places ? { subsystems, places } : {};
      const shared = functions ? { functions } : {};
      if (!isOwn) set({ clip: { block, layout, ...parts, ...shared } });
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
    edit(({ model, layout }) => {
      const { points, paths, areas } = layout.floor ?? {};
      const it =
        model.blocks[id] ??
        model.connections[id] ??
        (areas?.[id] || paths?.[id] || points?.[id]);
      if (it) it.name = clean;
    });
  }
};

const typeColors = ["#2b6cab", "#38804a", "#c8582b", "#1f7a76", "#e0ad1a"];

/** The only type of the model, or a new one if there is none. */
function typeForAgents(
  { model: { entityTypes = {} } }: Doc,
  to: ModelDocument,
) {
  const [first, second] = Object.keys(entityTypes);
  if (first) return second ? null : first;
  const id = newId();
  const name = text.details.newAgents;
  to.entityTypes = { [id]: { name, color: typeColors[0] as string } };
  return id;
}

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

/** Opens the editor for a new function. The model gets it with Apply. */
export const newFunction = () =>
  set({ popup: { type: "function", id: newId() } });

export const removeFunction = (id: string) =>
  editAll(({ model }) => {
    delete model.functions?.[id];
  });

/** How many objects, states and other functions use a function. */
export function usesOf(root: Doc, name: string): number {
  const blocks = allFloors(root).flatMap((it) => Object.values(it));
  const others = Object.values(root.model.functions ?? {});
  const states = allStates(root.model).filter(({ state }) => {
    const parts = logicOf(state).map(({ logic }) => logic);
    const formulas = (state.arrows ?? []).flatMap(({ test, when }) => [
      ...[test ?? "", when.kind === "chance" ? when.hourly : ""],
    ]);
    const asked = formulas.map((it) => ({ script: it }));
    return [...parts, ...asked].some((logic) => usesFunction(logic, name));
  });
  return (
    states.length +
    [...blocks, ...others.filter((it) => it.name !== name)].filter((it) =>
      usesFunction(it.logic, name),
    ).length
  );
}

/** Removes a type or an attribute, and everything that asks for it. */
export function removeFromAll(id: string) {
  editAll((root) => {
    const { model, layout } = root;
    const states = Object.keys(model.entityTypes?.[id]?.states ?? {});
    delete model.entityTypes?.[id];
    delete model.attributes?.[id];
    for (const type of Object.values(model.entityTypes ?? {})) {
      delete type.values?.[id];
    }
    for (const it of states) delete layout.states?.[it];
    forgetAll(root as Doc, (it) => it === id || states.includes(it));
  });
}

/** One of whatever it measures. */
export const oneOf = (dimension: Dimension): Quantity => ({
  value: 1,
  unit: standardUnits[dimension],
});

/** Makes an attribute a number or a time. Values in the other unit start anew. */
export function changeMeasure(id: string, measures: Dimension) {
  editAll((root) => {
    const { model } = root;
    const attribute = model.attributes?.[id];
    if (!attribute || attribute.measures === measures) return;
    attribute.measures = measures;
    for (const type of Object.values(model.entityTypes ?? {})) {
      delete type.values?.[id];
    }
    const all = allFloors(root as Doc).flatMap((it) => Object.values(it));
    for (const { settings } of all) {
      const isCopy = settings.kind === "subsystem";
      const values = (isCopy ? (settings.values ?? {}) : settings) as Record<
        string,
        unknown
      >;
      const list = isCopy
        ? shownOf(root as Doc, settings.of).map((it) => ({
            ...it.spec,
            key: it.id,
          }))
        : specOf(settings.kind).settings;
      for (const { key, type } of list) {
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

export const move = (ids: string[], dx: number, dy: number, step: string) =>
  edit(({ layout }) => {
    for (const id of ids) {
      const it = layout.blocks[id];
      if (!it || it.locked) continue;
      it.x += dx;
      it.y += dy;
    }
  }, step);

export function addTurn(id: string, at: Point, step?: string): number {
  const { doc } = get();
  const link = doc.model.connections[id];
  const from = link && nodeOf(doc, link.from, "out", link.fromWay);
  const to = link && nodeOf(doc, link.to, "in", link.toWay);
  if (!from || !to) return -1;
  const turns = doc.layout.connections[id]?.turns ?? [];
  const index = turnIndex(at, [from, ...turns, to]);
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
      delete rest.fromWay;
      delete rest.toWay;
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
export function openProperty(full: string, setting = "name", line?: number) {
  // A message can be about something inside a subsystem.
  const id = full.includes("/") ? goTo(full) : full;
  if (setting === "logic" && id in get().doc.model.blocks) {
    return set({ selected: id, popup: { type: "logic", id, line } });
  }
  if (id in (get().root.model.functions ?? {})) {
    return set({ popup: { type: "function", id, line } });
  }
  const found = findState(get().root.model, id);
  if (found) {
    const { of } = found;
    if (/^(enter|leave|.*\.steps)$/.test(setting)) {
      return set({ popup: { type: "part", of, id, setting, line } });
    }
    const [, at] = /^arrows\.(\d+)/.exec(setting) ?? [];
    const arrow = at === undefined ? undefined : Number(at);
    return set({ popup: { type: "states", of, state: id, arrow } });
  }
  if (setting === "start" && id in (get().root.model.entityTypes ?? {})) {
    return set({ popup: { type: "states", of: id } });
  }
  const { panels, folded } = get().preferences;
  prefer({
    panels: { ...panels, details: true },
    folded: folded.filter((name) => !name.startsWith("section.")),
  });
  // Types and attributes are in Details while nothing is selected.
  const { blocks, connections } = get().doc.model;
  const isOnFloor =
    id in blocks || id in connections || floorItem(get().doc, id) !== null;
  const name = isOnFloor ? setting : `${id}-${setting}`;
  // They are in Details of the whole model.
  if (!isOnFloor && get().path.length > 0) openPath([]);
  set({ selected: isOnFloor ? id : null, popup: null });
  requestAnimationFrame(() => {
    const field = document.getElementById(`setting-${name}`);
    field?.focus();
    if (field instanceof HTMLInputElement) field.select();
  });
}

/** Puts another model in place of this one, as a change that can be undone. */
export function openAsEdit(doc: Doc) {
  if (get().path.length > 0) openPath([]);
  edit((draft) => {
    // Without subsystems, those of the old model have to go.
    delete draft.model.subsystems;
    delete draft.layout.subsystems;
    delete draft.layout.floor;
    delete draft.experiments;
    delete draft.tests;
    delete draft.assets;
    Object.assign(draft, doc);
  });
  const { selected } = get();
  if (selected && !titleOf(doc, selected)) set({ selected: null });
}

export function openDoc(doc: Doc) {
  const { model, layout, experiments, tests, assets } = doc;
  const root = toDoc(model, layout, experiments, tests, assets);
  set({
    opened: get().opened + 1,
    ...{
      ...{ root, path: [], doc: root, also: [] },
      past: [],
      future: [],
      editing: null,
    },
    ...{ selected: null, popup: null, linking: null, notice: "" },
    tool: null,
  });
  zoomToFit();
}
