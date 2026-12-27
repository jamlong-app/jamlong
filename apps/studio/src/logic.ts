// The logic of an object as steps: changing them, drawing them, and saying
// their formulas in words. What they mean is up to the engine.

import {
  allSteps,
  attributeKeys,
  type Doc,
  linksAt,
  logicField,
  parsePercent,
  parseQuantity,
  round,
  specOf,
  stepsOf,
  titleOf,
} from "@jamlong/document";
import type { BuiltIn, Hook, LogicStep } from "@jamlong/schema-types";
import { text } from "./strings";

export type Steps = Partial<Record<Hook, LogicStep[]>>;
export type StepKind = LogicStep["do"];
export type Side = "yes" | "no";

/** In the order that the engine numbers their steps. */
export const hooks: Hook[] = [
  "on_create",
  "on_arrive",
  "on_start",
  "on_finish",
  "on_leave",
];

export interface Numbered {
  /** As in the problems of the engine, from 1. */
  n: number;
  step: LogicStep;
  hook: Hook;
  /** The steps that it is one of. */
  list: LogicStep[];
  index: number;
}

/** All steps with their numbers: from top to bottom, yes before no. */
export function numbered(steps: Steps): Numbered[] {
  const all: Numbered[] = [];
  const walk = (list: LogicStep[], hook: Hook) =>
    list.forEach((step, index) => {
      all.push({ n: all.length + 1, step, hook, list, index });
      if (step.do !== "if") return;
      walk(step.yes ?? [], hook);
      walk(step.no ?? [], hook);
    });
  for (const hook of hooks) walk(steps[hook] ?? [], hook);
  return all;
}

/** Where a + is: in the steps of a hook, or on one side of a decision. */
export interface Spot {
  hook: Hook;
  /** The number of the decision. */
  inside?: number;
  side?: Side;
  index: number;
}

const changed = <T>(steps: Steps, change: (copy: Steps) => T) => {
  const copy = structuredClone(steps);
  for (const { step } of numbered(copy)) {
    if (step.do === "if") {
      step.yes ??= [];
      step.no ??= [];
    }
  }
  return { steps: copy, result: change(copy) };
};
const numberOf = (steps: Steps, step: LogicStep | undefined) =>
  numbered(steps).find((it) => it.step === step)?.n ?? null;

/** The steps with one more, and its number. */
export const insertStep = (steps: Steps, spot: Spot, step: LogicStep) =>
  changed(steps, (copy) => {
    const around = numbered(copy).find((it) => it.n === spot.inside)?.step;
    let list = around?.do === "if" ? around[spot.side ?? "yes"] : undefined;
    if (!around) {
      copy[spot.hook] ??= [];
      list = copy[spot.hook];
    }
    list?.splice(spot.index, 0, step);
    return numberOf(copy, step);
  });

export const removeStep = (steps: Steps, n: number) =>
  changed(steps, (copy) => {
    const it = numbered(copy)[n - 1];
    it?.list.splice(it.index, 1);
    for (const hook of hooks) {
      if (copy[hook]?.length === 0) delete copy[hook];
    }
  }).steps;

export const changeStep = (steps: Steps, n: number, step: LogicStep) =>
  changed(steps, (copy) => {
    const it = numbered(copy)[n - 1];
    if (it) it.list[it.index] = step;
  }).steps;

/** Up or down among the steps beside it. */
export const moveStep = (steps: Steps, n: number, by: -1 | 1) =>
  changed(steps, (copy) => {
    const it = numbered(copy)[n - 1];
    if (!it?.list[it.index + by]) return n;
    it.list.splice(it.index, 1);
    it.list.splice(it.index + by, 0, it.step);
    return numberOf(copy, it.step) ?? n;
  });

export const newStep = (kind: StepKind, doc: Doc): LogicStep => {
  const l = text.logic;
  const pools = Object.entries(doc.model.blocks).filter(
    ([, block]) => block.settings.kind === "resourcePool",
  );
  const pool = pools[0]?.[0] ?? null;
  switch (kind) {
    case "if":
      return { do: "if", test: "order.rush", yes: [], no: [] };
    case "set":
      return { do: "set", what: "order.rush", to: "true" };
    case "count":
      return { do: "count", name: l.newCount };
    case "record":
      return { do: "record", name: l.fields.age, value: "order.age" };
    case "print":
      return { do: "print", value: `"${l.newText}"` };
    case "send":
      return { do: "send", to: '"shortest"' };
    case "wait":
      return { do: "wait", time: "minutes(1)" };
    case "seize":
      return { do: "seize", pool, count: 1 };
    case "release":
      return { do: "release", pool };
  }
};

