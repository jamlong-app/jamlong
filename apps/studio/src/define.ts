// Adds, changes and removes what the Definitions tab lists.
import {
  attributeKeys,
  DAY_SHIFT,
  type Doc,
  definitionOf,
  isPlain,
  logicField,
  type Path,
  shortName,
  signature,
  standardUnits,
  titleOf,
  type User,
  usersOf,
  viewOf,
  wordsOf,
} from "@jamlong/document";
import type {
  Attribute,
  Currency,
  Database,
  Dimension,
  EntityType,
  ObjectGroup,
  Parameter,
  Schedule,
  SharedFunction,
  Statistic,
  Table,
  Variable,
} from "@jamlong/schema-types";
import { freeName, newId } from "./commands";
import { allOf, type Kind, kindOf, type Part, placeFor } from "./parts";
import {
  editAll,
  endStep,
  get,
  openPath,
  type Page,
  prefer,
  type Studio,
  set,
} from "./store";
import { text } from "./strings";

const t = text.definitions;

export interface Definitions {
  input: Parameter;
  otype: EntityType;
  attribute: Attribute;
  variable: Variable;
  function: SharedFunction;
  schedule: Schedule;
  rate: Schedule;
  group: ObjectGroup;
  stat: Statistic;
  table: Table;
  currency: Currency;
  database: Database;
}

/** The line that is chosen: the one from before, or else the first. */
export function pickedOf(
  { root, picks }: Pick<Studio, "root" | "picks">,
  part: Part | Kind,
): string | null {
  if (part === "props" || part === "cost") return null;
  const all = allOf(root, part);
  const id = picks[part];
  // What logic counts stands below the statistics.
  if (part === "stat" && id?.startsWith("tally:")) return id;
  return id && id in all ? id : (Object.keys(all)[0] ?? null);
}

/** Opens one of the tabs as it was left. */
export function goPage(page: Page, part = get().part) {
  const now = get();
  if (now.page === page && now.part === part) return;
  endStep();
  set({
    ...{ page, part, popup: null, linking: null, tool: null, notice: "" },
    ...{ pageFind: "", week: null },
  });
}

/** Goes to a definition, and to one of its settings. */
export function reveal(id: string, setting?: string) {
  const { root, picks } = get();
  const kind = kindOf(root, id);
  if (!kind) return false;
  if (kind === "table" || kind === "database") goPage("data");
  else if (kind === "currency") {
    goPage("defs", "cost");
    set({ costTab: "currencies", pageFind: "" });
  } else goPage("defs", kind);
  set({ picks: { ...picks, [kind]: id }, popup: null, column: null });
  set({ far: kind === "database" ? { database: id, table: null } : null });
  if (setting) focusSetting(setting);
  return true;
}

/** Opens Details at a setting. */
export function focusSetting(setting: string) {
  const { panels, folded } = get().preferences;
  prefer({
    panels: { ...panels, details: true },
    folded: folded.filter((name) => !name.startsWith("section.")),
  });
  requestAnimationFrame(() => {
    const field =
      document.getElementById(`setting-${setting}`) ??
      document.getElementById("setting-name");
    field?.focus();
    if (field instanceof HTMLInputElement) field.select();
  });
}

/** Goes to an object that uses a definition, or to another definition. */
export function goToUser({ id, of }: User) {
  if (reveal(id)) return;
  goPage("work");
  if (of === null) return openPath([], id);
  const path = pathTo(get().root, of);
  if (path) openPath(path, id);
}

/** The way into a subsystem, through the first copy of each. */
export function pathTo(root: Doc, of: string) {
  const look = (path: Path): Path | null => {
    const { blocks } = viewOf(root, path).model;
    for (const [copy, { settings }] of Object.entries(blocks)) {
      if (settings.kind !== "subsystem" || !settings.of) continue;
      if (path.some((it) => it.of === settings.of)) continue;
      const next = [...path, { copy, of: settings.of }];
      const found = settings.of === of ? next : look(next);
      if (found) return found;
    }
    return null;
  };
  return look([]);
}

