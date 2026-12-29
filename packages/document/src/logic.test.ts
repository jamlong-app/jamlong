import type { LogicStep, ModelDocument } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import { emptyDoc } from "./document";
import {
  followNames,
  functionsFor,
  givesValue,
  signature,
  usesFunction,
} from "./logic";

const walk = { name: "walk_time", inputs: ["lines"], notes: "" };
const steps: LogicStep[] = [
  { do: "give", value: "slowest(lines * 2, 30) + 5" },
];
const model: ModelDocument = {
  ...emptyDoc().model,
  functions: {
    f1: { ...walk, logic: { steps } },
    f2: {
      ...{ name: "slowest", inputs: ["a", "b"] },
      logic: { script: "return math.max(a, b) -- slowest(1, 2)" },
    },
    f3: { name: "value", logic: { script: "print('slowest(1, 2)')" } },
  },
  blocks: {
    a: {
      name: "A",
      settings: { kind: "sink" },
      logic: {
        steps: {
          on_arrive: [
            { do: "call", function: "walk_time", values: ["entity.age"] },
            {
              do: "if",
              test: "walk_time(1) > 5",
              yes: [{ do: "print", value: '"walk_time(1)"' }],
            },
          ],
        },
      },
    },
  },
  subsystems: {
    s: {
      name: "S",
      blocks: {
        b: {
          name: "B",
          settings: { kind: "sink" },
          logic: { script: "local x = walk_time (3) + my.walk_time(3)" },
        },
      },
    },
  },
};
const { f1, f2, f3 } = model.functions as Record<string, typeof walk & never>;

test("whoever uses a function knows its new name", () => {
  const change = (id: string, name: string) => {
    const it = model.functions?.[id];
    if (!it) throw new Error("it is there");
    const functions = { ...model.functions, [id]: { ...it, name } };
    return followNames(model, { ...model, functions });
  };
  const next = change("f1", "way");
  expect(next?.blocks?.a?.logic).toEqual({
    steps: {
      on_arrive: [
        { do: "call", function: "way", values: ["entity.age"] },
        {
          do: "if",
          test: "way(1) > 5",
          // A text is no use of it.
          yes: [{ do: "print", value: '"walk_time(1)"' }],
        },
      ],
    },
  });
  expect(next?.subsystems?.s?.blocks?.b?.logic).toEqual({
    script: "local x = way (3) + my.walk_time(3)",
  });
  // Functions use each other.
  const again = change("f2", "most");
  expect(again?.functions?.f1?.logic).toEqual({
    steps: [{ do: "give", value: "most(lines * 2, 30) + 5" }],
  });
  expect(again?.functions?.f2?.logic).toEqual(model.functions?.f2?.logic);
  // Nobody uses it, and everything stays as it is.
  expect(change("f3", "other")).toBeNull();
});

test("an object needs its functions, and those that they use", () => {
  const a = model.blocks?.a;
  expect(Object.keys(functionsFor(model, [a?.logic]))).toEqual(["f1", "f2"]);
  expect(usesFunction(a?.logic, "slowest")).toBe(false);
  // Neither the name of a setting nor a part of another name.
  expect(usesFunction(a?.logic, "value")).toBe(false);
  expect(usesFunction(a?.logic, "time")).toBe(false);
  expect(functionsFor(model, [null, undefined])).toEqual({});
});

test("a function tells how to use it", () => {
  if (!f1 || !f2 || !f3) throw new Error("they are there");
  expect(signature(f1)).toBe("walk_time(lines)");
  expect(signature(f3)).toBe("value()");
  expect([f1, f2, f3].map(givesValue)).toEqual([true, true, false]);
});
