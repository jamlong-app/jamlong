// What logic names: attributes, types, functions and Resource pools. Their names
// can change, and the logic changes with them.

import type {
  Block,
  FunctionLogic,
  Logic,
  LogicStep,
  ModelDocument,
  SharedFunction,
} from "@jamlong/schema-types";
import { allStates, logicOf } from "./states";

const reserved = ["rush", "age", "number", "type", "work_time", "state"];
const keywords =
  "and break continue do else elseif end export false for function if in local nil not or repeat return then true type until while".split(
    " ",
  );

/** Whether a formula can have it as it is. */
export const isPlain = (name: string) =>
  /^[a-z_]\w*$/i.test(name) && !keywords.includes(name);

/** A name as one word, if it can be: "Packing time" is `packing_time`. */
export function shortName(name: string): string | null {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: all of ASCII.
  if (!/^[\x00-\x7f]*$/.test(name)) return null;
  const words = name.toLowerCase().split(/[^a-z0-9]+/);
  const short = words.filter(Boolean).join("_");
  return isPlain(short) ? short : null;
}

/**
 * What formulas call each attribute. The same as `keys` in
 * `crates/sim-schema/src/names.rs`; both are tested with `names.json`.
 */
export function logicKeys(names: string[]): string[] {
  const taken = new Set(reserved);
  return names.map((given) => {
    const name = given.trim();
    const short = shortName(name);
    let key = short && !taken.has(short) ? short : name;
    for (let n = 2; taken.has(key); n++) key = `${name} ${n}`;
    taken.add(key);
    return key;
  });
}

const quote = (text: string) =>
  `"${text.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\n")}"`;
const unquote = (text: string) =>
  text.slice(1, -1).replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c));

export const logicField = (key: string) =>
  isPlain(key) ? `order.${key}` : `order[${quote(key)}]`;

/** Attributes in the order that the engine has them. */
const sorted = <T>(all: Record<string, T> | undefined) =>
  Object.entries(all ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));

/** What formulas call each attribute, by its ID. */
export function attributeKeys(model: ModelDocument): Record<string, string> {
  const all = sorted(model.attributes);
  const keys = logicKeys(all.map(([, it]) => it.name));
  return Object.fromEntries(all.map(([id], i) => [id, keys[i] ?? ""]));
}

export const stepsOf = (
  logic: Logic | FunctionLogic | null | undefined,
): LogicStep[] =>
  logic && "steps" in logic ? Object.values(logic.steps).flat() : [];

/** How a formula uses it, such as `walk_time(lines)`. */
export const signature = ({ name, inputs }: SharedFunction): string =>
  `${name}(${(inputs ?? []).join(", ")})`;

/** Whether some way through it gives a value back. */
export const givesValue = ({ logic }: SharedFunction): boolean =>
  "script" in logic
    ? /\breturn\s+\w/.test(logic.script)
    : allSteps(logic.steps).some((step) => step.do === "give");

/** Each step with all that are inside it, from top to bottom. */
export const allSteps = (steps: LogicStep[]): LogicStep[] =>
  steps.flatMap((step) =>
    step.do === "if"
      ? [step, ...allSteps(step.yes ?? []), ...allSteps(step.no ?? [])]
      : [step],
  );

/** The Resource pools that the logic of a block uses. */
export const logicPools = (block: Block): string[] =>
  allSteps(stepsOf(block.logic)).flatMap((step) =>
    (step.do === "seize" || step.do === "release") && step.pool
      ? [step.pool]
      : [],
  );

/** A copy with other pools. Null is a pool that is not there. */
export function withPools(
  logic: Logic,
  change: (pool: string) => string | null,
): Logic {
  const next = structuredClone(logic);
  for (const step of allSteps(stepsOf(next))) {
    if ((step.do === "seize" || step.do === "release") && step.pool) {
      step.pool = change(step.pool);
    }
  }
  return next;
}

const TEXT = `"(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'`;
const parts = new RegExp(
  [
    `(?<comment>--[^\\n]*)`,
    `\\border\\s*\\.\\s*(?<what>type|state)\\s*(?<sign>==|~=)\\s*(?<right>${TEXT})`,
    `(?<left>${TEXT})\\s*(?<mark>==|~=)\\s*order\\s*\\.\\s*(?<of>type|state)\\b`,
    `(?<![\\w.:])is_in\\s*\\(\\s*(?<state>${TEXT})`,
    `\\border\\s*(?:\\.\\s*(?<plain>\\w+)|\\[\\s*(?<named>${TEXT})\\s*\\])`,
    `(?<text>${TEXT})`,
    `(?<![\\w.:])(?<call>[A-Za-z_]\\w*)(?=\\s*\\()`,
  ].join("|"),
  "g",
);

