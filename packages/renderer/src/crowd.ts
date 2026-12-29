// Where the agents of a Population are on the floor. Their own area can be a
// city or a table, so it is drawn smaller or larger to fit into the object.
import type { Point } from "@jamlong/schema-types";
import type { Batch } from "./batch";
import type { FloorBlock } from "./floor";
import { standardWidth } from "./geometry";

export interface CrowdSpace {
  /** Of their area, in metres. */
  width: number;
  length: number;
  /** Null outside a grid. */
  cells: { columns: number; rows: number } | null;
  /** How many there are at the start. */
  count: number;
}

/** Where the area begins, beside the tile. */
const FRONT = 2.45;
/** Around the area, so that the frame of a selected object is not on it. */
const EDGE = 0.25;
/** The largest and the smallest agent, in metres on the floor. */
const [LARGE, SMALL] = [0.7, 0.1];
/** Lines between cells that are drawn at most. */
const MOST_LINES = 120;

export class CrowdPlan {
  readonly space: CrowdSpace;
  /** Metres on the floor for each metre in the model. */
  readonly scale: number;
  /** The area as it is drawn, with the proportions of the real one. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly length: number;
  /** How wide an agent is drawn. */
  readonly size: number;

  constructor({ place: p, spec }: FloorBlock, space: CrowdSpace) {
    const { footprint } = spec;
    const [sx, sy] = [
      p.width / standardWidth(footprint),
      p.length / footprint.length,
    ];
    const least = Math.min(sx, sy);
    const [front, edge] = [FRONT * least, EDGE * least];
    const [wide, long] = [p.width - front - edge, p.length - 2 * edge];
    const real = [space.width, space.length].map((it) => Math.max(it, 1e-6));
    const [width = 1, length = 1] = real;
    this.space = space;
    this.scale = Math.min(wide / width, long / length);
    this.width = width * this.scale;
    this.length = length * this.scale;
    this.left = p.x + front + (wide - this.width) / 2;
    this.top = p.y + (p.length - this.length) / 2;
    if (space.cells) {
      this.size = (0.86 * this.width) / Math.max(1, space.cells.columns);
    } else {
      const each = (this.width * this.length) / Math.max(1, space.count);
      this.size = Math.max(SMALL, Math.min(LARGE, 0.55 * Math.sqrt(each)));
    }
  }

  /** On the floor, for metres from the back left corner of the area. */
  at(x: number, y: number): Point {
    return { x: this.left + x * this.scale, y: this.top + y * this.scale };
  }

  /** Lines between the cells of a grid, unless they are too close. */
  lines(): [Point, Point][] {
    const { cells } = this.space;
    if (!cells || Math.max(cells.columns, cells.rows) > MOST_LINES) return [];
    const { left, top, width, length } = this;
    const between = (count: number) =>
      Array.from({ length: count - 1 }, (_, i) => (i + 1) / count);
    return [
      ...between(cells.columns).map((it): [Point, Point] => [
        { x: left + it * width, y: top },
        { x: left + it * width, y: top + length },
      ]),
      ...between(cells.rows).map((it): [Point, Point] => [
        { x: left, y: top + it * length },
        { x: left + width, y: top + it * length },
      ]),
    ];
  }

  get corners(): Point[] {
    const { left, top, width, length } = this;
    return [
      { x: left, y: top },
      { x: left + width, y: top },
      { x: left + width, y: top + length },
      { x: left, y: top + length },
    ];
  }
}

/** The ground on which they stand. */
export function drawGround(
  batch: Batch,
  plan: CrowdPlan,
  colors: { edge: string; ground: string; line: string },
) {
  const { corners } = plan;
  batch.polygon(corners, 0.004, colors.ground);
  for (const line of plan.lines()) batch.ribbon(line, 0.02, 0.006, colors.line);
  batch.ribbon([...corners, ...corners.slice(0, 1)], 0.09, 0.008, colors.edge);
}
