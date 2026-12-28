// How much the studio takes on. The reasons and measurements are in
// `docs/LIMITS.md`.

/** Limits that the engine keeps to. */
export interface EngineLimits {
  /** Orders on screen, at most. */
  shown: number;
  /** Objects in a model, before a warning. */
  objects: number;
  /** Orders in the model at once, before the run pauses. */
  orders: number;
  /** Events in a run, before it pauses. */
  events: number;
}

export const standardLimits: EngineLimits = {
  shown: 20_000,
  objects: 3000,
  orders: 1_000_000,
  events: 100_000_000,
};
