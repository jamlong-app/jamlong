// The logic of an object as steps: changing them, drawing them, and saying
// their formulas in words. What they mean is up to the engine.

import {
  allStates,
  allSteps,
  attributeKeys,
  type Doc,
  functionsFor,
  givesValue,
  inside,
  linksAt,
  logicField,
  logicOf,
  messagesIn,
  type Population,
  parsePercent,
  parseQuantity,
  populationsOf,
  round,
  settingOf,
  signature,
  specOf,
  stepsOf,
  titleOf,
} from "@jamlong/document";
import type { BuiltIn, Hook, LogicStep } from "@jamlong/schema-types";
import { text } from "./strings";

/** Where steps are: at a moment of an object, in a function of the model, or in
 * a state of a type. */
export type Moment = Hook | "function" | "state";
export type Steps = Partial<Record<Moment, LogicStep[]>>;
export type StepKind = LogicStep["do"];
export type Side = "yes" | "no";

/** What logic belongs to. */
export type Site =
  | { doc: Doc; id: string; kind: string }
  | { doc: Doc; inputs: string[] }
  /** `around` says what happens before these steps, and after them. `of` is the
   * type that has the state. */
  | { doc: Doc; around: [string, string]; of?: string };

/** The Populations whose agents can come to these steps. */
export function populationsAt(site: Site): Population[] {
  if (!("id" in site)) {
    return populationsOf(site.doc.model, "of" in site ? site.of : undefined);
  }
  const settings = site.doc.model.blocks[site.id]?.settings;
  return settings?.kind === "population" ? [settings] : [];
}

/** Whether what other agents do can be asked at any time, because all of them
 * act now and then. */
export const looksAgain = (all: Population[]) =>
  all.length > 0 && all.every((it) => settingOf(it, "every") != null);

/** Whether places are cells, so that there are no metres. */
export const isGrid = (all: Population[]) =>
  all.length > 0 && all.every((it) => settingOf(it, "space") === "grid");

/** A step that is always there. Those of the user come after its moment. */
export type Fixed = Omit<BuiltIn, "hook"> & { hook?: Moment | null };

const aroundFunction: Fixed[] = [
  { name: text.functions.starts, hook: "function", settings: [] },
  { name: text.functions.ends, settings: [] },
];
export function flowOf(site: Site): Fixed[] {
  if ("id" in site) return specOf(site.kind).flow;
  if ("inputs" in site) return aroundFunction;
  const [before, after] = site.around;
  return [
    { name: before, hook: "state", settings: [] },
    { name: after, settings: [] },
  ];
}

/** The moment of a place, in words. */
export const sayMoment = (site: Site, hook: Moment) =>
  "around" in site
    ? site.around[0]
    : "id" in site && site.kind === "population"
      ? text.logic.whenAgents[hook === "on_act" ? hook : "on_create"]
      : text.logic.when[hook];

/** In the order that the engine numbers their steps. */
export const hooks: Moment[] = [
  "on_create",
  "on_arrive",
  "on_start",
  "on_finish",
  "on_leave",
  "on_act",
  "function",
  "state",
];

export interface Numbered {
  /** As in the problems of the engine, from 1. */
  n: number;
  step: LogicStep;
  hook: Moment;
  /** The steps that it is one of. */
  list: LogicStep[];
  index: number;
}

