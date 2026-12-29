// Reads databases and files outside the model. SQLite does the work in memory,
// on a copy of the file, so nothing here can change the file itself.
import {
  guessKind,
  MOST_ROWS,
  parseCsv,
  readCell,
  tableFrom,
  wordFrom,
} from "@jamlong/document";
import type { Column, ColumnKind, DatabaseSystem } from "@jamlong/schema-types";
import type { Database, SqlJsStatic } from "sql.js";

/** Rows of a table that are shown before anybody copies it. */
export const FIRST_ROWS = 200;

export interface OutsideColumn {
  /** Its name in the database. */
  name: string;
  /** Its type as the database writes it. Empty if it has none. */
  native: string;
  key: boolean;
  required: boolean;
  /** As the database writes it. */
  default: string;
  /** What a copy makes of it. */
  copy: Column;
}

export interface OutsideTable {
  name: string;
  /** All that it has, also those that are not in `first`. */
  count: number;
  columns: OutsideColumn[];
  /** Texts as a copy would have them. */
  first: string[][];
}

export interface Outside {
  tables: OutsideTable[];
  /** The last changes may be in a second file, which SQLite keeps beside it. */
  mayBeOld: boolean;
}

export interface Copied {
  columns: Column[];
  rows: string[][];
}

/** Why it did not work. The words for people are in the studio. */
export type DataProblem =
  /** Not a database, or one that is encrypted. */
  | { is: "wrongFile"; file: string }
  | { is: "noRows"; file: string }
  | { is: "notText"; file: string }
  | { is: "noTables" }
  | { is: "noTable"; table: string }
  /** `says` is from SQLite. */
  | { is: "condition"; says: string }
  | { is: "tooMany"; count: number }
  | { is: "tooLarge"; file: string }
  /** The file was changed or moved after somebody chose it. */
  | { is: "gone" }
  | { is: "tooSlow" }
  | { is: "closed" }
  | { is: "failed"; says: string };

export class DataError extends Error {
  readonly problem: DataProblem;
  constructor(problem: DataProblem) {
    super(problem.is);
    this.problem = problem;
  }
}

export interface DataFile {
  name: string;
  bytes: Uint8Array;
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
const says = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

type Value = bigint | number | string | Uint8Array | null;

/** Whole numbers come as `bigint`, so that long ones keep all their digits. */
function all(db: Database, sql: string, values: string[] = []): Value[][] {
  const statement = db.prepare(sql);
  const get = statement.get as unknown as (
    values: null,
    how: { useBigInt: boolean },
  ) => Value[];
  try {
    statement.bind(values);
    const rows: Value[][] = [];
    while (statement.step()) {
      rows.push(get.call(statement, null, { useBigInt: true }));
    }
    return rows;
  } finally {
    statement.free();
  }
}

function textOf(value: Value, native: string): string {
  if (value === null || value instanceof Uint8Array) return "";
  const text = `${value}`;
  if (/bool/i.test(native) && /^[01]$/.test(text)) {
    return text === "1" ? "yes" : "no";
  }
  if (typeof value === "string") {
    // Parts of a second, and the zone if it is that of Greenwich.
    return value.replace(
      /^((?:\d{4}-\d\d-\d\d[ T])?\d\d:\d\d(?::\d\d)?)(?:\.\d+)?(?:Z|\+00:?00)?$/,
      "$1",
    );
  }
  return /\de/.test(text)
    ? value.toLocaleString("en-US", {
        ...{ useGrouping: false, maximumFractionDigits: 20 },
      })
    : text;
}

/** What a column holds: what the database says, and what is in it. */
function kindOf(native: string, texts: string[]): ColumnKind {
  const isWord = /char|clob|text/i.test(native);
  const isNumber = /real|floa|doub|num|dec/i.test(native);
  if (!texts.some(Boolean)) {
    if (isWord) return "text";
    if (/bool/i.test(native)) return "yesNo";
    if (isNumber) return "number";
    return /int/i.test(native) ? "whole" : "text";
  }
  const found = guessKind(texts);
  if (isWord && (found === "whole" || found === "number")) return "text";
  return isNumber && found === "whole" ? "number" : found;
}

/** The value that new rows get, unless the database computes it. */
function defaultOf(sql: string, holds: ColumnKind, native: string): string {
  const word = /^'((?:[^']|'')*)'$/.exec(sql)?.[1];
  const isPlain = /^[-+]?[\d.]+$|^(true|false)$/i.test(sql);
  if (word === undefined && !isPlain) return "";
  const text = word?.replaceAll("''", "'") ?? sql;
  return readCell(holds, textOf(text, native)) ?? "";
}

