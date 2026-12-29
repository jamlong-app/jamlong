import type { BlockSpec } from "@jamlong/schema-types";
import blockSpecs from "@jamlong/schema-types/block-specs.json";
import { expect, test } from "vitest";
import { CrowdPlan, type CrowdSpace } from "./crowd";
import type { FloorBlock } from "./floor";

const spec = (blockSpecs as unknown as BlockSpec[]).find(
  ({ kind }) => kind === "population",
);
const plan = (place: object, space: Partial<CrowdSpace> = {}) =>
  new CrowdPlan(
    { spec, place: { x: 0, y: 0, ...place } } as unknown as FloorBlock,
    { ...{ width: 50, length: 30, cells: null, count: 100 }, ...space },
  );

test("the area keeps its proportions, inside the object and beside the tile", () => {
  for (const [width, length] of [
    [14, 8],
    [14, 30],
    [60, 8],
    [7, 4],
  ] as const) {
    const it = plan({ x: 5, y: -3, width, length });
    expect(it.width / it.length).toBeCloseTo(50 / 30);
    expect(it.left).toBeGreaterThan(5);
    expect(it.top).toBeGreaterThan(-3);
    expect(it.left + it.width).toBeLessThan(5 + width);
    expect(it.top + it.length).toBeLessThan(-3 + length);
    const corner = it.at(50, 30);
    expect(corner.x).toBeCloseTo(it.left + it.width);
    expect(corner.y).toBeCloseTo(it.top + it.length);
  }
});

test("agents are smaller when there are more of them, up to a limit", () => {
  const size = (count: number) =>
    plan({ width: 14, length: 8 }, { count }).size;
  expect(size(1)).toBe(0.7);
  expect(size(400)).toBeLessThan(size(200));
  expect(size(1_000_000)).toBe(0.1);
});

test("cells have lines between them, unless there are too many", () => {
  const cells = (columns: number, rows: number) =>
    plan(
      { width: 14, length: 8 },
      { width: columns, length: rows, cells: { columns, rows } },
    );
  expect(cells(25, 15).lines()).toHaveLength(24 + 14);
  expect(cells(200, 100).lines()).toHaveLength(0);
  // Agents in cells next to each other do not touch.
  expect(cells(25, 15).size).toBeLessThan(cells(25, 15).width / 25);
});
