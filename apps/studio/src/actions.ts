// The one list of commands behind the menus, the right-click menu and the keys.

import {
  type FloorItem,
  floorItem,
  specOf,
  starterDoc,
  titleOf,
} from "@jamlong/document";
import { lessons } from "@jamlong/learn";
import type { Line, Point } from "@jamlong/schema-types";
import {
  addObject,
  addTurn,
  changeLayout,
  changeLinkLayout,
  choose,
  copy,
  cut,
  duplicate,
  goOut,
  groupChosen,
  openCopy,
  openProperty,
  paste,
  remove,
  removeTurn,
  reverse,
  turnNear,
  ungroupCopy,
} from "./commands";
import {
  copyDefinition,
  focusSetting,
  goPage,
  pickedOf,
  undefine,
} from "./define";
import {
  changeDrawn,
  choosePlan,
  splitPath,
  startTool,
  turnAround,
} from "./drawing";
import { openExperiment } from "./experiment";
import { download, pickModels } from "./files";
import { heatKinds } from "./heat";
import { openTemplate, startLesson, templates } from "./lesson";
import { closeModel, markSaved, openDoc, openNew, turnModel } from "./models";
import { offers } from "./offers";
import { pages } from "./PageTabs";
import { allOf } from "./parts";
import { saveReport } from "./report";
import {
  edit,
  engine,
  get,
  type Panel,
  prefer,
  redo,
  set,
  showTab,
  type Tab,
  togglePanel,
  undo,
} from "./store";
import { text } from "./strings";
import { lookFrom, resetView, zoom, zoomToFit } from "./view";

export interface Action {
  label: string;
  run: () => void;
  /** Such as "Ctrl+D". On a Mac, Cmd takes the place of Ctrl. */
  keys?: string;
  disabled?: boolean;
  ticked?: boolean;
  /** Starts a new group. */
  gap?: boolean;
  danger?: boolean;
  /** It is about the floor, so it goes to the Workspace first. */
  floor?: boolean;
}

const c = text.commands;

export const canRun = () => {
  const { problems, root: doc } = get();
  return (
    Object.keys(doc.model.blocks).length > 0 &&
    !problems.some((p) => p.severity === "error")
  );
};

const showOutput = (id: string) => {
  set({ selected: id, output: { ...get().output, only: true } });
  showTab("output");
};

const setOff = (id: string) =>
  edit(({ model }) => {
    const block = model.blocks[id];
    if (block) block.off = !block.off;
  });

const open = async () => {
  const { docs, problems } = await pickModels();
  for (const doc of docs) openDoc(doc, true);
  if (problems.length > 0) set({ notice: problems.join(" ") });
};

/** Saves the model in front to a file. */
export function save() {
  download();
  markSaved();
}

/** Commands for one object. The first group is also in the Edit menu. */
export function objectActions(id: string): Action[] {
  const { doc } = get();
  const block = doc.model.blocks[id];
  const layout = doc.layout.blocks[id];
  if (!block || !layout) return [];
  const spec = specOf(block.settings.kind);
  const list: (Action | false)[] = [
    {
      label: c.rename,
      keys: "F2",
      run: () => set({ popup: { type: "rename", id } }),
    },
    { label: c.property, keys: "/", run: () => openProperty(id) },
    block.settings.kind === "subsystem" && {
      ...{ label: c.openCopy, keys: "I" },
      run: () => openCopy(id),
    },
    spec.hooks.length > 0 && {
      label: c.editLogic,
      keys: "L",
      run: () => set({ popup: { type: "logic", id } }),
    },
    spec.hasOut && {
      ...{ label: c.linkFrom, keys: "K", gap: true },
      run: () => set({ linking: { from: id }, notice: "" }),
    },
    (spec.hasIn || spec.hasOut) &&
      spec.kind !== "subsystem" && {
        label: c.resetNodes,
        disabled: !layout.inNode && !layout.outNode,
        run: () =>
          changeLayout(id, (it) => {
            delete it.inNode;
            delete it.outNode;
          }),
      },
    { label: c.zoomTo, keys: "F", run: () => zoomToFit(id) },
    { label: c.showOutput, keys: "O", run: () => showOutput(id) },
    { label: c.cut, keys: "Ctrl+X", gap: true, run: cut },
    { label: c.copy, keys: "Ctrl+C", run: copy },
    { label: c.duplicate, keys: "Ctrl+D", run: duplicate },
    { label: c.group, keys: "Ctrl+G", gap: true, run: groupChosen },
    block.settings.kind === "subsystem" && {
      ...{ label: c.ungroup, keys: "Ctrl+Shift+G" },
      run: () => ungroupCopy(id),
    },
    {
      ...{
        label: c.lock,
        keys: "Ctrl+L",
        gap: true,
        ticked: layout.locked ?? false,
      },
      run: () =>
        changeLayout(id, (it) => {
          it.locked = !it.locked;
        }),
    },
    // Without a way in and out, orders have nothing to pass through.
    spec.hasIn &&
      spec.hasOut && {
        ...{ label: c.off, keys: "T", ticked: block.off ?? false },
        run: () => setOff(id),
      },
    {
      label: c.delete,
      keys: "Del",
      gap: true,
      danger: true,
      run: () => remove(id),
    },
  ];
  return list.filter((it) => it !== false);
}

