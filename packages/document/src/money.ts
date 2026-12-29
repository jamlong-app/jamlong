// Amounts of money: their currencies, how people write them, and which objects
// have any. What a run costs, the engine says.
import type {
  Amount,
  Block,
  Connection,
  CostSpec,
  Costs,
  Currency,
  ModelDocument,
} from "@jamlong/schema-types";
import linkCosts from "@jamlong/schema-types/link-costs.json" with {
  type: "json",
};
import { type Doc, specOf } from "./document";
import { withoutOrigins } from "./tables";

/** What people can choose from. Every one can be changed later. */
export const CURRENCIES: [name: string, sign: string, title: string][] = [
  ["THB", "฿", "Thai baht"],
  ["USD", "$", "US dollar"],
  ["EUR", "€", "Euro"],
  ["GBP", "£", "British pound"],
  ["JPY", "¥", "Japanese yen"],
  ["CNY", "CN¥", "Chinese yuan"],
  ["SGD", "S$", "Singapore dollar"],
  ["VND", "₫", "Vietnamese dong"],
];

/** The fields of `Costs` with an amount. */
export const amountKeys = [
  ...(["workerHour", "eachOrder", "orderHour", "budget"] as const),
] as const;
export type AmountKey = (typeof amountKeys)[number];

type Money = Pick<ModelDocument, "currency" | "currencies">;

/** The currency with this ID, or that of the model. */
export function currencyOf(
  { currency, currencies = {} }: Money,
  id?: string | null,
): (Currency & { id: string }) | null {
  const key = id && id in currencies ? id : currency;
  const found = key ? currencies[key] : undefined;
  return key && found ? { ...found, id: key } : null;
}

/** What one of it is worth in that of the model. Null if nobody has said so. */
export function worthOf(model: Money, id?: string | null): number | null {
  if (!id || id === model.currency) return 1;
  const worth = model.currencies?.[id]?.worth;
  return worth && worth > 0 ? worth : null;
}

const LETTERS = /^[A-Za-z]+$/;

/** An amount as it is, with the sign of its currency. */
export function showAmount(
  value: number,
  currency: Currency | null,
  /** With all its digits, for a field to type in. */
  isExact = false,
): string {
  const size = Math.abs(value);
  const cents = Math.round(size * 100) / 100;
  const digits = isExact
    ? // Half an amount has cents: 11.30, not 11.3.
      `${size}`.replace(/\.\d$/, "$&0")
    : size >= 100
      ? Math.round(size).toLocaleString("en")
      : cents % 1 === 0
        ? `${cents}`
        : cents.toFixed(2);
  const sign = currency ? currency.sign || currency.name : "";
  const said = !sign
    ? digits
    : LETTERS.test(sign)
      ? `${digits} ${sign}`
      : `${sign}${digits}`;
  return value < 0 && digits !== "0" ? `−${said}` : said;
}

/** An amount in the currency of the model, shown in this one. */
export function showMoney(
  model: Money,
  value: number,
  shownIn?: string | null,
): string {
  const worth = worthOf(model, shownIn);
  return worth === null
    ? showAmount(value, currencyOf(model))
    : showAmount(value / worth, currencyOf(model, shownIn));
}

/**
 * What somebody typed as an amount. A currency before or after it counts, such
 * as `€6` or `6 EUR`. `unknown` is a sign that no currency of the model has.
 */
export function readAmount(
  model: Money,
  typed: string,
): { amount: string; currency?: string; unknown?: string } {
  const amount = typed.trim();
  // The longest sign first, so that CN¥ is not one of ¥.
  const all = Object.entries(model.currencies ?? {}).flatMap(([id, it]) =>
    [it.name, it.sign ?? ""].flatMap((word) => (word ? [{ id, word }] : [])),
  );
  all.sort((a, b) => b.word.length - a.word.length);
  const small = amount.toLowerCase();
  for (const { id, word } of all) {
    const own = word.toLowerCase();
    const after = amount.slice(word.length);
    if (small.startsWith(own) && /^\s*[\d.(]/.test(after)) {
      return { amount: after.trim(), currency: id };
    }
    const before = amount.slice(0, -word.length);
    if (small.endsWith(own) && /[\d)]\s*$/.test(before)) {
      return { amount: before.trim(), currency: id };
    }
  }
  const [, unknown] =
    /^(\p{Sc}|[A-Z]{3}(?=\s*\d))/u.exec(amount) ??
    /(\p{Sc}|(?<=\d\s*)[A-Z]{3})$/u.exec(amount) ??
    [];
  return unknown ? { amount, unknown } : { amount };
}

