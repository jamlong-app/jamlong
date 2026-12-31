import {
  type Doc,
  emptyDoc,
  floorItem,
  followBlocks,
  followNames,
  followNamesIn,
  followTests,
  type Path,
  putBack,
  validPath,
  viewOf,
} from "@jamlong/document";
import type {
  About,
  Command,
  CostReports,
  EngineHost,
  Evaluation,
  Frame,
  LogicDescription,
  LogicTimes,
  LogLine,
  LogQuery,
  Measured,
  Motion,
  Stop,
  Trial,
  ValueDescription,
  ValueQuestion,
} from "@jamlong/engine-host";
import type { Outside } from "@jamlong/engine-host/data";
import { standardView, type View } from "@jamlong/renderer";
import type {
  Block,
  BlockLayout,
  Currency,
  Diagnostic,
  ExperimentsDocument,
  FunctionLogic,
  Logic,
  LogicStep,
  ModelDocument,
  Point,
  SharedFunction,
  Subsystem,
  SubsystemLayout,
} from "@jamlong/schema-types";
import { type Draft, produce } from "immer";
import { create } from "zustand";
import type { Progress as ExperimentProgress } from "./experiment";
import { leaveGroups } from "./groups";
import type { HeatKind } from "./heat";
import type { Progress } from "./lesson";
import type { LimitKey } from "./limits";
import type { Kind, Part } from "./parts";
import type { History, Run } from "./runs";
import type { text } from "./strings";

export interface Clip {
  block: Block;
  layout: BlockLayout;
  /** What it needs, if it is a copy of a subsystem. */
  subsystems?: Record<string, Subsystem>;
  /** What its logic uses. */
  functions?: Record<string, SharedFunction>;
  places?: Record<string, SubsystemLayout>;
  /** `opened` of the model that it was copied in, in this window. */
  from?: number;
}

/** What draws on the floor. */
export type Tool =
  /** `from` is the last point, to go on from there. */
  | { is: "path"; from?: string }
  | { is: "area" }
  | { is: "measure" }
  /** A line on the plan whose length somebody knows. */
  | { is: "scale"; line?: [Point, Point] };

/** What opens over the floor. Only one of these at a time. */
export type Popup =
  /** Right-click menu. `screen` is in the window, `floor` in metres. */
  | { type: "context"; id: string | null; screen: Point; floor: Point }
  /** Adds an object, after another one or into a link if one is named. */
  | {
      type: "quick";
      floor: Point;
      from?: string;
      /** The door of `from`, if it is a subsystem. */
      way?: string | undefined;
      into?: string;
    }
  | { type: "next"; from: string; way?: string | undefined }
  | { type: "rename"; id: string }
  /** The logic of an object, at a step or a line if one is named. */
  | { type: "logic"; id: string; line?: number | undefined }
  /** A function of the model. One with an unknown ID is new. */
  | { type: "function"; id: string; line?: number | undefined }
  /** The states of a type of orders, with one of them or one of its arrows. */
  | {
      type: "states";
      of: string;
      state?: string | undefined;
      arrow?: number | undefined;
    }
  /** What runs in a state. `setting` says where, such as `arrows.0.steps`. */
  | {
      type: "part";
      of: string;
      id: string;
      setting: string;
      line?: number | undefined;
    }
  | { type: "experiment" }
  /** How long the logic of the model takes. */
  | { type: "timing" }
  | { type: "limits" }
  /** Connects a database. */
  | { type: "connect" }
  /** Asks before a model with unsaved changes is closed. */
  | { type: "close"; id: number }
  | { type: "about" };

