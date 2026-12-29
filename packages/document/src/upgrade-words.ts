// Version 4: what moves through a model is an entity. Formulas and scripts say
// `entity.lines` instead of `order.lines`, and `entity.high_priority` instead
// of `order.rush`. The engine does the same
// (`crates/sim-schema/src/migrate_words.rs`).
import { fieldOf, logicKeysBeside, quote, shortName } from "./logic";

type Json = Record<string, unknown>;
const isObject = (it: unknown): it is Json =>
  typeof it === "object" && it !== null && !Array.isArray(it);
const objects = (it: unknown): Json[] =>
  (isObject(it) || Array.isArray(it) ? Object.values(it) : []).filter(isObject);

const OLD = "order";
const NEW = "entity";

/**
 * In a script, the word can stand alone, as in `on_arrive(order)`. A statistic
 * asks for `orders("Name")` as well.
 */
type Text = "script" | "formula" | "statistic";

/** What changes in every text of a model. */
export interface NewWords {
  /** The attributes that formulas call something else now. */
  fields: Map<string, string>;
  /** For what the model itself called `entity`, which has a meaning now. */
  instead: string | null;
  /** A setting can name an element, and is no formula then. */
  ids: Set<string>;
}

export function newWords(model: unknown): NewWords {
  const all = isObject(model) ? model : {};
  const attributes = Object.entries(
    isObject(all.attributes) ? all.attributes : {},
  ).sort(([a], [b]) => (a < b ? -1 : 1));
  const names = attributes.map(([, it]) => `${(it as Json).name ?? ""}`);
  const now = logicKeysBeside("high_priority", names);
  const fields = new Map(
    logicKeysBeside("rush", names).map((key, i) => [key, now[i] ?? key]),
  );
  fields.set("rush", "high_priority");

  const text = JSON.stringify(all);
  let instead: string | null = null;
  const isOld = Number(all.schemaVersion) < 4;
  if (isOld && Object.values(all).some(callsSomething)) {
    let n = 2;
    while (text.includes(`${NEW}_${n}`)) n++;
    instead = `${NEW}_${n}`;
  }
  const ids = new Set<string>();
  collectKeys(all, ids);
  return { fields, instead, ids };
}

/** Whether something is called `entity`, also inside a script. */
function callsSomething(value: unknown): boolean {
  if (typeof value === "string") {
    return shortName(value) === NEW || /(?<!\w)entity(?!\w)/.test(value);
  }
  return typeof value === "object" && value !== null
    ? Object.values(value).some(callsSomething)
    : false;
}

function collectKeys(value: unknown, to: Set<string>) {
  if (typeof value !== "object" || value === null) return;
  if (isObject(value)) for (const key of Object.keys(value)) to.add(key);
  for (const it of Object.values(value)) collectKeys(it, to);
}

/** Changes a model or its experiments. */
export function to4(file: Json, words: NewWords) {
  const change = (of: Json, key: string, what: Text = "formula") => {
    const text = of[key];
    if (typeof text === "string") of[key] = withWords(text, words, what);
  };
  const texts = (values: unknown) => {
    if (!isObject(values)) return;
    for (const [key, text] of Object.entries(values)) {
      if (!words.ids.has(`${text}`)) change(values, key);
    }
  };
  const steps = (all: unknown) => {
    for (const step of objects(all)) {
      for (const key of ["test", "what", "to", "value", "time"]) {
        change(step, key);
      }
      if (Array.isArray(step.values)) {
        step.values = step.values.map((it) => withWords(it, words, "formula"));
      }
      if (step.function === NEW && words.instead) step.function = words.instead;
      steps(step.yes);
      steps(step.no);
    }
  };
  const logic = (it: unknown) => {
    if (!isObject(it)) return;
    change(it, "script", "script");
    if (Array.isArray(it.steps)) steps(it.steps);
    // Those of a block, for each moment.
    else if (isObject(it.steps)) Object.values(it.steps).forEach(steps);
  };
  const costs = (it: Json) => {
    for (const amount of objects(it.costs)) change(amount, "amount");
  };

  if (words.instead && !file.scenarios) giveWay(file, words.instead);
  for (const floor of [file, ...objects(file.subsystems)]) {
    for (const block of objects(floor.blocks)) {
      const { settings } = block;
      const isCopy = isObject(settings) && settings.kind === "subsystem";
      texts(isCopy ? settings.values : settings);
      logic(block.logic);
      costs(block);
    }
    objects(floor.connections).forEach(costs);
  }
  for (const type of objects(file.entityTypes)) {
    texts(type.values);
    for (const state of objects(type.states)) {
      logic(state.enter);
      logic(state.leave);
      for (const arrow of objects(state.arrows)) {
        change(arrow, "test");
        logic(arrow.steps);
        if (!isObject(arrow.when)) continue;
        change(arrow.when, "time");
        change(arrow.when, "hourly");
      }
    }
  }
  // All others hold a text as it is.
  const isNumber = (it: Json) => ["number", "time"].includes(`${it.measures}`);
  for (const it of objects(file.attributes)) {
    if (isNumber(it)) change(it, "default");
  }
  for (const it of objects(file.variables)) {
    if (isNumber(it)) change(it, "start");
  }
  for (const { measures } of objects(file.statistics)) {
    if (isObject(measures)) change(measures, "formula", "statistic");
  }
  for (const it of objects(file.functions)) logic(it.logic);
  for (const { values } of objects(file.scenarios)) texts(values);
}

