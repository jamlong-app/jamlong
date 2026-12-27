import { expect, test } from "vitest";
import { isAllowed, violations } from "./licences.mjs";

test.each([
  ["MIT", true],
  ["MIT OR GPL-3.0", true],
  ["(MIT OR Apache-2.0) AND Unicode-3.0", true],
  ["MIT AND GPL-3.0", false],
  ["GPL-3.0 OR MIT AND AGPL-3.0", false],
  ["(MIT", false],
  ["MIT GPL-3.0", false],
  ["Unknown", false],
  ["", false],
])("%s -> %s", (expression, expected) => {
  expect(isAllowed(expression)).toBe(expected);
});

test("exceptions cover only the named packages", () => {
  const packages = ["lightningcss", "lightningcss-win32-x64-msvc", "other"];
  expect(violations({ "MPL-2.0": packages.map((name) => ({ name })) })).toEqual(
    ["other: MPL-2.0"],
  );
  expect(violations({ "GPL-3.0": [{ name: "argparse" }] })).toEqual([
    "argparse: GPL-3.0",
  ]);
});