export function linkActions(id: string, at?: Point): Action[] {
  const { doc } = get();
  const layout = doc.layout.connections[id] ?? {};
  const near = at ? turnNear(id, at) : -1;
  const lines = ["straight", "grid", "curve", "paths"] satisfies Line[];
  const isPath = layout.line === "paths";
  const list: (Action | false | undefined)[] = [
    {
      label: c.rename,
      keys: "F2",
      run: () => set({ popup: { type: "rename", id } }),
    },
    { label: c.property, keys: "/", run: () => openProperty(id) },
    ...lines.map((line, i) => ({
      ...{
        label: c[line],
        gap: i === 0,
        ticked: (layout.line ?? "straight") === line,
      },
      run: () =>
        changeLinkLayout(id, (it) => {
          it.line = line;
        }),
    })),
    at &&
      !isPath &&
      near < 0 && {
        label: c.addTurn,
        gap: true,
        run: () => void addTurn(id, at),
      },
    near >= 0 &&
      !isPath && {
        label: c.removeTurn,
        gap: true,
        run: () => removeTurn(id, near),
      },
    {
      label: c.removeTurns,
      disabled: !layout.turns?.length,
      run: () =>
        changeLinkLayout(id, (it) => {
          it.turns = [];
        }),
    },
    at && {
      ...{ label: c.insertInto, gap: true },
      run: () => set({ popup: { type: "quick", floor: at, into: id } }),
    },
    { label: c.reverse, run: () => reverse(id) },
    { label: c.zoomTo, keys: "F", run: () => zoomToFit(id) },
    {
      label: c.delete,
      keys: "Del",
      gap: true,
      danger: true,
      run: () => remove(id),
    },
  ];
  return list.filter((it) => it !== false && it !== undefined);
}

/** Commands for something that is drawn on the floor. */
function drawnActions(id: string, { is, it }: FloorItem, at?: Point): Action[] {
  const list: (Action | false | undefined)[] = [
    { label: c.property, keys: "/", run: () => openProperty(id) },
    is === "path" && {
      ...{ label: c.oneWay, gap: true, ticked: it.oneWay ?? false },
      run: () =>
        changeDrawn("path", id, (path) => {
          path.oneWay = !path.oneWay;
        }),
    },
    is === "path" && { label: c.reverse, run: () => turnAround(id) },
    is === "path" && at && { label: c.addPoint, run: () => splitPath(id, at) },
    is === "point" && {
      ...{ label: c.pathFrom, gap: true },
      run: () => set({ tool: { is: "path", from: id }, notice: "" }),
    },
    { label: c.zoomTo, keys: "F", gap: true, run: () => zoomToFit(id) },
    {
      ...{ label: c.delete, keys: "Del", gap: true, danger: true },
      run: () => remove(id),
    },
  ];
  return list.filter((action) => action !== false && action !== undefined);
}

/** Commands for the line that is chosen in the Definitions tab. */
export function definitionActions(): Action[] {
  const { page, part: open, costTab } = get();
  if (page !== "defs" || open === "props") return [];
  // The amounts belong to objects, which stand in the Workspace.
  if (open === "cost" && costTab !== "currencies") return [];
  const part = open === "cost" ? "currency" : open;
  const id = pickedOf(get(), part);
  if (!id || !(id in allOf(get().root, part))) return [];
  return [
    { label: c.rename, keys: "F2", run: () => focusSetting("name") },
    { label: c.property, keys: "/", run: () => focusSetting("name") },
    part === "function" && {
      ...{ label: c.editLogic, keys: "L" },
      run: () => set({ popup: { type: "function", id } }),
    },
    {
      ...{ label: c.duplicate, keys: "Ctrl+D", gap: true },
      run: () => copyDefinition(part, id),
    },
    {
      ...{ label: c.delete, keys: "Del", gap: true, danger: true },
      run: () => undefine(part, id),
    },
  ].filter((it) => it !== false);
}

