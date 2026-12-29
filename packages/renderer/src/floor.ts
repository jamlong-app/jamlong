import type { BlockSpec, FloorPlan, Point } from "@jamlong/schema-types";
import type { CrowdSpace } from "./crowd";
import {
  distance,
  distanceToLine,
  distanceToSegment,
  type Place,
} from "./geometry";
import type { FloorPath } from "./lanes";
import type { Rack } from "./racks";

/** What is drawn on the floor itself. */
export interface FloorDrawing {
  points: { id: string; at: Point }[];
  paths: FloorPath[];
  areas: FloorArea[];
  measures: { id: string; from: Point; to: Point }[];
  picture: FloorPicture | null;
}

interface Rectangle {
  x: number;
  y: number;
  width: number;
  length: number;
}
export interface FloorArea extends Rectangle {
  id: string;
  color: string | null;
}
export interface FloorPicture extends Rectangle {
  url: string;
  strength: number;
}

/** What is on the floor, as plain data. The renderer never edits it. */
export interface Floor extends FloorDrawing {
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
  /** The height that somebody chose. */
  tall: number | null;
  /** Null for the standard tile. */
  look: FloorLook | null;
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
  /** Of a Fleet: what they look like, and the paths they follow, if any. */
  vehicles: {
    look: FloorLook | null;
    plan: FloorPlan | null;
    /** Whether they wait for each other on the paths. */
    keepsApart: boolean;
  } | null;
  /** Of a Storage. */
  rack: Rack | null;
  /** Of a Population: where its agents live. */
  crowd: CrowdSpace | null;
}

/** `turn` is in degrees clockwise, in steps of 90. */
export type FloorLook =
  | { is: "supplied"; name: string; turn: number }
  /** A .glb file that Jamlong wrote, or a picture, as a data URL. */
  | { is: "model" | "picture"; url: string; turn: number };

export interface FloorLink {
  id: string;
  points: Point[];
  turns: Point[];
  color: string | null;
  laneWidth: number | null;
  /** The Fleet whose vehicles drive on it. */
  movedBy: string | null;
  /** On a conveyor, what each order takes up along the line as it is drawn. */
  room: number | null;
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
  return near[0]?.id ?? hitDrawing(floor, at, zoom);
}

/** The point, path, line or edge of an area at a place. */
export function hitDrawing(
  { points, paths, measures, areas }: FloorDrawing,
  at: Point,
  zoom: number,
): string | null {
  const reach = LINK_REACH_PIXELS / zoom;
  const point = points.find((it) => distance(it.at, at) < 1.6 * reach);
  if (point) return point.id;
  const line = measures.find(
    (it) => distanceToSegment(at, it.from, it.to) < reach,
  );
  if (line) return line.id;
  const path = paths
    .map(({ id, ends, width }) => ({
      id,
      far: distanceToSegment(at, ...ends) - Math.max(reach, width / 2),
    }))
    .filter((it) => it.far <= 0)
    .sort((a, b) => a.far - b.far)[0];
  if (path) return path.id;
  // Inside an area, a drag still moves the floor.
  const area = areas.findLast((it) => {
    const outline = cornersOf(it);
    return distanceToLine(at, [...outline, ...outline.slice(0, 1)]) < reach;
  });
  return area?.id ?? null;
}

export const cornersOf = ({ x, y, width, length }: Rectangle): Point[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + length },
  { x, y: y + length },
];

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
  ...floor.points.filter((p) => !only || p.id === only).map((p) => p.at),
  ...floor.areas.filter((a) => !only || a.id === only).flatMap(cornersOf),
  ...floor.measures
    .filter((m) => !only || m.id === only)
    .flatMap((m) => [m.from, m.to]),
  ...floor.paths.filter((p) => p.id === only).flatMap((p) => p.ends),
  ...(floor.picture && !only ? cornersOf(floor.picture) : []),
];
