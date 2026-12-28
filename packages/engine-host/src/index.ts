import type {
  Diagnostic,
  ExperimentsDocument,
  LayoutDocument,
  Logic,
  ModelDocument,
  TestsDocument,
} from "@jamlong/schema-types";

import type { Evaluation } from "./experiment";

export * from "./experiment";

/** The only way the UI talks to an engine (`docs/ARCHITECTURE.md` section 1). */
export interface EngineHost {
  /** Resolves to the problems of a model, without running it. */
  check(model: ModelDocument, layout: LayoutDocument): Promise<Diagnostic[]>;
  /**
   * Makes a run of this model, or replaces the one there is: that replays the
   * same period up to the same time. `run` names it in frames.
   */
  load(model: ModelDocument, layout: LayoutDocument, run: string): void;
  command(command: Command): void;
  onFrame(listener: (frame: Frame) => void): () => void;
  /** Where everybody is, for the renderer. Null when there is no run. */
  onMotion(listener: (motion: Motion | null) => void): () => void;
  /** What happened in the run so far, the newest first. */
  log(query: LogQuery): Promise<LogLine[]>;
  /** Resolves to the hash of a short built-in run, the same on every platform. */
  readonly selfCheck: Promise<string>;
  /** Both views of some logic for a block, and its problems. */
  describeLogic(
    model: ModelDocument,
    block: string,
    logic: Logic,
  ): Promise<LogicDescription | null>;
  /** Runs one day of a model, apart from the run there is. */
  tryOut(
    model: ModelDocument,
    layout: LayoutDocument,
    block: string,
  ): Promise<Trial>;
  /** `Trial.branches` in the run up to now. */
  branches(block: string): Promise<number[]>;
  /** Problems of each scenario, the model as it is first. */
  checkExperiment(
    model: ModelDocument,
    layout: LayoutDocument,
    experiments: ExperimentsDocument,
  ): Promise<Diagnostic[][]>;
  /**
   * `outcomes` has a list for each scenario, in the order of the replications,
   * as JSON. Null if they cannot be read.
   */
  evaluate(
    experiments: ExperimentsDocument,
    tests: TestsDocument | undefined,
    outcomes: string,
  ): Promise<Evaluation | null>;
  /** Where a run stops by itself, unless it only catches up with a time. */
  stopAt(stops: Stop[]): void;
  /** One order by its number. Null once it has left. */
  about(number: number): Promise<About | null>;
  /** The number of the order in a slot of `Motion`. 0 once it has left. */
  numberOf(slot: number, generation: number): Promise<number>;
  close(): void;
}

/** A place where the run stops, right after the event. All parts must fit. */
export interface Stop {
  /** A block or a link. */
  element?: string;
  kinds: LogKind[];
  /** Of an order. */
  number?: number;
  /** In the diagram of the block. Then `kinds` does not matter. */
  step?: number;
}

export interface Hit {
  /** Position in the list of stops. */
  stop: number;
  time: number;
  element: string;
  /** Of the order, or 0. */
  number: number;
  load: boolean;
}

export interface About {
  number: number;
  load: boolean;
  /** Seconds since the start of the run. */
  created: number;
  rush: boolean;
  type: string | null;
  attributes: Record<string, number>;
  /** Null while it is part of a load. */
  seen: {
    element: string;
    place: "waiting" | "working" | "finished" | "travelling";
    index: number;
    slot: number;
    generation: number;
  } | null;
}

/** As in `sim_compiler::logic::Description`. */
export interface LogicDescription {
  /** Null if it has steps that a script cannot do. */
  script: string | null;
  /** Null if it does what steps cannot show. */
  steps: Extract<Logic, { steps: unknown }>["steps"] | null;
  /** Why one of the two is null. */
  why: string | null;
  hasComments: boolean;
  problems: Diagnostic[];
  /** What formulas can read, such as `order.lines`. */
  fields: string[];
}

export interface Trial {
  /** What stopped it, if anything. */
  problems: Diagnostic[];
  /** Whether it could begin. */
  began: boolean;
  /** Simulated seconds. */
  time: number;
  finished: number;
  /**
   * How often each step in the diagram of the block went on with yes and with
   * no, from step 0, which does not exist.
   */
  branches: number[];
}

export type Command =
  | { do: "run" | "pause" | "stop" | "fastForward" | "step" | "clear" }
  /** Simulated seconds in each real second. */
  | { do: "speed"; speed: number }
  /** Seconds since the start of the run. */
  | { do: "jump"; time: number };

export type RunStatus =
  "ready" | "running" | "paused" | "stopped" | "finished" | "failed";

export interface LiveBlock {
  waiting: number;
  working: number;
  blocked: number;
  finished: number;
  passed: number;
  /** Shares of the time of its own workers so far. */
  busyShare: number | null;
  blockedShare: number | null;
  /** Average seconds between entering and the start of work. */
  waitingTime: number | null;
  /** How many waited so far, as an average over time. */
  averageWaiting: number;
  /** Average seconds that a Stop timer measured. */
  timed: number | null;
  /** Those that waited too long. */
  gaveUp: number;
  /** How many can work now. Null without a limit. */
  capacity: number | null;
  /** The number of a Schedule now, or 1 while a Downtime goes on. */
  level: number;
}

