// What a run measures under names of its own: how to choose it, and the numbers
// up to now.
import {
  allSteps,
  currencyOf,
  type Doc,
  examples,
  findIn,
  hasCosts,
  logicOf,
  parseQuantity,
  readAmount,
  round,
  showAmount,
  showDuration,
  showQuantity,
  specOf,
  stepsOf,
  titleOf,
  viewOf,
  worthOf,
} from "@jamlong/document";
import type {
  Kpi,
  Measured,
  StatisticResults,
  TallyResults,
} from "@jamlong/engine-host";
import type {
  Measures,
  ModelDocument,
  Settings,
  Statistic,
} from "@jamlong/schema-types";
import { useEffect, useState } from "react";
import { shownRun } from "./BottomPanel";
import { cash } from "./costs";
import { SidePanel } from "./DefinitionDetails";
import { ChoiceField, Section, TextField } from "./DetailsPanel";
import { change, goToUser } from "./definitions";
import { placesFor } from "./groups";
import { recordsTime } from "./logic";
import { TextCell, Words } from "./PageTable";
import { engine, get, set, useStudio } from "./store";
import { text } from "./strings";

const t = text.statistics;

type MeasureKind = Measures["kind"];

const waits = [
  ...["queue", "service", "delay", "assemble"],
  ...["select", "hold", "gate", "batch"],
];
const works = ["service", "delay", "assemble"];
// As in `sim-compiler`, see `statistics.rs`.
const places: Partial<Record<MeasureKind, (it: Settings) => boolean>> = {
  timeBetween: ({ kind }) =>
    ![
      ...["resourcePool", "fleet", "storage", "downtime", "subsystem"],
    ].includes(kind),
  timeWaiting: ({ kind }) => waits.includes(kind),
  timeAtWork: ({ kind }) => works.includes(kind),
  ordersThere: ({ kind }) => kind === "source" || waits.includes(kind),
  workersBusy: (it) =>
    it.kind === "resourcePool" || (it.kind === "service" && !it.pool),
  cost: ({ kind }) => specOf(kind).costs.length > 0,
};

/** Where a kind can look, with the links that cost something. */
const placesOf = (root: Doc, kind: MeasureKind): [string, string][] => {
  const links = Object.entries(root.model.connections).filter(
    ([, it]) => kind === "cost" && hasCosts(it),
  );
  return [
    ...placesFor(root.model, places[kind] ?? (() => false)),
    ...links.map(([id]): [string, string] => [id, titleOf(root, id)]),
  ];
};

const isTime = ({ kind }: Measures) => kind.startsWith("time");
/** Whether it can look at the orders of one type. */
const hasType = ({ kind }: Measures) =>
  !["workersBusy", ...ones].includes(kind);
/** These give one number, not one for each order. */
const ones: string[] = ["formula", "cost"];
const hasTarget = (it: Measures) => isTime(it) || it.kind === "costOfOrder";

/* What logic counts */

const TALLY = "tally:";
export const isTally = (id: string) => id.startsWith(TALLY);
const tallyId = (block: string, name: string) => `${TALLY}${block}:${name}`;

interface Counted {
  id: string;
  /** The object or the type that counts, with those around it. */
  block: string;
  name: string;
}

/** The names that steps count under, and those that only the run knows. */
export function countedIn(doc: Doc, measured: Measured | null): Counted[] {
  const found = new Map<string, Counted>();
  const add = (block: string, name: string) =>
    found.set(tallyId(block, name), { id: tallyId(block, name), block, name });
  const look = (block: string, logic: Parameters<typeof stepsOf>[0]) => {
    for (const step of allSteps(stepsOf(logic))) {
      if (step.do === "count" || step.do === "record") add(block, step.name);
    }
  };
  for (const [id, { logic }] of Object.entries(doc.model.blocks)) {
    look(id, logic);
  }
  for (const [id, { states }] of Object.entries(doc.model.entityTypes ?? {})) {
    for (const state of Object.values(states ?? {})) {
      for (const { logic } of logicOf(state)) look(id, logic);
    }
  }
  for (const { block, name } of measured?.tallies ?? []) add(block, name);
  return [...found.values()];
}

/* The numbers */

const HALF_A_SECOND = 500;

