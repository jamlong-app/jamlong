// What things cost: the amounts of a model, its currencies, and what the engine
// adds up from them.
import {
  type AmountKey,
  changeBase,
  currencyOf,
  type Doc,
  findIn,
  hasCosts,
  placesIn,
  readAmount,
  showAmount,
  showMoney,
  worthOf,
} from "@jamlong/document";
import type { CostKinds, CostReports, RunCosts } from "@jamlong/engine-host";
import type { Costs, ModelDocument } from "@jamlong/schema-types";
import { useEffect, useState } from "react";
import { freeName, newId } from "./commands";
import { focusSetting, reveal } from "./definitions";
import { keyOf, type Run, scenarioOf } from "./runs";
import { editAll, engine, get, prefer, set, useStudio } from "./store";
import { text } from "./strings";

const t = text.costs;

/** The kinds of cost with their colours, in the order of every chart. */
export const costKinds = [
  { key: "work", color: "var(--c1)" },
  { key: "idle", color: "var(--c2)" },
  { key: "orders", color: "var(--c3)" },
  { key: "keep", color: "var(--c4)" },
] as const;
export type CostKind = (typeof costKinds)[number]["key"];

/** An amount of the model, in the currency that totals are shown in. */
export const cash = (model: ModelDocument, value: number) =>
  showMoney(model, value, get().showIn);

/** The same with a plus or a minus. */
export const cashChange = (model: ModelDocument, value: number) =>
  `${value > 0.005 ? "+" : ""}${cash(model, value)}`;

/** Whether anything in the model costs money. */
export const isCosting = ({ model }: Doc) =>
  placesIn(model).some(({ it }) => !("off" in it && it.off) && hasCosts(it));

/* Amounts */

/** Changes the costs of a block or a link, on whatever floor it is. */
export function changeCosts(
  of: string | null,
  id: string,
  key: string,
  recipe: (costs: Costs) => void,
) {
  editAll(({ model }) => {
    const floor = of === null ? model : model.subsystems?.[of];
    const it = floor?.blocks?.[id] ?? floor?.connections?.[id];
    if (!it) return;
    const costs = it.costs ?? {};
    recipe(costs);
    if (!costs.workerHour) delete costs.paid;
    if (Object.keys(costs).length > 0) it.costs = costs;
    else delete it.costs;
  }, `${id}.costs.${key}`);
}

/** Takes over what somebody typed, or returns why it cannot. */
export function setAmount(
  of: string | null,
  id: string,
  key: AmountKey,
  typed: string,
  /** The currency that it had before the field was emptied. */
  before?: string | null,
): string | null {
  const { model } = get().root;
  const { amount, currency, unknown } = readAmount(model, typed);
  if (unknown) {
    const isKnown = Object.values(model.currencies ?? {}).some(({ sign }) =>
      sign?.includes(unknown),
    );
    return isKnown ? t.wrongAmount : t.unknown(unknown);
  }
  changeCosts(of, id, key, (costs) => {
    if (!amount) {
      delete costs[key];
      return;
    }
    const now = currency ?? costs[key]?.currency ?? before;
    const isOwn = now && now !== model.currency && model.currencies?.[now];
    costs[key] = { amount, ...(isOwn && { currency: now }) };
  });
  return null;
}

export const setCurrency = (
  of: string | null,
  id: string,
  key: AmountKey,
  currency: string,
) =>
  changeCosts(of, id, key, (costs) => {
    const amount = costs[key];
    if (!amount) return;
    if (currency === get().root.model.currency) delete amount.currency;
    else amount.currency = currency;
  });

/** What is typed, in a few words. */
export function sayCosts(
  model: ModelDocument,
  costs: Costs | null | undefined,
  kind: string,
): string {
  const say = (key: "workerHour" | "eachOrder" | "orderHour") => {
    const it = costs?.[key];
    if (!it) return [];
    const number = Number(it.amount);
    const currency = currencyOf(model, it.currency);
    const amount = Number.isFinite(number)
      ? showAmount(number, currency)
      : it.amount;
    return [
      key === "eachOrder" ? t.short[key](amount, kind) : t.short[key](amount),
    ];
  };
  const all = [...say("workerHour"), ...say("eachOrder"), ...say("orderHour")];
  return all.join(", ") || t.none;
}

/** What the engine says about one of them. */
export function useProblem(id: string, key: AmountKey): string | null {
  const problems = useStudio((s) => s.problems);
  const own = problems.find(
    ({ element, setting }) =>
      setting === `costs.${key}` &&
      (element === id || element?.endsWith(`/${id}`)),
  );
  return own?.message ?? null;
}

/* Currencies */

