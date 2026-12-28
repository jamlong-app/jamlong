// Apart from `index.ts`, since workers use it and that one opens workers.

/** As in `sim_core::engine::What`, in the same order. */
export const logKinds = [
  "arrives",
  "nextArrival",
  "enters",
  "starts",
  "workTime",
  "done",
  "blocked",
  "leaves",
  "copied",
  "packed",
  "unpacked",
  "usedUp",
  "pickedUp",
  "putDown",
  "timed",
  "opens",
  "closes",
  "givesUp",
  "stops",
  "goesOn",
  "changes",
  "breaks",
  "repaired",
  "writes",
  "yes",
  "no",
  "calls",
  "collected",
  "delivered",
  "charges",
  "stored",
  "takenOut",
] as const;
export type LogKind = (typeof logKinds)[number];

/** A bit for each, as the engine reads them. There is room for 32. */
export const bitsOf = (kinds: LogKind[]) =>
  // Without the shift at the end, the last bit would make it negative.
  kinds.reduce((bits, it) => bits | (1 << logKinds.indexOf(it)), 0) >>> 0;
