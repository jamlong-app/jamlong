// The tools that draw on the floor itself: paths, areas, measurements, and a
// plan of the building to trace.

import { type Doc, floorItem } from "@jamlong/document";
import { distance, hitDrawing, nearestOn } from "@jamlong/renderer";
import type {
  Area,
  FloorPicture,
  FloorPlan,
  MeasuredLine,
  Path,
  PathPoint,
  Point,
} from "@jamlong/schema-types";
import type { Draft } from "immer";
import { centreOfView, newId, snap } from "./commands";
import { pickPicture } from "./files";
import { edit, endStep, get, set, type Tool } from "./store";
import { text } from "./strings";
import { zoomToFit } from "./view";

/** Finer than the grid, because walls do not stand on it. */
const fine = (value: number) => Math.round(value * 20) / 20;
export const finePoint = ({ x, y }: Point) => ({ x: fine(x), y: fine(y) });

type Whole = {
  points: Record<string, PathPoint>;
  paths: Record<string, Path>;
  areas: Record<string, Area>;
  measures: Record<string, MeasuredLine>;
};

/** Changes what is drawn on the open floor. */
export function draw(
  change: (floor: Draft<FloorPlan & Whole>) => void,
  step?: string,
) {
  edit(({ layout }) => {
    layout.floor ??= {};
    const { floor } = layout;
    floor.points ??= {};
    floor.paths ??= {};
    floor.areas ??= {};
    floor.measures ??= {};
    change(floor as Draft<FloorPlan & Whole>);
  }, step);
}

export const startTool = (is: Tool["is"]) =>
  set(({ tool }) => ({
    tool: tool?.is === is ? null : { is },
    ...{ linking: null, notice: "", popup: null },
    ...{ selected: null },
  }));

export const endTool = () => set({ tool: null });

/** The next point of a path. On a path that is there, both meet. */
export function addPathPoint(at: Point) {
  const { doc, tool, view } = get();
  if (tool?.is !== "path") return;
  const { floor = {} } = doc.layout;
  const only = { measures: [], areas: [], picture: null };
  const points = Object.entries(floor.points ?? {}).map(([id, it]) => ({
    ...{ id, at: it },
  }));
  const paths = Object.entries(floor.paths ?? {}).flatMap(([id, path]) => {
    const [a, b] = [floor.points?.[path.from], floor.points?.[path.to]];
    const { width = 0, oneWay = false, narrow = false } = path;
    const ends = [a, b] as [Point, Point];
    return a && b ? [{ id, ends, width: width ?? 0, oneWay, narrow }] : [];
  });
  const under = hitDrawing({ ...only, points, paths }, at, view.zoom);
  const from = tool.from;
  if (under && under === from) return set({ tool: { is: "path" } });
  const id = under && floor.points?.[under] ? under : newId();
  draw((plan) => {
    const crossed = under ? plan.paths[under] : undefined;
    if (crossed) split(plan, under as string, id, at);
    else if (!plan.points[id]) {
      plan.points[id] = { x: snap(at.x), y: snap(at.y) };
    }
    const isThere = Object.values(plan.paths).some(
      (it) =>
        (it.from === from && it.to === id) ||
        (it.from === id && it.to === from),
    );
    if (from && plan.points[from] && !isThere) {
      plan.paths[newId()] = { from, to: id };
    }
  });
  set({ tool: { is: "path", from: id } });
}

/** Puts a point on a path, which becomes two. */
function split(
  plan: Draft<FloorPlan & Whole>,
  path: string,
  point: string,
  at: Point,
) {
  const old = plan.paths[path];
  const [a, b] = [plan.points[old?.from ?? ""], plan.points[old?.to ?? ""]];
  if (!old || !a || !b) return;
  const { at: on } = nearestOn(at, a, b);
  // On the grid if the path is, so that crossings are at round places.
  const round = { x: snap(on.x), y: snap(on.y) };
  const isOnPath = distance(nearestOn(round, a, b).at, round) < 0.001;
  plan.points[point] = isOnPath ? round : on;
  plan.paths[newId()] = { ...old, from: point };
  old.to = point;
}

export function splitPath(path: string, at: Point) {
  const id = newId();
  draw((plan) => split(plan, path, id, at));
  set({ selected: id });
}

/** An area or a measurement between two places. Too small ones are not meant. */
export function addBetween(is: "area" | "measure", a: Point, b: Point) {
  const id = newId();
  const least = 0.1;
  if (is === "measure") {
    if (distance(a, b) < least) return;
    draw((plan) => {
      plan.measures[id] = { from: finePoint(a), to: finePoint(b) };
    });
  } else {
    const [left, right] = [snap(Math.min(a.x, b.x)), snap(Math.max(a.x, b.x))];
    const [back, front] = [snap(Math.min(a.y, b.y)), snap(Math.max(a.y, b.y))];
    if (right - left < least || front - back < least) return;
    draw((plan) => {
      const taken = Object.values(plan.areas).map((it) => it.name);
      let n = Object.keys(plan.areas).length + 1;
      while (taken.includes(text.drawing.newArea(n))) n++;
      plan.areas[id] = {
        ...{ name: text.drawing.newArea(n), x: left, y: back },
        ...{ width: right - left, length: front - back },
      };
    });
  }
  set({ tool: null, selected: id });
}

/** For the keyboard: the tool does its work in the middle of the view. */
export function useToolHere() {
  const { tool } = get();
  const { x, y } = centreOfView();
  if (tool?.is === "path") addPathPoint({ x, y });
  else if (tool?.is === "area") {
    addBetween("area", { x: x - 5, y: y - 3 }, { x: x + 5, y: y + 3 });
  } else if (tool?.is === "measure") {
    addBetween("measure", { x: x - 5, y }, { x: x + 5, y });
  }
}

