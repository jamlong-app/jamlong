import type {
  Diagnostic,
  Dimension,
  ExperimentsDocument,
  FunctionLogic,
  Hook,
  LayoutDocument,
  Logic,
  LogicStep,
  ModelDocument,
  SharedFunction,
  TestsDocument,
} from "@jamlong/schema-types";
import type { Evaluation } from "./experiment";
import type { EngineLimits } from "./limits";
import type { LogKind } from "./log-kinds";

export * from "./experiment";
export * from "./limits";
export * from "./log-kinds";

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
  /**
   * What happened in the run so far, the newest first. The engine keeps only the
   * last lines of a long run. With `query.all`, older ones come from running it
   * again, which can take a while.
   */
  log(query: LogQuery): Promise<LogLine[]>;
  /**
   * Hands over every line that fits, the oldest first and part by part. False if
   * it was cancelled or failed.
   */
  readLog(query: LogQuery, take: (lines: LogLine[]) => void): Promise<boolean>;
  /** Ends what `log` and `readLog` do with older lines. */
  cancelReading(): void;
  /** How far it is with older lines, from 0 to 1. Null when it is done. */
  onReading(listener: (share: number | null) => void): () => void;
  /** How much the engine takes on. */
  limit(limits: EngineLimits): void;
  /**
   * Tells when the engine has not answered for some seconds, and when it answers
   * again. It may be busy with something large.
   */
  onSilence(listener: (isSilent: boolean) => void): () => void;
  /** Ends whatever the engine does, and opens another one. The run is gone. */
  restart(): void;
  /** Resolves to the hash of a short built-in run, the same on every platform. */
  readonly selfCheck: Promise<string>;
  /** Both views of some logic for a block, and its problems. */
  describeLogic(
    model: ModelDocument,
    block: string,
    logic: Logic,
  ): Promise<LogicDescription | null>;
  /** The same for a function of the model with that ID. */
  describeFunction(
    model: ModelDocument,
    id: string,
    it: SharedFunction,
  ): Promise<LogicDescription<LogicStep[]> | null>;
  /**
   * The same for what runs in a state of the model. `setting` says where it
   * stands there, such as `enter` or `arrows.0.steps`.
   */
  describePart(
    model: ModelDocument,
    state: string,
    setting: string,
    logic: FunctionLogic,
  ): Promise<LogicDescription<LogicStep[]> | null>;
  /** What is wrong with the value of a setting, or how it varies. */
  describeValue(
    model: ModelDocument,
    value: ValueQuestion,
  ): Promise<ValueDescription | null>;
  /** Runs a model apart from the run there is, and measures its logic. */
  timeLogic(model: ModelDocument, layout: LayoutDocument): Promise<LogicTimes>;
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
  /** What the run measured up to now. Null without a run. */
  statistics(): Promise<Measured | null>;
  /** Every report on what it cost up to now. Null if nothing costs anything. */
  costs(): Promise<CostReports | null>;
  /**
   * Where one run cost more or less than another. One unit of the money of the
   * first is worth `worth` in that of the second.
   */
  compareCosts(
    before: RunCosts,
    after: RunCosts,
    worth: number,
  ): Promise<CostBridge | null>;
  /** The number of the order in a slot of `Motion`. 0 once it has left. */
  numberOf(slot: number, generation: number): Promise<number>;
  close(): void;
}

