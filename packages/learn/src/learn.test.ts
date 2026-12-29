import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import {
  copyLinked,
  DAY_SHIFT,
  type Doc,
  emptyDoc,
  experimentsOf,
  group,
  insideOf,
  shownOf,
  specOf,
  starterDoc,
  toDoc,
} from "@jamlong/document";
import { standardWidth } from "@jamlong/renderer";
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
  const more = existsSync(new URL(`${name}/experiments.json`, examples));
  return toDoc(
    read("model.json"),
    read("layout.json"),
    // A lesson does not make the tests of its example.
    more ? read("experiments.json") : undefined,
  );
};

const situation = (doc: Doc) => ({
  ...{ doc, in3d: false, started: false, finished: false },
  compared: 0,
  answer: null as number | null,
});

/** Always the same names, so the examples of a lesson have them too. */
let named = 0;
const newId = () => `n${++named}`;

/** What the studio does for "Do it for me", without the studio. */
function act(now: ReturnType<typeof situation>, action: Action) {
  const { model } = now.doc;
  const copies = Object.values(model.blocks).flatMap(({ settings }) =>
    settings.kind === "subsystem" ? [settings] : [],
  );
  const firstCopy = Object.keys(model.blocks).find(
    (id) => model.blocks[id]?.settings.kind === "subsystem",
  );
  const idOf = (kind: string) =>
    Object.keys((kind === "schedule" && model.schedules) || {})[0] ??
    (Object.keys(model.blocks).find(
      (id) => model.blocks[id]?.settings.kind === kind,
    ) as string);
  const linkOf = (from: string, to: string) =>
    Object.keys(model.connections).find((id) => {
      const link = model.connections[id];
      return link?.from === idOf(from) && link.to === idOf(to);
    });
  if (action.do === "add") {
    const settings = { ...specOf(action.kind).defaults } as Settings;
    model.blocks[action.kind] = { name: action.kind, settings };
    if (action.at) {
      const { footprint, name } = specOf(action.kind);
      const [x, y] = [
        action.at.x - standardWidth(footprint) / 2,
        action.at.y - footprint.length / 2,
      ];
      model.blocks[action.kind] = { name, settings };
      now.doc.layout.blocks[action.kind] = { x, y };
      if (action.into) {
        const [from, to] = action.into;
        const old = linkOf(from, to);
        if (old) delete model.connections[old];
        model.connections[from + action.kind] = {
          ...{ from: idOf(from), to: action.kind },
        };
        model.connections[action.kind + to] = {
          ...{ from: action.kind, to: idOf(to) },
        };
      }
      // It finds the only Storage by itself.
      if (["store", "retrieve"].includes(action.kind)) {
        Object.assign(settings, { storage: idOf("storage") });
      }
    }
  } else if (action.do === "link") {
    const { from, to } = action;
    model.connections[from + to] = { from: idOf(from), to: idOf(to) };
  } else if (action.do === "set") {
    const [of = "", inner = ""] = insideOf(now.doc, action.kind) ?? [];
    const block =
      model.blocks[action.id ?? idOf(action.kind)] ??
      model.subsystems?.[of]?.blocks?.[inner];
    Object.assign(block?.settings ?? {}, { [action.key]: action.value });
  } else if (action.do === "group") {
    const ids = Object.keys(model.blocks).filter(
      (id) => model.blocks[id]?.settings.kind === action.kind,
    );
    now.doc = group(now.doc, ids, "Table", newId).doc;
  } else if (action.do === "copy") {
    now.doc = copyLinked(now.doc, firstCopy ?? "", newId);
  } else if (action.do === "show") {
    const [of = "", block = ""] = insideOf(now.doc, action.kind) ?? [];
    const part = model.subsystems?.[of];
    const name = `${part?.blocks?.[block]?.name}, ${action.key}`;
    if (part) part.settings = { [newId()]: { name, block, key: action.key } };
  } else if (action.do === "own") {
    const last = copies.at(-1);
    const shown = shownOf(now.doc, last?.of);
    const { id = "" } = shown.find((it) => it.spec.key === action.key) ?? {};
    if (last) last.values = { ...last.values, [id]: action.value };
  }
  if (action.do === "schedule") {
    const { times = DAY_SHIFT } = action;
    model.schedules = { schedule: { name: "Schedule", hours: [{ times }] } };
  }
  if (action.do === "carry") {
    const link = model.connections[linkOf(action.from, action.to) ?? ""];
    if (link) link.movedBy = idOf("fleet");
  }
  if (action.do === "path") {
    const { layout } = now.doc;
    const points = action.points.map((at, i) => [`p${i + 1}`, at]);
    const path = { from: "p1", to: "p2" };
    layout.floor = {
      ...layout.floor,
      ...{ points: Object.fromEntries(points), paths: { aisle: path } },
    };
    for (const [id, { movedBy }] of Object.entries(model.connections)) {
      if (movedBy) layout.connections[id] = { line: "paths" };
    }
  }
  if (action.do === "logic") {
    const block = model.blocks[idOf(action.kind)];
    if (block) block.logic = action.logic;
  }
  if (action.do === "name") {
    const block = model.blocks[idOf(action.kind)];
    Object.assign(block?.settings ?? {}, { [action.key]: idOf(action.of) });
  }
  if (action.do === "scenario") {
    const { name, kind, key, value } = action;
    const it = experimentsOf(now.doc);
    it.factors.push({ id: "f1", block: idOf(kind), key });
    it.scenarios.push({ id: "s1", name, values: { f1: value } });
    now.doc.experiments = it;
  }
  if (action.do === "experiment") {
    const it = { ...experimentsOf(now.doc), replications: action.runs };
    now.doc.experiments = it;
    now.compared = action.runs;
  }
  const others = [
    ...["run", "look", "fastForward", "answer", "scenario", "experiment"],
  ];
  if (!others.includes(action.do)) {
    now.finished = false;
  }
  if (action.do === "look") now.in3d = true;
  if (action.do === "run") now.started = true;
  if (action.do === "fastForward") now.finished = true;
  if (action.do === "answer") now.answer = 0;
}

