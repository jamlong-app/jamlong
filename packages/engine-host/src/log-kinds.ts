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
] as const;
export type LogKind = (typeof logKinds)[number];
