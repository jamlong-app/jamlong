import { readFileSync } from "node:fs";
import type { ModelDocument } from "@jamlong/schema-types";
import initSqlJs from "sql.js";
import { expect, test } from "vitest";
import { DataError, type DataFile, type DataProblem, OpenData } from "./data";

const SQL = await initSqlJs();
const text = (name: string, content: string) => ({
  name,
  bytes: new TextEncoder().encode(content),
});
/** A database file made by these statements. */
function sqlite(sql: string) {
  const db = new SQL.Database();
  db.exec(sql);
  const bytes = db.export();
  db.close();
  return { name: "test.db", bytes };
}
function problemOf(what: () => unknown): DataProblem | null {
  try {
    what();
  } catch (error) {
    if (error instanceof DataError) return error.problem;
    throw error;
  }
  return null;
}
const example = (): DataFile => ({
  name: "warehouse.db",
  bytes: new Uint8Array(
    readFileSync(
      new URL(
        "../../../examples/orders-from-database/warehouse.db",
        import.meta.url,
      ),
    ),
  ),
});

test("lists tables and views with their columns", () => {
  const data = new OpenData(SQL, "sqlite", [example()]);
  const { tables, mayBeOld } = data.outside;
  expect(mayBeOld).toBe(false);
  expect(tables.map((it) => [it.name, it.count, it.first.length])).toEqual([
    ["orders", 679, 200],
    ["orders_by_day", 5, 5],
    ["products", 8, 8],
    ["stock", 60, 60],
  ]);
  const [orders, , products, stock] = tables;
  expect(orders?.columns.map((it) => [it.native, it.copy])).toEqual([
    [
      "INTEGER",
      { id: "c1", name: "order_no", holds: "whole", key: true, required: true },
    ],
    [
      "DATETIME",
      { id: "c2", name: "arrived", holds: "dateTime", required: true },
    ],
    [
      "VARCHAR(20)",
      {
        ...{ id: "c3", name: "ship_method", holds: "text", required: true },
        default: "Standard",
      },
    ],
    ["VARCHAR(12)", { id: "c4", name: "sku", holds: "text", required: true }],
    [
      "SMALLINT",
      { id: "c5", name: "lines", holds: "whole", required: true, default: "1" },
    ],
    // Some orders have no customer.
    ["VARCHAR(80)", { id: "c6", name: "customer", holds: "text" }],
  ]);
  expect(products?.columns.map((it) => it.copy.holds)).toEqual([
    ...["text", "text", "time", "time", "number", "yesNo"],
  ]);
  expect(products?.first[7]).toEqual([
    ...["P-108", "Mirror", "2 min", "3 min", "3.4", "yes"],
  ]);
  // Two columns together are its key, and a model has only one.
  expect(stock?.columns.some((it) => it.copy.key)).toBe(false);
  data.close();
});

test("copies all rows, or those that fit a condition", () => {
  const data = new OpenData(SQL, "sqlite", [example()]);
  expect(data.copy("orders", "").rows).toHaveLength(679);
  const some = data.copy("orders", "arrived < '2026-01-06' AND lines > 2");
  expect(some.rows.length).toBeGreaterThan(5);
  for (const [, arrived = "", , , lines] of some.rows) {
    expect(arrived.startsWith("2026-01-05 ")).toBe(true);
    expect(Number(lines)).toBeGreaterThan(2);
  }
  // A comment does not take away what follows the condition.
  expect(data.copy("products", "sku = 'P-101' -- one").rows).toHaveLength(1);
  // It can look at other tables, and nothing it does reaches the file.
  const fragile = "sku IN (SELECT sku FROM products WHERE is_fragile)";
  expect(data.copy("orders", fragile).rows.length).toBeGreaterThan(5);
  expect(problemOf(() => data.copy("orders", "weight > 2"))).toEqual({
    ...{ is: "condition", says: "no such column: weight" },
  });
  expect(problemOf(() => data.copy("returns", ""))).toEqual({
    ...{ is: "noTable", table: "returns" },
  });
});

test("the example has the rows of its database", () => {
  const folder = new URL(
    "../../../examples/orders-from-database/",
    import.meta.url,
  );
  const model: ModelDocument = JSON.parse(
    readFileSync(new URL("model.json", folder), "utf8"),
  );
  const data = new OpenData(SQL, "sqlite", [example()]);
  const tables = Object.values(model.tables ?? {});
  expect(tables).toHaveLength(2);
  for (const { copy, columns, rows } of tables) {
    const made = data.copy(copy?.table ?? "", copy?.where ?? "");
    expect(rows).toEqual(made.rows);
    expect(columns.map(({ fills: _, ...it }) => it)).toEqual(made.columns);
  }
});

