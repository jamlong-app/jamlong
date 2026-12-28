import { describe, expect, test } from "vitest";
import { type FloorPath, lanesOf, middleOf } from "./lanes";

const path = (
  ends: FloorPath["ends"],
  more: Partial<FloorPath> = {},
): FloorPath => ({
  ...{ id: "p", ends, oneWay: false, narrow: false, width: 3 },
  ...more,
});

describe("lanes", () => {
  const [a, b, c, d] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 20, y: 10 },
  ] as const;

  test("only a path for both directions has two", () => {
    const paths = [
      path([a, b]),
      path([c, b], { oneWay: true }),
      path([c, d], { narrow: true }),
    ];
    const way = [{ x: 4, y: 2 }, { x: 4, y: 0 }, b, c, { x: 18, y: 10 }];
    // Beside the paths, along each of them, and nothing for the last point.
    expect(lanesOf(paths, way)).toEqual([0, 0.75, 0, 0]);
  });

  test("a vehicle stands behind the line at which it stops", () => {
    // 2 m long, on a way of 20 m, and its front may go to 12 m.
    expect(middleOf(0.6, 20, 1)).toBe(11);
    // It begins and ends with all of it on the way.
    expect(middleOf(0, 20, 1)).toBe(1);
    expect(middleOf(1, 20, 1)).toBe(19);
    expect(middleOf(1, 1, 1)).toBe(0.5);
  });
});
