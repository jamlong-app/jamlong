// What logic names: attributes, types, functions and Resource pools. Their names
// can change, and the logic changes with them.

import type {
  Amount,
  Block,
  Costs,
  Dimension,
  FunctionLogic,
  Kind,
  Logic,
  LogicStep,
  ModelDocument,
  SharedFunction,
  Table,
} from "@jamlong/schema-types";
import { allStates, logicOf } from "./states";

const reserved = ["age", "number", "type", "work_time", "state"];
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
export const logicKeys = (names: string[]): string[] =>
  logicKeysBeside("high_priority", names);

/**
 * The same, where formulas know the priority of an entity by another name, as
 * they did before version 4.
 */
export function logicKeysBeside(priority: string, names: string[]): string[] {
  const taken = new Set([priority, ...reserved]);
  return names.map((given) => {
    const name = given.trim();
    const short = shortName(name);
    let key = short && !taken.has(short) ? short : name;
    for (let n = 2; taken.has(key); n++) key = `${name} ${n}`;
    taken.add(key);
    return key;
  });
}

export const quote = (text: string) =>
  `"${text.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\n")}"`;
const unquote = (text: string) =>
  text.slice(1, -1).replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c));

/** What stands behind the word for the entity. */
export const fieldOf = (key: string) =>
  isPlain(key) ? `.${key}` : `[${quote(key)}]`;

export const logicField = (key: string) => `entity${fieldOf(key)}`;

/** Attributes in the order that the engine has them. */
const sorted = <T>(all: Record<string, T> | undefined) =>
  Object.entries(all ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));

/** What formulas call each attribute, by its ID. */
export function attributeKeys(model: ModelDocument): Record<string, string> {
  const all = sorted(model.attributes);
  const keys = logicKeys(all.map(([, it]) => it.name));
  return Object.fromEntries(all.map(([id], i) => [id, keys[i] ?? ""]));
}

/** What formulas call each input, variable and table, by its ID. */
export const wordsOf = (model: ModelDocument): Record<string, string> =>
  Object.fromEntries([
    ...sorted(model.parameters).map(([id, it]) => [
      ...[id, shortName(it.name) ?? id],
    ]),
    ...sorted({ ...model.variables, ...model.tables }).map(([id, it]) => [
      ...[id, it.name],
    ]),
  ]);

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
    `\\bentity\\s*\\.\\s*(?<what>type|state)\\s*(?<sign>==|~=)\\s*(?<right>${TEXT})`,
    `(?<left>${TEXT})\\s*(?<mark>==|~=)\\s*entity\\s*\\.\\s*(?<of>type|state)\\b`,
    `(?<![\\w.:])is_in\\s*\\(\\s*(?<state>${TEXT})`,
    `\\bentity\\s*(?:\\.\\s*(?<plain>\\w+)|\\[\\s*(?<named>${TEXT})\\s*\\])`,
    `(?<text>${TEXT})`,
    `(?<![\\w.:])(?<call>[A-Za-z_]\\w*)(?=\\s*\\()`,
    `(?<![\\w.:])(?<word>[A-Za-z_]\\w*)`,
  ].join("|"),
  "g",
);

type Names = Record<string, string>;

interface NewNames {
  fields: Names;
  types: Names;
  states: Names;
  functions: Names;
  /** Inputs, variables and tables, which stand in a formula on their own. */
  words: Names;
  /** Of the columns of each table, by the old name of the table. */
  columns: Record<string, Names>;
  statistics: Names;
}
const noNames: NewNames = {
  ...{ fields: {}, types: {}, states: {}, functions: {}, words: {} },
  ...{ columns: {}, statistics: {} },
};

/** Everything that a formula or a script names. */
export interface Mentions {
  /** What it asks of the entity, by the names that formulas have for it. */
  fields: Set<string>;
  types: Set<string>;
  states: Set<string>;
  functions: Set<string>;
  words: Set<string>;
}
export const noMentions = (): Mentions => ({
  ...{ fields: new Set(), types: new Set(), states: new Set() },
  ...{ functions: new Set(), words: new Set() },
});

/** Adds what a formula or a script names. */
export function mentions(source: string, to = noMentions()): Mentions {
  for (const { groups: found = {} } of source.matchAll(parts)) {
    const compared = found.right ?? found.left;
    const what = found.what ?? found.of;
    if (compared)
      to[what === "type" ? "types" : "states"].add(unquote(compared));
    if (found.state) to.states.add(unquote(found.state));
    if (found.call) to.functions.add(found.call);
    if (found.word) to.words.add(found.word);
    const key = found.plain ?? (found.named && unquote(found.named));
    if (key) to.fields.add(key);
  }
  return to;
}