/** Kept for each person, not in the model. */
export interface Preferences {
  dark: boolean;
  labels: boolean;
  panels: Record<Panel, boolean>;
  /** Groups and sections that are closed. */
  folded: string[];
  recent: string[];
  speed: number;
  /** Shows tiles, whatever objects should look like. */
  tiles: boolean;
  /** Of the panel at the bottom. */
  tab: Tab;
  /** What people chose in place of the standard. Read it with `limitOf`. */
  limits: Partial<Record<LimitKey, number>>;
  lesson: Progress | null;
  /** That of the last model, for the next new one. */
  currency: Pick<Currency, "name" | "sign" | "title"> | null;
}
/** The three parts of the app. Which one is open is not in the model. */
export type Page = "work" | "defs" | "data";
export type Tab = "results" | "output" | "runs";
export type ReportKind = keyof typeof text.costs.reports.kinds;
export type LineKind = "event" | "calculation" | "logic" | "warning" | "error";
export type Panel = "objects" | "details" | "results" | "outline";

export interface Studio {
  /** The whole model. This is what runs and what is saved. */
  root: Doc;
  /** The subsystems that were opened, from outside to inside. */
  path: Path;
  /** The open floor: the inside of the last one, or the whole model. */
  doc: Doc;
  /** The number of the model in front. Every open model has its own. */
  opened: number;
  /** The open models, in the order of their tabs. */
  models: OpenModel[];
  /** Earlier and later versions. They share everything that did not change. */
  past: Doc[];
  future: Doc[];
  /** Edits with the same name in a row are one undo step. */
  editing: string | null;
  selected: string | null;
  /** Other objects that are selected with it. */
  also: string[];
  page: Page;
  /** What the Definitions tab lists. */
  part: Part;
  /** The line that is chosen for each kind of definition. */
  picks: Partial<Record<Kind, string | null>>;
  /** The column that is chosen in the Database tab. */
  column: string | null;
  dataTab: "columns" | "rows";
  /** What is chosen there outside the model. Null for a table of the model. */
  far: { database: string; table: string | null } | null;
  /** Databases that are open now, by their IDs in the model. Never saved. */
  outside: Record<string, Outside>;
  costTab: "amounts" | "reports" | "currencies";
  /** Which report on costs is open. */
  report: ReportKind;
  /** The runs that one of them compares. Absent for the two latest. */
  pair: { before?: string; after?: string };
  /** The currency that totals are shown in. Null for that of the model. */
  showIn: string | null;
  /** What Results shows. */
  resultsView: "orders" | "costs";
  /** What the table of the open tab is searched for. */
  pageFind: string;
  /** Headers in the table of settings that are not as they begin. */
  turned: string[];
  /** The week that the picture shows. Null for that of the clock. */
  week: number | null;
  popup: Popup | null;
  /** The link tool: `from` is absent until the first object is chosen. */
  linking: { from?: string } | null;
  tool: Tool | null;
  /** What the colours on the floor show, if any. */
  heat: HeatKind | null;
  notice: string;
  view: View;
  /** Where it glides to. */
  viewTo: View | null;
  size: { width: number; height: number };
  clip: Clip | null;
  problems: Diagnostic[];
  frame: Frame;
  preferences: Preferences;
  /** The run that is going on, or that was the last to begin. */
  current: { id: string; at: number; doc: Doc } | null;
  runs: Run[];
  /** Names by `keyOf` the model. */
  scenarios: Record<string, string>;
  /** The chosen row in the list of runs. */
  picked: string | null;
  /** The run whose scenario is being renamed. */
  naming: string | null;
  history: History | null;
  /** The history of the last run that ended. */
  ended: History | null;
  /** What the output tab shows. */
  output: {
    hidden: LineKind[];
    only: boolean;
    find: string;
    /** Only lines about this order. */
    number: number | null;
  };
  experiment: ExperimentProgress;
  /** Where the run stops by itself. For this person and this session. */
  stops: Stop[];
  /** The number of the order that somebody follows. */
  followed: number | null;
  /** What it is now. Null once it has left. */
  about: About | null;
  /** From the self-check of the engine. */
  engineHash: string;
  /** The engine has not answered for some seconds. */
  isSilent: boolean;
  /** How many orders this computer can draw smoothly. Null for all. */
  pace: number | null;
}

