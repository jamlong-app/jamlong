// Tables for a spreadsheet. Times are in seconds and shares from 0 to 1, so
// that people can go on calculating with them.

import {
  type Cell,
  currencyOf,
  type Doc,
  experimentsOf,
  periodOf,
  showTimeInTable,
  titleOf,
  toCsv,
} from "@jamlong/document";
import {
  describe,
  type Evaluation,
  type Kpi,
  type LogQuery,
  type Results,
} from "@jamlong/engine-host";
import { wordsOf } from "./experiment";
import { saveAs } from "./files";
import { nameOf } from "./scope";
import { engine, get, set } from "./store";
import { text } from "./strings";

const c = text.csv;
type Unit = keyof typeof c.units | "money";

/** Money is in the currency of the model. */
const unitName = (doc: Doc, unit: Unit) =>
  unit === "money" ? (currencyOf(doc.model)?.name ?? c.money) : c.units[unit];

/** Any table of the app. */
export const saveTable = (name: string, rows: Cell[][]) => save(name, rows);

const save = (name: string, rows: Cell[][]) =>
  // The mark at the start tells Excel that this is UTF-8.
  saveAs(`${get().root.model.name} ${name}`, "csv", [`\uFEFF${toCsv(rows)}`]);

/** Every total of a run: about what, which one, and in which unit. */
export function totalsOf(doc: Doc, it: Results): [string, string, Kpi, Unit][] {
  const all: [string, string, Kpi | null | undefined, Unit][] = [
    ["", c.created, it.created, "count"],
    ["", c.left, it.left, "count"],
    ["", c.used, it.used, "count"],
    ["", c.lost, it.lost, "count"],
    ["", c.timeInSystem, it.timeInSystem, "time"],
    ["", c.mostWaiting, it.mostWaiting, "count"],
    ["", c.utilisation, it.utilisation, "share"],
  ];
  for (const b of it.blocks) {
    const name = titleOf(doc, b.id);
    all.push(
      [name, c.entered, b.entered, "count"],
      [name, c.wentOn, b.left, "count"],
      [name, c.averageWaiting, b.averageWaiting, "count"],
      [name, c.mostWaiting, b.mostWaiting, "count"],
      [name, c.waitingTime, b.waitingTime, "time"],
      [name, c.utilisation, b.utilisation, "share"],
      [name, c.lost, b.gaveUp, "count"],
      [name, c.timed, b.timed, "time"],
      // Most objects never are.
      [name, c.blocked, b.blocked.mean ? b.blocked : null, "count"],
    );
  }
  for (const p of it.pools) {
    const name = titleOf(doc, p.id);
    all.push(
      [name, c.poolInUse, p.inUse, "count"],
      [name, c.utilisation, p.utilisation, "share"],
    );
  }
  for (const o of it.outages ?? []) {
    const name = titleOf(doc, o.id);
    all.push([name, c.outages, o.count, "count"]);
    all.push([name, c.down, o.down, "share"]);
  }
  for (const f of it.fleets ?? []) {
    const name = titleOf(doc, f.id);
    all.push(
      [name, c.trips, f.trips, "count"],
      [name, c.vehicleWait, f.waitingTime, "time"],
      [name, c.emptyDistance, f.emptyDistance, "metres"],
      [name, c.loadedDistance, f.loadedDistance, "metres"],
      ...(
        ["idle", "empty", "handling", "loaded", "charging", "heldUp"] as const
      ).flatMap((key): [string, string, Kpi, Unit][] => {
        const share = f[key];
        return share ? [[name, c.fleet[key], share, "share"]] : [];
      }),
    );
  }
  for (const s of it.storages ?? []) {
    const name = titleOf(doc, s.id);
    all.push(
      [name, c.inUse, s.average, "count"],
      [name, c.mostInUse, s.most, "count"],
      [name, c.stored, s.stored, "count"],
      [name, c.takenOut, s.taken, "count"],
      [name, c.stayTime, s.stayTime, "time"],
    );
    const { machines } = s;
    if (!machines) continue;
    all.push([name, c.machineWait, machines.waitingTime, "time"]);
    for (const key of ["idle", "empty", "handling", "loaded"] as const) {
      all.push([name, c.machine[key], machines[key], "share"]);
    }
  }
  for (const b of it.belts ?? []) {
    const name = titleOf(doc, b.id);
    all.push(
      [name, c.gotOn, b.trips, "count"],
      [name, c.onBelt, b.average, "count"],
      [name, c.mostOnBelt, b.most, "count"],
      [name, c.beltBlocked, b.blocked, "share"],
    );
  }
  const { kindOf } = wordsOf(doc);
  for (const t of it.tallies ?? []) {
    const name = titleOf(doc, t.block);
    all.push([name, `${t.name}, ${c.howOften}`, t.count, "count"]);
    const kind = kindOf({ what: "recorded", element: t.block, name: t.name });
    const unit = kind === "time" ? "time" : "count";
    all.push([name, `${t.name}, ${c.average}`, t.value, unit]);
  }
  for (const s of it.statistics ?? []) {
    const name = titleOf(doc, s.id);
    const unit = s.shows === "number" ? "count" : s.shows;
    const n = text.statistics.numbers;
    all.push(
      [name, n.average, s.average, unit],
      [name, n.orders, s.orders, "count"],
      [name, n.smallest, s.smallest, unit],
      [name, n.largest, s.largest, unit],
      [name, n.half, s.below?.[0], unit],
      [name, n.ninety, s.below?.[1], unit],
      [name, n.most, s.below?.[2], unit],
      [name, n.within, s.within, "share"],
    );
  }
  if (it.costs) {
    const { total, each, rows } = it.costs;
    all.push(["", c.cost, total, "money"], ["", c.costEach, each, "money"]);
    for (const row of [{ ...it.costs, id: "" }, ...rows]) {
      const name = row.id && titleOf(doc, row.id);
      if (name) all.push([name, c.cost, row.total, "money"]);
      for (const key of ["work", "idle", "orders", "keep"] as const) {
        // Most objects have one or two of them.
        if (!row[key].mean) continue;
        all.push([name, c.costOf[key], row[key], "money"]);
      }
    }
  }
  for (const t of it.types ?? []) {
    const name = titleOf(doc, t.id);
    all.push([name, c.created, t.created, "count"]);
    all.push([name, c.left, t.left, "count"]);
    all.push([name, c.timeInSystem, t.timeInSystem, "time"]);
  }
  for (const s of it.states ?? []) {
    const name = titleOf(doc, s.id);
    all.push(
      [name, c.state.entered, s.entered, "count"],
      [name, c.state.average, s.average, "count"],
      [name, c.state.most, s.most, "count"],
      [name, c.state.time, s.time, "time"],
      [name, c.state.share, s.share, "share"],
    );
  }
  return all.flatMap(([of, what, kpi, unit]) =>
    kpi && kpi.mean !== null ? [[of, what, kpi, unit]] : [],
  );
}

