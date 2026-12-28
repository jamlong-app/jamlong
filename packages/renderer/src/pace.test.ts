import { expect, test } from "vitest";
import { Pace } from "./pace";

/** A computer that needs `base` ms for each frame and `each` ms for 1,000 orders. */
function draw(
  pace: Pace,
  seconds: number,
  { base = 0, each = 0, orders = 20_000, screen = 1000 / 60 },
) {
  const seen: (number | null)[] = [];
  for (let time = 0; time < seconds * 1000; ) {
    const shown = Math.min(orders, pace.most ?? orders);
    const work = base + (each * shown) / 1000;
    const ms = Math.max(screen, work);
    if (pace.add(ms, work / 2, shown)) seen.push(pace.most);
    time += ms;
  }
  return seen;
}

test("leaves a quick computer alone", () => {
  const pace = new Pace();
  expect(draw(pace, 60, { each: 0.2 })).toEqual([]);
  expect(pace.most).toBeNull();
});

test("shows fewer orders on a slow one, until frames are smooth", () => {
  const pace = new Pace();
  // 20,000 orders take 100 ms.
  const seen = draw(pace, 6, { each: 5 });
  expect(seen).toEqual([10_000, 5000]);
});

test("tries more after a while, and less often if that was too much", () => {
  const pace = new Pace();
  const seen = draw(pace, 120, { each: 5 });
  expect(seen.slice(0, 2)).toEqual([10_000, 5000]);
  // Each try ends after a second.
  expect(new Set(seen)).toEqual(new Set([10_000, 5000]));
  expect(seen.length).toBeLessThan(14);
  // Later nothing else is slow, and all of them come back.
  draw(pace, 600, { each: 0.1 });
  expect(pace.most).toBeNull();
});

test("adapts while a run still fills up", () => {
  const pace = new Pace();
  for (let orders = 1000; orders <= 20_000; orders += 1000) {
    draw(pace, 0.5, { base: 75, each: 24, orders });
  }
  expect(pace.most).toBeLessThanOrEqual(1250);
});

test("does not take orders away if something else is slow", () => {
  const pace = new Pace();
  // The screen itself shows only 30 frames per second.
  const seen = draw(pace, 25, { screen: 1000 / 30 });
  expect(seen).toEqual([10_000, null]);
});

test("without a graphics card a few orders stay", () => {
  const pace = new Pace();
  draw(pace, 60, { base: 75, each: 24, orders: 10_000 });
  expect(pace.most).toBeGreaterThanOrEqual(500);
  expect(pace.most).toBeLessThanOrEqual(1250);
});

test("a hidden page says nothing", () => {
  const pace = new Pace();
  for (let i = 0; i < 100; i++) pace.add(60_000, 1, 20_000);
  expect(pace.most).toBeNull();
});