/** Goes to the Workspace before it does something there. */
const onFloor = (action: Action): Action => ({
  ...action,
  floor: true,
  run: () => {
    goPage("work");
    action.run();
  },
});

const tools: Action[] = [
  { label: c.path, keys: "P", run: () => startTool("path") },
  { label: c.area, keys: "A", run: () => startTool("area") },
  { label: c.measure, keys: "M", run: () => startTool("measure") },
  { label: c.plan2d, run: () => void choosePlan() },
];

export const floorActions = (at: Point): Action[] => [
  {
    label: c.addObject,
    run: () => set({ popup: { type: "quick", floor: at } }),
  },
  {
    label: c.paste,
    keys: "Ctrl+V",
    disabled: !get().clip,
    run: () => paste(at),
  },
  { label: c.fit, keys: "Shift+F", gap: true, run: () => zoomToFit() },
  labels(),
];

const tabs = (): Action[] => {
  const { tab, panels } = get().preferences;
  const all: Tab[] = ["results", "output", "runs"];
  return all.map((name, i) => {
    const ticked = panels.results && tab === name;
    return {
      ...{ label: text.panels[name], ticked, gap: i === 0 },
      run: () => (ticked ? togglePanel("results") : showTab(name)),
    };
  });
};

const labels = (): Action => {
  const on = get().preferences.labels;
  return { label: c.labels, ticked: on, run: () => prefer({ labels: !on }) };
};

export const itemActions = (id: string | null, at?: Point): Action[] => {
  if (!id) return [];
  const { doc } = get();
  const drawn = floorItem(doc, id);
  if (drawn) return drawnActions(id, drawn, at);
  return id in doc.model.blocks ? objectActions(id) : linkActions(id, at);
};

export function runActions() {
  const { status } = get().frame;
  const ready = canRun();
  const isRunning = status === "running";
  const isPaused = status === "paused";
  return {
    /** One button: it plays, holds the run and goes on. */
    run: {
      ...{ label: isRunning ? c.pause : isPaused ? c.continue : c.run },
      ...{ keys: "Space", disabled: !ready && !isRunning },
      run: () => engine.send({ do: isRunning ? "pause" : "run" }),
    },
    stop: {
      ...{ label: c.stop, disabled: !isRunning && !isPaused },
      run: () => engine.send({ do: "stop" }),
    },
    restart: {
      ...{ label: c.restart, disabled: !ready || status === "ready" },
      run: () => engine.runAgain(),
    },
    fastForward: {
      ...{ label: c.fastForward, disabled: !ready },
      run: () => engine.send({ do: "fastForward" }),
    },
    step: {
      ...{ label: c.step, disabled: !ready },
      run: () => engine.send({ do: "step" }),
    },
  } satisfies Record<string, Action>;
}

export type MenuName = keyof typeof text.menus;

