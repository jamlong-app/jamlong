import { expect, test } from "vitest";
import { parseCsv } from "./csv";
import { guessKind, readCell, showCell, tableFrom, wordFrom } from "./tables";

test("reads cells as people type them", () => {
  expect(readCell("dateTime", "5/1/2026 8:12")).toBe("2026-01-05 08:12");
  expect(readCell("dateTime", "2026-01-05T08:12:30")).toBe(
    "2026-01-05 08:12:30",
  );
  expect(readCell("dateTime", "31/02/2026")).toBeNull();
  expect(readCell("dateTime", "05/01/2026")).toBe("2026-01-05 00:00");
  expect(readCell("timeOfDay", "8:05")).toBe("08:05");
  expect(readCell("timeOfDay", "25:00")).toBeNull();
  expect(readCell("number", "2,5")).toBe("2.5");
  expect(readCell("whole", "2.5")).toBeNull();
  expect(readCell("yesNo", "TRUE")).toBe("yes");
  expect(readCell("time", "4h")).toBe("4 h");
  expect(readCell("time", "4")).toBeNull();
  expect(readCell("number", " ")).toBe("");
  expect(showCell("dateTime", "2026-01-05 08:12")).toBe("05/01/2026 08:12");
});

test("guesses what a column holds", () => {
  expect(guessKind(["1", "", "20"])).toBe("whole");
  expect(guessKind(["1", "2.5"])).toBe("number");
  expect(guessKind(["001", "002"])).toBe("text");
  expect(guessKind(["yes", "no"])).toBe("yesNo");
  expect(guessKind(["8:00", "17:30"])).toBe("timeOfDay");
  expect(guessKind(["40 s", "2 min"])).toBe("time");
  expect(guessKind(["", ""])).toBe("text");
});

test("makes a table from a file of a spreadsheet", () => {
  const file =
    'Order No.;Arrives;Lines;Lines\nA1;05/01/2026 08:12;3;1,5\n"A;2";05/01/2026 09:00;4;2';
  const table = tableFrom(parseCsv(file));
  expect(table?.columns).toEqual([
    { id: "c1", name: "order_no", holds: "text", key: true },
    { id: "c2", name: "arrives", holds: "dateTime" },
    { id: "c3", name: "lines", holds: "whole" },
    { id: "c4", name: "lines_2", holds: "number" },
  ]);
  expect(table?.rows).toEqual([
    ["A1", "2026-01-05 08:12", "3", "1.5"],
    ["A;2", "2026-01-05 09:00", "4", "2"],
  ]);
  expect(tableFrom([["only", "names"]])).toBeNull();
  expect(wordFrom("2nd wave", [], "table")).toBe("nd_wave");
  expect(wordFrom("สินค้า", ["table"], "table")).toBe("table_2");
});
