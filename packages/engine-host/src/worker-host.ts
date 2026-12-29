// The engine as WASM in a Web Worker. If it crashes, another one takes over.
import type {
  Diagnostic,
  ExperimentsDocument,
  FunctionLogic,
  LayoutDocument,
  Logic,
  LogicStep,
  ModelDocument,
  SharedFunction,
  TestsDocument,
} from "@jamlong/schema-types";
import type {
  About,
  Command,
  CostBridge,
  CostReports,
  EngineHost,
  Evaluation,
  Frame,
  FromWorker,
  LogicDescription,
  LogicTimes,
  LogLine,
  LogQuery,
  Measured,
  Motion,
  RunCosts,
  Stop,
  ToWorker,
  Trial,
  ValueDescription,
  ValueQuestion,
} from "./index";
import { type EngineLimits, standardLimits } from "./limits";
import { LogReader } from "./log-reader";

/** How often to ask whether the engine is still there, and when to worry. */
const PING_MS = 1000;
const SILENT_MS = 2000;
/** WASM has 4 GB, but browsers can refuse memory long before. */
const LARGE = 2 ** 30;

const messages = {
  memory:
    "The engine ran out of memory and started again. Let fewer entities be in the model at once",
  crash: "The engine stopped unexpectedly and started again",
  ended: "You stopped the engine, and it started again",
  broken: "The engine failed to load. Load the page again",
};

interface Question {
  answer: (answer: never) => void;
  /** Ends it without an engine. */
  give: (why: string) => void;
}

export class WorkerHost implements EngineHost {
  readonly #open: () => Worker;
  #worker: Worker;
  /** Whether this worker has loaded the engine. */
  #isReady = false;
  /** Why there is no engine, and there will be none. */
  #broken = "";
  readonly #listeners = new Set<(frame: Frame) => void>();
  readonly #watchers = new Set<(motion: Motion | null) => void>();
  readonly #silence = new Set<(isSilent: boolean) => void>();
  /** Kept for a floor that opens later. */
  #motion: Motion | null = null;
  #frame: Frame | null = null;
  readonly #waiting = new Map<number, Question>();
  #next = 0;
  /** What another worker has to know. */
  #speed: Command | null = null;
  #stops: Stop[] = [];
  #limits: EngineLimits = standardLimits;
  /** The model that runs, for older lines of the log. */
  #source = { model: "", layout: "" };
  readonly #reader: LogReader;
  /** When it was asked whether it is there, until it says so. */
  #asked: number | null = null;
  #isSilent = false;
  readonly #timer: ReturnType<typeof setInterval>;
  readonly selfCheck: Promise<string>;
  #ready = (_hash: string) => {};

  constructor(open: () => Worker, openReader: () => Worker) {
    this.#open = open;
    this.#reader = new LogReader(openReader);
    this.selfCheck = new Promise((resolve) => {
      this.#ready = resolve;
    });
    this.#worker = this.#start();
    this.#timer = setInterval(() => this.#ping(), PING_MS);
  }