const isUnique = (cells: string[]) =>
  cells.every(Boolean) && new Set(cells).size === cells.length;

interface Known {
  name: string;
  native: string;
  key: boolean;
  required: boolean;
  default: string;
}

/** Columns and rows as a model has them. */
function toModel(known: Known[], values: Value[][]): Copied {
  const texts = known.map(({ native }, i) =>
    values.map((row) => textOf(row[i] ?? null, native)),
  );
  const names: string[] = [];
  const keys = known.filter((it) => it.key);
  const columns = known.map((it, i): Column => {
    const cells = texts[i] ?? [];
    const holds = kindOf(it.native, cells);
    const name = wordFrom(it.name, names, `column_${i + 1}`);
    names.push(name);
    // Several together tell the rows apart in some tables. A model has one.
    const mayBeKey =
      keys.length > 0
        ? keys.length === 1 && it.key
        : i === 0 && (holds === "text" || holds === "whole");
    const standard = defaultOf(it.default, holds, it.native);
    return {
      ...{ id: `c${i + 1}`, name, holds },
      ...(mayBeKey && isUnique(cells) && { key: true }),
      ...((it.required || it.key) &&
        cells.every(Boolean) && { required: true }),
      ...(standard && { default: standard }),
    };
  });
  return {
    columns,
    rows: values.map((_, row) =>
      columns.map(({ holds = "text" }, i) => {
        const text = texts[i]?.[row] ?? "";
        return readCell(holds, text) ?? text;
      }),
    ),
  };
}

const SQLITE = "SQLite format 3\0";

function openSqlite(SQL: SqlJsStatic, { name, bytes }: DataFile) {
  const isIt = [...SQLITE].every((it, i) => bytes[i] === it.charCodeAt(0));
  if (!isIt) throw new DataError({ is: "wrongFile", file: name });
  // Bytes 18 and 19 say that changes are first written to a second file. That
  // needs shared memory, which there is none of here.
  const mayBeOld = bytes[18] === 2 || bytes[19] === 2;
  if (mayBeOld) bytes.fill(1, 18, 20);
  return { db: new SQL.Database(bytes), mayBeOld };
}

const affinities: Partial<Record<ColumnKind, string>> = {
  whole: "INTEGER",
  number: "REAL",
};

/** Spreadsheets write "Unicode text" with two bytes for each letter. */
function textIn({ name, bytes }: DataFile): string {
  const [a, b] = bytes;
  const kind =
    a === 0xff && b === 0xfe
      ? "utf-16le"
      : a === 0xfe && b === 0xff
        ? "utf-16be"
        : "utf-8";
  const text = new TextDecoder(kind).decode(bytes);
  if (text.includes("\0")) throw new DataError({ is: "notText", file: name });
  return text;
}

/** Each file as one table, so that conditions work there as well. */
function openCsv(SQL: SqlJsStatic, files: DataFile[]) {
  const db = new SQL.Database();
  const names: string[] = [];
  db.exec("BEGIN");
  for (const it of files) {
    const { name: file } = it;
    const made = tableFrom(parseCsv(textIn(it)));
    if (!made) throw new DataError({ is: "noRows", file });
    const name = wordFrom(file.replace(/\.\w+$/, ""), names, "table");
    names.push(name);
    const columns = made.columns.map(
      (it) => `${quoted(it.name)} ${affinities[it.holds ?? "text"] ?? "TEXT"}`,
    );
    db.exec(`CREATE TABLE ${quoted(name)} (${columns.join(", ")})`);
    const marks = columns.map(() => "?").join(", ");
    const add = db.prepare(`INSERT INTO ${quoted(name)} VALUES (${marks})`);
    for (const row of made.rows) add.run(row.map((it) => it || null));
    add.free();
  }
  db.exec("COMMIT");
  return { db, mayBeOld: false };
}

