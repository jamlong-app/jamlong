import { starterDoc } from "@jamlong/document";
import type { LogicStep } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import {
  changeStep,
  chartOf,
  flowOf,
  fromFormula,
  insertStep,
  moveStep,
  numbered,
  readCall,
  readSet,
  readTest,
  removeStep,
  type Steps,
  sayStep,
  toFormula,
  valuesAt,
  valuesFor,
  writeCall,
  writeSet,
  writeTest,
} from "./logic";

const count = (name: string): LogicStep => ({ do: "count", name });
const steps: Steps = {
  on_finish: [
    count("A"),
    {
      do: "if",
      test: "entity.high_priority",
      yes: [count("B")],
      no: [count("C"), count("D")],
    },
  ],
  on_arrive: [count("E")],
};
const names = (all: Steps) =>
  numbered(all).map(({ step }) => (step.do === "count" ? step.name : "?"));

test("steps have the numbers that the engine gives them", () => {
  expect(names(steps)).toEqual(["E", "A", "?", "B", "C", "D"]);
});

test("steps can be added, moved, changed and removed", () => {
  const spot = { hook: "on_finish", inside: 3, side: "no", index: 1 } as const;
  const more = insertStep(steps, spot, count("X"));
  expect(more.result).toBe(6);
  expect(names(more.steps)).toEqual(["E", "A", "?", "B", "C", "X", "D"]);
  const moved = moveStep(more.steps, 3, -1);
  expect(moved.result).toBe(2);
  expect(names(moved.steps)).toEqual(["E", "?", "B", "C", "X", "D", "A"]);
  // The first one stays where it is.
  expect(moveStep(steps, 1, -1)).toEqual({ steps, result: 1 });
  expect(names(changeStep(steps, 4, count("Y")))[3]).toBe("Y");
  expect(removeStep(steps, 1)).toEqual({ on_finish: steps.on_finish });
  expect(names(removeStep(steps, 3))).toEqual(["E", "A"]);
  // What came in is as it was.
  expect(names(steps)).toHaveLength(6);
  const first = insertStep({}, { hook: "on_arrive", index: 0 }, count("Z"));
  expect(first).toEqual({ steps: { on_arrive: [count("Z")] }, result: 1 });
});

test("times are typed with a unit", () => {
  expect(toFormula("5 min")).toBe("minutes(5)");
  expect(toFormula("2 d")).toBe("hours(48)");
  expect(toFormula("5")).toBe("5");
  expect(toFormula("entity.age / 2")).toBe("entity.age / 2");
  expect(fromFormula("hours(1.5)")).toBe("1.5 h");
  expect(fromFormula("hours(x)")).toBe("hours(x)");
});

test("conditions and changes fit in fields, or stay formulas", () => {
  const doc = starterDoc();
  const [id = ""] = Object.keys(doc.model.blocks);
  const values = valuesAt({ doc, id, kind: "service" }, "on_start");
  for (const formula of [
    "entity.high_priority",
    "not entity.high_priority",
    "math.random() < 0.25",
    "entity.age > minutes(10)",
    'entity.type ~= "Big \\"box\\""',
    "waiting_at(1) <= 3",
  ]) {
    const it = readTest(formula, values);
    if (it.on === "formula") throw new Error(formula);
    expect(writeTest(it)).toBe(formula);
  }
  for (const formula of [
    "entity.age > 1 and entity.high_priority",
    "entity.age > 1 == true",
    "entity.age + 1 > 2",
    "entity.type == other",
    "",
  ]) {
    expect(readTest(formula, values).on).toBe("formula");
  }
  expect(readSet("entity.age", "entity.age * 2")).toEqual({
    way: "*",
    by: "2",
  });
  // This is not two times something.
  expect(readSet("a", "a * 2 + 1").way).toBe("=");
  expect(writeSet("a", "*", "1 + 1")).toBe("a * (1 + 1)");
  const say = (step: LogicStep) => sayStep(step, values, doc);
  expect(say({ do: "if", test: "entity.age > minutes(10)" })).toBe(
    "Age more than 10 min?",
  );
  expect(say({ do: "set", what: "entity.high_priority", to: "true" })).toBe(
    "Set high priority",
  );
});

test("no two boxes of a diagram overlap", () => {
  const deep: Steps = {
    on_arrive: [
      {
        do: "if",
        test: "a",
        yes: [{ do: "if", test: "b", yes: [count("1")], no: [count("2")] }],
        no: [{ do: "if", test: "c", yes: [], no: [count("3"), count("4")] }],
      },
      count("5"),
    ],
  };
  const flow = [
    { name: "Order arrives", settings: [], hook: "on_arrive" as const },
    { name: "Send it on", settings: [] },
  ];
  const { boxes, adds, tags, width, height } = chartOf(flow, deep);
  expect(boxes).toHaveLength(10);
  expect(tags).toHaveLength(6);
  // One above each step, and one at the end of each list.
  expect(adds).toHaveLength(8 + 7);
  for (const [i, a] of boxes.entries()) {
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.x + 178).toBeLessThanOrEqual(width);
    expect(a.y + 40).toBeLessThanOrEqual(height);
    for (const b of boxes.slice(i + 1)) {
      const apart = Math.abs(a.x - b.x) >= 178 || Math.abs(a.y - b.y) >= 40;
      expect(apart).toBe(true);
    }
  }
});

test("the use of a function fits in fields, if it is all there is", () => {
  const doc = starterDoc();
  doc.model.functions = {
    f: { name: "way", inputs: ["a", "b"], logic: { steps: [] } },
  };
  const of = (formula: string) => readCall(formula, doc)?.values;
  expect(of("way(entity.lines, 2)")).toEqual(["entity.lines", "2"]);
  expect(of('way(math.max(1, 2), "a, b)")')).toEqual([
    ...["math.max(1, 2)", '"a, b)"'],
  ]);
  expect(of("way()")).toEqual([]);
  for (const other of ["way(1) + way(2)", "other(1)", "2 * way(1)", "way"]) {
    expect(of(other)).toBeUndefined();
  }
  expect(writeCall("way", ["1", "2"])).toBe("way(1, 2)");
  expect(valuesFor(doc, "way", ["7"])).toEqual(["7", "1"]);
});

test("nothing comes after a function gave its value back", () => {
  const give: LogicStep = { do: "give", value: "1" };
  const ask = (no: LogicStep[]): LogicStep => ({
    ...{ do: "if", test: "entity.high_priority", yes: [give], no },
  });
  const site = { doc: starterDoc(), inputs: [] };
  const spots = (steps: LogicStep[]) =>
    chartOf(flowOf(site), { function: steps }).adds.map(
      ({ spot }) => `${spot.side ?? "main"} ${spot.index}`,
    );
  expect(spots([ask([]), give])).toEqual(["main 0", "yes 0", "no 0", "main 1"]);
  // Both sides end it.
  expect(spots([ask([give])])).toEqual(["main 0", "yes 0", "no 0"]);
});