type Names = Record<string, string>;

interface NewNames {
  fields: Names;
  types: Names;
  states: Names;
  functions: Names;
}

function rewrite(source: string, names: NewNames): string {
  const { fields, types, states, functions } = names;
  const other = (text = "", what = "state") => {
    const next = (what === "type" ? types : states)[unquote(text)];
    return next === undefined ? text : quote(next);
  };
  return source.replace(parts, (...all) => {
    const [whole, found] = [all[0] as string, all.at(-1) as Names];
    const { what, sign, right, left, mark, of, state } = found;
    if (right) return `order.${what} ${sign} ${other(right, what)}`;
    if (left) return `${other(left, of)} ${mark} order.${of}`;
    if (state) return `is_in(${other(state)}`;
    if (found.call) return functions[found.call] ?? whole;
    const key = found.plain ?? (found.named && unquote(found.named));
    const next = key === undefined ? undefined : fields[key];
    return next === undefined ? whole : logicField(next);
  });
}

/** What became of each name that is another one now. */
function renamed(before: Names, now: Names): Names {
  const same = Object.entries(before).filter(([id]) => id in now);
  const changed = same.filter(([id, name]) => now[id] !== name);
  return Object.fromEntries(changed.map(([id, name]) => [name, now[id] ?? ""]));
}

/**
 * After attributes, types, states or functions got other names, logic uses the
 * new ones. Null if nothing changes.
 */
export function followNames<M extends ModelDocument>(
  before: ModelDocument,
  model: M,
): M | null {
  if (
    before.attributes === model.attributes &&
    before.entityTypes === model.entityTypes &&
    before.functions === model.functions
  ) {
    return null;
  }
  const names = (all: Record<string, { name: string }> | undefined) =>
    Object.fromEntries(sorted(all).map(([id, it]) => [id, it.name]));
  const states = (it: ModelDocument) =>
    Object.fromEntries(allStates(it).map(({ id, state }) => [id, state.name]));
  // Where another state still has the old name, that one may be meant.
  const kept = new Set(Object.values(states(model)));
  const others = Object.entries(renamed(states(before), states(model)));
  const next: NewNames = {
    fields: renamed(attributeKeys(before), attributeKeys(model)),
    types: renamed(names(before.entityTypes), names(model.entityTypes)),
    states: Object.fromEntries(others.filter(([name]) => !kept.has(name))),
    functions: renamed(names(before.functions), names(model.functions)),
  };
  const count = Object.values(next).flatMap((it) => Object.keys(it)).length;
  return count > 0 ? withNames(model, next) : null;
}

/** Puts other names into logic. False if it stays the same. */
function reword(logic: Logic | FunctionLogic, names: NewNames): boolean {
  const say = (source: string) => rewrite(source, names);
  const old = JSON.stringify(logic);
  if ("script" in logic) logic.script = say(logic.script);
  for (const step of allSteps(stepsOf(logic))) {
    if (step.do === "if") step.test = say(step.test);
    if (step.do === "set") step.what = say(step.what);
    if (step.do === "set" || step.do === "send") step.to = say(step.to);
    if (step.do === "record" || step.do === "print" || step.do === "give") {
      step.value = say(step.value);
    }
    if (step.do === "wait") step.time = say(step.time);
    if (step.do === "call") {
      step.function = names.functions[step.function] ?? step.function;
      if (step.values) step.values = step.values.map(say);
    }
  }
  return JSON.stringify(logic) !== old;
}

/** Whether it uses the function with this name. */
export const usesFunction = (
  logic: Logic | FunctionLogic | null | undefined,
  name: string,
): boolean =>
  !!logic &&
  // It does if another name for the function changes it.
  reword(structuredClone(logic), {
    ...{ fields: {}, types: {}, states: {} },
    functions: { [name]: "" },
  });

