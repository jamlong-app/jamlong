// What happened in a run, in words. The worker searches in them as well.
import { showDuration } from "@jamlong/document";
import type { LogKind, LogLine } from "./index";

const lines: Record<LogKind, (order: number, time: string) => string> = {
  arrives: (n: number) => `Order ${n} arrives`,
  nextArrival: (_: number, time: string) => `The next order in ${time}`,
  enters: (n: number) => `Order ${n} comes in`,
  starts: (n: number, time: string) =>
    `Starts on order ${n} after ${time} of waiting`,
  workTime: (n: number, time: string) => `Order ${n} takes ${time}`,
  done: (n: number) => `Order ${n} is done`,
  blocked: (n: number) => `Order ${n} is done, but cannot leave yet`,
  leaves: (n: number, time: string) =>
    `Order ${n} leaves the model after ${time}`,
};

export const describe = ({ kind, number, seconds }: LogLine): string =>
  lines[kind](number, showDuration(seconds));
