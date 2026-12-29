import { starterDoc } from "@jamlong/document";
import type { LogicStep, Settings } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import {
  changeStep,
  chartOf,
  flowOf,
  fromFormula,
  insertStep,
  moveStep,
  newStep,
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
import { valuesFor as statesValues } from "./states";

const count = (name: string): LogicStep => ({ do: "count", name });
const steps: Steps = {
  on_finish: [
    count("A"),
    {
      do: "if",
      test: "order.rush",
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
  expect(toFormula("order.age / 2")).toBe("order.age / 2");
  expect(fromFormula("hours(1.5)")).toBe("1.5 h");
  expect(fromFormula("hours(x)")).toBe("hours(x)");
});

test("conditions and changes fit in fields, or stay formulas", () => {
  const doc = starterDoc();
  const [id = ""] = Object.keys(doc.model.blocks);
  const values = valuesAt({ doc, id, kind: "service" }, "on_start");
  for (const formula of [
    "order.rush",
    "not order.rush",
    "math.random() < 0.25",
    "order.age > minutes(10)",
    'order.type ~= "Big \\"box\\""',
    "waiting_at(1) <= 3",
  ]) {
    const it = readTest(formula, values);
    if (it.on === "formula") throw new Error(formula);
    expect(writeTest(it)).toBe(formula);
  }
  for (const formula of [
    "order.age > 1 and order.rush",
    "order.age > 1 == true",
    "order.age + 1 > 2",
    "order.type == other",
    "",
  ]) {
    expect(readTest(formula, values).on).toBe("formula");
  }
  expect(readSet("order.age", "order.age * 2")).toEqual({ way: "*", by: "2" });
  // This is not two times something.
  expect(readSet("a", "a * 2 + 1").way).toBe("=");
  expect(writeSet("a", "*", "1 + 1")).toBe("a * (1 + 1)");
  const say = (step: LogicStep) => sayStep(step, values, doc);
  expect(say({ do: "if", test: "order.age > minutes(10)" })).toBe(
    "Age more than 10 min?",
  );
  expect(say({ do: "set", what: "order.rush", to: "true" })).toBe(
    "Make it a rush order",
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
  expect(of("way(order.lines, 2)")).toEqual(["order.lines", "2"]);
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
    ...{ do: "if", test: "order.rush", yes: [give], no },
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

test("agents have steps and values of their own", () => {
  const doc = starterDoc();
  doc.model.entityTypes = {
    person: {
      name: "Person",
      color: "#2b6cab",
      states: { ill: { name: "Ill" } },
    },
  };
  const site = { doc, around: ["", ""] as [string, string], of: "person" };
  const formulas = (isLasting: boolean) =>
    statesValues(doc, "person", isLasting).map(({ formula }) => formula);
  // Nobody lives anywhere yet, so these are orders.
  expect(newStep("if", site)).toMatchObject({ test: "order.rush" });
  expect(formulas(false)).not.toContain("contacts()");

  const settings = {
    ...{ kind: "population", entityType: "person" },
  } as Settings;
  doc.model.blocks.town = { name: "Town", settings };
  expect(newStep("if", site)).toMatchObject({ test: "contacts() > 0" });
  expect(newStep("message", site)).toMatchObject({ to: "contact" });
  expect(newStep("set", site)).toEqual({
    do: "set",
    what: "my_value",
    to: "1",
  });
  expect(formulas(false)).toContain('contacts_in("Ill")');
  expect(formulas(false)).not.toContain("order.rush");
  // What others do sets nothing off, unless all of them look again.
  expect(formulas(true)).not.toContain('contacts_in("Ill")');
  Object.assign(settings, { every: { value: 1, unit: "min" } });
  expect(formulas(true)).toContain('contacts_in("Ill")');

  const values = statesValues(doc, "person", false);
  const say = (step: LogicStep) => sayStep(step, values, doc);
  expect(say({ do: "message", text: "hi" })).toBe("Send “hi”");
  expect(say({ do: "message", text: "hi", to: "contacts" })).toBe(
    "Tell all contacts “hi”",
  );
  expect(say({ do: "move", to: "near", within: "5" })).toBe("Move, within 5 m");
  expect(say({ do: "move", to: "near" })).toBe("Move to a cell next to it");
  expect(say({ do: "if", test: 'contacts_in("Ill") > 2' })).toBe(
    "Its contacts in Ill more than 2?",
  );
});
