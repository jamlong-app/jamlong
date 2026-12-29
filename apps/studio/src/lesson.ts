// The lesson that is going on: what it can see, what it does for the learner,
// and where the learner was. The lessons themselves are data in @jamlong/learn.
import {
  type Doc,
  emptyDoc,
  experimentsOf,
  insideOf,
  shownOf,
  specOf,
  toDoc,
} from "@jamlong/document";
import {
  type Action,
  fromHash,
  isDone,
  type Lesson,
  lessons,
  type Situation,
} from "@jamlong/learn";
import type {
  ExperimentsDocument,
  LayoutDocument,
  ModelDocument,
  TestsDocument,
} from "@jamlong/schema-types";
import {
  addLink,
  addNext,
  addObject,
  changeLinkLayout,
  choose,
  duplicateLinked,
  groupChosen,
  linkLike,
  linkProblem,
  moveBy,
  openAsEdit,
  openCopy,
  openDoc,
  toggleShown,
} from "./commands";
import { change as changeHours, define, goPage, reveal } from "./define";
import { addPathPoint, endTool } from "./drawing";
import {
  change,
  comparedRuns,
  openExperiment,
  runExperiment,
  setValue,
} from "./experiment";
import { keyOf } from "./runs";
import { edit, engine, get, openPath, prefer, set } from "./store";
import { text } from "./strings";
import { fitAtOnce, lookFrom, zoomToFit } from "./view";

/** Kept in the browser, so a lesson can be left and taken up again. */
export interface Progress {
  id: string;
  step: number;
  /** Whether this step is done. It stays done after an undo. */
  done: boolean;
  answer: number | null;
  /** Real time at which it began. Earlier runs do not count. */
  since: number;
}

export const lessonOf = (progress: Progress | null): Lesson | undefined =>
  lessons.find(({ id }) => id === progress?.id);

const files = import.meta.glob<{ default: unknown }>(
  "../../../examples/*/{model,layout,experiments,tests}.json",
);
/** Examples to start a model of one's own from. */
export const templates = [
  "warehouse",
  "production-line",
  "call-centre-teams",
  "online-shop",
  "furniture-workshop",
  "support-centre",
] as const;

export const openTemplate = async (name: (typeof templates)[number]) =>
  openDoc(await loadExample(name));

export async function loadExample(name: string): Promise<Doc> {
  const read = async (file: string) => {
    const load = files[`../../../examples/${name}/${file}.json`];
    if (!load) throw new Error(`There is no example ${name}`);
    return structuredClone((await load()).default);
  };
  const [model, layout] = await Promise.all([read("model"), read("layout")]);
  const more = async (file: string) =>
    `../../../examples/${name}/${file}.json` in files ? read(file) : undefined;
  const [experiments, tests] = [await more("experiments"), await more("tests")];
  return toDoc(
    model as ModelDocument,
    layout as LayoutDocument,
    experiments as ExperimentsDocument | undefined,
    tests as TestsDocument | undefined,
  );
}

/** The learner's own model is one undo away. */
function replaceModel(doc: Doc) {
  engine.clear();
  openAsEdit(doc);
  set({ selected: null, popup: null });
  fitAtOnce();
}

export async function startLesson(lesson: Lesson) {
  const doc = lesson.start ? await loadExample(lesson.start) : emptyDoc();
  doc.model.name = lesson.title;
  const isEmpty = Object.keys(get().root.model.blocks).length === 0;
  replaceModel(doc);
  const since = Date.now();
  const step = { step: 0, done: false, answer: null, since };
  prefer({ lesson: { id: lesson.id, ...step } });
  if (!isEmpty) set({ notice: text.lesson.replaced });
}

export const leaveLesson = () => prefer({ lesson: null });

export function nextStep() {
  const { lesson } = get().preferences;
  if (!lesson) return;
  const step = lesson.step + 1;
  prefer({ lesson: { ...lesson, step, done: false, answer: null } });
}