type Kinds = {
  point: PathPoint;
  path: Path;
  area: Area;
  measure: MeasuredLine;
};
const lists = {
  point: "points",
  path: "paths",
  area: "areas",
  measure: "measures",
} as const;

export function changeDrawn<K extends keyof Kinds>(
  is: K,
  id: string,
  change: (it: Kinds[K]) => void,
  step?: string,
) {
  draw((plan) => {
    const it = plan[lists[is]][id];
    if (it) change(it as Kinds[K]);
  }, step);
}

/** Puts something at a distance from where it was when a drag began. */
export function placeDrawn(id: string, before: FloorPlan, by: Point) {
  const snapped = { x: snap(by.x), y: snap(by.y) };
  const moved = (p: Point, to = snapped) => ({ x: p.x + to.x, y: p.y + to.y });
  draw((plan) => {
    const point = before.points?.[id];
    const path = before.paths?.[id];
    const area = before.areas?.[id];
    const line = before.measures?.[id];
    if (point) {
      const to = { x: snap(point.x + by.x), y: snap(point.y + by.y) };
      Object.assign(plan.points[id] ?? {}, to);
    } else if (path) {
      for (const end of [path.from, path.to]) {
        const old = before.points?.[end];
        if (old) Object.assign(plan.points[end] ?? {}, moved(old));
      }
    } else if (area) Object.assign(plan.areas[id] ?? {}, moved(area));
    else if (line) {
      const to = finePoint(by);
      plan.measures[id] = {
        ...{ from: moved(line.from, to), to: moved(line.to, to) },
      };
    }
  }, "drawing.move");
}

/** Deletes one. False if it is not something on the floor. */
export function removeDrawn(id: string): boolean {
  const found = floorItem(get().doc, id);
  if (!found) return false;
  draw((plan) => {
    delete plan[lists[found.is]][id];
    const ends = found.is === "path" ? [found.it.from, found.it.to] : [];
    const paths = Object.entries(plan.paths);
    if (found.is === "point") {
      for (const [key, path] of paths) {
        if (path.from !== id && path.to !== id) continue;
        delete plan.paths[key];
        ends.push(path.from === id ? path.to : path.from);
      }
    }
    // A point without any path is good for nothing.
    for (const end of ends) {
      const isUsed = Object.values(plan.paths).some(
        (it) => it.from === end || it.to === end,
      );
      if (!isUsed && !plan.points[end]?.name) delete plan.points[end];
    }
  });
  endStep();
  set({ selected: null, popup: null });
  return true;
}

export const turnAround = (id: string) =>
  changeDrawn("path", id, (it) => {
    [it.from, it.to] = [it.to, it.from];
  });

/* The plan of the building */

const PLAN_WIDTH = 40;

export async function choosePlan() {
  try {
    const found = await pickPicture();
    if (!found) return;
    const { url, ending, ratio } = found;
    const file = `plan-${newId()}.${ending}`;
    const old = get().doc.layout.floor?.picture;
    edit((doc) => {
      doc.assets = { ...doc.assets, [file]: url };
      doc.layout.floor ??= {};
      const { x = 0, y = 0, width = PLAN_WIDTH, strength = 0.5 } = old ?? {};
      doc.layout.floor.picture = {
        ...{ file, x, y, width, strength },
        length: width * ratio,
      };
    });
    dropUnused();
    set({ selected: null, notice: old ? "" : text.drawing.scaleFirst });
    zoomToFit();
  } catch (error) {
    set({ notice: (error as Error).message });
  }
}

export function changePlan(change: (it: FloorPicture) => void, step?: string) {
  edit(({ layout }) => {
    if (layout.floor?.picture) change(layout.floor.picture);
  }, step);
}

export function removePlan() {
  edit(({ layout }) => {
    delete layout.floor?.picture;
  });
  dropUnused();
}

/** A project without the files that nothing in it shows. */
export function withoutUnused(root: Doc): Doc {
  const floors = [root.layout, ...Object.values(root.layout.subsystems ?? {})];
  const used = floors.flatMap((it) => [
    it.floor?.picture?.file,
    ...Object.values(it.blocks ?? {}).map(
      ({ look }) => look?.from === "file" && look.file,
    ),
  ]);
  const { assets = {} } = root;
  const kept = Object.entries(assets).filter(([file]) => used.includes(file));
  if (kept.length === Object.keys(assets).length) return root;
  return { ...root, assets: Object.fromEntries(kept) };
}

/** Takes away files that nothing shows any more, as part of the last step. */
export function dropUnused() {
  const { root } = get();
  const next = withoutUnused(root);
  if (next === root) return;
  const { assets = {} } = next;
  set({ root: next, doc: { ...get().doc, assets } });
}

/** Makes a line on the plan as long as it is in the building. */
export function scalePlan([a, b]: [Point, Point], metres: number) {
  const drawn = distance(a, b);
  if (drawn <= 0 || metres <= 0) return;
  const by = metres / drawn;
  changePlan((it) => {
    // The start of the line stays where it is.
    const cm = (value: number) => Math.round(value * 100) / 100;
    it.x = cm(a.x + (it.x - a.x) * by);
    it.y = cm(a.y + (it.y - a.y) * by);
    it.width = cm(it.width * by);
    it.length = cm(it.length * by);
  });
  set({ tool: null });
  zoomToFit();
}
