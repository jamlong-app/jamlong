// Spreads the runs of an experiment over all cores but one.
import type { Diagnostic } from "@jamlong/schema-types";
import { canRunEngine, oldBrowserMessage } from "./browser-support";

/** One run of one scenario. Number 0 is the model as it is. */
export interface Task {
  scenario: number;
  replication: number;
}

export type ToRunner =
  | {
      type: "job";
      module: WebAssembly.Module;
      model: string;
      layout: string;
      experiments: string;
    }
  | ({ type: "run" } & Task);

export type FromRunner = Task &
  (
    | { outcome: string; problems?: undefined }
    | { outcome?: undefined; problems: Diagnostic[] }
  );

export interface Job {
  model: string;
  layout: string;
  experiments: string;
  /** In the order in which they begin. */
  tasks: Task[];
  /** Called for each run that is done, in any order, with its outcome as JSON. */
  done: (task: Task, outcome: string) => void;
}

/** Null when all is done, or why it ended before. */
export type Ending =
  null | "cancelled" | (Diagnostic[] & { scenario?: number });

/** Compiled once, and shared by all workers. */
let compiled: Promise<WebAssembly.Module> | null = null;
const wasm = new URL("./generated/wasm/sim_wasm_bg.wasm", import.meta.url);
const load = async () =>
  WebAssembly.compile(await (await fetch(wasm)).arrayBuffer());

/** The studio itself needs one core. */
export const coresFor = (tasks: number) =>
  Math.max(1, Math.min(tasks, (navigator.hardwareConcurrency || 2) - 1));

export function runJob(job: Job): {
  ended: Promise<Ending>;
  cancel: () => void;
} {
  let finish = (_: Ending) => {};
  const workers: Worker[] = [];
  const ended = new Promise<Ending>((resolve) => {
    finish = (ending) => {
      // A run cannot be interrupted, so whoever is busy is ended.
      for (const worker of workers) worker.terminate();
      resolve(ending);
    };
  });
  let isOver = false;
  const end = (ending: Ending) => {
    if (!isOver) finish(ending);
    isOver = true;
  };
  const begin = async () => {
    if (!canRunEngine()) {
      return end([{ severity: "error", message: oldBrowserMessage }]);
    }
    compiled ??= load();
    const module = await compiled;
    if (isOver) return;
    const { model, layout, experiments, tasks } = job;
    let next = 0;
    let left = tasks.length;
    if (left === 0) return end(null);
    for (let i = coresFor(tasks.length); i > 0; i--) {
      const worker = new Worker(
        new URL("./experiment.worker.ts", import.meta.url),
        { type: "module" },
      );
      workers.push(worker);
      const send = (message: ToRunner) => worker.postMessage(message);
      const take = () => {
        const task = tasks[next++];
        if (task) send({ type: "run", ...task });
      };
      worker.onmessage = ({ data }: MessageEvent<FromRunner>) => {
        if (isOver) return;
        const { scenario, replication, outcome, problems } = data;
        if (problems) return end(Object.assign(problems, { scenario }));
        job.done({ scenario, replication }, outcome);
        left--;
        if (left === 0) end(null);
        else take();
      };
      worker.onerror = (event) =>
        end([{ severity: "error", message: event.message }]);
      send({ type: "job", module, model, layout, experiments });
      take();
    }
  };
  begin().catch((error) => {
    // The next try downloads it again.
    compiled = null;
    end([
      { severity: "error", message: `The engine failed to load: ${error}` },
    ]);
  });
  return { ended, cancel: () => end("cancelled") };
}

/** As in `sim_experiments::experiment::Evaluation`. */
export interface Evaluation {
  seed: number;
  scenarios: ScenarioResults[];
  measures: MeasureResults[];
}

export interface ScenarioResults {
  /** Empty for the model as it is. */
  name: string;
  /** Runs that are done. */
  runs: number;
  /** Average number of orders in the model at even steps, over all runs. */
  inside: number[];
  /** A share of the run that is better left out. Null if it does not settle. */
  warmUp: number | null;
}

export type What =
  | "timeInSystem"
  | "left"
  | "lost"
  | "mostWaiting"
  | "utilisation"
  | "typeTime"
  | "typeLeft"
  | "waitingTime"
  | "averageWaiting"
  | "blockUtilisation"
  | "gaveUp"
  | "timed"
  | "poolUtilisation"
  | "down"
  | "count"
  | "recorded";

export interface Measure {
  what: What;
  /** The block, pool or type. */
  element?: string;
  /** That logic gave it. */
  name?: string;
}

export interface MeasureResults extends Measure {
  /** In the order of the scenarios. */
  scenarios: Spread[];
}

export interface Spread {
  mean: number | null;
  halfWidth: number | null;
  /** Of each run, in order. Null if it is not done or measured nothing. */
  values: (number | null)[];
  /** Four of five runs lie between these two. */
  low: number | null;
  high: number | null;
  /** Runs for an interval of 5% of the mean on each side. */
  needed: number | null;
  /** To the model as it is. */
  difference?: Difference;
}

export interface Difference {
  mean: number;
  halfWidth: number;
  isClear: boolean;
  /** Runs until it would be clear, if it is this large. */
  needed: number | null;
}
