import { expect, test } from "vitest";
import { readGlb, writeGlb } from "./glb";
import { cellsUnder, heatColor, tripHeat } from "./heat";
import { starterModels } from "./models";

const shape = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, 0]),
  colors: new Uint16Array([65535, 0, 0, 65535, 0, 9, 0, 65535, 1, 2, 3, 65535]),
  indices: new Uint32Array([0, 1, 2]),
};

test("a model survives being saved, and nothing else is read", () => {
  const file = writeGlb(shape);
  expect(readGlb(file)).toEqual(shape);
  // Also from the middle of something larger.
  const large = new Uint8Array(file.length + 5);
  large.set(file, 3);
  expect(readGlb(large.subarray(3, 3 + file.length))).toEqual(shape);

  expect(readGlb(file.subarray(0, -4))).toBeNull();
  expect(readGlb(new Uint8Array(40))).toBeNull();
  const wrong = writeGlb({ ...shape, indices: new Uint32Array([0, 1, 3]) });
  expect(readGlb(wrong)).toBeNull();
});

test("supplied models lie within their size, and stand on the floor", () => {
  for (const [name, { width, length, parts }] of Object.entries(
    starterModels,
  )) {
    for (const [x, y, z, w, l, h] of parts) {
      expect(Math.min(w, l, h), name).toBeGreaterThan(0);
      expect(z, name).toBeGreaterThanOrEqual(0);
      expect(Math.min(x, y), name).toBeGreaterThan(-0.05);
      expect(x + w, name).toBeLessThan(width + 0.05);
      expect(y + l, name).toBeLessThan(length + 0.05);
    }
  }
});

test("trips of links over the same place add up", () => {
  const link = (id: string, ...points: { x: number; y: number }[]) => ({
    ...{ id, points, turns: [], color: null, laneWidth: null },
    ...{ movedBy: null, room: null },
  });
  const [a, b, c] = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
  ];
  // The second one goes back over the first, which counts once.
  const cells = cellsUnder([link("l1", a, b), link("l2", a, b, c, b)]);
  const { spots, most } = tripHeat(cells, { l1: 10, l2: 5 });
  expect(most).toBe(15);
  const at = (x: number, y: number) =>
    spots.find((it) => it.x === x - 0.5 && it.y === y - 0.5)?.share;
  expect(at(2, 0)).toBe(1);
  expect(at(4, 2)).toBeCloseTo(1 / 3);
  expect(spots).toHaveLength(8);
  expect(tripHeat(cells, {})).toEqual({ spots: [], most: 0 });
});

test("colours go from one end to the other", () => {
  expect([0, 1, 2].map((it) => heatColor(it, false))).toEqual([
    "#fbdcc0",
    "#7d2a08",
    "#7d2a08",
  ]);
});
