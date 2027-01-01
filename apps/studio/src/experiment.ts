// Runs the scenarios of the model on all cores, and keeps what is done: after a
// change only the runs that are missing are made, and one that was cancelled
// goes on where it stopped.

import {
  type Changeable,
  changeableOf,
  countingLayout,
  currencyOf,
  type Doc,
  type Experiments,
  experimentsOf,
  findIn,
  namesOf,
  numberOf,
  round,
  showAmount,
  showDuration,
  showHours,
  showNumber,
  showQuantity,
  stepsBetween,
  titleOf,
  VERSION,
  viewOf,
  withNumber,
} from "@jamlong/document";
import { type Evaluation, runJob, type Task } from "@jamlong/engine-host";
import type {
  Diagnostic,
  Measure,
  ModelTest,
  Quantity,
  WeekHours,
  What,
} from "@jamlong/schema-types";
import { limitOf } from "./limits";
import { recordsTime } from "./logic";
import { showValue } from "./runs";
import { editAll, engine, get, rootsOf, set, useStudio } from "./store";
import { text } from "./strings";

export interface Progress {
  is: "idle" | "running" | "failed";
  /** Runs of the experiment as it is now. */
  done: number;
  total: number;
  /** Why it failed. */
  problems: Diagnostic[];
  /** The scenario and the run in which it failed, if it was a run. */
  failedIn: string | null;
  results: Evaluation | null;
}

export const MOST_RUNS = 1000;
export const MOST_SCENARIOS = 50;

/** Outcomes as JSON, by everything that they depend on. */
const kept = new Map<string, (string | undefined)[]>();

/** What decides the outcomes of a scenario. Number 0 is the model as it is. */
function keyOfScenario(doc: Doc, it: Experiments, number: number): string {
  const { name: _, ...model } = doc.model;
  const values = it.scenarios[number - 1]?.values ?? {};
  const changes = it.factors.flatMap(({ id, ...place }) => {
    const [value, now] = [values[id], changeableOf(doc, place)?.now];
    // To set what is there anyway is no change.
    const isSame = JSON.stringify(value) === JSON.stringify(now);
    return id in values && !isSame ? [[place, value]] : [];
  });
  const { seed, warmUp = null } = it;
  return JSON.stringify([
    ...[model, countingLayout(doc.layout)],
    ...[seed, warmUp, changes],
  ]);
}

function outcomesOf(doc: Doc) {
  const it = experimentsOf(doc);
  return [null, ...it.scenarios].map((_, number) => {
    const key = keyOfScenario(doc, it, number);
    const done = kept.get(key) ?? [];
    kept.set(key, done);
    return done;
  });
}

const count = (doc: Doc) => {
  const { replications } = experimentsOf(doc);
  // Two scenarios that are the same share their runs.
  const lists = [...new Set(outcomesOf(doc))];
  const done = lists.map(
    (list) => list.slice(0, replications).filter(Boolean).length,
  );
  return {
    done: done.reduce((a, b) => a + b, 0),
    total: lists.length * replications,
  };
};

/** Runs of each scenario, if all are done and there is something to compare. */
export function comparedRuns(doc: Doc): number {
  if (!doc.experiments?.scenarios?.length) return 0;
  const { done, total } = count(doc);
  return done === total ? experimentsOf(doc).replications : 0;
}

/** Forgets the runs of scenarios that are in no open model. */
function tidy(doc: Doc) {
  const stays = new Set([doc, ...rootsOf(get())].flatMap(outcomesOf));
  for (const [key, list] of kept) if (!stays.has(list)) kept.delete(key);
}

let isEvaluating = false;
let isStale = false;
/** Puts together what is done of the experiment as it is now. */
async function evaluate() {
  const { root } = get();
  set((s) => ({ experiment: { ...s.experiment, ...count(root) } }));
  isStale = true;
  if (isEvaluating) return;
  isEvaluating = true;
  while (isStale) {
    isStale = false;
    const { root, opened } = get();
    const it = experimentsOf(root);
    const lists = outcomesOf(root).map((list) => {
      const all = Array.from({ length: it.replications }, (_, i) => list[i]);
      return `[${all.map((outcome) => outcome ?? "null").join()}]`;
    });
    const results = await engine.evaluate(it, root.tests, `[${lists.join()}]`);
    // Another model came in front.
    if (get().opened !== opened) continue;
    set((s) => ({ experiment: { ...s.experiment, results } }));
  }
  isEvaluating = false;
}

let timer = 0;
/** Soon, and not for every run. */
function evaluateSoon(ms: number) {
  if (timer) return;
  timer = window.setTimeout(() => {
    timer = 0;
    evaluate();
  }, ms);
}

let running: { cancel: () => void; about: string } | null = null;

/** What the runs of an experiment depend on. */
const aboutOf = (doc: Doc) => {
  const it = experimentsOf(doc);
  const keys = [null, ...it.scenarios].map((_, i) => keyOfScenario(doc, it, i));
  return JSON.stringify([it.replications, keys]);
};

