// Vehicles that keep apart drive on the right of a path for both directions,
// so that they do not touch those that come the other way.
import type { Point } from "@jamlong/schema-types";
import { distance } from "./geometry";
import { nearestOn } from "./route";

/** A path of the floor, with its ends in place of their IDs. */
export interface FloorPath {
  id: string;
  ends: [Point, Point];
  oneWay: boolean;
  /** Vehicles that keep apart take turns here. */
  narrow: boolean;
  width: number;
}

/** From the middle of a path to the middle of a lane, in metres. */
export const laneOf = ({ oneWay, narrow, width }: FloorPath) =>
  oneWay || narrow ? 0 : width / 4;

/** For each piece of a way over the paths, how far to the right it is driven. */
export function lanesOf(paths: FloorPath[], way: Point[]): number[] {
  const isOn = (p: Point, [a, b]: [Point, Point]) =>
    distance(p, nearestOn(p, a, b).at) < 0.01;
  return way.slice(1).map((to, i) => {
    const from = way[i] as Point;
    const path = paths.find(({ ends }) => isOn(from, ends) && isOn(to, ends));
    return path ? laneOf(path) : 0;
  });
}

/**
 * How far along its way the middle of a vehicle is, in metres. `share` is where
 * its front is, and `half` is half of its length.
 */
export const middleOf = (share: number, length: number, half: number) =>
  Math.max(Math.min(half, length / 2), share * length - half);
