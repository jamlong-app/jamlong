// Where the states of a type are in their diagram, and how the arrows between
// them run. In pixels, before the diagram is made larger or smaller.

import { around, inside, type States } from "@jamlong/document";
import type { Point } from "@jamlong/schema-types";

export interface Box extends Point {
  width: number;
  height: number;
}

export const STATE = { width: 160, height: 46 };
/** Between the border of a group and what is inside it. */
const PAD = { left: 40, top: 44, right: 22, bottom: 22 };
const GAP = { x: 130, y: 44 };
/** Between two arrows that join the same states. */
const LANE = 44;

/**
 * Where each state is. One with others inside has no place of its own. Those
 * without a place come below the others, from left to right as arrows lead.
 */
export function placesOf(
  states: States,
  saved: Record<string, Point> = {},
  first?: string | null,
): Record<string, Point> {
  const places: Record<string, Point> = {};
  let below = 0;
  const lost: string[] = [];
  for (const id of Object.keys(states)) {
    if (inside(states, id).length > 0) continue;
    const at = saved[id];
    if (at) {
      places[id] = { x: at.x, y: at.y };
      below = Math.max(below, at.y + STATE.height + GAP.y);
    } else lost.push(id);
  }
  if (lost.length === 0) return places;

  /** Puts all that is right inside `outer` at a corner. Returns the size. */
  const lay = (outer: string | null, corner: Point): Box => {
    const all = inside(states, outer).filter(
      (id) => lost.includes(id) || lost.some((it) => within(states, it, id)),
    );
    const start = outer === null ? first : states[outer]?.start;
    const box = { ...corner, width: 0, height: 0 };
    let { x } = corner;
    for (const column of columnsOf(states, all, start)) {
      let { y } = corner;
      let width = 0;
      for (const id of column) {
        let size = STATE;
        if (inside(states, id).length > 0) {
          const from = { x: x + PAD.left, y: y + PAD.top };
          const { width, height } = lay(id, from);
          size = {
            width: width + PAD.left + PAD.right,
            height: height + PAD.top + PAD.bottom,
          };
        } else places[id] = { x, y };
        width = Math.max(width, size.width);
        y += size.height + GAP.y;
      }
      box.height = Math.max(box.height, y - GAP.y - corner.y);
      x += width + GAP.x;
    }
    box.width = Math.max(0, x - GAP.x - corner.x);
    return box;
  };
  lay(null, { x: 0, y: below });
  return places;
}

const within = (states: States, id: string, outer: string) =>
  id === outer || around(states, id).includes(outer);

/** In the order in which arrows get to them, from the start. */
function columnsOf(
  states: States,
  all: string[],
  start: string | null | undefined,
): string[][] {
  const found = new Set<string>();
  const columns: string[][] = [];
  const holds = (id: string) => all.find((it) => within(states, id, it));
  const first = (start && holds(start)) || all[0];
  let next = first ? [first] : [];
  while (found.size < all.length) {
    if (next.length === 0) next = all.filter((it) => !found.has(it));
    columns.push(next);
    for (const id of next) found.add(id);
    const leads = Object.keys(states)
      .filter((id) => next.some((it) => within(states, id, it)))
      .flatMap((id) => states[id]?.arrows ?? [])
      .flatMap(({ to }) => holds(to) ?? []);
    next = [...new Set(leads)].filter((id) => !found.has(id));
  }
  return columns;
}

/** The boxes of all states. That of a group is around what is inside it. */
export function boxesOf(
  states: States,
  places: Record<string, Point>,
): Record<string, Box> {
  const boxes: Record<string, Box> = {};
  const look = (id: string): Box => {
    const parts = inside(states, id).map(look);
    const at = places[id] ?? { x: 0, y: 0 };
    let box: Box = { x: at.x, y: at.y, ...STATE };
    if (parts.length > 0) {
      const x = Math.min(...parts.map((it) => it.x)) - PAD.left;
      const y = Math.min(...parts.map((it) => it.y)) - PAD.top;
      const right = Math.max(...parts.map((it) => it.x + it.width));
      const bottom = Math.max(...parts.map((it) => it.y + it.height));
      box = {
        ...{ x, y, width: right + PAD.right - x },
        height: bottom + PAD.bottom - y,
      };
    }
    boxes[id] = box;
    return box;
  };
  for (const id of inside(states, null)) look(id);
  return boxes;
}

/** The innermost group at a point, without a state itself and what is in it. */
export function groupAt(
  states: States,
  boxes: Record<string, Box>,
  { x, y }: Point,
  without: string,
): string | null {
  const fits = Object.keys(states).filter((id) => {
    const box = boxes[id];
    return (
      box &&
      inside(states, id).length > 0 &&
      !within(states, id, without) &&
      x >= box.x &&
      y >= box.y &&
      x <= box.x + box.width &&
      y <= box.y + box.height
    );
  });
  const depth = (id: string) => around(states, id).length;
  return fits.sort((a, b) => depth(b) - depth(a))[0] ?? null;
}

