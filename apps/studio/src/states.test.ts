import { emptyDoc } from "@jamlong/document";
import type { State } from "@jamlong/schema-types";
import { beforeEach, expect, test } from "vitest";
import { addType, openDoc, usesOf } from "./commands";
import {
  arrowsOf,
  boxesOf,
  freeSpot,
  groupAt,
  placesOf,
  STATE,
} from "./stateChart";
import {
  addAround,
  addArrow,
  addState,
  changeArrow,
  partOf,
  placesFor,
  putInside,
  removeState,
  sayArrow,
  setPart,
} from "./states";
import { get, undo } from "./store";

let of = "";
beforeEach(() => {
  openDoc(emptyDoc());
  addType();
  of = Object.keys(get().root.model.entityTypes ?? {})[0] ?? "";
});
const type = () => {
  const it = get().root.model.entityTypes?.[of];
  if (!it) throw new Error("it is there");
  return it;
};
const states = () => type().states ?? {};
const idOf = (name: string) =>
  Object.keys(states()).find((id) => states()[id]?.name === name) ?? "";
const boxes = () => boxesOf(states(), placesFor(get().root, type()));
const touch = (a = "", b = "") => {
  const [p, q] = [boxes()[a], boxes()[b]];
  if (!p || !q) throw new Error("they are there");
  return (
    p.x < q.x + q.width &&
    q.x < p.x + p.width &&
    p.y < q.y + q.height &&
    q.y < p.y + p.height
  );
};

test("a state is added in one step, with the arrow that leads there", () => {
  addState(of);
  const first = idOf("State");
  expect(type().start).toBe(first);
  addState(of, { x: 303, y: 48 }, first);
  const second = idOf("State 2");
  expect(states()[first]?.arrows).toMatchObject([{ to: second }]);
  expect(get().root.layout.states?.[second]).toEqual({ x: 300, y: 50 });
  // The arrow is chosen, because it needs a time.
  expect(get().popup).toMatchObject({ state: first, arrow: 0 });
  undo();
  expect(Object.keys(states())).toEqual([first]);
  expect(states()[first]?.arrows).toBeUndefined();
  addState(of);
  addState(of);
  const [a, b, c] = Object.keys(states());
  expect([touch(a, b), touch(b, c), touch(a, c)]).toEqual([
    false,
    false,
    false,
  ]);
});

test("groups grow around what is inside them", () => {
  addState(of);
  addState(of);
  const [a = "", b = ""] = Object.keys(states());
  addAround(of, a);
  const group = idOf("Group");
  // It stands where the state was, and orders begin there.
  expect(Object.keys(states())).toEqual([group, a, b]);
  expect([type().start, states()[group]?.start]).toEqual([group, a]);
  expect(touch(group, b)).toBe(false);
  putInside(of, b, group);
  expect(touch(a, b)).toBe(false);
  expect(touch(group, b)).toBe(true);
  // A group has no place of its own.
  expect(Object.keys(get().root.layout.states ?? {})).toEqual([a, b]);
  const { x = 0, y = 0 } = boxes()[b] ?? {};
  expect(groupAt(states(), boxes(), { x, y }, a)).toBe(group);
  expect(groupAt(states(), boxes(), { x, y }, group)).toBeNull();
  putInside(of, b, null);
  expect(touch(group, b)).toBe(false);
  // What was inside stays where it is.
  removeState(of, group);
  expect(Object.keys(states())).toEqual([a, b]);
  expect(type().start).toBe(a);
  removeState(of, a);
  removeState(of, b);
  expect(type().states).toBeUndefined();
  expect(get().root.layout.states).toBeUndefined();
});

