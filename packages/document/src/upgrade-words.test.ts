import type { ModelDocument } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import v3 from "../../../crates/sim-schema/fixtures/v3/words.json";
import v4 from "../../../crates/sim-schema/fixtures/v4/words.json";
import { upgrade } from "./upgrade";

test("formulas and scripts of version 3 say entity", () => {
  const { model } = upgrade({ model: v3 as unknown as ModelDocument });
  // The engine fills in what the file leaves out, and the studio does not.
  expect(v4).toMatchObject(model);
  expect(model.blocks?.two).toMatchObject({ logic: v4.blocks.two.logic });
});

test("the values of scenarios follow the names of the model", () => {
  const experiments = {
    schemaVersion: 3,
    scenarios: [
      { values: { f1: 'order.rush + order["Rush"] * entity', f2: "one" } },
    ],
  };
  const files = { model: v3 as unknown as ModelDocument, experiments };
  expect(upgrade(files).experiments).toMatchObject({
    schemaVersion: 4,
    scenarios: [
      { values: { f1: "entity.high_priority + entity.rush * entity_2" } },
    ],
  });
  const now = upgrade({ model: v4 as unknown as ModelDocument, experiments });
  expect(now.model).toBe(v4);
});
