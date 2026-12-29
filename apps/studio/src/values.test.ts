import { expect, test } from "vitest";
import { valuesFrom } from "./ValueFields";

const time = { dimension: "time" } as const;

test("a list of measured times becomes values with shares", () => {
  const rows = [
    ["Time", "Share"],
    ["5 min", "50"],
    ["2,5 min", "30"],
    ["8 min"],
  ];
  expect(valuesFrom(rows, time)).toEqual([
    ...["2.5 min", "30", "5 min", "50", "8 min", "1"],
  ]);
});

test("the same value counts once for each line, in minutes without a unit", () => {
  expect(valuesFrom([["90"], ["60"], ["90"]], time)).toEqual([
    ...["60 min", "1", "90 min", "2"],
  ]);
  expect(valuesFrom([["3"], ["1"]], { dimension: "number" })).toEqual([
    ...["1", "1", "3", "1"],
  ]);
  expect(valuesFrom([["hello"], [""]], time)).toEqual([]);
});