export async function runExperiment() {
  const { root } = get();
  const it = experimentsOf(root);
  running?.cancel();
  const say = (change: Partial<Progress>) =>
    set((s) => ({ experiment: { ...s.experiment, ...change } }));
  say({ is: "running", problems: [], failedIn: null, ...count(root) });
  const token = { cancel: () => {}, about: aboutOf(root) };
  running = token;
  const found = await engine.checkExperiment(root, it);
  if (running !== token) return;
  const problems = found.flat().filter((p) => p.severity === "error");
  if (problems.length > 0) {
    running = null;
    return say({ is: "failed", problems });
  }
  tidy(root);
  const lists = outcomesOf(root);
  const tasks: Task[] = [];
  // Run by run over all scenarios, so there are pairs to compare from the start.
  for (let replication = 0; replication < it.replications; replication++) {
    lists.forEach((list, scenario) => {
      const isFirst = lists.indexOf(list) === scenario;
      if (isFirst && !list[replication]) tasks.push({ scenario, replication });
    });
  }
  const job = runJob({
    ...{ model: JSON.stringify(root.model), tasks },
    layout: JSON.stringify(root.layout),
    experiments: JSON.stringify(it),
    memory: limitOf(get().preferences.limits, "memory") * 2 ** 20,
    done: ({ scenario, replication }, outcome) => {
      const list = lists[scenario];
      if (list) list[replication] = outcome;
      evaluateSoon(200);
    },
  });
  token.cancel = job.cancel;
  const ending = await job.ended;
  if (running !== token) return;
  running = null;
  const why: Exclude<typeof ending, null | "cancelled"> = Array.isArray(ending)
    ? ending
    : [];
  const is = why.length > 0 ? "failed" : "idle";
  const { scenario, replication = 0 } = why;
  const name = scenario ? it.scenarios[scenario - 1]?.name : x.asItIs;
  const failedIn =
    scenario === undefined ? null : x.inRun(name ?? "", replication + 1);
  say({ is, problems: why, failedIn, ...count(get().root) });
  await evaluate();
}

export function cancelExperiment() {
  const now = running;
  // While the scenarios are still checked, there is no job to end.
  running = null;
  now?.cancel();
  set((s) => ({ experiment: { ...s.experiment, is: "idle" } }));
  evaluate();
}

/** Ends an experiment about a model that has changed. */
export function watchExperiment(): () => void {
  return useStudio.subscribe((now, before) => {
    if (now.root === before.root || now.opened !== before.opened) return;
    if (now.experiment.is === "running") {
      // A new name changes nothing for the runs.
      if (running?.about !== aboutOf(now.root)) cancelExperiment();
    } else if (now.experiment.is === "failed") {
      const { done, total, results } = now.experiment;
      const nothing = { problems: [], failedIn: null };
      set({ experiment: { is: "idle", done, total, results, ...nothing } });
    }
    if (now.popup?.type === "experiment") {
      const { root } = now;
      set((s) => ({ experiment: { ...s.experiment, ...count(root) } }));
      evaluateSoon(100);
    }
  });
}

export const openExperiment = () => {
  set({ popup: { type: "experiment" } });
  evaluateSoon(0);
};

/* Changes */

/** A setting that no scenario changes any more is not worth a column. */
const usedFactors = ({ factors, scenarios }: Experiments) =>
  factors.filter(({ id }) => scenarios.some(({ values }) => id in values));

export function change(
  edit: (it: Experiments) => void,
  /** Changes with the same name in a row are one step to undo. */
  step?: string,
) {
  editAll((root) => {
    const it = structuredClone(experimentsOf(get().root));
    edit(it);
    it.factors = usedFactors(it);
    root.experiments = it;
  }, step && `experiment.${step}`);
}

const newId = (letter: string, taken: { id: string }[]) => {
  let n = taken.length + 1;
  while (taken.some(({ id }) => id === `${letter}${n}`)) n++;
  return `${letter}${n}`;
};

const x = text.experiment;

/** Adds a scenario like the chosen one. Returns its number. */
export function addScenario(like: number): number {
  const { scenarios } = experimentsOf(get().root);
  const values = scenarios[like - 1]?.values ?? {};
  const names = scenarios.map((it) => it.name);
  let n = scenarios.length + 1;
  while (names.includes(x.idea(n))) n++;
  change((it) => {
    it.scenarios.push({
      ...{ id: newId("s", scenarios), name: x.idea(n) },
      values: structuredClone(values),
    });
  });
  return scenarios.length + 1;
}

const samePlace = (a: Changeable["factor"], b: Changeable["factor"]) =>
  a.block === b.block &&
  a.key === b.key &&
  (a.subsystem ?? null) === (b.subsystem ?? null);

const factorOf = (it: Experiments, place: Changeable["factor"]) => {
  let factor = it.factors.find((other) => samePlace(other, place));
  if (!factor) {
    factor = { id: newId("f", it.factors), ...place };
    it.factors.push(factor);
  }
  return factor.id;
};

/** Sets a value in one scenario. Undefined takes the setting out of it. */
export function setValue(
  number: number,
  place: Changeable["factor"],
  value: unknown,
) {
  change(
    (it) => {
      const values = it.scenarios[number - 1]?.values;
      if (!values) return;
      const id = factorOf(it, place);
      if (value === undefined) delete values[id];
      else values[id] = value;
    },
    `${number}.${place.subsystem ?? ""}.${place.block}.${place.key}`,
  );
}

