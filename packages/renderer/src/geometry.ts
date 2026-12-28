// The line that a link follows. The same rules as crates/sim-compiler/src/geometry.rs,
// which measures it: both are tested with the same fixture.
import type {
  BlockLayout,
  BlockSpec,
  ConnectionLayout,
  FloorPlan,
  Footprint,
  Point,
} from "@jamlong/schema-types";
import { route } from "./route";

const CURVE_PIECES = 24;
const SAME = 0.05;

/** The size and nodes of an object on the floor, in metres. */
export interface Place {
  x: number;
  y: number;
  width: number;
  length: number;
  inNode: Point;
  outNode: Point;
  /** One node for each door of a subsystem. */
  ways?: Record<"in" | "out", { id: string; at: Point }[]>;
}

export const standardWidth = (f: Footprint) =>
  f.incoming + f.model + f.outgoing;

/** Where the tile or the model of an object goes, between its zones. */
export function modelArea(it: { place: Place; spec: BlockSpec }) {
  const { footprint } = it.spec;
  const { x, y, width, length } = it.place;
  const size = width / standardWidth(footprint);
  return {
    ...{ y, length, x: x + footprint.incoming * size },
    width: footprint.model * size,
  };
}

export function place(layout: BlockLayout, footprint: Footprint): Place {
  const { x, y } = layout;
  const width = layout.width ?? standardWidth(footprint);
  const length = layout.length ?? footprint.length;
  const node = (own: Point | null | undefined, across: number) => ({
    x: x + (own?.x ?? across),
    y: y + (own?.y ?? length / 2),
  });
  return {
    ...{ x, y, width, length },
    inNode: node(layout.inNode, 0),
    outNode: node(layout.outNode, width),
  };
}

export function line(
  from: Place,
  to: Place,
  { line: type = "straight", turns = [] }: ConnectionLayout,
  floor: FloorPlan = {},
): Point[] {
  if (type === "paths") {
    // Without a way it cannot run, and the engine says so.
    const ends = [from.outNode, to.inNode] as const;
    return route(floor, ...ends) ?? [...ends];
  }
  const stops = [from.outNode, ...turns, to.inNode];
  if (type === "straight") return stops;
  if (type === "curve") return curve(stops);
  return turns.length === 0 ? around(from, to) : corners(stops);
}

export const distance = (a: Point, b: Point) =>
  Math.hypot(b.x - a.x, b.y - a.y);

export function lengthOf(points: Point[]): number {
  let sum = 0;
  for (const [a, b] of pairs(points)) sum += distance(a, b);
  return sum;
}

export function* pairs<T>(list: T[]): Generator<[T, T]> {
  for (let i = 1; i < list.length; i++) {
    yield [list[i - 1] as T, list[i] as T];
  }
}

/** The place at a share of the length, and the direction there. */
export function along(points: Point[], share: number) {
  let left = lengthOf(points) * share;
  for (const [a, b] of pairs(points)) {
    const d = distance(a, b);
    if (left <= d && d > 0) {
      const [x, y] = [(b.x - a.x) / d, (b.y - a.y) / d];
      return { x: a.x + x * left, y: a.y + y * left, dx: x, dy: y };
    }
    left -= d;
  }
  const last = points.at(-1) ?? { x: 0, y: 0 };
  return { x: last.x, y: last.y, dx: 1, dy: 0 };
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const t = ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1);
  const at = Math.max(0, Math.min(1, t));
  return distance(p, { x: a.x + at * x, y: a.y + at * y });
}

export const distanceToLine = (p: Point, points: Point[]) =>
  Math.min(...[...pairs(points)].map(([a, b]) => distanceToSegment(p, a, b)));

/** Where a new turning point goes in the list: by the stretch nearest to it. */
export function turnIndex(p: Point, stops: Point[]): number {
  const all = [...pairs(stops)].map(([a, b]) => distanceToSegment(p, a, b));
  return all.indexOf(Math.min(...all));
}

function around(from: Place, to: Place): Point[] {
  const margin = 1.3;
  const [a, b] = [from.outNode, to.inNode];
  if (b.x - a.x >= 1) {
    if (Math.abs(a.y - b.y) < SAME) return [a, b];
    const x = (a.x + b.x) / 2;
    return [a, { x, y: a.y }, { x, y: b.y }, b];
  }
  const y =
    Math.abs(a.y - b.y) >= 6
      ? (a.y + b.y) / 2
      : Math.max(from.y + from.length, to.y + to.length) + 3;
  const [right, left] = [a.x + margin, b.x - margin];
  return [
    a,
    { x: right, y: a.y },
    { x: right, y },
    { x: left, y },
    { x: left, y: b.y },
    b,
  ];
}

function corners(stops: Point[]): Point[] {
  const same = (p: Point, q: Point) =>
    Math.abs(p.x - q.x) < SAME && Math.abs(p.y - q.y) < SAME;
  const points = stops.slice(0, 1);
  let left = stops.length - 1;
  for (const [p, q] of pairs(stops)) {
    left--;
    const corner = left === 0 ? { x: p.x, y: q.y } : { x: q.x, y: p.y };
    if (!same(corner, p) && !same(corner, q)) points.push(corner);
    points.push(q);
  }
  return points;
}

function curve(stops: Point[]): Point[] {
  const at = (i: number) => stops[i] as Point;
  const last = stops.length - 1;
  const level = (p: Point, q: Point) => ({
    x: 1.5 * Math.max(Math.abs(q.x - p.x), 2),
    y: 0,
  });
  const direction = (i: number) => {
    if (i === 0) return level(at(0), at(1));
    if (i === last) return level(at(last - 1), at(last));
    const [p, q] = [at(i - 1), at(i + 1)];
    return { x: (q.x - p.x) / 2, y: (q.y - p.y) / 2 };
  };
  const points = [at(0)];
  for (let i = 0; i < last; i++) {
    const [p, q, start, end] = [
      at(i),
      at(i + 1),
      direction(i),
      direction(i + 1),
    ];
    for (let piece = 1; piece <= CURVE_PIECES; piece++) {
      const t = piece / CURVE_PIECES;
      const u = 1 - t;
      const mix = (k: "x" | "y") =>
        (1 + 2 * t) * u * u * p[k] +
        t * u * u * start[k] +
        t * t * (3 - 2 * t) * q[k] -
        t * t * u * end[k];
      points.push({ x: mix("x"), y: mix("y") });
    }
  }
  return points;
}
