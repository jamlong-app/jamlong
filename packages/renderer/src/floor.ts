import type { BlockSpec, Point } from "@jamlong/schema-types";
import { distanceToLine, type Place } from "./geometry";

/** What is on the floor, as plain data. The renderer never edits it. */
export interface Floor {
  blocks: FloorBlock[];
  links: FloorLink[];
  /** Colours of the types of entities, by their ID. */
  colors: Record<string, string>;
  selected: string | null;
  /** Others that are selected with it. */
  also: string[];
  /** A link that is being pulled out. */
  pulling: [Point, Point] | null;
  dark: boolean;
}

export interface FloorBlock {
  id: string;
  spec: BlockSpec;
  place: Place;
  height: number;
  color: string | null;
  off: boolean;
  /** Places in its zones. A solid outline has a limit, a dashed one has none. */
  limits: { incoming: number | null; outgoing: number | null };
  /** How many waiting and finished entities to draw, if not all that fit. */
  draw: { waiting: number | null; finished: number | null };
  /**
   * Its own workers, or the size of a pool: the most there ever are. Null if
   * they come from a pool.
   */
  workers: number | null;
  /** The object that a Downtime stops. */
  stops: string | null;
}

export interface FloorLink {
  id: string;
  points: Point[];
  turns: Point[];
  color: string | null;
  laneWidth: number | null;
}

const LINK_REACH_PIXELS = 7;

/** The object or link at a place on the floor. */
export function hit(floor: Floor, at: Point, zoom: number): string | null {
  const block = floor.blocks.findLast(
    ({ place: p }) =>
      at.x >= p.x &&
      at.x <= p.x + p.width &&
      at.y >= p.y &&
      at.y <= p.y + p.length,
  );
  if (block) return block.id;
  const near = floor.links
    .map((link) => ({
      id: link.id,
      far:
        distanceToLine(at, link.points) -
        Math.max(LINK_REACH_PIXELS / zoom, (link.laneWidth ?? 0) / 2),
    }))
    .filter((link) => link.far <= 0)
    .sort((a, b) => a.far - b.far);
  return near[0]?.id ?? null;
}

/** The corners of everything, to fit the view. */
export const extent = (floor: Floor, only?: string): Point[] => [
  ...floor.blocks
    .filter((b) => !only || b.id === only)
    .flatMap(({ place: p }) => [
      { x: p.x, y: p.y },
      { x: p.x + p.width, y: p.y },
      { x: p.x, y: p.y + p.length },
      { x: p.x + p.width, y: p.y + p.length },
    ]),
  ...floor.links.filter((l) => !only || l.id === only).flatMap((l) => l.points),
];
