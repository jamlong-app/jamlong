// Where entities and workers stand in an object, in metres on the floor.
import type { Point } from "@jamlong/schema-types";
import type { FloorBlock } from "./floor";
import { standardWidth } from "./geometry";
import { tileOf } from "./symbols";

/** Entities on top of each other at one spot. */
export const STACK = 3;
export const PARCEL_HEIGHT = 0.62;
const WORKER_WIDTH = 0.98;

/** Workers stand at these, and a light shows how it goes. */
export const isStaffed = (kind: string) =>
  kind === "service" || kind === "assemble";

export interface Pile {
  spots: Point[];
  /** Height of the lowest entity. */
  base: number;
  /** How many to draw at most. */
  most: number;
}

export interface Spots {
  waiting: Pile;
  working: Pile;
  finished: Pile;
  /** Workers stand here, each with one entity. Empty if nobody works here. */
  workers: Point[];
  light: Point | null;
}

/** Spots in a rectangle, those nearest to the next step first. */
export function grid(
  x: number,
  y: number,
  width: number,
  length: number,
  step = 0.95,
): Point[] {
  const columns = Math.max(1, Math.floor((width - 0.1) / step));
  const rows = Math.max(1, Math.floor((length - 1.1) / 0.94));
  return Array.from({ length: columns * rows }, (_, i) => ({
    x: x + width / 2 + ((columns - 1) / 2 - Math.floor(i / rows)) * step,
    y: y + length / 2 + ((i % rows) - (rows - 1) / 2) * 0.94,
  }));
}

export function spotsOf(block: FloorBlock): Spots {
  const { spec, place: p, height, draw } = block;
  const { footprint } = spec;
  const scale = p.width / standardWidth(footprint);
  const deep = p.length / footprint.length;
  const [zoneIn, model, zoneOut] = [
    footprint.incoming * scale,
    footprint.model * scale,
    footprint.outgoing * scale,
  ];
  const left = p.x + zoneIn;
  const pile = (
    spots: Point[],
    base: number,
    most: number | null = null,
  ): Pile => ({
    ...{ spots, base },
    most: Math.min(spots.length * STACK, most ?? Number.POSITIVE_INFINITY),
  });
  const onTile = pile(grid(left, p.y, model, p.length), height + 0.05);

  let waiting = onTile;
  if (spec.kind === "queue") {
    const lane = 1.85 * scale;
    const spots = grid(p.x + lane, p.y, p.width - lane, p.length, 1);
    waiting = pile(spots, 0.22, draw.waiting);
  } else if (zoneIn > 0) {
    waiting = pile(grid(p.x, p.y, zoneIn, p.length), 0, draw.waiting);
  }
  const finished =
    zoneOut > 0
      ? pile(
          grid(p.x + p.width - zoneOut, p.y, zoneOut, p.length),
          0,
          draw.finished,
        )
      : onTile;

  const staffed = isStaffed(spec.kind);
  const fit = Math.max(1, Math.floor(model / WORKER_WIDTH));
  const count = staffed ? Math.min(fit, block.workers ?? fit) : 0;
  const workers = Array.from({ length: count }, (_, i) => ({
    x: left + model / 2 + (i - (count - 1) / 2) * WORKER_WIDTH,
    y: p.y + p.length - 0.55 * deep,
  }));
  const tile = tileOf(spec.kind);
  return {
    ...{ waiting, working: onTile, finished, workers },
    light: staffed
      ? { x: left + model - 0.35, y: p.y + tile.y * deep + 0.25 }
      : null,
  };
}

/** Free workers of a pool stand beside its tile. */
export function poolSpots({ place: p, spec }: FloorBlock): Point[] {
  const scale = p.width / standardWidth(spec.footprint);
  return Array.from({ length: 6 }, (_, i) => ({
    x: p.x + 4.2 * scale + (i % 2) * 0.6 - 0.1,
    y: p.y + 0.7 + Math.floor(i / 2) * 0.8,
  }));
}

/** Vehicles of this size park beside the tile of their Fleet, if they fit. */
export function parkingSpots(
  { place: p, spec }: FloorBlock,
  width: number,
  length: number,
): Point[] {
  const { x, width: tile } = tileOf(spec.kind);
  const left = (x + tile) * (p.width / standardWidth(spec.footprint));
  const columns = Math.floor((p.width - left) / (width + 0.1));
  const rows = Math.floor(p.length / (length + 0.2));
  return Array.from({ length: columns * rows }, (_, i) => ({
    x: p.x + left + ((i % columns) + 0.5) * ((p.width - left) / columns),
    y: p.y + (Math.floor(i / columns) + 0.5) * (p.length / rows),
  }));
}
