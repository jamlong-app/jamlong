import { expect, test } from "vitest";
import { bitsOf, logKinds } from "./log-kinds";

test("each kind of event has a bit of its own, which is never negative", () => {
  const all = logKinds.map((kind) => bitsOf([kind]));
  expect(all).toEqual(logKinds.map((_, i) => 2 ** i));
  expect(bitsOf([...logKinds])).toBe(2 ** logKinds.length - 1);
  // The engine reads 32 bits. More kinds need more of them there as well.
  expect(logKinds.length).toBeLessThanOrEqual(32);
});
