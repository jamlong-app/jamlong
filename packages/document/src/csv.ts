// Tables as CSV: what spreadsheets write and read.

import type { ScheduleTime } from "@jamlong/schema-types";
import { parseClock, showClock } from "./quantity";

export type Cell = string | number | null | undefined;

/** Text that a spreadsheet would run as a formula. */
const FORMULA = /^[=+\-@\t\r]/;

function cell(value: Cell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number")
    return Number.isFinite(value) ? `${value}` : "";
  const safe = FORMULA.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Lines end as RFC 4180 says. */
export const toCsv = (rows: Cell[][]): string =>
  rows.map((row) => `${row.map(cell).join(",")}\r\n`).join("");

/**
 * Rows of a file from any spreadsheet, without those that are empty. In many
 * countries they write semicolons, since the comma is in their numbers.
 */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const [first = ""] = clean.split(/\r?\n/);
  const count = (mark: string) => first.split(mark).length;
  const mark = [",", ";", "\t"].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let isQuoted = false;
  const endCell = () => {
    row.push(value.trim());
    value = "";
  };
  const endRow = () => {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < clean.length; i++) {
    const letter = clean[i] as string;
    if (isQuoted) {
      if (letter !== '"') value += letter;
      else if (clean[i + 1] === '"') {
        value += '"';
        i++;
      } else isQuoted = false;
    } else if (letter === '"' && value.trim() === "") {
      isQuoted = true;
      value = "";
    } else if (letter === mark) endCell();
    else if (letter === "\n") endRow();
    else if (letter !== "\r") value += letter;
  }
  endRow();
  return rows;
}

/** Times of the day with a number each. Other rows, such as a title, are left out. */
export const timesFrom = (rows: string[][]): ScheduleTime[] =>
  rows.flatMap(([time = "", number = ""]) => {
    const clock = parseClock(time);
    const level = Number(number.replace(",", "."));
    const isGood =
      clock !== null && clock < 86400 && number !== "" && level >= 0;
    return isGood
      ? [{ from: clock % 60 ? time : showClock(clock, false), level }]
      : [];
  });
