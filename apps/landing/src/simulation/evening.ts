// One evening at the checkouts of a supermarket. This small simulation belongs
// to this page. It is not the Jamlong engine.
import { type Line, lineOf, often, random } from "./random";

/** From 16:00 to 19:00, in minutes. */
export const EVENING = 180;
const EVENINGS = 30;
/** The settings that the page shows first: minutes between two shoppers, and
 * open checkouts. */
export const EVENING_FIRST = { every: 1.4, open: 2 };
/** The evening that the page plays: its wait is close to the average. */
const PLAYED = 3;

export interface Shopper {
  id: number;
  /** When they join a line, start to unload, and leave the checkout. */
  joins: number;
  starts: number;
  leaves: number;
  checkout: number;
  goods: number;
  /** Minutes for unloading, scanning, paying and packing. */
  steps: [number, number, number, number];
}
export interface Evening {
  wait: number;
  most: number;
  busy: number;
  line: Line;
  shoppers: Shopper[];
}

/** Shoppers arrive at random and join the shortest line. */
export function evening(every: number, open: number, seed: number): Evening {
  const draw = random(seed * 7919 + 3);
  const freeAt = Array<number>(open).fill(0);
  const leaving = Array.from({ length: open }, () => [] as number[]);
  const moves: Line = [];
  const shoppers: Shopper[] = [];
  let joins = 0;
  let waited = 0;
  let worked = 0;
  for (let id = 0; ; id++) {
    joins += often(draw, every);
    const goods = 3 + Math.round(Math.min(45, often(draw, 12)));
    const paying = 0.4 + often(draw, 0.3);
    if (joins >= EVENING) break;

    const lengths = leaving.map((l) => l.filter((end) => end > joins).length);
    const checkout = lengths.indexOf(Math.min(...lengths));
    const steps: Shopper["steps"] = [
      0.042 * goods,
      0.045 * goods,
      paying,
      0.035 * goods,
    ];
    const starts = Math.max(joins, freeAt[checkout]);
    const leaves = starts + steps[0] + steps[1] + steps[2] + steps[3];
    freeAt[checkout] = leaves;
    leaving[checkout].push(leaves);
    shoppers.push({ id, joins, starts, leaves, checkout, goods, steps });

    waited += Math.min(starts, EVENING) - joins;
    worked += Math.min(EVENING, leaves) - Math.min(EVENING, starts);
    if (starts > joins) {
      moves.push([joins, 1], [Math.min(starts, EVENING), -1]);
    }
  }
  return {
    wait: shoppers.length > 0 ? waited / shoppers.length : 0,
    busy: worked / EVENING / open,
    ...lineOf(moves),
    shoppers,
  };
}

/** Thirty evenings with the same settings: their averages, and one to watch. */
export function evenings(every: number, open: number) {
  const all = Array.from({ length: EVENINGS }, (_, i) =>
    evening(every, open, i + 1),
  );
  const mean = (of: "wait" | "most" | "busy") =>
    all.reduce((sum, one) => sum + one[of], 0) / EVENINGS;
  return {
    wait: mean("wait"),
    most: mean("most"),
    busy: mean("busy"),
    played: all[PLAYED],
  };
}
export type Evenings = ReturnType<typeof evenings>;

const inWords = (minutes: number) => {
  const whole = Math.round(minutes);
  if (minutes < 0.95) return "under a minute";
  return whole === 1 ? "1 minute" : `${whole} minutes`;
};

/** What one more cashier would change, in words. */
export function verdict(now: Evenings, more: Evenings | null): string {
  if (!more) {
    return now.wait > 2
      ? "All four are open, and the line still grows. Only a fifth checkout would help."
      : "Four cashiers. Hardly a line, and a lot of standing around.";
  }
  const saved = now.wait - more.wait;
  if (saved > 2) {
    return `One more cashier cuts the wait from ${inWords(now.wait)} to ${inWords(more.wait)}. Open it.`;
  }
  return saved > 0.4
    ? `One more cashier saves about ${inWords(saved)} for each shopper. A close call.`
    : "One more cashier would mostly stand around.";
}

/** The three figures above the floor. */
export const figures = (now: Evenings) => ({
  wait: `${now.wait < 9.95 ? now.wait.toFixed(1) : Math.round(now.wait)} min`,
  most: String(Math.round(now.most)),
  busy: `${Math.round(now.busy * 100)}%`,
});

/** The line over the evening as a drawing, 720 wide and 100 high. */
export function chart({ line }: Evening) {
  const top = Math.max(4, ...line.map(([, waiting]) => waiting));
  const mark = top > 40 ? 20 : top > 16 ? 10 : top > 7 ? 5 : 2;
  const y = (waiting: number) => 100 - (waiting / (top * 1.05)) * 98;
  const steps = line.map(
    ([minute, waiting]) =>
      `H${((minute / EVENING) * 720).toFixed(1)}V${y(waiting).toFixed(1)}`,
  );
  return { path: `M0 100${steps.join("")}H720V100Z`, mark, markY: y(mark) };
}
