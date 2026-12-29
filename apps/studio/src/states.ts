// Changing the states of a type of orders, and saying their arrows in words.

import {
  around,
  type Doc,
  findState,
  inside,
  moveInto,
  populationsOf,
  type States,
  showQuantity,
  titleOf,
  withoutState,
} from "@jamlong/document";
import type {
  Arrow,
  EntityType,
  FunctionLogic,
  Point,
  State,
  When,
} from "@jamlong/schema-types";
import type { Draft } from "immer";
import { forgetAll, newId } from "./commands";
import {
  changesByItself,
  fromFormula,
  looksAgain,
  sayTest,
  valuesAt,
} from "./logic";
import { boxesOf, freeSpot, placesOf, snap } from "./stateChart";
import { editAll, get, set } from "./store";
import { text } from "./strings";

const s = text.states;

export type WhenKind = When["kind"];

/** What is chosen in the diagram: a state, or one of its arrows. */
export interface Picked {
  state?: string | undefined;
  arrow?: number | undefined;
}

export const pick = (of: string, picked: Picked = {}) =>
  set({ popup: { type: "states", of, ...picked } });

const typeOf = (id: string) => get().root.model.entityTypes?.[id];

/** Where each state of a type is, those without a saved place included. */
export const placesFor = (doc: Doc, type: EntityType) =>
  placesOf(type.states ?? {}, doc.layout.states, type.start);

function change(
  of: string,
  recipe: (states: States, type: Draft<EntityType>) => void,
  step?: string,
) {
  editAll(({ model }) => {
    const type = model.entityTypes?.[of];
    if (!type) return;
    type.states ??= {};
    recipe(type.states as States, type);
  }, step && `${of}.${step}`);
}

export const changeState = (
  of: string,
  id: string,
  recipe: (state: State) => void,
  step?: string,
) =>
  change(
    of,
    (states) => {
      const state = states[id];
      if (state) recipe(state);
    },
    step && `${id}.${step}`,
  );

export const changeArrow = (
  of: string,
  id: string,
  index: number,
  recipe: (arrow: Arrow) => void,
  step?: string,
) =>
  changeState(
    of,
    id,
    ({ arrows }) => {
      const arrow = arrows?.[index];
      if (arrow) recipe(arrow);
    },
    step && `${index}.${step}`,
  );

const freeName = (states: States, wanted: string) => {
  const names = Object.values(states).map((it) => it.name);
  let name = wanted;
  for (let i = 2; names.includes(name); i++) name = `${wanted} ${i}`;
  return name;
};

/** For the states of agents. Those who see no difference between red and green
 * can still tell the first four apart. */
const stateColors = [
  ...["#2b6cab", "#c8582b", "#e0ad1a", "#93406a"],
  ...["#1f7a76", "#38804a", "#8b9296"],
];

/** Adds a state, at a point if there is one, and with an arrow from another. */
export function addState(of: string, near?: Point, from?: string) {
  const type = typeOf(of);
  if (!type) return;
  const states = type.states ?? {};
  const id = newId();
  const boxes = boxesOf(states, placesFor(get().root, type));
  const last = Object.values(boxes).at(-1);
  const beside = last && { x: last.x + last.width + 140, y: last.y };
  const at = near
    ? { x: snap(near.x), y: snap(near.y) }
    : freeSpot(boxes, beside);
  editAll(({ model, layout }) => {
    const it = model.entityTypes?.[of];
    if (!it) return;
    it.states ??= {};
    // Agents show their state by its colour, so each one gets its own.
    const used = Object.values(states).map((state) => state.color);
    const free = stateColors.find((color) => !used.includes(color));
    const isAgents = populationsOf(model as Doc["model"], of).length > 0;
    it.states[id] = {
      name: freeName(states, s.newState),
      ...(isAgents && free && { color: free }),
    };
    // The first one is where orders begin.
    it.start ??= id;
    if (from && it.states[from]) {
      it.states[from].arrows ??= [];
      it.states[from].arrows.push(newArrow(id));
    }
    layout.states = { ...layout.states, [id]: at };
  });
  const arrows = from ? typeOf(of)?.states?.[from]?.arrows : undefined;
  if (from && arrows) pick(of, { state: from, arrow: arrows.length - 1 });
  else pick(of, { state: id });
}

const newArrow = (to: string): Arrow => ({
  ...{ to, when: startWhen("after") },
});