/** A free place for one more state, close to `near`. */
export function freeSpot(
  boxes: Record<string, Box>,
  near: Point = { x: 0, y: 0 },
): Point {
  const taken = Object.values(boxes);
  const isFree = ({ x, y }: Point) =>
    taken.every(
      (it) =>
        x >= it.x + it.width + 20 ||
        x + STATE.width + 20 <= it.x ||
        y >= it.y + it.height + 20 ||
        y + STATE.height + 20 <= it.y,
    );
  const start = { x: snap(near.x), y: snap(near.y) };
  for (let ring = 0; ring < 80; ring++) {
    for (const [dx = 0, dy = 0] of [
      ...[
        [1, 0],
        [0, 1],
        [1, 1],
        [-1, 1],
      ],
      ...[
        [-1, 0],
        [0, -1],
        [1, -1],
        [-1, -1],
      ],
    ]) {
      const at = { x: start.x + dx * ring * 30, y: start.y + dy * ring * 30 };
      if (isFree(at)) return at;
    }
  }
  return start;
}

export const STEP = 10;
export const snap = (value: number) => Math.round(value / STEP) * STEP;

export interface DrawnArrow {
  /** The state where it begins, and its place among the arrows there. */
  from: string;
  index: number;
  to: string;
  path: string;
  /** The middle, for its words. */
  at: Point;
}

const centre = ({ x, y, width, height }: Box): Point => ({
  x: x + width / 2,
  y: y + height / 2,
});

/** Where the line from the centre of a box to a point crosses its border. */
function border(box: Box, to: Point): Point {
  const { x, y } = centre(box);
  const [dx, dy] = [to.x - x, to.y - y];
  if (dx === 0 && dy === 0) return { x, y };
  const scale = Math.min(
    dx === 0 ? Number.POSITIVE_INFINITY : box.width / 2 / Math.abs(dx),
    dy === 0 ? Number.POSITIVE_INFINITY : box.height / 2 / Math.abs(dy),
  );
  return { x: x + dx * scale, y: y + dy * scale };
}

const n = (value: number) => Math.round(value * 10) / 10;
const say = ({ x, y }: Point) => `${n(x)} ${n(y)}`;

/** All arrows. Several between the same two states bend away from each other. */
export function arrowsOf(
  states: States,
  boxes: Record<string, Box>,
): DrawnArrow[] {
  const all = Object.entries(states).flatMap(([from, { arrows = [] }]) =>
    arrows.map(({ to }, index) => ({ from, index, to })),
  );
  const between = new Map<string, typeof all>();
  for (const it of all) {
    const pair = [it.from, it.to].sort().join(" ");
    between.set(pair, [...(between.get(pair) ?? []), it]);
  }
  return [...between.values()].flatMap((list) =>
    list.flatMap((it, i): DrawnArrow[] => {
      const [a, b] = [boxes[it.from], boxes[it.to]];
      if (!a || !b) return [];
      if (it.from === it.to) return [{ ...it, ...loop(a, i) }];
      if (within(states, it.to, it.from)) {
        return [{ ...it, ...short(a, b, i, false) }];
      }
      if (within(states, it.from, it.to)) {
        return [{ ...it, ...short(b, a, i, true) }];
      }
      // The same side for both directions, whichever way an arrow goes.
      const isTurned = it.from > it.to;
      const lane = (i - (list.length - 1) / 2) * LANE * (isTurned ? -1 : 1);
      return [{ ...it, ...bend(a, b, lane) }];
    }),
  );
}

function bend(a: Box, b: Box, lane: number) {
  const [p, q] = [centre(a), centre(b)];
  const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const turn = {
    x: (p.x + q.x) / 2 - ((q.y - p.y) / length) * lane * 2,
    y: (p.y + q.y) / 2 + ((q.x - p.x) / length) * lane * 2,
  };
  const [from, to] = [border(a, turn), border(b, turn)];
  const at = {
    x: from.x / 4 + turn.x / 2 + to.x / 4,
    y: from.y / 4 + turn.y / 2 + to.y / 4,
  };
  return { path: `M${say(from)}Q${say(turn)} ${say(to)}`, at };
}

/** Out of a state and back into it. */
function loop({ x, y, width }: Box, i: number) {
  const right = x + width - 16 - i * 46;
  const top = y - 34;
  return {
    path: `M${say({ x: right - 30, y })}C${say({ x: right - 34, y: top })} ${say({ x: right + 4, y: top })} ${say({ x: right, y })}`,
    at: { x: right - 15, y: top + 2 },
  };
}

/** Between a group and a state inside it: across the space around it. */
function short(outer: Box, inner: Box, i: number, isOut: boolean) {
  const x = inner.x + inner.width / 2 + i * 40;
  const down = outer.y + outer.height;
  const ends = [
    { x, y: down },
    { x, y: inner.y + inner.height },
  ];
  const [from, to] = isOut ? ends.reverse() : ends;
  return {
    path: `M${say(from ?? inner)}L${say(to ?? inner)}`,
    at: { x, y: down },
  };
}