export function situation(): Situation | null {
  const { root: doc, frame, runs, preferences, view } = get();
  const { lesson } = preferences;
  if (!lesson) return null;
  const finished = runs.some(
    (run) =>
      run.stopped === undefined &&
      run.at >= lesson.since &&
      keyOf(run.doc) === keyOf(doc),
  );
  const started = finished || !["ready", "failed"].includes(frame.status);
  const compared = comparedRuns(doc);
  const { answer } = lesson;
  return { doc, in3d: !view.plan, started, finished, compared, answer };
}

/** Marks the step as done when it is. The panel calls this on every change. */
export function checkStep() {
  const { lesson } = get().preferences;
  const step = lessonOf(lesson)?.steps[lesson?.step ?? 0];
  const now = situation();
  if (lesson && step && now && !lesson.done && isDone(step, now)) {
    prefer({ lesson: { ...lesson, done: true } });
  }
}

const idOf = (kind: string) => {
  const { blocks } = get().doc.model;
  return Object.keys(blocks).find((id) => blocks[id]?.settings.kind === kind);
};

const firstSchedule = () => Object.keys(get().root.model.schedules ?? {})[0];

/** The link between objects of these kinds. */
const linkOf = (ends: [from: string, to: string] | undefined) => {
  const { connections } = get().doc.model;
  const [from, to] = ends?.map(idOf) ?? [];
  return Object.keys(connections).find(
    (id) => connections[id]?.from === from && connections[id]?.to === to,
  );
};