export const startWhen = (kind: WhenKind): When => {
  switch (kind) {
    case "after": {
      const value = { value: 10, unit: "min" as const };
      return { kind, time: { from: "constant", value } };
    }
    case "chance":
      return { kind, hourly: "1" };
    case "message":
      return { kind, text: s.newMessage };
    case "test":
    case "arrives":
      return { kind };
  }
};

export function addArrow(of: string, from: string, to: string) {
  changeState(of, from, (state) => {
    state.arrows = [...(state.arrows ?? []), newArrow(to)];
  });
  const count = typeOf(of)?.states?.[from]?.arrows?.length ?? 1;
  pick(of, { state: from, arrow: count - 1 });
}

export function removeArrow(of: string, from: string, index: number) {
  changeState(of, from, (state) => {
    state.arrows = (state.arrows ?? []).filter((_, i) => i !== index);
    if (state.arrows.length === 0) delete state.arrows;
  });
  pick(of, { state: from });
}

/** Sooner or later among the arrows of its state. */
export function moveArrow(of: string, from: string, index: number, by: 1 | -1) {
  changeState(of, from, ({ arrows = [] }) => {
    const [it] = arrows.splice(index, 1);
    if (it) arrows.splice(index + by, 0, it);
  });
  pick(of, { state: from, arrow: index + by });
}

/** Puts a changed type back. A state that is now a group has no place of its
 * own, and one that is not any more gets one. */
function replace(of: string, next: EntityType, places: Places, step?: string) {
  const old = Object.keys(typeOf(of)?.states ?? {});
  const boxes = boxesOf(typeOf(of)?.states ?? {}, places);
  editAll((root) => {
    const { model, layout } = root;
    if (model.entityTypes) model.entityTypes[of] = next;
    const others = Object.entries(layout.states ?? {}).filter(
      ([id]) => !old.includes(id),
    );
    layout.states = {
      ...Object.fromEntries(others),
      ...placesOf(next.states ?? {}, boxes, next.start),
    };
    if (Object.keys(layout.states).length === 0) delete layout.states;
    const now = next.states ?? {};
    forgetAll(root as Doc, (it) => old.includes(it) && !(it in now));
  }, step);
}
type Places = Record<string, Point>;

export function removeState(of: string, id: string) {
  const type = typeOf(of);
  if (!type) return;
  replace(of, withoutState(type, id), placesFor(get().root, type));
  pick(of);
}

/** The places after a state moved, with everything that is inside it. */
export function shifted(
  states: States,
  places: Places,
  id: string,
  by: Point,
): Places {
  const moves = (it: string) => it === id || around(states, it).includes(id);
  return Object.fromEntries(
    Object.entries(places).map(([it, at]) => [
      ...([it, moves(it) ? { x: at.x + by.x, y: at.y + by.y } : at] as const),
    ]),
  );
}

/**
 * Puts a state into another one, or out of all of them. `moved` is where the
 * states are after somebody dragged it there.
 */
export function putInside(
  of: string,
  id: string,
  to: string | null,
  moved?: Places,
) {
  const type = typeOf(of);
  if (!type) return;
  const states = type.states ?? {};
  let places = moved ?? placesFor(get().root, type);
  if (!moved) {
    const boxes = boxesOf(states, places);
    const own = boxes[id];
    const other = boxes[to ?? around(states, id)[0] ?? ""];
    if (own && other) {
      // Below what is in there, or beside what it comes out of.
      const { x, y, width, height } = other;
      const at = to
        ? { x: x + 40, y: y + height + 40 }
        : { x: x + width + 60, y };
      const by = { x: snap(at.x - own.x), y: snap(at.y - own.y) };
      places = shifted(states, places, id, by);
    }
  }
  replace(of, moveInto(type, id, to), places);
}

/** Draws a new state around this one. */
export function addAround(of: string, id: string) {
  const type = typeOf(of);
  const state = type?.states?.[id];
  if (!type || !state) return;
  const group = newId();
  change(of, (states, it) => {
    const now = states[id];
    if (!now) return;
    const name = freeName(type.states ?? {}, s.newGroup);
    const around = {
      ...{ name, start: id },
      ...(now.inside && { inside: now.inside }),
    };
    // Lists show it where the state was.
    it.states = Object.fromEntries(
      Object.entries(states).flatMap(([key, state]) =>
        key === id
          ? [
              [group, around],
              [key, state],
            ]
          : [[key, state]],
      ),
    );
    const outer = now.inside ? states[now.inside] : undefined;
    if (outer?.start === id) outer.start = group;
    if (it.start === id) it.start = group;
    now.inside = group;
  });
  pick(of, { state: group });
}

