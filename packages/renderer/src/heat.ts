// Heatmaps: how much goes on at each place of the floor, as one colour from
// light to dark, or from dark to bright on a dark floor.
import type { FloorLink } from "./floor";
import { pairs } from "./geometry";

export interface HeatSpot {
  x: number;
  y: number;
  width: number;
  length: number;
  /** From 0 to 1. */
  share: number;
}

const light = ["#fbdcc0", "#f6b27c", "#e67e3c", "#bf4d16", "#7d2a08"];
const dark = ["#5a2c14", "#8f4318", "#c9641f", "#f09a4e", "#ffdcae"];
export const heatColors = (isDark: boolean) => (isDark ? dark : light);

export function heatColor(share: number, isDark: boolean): string {
  const colors = heatColors(isDark);
  const at = Math.max(0, Math.min(1, share)) * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(at));
  const part = (hex: string | undefined, k: number) =>
    Number.parseInt((hex ?? "").slice(1 + 2 * k, 3 + 2 * k), 16);
  const mix = [0, 1, 2].map((k) => {
    const [a, b] = [part(colors[i], k), part(colors[i + 1], k)];
    return Math.round(a + (b - a) * (at - i))
      .toString(16)
      .padStart(2, "0");
  });
  return `#${mix.join("")}`;
}

/** Side of a square on the map of trips, in metres. */
export const HEAT_CELL = 1;

/** The squares that each link goes over, once each. */
export function cellsUnder(links: FloorLink[]): Map<string, string[]> {
  return new Map(
    links.map(({ id, points }) => {
      const cells = new Set<string>();
      for (const [a, b] of pairs(points)) {
        const far = Math.hypot(b.x - a.x, b.y - a.y);
        const steps = Math.max(1, Math.ceil(far / (HEAT_CELL / 4)));
        for (let i = 0; i <= steps; i++) {
          const x = a.x + ((b.x - a.x) * i) / steps;
          const y = a.y + ((b.y - a.y) * i) / steps;
          // Squares lie around the grid lines, where links run.
          cells.add(
            `${Math.round(x / HEAT_CELL)},${Math.round(y / HEAT_CELL)}`,
          );
        }
      }
      return [id, [...cells]];
    }),
  );
}

/** How many trips went over each square, and the most over any. */
export function tripHeat(
  cells: Map<string, string[]>,
  trips: Record<string, number>,
): { spots: HeatSpot[]; most: number } {
  const sums = new Map<string, number>();
  for (const [id, own] of cells) {
    const count = trips[id] ?? 0;
    if (count === 0) continue;
    for (const cell of own) sums.set(cell, (sums.get(cell) ?? 0) + count);
  }
  const most = Math.max(0, ...sums.values());
  const spots = [...sums].map(([cell, count]) => {
    const [x = 0, y = 0] = cell.split(",").map(Number);
    return {
      x: (x - 0.5) * HEAT_CELL,
      y: (y - 0.5) * HEAT_CELL,
      ...{ width: HEAT_CELL, length: HEAT_CELL, share: count / most },
    };
  });
  return { spots, most };
}
