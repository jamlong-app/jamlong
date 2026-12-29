// Turns files of an old version into the newest one. The engine does the same
// (`crates/sim-schema/src/migrate.rs`), but what the browser saved has to open
// before the engine is there. Both are tested with the same files.
import { fieldOf, logicKeysBeside, shortName } from "./logic";
import { newWords, to4 } from "./upgrade-words";

/** The version of the format that the studio reads and writes. */
export const VERSION = 4;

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
  let hours: Moved = new Map();
  const next = Object.entries(files).map(([name, file]) => {
    const isOld = isObject(file) && Number(file.schemaVersion) < VERSION;
    if (!isOld) return [name, file];
    const copy = structuredClone(file);
    if (Number(file.schemaVersion) < 2) to2(copy, model, known);
    if (Number(file.schemaVersion) < 3 && file === model) hours = to3(copy);
    return [name, { ...copy, schemaVersion: VERSION }];
  });
  for (const [name, file] of next) {
    if (name === "experiments" && isObject(file)) followHours(file, hours);
  }
  // The words follow from the model as it was right before.
  const upgraded = Object.fromEntries(next) as F;
  const words = newWords({
    ...inside(upgraded, "model"),
    schemaVersion: inside(files, "model").schemaVersion,
  });
  for (const [name, file] of next) {
    const was = files[name as keyof F];
    if (isObject(was) && Number(was.schemaVersion) < 4 && isObject(file)) {
      to4(file, words);
    }
  }
  return upgraded;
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
  const all = sorted(inside(model, "attributes"));
  const names = all.map(([, it]) => `${(it as Json).name}`);
  const keys = logicKeysBeside("rush", names);
  const attributes = Object.fromEntries(
    all.map(([id], i) => [id, keys[i] ?? ""]),
  );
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
      const name = `order${fieldOf(attributes[id] ?? id)}`;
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

/** What a block takes from a schedule. */
type Follower = "rate" | "hours";
const followerOf = (settings: Json): Follower | null => {
  if (settings.kind === "source") return "rate";
  const others = ["service", "resourcePool", "gate"];
  return others.includes(`${settings.kind}`) ? "hours" : null;
};

/** The new IDs of schedules, by the floor and the ID that they had. */
type Moved = Map<string, Partial<Record<Follower, string>>>;

interface Floor {
  /** The subsystem, or an empty name for the floor of the model. */
  of: string;
  floor: Json;
}

const sorted = (it: Json) =>
  Object.entries(it).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

const settingsOf = (block: unknown) => inside(block, "settings");
const isSchedule = (block: unknown) => settingsOf(block).kind === "schedule";

/**
 * A schedule was a block on the floor. Now the model has them in two lists:
 * working hours, and the arrival rates that Sources follow.
 */