/** What can cost money at a block or a link, in the order of the form. */
export const costsFor = (it: Block | Connection): CostSpec[] => {
  if (!("settings" in it)) return linkCosts as CostSpec[];
  const { costs } = specOf(it.settings.kind);
  // The workers of a pool are paid there.
  const isShared = it.settings.kind === "service" && it.settings.pool;
  return isShared ? costs.filter(({ key }) => key !== "workerHour") : costs;
};

/** Whether anything is filled in that costs money here. */
export const hasCosts = (it: Block | Connection): boolean =>
  costsFor(it).some(({ key }) => it.costs?.[key]);

/** Every block and link of a model with where it is: null for its main floor. */
export function placesIn(model: ModelDocument) {
  type Place = { of: string | null; id: string; it: Block | Connection };
  const all: Place[] = [];
  const add = (
    of: string | null,
    { blocks = {}, connections = {} }: Partial<ModelDocument>,
  ) => {
    for (const items of [blocks, connections]) {
      for (const [id, it] of Object.entries(items)) all.push({ of, id, it });
    }
  };
  add(null, model);
  for (const [of, it] of Object.entries(model.subsystems ?? {})) add(of, it);
  return all;
}

/** Changes each amount of a model, in place. */
function eachAmount(model: ModelDocument, change: (it: Amount) => void) {
  for (const { it } of placesIn(model)) {
    for (const key of amountKeys) {
      const amount = it.costs?.[key];
      if (amount) change(amount);
    }
  }
}

/**
 * Makes another currency that of the model, in place. All rates turn round and
 * every amount keeps its own currency, so nothing costs more or less. False if
 * nobody has said what it is worth.
 */
export function changeBase(model: ModelDocument, id: string): boolean {
  const old = model.currency;
  const worth = worthOf(model, id);
  if (worth === null || old === id) return false;
  const exact = (value: number) => Number(value.toPrecision(7));
  if (old) {
    eachAmount(model, (it) => {
      it.currency ??= old;
      if (it.currency === id) delete it.currency;
    });
    for (const { measures, target } of Object.values(model.statistics ?? {})) {
      if (measures.kind === "costOfOrder" && target) {
        target.value = exact(target.value / worth);
      }
    }
  }
  model.currency = id;
  for (const [key, it] of Object.entries(model.currencies ?? {})) {
    if (key === id) delete it.worth;
    else if (key === old) it.worth = exact(1 / worth);
    else if (it.worth) it.worth = exact(it.worth / worth);
  }
  return true;
}

/** Whether two models only differ in what things cost and what is measured, so
 * that the same happens in a run of both. */
export function hasSameFlow(a: Doc, b: Doc): boolean {
  if (a.model === b.model) return true;
  return flowOf(a.model) === flowOf(b.model);
}

const flows = new WeakMap<ModelDocument, string>();

function flowOf(model: ModelDocument): string {
  const known = flows.get(model);
  if (known !== undefined) return known;
  const bare = <T extends { costs?: Costs | null }>(
    all: Record<string, T> = {},
  ) =>
    Object.fromEntries(
      Object.entries(all).map(([id, { costs: _, ...it }]) => [id, it]),
    );
  const { currency, currencies, statistics, ...rest } = withoutOrigins(model);
  const flow = JSON.stringify({
    ...rest,
    blocks: bare(model.blocks),
    connections: bare(model.connections),
    subsystems: Object.entries(model.subsystems ?? {}).map(([id, it]) => [
      id,
      { ...it, blocks: bare(it.blocks), connections: bare(it.connections) },
    ]),
  });
  flows.set(model, flow);
  return flow;
}
