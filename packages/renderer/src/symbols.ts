// Default models: the shape shows the group and the symbol shows the job. Both
// are drawn with a few strokes, so the floor and the panels share one source.
import type { Group, Point } from "@jamlong/schema-types";

export const groupColors: Record<Group, string> = {
  flow: "#3f474c",
  resources: "#a9572b",
};

/** Draws in a square from -1 to 1. */
export interface Pen {
  stroke(points: Point[], closed?: boolean): void;
  fill(points: Point[]): void;
}

export const strokeWidth = 0.22;
type Symbol = (pen: Pen) => void;
type Numbers = [number, number][];

const at = (list: Numbers) => list.map(([x, y]) => ({ x, y }));
const path = (pen: Pen, ...list: Numbers) => pen.stroke(at(list));
const box = (x: number, y: number, w: number, h: number) =>
  at([
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]);
const arc = (x: number, y: number, r: number, from = 0, to = 2, steps = 20) =>
  Array.from({ length: steps + (to - from < 2 ? 1 : 0) }, (_, i) => {
    const a = Math.PI * (from + ((to - from) * i) / steps);
    return { x: x + r * Math.cos(a), y: y + r * Math.sin(a) };
  });
const arrow = (pen: Pen, x0: number, x1: number) => {
  path(pen, [x0, 0], [x1, 0]);
  path(pen, [x1 - 0.31, -0.29], [x1, 0], [x1 - 0.31, 0.29]);
};
const person = (pen: Pen, x: number, y: number, s: number) => {
  pen.fill(arc(x, y - 0.45 * s, 0.32 * s));
  pen.fill(arc(x, y + 0.62 * s, 0.56 * s, 1, 2));
};

const symbols: Record<string, Symbol> = {
  source: (pen) => {
    path(pen, [-0.1, -0.75], [-0.85, -0.75], [-0.85, 0.75], [-0.1, 0.75]);
    arrow(pen, -0.4, 0.9);
  },
  sink: (pen) => {
    path(pen, [0.1, -0.75], [0.85, -0.75], [0.85, 0.75], [0.1, 0.75]);
    arrow(pen, -0.95, 0.4);
  },
  queue: (pen) => {
    for (const x of [-0.95, -0.35, 0.25]) pen.fill(box(x, -0.24, 0.44, 0.48));
    path(pen, [-0.95, 0.6], [0.95, 0.6]);
    path(pen, [-0.95, -0.6], [0.95, -0.6]);
  },
  service: (pen) => {
    pen.stroke(arc(0, 0, 0.52), true);
    for (let i = 0; i < 8; i++) {
      const [x, y] = [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)];
      path(pen, [0.6 * x, 0.6 * y], [0.9 * x, 0.9 * y]);
    }
    pen.fill(arc(0, 0, 0.16));
  },
  delay: (pen) => {
    path(pen, [-0.6, -0.85], [0.6, -0.85]);
    path(pen, [-0.6, 0.85], [0.6, 0.85]);
    path(pen, [-0.45, -0.85], [-0.45, -0.5], [0.45, 0.5], [0.45, 0.85]);
    path(pen, [0.45, -0.85], [0.45, -0.5], [-0.45, 0.5], [-0.45, 0.85]);
    pen.fill(
      at([
        [-0.4, 0.82],
        [0.4, 0.82],
        [0, 0.4],
      ]),
    );
  },
  resourcePool: (pen) => {
    person(pen, -0.55, -0.1, 0.8);
    person(pen, 0.55, -0.1, 0.8);
    person(pen, 0, 0.3, 0.9);
  },
};

export const drawSymbol = (name: string, pen: Pen) => symbols[name]?.(pen);

/** The outline of a tile in a square from 0 to 1. */
export const shapes: Record<Group, Point[]> = {
  flow: box(0, 0, 1, 1),
  resources: arc(0.5, 0.5, 0.5, 0, 2, 32),
};

export interface Tile {
  /** From the back left corner of the model, in metres. */
  x: number;
  y: number;
  width: number;
  length: number;
  /** Half the width of the symbol, and its place from the middle. */
  symbol: number;
  shift: number;
}

const tiles: Record<string, Tile> = {
  source: { x: 0.3, y: 0.3, width: 4.4, length: 2.4, symbol: 0.98, shift: 0 },
  sink: { x: 0.3, y: 0.3, width: 4.4, length: 2.4, symbol: 0.98, shift: 0 },
  queue: { x: 0, y: 0.35, width: 1.7, length: 2.3, symbol: 0.64, shift: 0 },
  service: {
    x: 0.15,
    y: 0.1,
    width: 3.7,
    length: 1.6,
    symbol: 0.66,
    shift: -1.15,
  },
  delay: {
    x: 0.08,
    y: 0.08,
    width: 2.84,
    length: 2.84,
    symbol: 0.88,
    shift: 0,
  },
  resourcePool: {
    x: 1.08,
    y: 0.08,
    width: 2.84,
    length: 2.84,
    symbol: 0.88,
    shift: 0,
  },
};

export const tileOf = (kind: string): Tile =>
  tiles[kind] ?? (tiles.delay as Tile);

const svgPath = (points: Point[], closed: boolean) =>
  `M${points.map((p) => `${+p.x.toFixed(3)} ${+p.y.toFixed(3)}`).join("L")}${closed ? "Z" : ""}`;

/** The tile as SVG paths, in metres, for small pictures in the panels. */
export function icon(kind: string, symbol: string, group: Group) {
  const tile = tileOf(kind);
  const strokes: string[] = [];
  const fills: string[] = [];
  const move = ({ x, y }: Point) => ({
    x: tile.x + tile.width / 2 + tile.shift + x * tile.symbol,
    y: tile.y + tile.length / 2 + y * tile.symbol,
  });
  drawSymbol(symbol, {
    stroke: (points, closed = false) =>
      strokes.push(svgPath(points.map(move), closed)),
    fill: (points) => fills.push(svgPath(points.map(move), true)),
  });
  const outline = shapes[group].map((p) => ({
    x: tile.x + p.x * tile.width,
    y: tile.y + p.y * tile.length,
  }));
  return {
    ...{ tile, strokes: strokes.join(""), fills: fills.join("") },
    outline: svgPath(outline, true),
    strokeWidth: strokeWidth * tile.symbol,
  };
}
