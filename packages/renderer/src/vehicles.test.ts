import type { BlockSpec, Point } from "@jamlong/schema-types";
import blockSpecs from "@jamlong/schema-types/block-specs.json";
import { expect, test } from "vitest";
import type { Floor, FloorBlock, FloorLink } from "./floor";
import type { Motion } from "./traffic";
import { Vehicles } from "./vehicles";

const spec = (blockSpecs as unknown as BlockSpec[]).find(
  ({ kind }) => kind === "fleet",
);
const fleet = {
  ...{ id: "carts", spec, height: 1, tall: null, look: null, color: null },
  place: { x: 40, y: 40, width: 6, length: 3 },
  vehicles: { look: null, plan: null, keepsApart: false },
} as unknown as FloorBlock;
/** 60 m around three sides of a square. */
const points: Point[] = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 20 },
  { x: 0, y: 20 },
];
const link = { id: "out", points, movedBy: "carts" } as unknown as FloorLink;
const floor = {
  ...{ blocks: [fleet], links: [link], paths: [], areas: [], colors: {} },
} as unknown as Floor;

const [LOADED, SLOT] = [3, 5];
/** One vehicle on its way over the link, for 60 seconds. */
const motion = (since: number): Motion => ({
  ...{ rate: 1, elements: ["carts", "out"], types: [], run: 1 },
  ...{ inUse: {}, staff: {}, down: [], values: new Float32Array(0) },
  vehicles: new Float64Array([
    ...[0, 0, LOADED, 1, SLOT],
    ...[0, 0, 0, 20],
    ...[-since, 60 - since, 0, 1],
  ]),
});

test("a vehicle with a load drives along its link, and does not jump", () => {
  const vehicles = new Vehicles();
  vehicles.setFloor(floor);
  let before: Point | null = null;
  const seen: Point[] = [];
  for (let second = 0; second <= 60; second++) {
    vehicles.draw(motion(second), 0, 1);
    const { x, y } = vehicles.loads.get(SLOT) ?? { x: Number.NaN, y: 0 };
    // The load is in front of its middle, so it swings out in a bend.
    if (before) {
      expect(Math.hypot(x - before.x, y - before.y)).toBeLessThan(4);
    }
    before = { x, y };
    seen.push(before);
  }
  // In the middle of its time it is in the middle of its way, not at its end.
  expect(seen[30]?.x).toBeCloseTo(20, 0);
  expect(Math.abs((seen[30]?.y ?? 0) - 10)).toBeLessThan(2);
  vehicles.dispose();
});
