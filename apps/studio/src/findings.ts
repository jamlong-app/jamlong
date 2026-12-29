// The reports on costs. Each has one sentence with what it found, a chart and a
// table with the same numbers. The numbers come from the engine.
import {
  currencyOf,
  type Doc,
  periodOf,
  showTime,
  titleOf,
  worthOf,
} from "@jamlong/document";
import type { CostBridge, CostKinds, CostReports } from "@jamlong/engine-host";
import {
  type CostKind,
  cash,
  cashChange,
  costKinds,
  type Ended,
} from "./costs";
import { listed } from "./definitions";
import type { ReportKind } from "./store";
import { text } from "./strings";

const t = text.costs;
const r = t.reports;
const NONE = "–";

/** A bar, one for each line, or a piece of one. Sizes are in percent. */
export interface Bar {
  /** Of the engine. Empty if it stands for no object. */
  id: string;
  name: string;
  all: string;
  pieces: { color: string; wide: number; say: string }[];
  /** Where a budget is. */
  mark?: number;
}
export interface Column {
  id: string;
  name: string;
  /** Where it begins, and how high it is. */
  from: number;
  high: number;
  color: string;
  value: string;
  say: string;
}
export type Chart =
  | { is: "bars"; bars: Bar[] }
  | {
      is: "columns";
      columns: Column[];
      /** A line over them, and what it says at each. */
      line?: { at: number; say: string }[];
    }
  | {
      is: "areas";
      areas: { color: string; path: string }[];
      high: string;
      highAt: number;
      ticks: { at: number; say: string }[];
    };

/** An amount, words, or an amount that is above or below another. */
export type Cell = number | string | { change: number } | { budget: string };

export interface Report {
  keys: { name: string; color: string; is?: "line" | "mark" }[];
  finding: string;
  chart: Chart | null;
  heads: string[];
  /** The ID of an object, or nothing, and then the cells. */
  rows: { id: string; cells: Cell[] }[];
  /** Whether the last line sums up all others. */
  hasTotal: boolean;
}

const MOST_BARS = 8;
/** The largest ones by themselves and the rest together, so that a chart stays
 * readable. */
const folded = <T>(all: T[], rest: (others: T[]) => T): T[] =>
  all.length <= MOST_BARS
    ? all
    : [...all.slice(0, MOST_BARS - 1), rest(all.slice(MOST_BARS - 1))];

const percent = (share: number) => `${Math.round(share * 100)}%`;
const shareOf = (part: number, all: number) =>
  all > 0 ? percent(part / all) : NONE;
const hours = (value: number) =>
  r.capacity.hours(
    value < 10 ? value.toFixed(1) : `${Math.round(value).toLocaleString("en")}`,
  );
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
const LITTLE = 1e-9;
/** For a scale, so that nothing is divided by nothing. */
const largest = (all: number[]) => Math.max(LITTLE, ...all);

interface About {
  root: Doc;
  /** When it is, in seconds since the start. */
  time: number;
  isAtEnd: boolean;
}

/** One of the reports on a single run. */
export function reportOn(
  kind: Exclude<ReportKind, "bridge">,
  costs: CostReports,
  about: About,
): Report {
  return makers[kind](costs, about);
}

type Maker = (costs: CostReports, about: About) => Report;

/** The kinds of cost that there are any of. */
const kindsIn = (all: CostKinds<number>) =>
  costKinds.filter(({ key }) => all[key] > LITTLE);
const keysOf = (kinds: readonly { key: CostKind; color: string }[]) =>
  kinds.map(({ key, color }) => ({ name: t.kinds[key], color }));

/** One bar in the colours of the kinds of cost. */
export function piecesOf(
  { model }: Doc,
  row: CostKinds<number>,
  top: number,
): Bar["pieces"] {
  return costKinds
    .filter(({ key }) => row[key] > 0)
    .map(({ key, color }) => ({
      ...{ color, wide: (row[key] / top) * 100 },
      say: `${t.kinds[key].toLowerCase()} ${cash(model, row[key])}`,
    }));
}

