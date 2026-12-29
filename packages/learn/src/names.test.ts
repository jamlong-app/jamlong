import { readFileSync } from "node:fs";
import { followNames, logicKeys, starterDoc } from "@jamlong/document";
import type { ModelDocument } from "@jamlong/schema-types";
import { expect, test } from "vitest";

const fixture = new URL(
  "../../../crates/sim-compiler/fixtures/names.json",
  import.meta.url,
);

test("formulas call attributes the same as in the compiler", () => {
  for (const { names, keys } of JSON.parse(readFileSync(fixture, "utf8"))) {
    expect(logicKeys(names)).toEqual(keys);
  }
});

test("logic follows new names", () => {
  const model = (name: string, type: string): ModelDocument => {
    const { model } = starterDoc();
    model.attributes = { a: { name, measures: "number" } };
    model.entityTypes = { t: { name: type, color: "#000000" } };
    const [block] = Object.values(model.blocks);
    if (!block) throw new Error();
    block.logic = {
      script: `entity.lines = 1 -- entity.lines
print("entity.lines")
if "Big" == entity.type then end`,
    };
    return model;
  };
  const before = model("Lines", "Big");
  const now = followNames(before, {
    ...before,
    attributes: { a: { name: "น้ำหนัก", measures: "number" } },
    entityTypes: { t: { name: 'Very "big"', color: "#000000" } },
  });
  const [block] = Object.values(now?.blocks ?? {});
  expect(block?.logic).toEqual({
    script: `entity["น้ำหนัก"] = 1 -- entity.lines
print("entity.lines")
if "Very \\"big\\"" == entity.type then end`,
  });
  expect(followNames(before, { ...before })).toBeNull();
});
