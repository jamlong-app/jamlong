// What the logic of a block names: attributes, types and Resource pools. Their
// names can change, and the logic changes with them.

import type {
  Block,
  Logic,
  LogicStep,
  ModelDocument,
} from "@jamlong/schema-types";

const reserved = ["rush", "age", "number", "type", "work_time"];
const keywords =
  "and break continue do else elseif end export false for function if in local nil not or repeat return then true type until while".split(
    " ",
  );

/** Whether a formula can have it as it is. */
const isPlain = (name: string) =>
  /^[a-z_]\w*$/i.test(name) && !keywords.includes(name);

/**
 * What formulas call each attribute. The same as `keys` in
 * `crates/sim-compiler/src/logic/mod.rs`; both are tested with `names.json`.
 */
export function logicKeys(names: string[]): string[] {
  const taken = new Set(reserved);
  return names.map((given) => {
    const name = given.trim();
    // biome-ignore lint/suspicious/noControlCharactersInRegex: all of ASCII.
    const isAscii = /^[\x00-\x7f]*$/.test(name);
    const words = name.toLowerCase().split(/[^a-z0-9]+/);
    const short = words.filter(Boolean).join("_");
    let key = isAscii && isPlain(short) && !taken.has(short) ? short : name;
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

export const stepsOf = (logic: Logic | null | undefined): LogicStep[] =>
  logic && "steps" in logic ? Object.values(logic.steps).flat() : [];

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
    `\\border\\s*\\.\\s*type\\s*(?<sign>==|~=)\\s*(?<right>${TEXT})`,
    `(?<left>${TEXT})\\s*(?<mark>==|~=)\\s*order\\s*\\.\\s*type\\b`,
    `\\border\\s*(?:\\.\\s*(?<plain>\\w+)|\\[\\s*(?<named>${TEXT})\\s*\\])`,
    `(?<text>${TEXT})`,
  ].join("|"),
  "g",
);

type Names = Record<string, string>;

function rewrite(source: string, fields: Names, types: Names): string {
  const type = (text = "") => {
    const next = types[unquote(text)];
    return next === undefined ? text : quote(next);
  };
  return source.replace(parts, (...all) => {
    const [whole, found] = [all[0] as string, all.at(-1) as Names];
    if (found.right) return `order.type ${found.sign} ${type(found.right)}`;
    if (found.left) return `${type(found.left)} ${found.mark} order.type`;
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
 * After attributes or types got other names, logic uses the new ones. Null if
 * nothing changes.
 */
export function followNames<M extends ModelDocument>(
  before: ModelDocument,
  model: M,
): M | null {
  if (
    before.attributes === model.attributes &&
    before.entityTypes === model.entityTypes
  ) {
    return null;
  }
  const names = (all: ModelDocument["entityTypes"]) =>
    Object.fromEntries(sorted(all).map(([id, it]) => [id, it.name]));
  const fields = renamed(attributeKeys(before), attributeKeys(model));
  const types = renamed(names(before.entityTypes), names(model.entityTypes));
  if (Object.keys({ ...fields, ...types }).length === 0) return null;

  const say = (source: string) => rewrite(source, fields, types);
  let count = 0;
  const change = (blocks: Record<string, Block> = {}) =>
    Object.fromEntries(
      Object.entries(blocks).map(([id, block]) => {
        if (!block.logic) return [id, block];
        const logic = structuredClone(block.logic);
        if ("script" in logic) logic.script = say(logic.script);
        for (const step of allSteps(stepsOf(logic))) {
          if (step.do === "if") step.test = say(step.test);
          if (step.do === "set") step.what = say(step.what);
          if (step.do === "set" || step.do === "send") step.to = say(step.to);
          if (step.do === "record" || step.do === "print") {
            step.value = say(step.value);
          }
          if (step.do === "wait") step.time = say(step.time);
        }
        if (JSON.stringify(logic) === JSON.stringify(block.logic)) {
          return [id, block];
        }
        count++;
        return [id, { ...block, logic }];
      }),
    );
  const next = { ...model, blocks: change(model.blocks) };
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
