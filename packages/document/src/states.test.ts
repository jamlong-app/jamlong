import type { EntityType, ModelDocument } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import { emptyDoc, toDoc } from "./document";
import { followNames } from "./logic";
import {
  around,
  asDrawn,
  inTree,
  messagesIn,
  moveInto,
  stateColor,
  stateName,
  withoutState,
} from "./states";

/** Cold and warm are good, and there is a group in a group for the rest. */
const fish: EntityType = {
  ...{ name: "Fish", color: "#111111", start: "good" },
  states: {
    good: { name: "Good", start: "cold", color: "#222222" },
    cold: {
      ...{ name: "Cold", inside: "good" },
      arrows: [
        { to: "warm", when: { kind: "message", text: "out" } },
        { to: "bad", when: { kind: "test" }, test: 'is_in("Warm")' },
      ],
    },
    warm: {
      ...{ name: "Warm", inside: "good", color: "#333333" },
      arrows: [{ to: "cold", when: { kind: "chance", hourly: "1" } }],
    },
    bad: { name: "Bad" },
  },
};
const model: ModelDocument = {
  ...emptyDoc().model,
  entityTypes: {
    fish,
    meat: {
      ...{ name: "Meat", color: "#444444" },
      states: { m: { name: "Bad" } },
    },
  },
};

test("states know what is around them", () => {
  const states = fish.states ?? {};
  expect(around(states, "warm")).toEqual(["good"]);
  expect(inTree(states)).toEqual([
    ["good", 0],
    ["cold", 1],
    ["warm", 1],
    ["bad", 0],
  ]);
  const ids = ["bad", "m", "warm", "good"].map((id) => ({ id }));
  expect(asDrawn(model, ids).map(({ id }) => id)).toEqual(
    ...[["good", "warm", "bad", "m"]],
  );
  // Without a colour of its own, a state has the one around it.
  const colors = ["cold", "warm", "bad"].map((id) => stateColor(fish, id));
  expect(colors).toEqual(["#222222", "#333333", "#111111"]);
  expect(messagesIn(model)).toEqual(["out"]);
});

test("a name that two types have says which one it is", () => {
  expect(stateName(model, "warm")).toBe("Warm");
  expect(stateName(model, "bad")).toBe("Fish: Bad");
  expect(stateName(model, "nobody")).toBeNull();
});

test("a model that is opened keeps the places of its states", () => {
  const states = { cold: { x: 10, y: 20 } };
  const { layout } = toDoc(model, { schemaVersion: 1, states });
  expect(layout).toEqual({
    schemaVersion: 1,
    blocks: {},
    connections: {},
    states,
  });
});

test("states inside each other for ever do no harm", () => {
  const states = {
    a: { name: "A", inside: "b" },
    b: { name: "B", inside: "a" },
  };
  expect(around(states, "a")).toEqual(["b"]);
  expect(moveInto({ ...fish, states }, "a", null).states?.a).toEqual({
    name: "A",
  });
});

test("nothing leads to a state that is gone", () => {
  const next = withoutState(fish, "warm");
  expect(next.states?.cold?.arrows?.map(({ to }) => to)).toEqual(["bad"]);
  // What was in a group stays, and orders begin where they did.
  const flat = withoutState(fish, "good");
  expect(flat.start).toBe("cold");
  expect(flat.states?.warm?.inside).toBeUndefined();
  // Orders begin somewhere as long as there is a state.
  expect(withoutState(fish, "cold").states?.good?.start).toBe("warm");
  expect(withoutState(flat, "cold").start).toBe("warm");
  const last = { ...fish, start: "bad", states: { bad: { name: "Bad" } } };
  expect(withoutState(last, "bad")).toEqual({ name: "Fish", color: "#111111" });
  expect(Object.keys(fish.states ?? {})).toHaveLength(4);
});

test("a state goes into another one, and out of it", () => {
  const next = moveInto(fish, "cold", null);
  expect(next.states?.cold?.inside).toBeUndefined();
  expect(next.states?.good?.start).toBe("warm");
  const first = moveInto({ ...fish, start: "bad" }, "bad", "good");
  expect(first.start).toBe("good");
  expect(first.states?.good?.start).toBe("cold");
  // Nothing can be inside itself.
  expect(moveInto(fish, "good", "warm")).toBe(fish);
});

test("logic knows the new name of a state", () => {
  const before: ModelDocument = {
    ...model,
    blocks: {
      a: {
        ...{ name: "A", settings: { kind: "sink" } },
        logic: {
          script:
            'if is_in("Warm") or contacts_in( "Warm") + agents_in("Bad") > 1 or order.state == "Bad" then print("Warm") end',
        },
      },
    },
  };
  const change = (id: string, name: string) => {
    const next = structuredClone(before);
    const state = next.entityTypes?.fish?.states?.[id];
    if (state) state.name = name;
    return followNames(before, next);
  };
  const next = change("warm", "Hot");
  expect(next?.blocks?.a?.logic).toEqual({
    script:
      'if is_in("Hot") or contacts_in("Hot") + agents_in("Bad") > 1 or order.state == "Bad" then print("Warm") end',
  });
  const arrows = next?.entityTypes?.fish?.states?.cold?.arrows;
  expect(arrows?.[1]?.test).toBe('is_in("Hot")');
  // Meat still has a state with this name, and it may be that one.
  expect(change("bad", "Off")).toBeNull();
});