/** Whether time can pass at this place. */
export function canTakeTime(kind: string, hook: Hook) {
  const spec = specOf(kind);
  const hasLine = spec.settings.some(({ key }) => key === "maxWaiting");
  return hook === "on_arrive" && hasLine && !spec.secondIn;
}

export const canSend = (kind: string, hook: Hook) => {
  const spec = specOf(kind);
  const isEarly = hook === "on_arrive" && spec.hooks.includes("on_leave");
  return spec.hasOut && !isEarly;
};

/* Formulas in words */

export interface Value {
  /** As formulas write it. */
  formula: string;
  label: string;
  is: "yesNo" | "number" | "time" | "type";
  readOnly?: boolean;
}

/** What a formula can ask here. */
export function valuesAt(doc: Doc, id: string, hook: Hook): Value[] {
  const f = text.logic.fields;
  const keys = attributeKeys(doc.model);
  const attributes = Object.entries(doc.model.attributes ?? {}).map(
    ([key, it]): Value => ({
      formula: logicField(keys[key] ?? ""),
      label: it.name,
      is: it.measures === "time" ? "time" : "number",
    }),
  );
  const list: Value[] = [
    { formula: "order.rush", label: f.rush, is: "yesNo" },
    { formula: "order.type", label: f.type, is: "type", readOnly: true },
    ...attributes,
    { formula: "order.age", label: f.age, is: "time", readOnly: true },
    { formula: "order.number", label: f.number, is: "number", readOnly: true },
  ];
  if (hook === "on_start") {
    list.push({ formula: "order.work_time", label: f.workTime, is: "time" });
  }
  list.push({
    ...{ formula: "time_of_day()", label: f.clock, is: "time" },
    readOnly: true,
  });
  linksAt(doc, id, "exit").forEach((link, i) => {
    const to = titleOf(doc, doc.model.connections[link]?.to ?? "");
    list.push({
      ...{ formula: `waiting_at(${i + 1})`, label: f.line(to), is: "number" },
      readOnly: true,
    });
  });
  return list;
}

const UNITS = { s: "seconds", min: "minutes", h: "hours" } as const;

/** "5 min" becomes `minutes(5)`. Everything else stays as it is. */
export function toFormula(typed: string): string {
  const time = /[a-z]/i.test(typed) ? parseQuantity(typed, "time") : null;
  if (!time) return typed.trim();
  const { value, unit } = time;
  if (unit === "ms") return `seconds(${round(value / 1000)})`;
  if (unit === "d") return `hours(${round(value * 24)})`;
  return `${UNITS[unit as keyof typeof UNITS]}(${value})`;
}

export function fromFormula(formula: string): string {
  const [, name, value] =
    /^(seconds|minutes|hours)\((\d+(?:\.\d+)?)\)$/.exec(formula) ?? [];
  const unit = Object.entries(UNITS).find(([, it]) => it === name)?.[0];
  return unit ? `${value} ${unit}` : formula;
}