/** A bar for each object that costs something, the dearest first. */
export function barsOf(root: Doc, rows: CostReports["rows"]): Bar[] {
  const costly = rows
    .filter(({ total }) => total > LITTLE)
    .toSorted((a, b) => b.total - a.total);
  const top = largest(costly.map(({ total }) => total));
  return costly.map((row) => ({
    ...{ id: row.id, name: titleOf(root, row.id) },
    all: cash(root.model, row.total),
    pieces: piecesOf(root, row, top),
  }));
}

const makers: Record<Exclude<ReportKind, "bridge">, Maker> = {
  parts: ({ all, rows }, { root }) => {
    const kinds = kindsIn(all);
    const [big] = kinds.toSorted((a, b) => all[b.key] - all[a.key]);
    const bars = barsOf(root, rows);
    const line = (it: CostKinds<number>): Cell[] => [
      ...kinds.map(({ key }) => it[key]),
      ...[it.total, shareOf(it.total, all.total)],
    ];
    const costly = bars.flatMap(({ id, name }) => {
      const row = rows.find((it) => it.id === id);
      return row ? [{ id, cells: [name, ...line(row)] }] : [];
    });
    return {
      keys: keysOf(kinds),
      finding: big
        ? r.parts.finds(
            r.parts.kinds[big.key],
            shareOf(all[big.key], all.total),
            cash(root.model, all.total),
          )
        : "",
      chart: { is: "bars", bars },
      heads: [
        t.columns.object,
        ...kinds.map(({ key }) => t.kinds[key]),
        ...[t.columns.cost, r.share],
      ],
      rows: [...costly, { id: "", cells: [t.wholeModel, ...line(all)] }],
      hasTotal: true,
    };
  },

  pareto: ({ pareto, all }, { root }) => {
    const { few } = pareto;
    const list = pareto.rows.map((it) => ({
      ...it,
      name: titleOf(root, it.id),
    }));
    const shown = folded(list, (others) => ({
      ...{ id: "", name: r.others(others.length), together: 1 },
      cost: sum(others.map(({ cost }) => cost)),
      share: sum(others.map(({ share }) => share)),
    }));
    const names = list.slice(0, few).map(({ name }) => name);
    const together = percent(list[few - 1]?.together ?? 0);
    const isAll = list.length > 1 && few === list.length;
    return {
      keys: [
        { name: r.pareto.shareKey, color: "var(--c3)" },
        { name: r.pareto.lineKey, color: "var(--ink)", is: "line" },
      ],
      finding: isAll
        ? r.pareto.noGroup(few)
        : r.pareto.finds(few, list.length, together, listed(names)),
      chart: {
        is: "columns",
        columns: shown.map(({ id, name, cost, share, together }) => ({
          ...{ id, name, from: 0, high: share * 100, color: "var(--c3)" },
          value: percent(share),
          say: r.saying(
            name,
            r.pareto.point(cash(root.model, cost), percent(together)),
          ),
        })),
        line: shown.map(({ together }, i) => ({
          at: together * 100,
          // The first one is as high as its column, which says it already.
          say: i > 0 ? percent(together) : "",
        })),
      },
      heads: [t.columns.object, t.columns.cost, r.share, r.together],
      rows: list.map(({ id, name, cost, together }) => ({
        ...{ id },
        cells: [name, cost, shareOf(cost, all.total), percent(together)],
      })),
      hasTotal: false,
    };
  },

  serve: ({ serve, rows }, { root }) => {
    const { model } = root;
    const isPlain = Object.keys(model.entityTypes ?? {}).length === 0;
    const all = serve.map((it) => ({
      ...it,
      name: it.id
        ? titleOf(root, it.id)
        : isPlain
          ? r.serve.allOrders
          : r.serve.noType,
    }));
    const [most, ...others] = all.toSorted((a, b) => b.total - a.total);
    const least = others.at(-1);
    const top = largest(all.map(({ total }) => total));
    const say = (value: number) => cash(model, value);
    const steps = rows.filter(({ id }) =>
      serve.some(({ at }) => at.some((it) => it.id === id && it.cost > 0)),
    );
    return {
      keys: keysOf(
        costKinds.filter(({ key }) => all.some((it) => it[key] > LITTLE)),
      ),
      finding: !most
        ? r.serve.none
        : least
          ? r.serve.finds(
              ...([most.name, say(most.total)] as const),
              ...([least.name, say(least.total)] as const),
            )
          : r.serve.findsOne(say(most.total)),
      chart: {
        is: "bars",
        bars: all
          .toSorted((a, b) => b.total - a.total)
          .map((it) => ({
            ...{ id: "", name: it.name, all: say(it.total) },
            pieces: piecesOf(root, it, top),
          })),
      },
      heads: [r.serve.column, ...all.map(({ name }) => name)],
      rows: most
        ? [
            ...steps.map(({ id }) => ({
              id,
              cells: [
                titleOf(root, id),
                ...all.map(
                  ({ at }) => at.find((it) => it.id === id)?.cost ?? 0,
                ),
              ],
            })),
            { id: "", cells: [r.serve.idle, ...all.map(({ idle }) => idle)] },
            { id: "", cells: [r.serve.one, ...all.map(({ total }) => total)] },
          ]
        : [],
      hasTotal: true,
    };
  },

  capacity: ({ capacity }, { root }) => {
    const { all, idleShare } = capacity;
    const list = capacity.rows.filter(({ paid }) => paid > LITTLE);
    const say = (value: number) => cash(root.model, value);
    const line = (it: typeof all): Cell[] => [
      ...[hours(it.paid), hours(it.worked), percent(it.share)],
      ...[it.work, it.idle],
    ];
    const [first] = list;
    return {
      keys: keysOf(costKinds.slice(0, 2)),
      finding: first
        ? r.capacity.finds(
            ...([percent(idleShare), say(all.idle)] as const),
            all.idle > 0 ? titleOf(root, first.id) : null,
          )
        : r.capacity.none,
      chart: {
        is: "bars",
        bars: list.map(({ id, paid, worked, share, work, idle }) => ({
          ...{ id, name: titleOf(root, id) },
          all: r.capacity.isUsed(percent(share)),
          pieces: [
            {
              ...{ color: "var(--c1)", wide: share * 100 },
              say: `${t.kinds.work.toLowerCase()} ${hours(worked)}, ${say(work)}`,
            },
            {
              ...{ color: "var(--c2)", wide: 100 - share * 100 },
              say: `${t.kinds.idle.toLowerCase()} ${hours(paid - worked)}, ${say(idle)}`,
            },
          ].filter(({ wide }) => wide > 0),
        })),
      },
      heads: [
        ...[t.columns.object, r.capacity.paid, r.capacity.worked],
        ...[r.capacity.used, r.capacity.workCost, r.capacity.idleCost],
      ],
      rows: first
        ? [
            ...list.map((it) => ({
              id: it.id,
              cells: [titleOf(root, it.id), ...line(it)],
            })),
            { id: "", cells: [t.wholeModel, ...line(all)] },
          ]
        : [],
      hasTotal: true,
    };
  },

  growth: ({ growth, all }, { root }) => {
    const { model } = root;
    const period = periodOf(model.run);
    const isDaily = period.length > 2 * DAY;
    const kinds = kindsIn(all);
    const steps = growth.slice(1).flatMap((now, i) => {
      const before = growth[i];
      return before ? [{ before, now, cost: now.total - before.total }] : [];
    });
    const [big] = steps.toSorted((a, b) => b.cost - a.cost);
    const clock = (time: number) =>
      showTime({ ...period, days: 1 }, time, false);
    const dayOf = (time: number) => Math.round(time / DAY) + 1;
    const top = largest([all.total]) * 1.05;
    const x = (time: number) => ((time / period.length) * 100).toFixed(2);
    const y = (cost: number) => (100 - (cost / top) * 100).toFixed(2);
    let low = growth.map(() => 0);
    const areas = kinds.map(({ key, color }) => {
      const from = low;
      low = growth.map((it, i) => (from[i] ?? 0) + it[key]);
      const line = (costs: number[]) =>
        growth.map(({ time }, i) => `${x(time)} ${y(costs[i] ?? 0)}`);
      const path = [...line(low), ...line(from).reverse()].join("L");
      return { color, path: `M${path}Z` };
    });
    const step = isDaily ? DAY : HOUR;
    const count = Math.floor(period.length / step + LITTLE);
    const every = Math.max(1, Math.ceil((count + 1) / 9));
    const ticks = Array.from(
      { length: Math.floor(count / every) + 1 },
      (_, i) => i * every * step,
    ).filter((time) => !isDaily || time < period.length);
    return {
      keys: keysOf(kinds),
      finding: !big
        ? ""
        : isDaily
          ? r.growth.findsDay(dayOf(big.before.time), cash(model, big.cost))
          : r.growth.finds(
              ...([clock(big.before.time), clock(big.now.time)] as const),
              cash(model, big.cost),
            ),
      chart: {
        ...{ is: "areas", areas, high: cash(model, all.total) },
        highAt: 100 / 1.05,
        ticks: ticks.map((time) => ({
          at: (time / period.length) * 100,
          say: isDaily ? `${dayOf(time)}` : clock(time),
        })),
      },
      heads: [
        isDaily ? r.growth.day : r.growth.time,
        ...kinds.map(({ key }) => t.kinds[key]),
        ...[r.growth.cost, r.growth.together],
      ],
      rows: steps.map(({ before, now, cost }) => ({
        id: "",
        cells: [
          isDaily
            ? r.growth.onDay(dayOf(before.time))
            : r.growth.between(clock(before.time), clock(now.time)),
          ...kinds.map(({ key }) => now[key] - before[key]),
          ...[cost, now.total],
        ],
      })),
      hasTotal: false,
    };
  },

  budget: ({ budget, rows }, { root, isAtEnd }) => {
    const { model } = root;
    const say = (value: number) => cash(model, value);
    const known = budget?.rows ?? [];
    const all = budget?.all;
    const top = largest(known.flatMap((it) => [it.budget, it.cost]));
    const inPercent = ({ share }: { share: number | null }) =>
      share === null
        ? NONE
        : `${share < 0 ? "−" : "+"}${Math.abs(Math.round(share * 100))}%`;
    return {
      keys: all
        ? [
            { name: r.budget.became, color: "var(--c3)" },
            { name: r.budget.budget, color: "var(--ink)", is: "mark" },
          ]
        : [],
      finding: !all
        ? r.budget.none
        : Math.abs(all.difference) < 0.005
          ? r.budget.exact
          : r.budget.finds(
              ...([say(Math.abs(all.difference)), all.difference > 0] as const),
              !isAtEnd,
              known.length < rows.length ? known.length : 0,
            ),
      chart: {
        is: "bars",
        bars: known.map((it) => ({
          ...{ id: it.id, name: titleOf(root, it.id), all: say(it.cost) },
          pieces: [
            {
              ...{ color: "var(--c3)", wide: (it.cost / top) * 100 },
              say: r.budget.of(say(it.cost), say(it.budget)),
            },
          ],
          mark: (it.budget / top) * 100,
        })),
      },
      heads: [
        ...[t.columns.object, r.budget.budget, t.columns.cost],
        ...[r.budget.difference, r.budget.percent],
      ],
      rows: [
        ...rows.map(({ id, total }) => {
          const it = known.find((row) => row.id === id);
          return {
            id,
            cells: [
              ...[titleOf(root, id), { budget: id }, total],
              it ? { change: it.difference } : NONE,
              it ? inPercent(it) : NONE,
            ],
          };
        }),
        ...(all
          ? [
              {
                id: "",
                cells: [
                  ...[r.budget.all, all.budget, all.cost],
                  ...[{ change: all.difference }, inPercent(all)],
                ],
              },
            ]
          : []),
      ],
      hasTotal: all !== undefined,
    };
  },
};

