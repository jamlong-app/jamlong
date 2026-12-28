// What is drawn on the floor itself: paths, areas, measurements and a picture.
import { distance, type FloorDrawing } from "@jamlong/renderer";
import type {
  Area,
  BlockLayout,
  ConnectionLayout,
  FloorPlan,
  MeasuredLine,
  Path,
  PathPoint,
  Point,
} from "@jamlong/schema-types";
import type { Doc } from "./document";

/** As in the schema. */
export const PATH_WIDTH = 2;

/** One thing on the floor, with its kind. */
export type FloorItem =
  | { is: "point"; it: PathPoint }
  | { is: "path"; it: Path }
  | { is: "area"; it: Area }
  | { is: "measure"; it: MeasuredLine };

/** Null for objects, links and everything else. */
export function floorItem(doc: Doc, id: string | null): FloorItem | null {
  const floor = doc.layout.floor;
  if (!floor || id === null) return null;
  const { points = {}, paths = {}, areas = {}, measures = {} } = floor;
  if (points[id]) return { is: "point", it: points[id] };
  if (paths[id]) return { is: "path", it: paths[id] };
  if (areas[id]) return { is: "area", it: areas[id] };
  if (measures[id]) return { is: "measure", it: measures[id] };
  return null;
}

/**
 * The layout without what is only for people to look at, so that marking an area
 * or choosing a colour does not make another scenario.
 */
export function countingLayout(layout: Doc["layout"]) {
  const { floor, subsystems, blocks, connections, states: _, ...rest } = layout;
  const places = (all: Record<string, BlockLayout> = {}) =>
    map(all, ({ x, y, width, length, inNode, outNode }) => ({
      ...{ x, y, width, length, inNode, outNode },
    }));
  const lines = (all: Record<string, ConnectionLayout> = {}) =>
    map(all, ({ line, turns }) => ({ line, turns }));
  const only = (it: FloorPlan | undefined) => {
    const { points = {}, paths = {} } = it ?? {};
    return Object.keys(paths).length > 0 ? { floor: { points, paths } } : {};
  };
  return {
    ...{ ...rest, ...only(floor) },
    ...{ blocks: places(blocks), connections: lines(connections) },
    ...(subsystems && {
      subsystems: map(subsystems, (it) => ({
        ...only(it.floor),
        ...{ blocks: places(it.blocks), connections: lines(it.connections) },
      })),
    }),
  };
}

const map = <T, U>(all: Record<string, T>, change: (it: T) => U) =>
  Object.fromEntries(Object.entries(all).map(([id, it]) => [id, change(it)]));

/** The IDs of everything on the floor that can be selected. */
export const floorIds = ({ layout }: Doc) => {
  const {
    areas = {},
    paths = {},
    points = {},
    measures = {},
  } = layout.floor ?? {};
  return [areas, paths, points, measures].flatMap((it) => Object.keys(it));
};

export const showMetres = (metres: number) =>
  `${Math.round(metres * 100) / 100} m`;

const names = { point: "Path point", path: "Path" };

export function floorNameOf(doc: Doc, id: string): string | null {
  const found = floorItem(doc, id);
  if (!found) return null;
  if (found.is === "measure") {
    return showMetres(distance(found.it.from, found.it.to));
  }
  if (found.is === "area") return found.it.name;
  return found.it.name || names[found.is];
}

/** Both ends of a path, or null if a point is gone. */
export function endsOf(floor: FloorPlan, path: Path): [Point, Point] | null {
  const [a, b] = [floor.points?.[path.from], floor.points?.[path.to]];
  return a && b ? [a, b] : null;
}

/** All of it as plain data for the renderer. */
export function drawnOn({ layout, assets }: Doc): FloorDrawing {
  const { floor = {} } = layout;
  const { points = {}, paths = {}, areas = {}, measures = {} } = floor;
  const { picture } = floor;
  const url = picture && assets?.[picture.file];
  return {
    points: Object.entries(points).map(([id, { x, y }]) => ({
      ...{ id, at: { x, y } },
    })),
    paths: Object.entries(paths).flatMap(([id, path]) => {
      const ends = endsOf(floor, path);
      const { oneWay = false, narrow = false, width } = path;
      return ends
        ? [{ id, ends, oneWay, narrow, width: width ?? PATH_WIDTH }]
        : [];
    }),
    areas: Object.entries(areas).map(([id, area]) => ({
      ...{ id, ...area, color: area.color ?? null },
    })),
    measures: Object.entries(measures).map(([id, it]) => ({ id, ...it })),
    picture: url
      ? { ...picture, url, strength: picture.strength ?? 0.5 }
      : null,
  };
}
