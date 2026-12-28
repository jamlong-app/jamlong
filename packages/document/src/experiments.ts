// Variants of a model, for experiments. The engine makes them
// (`sim-experiments`); this is what the studio needs to edit and name them.
import type {
  ExperimentsDocument,
  Factor,
  Quantity,
  SettingSpec,
  Settings,
  ValueSource,
} from "@jamlong/schema-types";
import { type Doc, settingOf, specOf } from "./document";
import { round } from "./quantity";
import { shownOf, viewOf } from "./subsystems";

export type Experiments = Required<
  Omit<ExperimentsDocument, "warmUp" | "scenarios">
> & {
  warmUp?: Quantity | null;
  scenarios: {
    id: string;
    name: string;
    values: Record<string, unknown>;
  }[];
};

/** With every field. Without a file, there are no scenarios yet. */
export function experimentsOf({ experiments: it }: Doc): Experiments {
  return {
    ...{ replications: 10, seed: 42, factors: [] },
    ...{ schemaVersion: 1, ...it },
    scenarios: (it?.scenarios ?? []).map((scenario) => ({
      ...scenario,
      values: scenario.values ?? {},
    })),
  };
}

/** The floor where a block of a factor is. */
export const floorOf = (doc: Doc, subsystem: string | null | undefined) =>
  subsystem ? viewOf(doc, [{ copy: "", of: subsystem }]) : doc;

/** A setting that scenarios can change. */
export interface Changeable {
  factor: Omit<Factor, "id">;
  spec: SettingSpec;
  /** Its value in the model as it is. */
  now: unknown;
  /** The kind of block that has it. */
  kind: string;
  settings: Settings;
  /** Of the block, with that of the subsystem around it. */
  object: string;
}

/** Others name an object or an attribute, and make sense only together. */
const canChange = [
  ...["value", "quantity", "count", "limit", "percent", "choice"],
  ...["times", "entityType", "state"],
];

/** All settings of a block that scenarios can change. */
export function changeables(
  doc: Doc,
  subsystem: string | null,
  block: string,
): Changeable[] {
  const floor = floorOf(doc, subsystem);
  const found = floor.model.blocks[block];
  if (!found) return [];
  const { settings } = found;
  const around = doc.model.subsystems?.[subsystem ?? ""]?.name;
  const base = {
    settings,
    object: around ? `${around} › ${found.name}` : found.name,
  };
  const factor = (key: string) => ({
    ...(subsystem && { subsystem }),
    ...{ block, key },
  });
  if (settings.kind === "subsystem") {
    return shownOf(doc, settings.of)
      .filter(({ spec }) => canChange.includes(spec.type.type))
      .map(({ id, name, spec, usual, kind }) => ({
        ...{ ...base, kind, factor: factor(id) },
        spec: { ...spec, key: id, label: name },
        now: settings.values?.[id] ?? usual,
      }));
  }
  const all = specOf(settings.kind).settings.filter(({ type }) =>
    canChange.includes(type.type),
  );
  // In the Details panel the heading above tells two of the same name apart.
  const label = ({ label, section }: SettingSpec) =>
    all.filter((other) => other.label === label).length > 1
      ? `${label} (${section.toLowerCase()})`
      : label;
  return all.map((spec) => ({
    ...{ ...base, kind: settings.kind, factor: factor(spec.key) },
    spec: { ...spec, label: label(spec) },
    now: settingOf(settings, spec.key),
  }));
}

export const changeableOf = (doc: Doc, it: Omit<Factor, "id">) =>
  changeables(doc, it.subsystem ?? null, it.block).find(
    ({ factor }) => factor.key === it.key,
  );

/**
 * Follows objects that went into a subsystem or came out of one, and drops
 * settings that are gone. Null if nothing changes.
 */
export function followBlocks(doc: Doc): ExperimentsDocument | null {
  const { experiments } = doc;
  if (!experiments?.factors?.length) return null;
  const { factors, scenarios = [] } = experiments;
  const places = [null, ...Object.keys(doc.model.subsystems ?? {})];
  const next = factors.flatMap((factor) => {
    if (changeableOf(doc, factor)) return [factor];
    for (const subsystem of places) {
      const { subsystem: _, ...rest } = factor;
      const moved = { ...rest, ...(subsystem && { subsystem }) };
      if (changeableOf(doc, moved)) return [moved];
    }
    return [];
  });
  if (
    next.every((it, i) => it === factors[i]) &&
    next.length === factors.length
  )
    return null;
  const stays = new Set(next.map(({ id }) => id));
  return {
    ...experiments,
    factors: next,
    scenarios: scenarios.map((scenario) => ({
      ...scenario,
      values: Object.fromEntries(
        Object.entries(scenario.values ?? {}).filter(([id]) => stays.has(id)),
      ),
    })),
  };
}

/** The number that a range changes, in its unit. Null if there is none. */
export function numberOf(
  value: unknown,
): { value: number; unit: string } | null {
  if (typeof value === "number") return { value, unit: "" };
  if (value === null || typeof value !== "object") return null;
  if ("unit" in value) return value as Quantity;
  const source = value as ValueSource;
  if (source.from === "constant") return source.value;
  if (source.from === "exponential") return source.mean;
  if (source.from === "triangular") return source.mode;
  return null;
}

/** The same kind of value with another number. The spread grows along. */
export function withNumber(old: unknown, value: number): unknown {
  const now = numberOf(old);
  if (!now || typeof old === "number") return value;
  const source = old as ValueSource;
  if (!("from" in source)) return { ...(old as Quantity), value };
  if (source.from === "constant")
    return { ...source, value: { ...source.value, value } };
  if (source.from === "exponential")
    return { ...source, mean: { ...source.mean, value } };
  if (source.from !== "triangular" || now.value === 0) return old;
  const by = value / now.value;
  const times = (it: Quantity) => ({ ...it, value: round(it.value * by) });
  return {
    ...source,
    ...{ min: times(source.min), max: times(source.max) },
    mode: { ...source.mode, value },
  };
}

/** Even steps from one number to another, both included. */
export function stepsBetween(
  from: number,
  to: number,
  count: number,
  whole: boolean,
): number[] {
  const steps = Array.from({ length: count }, (_, i) => {
    const value = count === 1 ? from : from + ((to - from) * i) / (count - 1);
    return whole ? Math.round(value) : round(value);
  });
  return [...new Set(steps)];
}