/** Whether a range of numbers can be filled in for a setting. */
export const isNumber = ({ spec, now }: Changeable) =>
  ["count", "limit", "percent", "quantity", "value"].includes(spec.type.type) &&
  numberOf(now) !== null;

/** Adds a scenario for each step between two numbers. */
export function addRange(
  of: Changeable,
  { from, to, steps }: { from: number; to: number; steps: number },
) {
  const { type } = of.spec;
  const whole =
    ["count", "limit"].includes(type.type) ||
    (type.type === "value" && type.whole);
  const { object, spec, now } = of;
  change((it) => {
    const factor = factorOf(it, of.factor);
    for (const value of stepsBetween(from, to, steps, whole)) {
      if (it.scenarios.length >= MOST_SCENARIOS) break;
      const number = { value, unit: numberOf(now)?.unit ?? "" } as Quantity;
      const say =
        spec.type.type === "percent" ? `${value}%` : showQuantity(number);
      it.scenarios.push({
        id: newId("s", it.scenarios),
        name: `${object}, ${spec.label.toLowerCase()} ${say.trim()}`,
        values: { [factor]: withNumber(now, value) },
      });
    }
  });
}

/** Deletes a scenario, and what people expected of it. */
export function removeScenario(number: number) {
  editAll((root) => {
    const it = structuredClone(experimentsOf(get().root));
    const [gone] = it.scenarios.splice(number - 1, 1);
    it.factors = usedFactors(it);
    root.experiments = it;
    if (!root.tests) return;
    const tests = root.tests.tests ?? [];
    root.tests.tests = tests.filter(({ scenario }) => scenario !== gone?.id);
  });
}

/** The value of a setting in a scenario, as text. */
export const sayValue = (of: Changeable, value: unknown, root: Doc) =>
  of.hours
    ? showHours(
        { name: "", hours: value as WeekHours[] },
        text.week.free[of.hours].toLowerCase(),
      )
    : showValue(value, of.spec, root);

/* Results */

/** To name a measure in a list. */
export const measureKey = ({ what, element, name }: Measure) =>
  [what, element ?? "", name ?? ""].join("|");

/** How to write a number of a measure, and what it is called. */
export function wordsOf(root: Doc) {
  const names = namesOf(root);
  const percent = (value: number) => `${round(Math.round(value * 1000) / 10)}%`;
  const plain = (value: number) => showNumber(value, 3);
  const shares: What[] = [
    ...(["utilisation", "blockUtilisation"] as const),
    ...(["poolUtilisation", "beltBlocked", "down"] as const),
    ...(["machinesBusy", "heldUp", "stateShare"] as const),
    ...(["statisticShare", "statisticWithin"] as const),
  ];
  const times: What[] = [
    ...(["timeInSystem", "typeTime", "stateTime", "waitingTime"] as const),
    ...(["timed", "vehicleWait", "stayTime", "machineWait"] as const),
    ...(["statisticTime", "statisticMostTime"] as const),
  ];
  const amounts: What[] = [
    ...(["statisticCost", "statisticMostCost"] as const),
    ...(["totalCost", "costPerOrder", "idleCost", "costAt"] as const),
  ];
  const money = (value: number) => showAmount(value, currencyOf(root.model));
  const kindOf = ({ what, element, name }: Measure) => {
    if (shares.includes(what)) return "share";
    if (amounts.includes(what)) return "money";
    const { path, id } = findIn(root, element ?? "");
    const floor = viewOf(root, path);
    const isTime =
      times.includes(what) ||
      (what === "recorded" && recordsTime(floor, id, name ?? ""));
    return isTime ? "time" : "plain";
  };
  const show = (of: Measure) =>
    ({ share: percent, time: showDuration, money, plain })[kindOf(of)];
  const title = ({ what, element, name }: Measure) =>
    x.measures[what](
      element ? (names[element] ?? titleOf(root, element)) : "",
      name ?? "",
    );
  return { show, title, kindOf };
}

/* Tests */

export function changeTests(edit: (tests: ModelTest[]) => void, step?: string) {
  editAll((root) => {
    const { schemaVersion, tests } = get().root.tests ?? {
      schemaVersion: VERSION,
    };
    const next = structuredClone(tests ?? []);
    edit(next);
    if (next.length > 0) root.tests = { schemaVersion, tests: next };
    else delete root.tests;
  }, step && `tests.${step}`);
}

/** Expects of a scenario about what it gives now. Number 0 is as it is. */
export function keepAsTest(
  number: number,
  { what, element, name }: Measure,
  { min, max }: { min: number; max: number },
) {
  const scenario = experimentsOf(get().root).scenarios[number - 1]?.id;
  changeTests((tests) => {
    tests.push({
      id: newId("t", tests),
      ...(scenario && { scenario }),
      measure: { what, ...(element && { element }), ...(name && { name }) },
      ...{ min, max },
    });
  });
}