  #start(): Worker {
    this.#isReady = false;
    this.#asked = null;
    const worker = this.#open();
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (worker === this.#worker) this.#take(data);
    };
    const fail = () => {
      if (worker === this.#worker) this.#fail(messages.crash);
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    return worker;
  }

  #take(data: FromWorker) {
    if (data.type === "frame") {
      this.#frame = data.frame;
      for (const listener of this.#listeners) listener(data.frame);
    } else if (data.type === "ready") {
      this.#isReady = true;
      this.#ready(data.hash);
    } else if (data.type === "motion") {
      this.#show(data.motion);
    } else if (data.type === "pong") {
      this.#asked = null;
      this.#setSilent(false);
    } else if (data.type === "crashed") {
      console.error(data.message, `${Math.round(data.bytes / 2 ** 20)} MB`);
      this.#fail(data.bytes > LARGE ? messages.memory : messages.crash);
    } else {
      this.#waiting.get(data.id)?.answer(data.answer as never);
      this.#waiting.delete(data.id);
    }
  }

  #show(motion: Motion | null) {
    this.#motion = motion;
    for (const watcher of this.#watchers) watcher(motion);
  }

  /** Ends all that waits for the engine, and opens another one. */
  #fail(why: string) {
    this.#worker.terminate();
    this.#setSilent(false);
    // One that never loaded would only fail again.
    if (this.#isReady) {
      this.#worker = this.#start();
      if (this.#speed) this.command(this.#speed);
      this.#send({ type: "limits", limits: this.#limits });
      this.#send({ type: "stops", stops: this.#stops });
    } else {
      this.#broken = messages.broken;
    }
    const message = this.#broken || why;
    const before = this.#frame;
    if (before && before.status !== "ready") {
      const element = fullest(before);
      const problem = { severity: "error" as const, message };
      const frame: Frame = {
        ...before,
        status: "failed",
        problems: [{ ...problem, ...(element && { element }) }],
      };
      delete frame.goal;
      delete frame.log;
      delete frame.samples;
      this.#take({ type: "frame", frame });
      this.#show(null);
    }
    const all = [...this.#waiting.values()];
    this.#waiting.clear();
    for (const { give } of all) give(message);
  }

  #ping() {
    const now = performance.now();
    if (this.#asked !== null) {
      if (now - this.#asked > SILENT_MS) this.#setSilent(true);
      return;
    }
    const { status, goal } = this.#frame ?? {};
    const isBusy = status === "running" || goal !== undefined;
    // Loading depends on the network, and has its own message.
    if (!this.#isReady || !(isBusy || this.#waiting.size > 0)) return;
    this.#asked = now;
    this.#send({ type: "ping" });
  }

  #setSilent(isSilent: boolean) {
    if (isSilent === this.#isSilent) return;
    this.#isSilent = isSilent;
    for (const listener of this.#silence) listener(isSilent);
  }

  onSilence(listener: (isSilent: boolean) => void) {
    this.#silence.add(listener);
    return () => void this.#silence.delete(listener);
  }

  restart() {
    this.#fail(messages.ended);
  }

  limit(limits: EngineLimits) {
    this.#limits = limits;
    this.#send({ type: "limits", limits });
  }

  check(model: ModelDocument, layout: LayoutDocument) {
    return this.#ask<Diagnostic[]>(
      (id) => ({ ...{ type: "check", id }, ...texts(model, layout) }),
      problem,
    );
  }

  async log(query: LogQuery) {
    const { lines, isAll } = await this.#ask<{
      lines: LogLine[];
      isAll: boolean;
    }>(
      (id) => ({ type: "log", id, query }),
      () => ({ lines: [], isAll: true }),
    );
    const count = this.#frame?.log?.count ?? 0;
    if (isAll || !query.all || count === 0) return lines;
    return (await this.#reader.page(this.#source, query, count)) ?? lines;
  }

  readLog(query: LogQuery, take: (lines: LogLine[]) => void) {
    const count = this.#frame?.log?.count ?? 0;
    return this.#reader.read(this.#source, query, count, take);
  }

  cancelReading() {
    this.#reader.cancel();
  }

  onReading(listener: (share: number | null) => void) {
    return this.#reader.onProgress(listener);
  }

  describeLogic(model: ModelDocument, block: string, logic: Logic) {
    return this.#ask<LogicDescription | null>(
      (id) => ({
        ...{ type: "logic", id, block },
        model: JSON.stringify(model),
        logic: JSON.stringify(logic),
      }),
      () => null,
    );
  }

  describeFunction(model: ModelDocument, of: string, it: SharedFunction) {
    return this.#ask<LogicDescription<LogicStep[]> | null>(
      (id) => ({
        ...{ type: "function", id, of },
        model: JSON.stringify(model),
        it: JSON.stringify(it),
      }),
      () => null,
    );
  }

  describePart(
    model: ModelDocument,
    state: string,
    setting: string,
    logic: FunctionLogic,
  ) {
    return this.#ask<LogicDescription<LogicStep[]> | null>(
      (id) => ({
        ...{ type: "part", id, state, setting },
        model: JSON.stringify(model),
        logic: JSON.stringify(logic),
      }),
      () => null,
    );
  }

