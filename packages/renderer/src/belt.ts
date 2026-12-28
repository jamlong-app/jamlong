// A conveyor on the floor: rails, rollers and legs along a link.
import type { Point } from "@jamlong/schema-types";
import type { Batch } from "./batch";
import type { FloorLink } from "./floor";
import { along, distance, lengthOf, pairs } from "./geometry";

/** Metres above the floor, where orders lie on it. */
export const BELT_TOP = 0.7;
/** From one roller to the next, unless there would be very many. */
const ROLLERS = 0.2;
const MOST_ROLLERS = 2000;
const LEGS = 2.4;

const STEEL = "#7b838a";
const BED = "#33383d";
const ROLLER = "#a9b0b5";

export function drawBelt(batch: Batch, link: FloorLink) {
  const { points, color } = link;
  const wide = link.laneWidth ?? 0;
  const total = lengthOf(points);
  if (total === 0 || wide <= 0) return;
  const rail = color ?? STEEL;
  /** From `from` to `to` metres along a line, and across it. */
  const strip = (
    [a, b]: [Point, Point],
    [from, to]: [number, number],
    [left, right]: [number, number],
  ) => {
    const long = distance(a, b);
    const [dx, dy] = [(b.x - a.x) / long, (b.y - a.y) / long];
    const at = (far: number, side: number) => ({
      x: a.x + dx * far - dy * side,
      y: a.y + dy * far + dx * side,
    });
    return [at(from, left), at(to, left), at(to, right), at(from, right)];
  };
  const half = wide / 2;
  const edge = Math.min(0.07, wide / 8);
  const lines = [...pairs(points)].filter(([a, b]) => distance(a, b) > 0);
  for (const [i, line] of lines.entries()) {
    const long = distance(...line);
    // The rails end before a turn, where they would cross.
    const cut = Math.min(half, long / 2);
    const from = i > 0 ? cut : 0;
    const to = long - (i < lines.length - 1 ? cut : 0);
    batch.prism(strip(line, [0, long], [-half, half]), 0.54, 0.1, BED);
    for (const side of [-half, half - edge]) {
      const across: [number, number] = [side, side + edge];
      batch.prism(strip(line, [from, to], across), 0.54, 0.2, rail);
    }
  }
  for (const turn of lines.slice(1).map(([a]) => a)) {
    batch.disc(turn, half, 0.645, BED, 16);
    batch.disc(turn, half * 0.8, 0.65, ROLLER, 16);
  }
  const inner: [number, number] = [-half + edge, half - edge];
  const place = (at: number) => {
    const { x, y, dx, dy } = along(points, at / total);
    const line: [Point, Point] = [
      { x, y },
      { x: x + dx, y: y + dy },
    ];
    return line;
  };
  const step = Math.max(ROLLERS, total / MOST_ROLLERS);
  for (let at = step / 2; at < total; at += step) {
    batch.polygon(strip(place(at), [-0.05, 0.05], inner), 0.66, ROLLER);
  }
  const pairsOfLegs = Math.max(1, Math.round(total / LEGS));
  for (let i = 0; i <= pairsOfLegs; i++) {
    const at = 0.1 + ((total - 0.2) * i) / pairsOfLegs;
    for (const side of [-half, half - 0.08]) {
      const leg = strip(place(at), [-0.04, 0.04], [side, side + 0.08]);
      batch.prism(leg, 0, 0.54, STEEL);
    }
  }
}