/** Whether orders begin in it: in the type, or in what is around it. */
export const isFirst = (type: EntityType, id: string) => {
  const states = type.states ?? {};
  const [outer] = around(states, id);
  return (outer ? states[outer]?.start : type.start) === id;
};

export const makeFirst = (of: string, id: string) =>
  change(of, (states, type) => {
    const [outer] = around(states, id);
    const it = outer ? states[outer] : type;
    if (it) it.start = id;
  });

/** Saves where states are after somebody moved them. */
export const placeStates = (places: Record<string, Point>, step?: string) =>
  editAll(({ layout }) => {
    layout.states = { ...layout.states, ...places };
  }, step);

/** The states in which this one can be: not itself, and not what is inside. */
export const groupsFor = (states: States, id: string): string[] =>
  Object.keys(states).filter(
    (it) => it !== id && !around(states, it).includes(id),
  );

export const isGroup = (states: States, id: string) =>
  inside(states, id).length > 0;

/* In words */

export const isEmpty = (logic: FunctionLogic | undefined) =>
  !logic ||
  ("steps" in logic ? logic.steps.length === 0 : logic.script.trim() === "");

/** When orders take an arrow, on the arrow itself. */
export function sayArrow({ when, test, stay }: Arrow, doc: Doc): string {
  const said = test ? sayTest(test, valuesFor(doc, undefined, false)) : "";
  // It goes on in the middle of a sentence, unless it begins with a short name.
  const condition = /^[A-Z][^A-Z]/.test(said)
    ? said.charAt(0).toLowerCase() + said.slice(1)
    : said;
  const stays = stay ? s.staysIn : "";
  const only = (condition && s.onlyIf(condition)) + stays;
  switch (when.kind) {
    case "after":
      return s.after(sayTime(when.time, doc)) + only;
    case "chance":
      return s.hourly(fromFormula(when.hourly)) + only;
    case "message":
      return `“${when.text || "?"}”${only}`;
    case "test":
      return condition ? s.if(condition) + stays : "?";
    case "arrives":
      return s.onArrival + only;
  }
}

/** What a condition of a type can ask about. If it has to hold by itself, only
 * agents who act now and then can ask for what changes all the time. */
export function valuesFor(
  doc: Doc,
  of: string | undefined,
  isLasting: boolean,
) {
  const site = { doc, around: ["", ""] as [string, string], ...(of && { of }) };
  const all = valuesAt(site, "state");
  return isLasting && !looksAgain(populationsOf(doc.model, of))
    ? all.filter((it) => !changesByItself(it))
    : all;
}

type Time = Extract<When, { kind: "after" }>["time"];
function sayTime(time: Time, doc: Doc): string {
  switch (time.from) {
    case "constant":
      return showQuantity(time.value);
    case "exponential":
      return s.about1(showQuantity(time.mean));
    case "uniform":
    case "triangular":
      return s.between(
        // One unit is enough for both.
        time.min.unit === time.max.unit
          ? `${time.min.value}`
          : showQuantity(time.min),
        showQuantity(time.max),
      );
    default:
      return titleOf(doc, time.id) || "?";
  }
}

/** The logic of a state that a setting names, such as `arrows.0.steps`. */
export function partOf(
  root: Doc,
  id: string,
  setting: string,
): { logic: FunctionLogic; arrow: number | null } {
  const state = findState(root.model, id)?.state;
  const [, at] = /^arrows\.(\d+)\.steps$/.exec(setting) ?? [];
  const arrow = at === undefined ? null : Number(at);
  const logic =
    arrow !== null
      ? state?.arrows?.[arrow]?.steps
      : setting === "leave"
        ? state?.leave
        : state?.enter;
  return { logic: logic ?? { steps: [] }, arrow };
}

/** Puts logic back where `partOf` found it. Without any, nothing stays. */
export function setPart(
  states: States,
  id: string,
  setting: string,
  logic: FunctionLogic | null,
) {
  const state = states[id];
  const [, at] = /^arrows\.(\d+)\.steps$/.exec(setting) ?? [];
  const it = at === undefined ? state : state?.arrows?.[Number(at)];
  const key = at === undefined ? setting : "steps";
  if (!it) return;
  const place = it as unknown as Record<string, unknown>;
  if (logic && !isEmpty(logic)) place[key] = logic;
  else delete place[key];
}