  describeValue(
    { schemaVersion, attributes, parameters }: ModelDocument,
    value: ValueQuestion,
  ) {
    // The rest of a large model would only take time.
    const known = { schemaVersion, name: "", attributes, parameters };
    return this.#ask<ValueDescription | null>(
      (id) => ({
        ...{ type: "value", id, model: JSON.stringify(known) },
        ...value,
      }),
      () => null,
    );
  }

  timeLogic(model: ModelDocument, layout: LayoutDocument) {
    return this.#ask<LogicTimes>(
      (id) => ({ ...{ type: "time", id }, ...texts(model, layout) }),
      (why) => ({ problems: problem(why) }),
    );
  }

  tryOut(model: ModelDocument, layout: LayoutDocument, block: string) {
    return this.#ask<Trial>(
      (id) => ({ ...{ type: "try", id, block }, ...texts(model, layout) }),
      (why) => ({
        ...{ problems: problem(why), began: false },
        ...{ time: 0, finished: 0, branches: [] },
      }),
    );
  }

  branches(block: string) {
    return this.#ask<number[]>(
      (id) => ({ type: "branches", id, block }),
      () => [],
    );
  }

  checkExperiment(
    model: ModelDocument,
    layout: LayoutDocument,
    experiments: ExperimentsDocument,
  ) {
    return this.#ask<Diagnostic[][]>(
      (id) => ({
        ...{ type: "scenarios", id },
        ...texts(model, layout),
        experiments: JSON.stringify(experiments),
      }),
      (why) => [problem(why)],
    );
  }

  evaluate(
    experiments: ExperimentsDocument,
    tests: TestsDocument | undefined,
    outcomes: string,
  ) {
    return this.#ask<Evaluation | null>(
      (id) => ({
        ...{ type: "evaluate", id, outcomes },
        experiments: JSON.stringify(experiments),
        tests: JSON.stringify(tests ?? { schemaVersion: 4 }),
      }),
      () => null,
    );
  }

  stopAt(stops: Stop[]) {
    this.#stops = stops;
    this.#send({ type: "stops", stops });
  }

  about(number: number) {
    return this.#ask<About | null>(
      (id) => ({ type: "about", id, number }),
      () => null,
    );
  }

  statistics() {
    return this.#ask<Measured | null>(
      (id) => ({ type: "statistics", id }),
      () => null,
    );
  }

  costs() {
    return this.#ask<CostReports | null>(
      (id) => ({ type: "costs", id }),
      () => null,
    );
  }

  compareCosts(before: RunCosts, after: RunCosts, worth: number) {
    return this.#ask<CostBridge | null>(
      (id) => ({
        ...{ type: "compare", id, worth },
        before: JSON.stringify(before),
        after: JSON.stringify(after),
      }),
      () => null,
    );
  }

  numberOf(slot: number, generation: number) {
    return this.#ask<number>(
      (id) => ({ type: "number", id, slot, generation }),
      () => 0,
    );
  }

  /** `otherwise` is the answer without an engine. */
  #ask<T>(message: (id: number) => ToWorker, otherwise: (why: string) => T) {
    if (this.#broken) return Promise.resolve(otherwise(this.#broken));
    const id = this.#next++;
    this.#send(message(id));
    return new Promise<T>((answer) => {
      const give = (why: string) => answer(otherwise(why));
      this.#waiting.set(id, { answer, give });
    });
  }

  load(model: ModelDocument, layout: LayoutDocument, run: string) {
    this.#source = texts(model, layout);
    this.#send({ type: "load", run, ...this.#source });
  }

  command(command: Command) {
    if (command.do === "speed") this.#speed = command;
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
    clearInterval(this.#timer);
    this.#reader.close();
    this.#worker.terminate();
  }

  #send(message: ToWorker) {
    if (!this.#broken) this.#worker.postMessage(message);
  }
}

const problem = (message: string): Diagnostic[] => [
  { severity: "error", message },
];

/** The object with the longest line, if it is long. */
function fullest({ blocks }: Frame): string | undefined {
  let found: string | undefined;
  let most = 10_000;
  for (const [id, { waiting, finished }] of Object.entries(blocks)) {
    if (waiting + finished <= most) continue;
    most = waiting + finished;
    found = id;
  }
  return found;
}

const texts = (model: ModelDocument, layout: LayoutDocument) => ({
  model: JSON.stringify(model),
  layout: JSON.stringify(layout),
});

/** Starts the engine in a worker of its own. */
export const openEngine = (): EngineHost =>
  new WorkerHost(
    () =>
      new Worker(new URL("./engine.worker.ts", import.meta.url), {
        type: "module",
      }),
    () =>
      new Worker(new URL("./log.worker.ts", import.meta.url), {
        type: "module",
      }),
  );