export const saveResults = (doc: Doc, results: Results) =>
  save(c.files.results, [
    [c.object, c.result, c.value, c.unit],
    ...totalsOf(doc, results).map(([of, what, kpi, unit]) => [
      ...[of || c.model, what, kpi.mean, unitName(doc, unit)],
    ]),
  ]);

export function saveRuns(
  nameOfScenario: (doc: Doc) => string,
  runs = get().runs,
) {
  const r = text.runs;
  const isCosting = runs.some(({ results }) => results.costs);
  save(c.files.runs, [
    [
      ...[r.started, r.id, r.scenarioColumn, r.changed, r.finished],
      `${r.time} (${c.units.time})`,
      ...(isCosting ? [r.each, r.currency] : []),
      r.status,
    ],
    ...runs.map(({ at, id, doc, changes, results, stopped }) => [
      ...[new Date(at).toISOString(), id, nameOfScenario(doc)],
      changes === null ? r.first : changes.join(". ") || r.nothing,
      ...[results.left.mean, results.timeInSystem.mean],
      ...(isCosting
        ? [results.costs?.each.mean ?? null, currencyOf(doc.model)?.name ?? ""]
        : []),
      stopped === undefined
        ? text.status.finished
        : r.stoppedAt(clock(doc, stopped)),
    ]),
  ]);
}

const clock = (doc: Doc, time: number) =>
  showTimeInTable(periodOf(doc.model.run), time);

/** Every line of the run that fits the filters, however many there are. */
export async function saveOutput(query: LogQuery) {
  const { root } = get();
  const head = [c.clock, c.seconds, c.object, c.number, c.event, c.says];
  const parts: Blob[] = [new Blob([`\uFEFF${toCsv([head])}`])];
  const isWhole = await engine.readLog(query, (lines) => {
    const rows = lines.map((line) => [
      ...[clock(root, line.time), line.time, nameOf(line.element)],
      ...[line.number || null, line.kind, describe(line)],
    ]);
    // The browser can put these on the disk, unlike text.
    parts.push(new Blob([toCsv(rows)]));
  });
  if (!isWhole) return set({ notice: c.notRead });
  saveAs(`${root.model.name} ${c.files.output}`, "csv", parts);
}

/** Averages of each scenario, with what is sure about them. */
export function saveExperiment(root: Doc, results: Evaluation) {
  const { title, kindOf } = wordsOf(root);
  const names = scenarioNames(root);
  save(c.files.experiment, [
    [
      ...[text.experiment.scenario, c.result, c.unit, c.average],
      ...[c.halfWidth, c.low, c.high, c.difference, c.differenceHalf],
      c.isClear,
    ],
    ...results.measures.flatMap((of) =>
      of.scenarios.map((s, i) => [
        ...[names[i], title(of), unitName(root, unitOf(kindOf(of))), s.mean],
        ...[s.halfWidth, s.low, s.high, s.difference?.mean],
        s.difference?.halfWidth,
        s.difference && (s.difference.isClear ? c.yes : c.no),
      ]),
    ),
  ]);
}

/** Every number of every run, for people with their own statistics. */
export function saveExperimentRuns(root: Doc, results: Evaluation) {
  const { title } = wordsOf(root);
  const names = scenarioNames(root);
  const { replications } = experimentsOf(root);
  const runs = Array.from({ length: replications }, (_, run) => run);
  save(c.files.experimentRuns, [
    [text.experiment.scenario, c.run, ...results.measures.map(title)],
    ...names.flatMap((name, i) =>
      runs.map((run) => [
        ...[name, run + 1],
        ...results.measures.map((of) => of.scenarios[i]?.values[run]),
      ]),
    ),
  ]);
}

const unitOf = (kind: "share" | "time" | "money" | "plain"): Unit =>
  kind === "plain" ? "count" : kind;

export const scenarioNames = (root: Doc) => [
  text.experiment.asItIs,
  ...experimentsOf(root).scenarios.map(({ name }) => name),
];
