// The racks of a Storage on the floor, and where its places are.
import type { Point } from "@jamlong/schema-types";
import type { Batch } from "./batch";
import type { FloorBlock } from "./floor";
import { standardWidth } from "./geometry";

/** What is in a Storage. */
export interface Rack {
  sides: number;
  /** Places along the aisle, and above each other. */
  bays: number;
  levels: number;
  /** Metres of one place. */
  width: number;
  height: number;
  /** Null if nobody has to move anything. */
  machines: {
    count: number;
    /** Metres per second. */
    across: number;
    up: number;
    liftsWhileMoving: boolean;
  } | null;
}

/** Where the racks begin, beside the tile. */
const FRONT = 1.95;
/** Share of the depth of the object that each row of places takes. */
const ROW = 0.34;
/** The size of an order, in metres. */
export const PARCEL = { width: 0.66, height: 0.58 };
/** The lowest place is just above the floor. */
const BOTTOM = 0.06;
/** Uprights or beams that are drawn at most, on each side of a row. */
const MOST_PARTS = 200;

const BEAM = "#d9772b";
const RAIL = "#7b838a";

/** Places of a Storage in metres on the floor, as it is drawn there. */
export class RackPlan {
  readonly #rack: Rack;
  /** Along the aisle, on the floor for each metre in the model. */
  readonly #scale: number;
  readonly left: number;
  readonly right: number;
  /** The middle of each row of places. The first is at the back. */
  readonly rows: number[];
  /** Of one row. */
  readonly depth: number;
  /** The aisle, from the back to the front. */
  readonly aisle: { y: number; length: number };
  /** How large orders are drawn, so that they fit. */
  readonly size: number;
  readonly tall: number;

  constructor({ place: p, spec }: FloorBlock, rack: Rack) {
    const { footprint } = spec;
    const [sx, sy] = [
      p.width / standardWidth(footprint),
      p.length / footprint.length,
    ];
    this.#rack = rack;
    this.left = p.x + FRONT * Math.min(sx, sy);
    this.right = p.x + p.width;
    const long = this.right - this.left;
    this.#scale = long / Math.max(rack.bays * rack.width, 1e-6);
    this.depth = p.length * ROW;
    const back = p.y + this.depth / 2;
    this.rows =
      rack.sides > 1 ? [back, p.y + p.length - this.depth / 2] : [back];
    this.aisle = {
      y: p.y + p.length * (rack.sides > 1 ? 0.5 : (1 + ROW) / 2),
      length: p.length * (1 - ROW * rack.sides),
    };
    const bay = long / Math.max(1, rack.bays);
    this.size = Math.min(1, (0.88 * Math.min(bay, this.depth)) / PARCEL.width);
    this.tall = Math.min(1, (0.85 * rack.height) / PARCEL.height);
  }

  get rack() {
    return this.#rack;
  }

  /** Places are counted over the rows first, then along, and then upwards. */
  spot(number: number): Point & { z: number } {
    const { sides, bays, width, height } = this.#rack;
    const bay = Math.floor(number / sides);
    return {
      x: this.along(((bay % bays) + 0.5) * width),
      y: this.rows[number % sides] ?? this.aisle.y,
      z: BOTTOM + Math.floor(bay / bays) * height,
    };
  }

  /** On the floor, for metres along the aisle. */
  along(metres: number) {
    return this.left + metres * this.#scale;
  }

  get height() {
    return this.#rack.levels * this.#rack.height;
  }
}

/**
 * Where a machine is after some seconds, in metres along the aisle and above
 * the floor. The engine works out the time of a trip in the same way.
 */
export function machineAt(
  from: Point,
  to: Point,
  seconds: number,
  { across, up, liftsWhileMoving }: NonNullable<Rack["machines"]>,
): Point {
  let left = Math.max(0, seconds);
  /** Goes on for as long as there is time. */
  const go = (a: number, b: number, speed: number) => {
    const far = Math.min(Math.abs(b - a), left * speed);
    return a + Math.sign(b - a) * far;
  };
  if (liftsWhileMoving || from.x === to.x) {
    return { x: go(from.x, to.x, across), y: go(from.y, to.y, up) };
  }
  if (left * up < from.y) return { x: from.x, y: go(from.y, 0, up) };
  left -= from.y / up;
  const x = go(from.x, to.x, across);
  left = Math.max(0, left - Math.abs(to.x - from.x) / across);
  return { x, y: go(0, to.y, up) };
}

/** Frames with beams, open so that orders show from above. */
export function drawRack(batch: Batch, plan: RackPlan, color: string) {
  const { left, right, depth, rows, aisle, rack } = plan;
  const box = (x0: number, x1: number, y0: number, y1: number): Point[] => [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  const every = Math.max(1, Math.ceil(rack.bays / MOST_PARTS));
  const each = Math.max(1, Math.ceil(rack.levels / MOST_PARTS));
  const wide = Math.min(0.1, ((right - left) / rack.bays) * every * 0.2);
  const deep = Math.min(0.1, depth * 0.12);
  const middle = aisle.y;
  if (rack.machines) {
    batch.prism(box(left, right, middle - 0.05, middle + 0.05), 0, 0.05, RAIL);
  }
  for (const row of rows) {
    const [back, front] = [row - depth / 2, row + depth / 2];
    for (const y of [back, front - deep]) {
      for (let bay = 0; bay <= rack.bays; bay += every) {
        const x = Math.min(
          right - wide,
          left + ((right - left) * bay) / rack.bays,
        );
        batch.prism(box(x, x + wide, y, y + deep), 0, plan.height, color);
      }
      for (let level = 1; level < rack.levels; level += each) {
        const z = BOTTOM + level * rack.height - 0.1;
        batch.prism(box(left, right, y, y + deep), z, 0.1, BEAM);
      }
    }
  }
}