test("states without a place come where their arrows lead", () => {
  const to = (id: string) => ({
    ...{
      to: id,
      when: {
        kind: "after" as const,
        time: {
          from: "constant" as const,
          value: { value: 1, unit: "min" as const },
        },
      },
    },
  });
  const all: Record<string, State> = {
    c: { name: "C" },
    b: { name: "B", arrows: [to("c")] },
    a: { name: "A", arrows: [to("b"), to("a")] },
  };
  const places = placesOf(all, {}, "a");
  const x = (id: string) => places[id]?.x ?? Number.NaN;
  expect(x("a")).toBeLessThan(x("b"));
  expect(x("b")).toBeLessThan(x("c"));
  const some = placesOf(all, { a: { x: 5, y: 70 } }, "a");
  expect(some.a).toEqual({ x: 5, y: 70 });
  expect(some.b?.y).toBeGreaterThan(70 + STATE.height);
  const drawn = arrowsOf(all, boxesOf(all, places));
  expect(drawn).toHaveLength(3);
  expect(drawn.every(({ path }) => !path.includes("NaN"))).toBe(true);
});

test("arrows both ways do not lie on each other", () => {
  addState(of);
  const a = idOf("State");
  addState(of, { x: 300, y: 0 }, a);
  const b = idOf("State 2");
  addArrow(of, b, a);
  const [there, back] = arrowsOf(states(), boxes());
  expect(Math.abs((there?.at.y ?? 0) - (back?.at.y ?? 0))).toBeGreaterThan(20);
  expect(freeSpot(boxes(), { x: 0, y: 0 })).not.toEqual({ x: 0, y: 0 });
});

test("an arrow says when orders take it", () => {
  addState(of);
  const a = idOf("State");
  addArrow(of, a, a);
  const say = () => {
    const arrow = states()[a]?.arrows?.[0];
    return arrow && sayArrow(arrow, get().root);
  };
  expect(say()).toBe("after 10 min");
  const minutes = (value: number) => ({ value, unit: "min" as const });
  const times = [
    [{ from: "exponential", mean: minutes(3) }, "after about 3 min"],
    [{ from: "uniform", min: minutes(3), max: minutes(5) }, "after 3 to 5 min"],
  ] as const;
  for (const [time, wanted] of times) {
    changeArrow(of, a, 0, (it) => {
      it.when = { kind: "after", time };
    });
    expect(say()).toBe(wanted);
  }
  changeArrow(of, a, 0, (it) => {
    it.when = { kind: "chance", hourly: "2" };
    it.test = "not order.rush";
  });
  expect(say()).toBe("2 per hour, if not a rush order");
  addAround(of, a);
  changeArrow(of, a, 0, (it) => {
    it.when = { kind: "test" };
    it.test = 'is_in("Group")';
  });
  expect(say()).toBe("if in Group");
  changeArrow(of, a, 0, (it) => {
    it.when = { kind: "message", text: "go" };
    delete it.test;
  });
  expect(say()).toBe("“go”");
  changeArrow(of, a, 0, (it) => {
    Object.assign(it, { when: { kind: "chance", hourly: "2" }, stay: true });
  });
  expect(say()).toBe("2 per hour, and stays");
  changeArrow(of, a, 0, (it) => {
    it.when = { kind: "arrives" };
  });
  expect(say()).toBe("on arrival, and stays");
});

test("logic goes into its place in a state, and out of it", () => {
  const state: State = {
    name: "A",
    arrows: [{ to: "a", when: { kind: "message", text: "go" } }],
  };
  const all = { a: state };
  const logic = { script: "count('x')" };
  for (const setting of ["enter", "leave", "arrows.0.steps"]) {
    setPart(all, "a", setting, logic);
    const { model, layout } = emptyDoc();
    const entityTypes = { t: { name: "T", color: "#111111", states: all } };
    const root = { model: { ...model, entityTypes }, layout };
    expect(partOf(root, "a", setting).logic).toEqual(logic);
    setPart(all, "a", setting, { steps: [] });
  }
  expect(all.a).toEqual({
    name: "A",
    arrows: [{ to: "a", when: { kind: "message", text: "go" } }],
  });
});

test("a function that a state uses is in use", () => {
  addState(of);
  const a = idOf("State");
  addArrow(of, a, a);
  expect(usesOf(get().root, "is_old")).toBe(0);
  changeArrow(of, a, 0, (it) => {
    it.test = "is_old(order.age)";
  });
  expect(usesOf(get().root, "is_old")).toBe(1);
});