/** A place where the run stops, right after the event. All parts must fit. */
export interface Stop {
  /** A block or a link. */
  element?: string;
  kinds: LogKind[];
  /** Of an entity. */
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

/** A limit of `EngineLimits` that a run came to. */
export interface Full {
  what: "orders" | "events";
  most: number;
  /** Where most orders are, or where most of them came in. */
  element: string;
  /** Whether it was a fast-forward. */
  wasFast: boolean;
}

export interface About {
  number: number;
  load: boolean;
  /** Seconds since the start of the run. */
  created: number;
  rush: boolean;
  type: string | null;
  state: string | null;
  /** Yes or no is a boolean, and a text or a choice is a string. */
  attributes: Record<string, number | boolean | string>;
  /** Null while it is part of a load. */
  seen: {
    element: string;
    place: "waiting" | "working" | "finished" | "travelling";
    index: number;
    slot: number;
    generation: number;
  } | null;
}

/** A value that somebody types. */
export interface ValueQuestion {
  text: string;
  dimension: Dimension;
  /** Whether it is a number of orders. */
  whole: boolean;
  /** Whether it can depend on an entity. */
  asksOrder: boolean;
}

/** As in `sim_compiler::value::Description`. */
export interface ValueDescription {
  problem: string | null;
  /** Null if it is always the same, or if it depends on the entity. */
  spread: ValueSpread | null;
}

/** How a value varies, in seconds, metres or metres a second. */
export interface ValueSpread {
  average: number;
  /** Half of all values are not above it. */
  half: number;
  /** 95% of all values are not above it. */
  most: number;
  isEstimate: boolean;
  /** The share that would be below 0. */
  below: number;
  /** Those are drawn again. Otherwise they count as 0. */
  isRedrawn: boolean;
  /** All values in between can come as well. */
  isSmooth: boolean;
  end: number;
  /** Values with their heights, from 0 to 1. */
  points: [number, number][];
}

/** As in `sim_compiler::logic::Description`. */
export interface LogicDescription<
  S = Extract<Logic, { steps: unknown }>["steps"],
> {
  /** Null if it has steps that a script cannot do. */
  script: string | null;
  /** Null if it does what steps cannot show. */
  steps: S | null;
  /** Why one of the two is null. */
  why: string | null;
  hasComments: boolean;
  problems: Diagnostic[];
  /** What formulas can read, such as `entity.lines`. */
  fields: string[];
}

/** As in `sim_experiments::Timing`, or what stopped it. */
export type LogicTimes =
  | { problems: Diagnostic[] }
  | {
      problems: null;
      /** Of one whole run on average, in milliseconds of this computer. */
      total: number;
      /** How often it ran for that. */
      repeats: number;
      /** Simulated seconds. */
      simulated: number;
      /** Whether it came to the end of the model. */
      ended: boolean;
      events: number;
      /** The one that took longest comes first. */
      logic: LogicTime[];
    };

export interface LogicTime {
  /** The full ID of the object. */
  element: string;
  hook: Hook;
  /** How often it ran in one run of the model. */
  runs: number;
  /** In milliseconds, for all of them together. */
  time: number;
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
  /** The number of the schedule now, or 1 while a Downtime goes on. */
  level: number;
}

export interface LivePool {
  used: number;
  /** Share of the time so far. */
  share: number;
  /** How many there are now. */
  size: number;
}

export interface LiveState {
  /** How many orders are in it now, or in those inside it. */
  now: number;
  /** How often each of its arrows was taken so far. */
  taken: number[];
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
  /** Types of orders, and then their states. */
  types: string[];
  run: number;
  inUse: Record<string, number>;
  staff: Record<string, number>;
  down: string[];
  values: Float32Array;
  vehicles: Float64Array;
}

export interface LogQuery {
  kinds: LogKind[];
  /** Only this block, or everything inside this subsystem. */
  element: string | null;
  /** Only lines with this text, or the name of their object. */
  find: string;
  /** Only about this entity. */
  number?: number | undefined;
  most: number;
  /** Only lines before this one. */
  before?: number | undefined;
  /** Only lines after this one, and the first of them. */
  after?: number | undefined;
  /** Also those that the engine has dropped. */
  all?: boolean;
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
  /** What logic wrote, or the state that the order came to. */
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
  /** Those of all types of orders. Absent without any. */
  states?: Record<string, LiveState>;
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
  /** The limit at which it paused, until it goes on. */
  full?: Full;
  /**
   * Present if there are too many orders on links and in storages to show all:
   * how many of them show, and how many there are.
   */
  drawn?: { shown: number; moving: number; stored: number };
  log?: {
    /** Number of the oldest line that the engine still has. */
    first: number;
    /** How many lines there were. */
    count: number;
    /** Events in each real second. */
    rate: number;
  };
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
  pools: PoolResults[];
  /** Each Downtime. Absent without any. */
  outages?: OutageResults[];
  /** Each Fleet. Absent without any. */
  fleets?: FleetResults[];
  /** Each conveyor. Absent without any. */
  storages?: StorageResults[];
  belts?: BeltResults[];
  /** Absent without any. */
  types?: TypeResults[];
  /** Each state of the types. Absent without any. */
  states?: StateResults[];
  /** What logic counted and recorded. Absent without any. */
  tallies?: TallyResults[];
  /** What the model measures under names of its own. Absent without any. */
  statistics?: StatisticResults[];
  /** Absent if nothing in the model costs anything. */
  costs?: CostResults;
}

/** The kinds of cost, in the currency of the model. */
export interface CostKinds<T> {
  /** Workers at work. */
  work: T;
  /** Workers who are paid and have nothing to do. */
  idle: T;
  /** What each order or stop costs once. */
  orders: T;
  /** Orders for the time that they are there. */
  keep: T;
  total: T;
}
export type CostPart = keyof CostKinds<unknown>;

export interface CostResults extends CostKinds<Kpi> {
  /** For each order that left at a Sink. */
  each: Kpi;
  rows: (CostKinds<Kpi> & { id: string; budget?: number })[];
}

/** As in `sim_experiments::CostReports`. Shares are from 0 to 1. */
export interface CostReports {
  all: CostKinds<number>;
  finished: number;
  each: number | null;
  rows: (CostKinds<number> & { id: string })[];
  pareto: {
    /** So many make up 80% of the cost. */
    few: number;
    rows: { id: string; cost: number; share: number; together: number }[];
  };
  serve: (CostKinds<number> & {
    /** Null for orders without a type. */
    id: string | null;
    finished: number;
    /** Where, without the idle time. */
    at: { id: string; cost: number }[];
  })[];
  capacity: { rows: PaidHours[]; all: PaidHours; idleShare: number };
  /** `time` is in seconds since the start. */
  growth: (CostKinds<number> & { time: number })[];
  budget: { rows: BudgetRow[]; all: BudgetRow } | null;
}

export interface PaidHours {
  id: string;
  /** Hours. */
  paid: number;
  worked: number;
  share: number;
  work: number;
  idle: number;
}

export interface BudgetRow {
  id: string;
  budget: number;
  cost: number;
  difference: number;
  /** Of the budget. Null if that is 0. */
  share: number | null;
}

/** What a comparison needs of a run. */
export interface RunCosts {
  each: number | null;
  rows: { id: string; total: number }[];
}

/** As in `sim_experiments::BridgeReport`. */
export interface CostBridge {
  rows: { id: string; before: number; after: number; change: number }[];
  before: number;
  after: number;
  eachBefore: number | null;
  eachAfter: number | null;
}

export type Measured = Pick<Results, "statistics" | "tallies">;

export interface StatisticResults {
  id: string;
  /** Seconds, a number, a share from 0 to 1, or money. */
  shows: "time" | "number" | "share" | "money";
  /** The result, if it is a share or a formula. The others are absent then. */
  average: Kpi;
  orders?: Kpi;
  smallest?: Kpi;
  largest?: Kpi;
  /** Half, 90% and 95% stay below these. */
  below?: [Kpi, Kpi, Kpi];
  /** The share that stays within the target. Absent without one. */
  within?: Kpi;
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

export interface FleetResults {
  id: string;
  trips: Kpi;
  /** Seconds. */
  waitingTime: Kpi;
  /** Metres of all vehicles together, without and with a load. */
  emptyDistance: Kpi;
  loadedDistance: Kpi;
  /** Shares of the time of all vehicles, from 0 to 1. Together they are 1. */
  idle: Kpi;
  empty: Kpi;
  handling: Kpi;
  loaded: Kpi;
  charging: Kpi;
  /** They wait for others on their way. Absent if they pass each other. */
  heldUp?: Kpi;
}

export interface StorageResults {
  id: string;
  /** Places in use, on average and at most. */
  average: Kpi;
  most: Kpi;
  /** How many were put away, and taken out. */
  stored: Kpi;
  taken: Kpi;
  /** Seconds in a place. */
  stayTime: Kpi;
  /** Absent if nobody has to move them. */
  machines?: {
    /** Seconds until one came. */
    waitingTime: Kpi;
    /** Shares of the time of all machines, from 0 to 1. Together they are 1. */
    idle: Kpi;
    empty: Kpi;
    handling: Kpi;
    loaded: Kpi;
  };
}

export interface BeltResults {
  /** Of the link. */
  id: string;
  trips: Kpi;
  /** How many were on it, on average and at most. */
  average: Kpi;
  most: Kpi;
  /** Share of the time that the first one had to wait at the end. */
  blocked: Kpi;
}

export interface TypeResults {
  id: string;
  created: Kpi;
  left: Kpi;
  timeInSystem: Kpi;
}

export interface StateResults {
  id: string;
  /** The type that has it. */
  of: string;
  entered: Kpi;
  /** How many were in it, on average and at most. */
  average: Kpi;
  most: Kpi;
  /** Seconds of each stay. */
  time: Kpi;
  /** Of those that left at a Sink, the share that was in it, from 0 to 1. */
  share: Kpi;
}

export interface BlockResults {
  id: string;
  entered: Kpi;
  left: Kpi;
  averageWaiting: Kpi;
  mostWaiting: Kpi;
  waitingTime: Kpi;
  gaveUp?: Kpi;
  timed?: Kpi;
  utilisation: Kpi | null;
  /** Average number of places kept by those that are done and cannot go on. */
  blocked: Kpi;
}

/** Workers of a Resource Pool, or places of a zone. */
export interface PoolResults {
  id: string;
  inUse: Kpi;
  utilisation: Kpi;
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
  | { type: "function"; id: number; model: string; of: string; it: string }
  | {
      type: "part";
      id: number;
      model: string;
      state: string;
      setting: string;
      logic: string;
    }
  | ({ type: "value"; id: number; model: string } & ValueQuestion)
  | { type: "time"; id: number; model: string; layout: string }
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
  | { type: "statistics"; id: number }
  | { type: "costs"; id: number }
  | {
      type: "compare";
      id: number;
      before: string;
      after: string;
      worth: number;
    }
  | { type: "number"; id: number; slot: number; generation: number }
  | { type: "command"; command: Command }
  | { type: "limits"; limits: EngineLimits }
  | { type: "ping" };

export type FromWorker =
  /** The hash of a short built-in run, to compare engines. */
  | { type: "ready"; hash: string }
  /** To a question with this ID. */
  | { type: "answer"; id: number; answer: unknown }
  | { type: "motion"; motion: Motion | null }
  | { type: "frame"; frame: Frame }
  | { type: "pong" }
  /** Nothing works any more. `bytes` is the memory that it had. */
  | { type: "crashed"; message: string; bytes: number };

export { describe } from "./words";
export * from "./worker-host";
