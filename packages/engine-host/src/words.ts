// What happened in a run, in words. The worker searches in them as well.
import { showDuration } from "@jamlong/document";
import type { LogKind, LogLine } from "./index";

/** `it` is "order 5" or "load 5". */
const lines: Record<LogKind, (it: string, time: string, n: number) => string> =
  {
    arrives: (it) => `${it} arrives`,
    nextArrival: (_, time) => `The next order in ${time}`,
    enters: (it) => `${it} comes in`,
    starts: (it, time) => `Starts on ${it} after ${time} of waiting`,
    workTime: (it, time) => `${it} takes ${time}`,
    done: (it) => `${it} is done`,
    blocked: (it) => `${it} is done, but cannot leave yet`,
    leaves: (it, time) => `${it} leaves the model after ${time}`,
    copied: (it) => `${it} is made as a copy`,
    packed: (it, _, n) => `${it} is packed with ${n} orders`,
    unpacked: (it) => `${it} is unpacked`,
    usedUp: (it) => `${it} becomes part of another`,
    pickedUp: (it) => `${it} is picked up`,
    putDown: (it) => `${it} is dropped off`,
    timed: (it, time) => `${it} took ${time}`,
    opens: () => "Opens",
    closes: () => "Closes",
    givesUp: (it, time) => `${it} gives up after ${time} of waiting`,
  };

export function describe({ kind, number, load, seconds }: LogLine): string {
  const it = `${load ? "load" : "order"} ${number}`;
  const say = lines[kind](it, showDuration(seconds), seconds);
  return say.charAt(0).toUpperCase() + say.slice(1);
}