export interface LivePool {
  used: number;
  /** Share of the time so far. */
  share: number;
  /** How many there are now. */
  size: number;
}

/** How full everything was, in even steps over the run. */
export interface Samples {
  /** Number of the first sample here. At 0, a new run begins. */
  from: number;
  /**
   * What the numbers of a sample are: waiting, with a worker and finished for
   * each block, then the number on each link and in use in each pool.
   */
  blocks: string[];
  links: string[];
  pools: string[];
  values: Uint32Array;
}

/** The same shape as `Motion` in @jamlong/renderer, which explains it. */
export interface Motion {
  rate: number;
  elements: string[];
  types: string[];
  run: number;
  inUse: Record<string, number>;
  staff: Record<string, number>;
  down: string[];
  values: Float32Array;
}

/** As in `sim_core::engine::What`, in the same order. */
export const logKinds = [
  "arrives",
  "nextArrival",
  "enters",
  "starts",
  "workTime",
  "done",
  "blocked",
  "leaves",
  "copied",
  "packed",
  "unpacked",
  "usedUp",
  "pickedUp",
  "putDown",
  "timed",
  "opens",
  "closes",
  "givesUp",
  "stops",
  "goesOn",
  "changes",
  "breaks",
  "repaired",
  "writes",
  "yes",
  "no",
] as const;
export type LogKind = (typeof logKinds)[number];

export interface LogQuery {
  kinds: LogKind[];
  /** Only this block, or everything inside this subsystem. */
  element: string | null;
  /** Only lines with this text, or the name of their object. */
  find: string;
  /** Only about this order. */
  number?: number | undefined;
  most: number;
}

export interface LogLine {
  /** Its number, from the start of the run. */
  line: number;
  time: number;
  element: string;
  kind: LogKind;
  /** The order that it is about, from 1. */
  number: number;
  /** Seconds, or how many orders for a load. */
  seconds: number;
  /** Whether it is about a load of orders. */
  load: boolean;
  /** What logic wrote. */
  text?: string;
}

export interface Frame {
  status: RunStatus;
  /** The name that `load` gave it. */
  run?: string;
  /** Seconds since the start of the run. */
  time: number;
  blocks: Record<string, LiveBlock>;
  /** Orders on their way. */
  links: Record<string, number>;
  /** How many set out on each link so far. */
  trips: Record<string, number>;
  pools: Record<string, LivePool>;
  /** Computing without a pause up to this time, for a jump or an edit. */
  goal?: number;
  /** Samples that were taken since the last frame. */
  samples?: Samples;
  /** Totals, once the run has finished or stopped. */
  results?: Results;
  /** Why the run could not go on. */
  problems: Diagnostic[];
  /** Why the run stopped by itself, until it goes on. */
  hit?: Hit;
  /** Real milliseconds that the last fast-forward took. */
  took?: number;
}

/** As in `sim_experiments::Summary`. */
export interface Results {
  created: Kpi;
  left: Kpi;
  /** Those that became a part of another one, if any. */
  used?: Kpi;
  /** Those that gave up and left, if any. */
  lost?: Kpi;
  timeInSystem: Kpi;
  mostWaiting: Kpi;
  utilisation: Kpi | null;
  blocks: BlockResults[];
  /** Each Downtime. Absent without any. */
  outages?: OutageResults[];
  /** Absent without any. */
  types?: TypeResults[];
  /** What logic counted and recorded. Absent without any. */
  tallies?: TallyResults[];
}

export interface TallyResults {
  block: string;
  name: string;
  count: Kpi;
  /** The average. Absent if it was only counted. */
  value?: Kpi;
}

export interface OutageResults {
  id: string;
  count: Kpi;
  /** Share of the time, from 0 to 1. */
  down: Kpi;
}

export interface TypeResults {
  id: string;
  created: Kpi;
  left: Kpi;
  timeInSystem: Kpi;
}

export interface BlockResults {
  id: string;
  entered: Kpi;
  averageWaiting: Kpi;
  waitingTime: Kpi;
  gaveUp?: Kpi;
  timed?: Kpi;
  utilisation: Kpi | null;
}

export interface Kpi {
  mean: number | null;
  halfWidth: number | null;
}

export type ToWorker =
  | { type: "check"; id: number; model: string; layout: string }
  | { type: "load"; model: string; layout: string; run: string }
  | { type: "log"; id: number; query: LogQuery }
  | { type: "logic"; id: number; model: string; block: string; logic: string }
  | {
      type: "try";
      id: number;
      model: string;
      layout: string;
      block: string;
    }
  | { type: "branches"; id: number; block: string }
  | {
      type: "scenarios";
      id: number;
      model: string;
      layout: string;
      experiments: string;
    }
  | {
      type: "evaluate";
      id: number;
      experiments: string;
      tests: string;
      outcomes: string;
    }
  | { type: "stops"; stops: Stop[] }
  | { type: "about"; id: number; number: number }
  | { type: "number"; id: number; slot: number; generation: number }
  | { type: "command"; command: Command };

