import type { BlockSpec } from "@jamlong/schema-types";
import blockSpecs from "@jamlong/schema-types/block-specs.json";
import { expect, test } from "vitest";
import type { FloorBlock } from "./floor";
import { grid, STACK, spotsOf } from "./spots";

const service = (change: Partial<FloorBlock> = {}): FloorBlock => {
  const spec = (blockSpecs as unknown as BlockSpec[]).find(
    ({ kind }) => kind === "service",
  );
  if (!spec) throw new Error("no service");
  return {
    ...{ id: "a", spec, height: 0.42, color: "#000", off: false },
    place: { x: 0, y: 0, width: 10, length: 3 },
    limits: { incoming: null, outgoing: null },
    draw: { waiting: null, finished: null },
    ...{ workers: 2, takes: null },
    ...change,
  } as FloorBlock;
};

test("places in a zone, worked out by hand", () => {
  // 3 m by 3 m holds 3 columns and 2 rows, the last column first.
  const spots = grid(0, 0, 3, 3).map(({ x, y }) => [x, y]);
  expect(spots).toHaveLength(6);
  expect(spots[0]?.[0]).toBeCloseTo(2.45);
  expect(spots[0]?.[1]).toBeCloseTo(1.03);
  expect(spots[1]?.[1]).toBeCloseTo(1.97);
  expect(spots[5]?.[0]).toBeCloseTo(0.55);
});

test("everybody stands inside the object, on their own spot", () => {
  const { waiting, finished, workers, light } = spotsOf(service());
  const all = [...waiting.spots, ...finished.spots, ...workers];
  if (light) all.push(light);
  for (const { x, y } of all) {
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(10);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(3);
  }
  expect(new Set(all.map(({ x, y }) => `${x} ${y}`)).size).toBe(all.length);
  expect(workers).toHaveLength(2);
  expect(waiting.most).toBe(waiting.spots.length * STACK);
});

test("draws no more than asked, and no more workers than fit", () => {
  const draw = { waiting: 2, finished: 0 };
  const { waiting, finished, workers } = spotsOf(
    service({ draw, workers: 500 }),
  );
  expect(waiting.most).toBe(2);
  expect(finished.most).toBe(0);
  expect(workers.length).toBeLessThan(10);
});
