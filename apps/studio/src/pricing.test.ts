import { starterDoc } from "@jamlong/document";
import type { CostReports, Frame } from "@jamlong/engine-host";
import type { Block } from "@jamlong/schema-types";
import { beforeEach, expect, test, vi } from "vitest";
import { openDoc } from "./commands";
import { bridgeOn, reportOn, tableOf } from "./findings";
import { addCurrency, setAmount, setBase, setCurrency } from "./pricing";
import { begin, changes, record } from "./runs";
import { editAll, get, set } from "./store";

vi.stubGlobal("requestAnimationFrame", () => 0);

const packing = () => get().root.model.blocks.packing as Block;
const currency = (name: string) =>
  Object.entries(get().root.model.currencies ?? {}).find(
    ([, it]) => it.name === name,
  )?.[0] ?? "";

const changeRate = (name: string, worth: number) =>
  editAll(({ model }) => {
    const it = model.currencies?.[currency(name)];
    if (it) it.worth = worth;
  });

beforeEach(() => {
  openDoc(starterDoc());
  set({ runs: [], scenarios: {} });
});

test("an amount can be typed with its currency", () => {
  addCurrency("EUR", "€", "Euro");
  addCurrency("USD", "$", "US dollar");
  expect(setAmount(null, "packing", "eachOrder", "$1.50")).toBeNull();
  expect(packing().costs?.eachOrder).toEqual({
    ...{ amount: "1.50", currency: currency("USD") },
  });
  // It keeps the currency that it has.
  setAmount(null, "packing", "eachOrder", "2");
  expect(packing().costs?.eachOrder?.currency).toBe(currency("USD"));
  // That of the model needs no name.
  setCurrency(null, "packing", "eachOrder", currency("EUR"));
  expect(packing().costs?.eachOrder).toEqual({ amount: "2" });
  // One that is not there is refused, and nothing changes.
  for (const typed of ["£3", "3 GBP"]) {
    expect(setAmount(null, "packing", "eachOrder", typed)).toMatch(
      /^There is no currency (£|GBP) yet/,
    );
  }
  expect(packing().costs?.eachOrder).toEqual({ amount: "2" });
  setAmount(null, "packing", "eachOrder", "");
  expect(packing().costs?.eachOrder).toBeUndefined();
});

test("another currency for the model changes no amount", () => {
  addCurrency("EUR", "€", "Euro");
  addCurrency("USD", "$", "US dollar");
  setAmount(null, "packing", "workerHour", "18");
  setAmount(null, "packing", "eachOrder", "2 USD");
  const [eur, usd] = [currency("EUR"), currency("USD")];
  changeRate("USD", 0.8);
  setBase(usd);
  const { model } = get().root;
  expect(model.currency).toBe(usd);
  expect(model.currencies?.[eur]?.worth).toBe(1.25);
  expect(model.currencies?.[usd]?.worth).toBeUndefined();
  expect(packing().costs?.workerHour).toEqual({ amount: "18", currency: eur });
  expect(packing().costs?.eachOrder).toEqual({ amount: "2" });
});

const results = {
  ...{ created: { mean: 1 }, left: { mean: 1 }, timeInSystem: { mean: 1 } },
} as unknown as Frame["results"];
const frame = (status: Frame["status"], time = 60) =>
  ({ status, time, results, run: get().current?.id }) as Frame;

test("a run is counted again when only its costs change", () => {
  begin();
  record(frame("finished"));
  const [first] = get().runs;
  setAmount(null, "packing", "workerHour", "18");
  // What `load` does for an edit that changes nothing else.
  const { current, root } = get();
  if (!current) throw new Error("a run is there");
  set({ current: { ...current, doc: root } });
  record(frame("finished"));
  expect(get().runs).toHaveLength(1);
  expect(get().runs[0]?.id).toBe(first?.id);
  expect(get().runs[0]?.doc).toBe(get().root);
  expect(Object.values(get().scenarios)).toEqual(["Scenario 1"]);
});

test("says that costs, rates and the currency changed", () => {
  const was = get().root;
  addCurrency("EUR", "€", "Euro");
  addCurrency("USD", "$", "US dollar");
  setAmount(null, "packing", "workerHour", "18");
  setAmount(null, "packing", "eachOrder", "2 USD");
  changeRate("USD", 0.8);
  const priced = get().root;
  expect(changes(was, priced)).toEqual([
    ...["Added EUR", "Added USD", "Changed the currency to EUR"],
    "Changed the costs of Packing",
  ]);
  setBase(currency("USD"));
  expect(changes(priced, get().root)).toEqual(["Changed the currency to USD"]);
});

/* Reports, by hand: a packer for two hours at 10, of which half was idle, and
 * three orders at 2 each, of which two were finished. */
const none = { work: 0, idle: 0, orders: 0, keep: 0 };
const all = { work: 10, idle: 10, orders: 6, keep: 0, total: 26 };
const costs = {
  ...{ all, finished: 2, each: 13 },
  rows: [
    { id: "packing", ...none, work: 10, idle: 10, total: 20 },
    { id: "shipped", ...none, orders: 6, total: 6 },
  ],
} as unknown as CostReports;

test("the breakdown says where the money goes", () => {
  addCurrency("EUR", "€", "Euro");
  addCurrency("USD", "$", "US dollar");
  changeRate("USD", 0.8);
  const { root } = get();
  const it = reportOn("parts", costs, { root, time: 7200, isAtEnd: true });
  expect(it.finding).toBe("The largest part is time at work: 38% of €26.");
  if (it.chart?.is !== "bars") throw new Error("it has bars");
  // The dearest one fills the width, half and half.
  expect(it.chart.bars[0]?.pieces.map(({ wide }) => wide)).toEqual([50, 50]);
  expect(it.chart.bars.map(({ all }) => all)).toEqual(["€20", "€6"]);
  // The table has the same, here in dollars.
  const usd = currency("USD");
  const table = tableOf(root, usd, it, () => null);
  expect(table.slice(1)).toEqual([
    ["Packing", 12.5, 12.5, 0, 25, "77%"],
    ["Shipped", 0, 0, 7.5, 7.5, "23%"],
    ["Whole model", 12.5, 12.5, 7.5, 32.5, "100%"],
    ["Amounts in USD"],
  ]);
});

test("a bridge goes from one run to the next", () => {
  addCurrency("EUR", "€", "Euro");
  const doc = get().root;
  const ended = (label: string) => ({ label, run: { doc } }) as never;
  const it = bridgeOn(ended("One"), ended("Two"), {
    rows: [
      { id: "packing", before: 20, after: 8, change: -12 },
      { id: "shipped", before: 6, after: 8, change: 2 },
    ],
    ...{ before: 26, after: 16, eachBefore: 13, eachAfter: 8 },
  });
  expect(it.finding).toBe(
    "Two costs €10 less than One, and €5 less for each finished order.",
  );
  if (it.chart?.is !== "columns") throw new Error("it has columns");
  const columns = it.chart.columns;
  expect(columns.map(({ name, value }) => [name, value])).toEqual([
    ...[
      ["One", "€26"],
      ["Packing", "−€12"],
      ["Shipped", "+€2"],
    ],
    ["Two", "€16"],
  ]);
  // Each one begins where the one before it ends.
  const [, packed, shipped, last] = columns;
  expect(shipped?.from).toBeCloseTo(packed?.from ?? 0);
  expect((shipped?.from ?? 0) + (shipped?.high ?? 0)).toBeCloseTo(
    last?.high ?? 0,
  );
});
