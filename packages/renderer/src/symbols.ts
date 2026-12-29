// Default models: the shape shows the group and the symbol shows the job. Both
// are drawn with a few strokes, so the floor and the panels share one source.
import type { Group, Point } from "@jamlong/schema-types";

export const groupColors: Record<Group, string> = {
  flow: "#3f474c",
  routing: "#7d4a78",
  grouping: "#1f7a76",
  resources: "#a9572b",
  timing: "#4b5a9c",
  storage: "#666c2c",
  agents: "#0f6b8f",
  subsystems: "#8f3d52",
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
export const arc = (
  x: number,
  y: number,
  r: number,
  from = 0,
  to = 2,
  steps = 20,
) =>
  Array.from({ length: steps + (to - from < 2 ? 1 : 0) }, (_, i) => {
    const a = Math.PI * (from + ((to - from) * i) / steps);
    return { x: x + r * Math.cos(a), y: y + r * Math.sin(a) };
  });
const arrow = (pen: Pen, x0: number, x1: number) => {
  path(pen, [x0, 0], [x1, 0]);
  path(pen, [x1 - 0.31, -0.29], [x1, 0], [x1 - 0.31, 0.29]);
};
/** An arrow in any direction. */
const pointer = (pen: Pen, x0: number, y0: number, x1: number, y1: number) => {
  const a = Math.atan2(y1 - y0, x1 - x0);
  const side = (turn: number): [number, number] => [
    x1 - 0.42 * Math.cos(a + turn),
    y1 - 0.42 * Math.sin(a + turn),
  ];
  path(pen, [x0, y0], [x1, y1]);
  path(pen, side(-0.75), [x1, y1], side(0.75));
};
const dots = (pen: Pen, r: number, ...all: number[]) => {
  for (const x of all) pen.fill(arc(x, 0, r));
};
const blocks = (pen: Pen, size: number, ...all: Numbers) => {
  for (const [x, y] of all) pen.fill(box(x, y, size, size));
};
const watch = (pen: Pen) => {
  pen.stroke(arc(-0.3, 0.12, 0.6), true);
  path(pen, [-0.3, -0.62], [-0.3, -0.85]);
  path(pen, [-0.55, -0.88], [-0.05, -0.88]);
  path(pen, [-0.3, 0.12], [-0.3, -0.18]);
};
const tray = (pen: Pen) =>
  path(pen, [-0.8, 0.15], [-0.8, 0.8], [0.8, 0.8], [0.8, 0.15]);
const shelf = (pen: Pen, x: number) => {
  pen.stroke(box(x, -0.8, 0.9, 1.6), true);
  path(pen, [x, 0], [x + 0.9, 0]);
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
  population: (pen) => {
    // Three who know each other.
    const all: Numbers = [
      [0, -0.62],
      [-0.68, 0.5],
      [0.68, 0.5],
    ];
    pen.stroke(at(all), true);
    for (const [x, y] of all) pen.fill(arc(x, y, 0.32));
  },
  resourcePool: (pen) => {
    person(pen, -0.55, -0.1, 0.8);
    person(pen, 0.55, -0.1, 0.8);
    person(pen, 0, 0.3, 0.9);
  },
  fleet: (pen) => {
    // A forklift from the side.
    pen.fill(box(-0.9, -0.05, 1.05, 0.55));
    path(pen, [-0.7, -0.05], [-0.6, -0.75], [0, -0.75], [0.1, -0.05]);
    path(pen, [0.4, -0.85], [0.4, 0.68], [0.95, 0.68]);
    for (const x of [-0.6, -0.1]) pen.fill(arc(x, 0.6, 0.23));
  },
  select: (pen) => {
    path(pen, [-0.95, 0], [-0.3, 0]);
    pointer(pen, -0.3, 0, 0.75, -0.65);
    pointer(pen, -0.3, 0, 0.75, 0.65);
  },
  hold: (pen) => {
    for (const x of [-0.55, 0.17]) pen.fill(box(x, -0.75, 0.38, 1.5));
  },
  gate: (pen) => {
    pen.fill(box(-0.85, -0.3, 0.34, 1.15));
    path(pen, [-0.68, -0.1], [0.8, -0.8]);
    path(pen, [-0.3, 0.75], [0.9, 0.75]);
  },
  exit: (pen) => {
    pointer(pen, -0.95, 0, 0.1, 0);
    dots(pen, 0.13, 0.42, 0.7, 0.95);
  },
  enter: (pen) => {
    dots(pen, 0.13, -0.98, -0.72, -0.45);
    pointer(pen, -0.15, 0, 0.9, 0);
  },
  batch: (pen) => {
    pen.stroke(box(-0.8, -0.8, 1.6, 1.6), true);
    const [a, b] = [-0.5, 0.08];
    blocks(pen, 0.42, [a, a], [b, a], [a, b], [b, b]);
  },
  unbatch: (pen) => {
    path(pen, [-0.1, -0.8], [-0.85, -0.8], [-0.85, 0.8], [-0.1, 0.8]);
    blocks(pen, 0.42, [-0.58, -0.21], [0.1, -0.75], [0.1, 0.33], [0.55, -0.21]);
  },
  split: (pen) => {
    pen.fill(box(-0.8, -0.8, 1, 1));
    const corner: Numbers = [
      [0.45, -0.3],
      [0.8, -0.3],
      [0.8, 0.8],
      [-0.3, 0.8],
      [-0.3, 0.45],
    ];
    path(pen, ...corner);
  },
  combine: (pen) => {
    blocks(pen, 0.46, [-0.95, -0.8], [-0.95, 0.34]);
    path(pen, [-0.35, -0.57], [0.05, -0.1]);
    path(pen, [-0.35, 0.57], [0.05, 0.1]);
    pen.fill(box(0.18, -0.4, 0.8, 0.8));
  },
  match: (pen) => {
    blocks(pen, 0.7, [-0.95, -0.35], [0.25, -0.35]);
    for (const y of [-0.72, 0.72]) path(pen, [-0.35, y], [0.35, y]);
  },
  assemble: (pen) => {
    pen.fill(box(-0.98, -0.35, 0.68, 0.7));
    path(pen, [-0.15, 0], [0.25, 0]);
    path(pen, [0.05, -0.2], [0.05, 0.2]);
    pen.fill(arc(0.68, 0, 0.36));
  },
  pickUp: (pen) => {
    tray(pen);
    pointer(pen, 0, 0.4, 0, -0.9);
  },
  dropOff: (pen) => {
    tray(pen);
    pointer(pen, 0, -0.9, 0, 0.4);
  },
  seize: (pen) => {
    person(pen, -0.45, 0, 1);
    path(pen, [0.3, 0], [0.9, 0]);
    path(pen, [0.6, -0.3], [0.6, 0.3]);
  },
  release: (pen) => {
    person(pen, -0.45, 0, 1);
    path(pen, [0.3, 0], [0.9, 0]);
  },
  startTimer: (pen) => {
    watch(pen);
    pen.fill(
      at([
        [0.5, -0.32],
        [1, 0.1],
        [0.5, 0.52],
      ]),
    );
  },
  stopTimer: (pen) => {
    watch(pen);
    pen.fill(box(0.5, -0.2, 0.46, 0.6));
  },
  subsystem: (pen) => {
    pen.stroke(box(-0.95, -0.8, 1.9, 1.6), true);
    blocks(pen, 0.5, [-0.65, -0.25], [0.15, -0.25]);
    path(pen, [-0.15, 0], [0.15, 0]);
  },
  wayIn: (pen) => {
    path(pen, [0.1, -0.85], [0.85, -0.85], [0.85, 0.85], [0.1, 0.85]);
    pointer(pen, -0.95, 0, 0.35, 0);
  },
  wayOut: (pen) => {
    path(pen, [-0.1, -0.85], [-0.85, -0.85], [-0.85, 0.85], [-0.1, 0.85]);
    pointer(pen, -0.35, 0, 0.95, 0);
  },
  schedule: (pen) => {
    path(pen, [-0.9, 0.8], [0.9, 0.8]);
    pen.fill(box(-0.85, 0.1, 0.44, 0.5));
    pen.fill(box(-0.22, -0.8, 0.44, 1.4));
    pen.fill(box(0.41, -0.3, 0.44, 0.9));
  },
  downtime: (pen) => {
    path(pen, [0, -0.85], [0.95, 0.8], [-0.95, 0.8], [0, -0.85]);
    path(pen, [0, -0.25], [0, 0.25]);
    pen.fill(arc(0, 0.53, 0.12));
  },
  storage: (pen) => {
    pen.stroke(box(-0.85, -0.8, 1.7, 1.6), true);
    path(pen, [-0.85, 0], [0.85, 0]);
    path(pen, [0, -0.8], [0, 0.8]);
    blocks(pen, 0.4, [-0.62, -0.5], [0.22, 0.3], [-0.62, 0.3]);
  },
  store: (pen) => {
    shelf(pen, 0.05);
    pointer(pen, -0.98, 0.4, -0.12, 0.4);
  },
  retrieve: (pen) => {
    shelf(pen, -0.95);
    pointer(pen, 0.12, 0.4, 0.98, 0.4);
  },
  zoneStart: (pen) => {
    path(pen, [0, -0.8], [-0.45, -0.8], [-0.45, 0.8], [0, 0.8]);
    path(pen, [-0.95, 0], [-0.7, 0]);
    dots(pen, 0.17, 0.15, 0.65);
  },
  zoneEnd: (pen) => {
    path(pen, [0, -0.8], [0.45, -0.8], [0.45, 0.8], [0, 0.8]);
    path(pen, [0.7, 0], [0.95, 0]);
    dots(pen, 0.17, -0.15, -0.65);
  },
};

export const drawSymbol = (name: string, pen: Pen) => symbols[name]?.(pen);

/** The outline of a tile in a square from 0 to 1. */
export const shapes: Record<Group, Point[]> = {
  flow: box(0, 0, 1, 1),
  routing: at([
    [0.5, 0],
    [1, 0.5],
    [0.5, 1],
    [0, 0.5],
  ]),
  grouping: at([
    [0.2, 0],
    [0.8, 0],
    [1, 0.5],
    [0.8, 1],
    [0.2, 1],
    [0, 0.5],
  ]),
  resources: arc(0.5, 0.5, 0.5, 0, 2, 32),
  subsystems: at([
    [0.06, 0],
    [0.94, 0],
    [1, 0.12],
    [1, 0.88],
    [0.94, 1],
    [0.06, 1],
    [0, 0.88],
    [0, 0.12],
  ]),
  // A house.
  storage: at([
    [0, 0.26],
    [0.5, 0],
    [1, 0.26],
    [1, 1],
    [0, 1],
  ]),
  // Round at the back.
  agents: [
    ...arc(0.5, 0.5, 0.5, 1, 2),
    ...at([
      [1, 1],
      [0, 1],
    ]),
  ],
  timing: at([
    [0, 0.08],
    [0.78, 0.08],
    [1, 0.5],
    [0.78, 0.92],
    [0, 0.92],
  ]),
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
  /** How far it is in front of the middle, below a roof. */
  below?: number;
}

const standard: Tile = {
  ...{ x: 0.08, y: 0.08, width: 2.84, length: 2.84 },
  ...{ symbol: 0.88, shift: 0 },
};
const diamond: Tile = { ...standard, symbol: 0.68 };
const house: Tile = { ...standard, symbol: 0.82, below: 0.28 };
const tag: Tile = { ...standard, shift: -0.22 };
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
  assemble: {
    x: 0.1,
    y: 0.1,
    width: 3.8,
    length: 1.6,
    symbol: 0.66,
    shift: -0.85,
  },
  resourcePool: { ...standard, x: 1.08 },
  fleet: { x: 0.08, y: 0.4, width: 2.2, length: 2.2, symbol: 0.7, shift: 0 },
  subsystem: { ...standard, width: 5.84 },
  population: {
    ...{ x: 0, y: 0, width: 2.2, length: 2.2 },
    ...{ symbol: 0.68, shift: 0, below: 0.06 },
  },
  storage: {
    ...{ x: 0, y: 0.35, width: 1.8, length: 2.3 },
    ...{ symbol: 0.58, shift: 0, below: 0.2 },
  },
  ...{ store: house, retrieve: house },
  ...{ select: diamond, hold: diamond, gate: diamond },
  ...{ exit: diamond, enter: diamond },
  ...{
    startTimer: tag,
    stopTimer: tag,
    schedule: tag,
    zoneStart: tag,
    zoneEnd: tag,
  },
};

export const tileOf = (kind: string): Tile => tiles[kind] ?? standard;

const svgPath = (points: Point[], closed: boolean) =>
  `M${points.map((p) => `${+p.x.toFixed(3)} ${+p.y.toFixed(3)}`).join("L")}${closed ? "Z" : ""}`;

/** The tile as SVG paths, in metres, for small pictures in the panels. */
export function icon(kind: string, symbol: string, group: Group) {
  const tile = tileOf(kind);
  const strokes: string[] = [];
  const fills: string[] = [];
  const move = ({ x, y }: Point) => ({
    x: tile.x + tile.width / 2 + tile.shift + x * tile.symbol,
    y: tile.y + tile.length / 2 + (tile.below ?? 0) + y * tile.symbol,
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
