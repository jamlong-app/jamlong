import type { BlockSpec } from "@jamlong/schema-types";
import blockSpecs from "@jamlong/schema-types/block-specs.json";
import { expect, test } from "vitest";
import type { FloorBlock } from "./floor";
import { machineAt, type Rack, RackPlan } from "./racks";

const rack: Rack = {
  ...{ sides: 2, bays: 10, levels: 4, width: 1, height: 1.5 },
  machines: { count: 1, across: 2, up: 0.5, liftsWhileMoving: true },
};
const plan = (change: Partial<Rack> = {}, width = 10) => {
  const all = blockSpecs as unknown as BlockSpec[];
  const spec = all.find(({ kind }) => kind === "storage");
  const place = { x: 0, y: 0, width, length: 3 };
  return new RackPlan({ spec, place } as FloorBlock, { ...rack, ...change });
};

test("places are counted over the sides, along the aisle, then upwards", () => {
  const it = plan();
  const [first, across, along, above] = [0, 1, 2, 20].map((n) => it.spot(n));
  expect(across?.x).toBe(first?.x);
  expect(across?.y).toBeGreaterThan(first?.y ?? 0);
  expect(along?.y).toBe(first?.y);
  expect((along?.x ?? 0) - (first?.x ?? 0)).toBeCloseTo((10 - 1.95) / 10);
  expect(above).toMatchObject({ x: first?.x, y: first?.y });
  expect((above?.z ?? 0) - (first?.z ?? 0)).toBeCloseTo(1.5);
});

test("every place is inside the object and none is there twice", () => {
  for (const it of [plan(), plan({ sides: 1 }), plan({}, 6)]) {
    const count = it.rack.sides * 40;
    const all = Array.from({ length: count }, (_, i) => it.spot(i));
    for (const { x, y } of all) {
      expect(x).toBeGreaterThan(it.left);
      expect(x).toBeLessThan(it.right);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(3);
    }
    const keys = all.map(({ x, y, z }) => `${x} ${y} ${z}`);
    expect(new Set(keys).size).toBe(count);
  }
});

test("orders are drawn smaller in small places, and long racks keep their tile", () => {
  expect(plan().size).toBe(1);
  expect(plan({ bays: 100, width: 0.1 }).size).toBeLessThan(0.15);
  expect(plan({ height: 0.3 }).tall).toBeCloseTo((0.85 * 0.3) / 0.58);
  expect(plan({}, 40).left).toBe(plan().left);
});

test("a crane moves and lifts at once", () => {
  // 8 m at 2 m/s and 3 m at 0.5 m/s: there after 4 s, and up after 6 s.
  const crane = { count: 1, across: 2, up: 0.5, liftsWhileMoving: true };
  const at = (s: number) => machineAt({ x: 0, y: 0 }, { x: 8, y: 3 }, s, crane);
  expect(at(-1)).toEqual({ x: 0, y: 0 });
  expect(at(2)).toEqual({ x: 4, y: 1 });
  expect(at(5)).toEqual({ x: 8, y: 2.5 });
  expect(at(6)).toEqual({ x: 8, y: 3 });
  expect(at(99)).toEqual({ x: 8, y: 3 });
});

test("a truck lowers, drives, and lifts", () => {
  // Down 1 m in 2 s, 6 m back in 3 s, and up 2 m in 4 s.
  const truck = { count: 1, across: 2, up: 0.5, liftsWhileMoving: false };
  const at = (s: number) => machineAt({ x: 8, y: 1 }, { x: 2, y: 2 }, s, truck);
  expect(at(1)).toEqual({ x: 8, y: 0.5 });
  expect(at(3)).toEqual({ x: 6, y: 0 });
  expect(at(5)).toEqual({ x: 2, y: 0 });
  expect(at(7)).toEqual({ x: 2, y: 1 });
  expect(at(9)).toEqual({ x: 2, y: 2 });
  // In front of the same bay it only lifts.
  const above = machineAt({ x: 2, y: 1 }, { x: 2, y: 2 }, 1, truck);
  expect(above).toEqual({ x: 2, y: 1.5 });
});