/** Adds a currency. The first one is that of the model. */
export function addCurrency(name: string, sign: string, title: string) {
  const { root } = get();
  const id = newId();
  const isFirst = !currencyOf(root.model);
  const all = root.model.currencies ?? {};
  editAll(({ model }) => {
    model.currencies ??= {};
    model.currencies[id] = {
      name: freeName(root, name, all, ""),
      ...(sign && { sign }),
      ...(title && { title }),
    };
    if (isFirst) model.currency = id;
  });
  if (isFirst) prefer({ currency: { name, sign, title } });
  return id;
}

/** The same from the table, to go on with what it is worth. */
export function addAndShow(name: string, sign: string, title: string) {
  const isFirst = !currencyOf(get().root.model);
  const id = addCurrency(name, sign, title);
  reveal(id);
  focusSetting(isFirst || !title ? "name" : "worth");
}

/** Makes this the currency of the model. Nothing costs more or less then. */
export function setBase(id: string) {
  const { model } = get().root;
  const to = model.currencies?.[id];
  if (!to || id === model.currency) return;
  if (model.currency && worthOf(model, id) === null) {
    return set({ notice: t.rateFirst(to.name) });
  }
  editAll(({ model }) => {
    if (!model.currency) {
      model.currency = id;
      if (model.currencies?.[id]) delete model.currencies[id].worth;
    } else changeBase(model as ModelDocument, id);
  });
  const { name, sign = "", title = "" } = to;
  prefer({ currency: { name, sign, title } });
  set({ notice: "" });
}

/** A new model counts in the currency of the last one. */
export function withLastCurrency(doc: Doc): Doc {
  const { currency } = get().preferences;
  if (!currency) return doc;
  const { name, sign, title } = currency;
  const it = { name, ...(sign && { sign }), ...(title && { title }) };
  const model = { ...doc.model, currency: "c1", currencies: { c1: it } };
  return { ...doc, model };
}

/* What a run costs */

const HALF_A_SECOND = 500;

/**
 * What the run cost up to now, with every report. Null before a run, and if
 * nothing costs anything.
 */
export function useCosts(): CostReports | null {
  const [now, setNow] = useState<CostReports | null>(null);
  const isThere = useStudio(({ frame: { status } }) => {
    return status !== "ready" && status !== "failed";
  });
  // No more frames come once it has ended, until it is counted again.
  const isGoing = useStudio(({ frame }) => frame.status === "running");
  const last = useStudio(({ frame }) =>
    frame.status === "running" ? null : frame,
  );
  useEffect(() => {
    if (!isThere) return setNow(null);
    let isOld = false;
    let isBusy = false;
    const ask = async () => {
      if (isBusy) return;
      isBusy = true;
      const it = await engine.costs();
      isBusy = false;
      if (!isOld) setNow(it);
    };
    ask();
    const timer = isGoing ? setInterval(ask, HALF_A_SECOND) : undefined;
    return () => {
      isOld = true;
      clearInterval(timer);
    };
    // A frame says that something changed.
  }, [isThere, isGoing, last]);
  return isThere ? now : null;
}

const nothing = (): CostKinds<number> => ({
  ...{ work: 0, idle: 0, orders: 0, keep: 0, total: 0 },
});

/** One place on a floor, in every copy of that floor. */
export const placeKey = (of: string | null, id: string) => `${of ?? ""}|${id}`;

/** What each place costs. All copies of a subsystem together are one line. */
export function costsByPlace(root: Doc, rows: CostReports["rows"]) {
  const all = new Map<string, CostKinds<number>>();
  for (const row of rows) {
    const { path, id } = findIn(root, row.id);
    const key = placeKey(path.at(-1)?.of ?? null, id);
    const sum = all.get(key) ?? nothing();
    for (const kind of ["work", "idle", "orders", "keep", "total"] as const) {
      sum[kind] += row[kind];
    }
    all.set(key, sum);
  }
  return all;
}

/* Two runs */

export interface Ended {
  run: Run;
  label: string;
  costs: RunCosts;
  total: number;
}

/** Finished runs that cost something, the latest of each scenario first. */
export function endedRuns(): Ended[] {
  const state = get();
  const seen = new Set<string>();
  return state.runs.toReversed().flatMap((run) => {
    const { costs } = run.results;
    const key = keyOf(run.doc);
    if (!costs || run.stopped !== undefined || seen.has(key)) return [];
    seen.add(key);
    const rows = costs.rows.map(({ id, total }) => ({
      ...{ id, total: total.mean ?? 0 },
    }));
    return [
      {
        ...{ run, label: scenarioOf(state, run.doc) },
        costs: { each: costs.each.mean, rows },
        total: costs.total.mean ?? 0,
      },
    ];
  });
}

/** What one unit of the money of one model is worth in that of another. Null if
 * nobody has said so. */
export function worthBetween(from: Doc, to: Doc): number | null {
  const [a, b] = [currencyOf(from.model), currencyOf(to.model)];
  if (!a || !b || a.name === b.name) return 1;
  const same = Object.entries(to.model.currencies ?? {}).find(
    ([, { name }]) => name === a.name,
  );
  return same ? worthOf(to.model, same[0]) : null;
}