const HOUR = 3600;
const DAY = 24 * HOUR;

/** Two runs: what each object adds or saves, from the total of one to the total
 * of the other. Amounts are in the money of the second. */
export function bridgeOn(
  before: Ended,
  after: Ended,
  bridge: CostBridge,
): Report {
  const { doc } = after.run;
  const { model } = doc;
  const name = (id: string) =>
    titleOf(doc, id) || titleOf(before.run.doc, id) || id;
  const moved = bridge.rows
    .filter(({ change }) => Math.abs(change) > 0.005)
    .map((it) => ({ ...it, name: name(it.id) }));
  const shown = folded(moved, (others) => ({
    ...{ id: "", name: r.others(others.length), before: 0, after: 0 },
    change: sum(others.map(({ change }) => change)),
  }));
  let at = bridge.before;
  const steps = shown.map((it) => {
    const from = at;
    at += it.change;
    return { ...it, low: Math.min(from, at), high: Math.max(from, at) };
  });
  const top =
    largest([bridge.before, bridge.after, ...steps.map(({ high }) => high)]) *
    1.02;
  const total = (label: string, value: number): Column => ({
    ...{ id: "", name: label, from: 0, high: (value / top) * 100 },
    ...{ color: "var(--c3)", value: cash(model, value) },
    say: r.saying(label, cash(model, value)),
  });
  const { eachBefore, eachAfter } = bridge;
  const difference = bridge.after - bridge.before;
  const each =
    eachBefore === null || eachAfter === null ? null : eachAfter - eachBefore;
  return {
    keys: [
      { name: r.bridge.total, color: "var(--c3)" },
      { name: r.bridge.dearer, color: "var(--c2)" },
      { name: r.bridge.cheaper, color: "var(--c1)" },
    ],
    finding: r.bridge.finds(
      after.label,
      cash(model, Math.abs(difference)),
      difference >= 0,
      before.label,
      each === null
        ? null
        : { by: cash(model, Math.abs(each)), isMore: each >= 0 },
    ),
    chart: {
      is: "columns",
      columns: [
        total(before.label, bridge.before),
        ...steps.map(({ id, name, low, high, change }) => ({
          ...{ id, name, from: (low / top) * 100 },
          high: ((high - low) / top) * 100,
          color: change > 0 ? "var(--c2)" : "var(--c1)",
          value: cashChange(model, change),
          say: r.saying(name, cashChange(model, change)),
        })),
        total(after.label, bridge.after),
      ],
    },
    heads: [t.columns.object, before.label, after.label, r.change],
    rows: [
      ...bridge.rows.map((it) => ({
        id: it.id,
        cells: [name(it.id), it.before, it.after, { change: it.change }],
      })),
      {
        id: "",
        cells: [
          ...[t.wholeModel, bridge.before, bridge.after],
          { change: difference },
        ],
      },
      {
        id: "",
        cells: [
          ...[r.bridge.one, eachBefore ?? NONE, eachAfter ?? NONE],
          each === null ? NONE : { change: each },
        ],
      },
    ],
    hasTotal: true,
  };
}

/** The table for a spreadsheet: plain numbers in the currency that is shown. */
export function tableOf(
  { model }: Doc,
  showIn: string | null,
  report: Report,
  budgetOf: (id: string) => number | null,
): (string | number | null)[][] {
  const worth = worthOf(model, showIn) ?? 1;
  const currency = currencyOf(model, worthOf(model, showIn) ? showIn : null);
  const amount = (value: number) => Math.round((value / worth) * 100) / 100;
  const cell = (it: Cell) => {
    if (typeof it === "string") return it;
    if (typeof it === "number") return amount(it);
    if ("change" in it) return amount(it.change);
    const budget = budgetOf(it.budget);
    return budget === null ? null : amount(budget);
  };
  return [
    report.heads,
    ...report.rows.map(({ cells }) => cells.map(cell)),
    ...(currency ? [[r.amountsIn(currency.name)]] : []),
  ];
}