/** `UPDATE=1 pnpm exec vitest run packages/learn` writes the examples. */
function keepExample(folder: string, name: string, doc = emptyDoc()) {
  doc.model.name = name;
  if (process.env.UPDATE) {
    for (const file of ["model", "layout", "experiments"] as const) {
      if (!doc[file]) continue;
      const url = new URL(`${folder}/${file}.json`, examples);
      mkdirSync(new URL(".", url), { recursive: true });
      writeFileSync(url, `${JSON.stringify(doc[file], null, 2)}\n`);
    }
  }
  expect(example(folder)).toEqual(doc);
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

test("lesson 4 makes the examples that its numbers come from", () => {
  const lesson = lessons.find(({ id }) => id === "rush-orders");
  const now = situation(structuredClone(example("rush-line")));
  const seen = lesson?.steps.map((step) => {
    for (const action of step.solve) act(now, action);
    return structuredClone(now.doc);
  });
  const steps: [string, number, string][] = [
    ["rush-timed", 1, "One line, and how long rush orders take"],
    ["rush-first", 3, "Rush orders first"],
    ["rush-helped", 4, "Rush orders first, with help"],
    ["rush-script", 5, "Rush orders first, with help from a script"],
  ];
  for (const [folder, step, name] of steps)
    keepExample(folder, name, seen?.[step]);
  const results = (name: string) =>
    JSON.parse(readFileSync(new URL(`${name}/results.json`, examples), "utf8"));
  const all = steps.map(([folder]) => results(folder));
  const minutes = (seconds: number) => Math.round(seconds / 60);
  // The numbers that the lesson says.
  expect(minutes(results("rush-line").timeInSystem.mean)).toBe(15);
  expect(all.map((it) => minutes(it.timeInSystem.mean))).toEqual([
    15, 15, 11, 11,
  ]);
  const rush = all.map((it) => minutes(it.tallies[0].value.mean));
  expect(rush).toEqual([14, 7, 5, 5]);
  // The script does the same as the diagram, to the last order.
  expect(all[3]).toEqual(all[2]);
});

test("lesson 5 makes the example that its numbers come from", () => {
  const lesson = lessons.find(({ id }) => id === "better-or-luck");
  const now = situation(structuredClone(example("single-server")));
  for (const step of lesson?.steps ?? [])
    for (const action of step.solve) act(now, action);
  keepExample("steady-machine", "A steady machine", now.doc);
  const file = new URL("steady-machine/experiment-results.json", examples);
  const { measures } = JSON.parse(readFileSync(file, "utf8"));
  const { scenarios } = measures[0];
  const average = (scenario: number, runs: number) => {
    const values: number[] = scenarios[scenario].values.slice(0, runs);
    const seconds = values.reduce((a, b) => a + b, 0) / runs;
    return Number((seconds / 60).toFixed(1));
  };
  // The numbers that the lesson says.
  expect([average(0, 1), average(1, 1)]).toEqual([6.6, 8.2]);
  expect([average(0, 10), average(1, 10)]).toEqual([13.6, 12.7]);
  const { mean, halfWidth, isClear } = scenarios[1].difference;
  expect([mean, halfWidth].map((it) => (it / 60).toFixed(1))).toEqual([
    "-2.6",
    "1.0",
  ]);
  expect(isClear).toBe(true);
});

test("lesson 6 makes the examples that its numbers come from", () => {
  const lesson = lessons.find(({ id }) => id === "reusable-blocks");
  named = 0;
  const now = situation(structuredClone(example("table")));
  const seen = lesson?.steps.map((step) => {
    for (const action of step.solve) act(now, action);
    return structuredClone(now.doc);
  });
  const steps: [string, number, string][] = [
    ["tables-two", 3, "Two tables"],
    ["tables-own", 4, "Two tables, one with help"],
    ["tables-faster", 6, "Two faster tables"],
  ];
  for (const [folder, step, name] of steps)
    keepExample(folder, name, seen?.[step]);
  const time = (name: string) => {
    const file = new URL(`${name}/results.json`, examples);
    const { timeInSystem } = JSON.parse(readFileSync(file, "utf8"));
    return Math.round(timeInSystem.mean / 60);
  };
  // The numbers that the lesson says.
  expect(steps.map(([folder]) => time(folder))).toEqual([8, 6, 4]);
});

test("lesson 7 makes the examples that its numbers come from", () => {
  const lesson = lessons.find(({ id }) => id === "build-a-warehouse");
  const now = situation(structuredClone(example("small-warehouse")));
  const seen = lesson?.steps.map((step) => {
    for (const action of step.solve) act(now, action);
    return structuredClone(now.doc);
  });
  const steps: [string, number, string][] = [
    ["small-warehouse-racks", 1, "A small warehouse"],
    ["small-warehouse-fleet", 2, "A small warehouse with forklifts"],
    ["small-warehouse-paths", 5, "A small warehouse with forklifts on a path"],
  ];
  for (const [folder, step, name] of steps)
    keepExample(folder, name, seen?.[step]);
  const read = (file: string) =>
    JSON.parse(readFileSync(new URL(file, examples), "utf8"));
  const time = (name: string) =>
    Math.round(read(`${name}/results.json`).timeInSystem.mean);
  // The numbers that the lesson says, in seconds.
  expect(time("small-warehouse-racks")).toBeCloseTo(60, -1);
  expect(time("small-warehouse-fleet")).toBeCloseTo(110, -1);
  const compared = read("small-warehouse-paths/experiment-results.json");
  const { scenarios } = compared.measures[0];
  expect(Math.round(scenarios[0].mean)).toBe(121);
  expect(Math.round(scenarios[1].difference.mean)).toBe(-7);
  expect(scenarios[1].difference.isClear).toBe(true);
});

test("lesson 8 passes through the examples that its numbers come from", () => {
  const lesson = lessons.find(({ id }) => id === "find-the-bottleneck");
  const now = situation(structuredClone(example("bottleneck")));
  const seen = lesson?.steps.map((step) => {
    for (const action of step.solve) act(now, action);
    return structuredClone(now.doc.model.blocks);
  });
  expect(seen?.[2]).toEqual(example("bottleneck-cut").model.blocks);
  expect(seen?.at(-1)).toEqual(example("bottleneck-weld").model.blocks);
  const results = (name: string) =>
    JSON.parse(readFileSync(new URL(`${name}/results.json`, examples), "utf8"));
  const minutes = (name: string) =>
    Math.round(results(name).timeInSystem.mean / 60);
  // The numbers that the lesson says.
  expect(
    ["bottleneck", "bottleneck-cut", "bottleneck-weld"].map(minutes),
  ).toEqual([30, 30, 16]);
});

test("reads settings as one number", () => {
  expect(numberOf({ value: 4.2, unit: "min" })).toBeCloseTo(252);
  expect(numberOf("uniform(1 min, 3 min)")).toBe(120);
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
  const old = {
    ...{ schemaVersion: 1, name: "Old" },
    blocks: {
      a: {
        name: "Work",
        settings: {
          ...{ kind: "delay" },
          time: { from: "exponential", mean: { value: 4, unit: "min" } },
        },
      },
    },
  };
  const found = fromHash(
    toHash({ model: old, layout: { schemaVersion: 1 } } as never),
  );
  expect(found?.model.schemaVersion).toBe(3);
  expect(found?.model.blocks?.a?.settings).toMatchObject({
    time: "exponential(4 min)",
  });
  expect(fromHash("#open=%%%")).toBeNull();
  expect(fromHash("#open=e30")).toBeNull();
  expect(fromHash("")).toBeNull();
});

test("the starter model is the single-server example", () => {
  expect(example("single-server")).toEqual(starterDoc());
});
