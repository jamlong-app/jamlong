import { readFileSync } from "node:fs";
import type { ConnectionLayout } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import { fit, toFloor, toScreen, zoomAt } from "./camera";
import { along, lengthOf, line, place, turnIndex } from "./geometry";

const fixture: {
  cases: {
    from: [number, number];
    to: [number, number];
    layout: ConnectionLayout;
    length: number;
  }[];
} = JSON.parse(
  readFileSync(
    new URL(
      "../../../crates/sim-compiler/fixtures/lines.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const footprint = { incoming: 0, model: 4, outgoing: 0, length: 2 };
const at = ([x, y]: [number, number]) => place({ x, y }, footprint);

test("links are as long as the compiler says", () => {
  for (const { from, to, layout, length } of fixture.cases) {
    expect(lengthOf(line(at(from), at(to), layout))).toBeCloseTo(length, 9);
  }
});

test("finds places along a line and the stretch for a new turning point", () => {
  const stops = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
  ];
  expect(along(stops, 0.75)).toEqual({ x: 10, y: 5, dx: 0, dy: 1 });
  expect(turnIndex({ x: 9, y: 7 }, stops)).toBe(1);
});

test("screen and floor places convert both ways, in Plan and in 3D", () => {
  for (const plan of [true, false]) {
    const view = { plan, turn: 25, zoom: 12, x: 40, y: 90 };
    const back = toFloor(view, toScreen(view, { x: 7, y: -3 }));
    expect(back.x).toBeCloseTo(7);
    expect(back.y).toBeCloseTo(-3);
    const mouse = { x: 300, y: 200 };
    const before = toFloor(view, mouse);
    const after = toFloor(zoomAt(view, 2, mouse), mouse);
    expect(after.x).toBeCloseTo(before.x);
    const size = { width: 900, height: 500 };
    const corners = [
      { x: 0, y: 0 },
      { x: 80, y: 30 },
    ];
    for (const p of corners) {
      const seen = toScreen(fit(view, corners, size), p);
      expect(seen.x).toBeGreaterThan(0);
      expect(seen.x).toBeLessThan(size.width);
      expect(seen.y).toBeGreaterThan(0);
      expect(seen.y).toBeLessThan(size.height);
    }
  }
});
