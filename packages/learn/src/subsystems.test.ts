import { readFileSync } from "node:fs";
import { findIn, linkLength, toDoc, viewOf } from "@jamlong/document";
import { expect, test } from "vitest";

const fixture = new URL(
  "../../../crates/sim-compiler/fixtures/subsystems.json",
  import.meta.url,
);

test("links at the doors of a subsystem are as long as the compiler says", () => {
  const { model, layout, lengths } = JSON.parse(readFileSync(fixture, "utf8"));
  const doc = toDoc(model, layout);
  for (const [full, metres] of Object.entries<number>(lengths)) {
    const { path, id } = findIn(doc, full);
    expect(linkLength(viewOf(doc, path), id).value).toBeCloseTo(metres, 9);
  }
});