test("keeps what a database has as it is", () => {
  const file = sqlite(`
    CREATE TABLE odd ("Order No." TEXT, big INTEGER, small REAL, "on" BOOLEAN
      DEFAULT 1, stamp TEXT, made TEXT DEFAULT CURRENT_TIMESTAMP, raw BLOB,
      code VARCHAR(5), rate DECIMAL(4, 1), twice INT AS (rate * 2), blank REAL);
    INSERT INTO odd ("Order No.", big, small, "on", stamp, made, raw, code, rate)
      VALUES ('A 1', 9007199254740993, 1e-7, 1, '2026-01-05T08:12:30.250Z',
        '2026-01-05', x'00ff', '7', 3),
        ('A 1', 2, 0.5, 0, '2026-01-05 09:00:00', NULL, NULL, '12', 2.5);`);
  const { tables } = new OpenData(SQL, "sqlite", [file]).outside;
  const [odd] = tables;
  expect(
    odd?.columns.map(({ copy: { id: _, ...it } }) => Object.values(it)),
  ).toEqual([
    // Not a key, since two rows have the same.
    ["order_no", "text"],
    // Too long for a number, which would lose the last digits.
    ["big", "text"],
    ["small", "number"],
    ["on", "yesNo", "yes"],
    ["stamp", "dateTime"],
    ["made", "dateTime"],
    ["raw", "text"],
    // The database says that it is a text.
    ["code", "text"],
    ["rate", "number"],
    ["twice", "whole"],
    ["blank", "number"],
  ]);
  expect(odd?.first).toEqual([
    [
      ...["A 1", "9007199254740993", "1e-7", "yes", "2026-01-05 08:12:30"],
      ...["2026-01-05 00:00", "", "7", "3", "6", ""],
    ],
    [
      ...["A 1", "2", "0.5", "no", "2026-01-05 09:00", "", "", "12"],
      ...["2.5", "5", ""],
    ],
  ]);
});

test("opens a database that writes its changes to a second file first", () => {
  const file = sqlite("CREATE TABLE a (b INT); INSERT INTO a VALUES (4)");
  file.bytes.fill(2, 18, 20);
  const { tables, mayBeOld } = new OpenData(SQL, "sqlite", [file]).outside;
  expect(mayBeOld).toBe(true);
  expect(tables[0]?.first).toEqual([["4"]]);
});

test("each CSV file is a table with the order of the file", () => {
  const data = new OpenData(SQL, "csv", [
    text(
      "Orders 2026.csv",
      "Order No;Arrives;Lines\n9;08:30;2\n7;08:05;\n8;08:07;12",
    ),
    text("products.csv", "sku,pick_time\n001,40 s\n002,2 min"),
  ]);
  const [products, orders] = [...data.outside.tables].sort((a, b) =>
    b.name.localeCompare(a.name),
  );
  expect(products?.name).toBe("products");
  expect(products?.first).toEqual([
    ["001", "40 s"],
    ["002", "2 min"],
  ]);
  expect(orders?.name).toBe("orders_2026");
  expect(orders?.columns.map((it) => it.copy)).toEqual([
    { id: "c1", name: "order_no", holds: "whole", key: true },
    { id: "c2", name: "arrives", holds: "timeOfDay" },
    { id: "c3", name: "lines", holds: "whole" },
  ]);
  expect(data.copy("orders_2026", "").rows).toEqual([
    ["9", "08:30", "2"],
    ["7", "08:05", ""],
    ["8", "08:07", "12"],
  ]);
  // Numbers are compared as numbers.
  expect(data.copy("orders_2026", "lines > 3").rows).toEqual([
    ["8", "08:07", "12"],
  ]);
});

test("says what is wrong with a file", () => {
  const open = (system: "sqlite" | "csv", file: DataFile) =>
    problemOf(() => new OpenData(SQL, system, [file]));
  expect(open("sqlite", text("list.db", "sku,name"))).toEqual({
    ...{ is: "wrongFile", file: "list.db" },
  });
  const damaged = `SQLite format 3\0${"x".repeat(5000)}`;
  expect(open("sqlite", text("bad.db", damaged))?.is).toBe("wrongFile");
  expect(open("sqlite", sqlite("CREATE TABLE a (b); DROP TABLE a"))).toEqual({
    is: "noTables",
  });
  expect(open("csv", text("empty.csv", "sku,name"))).toEqual({
    ...{ is: "noRows", file: "empty.csv" },
  });
  expect(open("csv", { ...example(), name: "sheet.csv" })).toEqual({
    ...{ is: "notText", file: "sheet.csv" },
  });
});

test("reads the Unicode text of a spreadsheet", () => {
  const letters = "\uFEFFproduct\tpieces\nเก้าอี้\t4\n";
  const bytes = new Uint8Array(
    Uint16Array.from(letters, (it) => it.charCodeAt(0)).buffer,
  );
  const data = new OpenData(SQL, "csv", [{ name: "list.txt", bytes }]);
  expect(data.outside.tables[0]?.first).toEqual([["เก้าอี้", "4"]]);
});

test("does not copy more rows than a model can have", () => {
  const many = sqlite(`CREATE TABLE many (n INTEGER);
    WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 100001)
    INSERT INTO many SELECT n FROM c`);
  const data = new OpenData(SQL, "sqlite", [many]);
  expect(problemOf(() => data.copy("many", ""))).toEqual({
    ...{ is: "tooMany", count: 100_001 },
  });
  expect(data.copy("many", "n > 1").rows).toHaveLength(100_000);
});
