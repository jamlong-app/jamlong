import schema from "@jamlong/schema-types/model.schema.json";
import { expect, test } from "vitest";
import { STANDARD_SPEED } from "./document";
import {
  parseClock,
  parseCount,
  parseMetres,
  parsePercent,
  parsePoint,
  parseQuantity,
  showClock,
  showNumber,
  showPoint,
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
});

test("knows the standard speed of the schema", () => {
  expect(schema.$defs.Connection.properties.speed.default).toEqual(
    STANDARD_SPEED,
  );
});

test("a place is one value with two numbers", () => {
  const place = { x: 4, y: 24.5 };
  for (const text of ["(4, 24.5)", "4,24.5", " 4  24.5 ", "4 m, 24.5 m"]) {
    expect(parsePoint(text), text).toEqual(place);
  }
  expect(parsePoint("4,5; -2")).toEqual({ x: 4.5, y: -2 });
  for (const text of ["", "4", "(4, 24", "4, 24, 3", "4, b", "4, 24 km"]) {
    expect(parsePoint(text), text).toBeNull();
  }
  expect(showPoint(place)).toBe("(4, 24.5)");
  expect(parsePoint(showPoint({ x: -0.1 - 0.2, y: 3 }))).toEqual({
    ...{ x: -0.3, y: 3 },
  });
});

test("results never lose digits before the point", () => {
  const say = (value: number) => showNumber(value, 3);
  expect([0, 0.012345, 1.2345, 123.45].map(say)).toEqual([
    "0",
    "0.0123",
    "1.23",
    "123",
  ]);
  expect([999.6, 1234.5, 151_158.5, -12_345].map(say)).toEqual([
    "1000",
    "1235",
    "151159",
    "-12345",
  ]);
});