/** What the run measured up to now, or what the one on show did. */
export function useMeasured(): Measured | null {
  const [now, setNow] = useState<Measured | null>(null);
  // It depends on all of the state that `shownRun` reads.
  const { frame } = useStudio();
  const isGoing = frame.status === "running" || frame.status === "paused";
  useEffect(() => {
    if (!isGoing) return setNow(null);
    let isOld = false;
    let isBusy = false;
    let last = -1;
    const ask = async () => {
      const { time } = get().frame;
      if (isBusy || time === last) return;
      isBusy = true;
      last = time;
      const it = await engine.statistics();
      isBusy = false;
      if (it && !isOld) setNow(it);
    };
    ask();
    const timer = setInterval(ask, HALF_A_SECOND);
    return () => {
      isOld = true;
      clearInterval(timer);
    };
  }, [isGoing]);
  return isGoing ? now : (shownRun()?.results ?? null);
}

const NONE = "–";
type Shows = StatisticResults["shows"];

export function sayNumber(
  kpi: Kpi | undefined,
  shows: Shows,
  /** Of the run, whose money it is. */
  { model }: Doc = get().root,
): string {
  const value = kpi?.mean;
  if (value === undefined || value === null) return NONE;
  if (shows === "money") return cash(model, value);
  if (shows === "time") return showDuration(value);
  if (shows === "share") return `${Math.round(value * 100)}%`;
  return `${round(Number(value.toPrecision(3)))}`;
}

const count = (kpi: Kpi | undefined) =>
  kpi?.mean == null ? NONE : `${Math.round(kpi.mean)}`;

/** The result in one line. */
export function sayStatistic(it: StatisticResults, doc?: Doc): string {
  const { average, below, within, shows } = it;
  return [
    sayNumber(average, shows, doc),
    below?.[2].mean != null && t.most(sayNumber(below[2], shows, doc)),
    within?.mean != null && t.inTarget(sayNumber(within, "share")),
  ]
    .filter(Boolean)
    .join(", ");
}

/** What is known about it, in words. */
function numbersOf(
  it: StatisticResults | undefined,
): Record<Exclude<NumberKey, "times">, string> {
  const say = (kpi: Kpi | undefined) => sayNumber(kpi, it?.shows ?? "number");
  return {
    orders: count(it?.orders),
    average: say(it?.average),
    smallest: say(it?.smallest),
    largest: say(it?.largest),
    half: say(it?.below?.[0]),
    ninety: say(it?.below?.[1]),
    most: say(it?.below?.[2]),
    within: sayNumber(it?.within, "share"),
  };
}
type NumberKey = keyof typeof t.numbers;

function tallyNumbers(root: Doc, it: TallyResults | undefined) {
  if (!it) return { times: NONE, average: NONE };
  const { path, id } = findIn(root, it.block);
  const isTime = recordsTime(viewOf(root, path), id, it.name);
  return {
    times: count(it.count),
    average: it.value ? sayNumber(it.value, isTime ? "time" : "number") : NONE,
  };
}

/* The table */

const c = t.columns;
export const statisticColumns = [
  { name: text.definitions.columns.name, width: "minmax(136px, 1.3fr)" },
  { name: c.measures, width: "minmax(136px, 1.1fr)" },
  { name: c.where, width: "minmax(130px, 1.3fr)" },
  { name: c.type, title: c.typeTip, width: "78px" },
  { name: c.orders, width: "68px" },
  { name: c.average, width: "78px" },
  { name: c.most, title: c.mostTip, width: "96px" },
  { name: c.within, title: c.withinTip, width: "84px" },
];

/** Where it measures, in words. */
function whereOf(doc: Doc, { measures }: Statistic): [string, boolean] {
  const say = (id: string | null | undefined) => (id ? titleOf(doc, id) : "");
  if (measures.kind === "formula") return [measures.formula, false];
  if (measures.kind === "timeInModel" || measures.kind === "costOfOrder") {
    return [t.wholeModel, false];
  }
  if (measures.kind === "timeBetween") {
    const [from, to] = [say(measures.from), say(measures.to)];
    return from && to ? [t.fromTo(from, to), false] : [t.chooseBoth, true];
  }
  return [say(measures.at) || t.wholeModel, false];
}

/** A target is money if the statistic is, in the currency of the model. */
const sayTarget = (
  { model }: Doc,
  { measures, target }: Statistic,
  isExact = false,
) =>
  !target
    ? ""
    : measures.kind === "costOfOrder"
      ? showAmount(target.value, currencyOf(model), isExact)
      : showQuantity(target);