interface From {
  table: string;
  order: string;
}

// A comment at the end of the condition stops at the new line.
const onlyWhere = (where: string) => (where.trim() ? `WHERE (${where}\n)` : "");

/** An open database. `close` gives its memory back. */
export class OpenData {
  readonly outside: Outside;
  readonly #db: Database;
  readonly #tables = new Map<string, { known: Known[]; from: From }>();

  constructor(SQL: SqlJsStatic, system: DatabaseSystem, files: DataFile[]) {
    const [first] = files;
    if (!first) throw new DataError({ is: "noTables" });
    const { db, mayBeOld } =
      system === "sqlite" ? openSqlite(SQL, first) : openCsv(SQL, files);
    this.#db = db;
    try {
      this.outside = { tables: this.#list(), mayBeOld };
    } catch (error) {
      db.close();
      // It began like a database, but the rest is damaged or encrypted.
      throw new DataError({
        is: "wrongFile",
        file: `${first.name}: ${says(error)}`,
      });
    }
    if (this.outside.tables.length === 0) {
      db.close();
      throw new DataError({ is: "noTables" });
    }
  }

  #list(): OutsideTable[] {
    const list = all(
      this.#db,
      `SELECT name, type, wr FROM pragma_table_list
        WHERE schema = 'main' AND type IN ('table', 'view', 'virtual')
          AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
        ORDER BY name`,
    );
    return list.flatMap(([name, type, isWithoutRow]) => {
      try {
        return [this.#look(`${name}`, type === "table" && !isWithoutRow)];
      } catch {
        // Made with an extension that is not here.
        return [];
      }
    });
  }

  #look(name: string, hasNumbers: boolean): OutsideTable {
    const db = this.#db;
    const known = all(
      db,
      // Hidden columns are no part of `SELECT *`.
      `SELECT name, type, pk, "notnull", dflt_value
        FROM pragma_table_xinfo(?) WHERE hidden <> 1 ORDER BY cid`,
      [name],
    ).map(
      ([name, native, key, required, standard]): Known => ({
        ...{ name: `${name}`, native: `${native ?? ""}` },
        ...{ key: Boolean(key), required: Boolean(required) },
        default: `${standard ?? ""}`,
      }),
    );
    // The same order every time, so that the same rows make the same model.
    const from = {
      table: quoted(name),
      order: hasNumbers ? "ORDER BY rowid" : "",
    };
    this.#tables.set(name, { known, from });
    const first = this.#rows(from, "", FIRST_ROWS);
    const { columns, rows } = toModel(known, first);
    return {
      ...{ name, count: this.#count(from, ""), first: rows },
      columns: known.map((it, i) => ({ ...it, copy: columns[i] as Column })),
    };
  }

  #count({ table }: From, where: string) {
    const sql = `SELECT count(*) FROM ${table} ${onlyWhere(where)}`;
    return Number(all(this.#db, sql)[0]?.[0]);
  }

  #rows({ table, order }: From, where: string, most: number) {
    const only = onlyWhere(where);
    return all(
      this.#db,
      `SELECT * FROM ${table} ${only} ${order} LIMIT ${most}`,
    );
  }

  copy(name: string, where: string): Copied {
    const table = this.#tables.get(name);
    if (!table) throw new DataError({ is: "noTable", table: name });
    const { from, known } = table;
    let count: number;
    let rows: Value[][];
    try {
      count = this.#count(from, where);
      rows = count > MOST_ROWS ? [] : this.#rows(from, where, MOST_ROWS);
    } catch (error) {
      const is = where.trim() ? "condition" : "failed";
      throw new DataError({ is, says: says(error) });
    }
    if (count > MOST_ROWS) throw new DataError({ is: "tooMany", count });
    return toModel(known, rows);
  }

  close() {
    this.#db.close();
  }
}
