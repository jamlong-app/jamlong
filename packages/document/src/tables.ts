// Tables of data: what a cell can hold, and tables from the files of others.
import type {
  Column,
  ColumnKind,
  ModelDocument,
  Table,
} from "@jamlong/schema-types";
import { shortName } from "./logic";
import { parseQuantity, showQuantity } from "./quantity";

export const columnKinds = [
  ...(["text", "whole", "number", "time"] as const),
  ...(["dateTime", "timeOfDay", "yesNo"] as const),
] satisfies ColumnKind[];

/** The rows that the engine reads, see `MOST_ROWS` in `sim-compiler`. */
export const MOST_ROWS = 100_000;

const two = (text: string) => text.padStart(2, "0");

function clockIn(text: string): string | null {
  const [, h = "", m = "", s] =
    /^(\d{1,2}):(\d\d)(?::(\d\d))?$/.exec(text) ?? [];
  if (!h || Number(h) > 23 || Number(m) > 59 || Number(s ?? 0) > 59)
    return null;
  return `${two(h)}:${m}${s && s !== "00" ? `:${s}` : ""}`;
}

/** A date as people write it here, or as files have it. */
function dateIn(text: string): string | null {
  const [, day, month, year] =
    /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(text) ?? [];
  const date = day
    ? `${year}-${two(month ?? "")}-${two(day)}`
    : (/^\d{4}-\d\d-\d\d$/.exec(text)?.[0] ?? "");
  const found = new Date(`${date}T00:00:00Z`);
  // 31/02 would become a day in March.
  const isThere =
    !Number.isNaN(found.getTime()) && found.toISOString().startsWith(date);
  return date && isThere ? date : null;
}

const read: Record<ColumnKind, (typed: string) => string | null> = {
  text: (typed) => typed,
  whole: (typed) => (/^-?\d+$/.test(typed) ? `${Number(typed)}` : null),
  number: (typed) => {
    const plain = typed.replace(/^(-?\d+),(\d+)$/, "$1.$2");
    return /^-?(\d+\.?\d*|\.\d+)$/.test(plain) ? `${Number(plain)}` : null;
  },
  time: (typed) => {
    // A number on its own could be minutes or seconds.
    const found = /[a-z]/i.test(typed) ? parseQuantity(typed, "time") : null;
    return found && found.value >= 0 ? showQuantity(found) : null;
  },
  dateTime: (typed) => {
    const [first = "", rest = "00:00"] = typed.split(/[ T]+/);
    const [date, clock] = [dateIn(first), clockIn(rest.replace(/Z$/, ""))];
    return date && clock ? `${date} ${clock}` : null;
  },
  timeOfDay: clockIn,
  yesNo: (typed) => {
    const word = typed.toLowerCase();
    if (["yes", "true", "y"].includes(word)) return "yes";
    return ["no", "false", "n"].includes(word) ? "no" : null;
  },
};

/** What the model keeps for what somebody typed. Null if that is wrong. */
export function readCell(kind: ColumnKind, typed: string): string | null {
  const text = typed.trim();
  return text ? read[kind](text) : "";
}

/** A cell for people: files have dates from the largest part to the smallest. */
export function showCell(kind: ColumnKind, text: string): string {
  if (kind !== "dateTime") return text;
  const [, year, month, day, clock] =
    /^(\d{4})-(\d\d)-(\d\d)[ T](.+)$/.exec(text) ?? [];
  return year ? `${day}/${month}/${year} ${clock}` : text;
}

const guesses = [
  ...(["yesNo", "whole", "number", "timeOfDay", "dateTime", "time"] as const),
] satisfies ColumnKind[];

/** What all of these are. Empty ones say nothing. */
export function guessKind(values: string[]): ColumnKind {
  const some = values.map((it) => it.trim()).filter(Boolean);
  // Numbers such as 00123 name something, and would lose their zeros. Those
  // with 16 digits would lose the last ones.
  const isCode = some.some(
    (it) => (/^0\d/.test(it) && !it.includes(":")) || /^-?\d{16,}$/.test(it),
  );
  if (some.length === 0) return "text";
  const fits = (kind: ColumnKind) =>
    some.every((it) => readCell(kind, it) !== null);
  const found = guesses.find(fits) ?? "text";
  const isNumber = found === "whole" || found === "number";
  return isCode && isNumber ? "text" : found;
}

/** A name for formulas from any text, which is new among the others. */
export function wordFrom(name: string, others: string[], usual: string) {
  const word =
    shortName(name) ?? shortName(name.replace(/^[^a-z]+/i, "")) ?? usual;
  let next = word;
  for (let n = 2; others.includes(next); n++) next = `${word}_${n}`;
  return next;
}

/** The model without where its tables are from, which never changes a result. */
export function withoutOrigins<M extends ModelDocument>(
  model: M,
): Omit<M, "databases"> {
  const { databases: _, ...rest } = model;
  const tables = Object.entries(model.tables ?? {});
  if (!tables.some(([, it]) => it.copy)) return rest;
  return {
    ...rest,
    tables: Object.fromEntries(
      tables.map(([id, { copy: _, ...it }]) => [id, it]),
    ),
  };
}

/** A table from the rows of a file, the first of which has the names. */
export function tableFrom(
  rows: string[][],
): Pick<Required<Table>, "columns" | "rows"> | null {
  const [names = [], ...data] = rows;
  if (data.length === 0 || names.length === 0) return null;
  const columns: Column[] = [];
  names.forEach((name, i) => {
    const others = columns.map((it) => it.name);
    const holds = guessKind(data.map((row) => row[i] ?? ""));
    columns.push({
      ...{ id: `c${i + 1}`, holds },
      name: wordFrom(name, others, `column_${i + 1}`),
    });
  });
  // The first one is most often what tells the rows apart.
  const [first] = columns;
  const keys = data.map((row) => row[0] ?? "");
  const isKey =
    ["text", "whole"].includes(first?.holds ?? "") &&
    keys.every(Boolean) &&
    new Set(keys).size === keys.length;
  if (first && isKey) first.key = true;
  return {
    columns,
    rows: data.map((row) =>
      columns.map(
        ({ holds = "text" }, i) => readCell(holds, row[i] ?? "") ?? "",
      ),
    ),
  };
}
