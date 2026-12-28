// Spreads the runs of an experiment over all cores but one.
import type { Diagnostic, Measure } from "@jamlong/schema-types";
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
    | { outcome: string }
    | { problems: Diagnostic[] }
    /** How much memory its engine has now, while it runs. */
    | { bytes: number }
    /** Then this worker is of no use any more. */
    | { crash: string }
  );

export interface Job {
  model: string;
  layout: string;
  experiments: string;
  /** In the order in which they begin. */
  tasks: Task[];
  /** Bytes for all engines together. With more, fewer of them run at once. */
  memory: number;
  /** Called for each run that is done, in any order, with its outcome as JSON. */
  done: (task: Task, outcome: string) => void;
}

/** Null when all is done, or why it ended before. */
export type Ending =
  | null
  | "cancelled"
  | (Diagnostic[] & { scenario?: number; replication?: number });

type Module = Promise<WebAssembly.Module>;
/** Compiled once, and shared by all workers. */
let compiled: Module | null = null;
const wasm = new URL("./generated/wasm/sim_wasm_bg.wasm", import.meta.url);
const compile = async () =>
  WebAssembly.compile(await (await fetch(wasm)).arrayBuffer());
function loadOnce(): Module {
  compiled ??= compile();
  return compiled;
}

/** The studio itself needs one core. */
export const coresFor = (tasks: number) =>
  Math.max(1, Math.min(tasks, (navigator.hardwareConcurrency || 2) - 1));

interface Runner {
  worker: Worker;
  task: Task | null;
  bytes: number;
}

const openRunner = () =>
  new Worker(new URL("./experiment.worker.ts", import.meta.url), {
    type: "module",
  });

export function runJob(
  job: Job,
  { open, load }: { open: () => Worker; load: () => Module } = {
    open: openRunner,
    load: loadOnce,
  },
): {
  ended: Promise<Ending>;
  cancel: () => void;
} {
  let finish = (_: Ending) => {};
  const ended = new Promise<Ending>((resolve) => {
    finish = resolve;
  });
  const { model, layout, experiments } = job;
  const runners = new Set<Runner>();
  const waiting = [...job.tasks];
  /** Those that crashed once. The next try is alone, with all the memory. */
  const again: Task[] = [];
  let most = coresFor(job.tasks.length);
  let isOver = false;

  const drop = (runner: Runner) => {
    // A run cannot be interrupted, so whoever is busy is ended.
    runner.worker.terminate();
    runners.delete(runner);
  };
  const end = (ending: Ending) => {
    if (isOver) return;
    isOver = true;
    for (const runner of runners) drop(runner);
    finish(ending);
  };

  const add = (module: WebAssembly.Module): Runner => {
    const runner: Runner = { worker: open(), task: null, bytes: 0 };
    runners.add(runner);
    const { worker } = runner;
    const send = (message: ToRunner) => worker.postMessage(message);
    worker.onmessage = ({ data }: MessageEvent<FromRunner>) => {
      if (isOver || !runners.has(runner)) return;
      const { scenario, replication } = data;
      if ("bytes" in data) {
        runner.bytes = data.bytes;
        makeRoom();
        return;
      }
      if ("crash" in data) {
        lose(runner, data.crash);
        return share(module);
      }
      if ("problems" in data) {
        return end(Object.assign(data.problems, { scenario, replication }));
      }
      runner.task = null;
      job.done({ scenario, replication }, data.outcome);
      share(module);
    };
    worker.onerror = (event) => {
      if (isOver || !runners.has(runner)) return;
      end([{ severity: "error", message: event.message }]);
    };
    send({ type: "job", module, model, layout, experiments });
    return runner;
  };

  /** Too much memory: whoever began last starts again later. */
  const makeRoom = () => {
    const used = [...runners].reduce((sum, { bytes }) => sum + bytes, 0);
    const last = [...runners].at(-1);
    if (used <= job.memory || !last || runners.size === 1) return;
    drop(last);
    if (last.task) waiting.unshift(last.task);
    most = Math.max(1, runners.size);
  };

  /** A crash. Fewer at once may help. */
  const lose = (runner: Runner, why: string) => {
    const { task } = runner;
    drop(runner);
    most = Math.max(1, Math.floor(most / 2));
    if (!task) return;
    if (again.includes(task)) {
      const message = `A run of the experiment crashed, also when it ran alone. It may need too much memory (${why})`;
      const problems: Diagnostic[] = [{ severity: "error", message }];
      return end(Object.assign(problems, task));
    }
    again.push(task);
    waiting.push(task);
  };

  /** Gives everybody something to do, or ends. */
  const share = (module: WebAssembly.Module) => {
    if (isOver) return;
    // Fewer are allowed than before.
    for (const runner of runners) {
      if (runners.size > most && !runner.task) drop(runner);
    }
    const busy = () => [...runners].filter(({ task }) => task).length;
    while (busy() < most) {
      const [task] = waiting;
      // Those that crashed are at the end, so nobody else is left to begin.
      if (!task || (again.includes(task) && busy() > 0)) break;
      waiting.shift();
      const free = [...runners].find(({ task }) => !task) ?? add(module);
      free.task = task;
      const message: ToRunner = { type: "run", ...task };
      free.worker.postMessage(message);
    }
    if (waiting.length === 0 && busy() === 0) end(null);
  };

  const begin = async () => {
    if (!canRunEngine()) {
      return end([{ severity: "error", message: oldBrowserMessage }]);
    }
    share(await load());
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
  /** In the order of `tests.json`. Absent without any. */
  tests?: TestResult[];
}

export interface TestResult {
  id: string;
  /** Null if there is no such number. */
  mean: number | null;
  /** Null until all runs are done. */
  passes: boolean | null;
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
