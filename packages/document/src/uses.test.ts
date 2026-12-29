import type { ModelDocument } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import { emptyDoc } from "./document";
import { followNames, followNamesIn } from "./logic";
import { usersOf } from "./uses";

const empty = emptyDoc();
const model: ModelDocument = {
  ...empty.model,
  parameters: {
    p1: { name: "Walk speed", value: { value: 1.2, unit: "m/s" } },
    p2: { name: "Each", value: { value: 30, unit: "s" } },
  },
  attributes: {
    a1: { name: "Lines", measures: "number" },
    a2: { name: "Weight", measures: "number" },
  },
  entityTypes: {
    t1: {
      name: "Rush",
      color: "#000000",
      values: { a1: "2", a2: "each / 1 s" },
    },
    t2: { name: "Other", color: "#000000" },
  },
  functions: {
    f1: {
      name: "pick",
      inputs: ["n"],
      logic: { steps: [{ do: "give", value: "n * entity.weight" }] },
    },
  },
  schedules: { s1: { name: "Day", hours: [] } },
  blocks: {
    in: { name: "In", settings: { kind: "source", entityType: "t1" } as never },
    work: {
      name: "Work",
      settings: {
        ...{ kind: "service", time: "entity.lines * each", schedule: "s1" },
      } as never,
      logic: {
        steps: {
          on_start: [
            { do: "if", test: 'entity.type == "Other"' },
            { do: "set", what: "entity.lines", to: "pick(2)" },
          ],
        },
      },
    },
  },
  subsystems: {
    s: {
      name: "S",
      blocks: {
        pack: {
          name: "Pack",
          settings: { kind: "delay", time: "each" } as never,
        },
      },
    },
  },
};
const doc = { ...empty, model: model as typeof empty.model };

test("finds who uses a definition, by its ID or by its name", () => {
  const users = (id: string) => usersOf(doc, id).map((it) => it.id);
  expect(users("p1")).toEqual([]);
  expect(users("p2")).toEqual(["work", "pack", "t1"]);
  expect(usersOf(doc, "p2")[1]?.of).toBe("s");
  // The value of the type is no use, but the function asks for the weight.
  expect(users("a1")).toEqual(["work"]);
  expect(users("a2")).toEqual(["f1"]);
  expect(users("t1")).toEqual(["in"]);
  expect(users("t2")).toEqual(["work"]);
  expect(users("f1")).toEqual(["work"]);
  expect(users("s1")).toEqual(["work"]);
});

test("formulas follow the new name of an input", () => {
  const next = {
    ...model,
    parameters: {
      ...model.parameters,
      p2: { ...model.parameters?.p2, name: "Per line" },
    } as never,
  };
  const now = followNames(model, next);
  const time = (id: string) =>
    (now?.blocks?.[id]?.settings as { time?: unknown } | undefined)?.time;
  expect(time("work")).toBe("entity.lines * per_line");
  expect(now?.subsystems?.s?.blocks?.pack?.settings).toMatchObject({
    time: "per_line",
  });
  expect(now?.entityTypes?.t1?.values).toEqual({
    a1: "2",
    a2: "per_line / 1 s",
  });
  expect(followNamesIn(model, next, [{ x: "2 * each", y: "fifo" }])).toEqual([
    { x: "2 * per_line", y: "fifo" },
  ]);
});
