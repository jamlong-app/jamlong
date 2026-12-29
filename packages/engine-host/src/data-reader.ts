// Asks for data outside the model. A worker of its own reads it, so a large file
// never holds up the page or a run. The desktop app will bring its own reader.
import type { DatabaseSystem } from "@jamlong/schema-types";
import { type Copied, DataError, type DataProblem, type Outside } from "./data";

export {
  type Copied,
  DataError,
  type DataProblem,
  FIRST_ROWS,
  type Outside,
  type OutsideColumn,
  type OutsideTable,
} from "./data";

type Question =
  | { do: "open"; key: string; system: DatabaseSystem; files: File[] }
  | { do: "copy"; key: string; table: string; where: string }
  | { do: "close"; key: string };
export type ToData = Question & { id: number };
export type FromData =
  | { id: number; gives: Outside | Copied | null }
  | { id: number; problem: DataProblem };

interface Asked {
  give: (value: never) => void;
  fail: (error: DataError) => void;
}

/** A condition can be such that SQLite never ends. */
const LONGEST_MS = 60_000;

export class DataReader {
  readonly #open: () => Worker;
  /** Opened when somebody asks for the first time. */
  #worker: Worker | null = null;
  #next = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #asked = new Map<number, Asked>();

  constructor(open: () => Worker) {
    this.#open = open;
  }

  /** Opens files under a key of the caller, in place of what it had. */
  open(key: string, system: DatabaseSystem, files: File[]): Promise<Outside> {
    return this.#ask({ do: "open", key, system, files });
  }

  copy(key: string, table: string, where: string): Promise<Copied> {
    return this.#ask({ do: "copy", key, table, where });
  }

  close(key: string): Promise<void> {
    return this.#worker ? this.#ask({ do: "close", key }) : Promise.resolve();
  }

  #ask<T>(question: Question): Promise<T> {
    this.#worker ??= this.#start();
    const id = this.#next++;
    this.#worker.postMessage({ ...question, id } satisfies ToData);
    return new Promise<T>((give, fail) => {
      this.#asked.set(id, { give, fail });
      this.#wait();
    });
  }

  /** Counts from the last answer, since questions wait for each other. */
  #wait() {
    clearTimeout(this.#timer);
    if (this.#asked.size === 0) return;
    this.#timer = setTimeout(() => this.#end({ is: "tooSlow" }), LONGEST_MS);
  }

  #start(): Worker {
    const worker = this.#open();
    worker.onmessage = ({ data }: MessageEvent<FromData>) => {
      const asked = this.#asked.get(data.id);
      this.#asked.delete(data.id);
      this.#wait();
      if ("problem" in data) asked?.fail(new DataError(data.problem));
      else asked?.give(data.gives as never);
    };
    worker.onerror = ({ message }) =>
      this.#end({ is: "failed", says: message });
    return worker;
  }

  /** Everything that was open is gone with the worker. */
  #end(problem: DataProblem) {
    this.#worker?.terminate();
    this.#worker = null;
    clearTimeout(this.#timer);
    const all = [...this.#asked.values()];
    this.#asked.clear();
    for (const { fail } of all) fail(new DataError(problem));
  }
}

export const openData = () =>
  new DataReader(
    () =>
      new Worker(new URL("./data.worker.ts", import.meta.url), {
        type: "module",
      }),
  );