/** "Do it for me". Leaves alone what the learner did already. */
export function perform(actions: Action[]) {
  for (const action of actions) {
    switch (action.do) {
      case "add": {
        goPage("work");
        if (idOf(action.kind)) break;
        const after = action.after && idOf(action.after);
        if (after) addNext(after, action.kind);
        else addObject(action.kind, action.at, { into: linkOf(action.into) });
        zoomToFit();
        break;
      }
      case "schedule": {
        const id = firstSchedule() ?? define("schedule");
        reveal(id);
        const { times } = action;
        if (!times) break;
        changeHours("schedule", id, "hours", (it) => {
          it.hours = [{ times }];
        });
        break;
      }
      case "link": {
        const [from, to] = [idOf(action.from), idOf(action.to)];
        if (from && to && !linkProblem(get().doc, from, to)) addLink(from, to);
        break;
      }
      case "carry": {
        const fleet = idOf("fleet");
        const link = linkOf([action.from, action.to]);
        if (link && fleet) moveBy(link, fleet);
        break;
      }
      case "path": {
        const { doc } = get();
        const isThere = Object.keys(doc.layout.floor?.paths ?? {}).length > 0;
        if (!isThere) {
          set({ tool: { is: "path" } });
          for (const point of action.points) addPathPoint(point);
          endTool();
        }
        for (const [id, link] of Object.entries(doc.model.connections)) {
          if (link.movedBy) {
            changeLinkLayout(id, (it) => {
              it.line = "paths";
            });
          }
        }
        break;
      }
      case "look":
        lookFrom(false);
        break;
      case "group": {
        const { blocks } = get().doc.model;
        choose(
          Object.keys(blocks).filter(
            (id) => blocks[id]?.settings.kind === action.kind,
          ),
        );
        groupChosen();
        break;
      }
      case "show": {
        const { root } = get();
        const [of, block] = insideOf(root, action.kind) ?? [];
        const copy = Object.keys(root.model.blocks).find((id) => {
          const { settings } = root.model.blocks[id] ?? {};
          return settings?.kind === "subsystem" && settings.of === of;
        });
        if (!of || !block || !copy) break;
        openPath([]);
        openCopy(copy);
        const { name } = get().doc.model.blocks[block] ?? { name: "" };
        const spec = specOf(action.kind).settings.find(
          ({ key }) => key === action.key,
        );
        const label = `${name}, ${spec?.label.toLowerCase()}`;
        toggleShown(block, action.key, label);
        set({ selected: block });
        break;
      }
      case "copy": {
        openPath([]);
        const id = idOf("subsystem");
        const { model } = get().doc;
        const isThere = Object.values(model.blocks).filter(
          ({ settings }) => settings.kind === "subsystem",
        );
        if (!id) break;
        if (isThere.length > 1) linkLike(id);
        else duplicateLinked(id);
        zoomToFit();
        break;
      }
      case "own": {
        openPath([]);
        const { doc } = get();
        const id = Object.keys(doc.model.blocks).findLast(
          (it) => doc.model.blocks[it]?.settings.kind === "subsystem",
        );
        edit(({ model }) => {
          const settings = model.blocks[id ?? ""]?.settings;
          if (settings?.kind !== "subsystem") return;
          const shown = shownOf(doc, settings.of).find(
            (it) => it.spec.key === action.key,
          );
          settings.values ??= {};
          if (shown) settings.values[shown.id] = action.value;
        });
        if (id) set({ selected: id });
        break;
      }
      case "set": {
        // It can be inside a subsystem, which then opens.
        const inside = insideOf(get().root, action.kind);
        if (!idOf(action.kind) && inside) {
          const { blocks } = get().root.model;
          const copy = Object.keys(blocks).find((it) => {
            const { settings } = blocks[it] ?? {};
            return settings?.kind === "subsystem" && settings.of === inside[0];
          });
          openPath([]);
          if (copy) openCopy(copy);
        }
        const id = action.id ?? idOf(action.kind);
        edit(({ model }) => {
          const block = id ? model.blocks[id] : undefined;
          const { key, value } = action;
          if (block) Object.assign(block.settings, { [key]: value });
        });
        if (id) set({ selected: id });
        break;
      }
      case "logic": {
        const id = idOf(action.kind);
        edit(({ model }) => {
          const block = id ? model.blocks[id] : undefined;
          if (block) block.logic = action.logic;
        });
        set({ popup: null, ...(id && { selected: id }) });
        break;
      }
      case "name": {
        const other =
          action.of === "schedule" ? firstSchedule() : idOf(action.of);
        const id = idOf(action.kind);
        goPage("work");
        edit(({ model }) => {
          const block = id ? model.blocks[id] : undefined;
          if (block) Object.assign(block.settings, { [action.key]: other });
        });
        if (id) set({ selected: id });
        break;
      }
      case "scenario": {
        const { root } = get();
        const { scenarios } = experimentsOf(root);
        const { kind, key, name, value } = action;
        const block = Object.keys(root.model.blocks).find(
          (id) => root.model.blocks[id]?.settings.kind === kind,
        );
        if (!block) break;
        const isThere = scenarios.some((it) => it.name === name);
        if (!isThere) {
          const id = `s${Date.now()}`;
          change((it) => {
            it.scenarios.push({ id, name, values: {} });
          });
        }
        const number = isThere
          ? scenarios.findIndex((it) => it.name === name) + 1
          : scenarios.length + 1;
        setValue(number, { block, key }, value);
        break;
      }
      case "experiment":
        change((it) => {
          it.replications = action.runs;
        });
        openExperiment();
        void runExperiment();
        break;
      case "run":
      case "fastForward":
        engine.send({ do: action.do });
        break;
      case "answer": {
        const { lesson } = get().preferences;
        const { question } = lessonOf(lesson)?.steps[lesson?.step ?? 0] ?? {};
        const answer = question?.options.findIndex((it) => it.right) ?? 0;
        if (lesson) prefer({ lesson: { ...lesson, answer } });
      }
    }
  }
}

/** Opens what the address asks for: ?lesson=first-queue, or a model after #. */
export function openAddress() {
  const id = new URLSearchParams(location.search).get("lesson");
  const lesson = lessons.find((it) => it.id === id);
  const shared = fromHash(location.hash);
  if (!lesson && !shared) return;
  // So that a reload keeps the work instead of starting over.
  history.replaceState(null, "", location.pathname);
  if (lesson) {
    startLesson(lesson);
  } else if (shared) {
    const isEmpty = Object.keys(get().root.model.blocks).length === 0;
    replaceModel(
      toDoc(
        ...([shared.model, shared.layout] as const),
        ...([shared.experiments, shared.tests] as const),
      ),
    );
    if (!isEmpty) set({ notice: text.lesson.replaced });
  }
}