export const isText = (formula: string) =>
  /^"(?:[^"\\\n]|\\["\\])*"$/.test(formula);
export const toText = (typed: string) =>
  `"${typed.replace(/[\\"]/g, "\\$&").replace(/\n/g, " ")}"`;
export const fromText = (formula: string) =>
  formula.slice(1, -1).replace(/\\(.)/g, "$1");

export const signs = [">", ">=", "<", "<=", "==", "~="] as const;
export type Sign = (typeof signs)[number];

/** A condition that fits in three fields. */
export type Test =
  | { on: "chance"; percent: number }
  | { on: "value"; value: Value; sign: Sign; to: string }
  | { on: "formula" };

export function readTest(test: string, values: Value[]): Test {
  const [, not, plain] = /^(not )?(\S+)$/.exec(test) ?? [];
  const yesNo = values.find((it) => it.is === "yesNo" && it.formula === plain);
  if (yesNo) {
    return { on: "value", value: yesNo, sign: "==", to: not ? "no" : "yes" };
  }
  const [, chance] = /^math\.random\(\) < (\d+(?:\.\d+)?)$/.exec(test) ?? [];
  if (chance) return { on: "chance", percent: round(Number(chance) * 100) };
  const value = values.find((it) => test.startsWith(`${it.formula} `));
  const rest = value ? test.slice(value.formula.length + 1) : "";
  const [, sign, to] = /^(>=|<=|==|~=|>|<) (.*)$/.exec(rest) ?? [];
  // More than one comparison is a formula of its own.
  const isMore = isText(to ?? "")
    ? false
    : /[<>=~]|\b(and|or)\b/.test(to ?? "");
  const isKnown = value && sign !== undefined && to !== undefined;
  if (!isKnown || isMore || value.is === "yesNo") return { on: "formula" };
  if (value.is === "type" && !isText(to)) return { on: "formula" };
  return { on: "value", value, sign: sign as Sign, to };
}

export function writeTest(test: Exclude<Test, { on: "formula" }>): string {
  if (test.on === "chance") {
    return `math.random() < ${round(test.percent / 100)}`;
  }
  const { value, sign, to } = test;
  if (value.is !== "yesNo") return `${value.formula} ${sign} ${to}`;
  return to === "no" ? `not ${value.formula}` : value.formula;
}

export const startTest = (value: Value, doc: Doc): string => {
  if (value.is === "yesNo") return value.formula;
  if (value.is === "time") return `${value.formula} > minutes(10)`;
  if (value.is === "number") return `${value.formula} > 1`;
  const [first] = Object.values(doc.model.entityTypes ?? {});
  return `${value.formula} == ${toText(first?.name ?? "")}`;
};

/** How a value changes: it becomes something, or it grows by something. */
export type Way = "=" | "+" | "*";
export function readSet(what: string, to: string): { way: Way; by: string } {
  for (const way of ["+", "*"] as const) {
    const start = `${what} ${way} `;
    const by = to.slice(start.length);
    // Without brackets, only a single value means the same.
    if (to.startsWith(start) && /^([\w.]+(\([\w., ]*\))?|\(.*\))$/.test(by)) {
      return { way, by };
    }
  }
  return { way: "=", by: to };
}
export const writeSet = (what: string, way: Way, by: string) => {
  if (way === "=") return by;
  const isOne = /^([\w.]*(\([\w., ]*\))?|\(.*\))$/.test(by);
  return `${what} ${way} ${isOne ? by : `(${by})`}`;
};

/** What stands on a step in the diagram. */
export function sayStep(step: LogicStep, values: Value[], doc: Doc): string {
  const l = text.logic;
  const label = (formula: string) =>
    values.find((it) => it.formula === formula)?.label ?? fromFormula(formula);
  const show = (formula: string) =>
    formula.trim() === ""
      ? "?"
      : isText(formula)
        ? fromText(formula)
        : label(formula);
  const pool = (id: string | null | undefined) =>
    id && doc.model.blocks[id] ? titleOf(doc, id) : "?";
  switch (step.do) {
    case "if": {
      const test = readTest(step.test, values);
      if (test.on === "chance") return l.say.chance(test.percent);
      if (test.on === "formula") return `${show(step.test)}?`;
      const { value, sign, to } = test;
      if (value.is === "yesNo") {
        return to === "no" ? l.say.notSo(value.label) : `${value.label}?`;
      }
      return `${value.label} ${l.signs[sign]} ${show(to)}?`;
    }
    case "set": {
      if (step.what === "order.rush" && step.to === "true") return l.say.rush;
      if (step.what === "order.rush" && step.to === "false") {
        return l.say.normal;
      }
      const { way, by } = readSet(step.what, step.to);
      const sign = { "=": "=", "+": "+", "*": "×" }[way];
      return `${show(step.what)} ${sign} ${show(by)}`;
    }
    case "count":
      return l.say.count(step.name || "?");
    case "record":
      return l.say.record(step.name || "?");
    case "print":
      return l.say.print(show(step.value));
    case "send":
      if (step.to === '"shortest"') return l.say.shortest;
      if (step.to === '"nearest"') return l.say.nearest;
      return l.say.exit(show(step.to));
    case "wait":
      return l.say.wait(show(step.time));
    case "seize":
      return l.say.seize(step.count ?? 1, pool(step.pool));
    case "release":
      return l.say.release(pool(step.pool));
  }
}

export const readChance = (typed: string) => parsePercent(typed);

/** Whether the logic of an object records a time under this name. */
export function recordsTime(doc: Doc, id: string, name: string): boolean {
  const { logic } = doc.model.blocks[id] ?? {};
  if (!logic) return false;
  const inScript = "script" in logic ? logic.script : "";
  const start = `record(${toText(name)}, `;
  const formulas = [
    ...allSteps(stepsOf(logic)).flatMap((it) =>
      it.do === "record" && it.name === name ? [it.value] : [],
    ),
    ...inScript.split("\n").flatMap((line) => {
      const text = line.trim();
      return text.startsWith(start) ? [text.slice(start.length, -1)] : [];
    }),
  ];
  const times = valuesAt(doc, id, "on_start").filter((it) => it.is === "time");
  return (
    formulas.length > 0 &&
    formulas.every((it) => times.some(({ formula }) => formula === it))
  );
}

/* The drawing */

export const BOX = { width: 178, height: 40 };
const LINK = 36;
const GAP = 26;

export interface Chart {
  width: number;
  height: number;
  boxes: { x: number; y: number; n?: number; builtIn?: BuiltIn }[];
  adds: { x: number; y: number; spot: Spot }[];
  tags: { x: number; y: number; n: number; side: Side }[];
  lines: string;
  tips: string;
}

const widthOf = (list: LogicStep[]): number =>
  Math.max(
    BOX.width,
    ...list.map((step) =>
      step.do === "if"
        ? widthOf(step.yes ?? []) + widthOf(step.no ?? []) + GAP
        : BOX.width,
    ),
  );

/** From top to bottom, with both sides of a decision beside each other. */
export function chartOf(flow: BuiltIn[], steps: Steps): Chart {
  const numbers = new Map(numbered(steps).map((it) => [it.step, it.n]));
  const widths = flow.map(({ hook }) => widthOf((hook && steps[hook]) || []));
  const width = Math.max(BOX.width, ...widths) + 40;
  const chart: Chart = {
    ...{ width, height: 0, boxes: [], adds: [], tags: [] },
    ...{ lines: "", tips: "" },
  };
  const middle = width / 2;
  const arrow = (x: number, y: number) => {
    chart.lines += `M${x} ${y}V${y + LINK}`;
    chart.tips += `M${x - 4} ${y + LINK - 7}h8l-4 7z`;
  };
  const add = (x: number, y: number, spot: Spot) =>
    chart.adds.push({ x, y: y + LINK / 2, spot });

  /** Draws steps from here, and returns where they end. */
  const draw = (
    list: LogicStep[],
    x: number,
    top: number,
    place: Omit<Spot, "index">,
  ): number => {
    let y = top;
    list.forEach((step, index) => {
      add(x, y, { ...place, index });
      arrow(x, y);
      y += LINK;
      const n = numbers.get(step) ?? 0;
      chart.boxes.push({ x: x - BOX.width / 2, y, n });
      y += BOX.height;
      if (step.do !== "if") return;
      const [yes, no] = [step.yes ?? [], step.no ?? []];
      const side = y - BOX.height / 2;
      const parts = [
        { side: "yes", list: yes, at: x - (widthOf(no) + GAP) / 2, by: -1 },
        { side: "no", list: no, at: x + (widthOf(yes) + GAP) / 2, by: 1 },
      ] as const;
      const ends = parts.map((part) => {
        const edge = x + (part.by * BOX.width) / 2;
        chart.lines += `M${edge} ${side}H${part.at}V${y}`;
        chart.tags.push({ x: part.at, y: side - 9, n, side: part.side });
        const inner = { ...place, inside: n, side: part.side };
        const end = draw(part.list, part.at, y, inner);
        add(part.at, end, { ...inner, index: part.list.length });
        return end;
      });
      const end = Math.max(...ends) + LINK;
      parts.forEach((part, i) => {
        chart.lines += `M${part.at} ${ends[i]}V${end}H${x}`;
      });
      y = end;
    });
    return y;
  };

  let y = 14;
  flow.forEach((builtIn, i) => {
    if (i > 0) {
      arrow(middle, y);
      y += LINK;
    }
    chart.boxes.push({ x: middle - BOX.width / 2, y, builtIn });
    y += BOX.height;
    const { hook } = builtIn;
    if (!hook) return;
    const list = steps[hook] ?? [];
    y = draw(list, middle, y, { hook });
    add(middle, y, { hook, index: list.length });
    if (i === flow.length - 1) y += LINK;
  });
  chart.height = y + 16;
  return chart;
}
