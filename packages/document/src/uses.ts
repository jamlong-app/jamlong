// Who uses what is in the Definitions tab: by its ID in a setting, or by its
// name in a formula or in logic.
import type {
  Block,
  ModelDocument,
  SharedFunction,
} from "@jamlong/schema-types";
import { type Doc, settingOf, specOf } from "./document";
import {
  amountsIn,
  attributeKeys,
  hasFormula,
  type Mentions,
  mentions,
  mentionsIn,
  noMentions,
  statisticsIn,
  wordsOf,
} from "./logic";
import { allStates, logicOf } from "./states";
import { shownOf } from "./subsystems";

export interface User {
  id: string;
  /** The subsystem in which the object is. Null for the floor of the model. */
  of: string | null;
}

/** The same for what it costs. */
function costsUse(
  { costs }: Pick<Block, "costs">,
  ids: Set<string>,
  to: Mentions,
) {
  for (const { amount, currency } of amountsIn(costs)) {
    mentions(amount, to);
    if (currency) ids.add(currency);
  }
}

/** IDs that settings of an object name, and what its formulas name. */
function usedBy(doc: Doc, block: Block) {
  const { settings, logic } = block;
  const ids = new Set<string>();
  const named = mentionsIn(logic);
  const list =
    settings.kind === "subsystem"
      ? shownOf(doc, settings.of).map(
          ({ id, spec }) => [spec, settings.values?.[id]] as const,
        )
      : specOf(settings.kind).settings.map(
          (spec) => [spec, settingOf(settings, spec.key)] as const,
        );
  for (const [{ type }, value] of list) {
    if (typeof value !== "string") continue;
    if (type.type === "value") mentions(value, named);
    else if (type.type !== "choice") ids.add(value);
  }
  costsUse(block, ids, named);
  return { ids, named };
}

/** What a type of orders names: in its values, and in its states. */
function namedByType(model: ModelDocument, id: string): Mentions {
  const named = noMentions();
  const type = model.entityTypes?.[id];
  for (const value of Object.values(type?.values ?? {})) mentions(value, named);
  for (const { of, state } of allStates(model)) {
    if (of !== id) continue;
    for (const { logic } of logicOf(state)) mentionsIn(logic, named);
    for (const { test, when } of state.arrows ?? []) {
      if (test) mentions(test, named);
      if (when.kind === "chance") mentions(when.hourly, named);
      if (when.kind === "after") mentions(when.time, named);
    }
  }
  return named;
}

/** Whether something with this ID is named there. */
function names(model: ModelDocument, id: string) {
  const { entityTypes, functions } = model;
  const key = model.attributes?.[id] && attributeKeys(model)[id];
  const type = entityTypes?.[id]?.name;
  const other = functions?.[id] as SharedFunction | undefined;
  // An input also has its ID as a name.
  const word = wordsOf(model)[id];
  return (it: Mentions) =>
    (key !== undefined && it.fields.has(key)) ||
    (type !== undefined && it.types.has(type)) ||
    (other !== undefined && it.functions.has(other.name)) ||
    (word !== undefined && (it.words.has(word) || it.words.has(id)));
}

/**
 * The objects and definitions that use a definition. A value that a type of
 * orders has for an attribute is no use of it, and goes with it.
 */
export function usersOf(doc: Doc, id: string): User[] {
  const { model } = doc;
  const isNamed = names(model, id);
  const floors: [string | null, Record<string, Block>][] = [
    [null, model.blocks],
    ...Object.entries(model.subsystems ?? {}).map(
      ([of, it]): [string, Record<string, Block>] => [of, it.blocks ?? {}],
    ),
  ];
  const users = floors.flatMap(([of, blocks]) =>
    Object.entries(blocks).flatMap(([block, it]): User[] => {
      const { ids, named } = usedBy(doc, it);
      return ids.has(id) || isNamed(named) ? [{ id: block, of }] : [];
    }),
  );
  const links = [
    [null, model.connections] as const,
    ...Object.entries(model.subsystems ?? {}).map(
      ([of, it]) => [of, it.connections ?? {}] as const,
    ),
  ];
  for (const [of, all] of links) {
    for (const [link, it] of Object.entries(all)) {
      const [ids, named] = [new Set<string>(), noMentions()];
      costsUse(it, ids, named);
      if (ids.has(id) || isNamed(named)) users.push({ id: link, of });
    }
  }
  const add = (other: string, named: Mentions) => {
    if (other !== id && isNamed(named)) users.push({ id: other, of: null });
  };
  for (const type of Object.keys(model.entityTypes ?? {})) {
    add(type, namedByType(model, type));
  }
  for (const [other, { logic }] of Object.entries(model.functions ?? {})) {
    add(other, mentionsIn(logic));
  }
  for (const [other, it] of Object.entries(model.attributes ?? {})) {
    if (it.default && hasFormula(it)) add(other, mentions(it.default));
  }
  for (const [other, it] of Object.entries(model.variables ?? {})) {
    if (it.start && hasFormula(it)) add(other, mentions(it.start));
  }
  for (const [other, { columns = [], copy }] of Object.entries(
    model.tables ?? {},
  )) {
    if (copy?.database === id) users.push({ id: other, of: null });
    const fills = columns.some(
      ({ fills: it }) => it && typeof it === "object" && it.attribute === id,
    );
    if (fills) users.push({ id: other, of: null });
  }
  const name = model.statistics?.[id]?.name;
  for (const [other, it] of Object.entries(model.statistics ?? {})) {
    if (other === id) continue;
    const { measures, of } = it;
    const isAsked =
      measures.kind === "formula" &&
      ((name !== undefined && statisticsIn(measures.formula).includes(name)) ||
        isNamed(mentions(measures.formula)));
    const places = Object.values(measures) as unknown[];
    if (isAsked || of === id || places.includes(id)) {
      users.push({ id: other, of: null });
    }
  }
  return users;
}
