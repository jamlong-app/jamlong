import {
  allFloors,
  allSteps,
  changeableOf,
  type Doc,
  experimentsOf,
  levelAt,
  settingOf,
  shownOf,
  stepsOf,
} from "@jamlong/document";
import type { Quantity, Unit, ValueSource } from "@jamlong/schema-types";
import type { Check, Step } from "./lesson";

/** What a lesson can see of the studio. */
export interface Situation {
  doc: Doc;
  /** Whether the floor shows in 3D. */
  in3d: boolean;
  started: boolean;
  /** Whether the model as it is now has run to its stop time. */
  finished: boolean;
  /** Runs of each scenario, if all of the experiment are done. Or 0. */
  compared: number;
  /** The chosen option of the question in this step. */
  answer: number | null;
}

const sizes: Record<Unit, number> = {
  ...{ ms: 0.001, s: 1, min: 60, h: 3600, d: 86400 },
  ...{ cm: 0.01, m: 1, km: 1000, ft: 0.3048 },
  ...{ "m/s": 1, "km/h": 1 / 3.6, "": 1 },
};
const inBase = ({ value, unit }: Quantity) => value * sizes[unit];

/** A setting as one number: its value, or the average of what varies. */
export function numberOf(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (value === null || typeof value !== "object") return null;
  if ("unit" in value) return inBase(value as Quantity);
  const source = value as ValueSource;
  switch (source.from) {
    case "constant":
      return inBase(source.value);
    case "exponential":
      return inBase(source.mean);
    case "uniform":
      return (inBase(source.min) + inBase(source.max)) / 2;
    default:
      return null;
  }
}

function holds(check: Check, situation: Situation): boolean {
  const { doc, in3d, started, finished, compared, answer } = situation;
  // Also inside subsystems.
  const blocks = allFloors(doc).flatMap((it) => Object.values(it));
  const copies = Object.entries(doc.model.blocks).flatMap(([id, it]) =>
    it.settings.kind === "subsystem" ? [{ id, ...it.settings }] : [],
  );
  const kindOf = (id: string) => doc.model.blocks[id]?.settings.kind;
  /** Any object of the kind counts, so extra ones do not get in the way. */
  const some = (kind: string, key: string, test: (value: unknown) => boolean) =>
    blocks.some(
      ({ settings }) =>
        settings.kind === kind && test(settingOf(settings, key)),
    );
  switch (check.check) {
    case "object":
      return blocks.some(({ settings }) => settings.kind === check.kind);
    case "link":
      return Object.values(doc.model.connections).some(
        ({ from, to }) =>
          kindOf(from) === check.from && kindOf(to) === check.to,
      );
    case "setting": {
      const { kind, key, id, min = -Infinity, max = Infinity } = check;
      const isIn = (value: unknown) => {
        const number = numberOf(value);
        // A little room, because 4.2 min is not a round number of seconds.
        return number !== null && number >= min - 1e-6 && number <= max + 1e-6;
      };
      if (id === undefined) return some(kind, key, isIn);
      const own = doc.model.blocks[id]?.settings;
      return own?.kind === kind && isIn(settingOf(own, key));
    }
    case "variation":
      return some(
        check.kind,
        check.key,
        (value) => (value as ValueSource | null)?.from === check.from,
      );
    case "names":
      return some(
        check.kind,
        check.key,
        (value) => kindOf(value as string) === check.of,
      );
    case "choice":
      return some(check.kind, check.key, (value) => value === check.is);
    case "carried":
      return Object.values(doc.model.connections).some(
        ({ from, to, movedBy }) =>
          kindOf(from) === check.from &&
          kindOf(to) === check.to &&
          kindOf(movedBy ?? "") === "fleet",
      );
    case "onPaths": {
      const { connections, floor } = doc.layout;
      const links = Object.entries(doc.model.connections).filter(
        ([id, { movedBy }]) => movedBy && connections?.[id]?.line === "paths",
      );
      const hasPath = Object.keys(floor?.paths ?? {}).length > 0;
      return hasPath && links.length >= check.min;
    }
    case "level":
      return blocks.some(({ settings }) => {
        if (settings.kind !== "schedule") return false;
        const level = levelAt(settings.times ?? [], check.at);
        const { min = -Infinity, max = Infinity } = check;
        return level >= min && level <= max;
      });
    case "grouped":
      return copies.some(({ of }) =>
        Object.values(doc.model.subsystems?.[of ?? ""]?.blocks ?? {}).some(
          ({ settings }) => settings.kind === check.kind,
        ),
      );
    case "shown":
      return copies.some(({ of }) =>
        shownOf(doc, of).some(
          (it) => it.kind === check.kind && it.spec.key === check.key,
        ),
      );
    case "copies": {
      const links = Object.values(doc.model.connections);
      const linked = copies.filter(
        ({ id }) =>
          links.some(({ to }) => to === id) &&
          links.some(({ from }) => from === id),
      );
      return linked.some(
        ({ of }) => linked.filter((it) => it.of === of).length >= check.min,
      );
    }
    case "own": {
      const { key, min = -Infinity, max = Infinity } = check;
      return copies.some(({ of, values = {} }) =>
        shownOf(doc, of).some(({ id, spec }) => {
          const number = numberOf(values[id]);
          return (
            spec.key === key &&
            number !== null &&
            number >= min &&
            number <= max
          );
        }),
      );
    }
    case "logic":
      return blocks.some(({ settings, logic }) => {
        if (settings.kind !== check.kind || !logic) return false;
        const { script } = logic as { script?: string };
        const parts = allSteps(stepsOf(logic)).flatMap((it) =>
          Object.values(it).filter((part) => typeof part === "string"),
        );
        const as = script === undefined ? "steps" : "script";
        return (
          (check.as ?? as) === as &&
          check.uses.every((it) => (script ?? parts.join("\n")).includes(it))
        );
      });
    case "scenario": {
      const { factors, scenarios } = experimentsOf(doc);
      const { kind, key, from, min = -Infinity, max = Infinity } = check;
      return factors.some((factor) => {
        const of = changeableOf(doc, factor);
        return scenarios.some(({ values }) => {
          const value = values[factor.id];
          const number = numberOf(value);
          return (
            of?.kind === kind &&
            of.spec.key === key &&
            (!from || (value as ValueSource | undefined)?.from === from) &&
            number !== null &&
            number >= min - 1e-6 &&
            number <= max + 1e-6
          );
        });
      });
    }
    case "compared":
      return compared >= check.min && compared <= (check.max ?? Infinity);
    case "in3d":
      return in3d;
    case "started":
      return started;
    case "finished":
      return finished;
    case "answered":
      return answer !== null;
  }
}

export const isDone = ({ checks }: Step, situation: Situation): boolean =>
  checks.every((check) => holds(check, situation));
