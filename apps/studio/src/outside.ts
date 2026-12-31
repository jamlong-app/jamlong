// Data outside the model: opens databases and files when somebody asks for it,
// and copies tables into the model. Nothing here opens anything by itself.
import { type Doc, readCell, showCell, wordFrom } from "@jamlong/document";
import {
  type Copied,
  DataError,
  type DataReader,
  type Outside,
  type OutsideTable,
  openData,
} from "@jamlong/engine-host/data";
import type {
  Column,
  CopyOf,
  Database,
  DatabaseSystem,
  Table,
} from "@jamlong/schema-types";
import { newId } from "./commands";
import { change, define, undefine } from "./define";
import { type Chosen, chooseFiles } from "./files";
import { get, type Studio, set, useStudio } from "./store";
import { text } from "./strings";
import { holdsOf, openTable } from "./tables";

const t = text.outside;

let reader: DataReader | null = null;
const read = () => {
  reader ??= openData();
  return reader;
};
/** The key of a database. A file that is open twice has the same IDs twice. */
const keyOf = (id: string, model = get().opened) => `${model}/${id}`;
/** Files that can be read again after a program changed them, by that key. */
const handles = new Map<string, Chosen>();

/** The database and the table that are chosen outside the model. */
export function chosenFar({
  root,
  far,
  outside,
  column,
}: Pick<Studio, "root" | "far" | "outside" | "column">) {
  const base = far && root.model.databases?.[far.database];
  if (!far || !base) return null;
  const open = outside[far.database] ?? null;
  const table = open?.tables.find((it) => it.name === far.table) ?? null;
  const found = table?.columns.find((it) => it.copy.id === column) ?? null;
  return { id: far.database, base, open, table, column: found };
}

/** Shows a database, one of its tables, or a column. */
export const openFar = (
  database: string,
  table: string | null = null,
  column: string | null = null,
) =>
  set({
    far: { database, table },
    picks: { ...get().picks, database },
    ...{ column, pageFind: "", notice: "" },
    ...(column && { dataTab: "columns" as const }),
  });

/** Tables of the model that were copied from there. */
export const copiesOf = ({ model }: Doc, database: string, table: string) =>
  Object.entries(model.tables ?? {}).filter(
    ([, { copy }]) => copy?.database === database && copy.table === table,
  );

export const sayProblem = (error: unknown): string => {
  // The browser gives a file only as it was when somebody chose it.
  if (error instanceof DOMException) return t.problems.gone;
  if (!(error instanceof DataError)) return t.problems.failed(String(error));
  const { problem: it } = error;
  const p = t.problems;
  switch (it.is) {
    case "wrongFile":
    case "noRows":
    case "notText":
    case "tooLarge":
      return p[it.is](it.file);
    case "noTable":
      return p.noTable(it.table);
    case "tooMany":
      return p.tooMany(it.count);
    case "condition":
    case "failed":
      return p[it.is](it.says);
    default:
      return p[it.is];
  }
};

/** Tells what went wrong. All databases are closed after one that took too long. */
function fail(error: unknown) {
  const isOver = error instanceof DataError && error.problem.is === "tooSlow";
  set({ notice: sayProblem(error), ...(isOver && { outside: {} }) });
  if (!isOver) return;
  set(({ models }) => ({
    models: models.map((it) =>
      it.held ? { ...it, held: { ...it.held, outside: {} } } : it,
    ),
  }));
}

const keep = (id: string, chosen: Chosen, outside: Outside) => {
  handles.set(keyOf(id), chosen);
  set((s) => ({ outside: { ...s.outside, [id]: outside } }));
};

/** Opens files to see whether that works. Connect takes them over by the ID. */
export async function tryFiles(system: DatabaseSystem, chosen: Chosen) {
  const id = newId();
  const key = keyOf(id);
  const outside = await read().open(key, system, chosen.files);
  return { id, key, system, chosen, outside };
}
export type Tried = Awaited<ReturnType<typeof tryFiles>>;

export const letGo = ({ key }: Tried) => void read().close(key);

/** Adds a database that was opened to the model. */
export function connectTo({ id, system, chosen, outside }: Tried) {
  const files = chosen.files.map((it) => it.name);
  const name = files.length === 1 ? (files[0] ?? "") : t.systems.csv;
  define("database", { name, system, files }, name, id);
  keep(id, chosen, outside);
  openFar(id);
  set({ notice: oldNote(id) });
}

/** What to know about a database whose latest changes may be missing. */
function oldNote(id: string): string {
  const { outside, root } = get();
  const [file = ""] = root.model.databases?.[id]?.files ?? [];
  return outside[id]?.mayBeOld ? t.mayBeOld(file) : "";
}

/** Asks for the files of a database that the model knows, and opens them. */
export async function reopen(id: string): Promise<boolean> {
  const base = get().root.model.databases?.[id];
  if (!base) return false;
  const { opened } = get();
  try {
    const chosen = await chooseFiles(base.system);
    if (!chosen) return false;
    const key = keyOf(id, opened);
    const outside = await read().open(key, base.system, chosen.files);
    if (get().opened !== opened) return false;
    keep(id, chosen, outside);
    const files = chosen.files.map((it) => it.name);
    if (`${files}` !== `${base.files}`) {
      change("database", id, `files.${Date.now()}`, (it) => {
        it.files = files;
      });
    }
    set({ notice: oldNote(id) });
    return true;
  } catch (error) {
    fail(error);
    return false;
  }
}

