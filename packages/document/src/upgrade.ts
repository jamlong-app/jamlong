// Turns files of an old version into the newest one. The engine does the same
// (`crates/sim-schema/src/migrate.rs`), but what the browser saved has to open
// before the engine is there. Both are tested with the same files.
import type { ModelDocument } from "@jamlong/schema-types";
import { attributeKeys, logicField, shortName } from "./logic";

/** The version of the format that the studio reads and writes. */
export const VERSION = 2;

type Json = Record<string, unknown>;
const isObject = (it: unknown): it is Json =>
  typeof it === "object" && it !== null && !Array.isArray(it);
const inside = (it: unknown, key: string): Json => {
  const found = isObject(it) ? it[key] : undefined;
  return isObject(found) ? found : {};
};

interface Files {
  model: unknown;
  layout?: unknown;
  experiments?: unknown;
  tests?: unknown;
}

/** Leaves a newer version, and what is no document, as it is. */
export function upgrade<F extends Files>(files: F): F {
  const { model } = files;
  const known = knownIn(model);
  const next = Object.entries(files).map(([name, file]) => {
    const isOld = isObject(file) && Number(file.schemaVersion) < VERSION;
    if (!isOld) return [name, file];
    const copy = structuredClone(file);
    if (Number(file.schemaVersion) < 2) to2(copy, model, known);
    return [name, { ...copy, schemaVersion: VERSION }];
  });
  return Object.fromEntries(next) as F;
}

/** Values became functions as text, also the number of orders in an arrival. */
function to2(file: Json, model: unknown, known: Known) {
  const shown = shownCounts(model);
  for (const floor of [file, ...Object.values(inside(file, "subsystems"))]) {
    for (const block of Object.values(inside(floor, "blocks"))) {
      const settings = inside(block, "settings");
      if (settings.kind === "source") asText(settings, "atATime");
      if (settings.kind !== "subsystem") continue;
      const values = inside(settings, "values");
      for (const id of shown.get(`${settings.of}`) ?? []) asText(values, id);
    }
  }
  const factors = (file.factors ?? []) as Json[];
  const scenarios = (file.scenarios ?? []) as Json[];
  for (const { id, block, key, subsystem } of factors) {
    const floor = subsystem
      ? inside(inside(model, "subsystems"), `${subsystem}`)
      : model;
    const settings = inside(
      inside(inside(floor, "blocks"), `${block}`),
      "settings",
    );
    const isShown = shown.get(`${settings.of}`)?.has(`${key}`);
    if (key !== "atATime" && !isShown) continue;
    for (const scenario of scenarios)
      asText(inside(scenario, "values"), `${id}`);
  }
  for (const [key, value] of Object.entries(file)) {
    file[key] = rewrite(value, known);
  }
}

function asText(of: Json, key: string) {
  if (typeof of[key] === "number") of[key] = `${of[key]}`;
}

/** Which settings that a subsystem shows are a number of orders. */
function shownCounts(model: unknown): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const all = Object.entries(inside(model, "subsystems"));
  // One may show what another one inside it shows.
  for (let more = true; more; ) {
    more = false;
    for (const [of, it] of all) {
      for (const [id, shown] of Object.entries(inside(it, "settings"))) {
        const { block, key } = shown as { block: string; key: string };
        const settings = inside(
          inside(inside(it, "blocks"), block),
          "settings",
        );
        const isCount =
          settings.kind === "subsystem"
            ? found.get(`${settings.of}`)?.has(key)
            : settings.kind === "source" && key === "atATime";
        if (!isCount || found.get(of)?.has(id)) continue;
        found.set(of, (found.get(of) ?? new Set()).add(id));
        more = true;
      }
    }
  }
  return found;
}

interface Known {
  attributes: Record<string, string>;
  parameters: Record<string, string | null>;
}

function knownIn(model: unknown): Known {
  const attributes = attributeKeys({
    attributes: inside(model, "attributes"),
  } as unknown as ModelDocument);
  const named = ([id, it]: [string, unknown]) => {
    const { name, value } = it as { name: string; value: unknown };
    return [id, shortName(`${name}`) ?? quantity(value)];
  };
  const parameters = Object.entries(inside(model, "parameters")).map(named);
  return { attributes, parameters: Object.fromEntries(parameters) };
}

/** `5 min`, exactly as the number is. */
function quantity(it: unknown): string | null {
  if (!isObject(it) || typeof it.value !== "number") return null;
  return typeof it.unit === "string" ? `${it.value} ${it.unit}`.trim() : null;
}

/** The function for a value of version 1. Null if it is something else. */
function textOf(it: Json, { attributes, parameters }: Known): string | null {
  const of = (name: string, ...keys: string[]) => {
    const all = keys.map((key) => quantity(it[key]));
    if (all.includes(null) || Object.keys(it).length !== keys.length + 1) {
      return null;
    }
    return name ? `${name}(${all.join(", ")})` : (all[0] ?? null);
  };
  const id = `${it.id}`;
  switch (it.from) {
    case "constant":
      return of("", "value");
    case "exponential":
      return of("exponential", "mean");
    case "uniform":
      return of("uniform", "min", "max");
    case "triangular":
      return of("triangular", "min", "mode", "max");
    case "parameter":
      if (typeof it.id !== "string") return null;
      return parameters[id] ?? shortName(id) ?? "parameter";
    case "attribute": {
      if (typeof it.id !== "string") return null;
      const name = logicField(attributes[id] ?? id);
      return it.each ? `${name} * ${quantity(it.each)}` : name;
    }
    default:
      return null;
  }
}

function rewrite(value: unknown, known: Known): unknown {
  if (Array.isArray(value)) return value.map((it) => rewrite(it, known));
  if (!isObject(value)) return value;
  const text = textOf(value, known);
  if (text !== null) return text;
  const next = Object.entries(value).map(([key, it]) => [
    key,
    rewrite(it, known),
  ]);
  return Object.fromEntries(next);
}
