// What happened in a run, in words. The worker searches in them as well.
import { showDuration } from "@jamlong/document";
import type { LogKind, LogLine } from "./index";

/** `it` is "order 5", "load 5" or "agent 5". */
const lines: Record<
  LogKind,
  (it: string, time: string, n: number, order: number) => string
> = {
  arrives: (it) => `${it} arrives`,
  nextArrival: (_, time) => `The next order in ${time}`,
  enters: (it) => `${it} comes in`,
  starts: (it, time) => `Starts on ${it} after ${time} of waiting`,
  workTime: (it, time, _, order) =>
    order > 0 ? `${it} takes ${time}` : `The repair takes ${time}`,
  done: (it) => `${it} is done`,
  blocked: (it) => `${it} cannot go on yet`,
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
  stops: (it, time) => `Work on ${it} stops, with ${time} to go`,
  goesOn: (it, time) => `Work on ${it} goes on for ${time}`,
  changes: (_, __, n) => `The number is now ${n}`,
  breaks: () => "Breaks down",
  repaired: () => "Works again",
  writes: (it) => it,
  yes: (it, _, n) => `${it}: yes at step ${n}`,
  no: (it, _, n) => `${it}: no at step ${n}`,
  calls: (it) => `${it} needs a vehicle`,
  collected: (it, time) => `A vehicle comes for ${it} after ${time}`,
  delivered: (it) => `A vehicle has delivered ${it}`,
  charges: (_, time) => `A vehicle charges for ${time}`,
  stored: (it) => `${it} is in its place`,
  takenOut: (it, time) => `${it} is taken out after ${time} in its place`,
};

const nameOf = ({ agent, load, number }: LogLine) =>
  `${agent ? "agent" : load ? "load" : "order"} ${number}`;

/** An order or an agent came to another state. */
export const sayState = (line: LogLine, name: string) =>
  `${capital(nameOf(line))} is now ${name}`;

export function describe(line: LogLine): string {
  const { kind, number, seconds } = line;
  if (line.text !== undefined) return line.text;
  const it = nameOf(line);
  // Agents do not come from anywhere.
  if (line.agent && kind === "arrives") return `${capital(it)} begins`;
  const say = lines[kind](it, showDuration(seconds), seconds, number);
  return capital(say);
}

const capital = (say: string) => say.charAt(0).toUpperCase() + say.slice(1);
