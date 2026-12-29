// Changes tables of data: their columns, their rows, and rows from files.
import {
  type Doc,
  MOST_ROWS,
  readCell,
  showCell,
  tableFrom,
  usersOf,
  wordFrom,
} from "@jamlong/document";
import type { Column, ColumnKind, Fills, Table } from "@jamlong/schema-types";
import { change, define, focusSetting, undefine } from "./define";
import { pickTable } from "./files";
import { get, set } from "./store";
import { text } from "./strings";

const t = text.database;

/** The table and the column that are chosen in the Database tab. */
export function chosenTable({
  root,
  picks,
  column,
}: {
  root: Doc;
  picks: { table?: string | null };
  column: string | null;
}) {
  const id = picks.table ?? "";
  const table = root.model.tables?.[id];
  const found = table?.columns?.find((it) => it.id === column);
  return { id, table: table ?? null, column: found ?? null };
}

/** Null shows all tables. */
export const openTable = (id: string | null, column: string | null = null) =>
  set({
    picks: { ...get().picks, table: id },
    ...{ column, far: null, pageFind: "", notice: "" },
    ...(column && { dataTab: "columns" as const }),
  });

export const holdsOf = ({ holds = "text" }: Column) => holds;

const changeTable = (id: string, key: string, recipe: (it: Table) => void) =>
  change("table", id, key, (it) => {
    it.columns ??= [];
    it.rows ??= [];
    recipe(it);
  });

export const changeColumn = (
  id: string,
  column: string,
  key: string,
  recipe: (it: Column, table: Required<Table>) => void,
) =>
  changeTable(id, `${column}.${key}`, (table) => {
    const it = table.columns?.find((it) => it.id === column);
    if (it) recipe(it, table as Required<Table>);
  });

/** Why a column cannot have this name, or null after it has it. */
export function renameColumn(id: string, column: string, typed: string) {
  const name = typed.trim();
  const { definitions: d } = text;
  if (!name) return d.needsName;
  if (!/^[A-Za-z_]\w*$/.test(name)) return d.wrongWord;
  const { columns = [] } = get().root.model.tables?.[id] ?? {};
  if (columns.some((it) => it.id !== column && it.name === name)) {
    return d.isTaken;
  }
  changeColumn(id, column, "name", (it) => {
    it.name = name;
  });
  return null;
}

export function addColumn(id: string) {
  const { columns = [] } = get().root.model.tables?.[id] ?? {};
  const last = Math.max(0, ...columns.map((it) => Number(it.id.slice(1)) || 0));
  const made = `c${last + 1}`;
  const names = columns.map((it) => it.name);
  changeTable(id, "columns", (it) => {
    it.columns?.push({
      ...{ id: made, holds: "text" },
      name: wordFrom(`column_${last + 1}`, names, "column"),
    });
    for (const row of it.rows ?? []) row.push("");
  });
  openTable(id, made);
  focusSetting("name");
}

export function removeColumn(id: string, column: string) {
  const { columns = [] } = get().root.model.tables?.[id] ?? {};
  const at = columns.findIndex((it) => it.id === column);
  if (at < 0) return;
  changeTable(id, "columns", (it) => {
    it.columns?.splice(at, 1);
    for (const row of it.rows ?? []) row.splice(at, 1);
  });
  openTable(id, (columns[at + 1] ?? columns[at - 1])?.id ?? null);
}

/** Other data: cells that can be read as it stay, and all others show what is
 * wrong with them. */
export const changeHolds = (id: string, column: string, to: ColumnKind) =>
  changeColumn(id, column, "holds", (it, { columns, rows }) => {
    const at = columns.findIndex((other) => other.id === column);
    const old = holdsOf(it);
    const turn = (cell: string) => readCell(to, showCell(old, cell)) ?? cell;
    it.holds = to;
    if (it.default) it.default = turn(it.default);
    for (const row of rows) if (row[at]) row[at] = turn(row[at]);
  });

/** Only one column tells the rows apart. */
export const setKey = (id: string, column: string, isKey: boolean) =>
  changeColumn(id, column, "key", (it, { columns }) => {
    for (const other of columns) delete other.key;
    if (isKey) it.key = true;
  });

export const setRequired = (id: string, column: string, isRequired: boolean) =>
  changeColumn(id, column, "required", (it) => {
    if (isRequired) it.required = true;
    else delete it.required;
  });

/** Why a cell cannot be this, or null after it is. */
export function wrongCell(kind: ColumnKind, typed: string): string | null {
  return readCell(kind, typed) === null ? t.wrong[kind] : null;
}

