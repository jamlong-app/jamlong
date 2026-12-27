import type {
  Diagnostic,
  LayoutDocument,
  ModelDocument,
} from "@jamlong/schema-types";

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
  close(): void;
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
] as const;
export type LogKind = (typeof logKinds)[number];

export interface LogQuery {
  kinds: LogKind[];
  /** Only this block, or everything inside this subsystem. */
  element: string | null;
  /** Only lines with this text, or the name of their object. */
  find: string;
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
  pools: Record<string, LivePool>;
  /** Computing without a pause up to this time, for a jump or an edit. */
  goal?: number;
  /** Samples that were taken since the last frame. */
  samples?: Samples;
  /** Totals, once the run has finished or stopped. */
  results?: Results;
  /** Why the run could not go on. */
  problems: Diagnostic[];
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
  | { type: "command"; command: Command };

export type FromWorker =
  /** The hash of a short built-in run, to compare engines. */
  | { type: "ready"; hash: string }
  | { type: "checked"; id: number; problems: Diagnostic[] }
  | { type: "log"; id: number; lines: LogLine[] }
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
        const answer = data.type === "log" ? data.lines : data.problems;
        this.#waiting.get(data.id)?.(answer as never);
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
