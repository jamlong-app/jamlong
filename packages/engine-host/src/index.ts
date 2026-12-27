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
   * same period up to the same time.
   */
  load(model: ModelDocument, layout: LayoutDocument): void;
  command(command: Command): void;
  onFrame(listener: (frame: Frame) => void): () => void;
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
}

export interface Frame {
  status: RunStatus;
  /** Seconds since the start of the run. */
  time: number;
  blocks: Record<string, LiveBlock>;
  /** Orders on their way. */
  links: Record<string, number>;
  /** Workers in use. */
  pools: Record<string, number>;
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
  timeInSystem: Kpi;
  blocks: BlockResults[];
}

export interface BlockResults {
  id: string;
  entered: Kpi;
  averageWaiting: Kpi;
  waitingTime: Kpi;
  utilisation: Kpi | null;
}

export interface Kpi {
  mean: number | null;
  halfWidth: number | null;
}

export type ToWorker =
  | { type: "check"; id: number; model: string; layout: string }
  | { type: "load"; model: string; layout: string }
  | { type: "command"; command: Command };

export type FromWorker =
  /** The hash of a short built-in run, to compare engines. */
  | { type: "ready"; hash: string }
  | { type: "checked"; id: number; problems: Diagnostic[] }
  | { type: "frame"; frame: Frame };

/** The engine as WASM in a Web Worker. */
export class WorkerHost implements EngineHost {
  readonly #worker: Worker;
  readonly #listeners = new Set<(frame: Frame) => void>();
  readonly #waiting = new Map<number, (problems: Diagnostic[]) => void>();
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
      } else {
        this.#waiting.get(data.id)?.(data.problems);
        this.#waiting.delete(data.id);
      }
    };
  }

  check(model: ModelDocument, layout: LayoutDocument) {
    const id = this.#next++;
    this.#send({ type: "check", id, ...texts(model, layout) });
    return new Promise<Diagnostic[]>((resolve) =>
      this.#waiting.set(id, resolve),
    );
  }

  load(model: ModelDocument, layout: LayoutDocument) {
    this.#send({ type: "load", ...texts(model, layout) });
  }

  command(command: Command) {
    this.#send({ type: "command", command });
  }

  onFrame(listener: (frame: Frame) => void) {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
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