/** What belongs to the person or the window, whatever model is in front. */
type Shared =
  | "opened"
  | "models"
  | "popup"
  | "linking"
  | "tool"
  | "notice"
  | "viewTo"
  | "clip"
  | "preferences"
  | "engineHash"
  | "isSilent"
  | "pace";
/** Everything else goes away with a model, and comes back with it. */
export type ModelState = Omit<Studio, Shared>;

/** A model that has a tab. */
export interface OpenModel {
  id: number;
  /** As its file has it, or as it began. Null if it had changes when the window
   * was closed: what it was before them is not known any more. */
  saved: Doc | null;
  /** Whether there is a file of it. */
  inFile: boolean;
  /** Null for the model in front. */
  held: ModelState | null;
}

/** Of all open models, as they are now. */
export const rootsOf = ({ models, root }: Pick<Studio, "models" | "root">) =>
  models.map(({ held }) => held?.root ?? root);

export const noFrame: Frame = {
  ...{ status: "ready", time: 0, problems: [] },
  ...{ blocks: {}, links: {}, trips: {}, pools: {} },
};

const KEY = "jamlong.preferences";
const standard: Preferences = {
  dark: false,
  labels: true,
  panels: { objects: true, details: true, results: true, outline: false },
  folded: [],
  recent: ["source", "service", "sink"],
  speed: 60,
  tiles: false,
  tab: "results",
  limits: {},
  lesson: null,
  currency: null,
};

function loadPreferences(): Preferences {
  try {
    const dark = globalThis.matchMedia?.(
      "(prefers-color-scheme: dark)",
    ).matches;
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const panels = { ...standard.panels, ...saved.panels };
    return { ...standard, dark: dark ?? false, ...saved, panels };
  } catch {
    return standard;
  }
}

/** A model that was just opened. */
export const freshState = (
  root: Doc,
  { view, size }: Pick<Studio, "view" | "size">,
): ModelState => ({
  ...{ root, path: [], doc: root, also: [] },
  ...{ past: [], future: [], editing: null, selected: null, heat: null },
  ...{ page: "work", part: "props", picks: {}, pageFind: "" },
  ...{ column: null, dataTab: "columns", far: null, outside: {} },
  ...{ costTab: "amounts", report: "parts", pair: {}, showIn: null },
  resultsView: "orders",
  ...{ turned: [], week: null, view, size },
  ...{ current: null, runs: [], scenarios: {}, picked: null },
  naming: null,
  ...{ history: null, ended: null },
  output: { hidden: [], only: false, find: "", number: null },
  experiment: {
    ...{ is: "idle", done: 0, total: 0 },
    ...{ problems: [], failedIn: null, results: null },
  },
  ...{ stops: [], followed: null, about: null },
  ...{ problems: [], frame: noFrame },
});

/** Numbers also stay different between windows, which share what is kept. */
let lastId = 0;
export function newModelId(after = 0): number {
  lastId = Math.max(Date.now(), lastId + 1, after + 1);
  return lastId;
}

const first = emptyDoc();
const firstId = newModelId();
export const useStudio = create<Studio>(() => ({
  ...freshState(first, {
    view: { plan: true, ...standardView, zoom: 24, x: 60, y: 120 },
    size: { width: 0, height: 0 },
  }),
  opened: firstId,
  models: [{ id: firstId, saved: first, inFile: false, held: null }],
  ...{ engineHash: "", popup: null, linking: null, tool: null },
  ...{ notice: "", clip: null, viewTo: null },
  preferences: loadPreferences(),
  ...{ isSilent: false, pace: null },
}));

export const get = useStudio.getState;
export const set = useStudio.setState;

// The Details panel shows an object or an order.
useStudio.subscribe((now, before) => {
  if (now.selected && now.selected !== before.selected && now.followed) {
    set({ followed: null, about: null });
  }
});