/** Reads files again that changed since. False if somebody has to choose them. */
async function isNow(id: string): Promise<boolean> {
  const { outside, root, opened } = get();
  const key = keyOf(id);
  const chosen = handles.get(key);
  const system = root.model.databases?.[id]?.system;
  if (!outside[id] || !chosen?.again || !system) return false;
  const files = await chosen.again().catch(() => null);
  if (!files) {
    // It was moved or removed, so somebody has to say where it is now.
    handles.delete(key);
    return false;
  }
  const isSame = files.every((it, i) => {
    const old = chosen.files[i];
    return old?.lastModified === it.lastModified && old.size === it.size;
  });
  if (!isSame) {
    const outside = await read().open(key, system, files);
    if (get().opened !== opened) return false;
    keep(id, { ...chosen, files }, outside);
  }
  return true;
}

const two = (n: number) => `${n}`.padStart(2, "0");
/** As cells of the kind `dateTime` have it. */
const stamp = (now = new Date()) =>
  `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`;

const originOf = (database: string, table: string, where: string): CopyOf => ({
  ...{ database, table, at: stamp() },
  ...(where.trim() && { where: where.trim() }),
});

/** Puts the rows of a table into the model, as a table of its own. */
export async function copyIn(id: string, table: OutsideTable, where: string) {
  const { opened } = get();
  set({ notice: t.copying });
  try {
    // Without another look, a browser that cannot do it takes what is open.
    await isNow(id);
    const key = keyOf(id, opened);
    const made = await read().copy(key, table.name, where);
    if (get().opened !== opened || !get().root.model.databases?.[id]) return;
    const { tables = {} } = get().root.model;
    const names = Object.values(tables).map((it) => it.name);
    const name = wordFrom(table.name, names, "table");
    const copy = originOf(id, table.name, where);
    define("table", { name, copy, ...made }, name);
    const notice = [t.copied(made.rows.length), oldNote(id)].join(" ").trim();
    set({ dataTab: "columns", notice });
  } catch (error) {
    fail(error);
  }
}

/** Takes the rows of a copy anew. It is one undo step. */
export async function copyAgain(id: string, where: string) {
  const { opened, root } = get();
  const copy = root.model.tables?.[id]?.copy;
  if (!copy || !root.model.databases?.[copy.database]) return;
  try {
    const isReady =
      (await isNow(copy.database)) || (await reopen(copy.database));
    if (!isReady) return;
    set({ notice: t.copying });
    const key = keyOf(copy.database, opened);
    const made = await read().copy(key, copy.table, where);
    const old = get().root.model.tables?.[id];
    if (get().opened !== opened || !old) return;
    const { table, lost } = refreshed(old, made);
    const origin = originOf(copy.database, copy.table, where);
    change("table", id, `copy.${Date.now()}`, (it) => {
      it.columns = table.columns;
      it.rows = table.rows;
      it.copy = origin;
    });
    const said = t.copiedAgain(made.rows.length, lost);
    set({ notice: [said, oldNote(copy.database)].join(" ").trim() });
  } catch (error) {
    fail(error);
  }
}

/**
 * The new columns and rows, with what people set for the columns before. A column
 * keeps its data type while that still fits, also when there are no rows.
 */
export function refreshed(
  { columns: before = [] }: Pick<Table, "columns">,
  { columns, rows }: Copied,
): { table: Copied; lost: string[] } {
  let last = Math.max(0, ...before.map((it) => Number(it.id.slice(1)) || 0));
  const next = columns.map((it): Column => {
    const old = before.find((other) => other.name === it.name);
    if (!old) return { ...it, id: `c${++last}` };
    const { fills, notes } = old;
    return {
      ...{ ...it, id: old.id, holds: holdsOf(old) },
      ...(fills && { fills }),
      ...(notes && { notes }),
    };
  });
  const cells = rows.map((row) => [...row]);
  next.forEach((column, i) => {
    const now = holdsOf(columns[i] as Column);
    if (now === column.holds) return;
    const turned = rows.map((row) =>
      readCell(holdsOf(column), showCell(now, row[i] ?? "")),
    );
    // Its values are something else now.
    if (turned.includes(null)) column.holds = now;
    else {
      cells.forEach((row, at) => {
        row[i] = turned[at] ?? "";
      });
    }
  });
  const names = columns.map((it) => it.name);
  return {
    table: { columns: next, rows: cells },
    lost: before.map((it) => it.name).filter((it) => !names.includes(it)),
  };
}

/** Goes from a copy to where it is from. */
export const showOriginal = ({ database, table }: CopyOf) =>
  openFar(database, get().outside[database] ? table : null);

export function removeDatabase(id: string) {
  undefine("database", id);
  if (get().root.model.databases?.[id]) return;
  openTable(null);
}

export const filesOf = ({ files = [] }: Database) => files.join(", ");

/** Closes the databases of a model that is closed. */
export function watchOutside() {
  return useStudio.subscribe(({ models }, before) => {
    if (models === before.models) return;
    for (const key of handles.keys()) {
      if (models.some(({ id }) => key.startsWith(keyOf("", id)))) continue;
      handles.delete(key);
      void reader?.close(key).catch(() => {});
    }
  });
}
