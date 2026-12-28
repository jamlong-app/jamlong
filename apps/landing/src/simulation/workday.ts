// One working day at a packing table, for the four computers on the page.
import { often, random } from "./random";

/** From 08:00 to 16:00, in minutes. */
export const WORKDAY = 480;

export interface Order {
  arrives: number;
  starts: number;
  done: number;
}

/** Orders arrive every 4.4 minutes and take 4 to pack, both on average. */
export function workday(seed: number): Order[] {
  const arrival = random(seed * 7919 + 1);
  const packing = random(seed * 104729 + 2);
  const orders: Order[] = [];
  let arrives = 0;
  let freeAt = 0;
  for (;;) {
    arrives += often(arrival, 4.4);
    const work = often(packing, 4);
    if (arrives >= WORKDAY) return orders;
    const starts = Math.max(arrives, freeAt);
    freeAt = starts + work;
    orders.push({ arrives, starts, done: freeAt });
  }
}

/** The average wait of the orders that have come in by a minute of the day. */
export function averageWait(orders: Order[], minute: number): number {
  const here = orders.filter(({ arrives }) => arrives <= minute);
  const waited = here.reduce(
    (sum, { arrives, starts }) => sum + (Math.min(starts, minute) - arrives),
    0,
  );
  return here.length > 0 ? waited / here.length : 0;
}
