import type { Column } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import { refreshed } from "./outside";

const column = (id: string, name: string, holds: Column["holds"]): Column => ({
  ...{ id, name, holds },
});

test("copying again keeps what the columns fill", () => {
  const before: Column[] = [
    { ...column("c1", "arrived", "dateTime"), fills: "arrival" },
    { ...column("c3", "lines", "number"), notes: "Of the order" },
    column("c4", "colour", "text"),
  ];
  const { table, lost } = refreshed(
    { columns: before },
    {
      columns: [
        { ...column("c1", "lines", "whole"), required: true },
        column("c2", "customer", "text"),
        column("c3", "arrived", "dateTime"),
      ],
      rows: [["3", "Northline", "2026-01-05 08:12"]],
    },
  );
  expect(lost).toEqual(["colour"]);
  expect(table.columns).toEqual([
    // It still fits the data type that it had.
    { ...before[1], required: true },
    column("c5", "customer", "text"),
    before[0],
  ]);
  expect(table.rows).toEqual([["3", "Northline", "2026-01-05 08:12"]]);
});

test("a column gets another data type only if it has to", () => {
  const before = [
    column("c1", "due", "dateTime"),
    column("c2", "lines", "whole"),
    column("c3", "code", "text"),
  ];
  const now = [
    column("c1", "due", "text"),
    column("c2", "lines", "number"),
    column("c3", "code", "whole"),
  ];
  // Without rows nobody can tell what a column holds.
  const none = refreshed({ columns: before }, { columns: now, rows: [] });
  expect(none.table.columns).toEqual(before);
  const some = refreshed(
    { columns: before },
    { columns: now, rows: [["2026-01-05", "2.5", "7"]] },
  );
  expect(some.table.columns.map((it) => it.holds)).toEqual([
    ...["dateTime", "number", "text"],
  ]);
  expect(some.table.rows).toEqual([["2026-01-05 00:00", "2.5", "7"]]);
});