export function setDefault(id: string, column: Column, typed: string) {
  const value = readCell(holdsOf(column), typed);
  if (value === null) return t.wrong[holdsOf(column)];
  changeColumn(id, column.id, "default", (it) => {
    if (value) it.default = value;
    else delete it.default;
  });
  return null;
}

const ATTRIBUTE = "attribute:";
export const fillsKey = (it: Fills | null | undefined): string =>
  !it ? "" : typeof it === "object" ? `${ATTRIBUTE}${it.attribute}` : it;

/** What a column gives an order. Nothing else in the table gives it too. */
export const setFills = (id: string, column: string, key: string) =>
  changeColumn(id, column, "fills", (it, { columns }) => {
    for (const other of columns) {
      if (key && fillsKey(other.fills) === key) delete other.fills;
    }
    if (key.startsWith(ATTRIBUTE)) {
      it.fills = { attribute: key.slice(ATTRIBUTE.length) };
    } else if (key) it.fills = key as Fills;
    else delete it.fills;
  });

export function sayFills({ root }: { root: Doc }, { fills }: Column): string {
  if (!fills) return "";
  if (typeof fills !== "object") return t.fills[fills];
  const name = root.model.attributes?.[fills.attribute]?.name;
  return `entity.${name ?? t.gone}`;
}

/* Rows */

export function setCell(id: string, row: number, at: number, typed: string) {
  const { columns = [] } = get().root.model.tables?.[id] ?? {};
  const column = columns[at];
  if (!column) return null;
  const kind = holdsOf(column);
  const value = readCell(kind, typed);
  if (value === null) return t.wrong[kind];
  changeTable(id, `rows.${row}.${column.id}`, (it) => {
    const cells = it.rows?.[row];
    if (cells) cells[at] = value;
  });
  return null;
}

export function addRow(id: string) {
  const { rows = [] } = get().root.model.tables?.[id] ?? {};
  if (rows.length >= MOST_ROWS) return set({ notice: t.tooMany });
  changeTable(id, `row.${rows.length}`, (it) => {
    it.rows?.push((it.columns ?? []).map((column) => column.default ?? ""));
  });
}

export const removeRow = (id: string, row: number) =>
  changeTable(id, `less.${row}.${Date.now()}`, (it) => {
    it.rows?.splice(row, 1);
  });

/** What uses a table keeps it from being removed. */
export function removeTable(id: string) {
  const isUsed = usersOf(get().root, id).length > 0;
  undefine("table", id);
  if (!isUsed) openTable(null);
}

/* Files */

async function readFile() {
  const file = await pickTable().catch((error) => {
    set({ notice: error instanceof Error ? error.message : t.noRows("") });
    return null;
  });
  if (!file) return null;
  const made = tableFrom(file.rows);
  if (!made) set({ notice: t.noRows(file.name) });
  else if (made.rows.length > MOST_ROWS) set({ notice: t.tooMany });
  else return { ...made, name: file.name };
  return null;
}

/** A new table from a CSV file. */
export async function addFromFile() {
  const made = await readFile();
  if (!made) return;
  const { tables = {} } = get().root.model;
  const { name, ...table } = made;
  const names = Object.values(tables).map((it) => it.name);
  const word = wordFrom(name.replace(/\.\w+$/, ""), names, "table");
  define("table", { name: word, ...table }, word);
  set({ dataTab: "rows" });
}

/** Other rows from a file. Columns with the same name stay as they are. */
export async function refillFromFile(id: string) {
  const made = await readFile();
  if (!made) return;
  changeTable(id, `file.${Date.now()}`, (it) => {
    const old = it.columns ?? [];
    let last = Math.max(0, ...old.map((c) => Number(c.id.slice(1)) || 0));
    const from = (name: string) =>
      made.columns.findIndex((c) => c.name === name);
    const added = made.columns
      .filter((c) => !old.some((other) => other.name === c.name))
      .map(({ key: _, ...c }) => ({ ...c, id: `c${++last}` }));
    const columns = [...old, ...added];
    it.rows = made.rows.map((row) =>
      columns.map((column) => {
        const at = from(column.name);
        const cell = row[at];
        if (cell === undefined) return column.default ?? "";
        const kind = made.columns[at]?.holds ?? "text";
        return readCell(holdsOf(column), showCell(kind, cell)) ?? cell;
      }),
    );
    it.columns = columns;
  });
}