/** The same for all formulas of some logic. */
export function mentionsIn(
  logic: Logic | FunctionLogic | null | undefined,
  to = noMentions(),
): Mentions {
  const say = (source: string) => {
    mentions(source, to);
    return source;
  };
  if (logic) eachFormula(structuredClone(logic), say);
  for (const step of allSteps(stepsOf(logic))) {
    if (step.do === "call") to.functions.add(step.function);
  }
  return to;
}

const ASKS = `(?<![\\w.:])(average|smallest|largest|entities|within|total)(\\s*\\(\\s*)(${TEXT})`;

/** The statistics that a formula of another one asks for, by their names. */
export const statisticsIn = (formula: string): string[] =>
  [...formula.matchAll(new RegExp(ASKS, "g"))].map((it) =>
    unquote(it[3] ?? '""'),
  );

/** `products[entity.product].pick_time`: a key can have brackets of its own. */
function withColumns(source: string, columns: NewNames["columns"]): string {
  let next = source;
  for (const [table, names] of Object.entries(columns)) {
    const key = String.raw`\s*\[(?:[^[\]]|\[[^\]]*\])*\]\s*\.\s*`;
    const looks = new RegExp(`(?<![\\w.:])(${table}${key})(\\w+)`, "g");
    next = next.replace(
      looks,
      (_, start, column) => start + (names[column] ?? column),
    );
  }
  return next;
}