/** Another name for inputs, variables, tables and functions called `entity`. */
function giveWay(model: Json, name: string) {
  for (const it of objects(model.parameters)) {
    if (shortName(`${it.name}`) !== NEW) continue;
    it.name = `${`${it.name}`.trim()} ${name.slice(NEW.length + 1)}`;
  }
  for (const list of ["variables", "tables", "functions"]) {
    for (const it of objects(model[list])) {
      if (it.name === NEW) it.name = name;
      if (!Array.isArray(it.inputs)) continue;
      it.inputs = it.inputs.map((input) => (input === NEW ? name : input));
    }
  }
}

const QUOTED = String.raw`"(?:[^"\\\n]|\\[^])*(?:["\n]|$)|'(?:[^'\\\n]|\\[^])*(?:['\n]|$)`;
/** What stands in Luau, one thing at a time. */
const token = new RegExp(
  [
    String.raw`(?<still>--\[(=*)\[[^]*?(?:\]\2\]|$)|--[^\n]*|\[(=*)\[[^]*?(?:\]\3\]|$)|${QUOTED}|[0-9]\w*)`,
    String.raw`(?<word>[A-Za-z_]\w*)`,
    "(?<sign>[^])",
  ].join("|"),
  "y",
);
const field = new RegExp(
  String.raw`\s*(?:\.\s*(?<plain>\w+)|\[\s*(?<named>${QUOTED})\s*\])`,
  "y",
);

/** Changes words where they stand for a value. */
function withWords(source: string, words: NewWords, what: Text): string {
  let at = 0;
  let out = "";
  const take = (length: number) => {
    out += source.slice(at, at + length);
    at += length;
  };

  /** `.lines` or `["Number of lines"]`, if formulas call it something else. */
  const fieldAfter = () => {
    field.lastIndex = at;
    const found = field.exec(source);
    const { plain, named } = found?.groups ?? {};
    const inner = named?.slice(1, -1);
    const key =
      plain ??
      [...words.fields.keys()].find(
        (it) => it === inner || quote(it).slice(1) === named?.slice(1),
      );
    const now = key === undefined ? undefined : words.fields.get(key);
    if (!found || now === undefined) return;
    out += fieldOf(now);
    at += found[0].length;
  };

  const word = (it: string, inTable: boolean) => {
    const isPart = /(?:(?<!\.)\.|:)$/.test(out.trimEnd());
    const after = source.slice(at + it.length).trimStart();
    const isKey = inTable && /^=(?!=)/.test(after);
    const asks = /^(?:\.(?!\.)|\[)/.test(after);
    let next = it;
    if (!isPart && !isKey) {
      if (it === OLD && (asks || what === "script")) next = NEW;
      else if (it === NEW && words.instead) next = words.instead;
      else if (it === "orders" && what === "statistic" && after[0] === "(") {
        next = "entities";
      }
    }
    out += next;
    at += it.length;
    if (it === OLD && next === NEW) fieldAfter();
  };

  /** `` `Text with {values}` ``. */
  const pieces = () => {
    take(1);
    while (at < source.length) {
      const c = source[at];
      take(c === "\\" ? 2 : 1);
      if (c === "`") return;
      if (c === "{") code(true);
    }
  };

  /** Up to the end, or up to the `}` that ends a value inside of a text. */
  const code = (insideText: boolean) => {
    // Open brackets. A name in `{ order = 1 }` is a key.
    const open: string[] = [];
    while (at < source.length) {
      token.lastIndex = at;
      const { still, word: name, sign } = token.exec(source)?.groups ?? {};
      if (still) take(still.length);
      else if (name) word(name, open.at(-1) === "{");
      else if (sign === "`") pieces();
      else {
        if (sign === "}" && insideText && open.length === 0) return;
        if (sign && "([{".includes(sign)) open.push(sign);
        if (sign && ")]}".includes(sign)) open.pop();
        take(1);
      }
    }
  };
  code(false);
  return out;
}