export const nameOfUser = ({ id, of }: User) => {
  const { root } = get();
  const own = definitionOf(root.model, id)?.name;
  if (own !== undefined) return own;
  if (of === null) return titleOf(root, id);
  const inside = root.model.subsystems?.[of];
  return `${inside?.name ?? ""} › ${inside?.blocks?.[id]?.name ?? ""}`;
};

export const listed = (names: string[]) =>
  names.length < 2
    ? names.join("")
    : t.and(names.slice(0, -1).join(", "), names.at(-1) ?? "");

const typeColors = ["#2b6cab", "#38804a", "#c8582b", "#1f7a76", "#e0ad1a"];

/** What a new one is like. */
const fresh: { [K in Kind]: (count: number) => Omit<Definitions[K], "name"> } =
  {
    input: () => ({ value: { value: 1, unit: "" } }),
    otype: (count) => ({
      color: typeColors[count % typeColors.length] as string,
    }),
    attribute: () => ({ measures: "number" }),
    variable: () => ({ measures: "number", start: "0" }),
    function: () => ({
      inputs: [],
      logic: { steps: [{ do: "give", value: "0" }] },
    }),
    schedule: () => ({ hours: [{ times: DAY_SHIFT }] }),
    rate: () => ({
      hours: [
        {
          times: [
            { from: "08:00", level: 20 },
            { from: "16:00", level: 0 },
          ],
        },
      ],
    }),
    group: () => ({ items: [] }),
    stat: () => ({ measures: { kind: "timeInModel" } }),
    table: () => ({
      columns: [
        { id: "c1", name: "name", holds: "text", key: true, required: true },
      ],
      rows: [[""]],
    }),
    currency: () => ({}),
    database: () => ({ system: "csv" }),
  };

/** Formulas write these as they are. */
const isWordFor = (kind: Kind) =>
  kind === "function" || kind === "variable" || kind === "table";

/** Adds a definition, such as a copy of another, and shows it. */
export function define<K extends Kind>(
  kind: K,
  like?: Definitions[K],
  /** In place of that of a copy. */
  called?: string,
  id = newId(),
) {
  const { root } = get();
  const all = allOf(root, kind) as Record<string, { name: string }>;
  const made = like ?? fresh[kind](Object.keys(all).length);
  // Without a space, a function can have a number behind it.
  const isWord = isWordFor(kind);
  const wanted =
    called ?? (like ? t.copyOf(like.name) : (t.fresh[kind] as string));
  const name = freeName(root, wanted, all, isWord ? "_" : " ");
  editAll(({ model }) => {
    const place = placeFor(model as Doc["model"], kind);
    (place as Record<string, unknown>)[id] = {
      ...structuredClone(made),
      name: isWord ? (shortName(name) ?? name) : name,
    };
  });
  reveal(id);
  focusSetting("name");
  return id;
}

/** Changes one definition. Edits with the same key in a row are one step. */
export function change<K extends Kind>(
  kind: K,
  id: string,
  key: string,
  recipe: (it: Definitions[K]) => void,
) {
  editAll(({ model }) => {
    const all = placeFor(model as Doc["model"], kind);
    const it = (all as unknown as Record<string, Definitions[K]>)[id];
    if (it) recipe(it);
  }, `${id}.${key}`);
}

/** Other choices. A value that was one of the old ones follows its new name, and
 * one that is gone chooses nothing. */
export function changeChoices(
  kind: "attribute" | "variable",
  id: string,
  choices: string[],
  key: string,
) {
  editAll(({ model }) => {
    const it = placeFor(model as Doc["model"], kind)[id] as
      | (Attribute & Variable)
      | undefined;
    if (!it) return;
    const old = it.choices ?? [];
    const isRenamed = old.length === choices.length;
    const follow = (value: string) => {
      const at = old.indexOf(value);
      if (at < 0 || choices.includes(value)) return value;
      return (isRenamed && choices[at]) || "";
    };
    it.choices = choices;
    if (it.default) it.default = follow(it.default);
    if (kind === "variable") {
      it.start = follow(it.start);
      return;
    }
    for (const { values } of Object.values(model.entityTypes ?? {})) {
      if (values?.[id]) values[id] = follow(values[id]);
    }
  }, `${id}.${key}`);
}

