// How much the studio takes on. People can change each limit, up to a hard cap.
// The reasons and the measurements are in `docs/LIMITS.md`.
import { standardLimits } from "@jamlong/engine-host";

interface Limit {
  least: number;
  standard: number;
  /** The hard cap. */
  most: number;
}

export const limits = {
  /** Orders that glide in each frame. */
  gliding: { least: 0, standard: 10_000, most: 50_000 },
  /** Orders on screen. */
  shown: { least: 100, standard: standardLimits.shown, most: 100_000 },
  /** Name plates and link labels in view. */
  labels: { least: 0, standard: 300, most: 1000 },
  /** Objects in a model, before a warning. The engine has the hard cap too. */
  objects: { least: 1, standard: standardLimits.objects, most: 20_000 },
  /** Events in each real second for which the output still follows. */
  log: { least: 0, standard: 500, most: 5000 },
  /** Orders in the model at once, before a run pauses. */
  orders: { least: 1000, standard: standardLimits.orders, most: 5_000_000 },
  /** Events in a run, before it pauses. */
  events: {
    least: 10_000,
    standard: standardLimits.events,
    most: 5_000_000_000,
  },
  /** MB for all runs of an experiment that go on at once. */
  memory: { least: 256, standard: 2048, most: 4096 },
} satisfies Record<string, Limit>;

export type LimitKey = keyof typeof limits;
export const limitKeys = Object.keys(limits) as LimitKey[];

export const clampLimit = (key: LimitKey, value: number) =>
  Math.round(Math.max(limits[key].least, Math.min(limits[key].most, value)));

/** What counts, whatever was saved. */
export function limitOf(
  saved: Partial<Record<LimitKey, number>> | undefined,
  key: LimitKey,
): number {
  const value = saved?.[key];
  return typeof value === "number" && Number.isFinite(value)
    ? clampLimit(key, value)
    : limits[key].standard;
}

/** Whether the output follows the run. `was` keeps it from going on and off. */
export const isReadable = (rate: number, most: number, was: boolean) =>
  rate <= (was ? most : most * 0.8);
