import { expect, test } from "vitest";
import { parseCsv, timesFrom, toCsv } from "./csv";

test("a table comes back as it was", () => {
  const rows = [
    ["Name", "Say"],
    ['A "big" one', "one, two\nthree"],
  ];
  expect(parseCsv(toCsv(rows))).toEqual(rows);
});

test("numbers stay numbers, and text never becomes a formula", () => {
  expect(toCsv([[-1.5, "=1+1", null, Number.NaN]])).toBe("-1.5,'=1+1,,\r\n");
});

test("reads what spreadsheets write in other countries", () => {
  expect(parseCsv("\uFEFFFrom;Number\r\n08:00;1,5\r\n;\r\n")).toEqual([
    ["From", "Number"],
    ["08:00", "1,5"],
  ]);
  expect(parseCsv("08:00\t2")).toEqual([["08:00", "2"]]);
});

test("times of a schedule come from a table with or without a title", () => {
  const table = "From;Workers\n8:00;2\n12:30:00;1,5\n25:00;1\n13:00;";
  expect(timesFrom(parseCsv(table))).toEqual([
    { from: "08:00", level: 2 },
    { from: "12:30", level: 1.5 },
  ]);
});
