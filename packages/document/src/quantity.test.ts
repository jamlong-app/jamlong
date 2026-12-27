import schema from "@jamlong/schema-types/model.schema.json";
import { expect, test } from "vitest";
import { STANDARD_SPEED } from "./document";
import {
  parseClock,
  parseCount,
  parseMetres,
  parsePercent,
  parseQuantity,
  periodOf,
  showClock,
  showQuantity,
} from "./quantity";

test("reads values with units, and refuses a number without one", () => {
  expect(parseQuantity("90 s", "time")).toEqual({ value: 90, unit: "s" });
  expect(parseQuantity("1,5min", "time")).toEqual({ value: 1.5, unit: "min" });
  expect(parseQuantity("1.2 m/s", "speed")).toEqual({
    value: 1.2,
    unit: "m/s",
  });
  for (const wrong of ["5", "", "5 m", "-5 min", "five min", "1e5 s"]) {
    expect(parseQuantity(wrong, "time")).toBeNull();
  }
  // A plain number is the other way round.
  const three = { value: 3, unit: "" } as const;
  expect(parseQuantity(" 3 ", "number")).toEqual(three);
  expect(showQuantity(three)).toBe("3");
  expect(parseQuantity("3 min", "number")).toBeNull();
  expect(parseQuantity("", "number")).toBeNull();
});

test("reads sizes, numbers and percentages", () => {
  expect(parseMetres("2.5")).toBe(2.5);
  expect(parseMetres("-3 m")).toBe(-3);
  expect(parseMetres("3 km")).toBeNull();
  expect(parseCount("3", 1)).toBe(3);
  expect(parseCount("0", 1)).toBeNull();
  expect(parseCount("2.5", 1)).toBeNull();
  expect(parsePercent("0%")).toBe(0);
  expect(parsePercent("12.5")).toBe(12.5);
  expect(parsePercent("101%")).toBeNull();
});

test("reads and shows times of day, also over midnight", () => {
  expect(parseClock("9:15:30.25")).toBe(33330.25);
  expect(parseClock("24:01")).toBeNull();
  expect(showClock(33330.25)).toBe("09:15:30.250");
  expect(showClock(86400 + 60, false)).toBe("00:01");
  expect(periodOf({ start: "22:00", stop: "06:00" }).length).toBe(8 * 3600);
  expect(periodOf({ start: "08:00", stop: "08:00" }).length).toBe(86400);
});

test("knows the standard speed of the schema", () => {
  expect(schema.$defs.Connection.properties.speed.default).toEqual(
    STANDARD_SPEED,
  );
});