/** All steps with their numbers: from top to bottom, yes before no. */
export function numbered(steps: Steps): Numbered[] {
  const all: Numbered[] = [];
  const walk = (list: LogicStep[], hook: Moment) =>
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
  hook: Moment;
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

export const newStep = (kind: StepKind, site: Site): LogicStep => {
  const l = text.logic;
  const { doc } = site;
  const isAgent = populationsAt(site).length > 0;
  const pools = Object.entries(doc.model.blocks).filter(
    ([, block]) => block.settings.kind === "resourcePool",
  );
  const pool = pools[0]?.[0] ?? null;
  switch (kind) {
    case "if": {
      const test = isAgent ? "contacts() > 0" : "order.rush";
      return { do: "if", test, yes: [], no: [] };
    }
    case "set": {
      const [first] = Object.values(attributeKeys(doc.model));
      if (!isAgent) return { do: "set", what: "order.rush", to: "true" };
      return {
        do: "set",
        what: first ? logicField(first) : "my_value",
        to: "1",
      };
    }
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
    case "call": {
      const [first] = Object.values(doc.model.functions ?? {});
      const values = (first?.inputs ?? []).map(() => "1");
      return { do: "call", function: first?.name ?? "", values };
    }
    case "give":
      return { do: "give", value: "1" };
    case "message":
      return {
        ...{ do: "message", text: messagesIn(doc.model)[0] ?? "" },
        ...(isAgent && { to: "contact" as const }),
      };
    case "move":
      return { do: "move", to: "anywhere" };
    case "create":
    case "remove":
      return { do: kind };
  }
};

/** Whether time can pass at this place. */
export function canTakeTime(site: Site, hook: Moment) {
  if (!("id" in site)) return false;
  const spec = specOf(site.kind);
  const hasLine = spec.settings.some(({ key }) => key === "maxWaiting");
  return hook === "on_arrive" && hasLine && !spec.secondIn;
}

export const canSend = (site: Site, hook: Moment) => {
  if (!("id" in site)) return "inputs" in site;
  const spec = specOf(site.kind);
  const isEarly = hook === "on_arrive" && spec.hooks.includes("on_leave");
  return spec.hasOut && !isEarly;
};

/* Formulas in words */

export interface Value {
  /** As formulas write it. */
  formula: string;
  label: string;
  is: "yesNo" | "number" | "time" | "type" | "state";
  readOnly?: boolean;
}

/** What a formula can ask here. */
export function valuesAt(site: Site, hook: Moment): Value[] {
  const { doc } = site;
  const f = text.logic.fields;
  const keys = attributeKeys(doc.model);
  const attributes = Object.entries(doc.model.attributes ?? {}).map(
    ([key, it]): Value => ({
      formula: logicField(keys[key] ?? ""),
      label: it.name,
      is: it.measures === "time" ? "time" : "number",
    }),
  );
  const inputs = "inputs" in site ? site.inputs : [];
  const isAgent = populationsAt(site).length > 0;
  const list: Value[] = [
    ...inputs.map(
      (name): Value => ({ formula: name, label: name, is: "number" }),
    ),
    ...(isAgent
      ? []
      : [{ formula: "order.rush", label: f.rush, is: "yesNo" } as const]),
    { formula: "order.type", label: f.type, is: "type", readOnly: true },
    ...statesAt(doc),
    ...attributes,
    { formula: "order.age", label: f.age, is: "time", readOnly: true },
    { formula: "order.number", label: f.number, is: "number", readOnly: true },
    ...(isAgent ? othersAt(doc) : []),
  ];
  if (hook === "on_start") {
    list.push({ formula: "order.work_time", label: f.workTime, is: "time" });
  }
  list.push({
    ...{ formula: "time_of_day()", label: f.clock, is: "time" },
    readOnly: true,
  });
  const links = "id" in site ? linksAt(doc, site.id, "exit") : [];
  links.forEach((link, i) => {
    const to = titleOf(doc, doc.model.connections[link]?.to ?? "");
    list.push({
      ...{ formula: `waiting_at(${i + 1})`, label: f.line(to), is: "number" },
      readOnly: true,
    });
  });
  return list;
}

/** What an agent can ask about the others. */
function othersAt({ model }: Doc): Value[] {
  const f = text.logic.fields;
  const names = [...new Set(allStates(model).map(({ state }) => state.name))];
  const count = (formula: string, label: string): Value => ({
    ...{ formula, label, is: "number", readOnly: true },
  });
  return [
    count("contacts()", f.contacts),
    ...names.map((it) => count(`contacts_in(${toText(it)})`, f.contactsIn(it))),
    count("agents()", f.agents),
    ...names.map((it) => count(`agents_in(${toText(it)})`, f.agentsIn(it))),
  ];
}

/** Those that say something else at every moment, about agents or the time. */
export const changesByItself = ({ formula }: Value) =>
  /^(order\.age|time_of_day\(|contacts|agents)/.test(formula);

/** The state itself, and whether an order is in one with others inside. */
function statesAt({ model }: Doc): Value[] {
  const f = text.logic.fields;
  const all = allStates(model);
  if (all.length === 0) return [];
  const groups = all.filter(
    ({ type, id }) => inside(type.states ?? {}, id).length > 0,
  );
  const names = [...new Set(groups.map(({ state }) => state.name))];
  return [
    { formula: "order.state", label: f.state, is: "state", readOnly: true },
    ...names.map(
      (name): Value => ({
        ...{ formula: `is_in(${toText(name)})`, label: f.isIn(name) },
        ...{ is: "yesNo", readOnly: true },
      }),
    ),
  ];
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
  const [, not, plain] = /^(not )?(.+)$/.exec(test) ?? [];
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
  if (isNamed(value) && !isText(to)) return { on: "formula" };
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

/** Whether it is one of the types or states, by its name. */
export const isNamed = ({ is }: Value) => is === "type" || is === "state";

export const startTest = (value: Value, doc: Doc): string => {
  if (value.is === "yesNo") return value.formula;
  if (value.is === "time") return `${value.formula} > minutes(10)`;
  if (value.is === "number") return `${value.formula} > 1`;
  return `${value.formula} == ${toText(namesFor(value, doc)[0] ?? "")}`;
};

/** All types, or all states that have nothing inside. */
export function namesFor({ is }: Value, { model }: Doc): string[] {
  const types = Object.values(model.entityTypes ?? {});
  if (is === "type") return types.map(({ name }) => name);
  const states = allStates(model).filter(
    ({ type, id }) => inside(type.states ?? {}, id).length === 0,
  );
  return [...new Set(states.map(({ state }) => state.name))];
}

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

/** The use of a function of the model, if a formula is nothing else. */
export function readCall(formula: string, doc: Doc) {
  const [, name, inner] =
    /^([A-Za-z_]\w*)\((.*)\)$/s.exec(formula.trim()) ?? [];
  const all = Object.values(doc.model.functions ?? {});
  const it = all.find((one) => one.name === name);
  if (!it || inner === undefined) return null;
  const values: string[] = [];
  let [depth, start, quote] = [0, 0, ""];
  for (let at = 0; at < inner.length; at++) {
    const c = inner[at] ?? "";
    if (quote) {
      if (c === "\\") at++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      values.push(inner.slice(start, at).trim());
      start = at + 1;
    }
    // Then the last bracket belongs to something else.
    if (depth < 0) return null;
  }
  const last = inner.slice(start).trim();
  if (last || values.length > 0) values.push(last);
  return { function: it.name, values };
}
export const writeCall = (name: string, values: string[]) =>
  `${name}(${values.join(", ")})`;

/** The functions that a formula can use, by their names. */
export const functionsIn = (doc: Doc) =>
  Object.values(doc.model.functions ?? {})
    .filter(givesValue)
    .map((it) => ({ name: it.name, say: signature(it), it }));

/** A function with other inputs than before keeps the values that it had. */
export const valuesFor = (doc: Doc, name: string, before: string[]) => {
  const all = Object.values(doc.model.functions ?? {});
  const inputs = all.find((it) => it.name === name)?.inputs ?? [];
  return inputs.map((_, i) => before[i] ?? "1");
};

/** A formula in words, as far as it is one of these values. */
function sayValue(formula: string, values: Value[]): string {
  if (formula.trim() === "") return "?";
  if (isText(formula)) return fromText(formula);
  const known = values.find((it) => it.formula === formula);
  return known?.label ?? fromFormula(formula);
}

/** A condition in words. */
export function sayTest(source: string, values: Value[]): string {
  const l = text.logic;
  const test = readTest(source, values);
  if (test.on === "chance") return l.say.chance(test.percent);
  if (test.on === "formula") return sayValue(source, values);
  const { value, sign, to } = test;
  if (value.is === "yesNo") {
    return to === "no" ? l.say.notSo(value.label) : value.label;
  }
  return `${value.label} ${l.signs[sign]} ${sayValue(to, values)}`;
}

/** What stands on a step in the diagram. */
export function sayStep(step: LogicStep, values: Value[], doc: Doc): string {
  const l = text.logic;
  const show = (formula: string) => sayValue(formula, values);
  const pool = (id: string | null | undefined) =>
    id && doc.model.blocks[id] ? titleOf(doc, id) : "?";
  switch (step.do) {
    case "if":
      return `${sayTest(step.test, values)}?`;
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
    case "call":
      return step.function
        ? writeCall(step.function, (step.values ?? []).map(show))
        : "?";
    case "give":
      return l.say.give(show(step.value));
    case "message":
      return l.say.tell[step.to ?? "itself"](step.text || "?");
    case "move":
      return l.say.move[step.to](step.within ? show(step.within) : null);
    case "create":
    case "remove":
      return l.kinds[step.do];
  }
}

export const readChance = (typed: string) => parsePercent(typed);

/** Whether the logic of an object, or that of the states of a type, records a
 * time under this name. */
export function recordsTime(doc: Doc, id: string, name: string): boolean {
  const { logic, settings } = doc.model.blocks[id] ?? {};
  const states = Object.values(doc.model.entityTypes?.[id]?.states ?? {});
  const own = logic
    ? [logic]
    : states.flatMap((it) => logicOf(it).map((part) => part.logic));
  const start = `record(${toText(name)}, `;
  // A function records for whoever uses it.
  const used = Object.values(functionsFor(doc.model, own));
  const formulas = [...own, ...used.map((it) => it.logic)].flatMap((it) => [
    ...allSteps(stepsOf(it)).flatMap((step) =>
      step.do === "record" && step.name === name ? [step.value] : [],
    ),
    ...("script" in it ? it.script : "").split("\n").flatMap((line) => {
      const text = line.trim();
      return text.startsWith(start) ? [text.slice(start.length, -1)] : [];
    }),
  ]);
  const site: Site = settings
    ? { doc, id, kind: settings.kind }
    : { doc, inputs: [] };
  const times = valuesAt(site, "on_start").filter((it) => it.is === "time");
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
  boxes: { x: number; y: number; n?: number; builtIn?: Fixed }[];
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
/** Whether no order gets past these steps, since a function ends in them. */
const endsIn = (steps: LogicStep[]): boolean => {
  const last = steps.at(-1);
  if (last?.do === "if") return endsIn(last.yes ?? []) && endsIn(last.no ?? []);
  return last?.do === "give";
};

export function chartOf(flow: Fixed[], steps: Steps): Chart {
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
      if (!endsIn(list.slice(0, index))) add(x, y, { ...place, index });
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
        if (!endsIn(part.list)) {
          add(part.at, end, { ...inner, index: part.list.length });
        }
        return end;
      });
      const end = Math.max(...ends) + LINK;
      parts.forEach((part, i) => {
        if (endsIn(part.list) && !endsIn([step])) return;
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
    if (!endsIn(list)) add(middle, y, { hook, index: list.length });
    if (i === flow.length - 1) y += LINK;
  });
  chart.height = y + 16;
  return chart;
}
