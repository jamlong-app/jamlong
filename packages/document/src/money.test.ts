import type { Block } from "@jamlong/schema-types";
import { describe, expect, it } from "vitest";
import { type Doc, emptyDoc } from "./document";
import { followNames } from "./logic";
import {
  changeBase,
  costsFor,
  hasSameFlow,
  readAmount,
  showAmount,
  showMoney,
} from "./money";
import { usersOf } from "./uses";

/** Euro is the currency, and one dollar is worth half a euro. */
const model = (): Doc["model"] => ({
  ...structuredClone(emptyDoc().model),
  currency: "eur",
  currencies: {
    eur: { name: "EUR", sign: "€" },
    usd: { name: "USD", sign: "$", worth: 0.5 },
    cny: { name: "CNY", sign: "CN¥", worth: 0.125 },
    jpy: { name: "JPY", sign: "¥" },
  },
  parameters: { p1: { name: "wage", value: { value: 12, unit: "" } } },
  blocks: {
    desk: {
      name: "Desk",
      settings: { kind: "service", time: "1 min" },
      costs: {
        workerHour: { amount: "wage * 1.5" },
        eachOrder: { amount: "3", currency: "usd" },
      },
    },
  } as Record<string, Block>,
  statistics: {
    s1: {
      name: "Each",
      measures: { kind: "costOfOrder" },
      target: { value: 10, unit: "" },
    },
  },
});

describe("amounts", () => {
  it("shows amounts as people write them", () => {
    const usd = { name: "USD", sign: "$" };
    const all = [12, 12.5, 0.004, 1234.5, -3, 99.999].map((value) =>
      showAmount(value, usd),
    );
    expect(all).toEqual(["$12", "$12.50", "$0", "$1,235", "−$3", "$100"]);
    expect(showAmount(80, { name: "THB" })).toBe("80 THB");
    expect(showAmount(0.25, null)).toBe("0.25");
  });

  it("shows them in another currency", () => {
    expect(showMoney(model(), 121)).toBe("€121");
    expect(showMoney(model(), 121, "usd")).toBe("$242");
    // Nobody has said what a yen is worth.
    expect(showMoney(model(), 121, "jpy")).toBe("€121");
  });

  it("reads a currency that is typed with an amount", () => {
    const read = (typed: string) => readAmount(model(), typed);
    expect(read("12.50")).toEqual({ amount: "12.50" });
    for (const typed of ["$6", "6 USD", "usd 6", "6$"]) {
      expect(read(typed)).toEqual({ amount: "6", currency: "usd" });
    }
    expect(read("CN¥8")).toEqual({ amount: "8", currency: "cny" });
    expect(read("$(wage + 1)")).toEqual({
      ...{ amount: "(wage + 1)", currency: "usd" },
    });
    expect(read("£6")).toEqual({ amount: "£6", unknown: "£" });
    expect(read("6 GBP")).toEqual({ amount: "6 GBP", unknown: "GBP" });
    expect(read("wage * 2")).toEqual({ amount: "wage * 2" });
    expect(read("wage * 2")).toEqual({ amount: "wage * 2" });
  });
});

describe("currencies", () => {
  it("another one for the model turns the rates round", () => {
    const next = model();
    expect(changeBase(next, "usd")).toBe(true);
    expect(next.currency).toBe("usd");
    const { eur, usd, cny, jpy } = next.currencies ?? {};
    expect([eur?.worth, usd?.worth, cny?.worth, jpy?.worth]).toEqual([
      ...[2, undefined, 0.25, undefined],
    ]);
    // Every amount is still in the currency that it was in.
    expect(next.blocks.desk?.costs).toEqual({
      workerHour: { amount: "wage * 1.5", currency: "eur" },
      eachOrder: { amount: "3" },
    });
    expect(next.statistics?.s1?.target?.value).toBe(20);
  });

  it("one without a rate cannot be that of the model", () => {
    const next = model();
    expect(changeBase(next, "jpy")).toBe(false);
    expect(next).toEqual(model());
  });
});

describe("costs", () => {
  const doc = () => ({ ...emptyDoc(), model: model() });

  it("knows who uses a currency or an input", () => {
    expect(usersOf(doc(), "usd")).toEqual([{ id: "desk", of: null }]);
    expect(usersOf(doc(), "p1")).toEqual([{ id: "desk", of: null }]);
    expect(usersOf(doc(), "cny")).toEqual([]);
  });

  it("follows the new name of an input", () => {
    const before = model();
    const parameters = {
      p1: { name: "pay", value: { value: 12, unit: "" as const } },
    };
    const next = followNames(before, { ...before, parameters });
    expect(next?.blocks.desk?.costs?.workerHour?.amount).toBe("pay * 1.5");
  });

  it("does not change what happens in a run", () => {
    const [a, b] = [doc(), doc()];
    delete b.model.blocks.desk?.costs;
    delete b.model.statistics;
    b.model.currency = "usd";
    expect(hasSameFlow(a, b)).toBe(true);
    const c = doc();
    c.model.blocks.desk = {
      ...{ name: "Desk", settings: { kind: "service", time: "2 min" } },
    } as Block;
    expect(hasSameFlow(a, c)).toBe(false);
  });

  it("the workers of a pool are paid there", () => {
    const keys = (settings: object) =>
      costsFor({ name: "", settings } as never).map(({ key }) => key);
    expect(keys({ kind: "service" })).toContain("workerHour");
    expect(keys({ kind: "service", pool: "p" })).not.toContain("workerHour");
    expect(keys({ kind: "sink" })).toEqual(["eachOrder"]);
  });
});
