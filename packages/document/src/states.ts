// The states of the types of orders. An order is in one state, and in all those
// around it.

import type {
  Arrow,
  EntityType,
  FunctionLogic,
  ModelDocument,
  Settings,
  State,
} from "@jamlong/schema-types";

export type States = Record<string, State>;

export interface Found {
  /** The type that has it, and its ID. */
  type: EntityType;
  of: string;
  id: string;
  state: State;
}

export type Population = Extract<Settings, { kind: "population" }>;

/** The settings of each Population with agents of a type, or of any type. */
export const populationsOf = (
  { blocks = {}, subsystems = {} }: ModelDocument,
  type?: string,
): Population[] =>
  [blocks, ...Object.values(subsystems).map((it) => it.blocks ?? {})]
    .flatMap((it) => Object.values(it))
    .flatMap(({ settings }) =>
      settings.kind === "population" &&
      (type === undefined || settings.entityType === type)
        ? [settings]
        : [],
    );

/** Those of all types. */
export const allStates = (model: ModelDocument): Found[] =>
  Object.entries(model.entityTypes ?? {}).flatMap(([of, type]) =>
    Object.entries(type.states ?? {}).map(([id, state]) => ({
      ...{ type, of, id, state },
    })),
  );

export const findState = (model: ModelDocument, id: string) =>
  allStates(model).find((it) => it.id === id) ?? null;

/** Its name, with that of the type if another one is called the same. */
export function stateName(model: ModelDocument, id: string): string | null {
  const all = allStates(model);
  const it = all.find((other) => other.id === id);
  if (!it) return null;
  const { name } = it.state;
  const isOnly = all.every(
    (other) => other === it || other.state.name !== name,
  );
  return isOnly ? name : `${it.type.name}: ${name}`;
}

/** The states around one, the closest first. */
export function around(states: States, id: string): string[] {
  const found: string[] = [];
  let next = states[id]?.inside;
  while (next && states[next] && next !== id && !found.includes(next)) {
    found.push(next);
    next = states[next]?.inside;
  }
  return found;
}

/** The states right inside one, or those with nothing around them. */
export const inside = (states: States, id: string | null): string[] =>
  Object.keys(states).filter(
    (it) => (around(states, it)[0] ?? null) === id && it !== id,
  );

/** Each state with what is inside it below, and how deep it is. */
export const inTree = (
  states: States,
  id: string | null = null,
  depth = 0,
): [string, number][] =>
  inside(states, id).flatMap((it) => [
    [it, depth],
    ...inTree(states, it, depth + 1),
  ]);

/** Those of all types, with what is inside a state right after it. */
export function asDrawn<T extends { id: string }>(
  model: ModelDocument,
  items: T[],
): T[] {
  const ids = Object.values(model.entityTypes ?? {}).flatMap((type) =>
    inTree(type.states ?? {}).map(([id]) => id),
  );
  return items.toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

/** Its own colour, or that of what is around it. */
export function stateColor(type: EntityType, id: string): string {
  const states = type.states ?? {};
  const own = [id, ...around(states, id)].map((it) => states[it]?.color);
  return own.find(Boolean) ?? type.color;
}

/** Everything that runs in a state, with the arrow that has it. */
export const logicOf = (
  state: State,
): { logic: FunctionLogic; arrow?: Arrow }[] => [
  ...(state.enter ? [{ logic: state.enter }] : []),
  ...(state.leave ? [{ logic: state.leave }] : []),
  ...(state.arrows ?? []).flatMap((arrow) =>
    arrow.steps ? [{ logic: arrow.steps, arrow }] : [],
  ),
];

/** The messages that arrows wait for, each of them once. */
export const messagesIn = (model: ModelDocument): string[] => [
  ...new Set(
    allStates(model).flatMap(({ state }) =>
      (state.arrows ?? []).flatMap(({ when }) =>
        when.kind === "message" && when.text ? [when.text] : [],
      ),
    ),
  ),
];

/** The type without a state and without the arrows to it. What was inside it
 * comes out. */
export function withoutState(type: EntityType, id: string): EntityType {
  const next = structuredClone(type);
  const states = next.states ?? {};
  const [outer = null] = around(states, id);
  const heir = states[id]?.start;
  delete states[id];
  for (const it of Object.values(states)) {
    if (it.arrows) it.arrows = it.arrows.filter(({ to }) => to !== id);
    if (it.inside === id) {
      if (outer) it.inside = outer;
      else delete it.inside;
    }
  }
  // Whoever began in it begins where it did, or in the first one that is left.
  const outside = outer ? states[outer] : next;
  if (outside?.start === id) {
    const [first] = inside(states, outer);
    const start = heir && states[heir] ? heir : first;
    if (start) outside.start = start;
    else delete outside.start;
  }
  if (Object.keys(states).length === 0) {
    delete next.states;
    delete next.start;
  }
  return next;
}

/** Puts a state into another one, or out of all of them. */
export function moveInto(type: EntityType, id: string, to: string | null) {
  const next = structuredClone(type);
  const states = next.states ?? {};
  const it = states[id];
  // Nothing can be inside itself.
  if (!it || to === id || (to && around(states, to).includes(id))) return type;
  const old = it.inside;
  if (to) it.inside = to;
  else delete it.inside;
  const left = old ? states[old] : undefined;
  if (old && left?.start === id) {
    const [first] = inside(states, old);
    if (first) left.start = first;
    else delete left.start;
  }
  const group = to ? states[to] : undefined;
  if (group) group.start ??= id;
  // Those at the top need a start as well.
  if (next.start === id && to) next.start = to;
  return next;
}