/** The cells after the name. */
export function statisticCells(
  root: Doc,
  id: string,
  results: Measured | null,
  problem: string | null,
) {
  const it = root.model.statistics?.[id];
  if (!it) return { words: [], cells: [] };
  const [where, isMissing] = whereOf(root, it);
  const type = it.of ? titleOf(root, it.of) : t.all;
  const n = numbersOf(results?.statistics?.find((r) => r.id === id));
  const target = it.target ? t.within(sayTarget(root, it)) : undefined;
  return {
    words: [t.kinds[it.measures.kind], where, type],
    cells: [
      <Words key="measures">{t.kinds[it.measures.kind]}</Words>,
      problem || it.measures.kind !== "formula" ? (
        <Words key="where" bad={problem !== null || isMissing}>
          {problem ?? where}
        </Words>
      ) : (
        <TextCell
          key="where"
          label={t.fields.formula[0]}
          mute
          value={where}
          change={(typed) => setFormula(id, typed)}
        />
      ),
      <Words key="type" mute={!it.of}>
        {hasType(it.measures) ? type : NONE}
      </Words>,
      <Words key="orders">{n.orders}</Words>,
      <Words key="average" strong>
        {n.average}
      </Words>,
      <Words key="most">{n.most}</Words>,
      <Words key="within" title={target}>
        {n.within}
      </Words>,
    ],
  };
}

export function tallyCells(
  root: Doc,
  { block, name }: Counted,
  results: Measured | null,
) {
  const where = titleOf(root, block);
  const it = results?.tallies?.find(
    (r) => r.block === block && r.name === name,
  );
  const n = tallyNumbers(root, it);
  return {
    words: [name, where, t.counted],
    cells: [
      <Words key="name" strong title={t.comesFrom(where)}>
        {name}
      </Words>,
      <Words key="measures">{t.counted}</Words>,
      <Words key="where">{where}</Words>,
      <Words key="type" mute>
        {NONE}
      </Words>,
      <Words key="orders">{n.times}</Words>,
      <Words key="average" strong>
        {n.average}
      </Words>,
      <Words key="most">{NONE}</Words>,
      <Words key="within">{NONE}</Words>,
    ],
  };
}

/* Details */

function setFormula(id: string, typed: string) {
  const formula = typed.trim();
  if (!formula) return t.needsFormula;
  change("stat", id, "formula", (it) => {
    it.measures = { kind: "formula", formula };
  });
  return null;
}

const readTime = (typed: string) => parseQuantity(typed, "time");

/** An amount in the currency of the model. Another one with it is converted. */
const readMoney = (model: ModelDocument) => (typed: string) => {
  const { amount, currency } = readAmount(model, typed.replaceAll(",", ""));
  const worth = worthOf(model, currency);
  const value = Number(amount) * (worth ?? Number.NaN);
  return amount && Number.isFinite(value) && value >= 0
    ? { value, unit: "" as const }
    : null;
};

/** Something else to measure, at the same place if that fits. */
function measuresFor(kind: MeasureKind, old: Measures, root: Doc): Measures {
  if (kind === "formula") return { kind, formula: "0" };
  if (kind === "timeInModel" || kind === "costOfOrder") return { kind };
  if (kind === "timeBetween") return { kind };
  const at = "at" in old ? old.at : null;
  const fits = placesOf(root, kind);
  const stays = at && fits.some(([id]) => id === at);
  return { kind, ...(stays && { at }) };
}