// Whoever selects one object does not have to think of the others.
useStudio.subscribe((now, before) => {
  const isOther = now.selected !== before.selected && now.also === before.also;
  if (isOther && now.also.length > 0) set({ also: [] });
});

// Only one tool at a time.
useStudio.subscribe((now, before) => {
  if (now.linking && !before.linking && now.tool) set({ tool: null });
});

const MAX_UNDO = 500;

/**
 * Changes the open floor. This and `editAll` are the only ways to change the
 * document, so everything can be undone. Edits with the same `step` in a row,
 * such as one drag, count as one.
 */
export function edit(change: (doc: Draft<Doc>) => void, step?: string) {
  const { root, path, doc } = get();
  const next = produce(doc, change);
  if (next !== doc) keep(putBack(root, path, next), step);
}

/** Changes the whole model, whatever floor is open. */
export function editAll(change: (root: Draft<Doc>) => void, step?: string) {
  const { root } = get();
  const next = produce(root, change);
  if (next !== root) keep(next, step);
}

function keep(change: Doc, step?: string) {
  const model = followNames(get().root.model, change.model);
  const named = { ...change, ...(model && { model }) };
  const { scenarios = [] } = change.experiments ?? {};
  const values = scenarios.map((it) => it.values ?? {});
  const renamed = followNamesIn(get().root.model, change.model, values);
  if (renamed && named.experiments) {
    const next = scenarios.map((it, i) => ({
      ...it,
      values: renamed[i] ?? {},
    }));
    named.experiments = { ...named.experiments, scenarios: next };
  }
  named.model = leaveGroups(named.model) ?? named.model;
  const experiments = followBlocks(named);
  const moved = experiments ? { ...named, experiments } : named;
  const tests = followTests(moved);
  const next = tests ? { ...moved, tests } : moved;
  set(({ root, path, past, editing }) => {
    const same = step !== undefined && step === editing;
    return {
      ...onFloor(next, path),
      past: same ? past : [...past.slice(-MAX_UNDO), root],
      future: [],
      editing: step ?? null,
    };
  });
}

/** A model with a path as far as it still exists. */
function onFloor(root: Doc, wanted: Path) {
  const valid = validPath(root, wanted);
  const path = valid.length === wanted.length ? wanted : valid;
  return { root, path, doc: viewOf(root, path) };
}

/** Ends a step: the next edit with the same name is a new one. */
export const endStep = () => set({ editing: null });

export function undo() {
  const { past, future, root } = get();
  const before = past.at(-1);
  if (before) show(before, past.slice(0, -1), [root, ...future]);
}

export function redo() {
  const { past, future, root } = get();
  const [after, ...rest] = future;
  if (after) show(after, [...past, root], rest);
}

function show(root: Doc, past: Doc[], future: Doc[]) {
  set(({ selected, path, popup, tool }) => {
    const floor = onFloor(root, path);
    const { blocks, connections } = floor.doc.model;
    const exists =
      floor.path === path &&
      selected !== null &&
      (selected in blocks ||
        selected in connections ||
        floorItem(floor.doc, selected) !== null);
    return {
      ...floor,
      ...{ past, future, editing: null, linking: null },
      // The next point begins a new path.
      tool: tool?.is === "path" ? { is: "path" as const } : null,
      // They show what was undone.
      popup: popup?.type === "experiment" ? popup : statesAfter(popup, root),
      ...{ selected: exists ? selected : null, also: [] },
    };
  });
}

/** The window with states stays, without what is gone. */
function statesAfter(popup: Popup | null, root: Doc): Popup | null {
  if (popup?.type !== "states") return null;
  const { type, of, state = "", arrow = -1 } = popup;
  const it = root.model.entityTypes?.[of];
  if (!it) return null;
  const now = it.states?.[state];
  if (!now) return { type, of };
  return now.arrows?.[arrow] ? popup : { type, of, state };
}

