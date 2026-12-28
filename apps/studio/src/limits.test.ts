import { expect, test } from "vitest";
import { isReadable, limitKeys, limitOf, limits } from "./limits";

test("a limit never passes its hard cap, whatever was saved", () => {
  for (const key of limitKeys) {
    const { least, standard, most } = limits[key];
    expect(limitOf({}, key)).toBe(standard);
    expect(limitOf(undefined, key)).toBe(standard);
    expect(limitOf({ [key]: most * 10 }, key)).toBe(most);
    expect(limitOf({ [key]: -5 }, key)).toBe(least);
    expect(limitOf({ [key]: "many" as never }, key)).toBe(standard);
    expect(limitOf({ [key]: Number.NaN }, key)).toBe(standard);
    expect(standard).toBeGreaterThanOrEqual(least);
    expect(standard).toBeLessThanOrEqual(most);
  }
});

test("the output does not go on and off around its limit", () => {
  expect(isReadable(500, 500, true)).toBe(true);
  expect(isReadable(501, 500, true)).toBe(false);
  expect(isReadable(450, 500, false)).toBe(false);
  expect(isReadable(400, 500, false)).toBe(true);
});