export function StatisticFields({ root, id }: { root: Doc; id: string }) {
  const it = root.model.statistics?.[id];
  if (!it) return null;
  const { measures, of } = it;
  const { model } = root;
  const put = (key: string, recipe: (it: Statistic) => void) =>
    change("stat", id, key, recipe);
  const at = (key: "at" | "from" | "to", empty: string) => {
    const [label, help] = t.fields[key];
    const value = (measures as { [key]?: string | null })[key] ?? "";
    const all = placesOf(root, measures.kind);
    const isKnown = !value || all.some(([it]) => it === value);
    return (
      <ChoiceField
        {...{ label, help, value }}
        field={key}
        options={[
          ["", empty],
          ...all,
          ...(isKnown
            ? []
            : [[value, titleOf(root, value) || t.gone] as [string, string]]),
        ]}
        change={(next) =>
          put(key, (it) => {
            const all = it.measures as { [key]?: string };
            if (next) all[key] = next;
            else delete all[key];
          })
        }
      />
    );
  };
  return (
    <>
      <ChoiceField
        label={t.fields.measures[0]}
        help={t.fields.measures[1]}
        field="measures"
        value={measures.kind}
        options={Object.entries(t.kinds)}
        change={(kind) =>
          put("measures", (it) => {
            const old = it.measures;
            it.measures = measuresFor(kind as MeasureKind, old, root);
            // Minutes and money have nothing in common.
            const isKept = isTime(old) && isTime(it.measures);
            if (!isKept) delete it.target;
            if (!hasType(it.measures)) delete it.of;
          })
        }
      />
      {measures.kind === "timeBetween" ? (
        <>
          {at("from", text.details.choose)}
          {at("to", text.details.choose)}
        </>
      ) : (
        places[measures.kind] && at("at", t.wholeModel)
      )}
      {measures.kind === "formula" && (
        <TextField
          label={t.fields.formula[0]}
          help={t.fields.formula[1]}
          field="formula"
          value={measures.formula}
          change={(typed) => setFormula(id, typed)}
        />
      )}
      {hasType(measures) && (
        <ChoiceField
          label={t.fields.of[0]}
          help={t.fields.of[1]}
          field="of"
          value={of ?? ""}
          options={[
            ["", t.allOrders],
            ...Object.entries(model.entityTypes ?? {}).map(
              ([key, it]): [string, string] => [key, it.name],
            ),
          ]}
          change={(next) =>
            put("of", (it) => {
              if (next) it.of = next;
              else delete it.of;
            })
          }
        />
      )}
      {hasTarget(measures) && (
        <TextField
          label={t.fields.target[0]}
          help={t.fields[isTime(measures) ? "target" : "targetCost"][1]}
          field="target"
          blank={text.definitions.none}
          value={sayTarget(root, it, true)}
          change={(typed) => {
            const read = isTime(measures) ? readTime : readMoney(model);
            const next = typed.trim() ? read(typed) : null;
            if (typed.trim() && !next) {
              return isTime(measures)
                ? text.details.wrongQuantity(examples.time)
                : text.costs.wrongAmount;
            }
            put("target", (it) => {
              if (next) it.target = next;
              else delete it.target;
            });
            return null;
          }}
        />
      )}
    </>
  );
}

function Numbers({ all }: { all: Partial<Record<NumberKey, string>> }) {
  return (
    <Section name={t.results} color="var(--out)">
      <dl className="facts order-facts">
        {Object.entries(all).map(([key, value]) => (
          <div key={key}>
            <dt>{t.numbers[key as NumberKey]}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

/** The numbers of a statistic, as far as it has them. */
export function StatisticNumbers({ root, id }: { root: Doc; id: string }) {
  const measured = useMeasured();
  const it = root.model.statistics?.[id];
  const all = numbersOf(measured?.statistics?.find((r) => r.id === id));
  const { within, average, ...others } = all;
  const isOne = it && !hasType(it.measures);
  return (
    <Numbers
      all={
        isOne
          ? { average }
          : { average, ...others, ...(it?.target && { within }) }
      }
    />
  );
}

/** What logic counts, which is changed only there. */
export function TallyDetails({ root, id }: { root: Doc; id: string }) {
  const measured = useMeasured();
  const it = countedIn(root, measured).find((it) => it.id === id);
  if (!it) return <SidePanel title={text.panels.details}>{null}</SidePanel>;
  const { block, name } = it;
  const found = measured?.tallies?.find(
    (r) => r.block === block && r.name === name,
  );
  const isObject = block in root.model.blocks;
  return (
    <SidePanel title={name} type={t.counted}>
      <Section name={text.definitions.general}>
        <p>{t.comesFrom(titleOf(root, block))}</p>
        <button
          type="button"
          className="button soft"
          onClick={() => {
            const { path, id: own } = findIn(root, block);
            goToUser({ id: own, of: path.at(-1)?.of ?? null });
            if (isObject) set({ popup: { type: "logic", id: block } });
          }}
        >
          {t.goThere}
        </button>
      </Section>
      <Numbers all={tallyNumbers(root, found)} />
    </SidePanel>
  );
}