/** Goes to another floor: into a subsystem, or out of it. */
export const openPath = (path: Path, selected: string | null = null) =>
  set(({ root }) => ({
    ...onFloor(root, path),
    ...{ selected, also: [], editing: null },
    ...{ popup: null, linking: null, tool: null, notice: "" },
  }));

export function prefer(change: Partial<Preferences>) {
  set(({ preferences }) => ({ preferences: { ...preferences, ...change } }));
  try {
    localStorage.setItem(KEY, JSON.stringify(get().preferences));
  } catch {
    // Without storage, choices last until the window closes.
  }
}

export const togglePanel = (panel: Panel) => {
  const { panels } = get().preferences;
  prefer({ panels: { ...panels, [panel]: !panels[panel] } });
};

export const toggleFold = (name: string) => {
  const { folded } = get().preferences;
  prefer({
    folded: folded.includes(name)
      ? folded.filter((n) => n !== name)
      : [...folded, name],
  });
};

/** Set by the engine connection (`run.ts`). */
export const engine: {
  send: (command: Command) => void;
  /** Forgets the run, but not the list of runs. */
  clear: () => void;
  /** Gives up the run, keeps it in the list and plays a new one. */
  runAgain: () => void;
  log: (query: LogQuery) => Promise<LogLine[]>;
  readLog: (
    query: LogQuery,
    take: (lines: LogLine[]) => void,
  ) => Promise<boolean>;
  cancelReading: () => void;
  onReading: (listener: (share: number | null) => void) => () => void;
  /** Ends whatever the engine does. The run is gone. */
  restart: () => void;
  onMotion: (listener: (motion: Motion | null) => void) => () => void;
  describeLogic: (
    model: ModelDocument,
    block: string,
    logic: Logic,
  ) => Promise<LogicDescription | null>;
  describeFunction: (
    model: ModelDocument,
    id: string,
    it: SharedFunction,
  ) => Promise<LogicDescription<LogicStep[]> | null>;
  describePart: (
    model: ModelDocument,
    state: string,
    setting: string,
    it: FunctionLogic,
  ) => Promise<LogicDescription<LogicStep[]> | null>;
  describeValue: (
    model: ModelDocument,
    value: ValueQuestion,
  ) => Promise<ValueDescription | null>;
  tryOut: (root: Doc, block: string) => Promise<Trial | null>;
  timeLogic: (root: Doc) => Promise<LogicTimes | null>;
  branches: (block: string) => Promise<number[]>;
  checkExperiment: (
    root: Doc,
    experiments: ExperimentsDocument,
  ) => Promise<Diagnostic[][]>;
  evaluate: (
    experiments: ExperimentsDocument,
    tests: Doc["tests"],
    outcomes: string,
  ) => Promise<Evaluation | null>;
  stopAt: (stops: Stop[]) => void;
  about: (number: number) => Promise<About | null>;
  statistics: () => Promise<Measured | null>;
  costs: () => Promise<CostReports | null>;
  compareCosts: EngineHost["compareCosts"];
  numberOf: (slot: number, generation: number) => Promise<number>;
} = {
  send: () => {},
  clear: () => {},
  runAgain: () => {},
  log: async () => [],
  readLog: async () => false,
  cancelReading: () => {},
  onReading: () => () => {},
  restart: () => {},
  onMotion: () => () => {},
  describeLogic: async () => null,
  describeFunction: async () => null,
  describePart: async () => null,
  describeValue: async () => null,
  tryOut: async () => null,
  timeLogic: async () => null,
  branches: async () => [],
  checkExperiment: async () => [],
  evaluate: async () => null,
  stopAt: () => {},
  about: async () => null,
  statistics: async () => null,
  costs: async () => null,
  compareCosts: async () => null,
  numberOf: async () => 0,
};

export function showTab(tab: Tab) {
  const { panels } = get().preferences;
  prefer({ tab, panels: { ...panels, results: true } });
}