/**
 * Gives a definition another name, and every formula with it. It returns why
 * that cannot be, since two with one name could not be told apart.
 */
export function renameTo(kind: Kind, id: string, typed: string) {
  const name = typed.trim();
  if (!name) return t.needsName;
  const { root } = get();
  const isWord = isWordFor(kind);
  if (isWord || kind === "input") {
    if (isWord && !isPlain(name)) return t.wrongWord;
    const { functions = {} } = root.model;
    const words = {
      ...wordsOf(root.model),
      ...Object.fromEntries(
        Object.entries(functions).map(([it, { name }]) => [it, name]),
      ),
    };
    const word = isWord ? name : shortName(name);
    const isTaken = Object.entries(words).some(
      ([it, other]) => it !== id && other === word,
    );
    if (isTaken) return t.isTaken;
  }
  if (kind === "currency") {
    const isTaken = Object.entries(root.model.currencies ?? {}).some(
      ([it, other]) =>
        it !== id && other.name.toLowerCase() === name.toLowerCase(),
    );
    if (isTaken) return t.isTaken;
  }
  change(kind, id, "name", (it) => {
    it.name = name;
  });
  return null;
}

/** What uses a definition keeps it from being removed. */
export function undefine(kind: Kind, id: string) {
  const { root, picks } = get();
  if (!(id in allOf(root, kind))) return;
  const name = definitionOf(root.model, id)?.name ?? "";
  if (id === root.model.currency) {
    return set({ notice: text.costs.keepsBase(name) });
  }
  const users = usersOf(root, id);
  if (users.length > 0) {
    const names = [...new Set(users.map(nameOfUser))];
    return set({ notice: t.isUsed(name, listed(names)) });
  }
  const ids = Object.keys(allOf(root, kind));
  const at = ids.indexOf(id);
  editAll(({ model, layout }) => {
    const all = placeFor(model as Doc["model"], kind);
    const states = Object.keys(model.entityTypes?.[id]?.states ?? {});
    delete (all as Record<string, unknown>)[id];
    for (const state of states) delete layout.states?.[state];
    for (const type of Object.values(model.entityTypes ?? {})) {
      delete type.values?.[id];
    }
  });
  const next = ids[at + 1] ?? ids[at - 1] ?? null;
  set({ picks: { ...picks, [kind]: next }, notice: "" });
}

export function copyDefinition(kind: Kind, id: string) {
  const it = (allOf(get().root, kind) as Record<string, unknown>)[id];
  if (!it) return;
  const copy = structuredClone(it) as Definitions[Kind];
  // No two states of a model have the same ID, so a copy begins without them.
  if (kind === "otype") {
    delete (copy as EntityType).states;
    delete (copy as EntityType).start;
  }
  define(kind, copy as never);
}

/** How a formula or some logic writes it. */
export function formulaOf({ model }: Doc, kind: Kind, id: string) {
  if (kind === "attribute") return logicField(attributeKeys(model)[id] ?? "");
  if (kind === "input" || kind === "variable") return wordsOf(model)[id] ?? "";
  if (kind === "stat") {
    const name = model.statistics?.[id]?.name ?? "";
    const isTotal = model.statistics?.[id]?.measures.kind === "cost";
    return `${isTotal ? "total" : "average"}(${JSON.stringify(name)})`;
  }
  const it = kind === "function" ? model.functions?.[id] : undefined;
  return it ? signature(it) : null;
}

/** One of whatever it measures. */
export const oneOf = (dimension: Dimension) => ({
  value: 1,
  unit: standardUnits[dimension],
});