export type FromWorker =
  /** The hash of a short built-in run, to compare engines. */
  | { type: "ready"; hash: string }
  /** To a question with this ID. */
  | { type: "answer"; id: number; answer: unknown }
  | { type: "motion"; motion: Motion | null }
  | { type: "frame"; frame: Frame };

/** The engine as WASM in a Web Worker. */
export class WorkerHost implements EngineHost {
  readonly #worker: Worker;
  readonly #listeners = new Set<(frame: Frame) => void>();
  readonly #watchers = new Set<(motion: Motion | null) => void>();
  /** Kept for a floor that opens later. */
  #motion: Motion | null = null;
  readonly #waiting = new Map<number, (answer: never) => void>();
  #next = 0;
  readonly selfCheck: Promise<string>;

  constructor(worker: Worker) {
    this.#worker = worker;
    let ready = (_hash: string) => {};
    this.selfCheck = new Promise((resolve) => {
      ready = resolve;
    });
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === "frame") {
        for (const listener of this.#listeners) listener(data.frame);
      } else if (data.type === "ready") {
        ready(data.hash);
      } else if (data.type === "motion") {
        this.#motion = data.motion;
        for (const watcher of this.#watchers) watcher(data.motion);
      } else {
        this.#waiting.get(data.id)?.(data.answer as never);
        this.#waiting.delete(data.id);
      }
    };
  }

  check(model: ModelDocument, layout: LayoutDocument) {
    return this.#ask<Diagnostic[]>((id) => ({
      ...{ type: "check", id },
      ...texts(model, layout),
    }));
  }

  log(query: LogQuery) {
    return this.#ask<LogLine[]>((id) => ({ type: "log", id, query }));
  }

  describeLogic(model: ModelDocument, block: string, logic: Logic) {
    return this.#ask<LogicDescription | null>((id) => ({
      ...{ type: "logic", id, block },
      model: JSON.stringify(model),
      logic: JSON.stringify(logic),
    }));
  }

  tryOut(model: ModelDocument, layout: LayoutDocument, block: string) {
    return this.#ask<Trial>((id) => ({
      ...{ type: "try", id, block },
      ...texts(model, layout),
    }));
  }

  branches(block: string) {
    return this.#ask<number[]>((id) => ({ type: "branches", id, block }));
  }

  checkExperiment(
    model: ModelDocument,
    layout: LayoutDocument,
    experiments: ExperimentsDocument,
  ) {
    return this.#ask<Diagnostic[][]>((id) => ({
      ...{ type: "scenarios", id },
      ...texts(model, layout),
      experiments: JSON.stringify(experiments),
    }));
  }

  evaluate(
    experiments: ExperimentsDocument,
    tests: TestsDocument | undefined,
    outcomes: string,
  ) {
    return this.#ask<Evaluation | null>((id) => ({
      ...{ type: "evaluate", id, outcomes },
      experiments: JSON.stringify(experiments),
      tests: JSON.stringify(tests ?? { schemaVersion: 1 }),
    }));
  }

  stopAt(stops: Stop[]) {
    this.#send({ type: "stops", stops });
  }

  about(number: number) {
    return this.#ask<About | null>((id) => ({ type: "about", id, number }));
  }

  numberOf(slot: number, generation: number) {
    return this.#ask<number>((id) => {
      return { type: "number", id, slot, generation };
    });
  }

  #ask<T>(message: (id: number) => ToWorker) {
    const id = this.#next++;
    this.#send(message(id));
    return new Promise<T>((resolve) => this.#waiting.set(id, resolve));
  }

  load(model: ModelDocument, layout: LayoutDocument, run: string) {
    this.#send({ type: "load", run, ...texts(model, layout) });
  }

  command(command: Command) {
    this.#send({ type: "command", command });
  }

  onFrame(listener: (frame: Frame) => void) {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  onMotion(watcher: (motion: Motion | null) => void) {
    this.#watchers.add(watcher);
    watcher(this.#motion);
    return () => void this.#watchers.delete(watcher);
  }

  close() {
    this.#worker.terminate();
  }

  #send(message: ToWorker) {
    this.#worker.postMessage(message);
  }
}

const texts = (model: ModelDocument, layout: LayoutDocument) => ({
  model: JSON.stringify(model),
  layout: JSON.stringify(layout),
});

/** Starts the engine in a worker of its own. */
export const openEngine = (): EngineHost =>
  new WorkerHost(
    new Worker(new URL("./engine.worker.ts", import.meta.url), {
      type: "module",
    }),
  );

export { describe } from "./words";