function rewrite(formula: string, names: NewNames): string {
  const { fields, types, states, functions, words } = names;
  const other = (text = "", what = "state") => {
    const next = (what === "type" ? types : states)[unquote(text)];
    return next === undefined ? text : quote(next);
  };
  const source = withColumns(formula, names.columns).replace(
    new RegExp(ASKS, "g"),
    (whole, name, open, of) => {
      const next = names.statistics[unquote(of)];
      return next === undefined ? whole : `${name}${open}${quote(next)}`;
    },
  );
  return source.replace(parts, (...all) => {
    const [whole, found] = [all[0] as string, all.at(-1) as Names];
    const { what, sign, right, left, mark, of, state } = found;
    if (right) return `entity.${what} ${sign} ${other(right, what)}`;
    if (left) return `${other(left, of)} ${mark} entity.${of}`;
    if (state) return `is_in(${other(state)}`;
    if (found.call) return functions[found.call] ?? whole;
    if (found.word) return words[found.word] ?? whole;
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
  const kinds = [
    ...(["attributes", "entityTypes", "functions", "parameters"] as const),
    ...(["variables", "tables", "statistics"] as const),
  ];
  if (kinds.every((kind) => before[kind] === model[kind])) return null;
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
    words: renamed(wordsOf(before), wordsOf(model)),
    columns: columnsRenamed(before, model),
    statistics: renamed(names(before.statistics), names(model.statistics)),
  };
  const count = Object.values(next).flatMap((it) => Object.keys(it)).length;
  return count > 0 ? withNames(model, next) : null;
}

function columnsRenamed(before: ModelDocument, model: ModelDocument) {
  const names = ({ columns = [] }: Table) =>
    Object.fromEntries(columns.map(({ id, name }) => [id, name]));
  const all = Object.entries(before.tables ?? {}).flatMap(([id, it]) => {
    const now = model.tables?.[id];
    if (!now || now === it) return [];
    const changed = renamed(names(it), names(now));
    return Object.keys(changed).length > 0 ? [[it.name, changed]] : [];
  });
  return Object.fromEntries(all) as NewNames["columns"];
}

/** Puts other names into logic. False if it stays the same. */
function reword(logic: Logic | FunctionLogic, names: NewNames): boolean {
  const old = JSON.stringify(logic);
  eachFormula(logic, (source) => rewrite(source, names));
  for (const step of allSteps(stepsOf(logic))) {
    if (step.do !== "call") continue;
    step.function = names.functions[step.function] ?? step.function;
  }
  return JSON.stringify(logic) !== old;
}

/** Puts another text in the place of each formula and script. */
function eachFormula(
  logic: Logic | FunctionLogic,
  say: (source: string) => string,
) {
  if ("script" in logic) logic.script = say(logic.script);
  for (const step of allSteps(stepsOf(logic))) {
    if (step.do === "if") step.test = say(step.test);
    if (step.do === "set") step.what = say(step.what);
    if (step.do === "set" || step.do === "send") step.to = say(step.to);
    if (step.do === "record" || step.do === "print" || step.do === "give") {
      step.value = say(step.value);
    }
    if (step.do === "wait") step.time = say(step.time);
    if (step.do === "call" && step.values) step.values = step.values.map(say);
  }
}

/** Whether it uses the function with this name. */
export const usesFunction = (
  logic: Logic | FunctionLogic | null | undefined,
  name: string,
): boolean => !!logic && mentionsIn(logic).functions.has(name);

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

const ASKS_ENTITY = /(?<![\w.])entity\s*[.[]/;

/**
 * Whether a text of a setting can be a formula. An ID and a choice are one word,
 * and so is an input on its own.
 */
const isFormula = (text: string, { words }: NewNames) =>
  ASKS_ENTITY.test(text) || /[^\w-]/.test(text) || text in words;

/** Formulas among these texts get the new names. Null if nothing changes. */
function renameIn(
  values: Record<string, unknown> | undefined,
  names: NewNames,
): Record<string, unknown> | null {
  let isNew = false;
  const next = Object.entries(values ?? {}).map(([key, old]) => {
    if (typeof old !== "string" || !isFormula(old, names)) return [key, old];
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
  const isSame =
    before.attributes === model.attributes &&
    before.parameters === model.parameters &&
    before.variables === model.variables &&
    before.tables === model.tables;
  if (isSame) return null;
  const names = {
    ...noNames,
    fields: renamed(attributeKeys(before), attributeKeys(model)),
    words: renamed(wordsOf(before), wordsOf(model)),
    columns: columnsRenamed(before, model),
  };
  const next = all.map((values) => renameIn(values, names));
  return next.some(Boolean) ? next.map((it, i) => it ?? all[i] ?? {}) : null;
}

/** What is filled in of the costs of something. */
export const amountsIn = (costs: Costs | null | undefined): Amount[] =>
  [costs?.workerHour, costs?.eachOrder, costs?.orderHour, costs?.budget].filter(
    (it) => it != null,
  );

/** Whether its value is a formula. All others are a word as it is. */
export const hasFormula = ({ measures = "number" }: { measures?: Kind }) =>
  measures === "number" || measures === "time";

/** What a number of this kind measures. */
export const dimensionIn = (kind: Kind): Dimension =>
  kind === "time" ? "time" : "number";

/** Whether a value asks for the attribute with this key. */
export const usesAttribute = (text: unknown, key: string): boolean =>
  typeof text === "string" && mentions(text).fields.has(key);

/** The model with other names in all of its logic. Null if nothing changes. */
function withNames<M extends ModelDocument>(
  model: M,
  names: NewNames,
): M | null {
  let count = 0;
  // Values of settings, such as `entity.lines * 30 s`. What an ID or a choice is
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
  const withCosts = <T extends { costs?: Costs | null }>(
    all: Record<string, T>,
  ): Record<string, T> =>
    Object.fromEntries(
      Object.entries(all).map(([id, it]) => {
        if (!it.costs) return [id, it];
        const costs = structuredClone(it.costs);
        for (const amount of amountsIn(costs)) {
          amount.amount = rewrite(amount.amount, names);
        }
        if (JSON.stringify(costs) === JSON.stringify(it.costs)) return [id, it];
        count++;
        return [id, { ...it, costs }];
      }),
    );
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
  const next = {
    ...model,
    blocks: withCosts(change(model.blocks)),
    ...(model.connections && { connections: withCosts(model.connections) }),
  };
  if (model.entityTypes) {
    const types = structuredClone(model.entityTypes);
    const old = count;
    for (const type of Object.values(types)) {
      const values = renameIn(type.values, names);
      if (!values) continue;
      type.values = values as Record<string, string>;
      count++;
    }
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
  /** The same for one formula of each definition. */
  const inEach = <T>(
    all: Record<string, T> | undefined,
    change: (it: T, say: (formula: string) => string) => void,
  ) => {
    if (!all) return all;
    const copy = structuredClone(all);
    const old = JSON.stringify(copy);
    for (const it of Object.values(copy)) {
      change(it, (formula) => rewrite(formula, names));
    }
    if (JSON.stringify(copy) === old) return all;
    count++;
    return copy;
  };
  const attributes = inEach(model.attributes, (it, say) => {
    if (it.default && hasFormula(it)) it.default = say(it.default);
  });
  const variables = inEach(model.variables, (it, say) => {
    if (it.start && hasFormula(it)) it.start = say(it.start);
  });
  const statistics = inEach(model.statistics, ({ measures }, say) => {
    if (measures.kind === "formula") measures.formula = say(measures.formula);
  });
  if (attributes) next.attributes = attributes;
  if (variables) next.variables = variables;
  if (statistics) next.statistics = statistics;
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
        {
          ...it,
          blocks: withCosts(change(it.blocks ?? {})),
          ...(it.connections && { connections: withCosts(it.connections) }),
        },
      ]),
    );
  }
  return count > 0 ? next : null;
}
