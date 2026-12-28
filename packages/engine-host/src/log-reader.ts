// Asks for older lines of a log. The engine drops them, and a second one in its
// own worker runs the model again to get them back.
import type { LogLine, LogQuery } from "./index";

export interface Source {
  model: string;
  layout: string;
}

/** `count` is how many lines the run has written so far. */
export type ToReader =
  | { type: "page"; id: number; source: Source; query: LogQuery; count: number }
  | { type: "read"; id: number; source: Source; query: LogQuery; count: number }
  /** The part was taken, so the next one can come. */
  | { type: "next" };

export type FromReader =
  | { type: "progress"; id: number; share: number }
  | { type: "part"; id: number; lines: LogLine[] }
  | { type: "page"; id: number; lines: LogLine[] }
  | { type: "read"; id: number }
  | { type: "failed"; id: number; message: string };

interface Task {
  id: number;
  take?: (lines: LogLine[]) => void;
  /** Null if it was cancelled or failed. */
  end: (lines: LogLine[] | null) => void;
}

export class LogReader {
  readonly #open: () => Worker;
  /** Opened when somebody asks for the first time. */
  #worker: Worker | null = null;
  #next = 0;
  #task: Task | null = null;
  readonly #listeners = new Set<(share: number | null) => void>();

  constructor(open: () => Worker) {
    this.#open = open;
  }

  onProgress(listener: (share: number | null) => void) {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  /** The newest first. Null if another question came first, or it failed. */
  page(source: Source, query: LogQuery, count: number) {
    return this.#ask((id) => ({ type: "page", id, source, query, count }));
  }

  async read(
    source: Source,
    query: LogQuery,
    count: number,
    take: (lines: LogLine[]) => void,
  ) {
    const done = await this.#ask(
      (id) => ({ type: "read", id, source, query, count }),
      take,
    );
    return done !== null;
  }

  #ask(message: (id: number) => ToReader, take?: Task["take"]) {
    this.#end(null);
    const id = this.#next++;
    this.#worker ??= this.#start();
    this.#worker.postMessage(message(id));
    return new Promise<LogLine[] | null>((end) => {
      this.#task = { id, end, ...(take && { take }) };
    });
  }

  #start(): Worker {
    const worker = this.#open();
    worker.onmessage = ({ data }: MessageEvent<FromReader>) => {
      const task = this.#task;
      // It may still finish a part of an earlier question.
      if (!task || data.id !== task.id) return;
      if (data.type === "progress") this.#tell(data.share);
      else if (data.type === "part") {
        task.take?.(data.lines);
        worker.postMessage({ type: "next" } satisfies ToReader);
      } else if (data.type === "failed") {
        console.error(data.message);
        this.cancel();
      } else this.#end(data.type === "page" ? data.lines : []);
    };
    worker.onerror = () => this.cancel();
    return worker;
  }

  #end(lines: LogLine[] | null) {
    const task = this.#task;
    this.#task = null;
    if (!task) return;
    this.#tell(null);
    task.end(lines);
  }

  #tell(share: number | null) {
    for (const listener of this.#listeners) listener(share);
  }

  /** The worker goes too, with all the memory that it took. */
  cancel() {
    this.#worker?.terminate();
    this.#worker = null;
    this.#end(null);
  }

  close() {
    this.cancel();
  }
}