export function menus(): Record<MenuName, Action[]> {
  const { past, future, selected, clip, preferences, doc } = get();
  const toView = get().viewTo ?? get().view;
  const { page } = get();
  const isWork = page === "work";
  const item = isWork ? itemActions(selected) : definitionActions();
  const isBlock = isWork && selected !== null && selected in doc.model.blocks;
  const none = (label: string, keys: string): Action => ({
    ...{ label, keys, disabled: true },
    run: () => {},
  });
  const of = (label: string, keys: string) =>
    item.find((it) => it.label === label) ?? none(label, keys);
  const panel = (name: Panel, gap = false): Action => ({
    ...{ label: text.panels[name], ticked: preferences.panels[name], gap },
    run: () => togglePanel(name),
  });
  const run = runActions();
  const isEmpty = Object.keys(get().root.model.blocks).length === 0;
  const isOnly = get().models.length < 2;
  return {
    file: [
      { label: c.newModel, run: openNew },
      { label: c.starter, run: () => openDoc(starterDoc()) },
      ...templates.map((name) => ({
        label: c.template(text.templates[name]),
        run: () => void openTemplate(name),
      })),
      { label: c.open, keys: "Ctrl+O", run: open },
      { label: c.save, keys: "Ctrl+S", gap: true, run: save },
      { label: c.close, run: () => closeModel(get().opened) },
      {
        ...{ label: c.report, disabled: isEmpty },
        run: saveReport,
      },
    ],
    edit: [
      { label: c.undo, keys: "Ctrl+Z", disabled: past.length === 0, run: undo },
      {
        label: c.redo,
        keys: "Ctrl+Y",
        disabled: future.length === 0,
        run: redo,
      },
      { ...of(c.cut, "Ctrl+X"), gap: true },
      of(c.copy, "Ctrl+C"),
      {
        ...{ label: c.paste, keys: "Ctrl+V", disabled: !clip || !isWork },
        run: () => paste(),
      },
      of(c.duplicate, "Ctrl+D"),
      {
        ...{ label: c.selectAll, keys: "Ctrl+A", disabled: !isWork },
        floor: true,
        run: () => choose(Object.keys(get().doc.model.blocks)),
      },
      { ...of(c.rename, "F2"), gap: true },
      of(c.property, "/"),
      ...(isBlock
        ? item.filter((it) =>
            [
              ...[c.linkFrom, c.resetNodes, c.group, c.ungroup],
              ...[c.lock, c.off],
            ].includes(it.label),
          )
        : []),
      of(c.delete, "Del"),
    ],
    view: [
      ...pages.map((it, i) => ({
        ...{ label: text.pages[it.page], keys: `${i + 1}` },
        ticked: it.page === page,
        run: () => goPage(it.page),
      })),
      {
        ...{ label: c.nextModel, keys: "]", disabled: isOnly, gap: true },
        run: () => turnModel(1),
      },
      {
        ...{ label: c.lastModel, keys: "[", disabled: isOnly },
        run: () => turnModel(-1),
      },
      ...[
        {
          ...{ label: c.threeD, ticked: !toView.plan, gap: true },
          run: () => lookFrom(false),
        },
        { label: c.plan, ticked: toView.plan, run: () => lookFrom(true) },
        { label: c.zoomIn, keys: "+", gap: true, run: () => zoom(1.25) },
        { label: c.zoomOut, keys: "-", run: () => zoom(0.8) },
        { label: c.fit, keys: "Shift+F", run: () => zoomToFit() },
        { label: c.resetView, run: resetView },
      ].map(onFloor),
      { ...of(c.zoomTo, "F") },
      { ...of(c.openCopy, "I"), gap: true },
      onFloor({
        ...{ label: c.goOut, keys: "U", disabled: get().path.length === 0 },
        run: () => goOut(),
      }),
      panel("details", true),
      ...[panel("objects"), panel("outline"), ...tabs()].map(onFloor),
      { ...labels(), gap: true },
      {
        ...{ label: c.tiles, ticked: preferences.tiles },
        run: () => prefer({ tiles: !preferences.tiles }),
      },
      { label: c.limits, run: () => set({ popup: { type: "limits" } }) },
      ...heatKinds.map((it, i) => ({
        ...{ label: c.heat(text.heat.kinds[it]), gap: i === 0 },
        ticked: get().heat === it,
        run: () => set({ heat: get().heat === it ? null : it }),
      })),
      {
        ...{ label: c.dark, ticked: preferences.dark, gap: true },
        run: () => prefer({ dark: !preferences.dark }),
      },
    ],
    insert: [
      ...offers().map(({ kind, name }) => ({
        label: name,
        run: () => addObject(kind),
      })),
      { label: c.link, gap: true, run: () => set({ linking: {}, notice: "" }) },
      ...tools,
    ].map(onFloor),
    run: [
      ...Object.values(run),
      { ...{ label: c.experiment, keys: "E", gap: true }, run: openExperiment },
      { label: c.timing, run: () => set({ popup: { type: "timing" } }) },
    ],
    help: [
      ...lessons.map((lesson) => ({
        label: text.lesson.menu(lesson.title),
        run: () => void startLesson(lesson),
      })),
      {
        label: c.about,
        gap: true,
        run: () => set({ popup: { type: "about" } }),
      },
    ],
  };
}

export const popupTitle = (id: string | null) =>
  id ? titleOf(get().doc, id) : text.floor.label;

export const isMac = /mac/i.test(globalThis.navigator?.platform ?? "");
export const showKeys = (keys: string) =>
  isMac ? keys.replace("Ctrl+", "⌘") : keys;

/** The name of a pressed key, written as in `Action.keys`. */
export function keysOf(event: KeyboardEvent): string {
  const names: Record<string, string> = {
    " ": "Space",
    Delete: "Del",
    Backspace: "Del",
    "=": "+",
  };
  const key =
    names[event.key] ??
    (event.key.length === 1 ? event.key.toUpperCase() : event.key);
  const main = isMac ? event.metaKey : event.ctrlKey;
  if (main && event.shiftKey && key === "Z") return "Ctrl+Y";
  const shift = event.shiftKey && /^[A-Z]$/.test(key);
  return `${main ? "Ctrl+" : ""}${shift ? "Shift+" : ""}${key}`;
}
