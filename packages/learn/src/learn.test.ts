import { readdirSync, readFileSync } from "node:fs";
import {
  type Doc,
  emptyDoc,
  specOf,
  starterDoc,
  toDoc,
} from "@jamlong/document";
import type { Settings } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import { isDone, numberOf } from "./checks";
import type { Action } from "./lesson";
import { lessons } from "./lessons";
import { fromHash, toHash } from "./share";

const examples = new URL("../../../examples/", import.meta.url);
const example = (name: string): Doc => {
  const read = (file: string) =>
    JSON.parse(readFileSync(new URL(`${name}/${file}`, examples), "utf8"));
  return toDoc(read("model.json"), read("layout.json"));
};

const situation = (doc: Doc) => ({
  ...{ doc, started: false, finished: false },
  answer: null as number | null,
});

/** What the studio does for "Do it for me", without the studio. */
function act(now: ReturnType<typeof situation>, action: Action) {
  const { model } = now.doc;
  const idOf = (kind: string) =>
    Object.keys(model.blocks).find(
      (id) => model.blocks[id]?.settings.kind === kind,
    ) as string;
  if (action.do === "add") {
    const settings = { ...specOf(action.kind).defaults } as Settings;
    model.blocks[action.kind] = { name: action.kind, settings };
  } else if (action.do === "link") {
    const { from, to } = action;
    model.connections[from + to] = { from: idOf(from), to: idOf(to) };
  } else if (action.do === "set") {
    const block = model.blocks[idOf(action.kind)];
    Object.assign(block?.settings ?? {}, { [action.key]: action.value });
  }
  if (action.do === "name") {
    const block = model.blocks[idOf(action.kind)];
    Object.assign(block?.settings ?? {}, { [action.key]: idOf(action.of) });
  }
  if (["add", "link", "set", "name"].includes(action.do)) {
    now.finished = false;
  }
  if (action.do === "run") now.started = true;
  if (action.do === "fastForward") now.finished = true;
  if (action.do === "answer") now.answer = 0;
}

test("no step is done before its actions, and each is done after them", () => {
  for (const lesson of lessons) {
    const doc = lesson.start ? example(lesson.start) : emptyDoc();
    const now = situation(structuredClone(doc));
    for (const step of lesson.steps) {
      const name = `${lesson.id}: ${step.title}`;
      now.answer = null;
      expect(isDone(step, now), name).toBe(false);
      for (const action of step.solve) act(now, action);
      expect(isDone(step, now), name).toBe(true);
    }
  }
});

test("lesson 2 passes through the examples that its numbers come from", () => {
  const lesson = lessons.find(({ id }) => id === "near-full-load");
  const doc = structuredClone(example("single-server"));
  const now = situation(doc);
  const seen = lesson?.steps.map((step) => {
    for (const action of step.solve) act(now, action);
    return JSON.parse(JSON.stringify(now.doc.model.blocks));
  });
  const { blocks: busy } = example("single-server-busy").model;
  const { blocks: even } = example("single-server-even").model;
  const { blocks: two } = example("single-server-two").model;
  expect(seen?.slice(2)).toEqual([busy, even, two]);

  // "Over 30 days, the average time rises from about 15 minutes to about 23."
  const time = (name: string) => {
    const file = new URL(`${name}/results.json`, examples);
    const { timeInSystem } = JSON.parse(readFileSync(file, "utf8"));
    return Math.round(timeInSystem.mean / 60);
  };
  expect(time("single-server")).toBe(15);
  expect(time("single-server-busy")).toBe(23);
  expect(time("single-server-even")).toBe(4);
  expect(time("single-server-two")).toBe(5);
});

test("lesson 3 passes through the examples that its numbers come from", () => {
  const lesson = lessons.find(({ id }) => id === "staff-and-shifts");
  const now = situation(structuredClone(example("single-server-two")));
  const settings = (doc: Doc) =>
    Object.values(doc.model.blocks).map((block) => block.settings);
  const seen = lesson?.steps.map((step) => {
    for (const action of step.solve) act(now, action);
    return structuredClone(settings(now.doc));
  });
  expect(seen?.[2]).toEqual(settings(example("shifts")));
  expect(seen?.[4]).toEqual(settings(example("shifts-lunch")));
  expect(seen?.[5]).toEqual(settings(example("shifts-breakdown")));
  const time = (name: string) => {
    const file = new URL(`${name}/results.json`, examples);
    const { timeInSystem } = JSON.parse(readFileSync(file, "utf8"));
    return Math.round(timeInSystem.mean / 60);
  };
  // The numbers that the lesson says.
  expect(
    ["single-server-two", "shifts", "shifts-lunch", "shifts-breakdown"].map(
      time,
    ),
  ).toEqual([5, 6, 12, 15]);
});

test("reads settings as one number", () => {
  expect(numberOf({ value: 4.2, unit: "min" })).toBeCloseTo(252);
  expect(
    numberOf({
      from: "uniform",
      min: { value: 1, unit: "min" },
      max: { value: 3, unit: "min" },
    }),
  ).toBe(120);
  expect(numberOf(null)).toBeNull();
});

test("a model survives the trip through a link", () => {
  for (const name of readdirSync(examples)) {
    const doc = example(name);
    doc.model.name = "จำลอง + / = 📦";
    const hash = toHash(doc);
    expect(hash).toMatch(/^#open=[\w-]+$/);
    expect(fromHash(hash)).toEqual(JSON.parse(JSON.stringify(doc)));
  }
  expect(fromHash("#open=%%%")).toBeNull();
  expect(fromHash("#open=e30")).toBeNull();
  expect(fromHash("")).toBeNull();
});

test("the starter model is the single-server example", () => {
  expect(example("single-server")).toEqual(starterDoc());
});