/** The functions that logic uses, and those that they use. By their IDs. */
export function functionsFor(
  model: ModelDocument,
  all: (Logic | FunctionLogic | null | undefined)[],
): Record<string, SharedFunction> {
  const found = new Map<string, SharedFunction>();
  const look = (logic: Logic | FunctionLogic | null | undefined) => {
    for (const [id, it] of sorted(model.functions)) {
      if (found.has(id) || !usesFunction(logic, it.name)) continue;
      found.set(id, it);
      look(it.logic);
    }
  };
  all.forEach(look);
  return Object.fromEntries(found);
}

const ASKS_ORDER = /(?<![\w.])order\s*[.[]/;

/** Texts that ask something of the order get the new names. Null if none does. */
function renameIn(
  values: Record<string, unknown> | undefined,
  names: NewNames,
): Record<string, unknown> | null {
  let isNew = false;
  const next = Object.entries(values ?? {}).map(([key, old]) => {
    if (typeof old !== "string" || !ASKS_ORDER.test(old)) return [key, old];
    const now = rewrite(old, names);
    isNew ||= now !== old;
    return [key, now];
  });
  return isNew ? Object.fromEntries(next) : null;
}

/** The same for the values that scenarios give to settings. */
export function followNamesIn(
  before: ModelDocument,
  model: ModelDocument,
  all: Record<string, unknown>[],
): Record<string, unknown>[] | null {
  if (before.attributes === model.attributes) return null;
  const fields = renamed(attributeKeys(before), attributeKeys(model));
  const names = { fields, types: {}, states: {}, functions: {} };
  const next = all.map((values) => renameIn(values, names));
  return next.some(Boolean) ? next.map((it, i) => it ?? all[i] ?? {}) : null;
}

/** Whether a value asks for the attribute with this key. */
export const usesAttribute = (text: unknown, key: string): boolean =>
  typeof text === "string" &&
  rewrite(text, {
    ...{ types: {}, states: {}, functions: {} },
    fields: { [key]: `${key}_` },
  }) !== text;

/** The model with other names in all of its logic. Null if nothing changes. */
function withNames<M extends ModelDocument>(
  model: M,
  names: NewNames,
): M | null {
  let count = 0;
  // Values of settings, such as `order.lines * 30 s`. What an ID or a choice is
  // never looks like that.
  const inSettings = (settings: Block["settings"]): Block["settings"] => {
    const of = settings.kind === "subsystem" ? settings.values : settings;
    const next = renameIn(of as Record<string, unknown>, names);
    if (!next) return settings;
    count++;
    return (
      settings.kind === "subsystem" ? { ...settings, values: next } : next
    ) as Block["settings"];
  };
  const change = (blocks: Record<string, Block> = {}) =>
    Object.fromEntries(
      Object.entries(blocks).map(([id, block]) => {
        const settings = inSettings(block.settings);
        const now =
          settings === block.settings ? block : { ...block, settings };
        if (!now.logic) return [id, now];
        const logic = structuredClone(now.logic);
        if (!reword(logic, names)) return [id, now];
        count++;
        return [id, { ...now, logic }];
      }),
    );
  const next = { ...model, blocks: change(model.blocks) };
  if (allStates(model).length > 0) {
    const types = structuredClone(model.entityTypes ?? {});
    const old = count;
    for (const { state } of allStates({ ...model, entityTypes: types })) {
      for (const { logic } of logicOf(state)) if (reword(logic, names)) count++;
      for (const arrow of state.arrows ?? []) {
        const { when } = arrow;
        const was = JSON.stringify([arrow.test, when]);
        if (arrow.test) arrow.test = rewrite(arrow.test, names);
        if (when.kind === "chance") when.hourly = rewrite(when.hourly, names);
        if (when.kind === "after") when.time = rewrite(when.time, names);
        if (JSON.stringify([arrow.test, when]) !== was) count++;
      }
    }
    if (count > old) next.entityTypes = types;
  }
  if (model.functions) {
    next.functions = Object.fromEntries(
      Object.entries(model.functions).map(([id, it]) => {
        const logic = structuredClone(it.logic);
        if (!reword(logic, names)) return [id, it];
        count++;
        return [id, { ...it, logic }];
      }),
    );
  }
  if (model.subsystems) {
    next.subsystems = Object.fromEntries(
      Object.entries(model.subsystems).map(([id, it]) => [
        id,
        { ...it, blocks: change(it.blocks ?? {}) },
      ]),
    );
  }
  return count > 0 ? next : null;
}
