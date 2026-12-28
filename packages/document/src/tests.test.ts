import { expect, test } from "vitest";
import { type Doc, starterDoc } from "./document";
import { group } from "./subsystems";
import { followTests } from "./tests";

const withTest = (doc: Doc, element: string): Doc => ({
  ...doc,
  tests: {
    schemaVersion: 1,
    tests: [{ id: "t1", measure: { what: "waitingTime", element }, max: 60 }],
  },
});

test("a test follows its object into a subsystem", () => {
  const doc = starterDoc();
  const found = Object.entries(doc.model.blocks).find(
    ([, { settings }]) => settings.kind === "service",
  );
  const id = found?.[0] ?? "";
  expect(followTests(withTest(doc, id))).toBeNull();
  let n = 0;
  const { doc: next, copy } = group(withTest(doc, id), [id], "Table", () => {
    n++;
    return `new${n}`;
  });
  expect(followTests(next)?.tests?.[0]?.measure.element).toBe(`${copy}/${id}`);
});

test("a test of an object that is gone stays, so that it fails", () => {
  expect(followTests(withTest(starterDoc(), "gone"))).toBeNull();
});