function to3(model: Json): Moved {
  const floors: Floor[] = [
    { of: "", floor: model },
    ...sorted(inside(model, "subsystems")).map(([of, floor]) => ({
      ...{ of, floor: floor as Json },
    })),
  ];
  const shown = shownSchedules(floors);
  const key = (...parts: string[]) => JSON.stringify(parts);

  /** Every place that names a schedule, and what it is for. */
  const names: { of: string; at: Json; key: string; follower: Follower }[] = [];
  for (const { of, floor } of floors) {
    for (const [, block] of sorted(inside(floor, "blocks"))) {
      const settings = settingsOf(block);
      const follower = followerOf(settings);
      if (follower && typeof settings.schedule === "string") {
        names.push({ of, at: settings, key: "schedule", follower });
      }
      const values = inside(settings, "values");
      for (const id of Object.keys(values)) {
        const what = shown.get(key(`${settings.of}`, id));
        if (what === "times") delete values[id];
        else if (what) names.push({ of, at: values, key: id, follower: what });
      }
    }
  }

  const blocks = inside(model, "blocks");
  const lists = "connections attributes entityTypes functions parameters";
  const taken = new Set([
    ...Object.keys(blocks).filter((id) => !isSchedule(blocks[id])),
    ...lists.split(" ").flatMap((list) => Object.keys(inside(model, list))),
  ]);
  const free = (id: string) => {
    let name = id;
    for (let n = 2; taken.has(name); n++) name = `${id}-${n}`;
    taken.add(name);
    return name;
  };
  const all: Record<Follower, Json> = { hours: {}, rate: {} };
  /** The new IDs. None for one that was turned off. */
  const found: Moved = new Map();
  for (const { of, floor } of floors) {
    for (const [id, block] of sorted(inside(floor, "blocks"))) {
      if (!isSchedule(block)) continue;
      const { name, notes, off } = block as Json;
      const { times = USUAL } = settingsOf(block);
      const it = { name, ...(notes ? { notes } : {}), hours: [{ times }] };
      const has = (follower: Follower) =>
        names.some(
          (at) =>
            at.of === of && at.at[at.key] === id && at.follower === follower,
        );
      const ids: Partial<Record<Follower, string>> = {};
      if (has("hours") || !has("rate")) ids.hours = free(id);
      if (has("rate")) ids.rate = free(ids.hours ? `${id}-rate` : id);
      for (const [follower, id] of Object.entries(ids)) {
        all[follower as Follower][id] = structuredClone(it);
      }
      found.set(key(of, id), off ? {} : ids);
    }
  }
  for (const { of, at, key: name, follower } of names) {
    const ids = found.get(key(of, `${at[name]}`));
    if (ids) at[name] = ids[follower] ?? null;
  }
  for (const { of, floor } of floors) {
    const settings = inside(floor, "settings");
    for (const [id, it] of Object.entries(settings)) {
      if (found.has(key(of, `${(it as Json).block}`))) delete settings[id];
    }
    const blocks = inside(floor, "blocks");
    for (const id of Object.keys(blocks)) {
      if (found.has(key(of, id))) delete blocks[id];
    }
  }
  if (Object.keys(all.hours).length > 0) model.schedules = all.hours;
  if (Object.keys(all.rate).length > 0) model.arrivalRates = all.rate;
  return found;
}

/** Scenarios change the hours of the week, where they had the times of a day. */
function followHours(experiments: Json, moved: Moved) {
  const factors = (experiments.factors ?? []) as Json[];
  const scenarios = (experiments.scenarios ?? []) as Json[];
  experiments.factors = factors.flatMap((factor) => {
    const { id, block, subsystem } = factor;
    const ids = moved.get(JSON.stringify([subsystem ?? "", block]));
    if (!ids || factor.key !== "times") return [factor];
    for (const scenario of scenarios) {
      const values = inside(scenario, "values");
      const times = values[`${id}`];
      if (!times) continue;
      delete values[`${id}`];
      for (const follower of Object.keys(ids)) {
        values[`${id}-${follower}`] = [{ times }];
      }
    }
    return Object.entries(ids).map(([follower, block]) => ({
      ...{ id: `${id}-${follower}`, block, key: "hours" },
    }));
  });
}

/** What a schedule had if its file did not say it. */
const USUAL = [
  { from: "08:00", level: 2 },
  { from: "12:00", level: 1 },
  { from: "13:00", level: 2 },
];

/** Shown settings that name a schedule, or that are the times of one inside. */
function shownSchedules(floors: Floor[]) {
  const found = new Map<string, Follower | "times">();
  for (let before = -1; before !== found.size; ) {
    before = found.size;
    for (const { of, floor } of floors) {
      if (!of) continue;
      for (const [id, it] of Object.entries(inside(floor, "settings"))) {
        const { block, key } = it as { block: string; key: string };
        const settings = settingsOf(inside(floor, "blocks")[block]);
        const what =
          settings.kind === "schedule"
            ? "times"
            : settings.kind === "subsystem"
              ? found.get(JSON.stringify([`${settings.of}`, key]))
              : key === "schedule"
                ? followerOf(settings)
                : null;
        if (what) found.set(JSON.stringify([of, id]), what);
      }
    }
  }
  return found;
}
