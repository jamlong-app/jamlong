// The lesson that is going on: what it can see, what it does for the learner,
// and where the learner was. The lessons themselves are data in @jamlong/learn.
import { type Doc, emptyDoc, toDoc } from "@jamlong/document";
import {
  type Action,
  fromHash,
  isDone,
  type Lesson,
  lessons,
  type Situation,
} from "@jamlong/learn";
import type { LayoutDocument, ModelDocument } from "@jamlong/schema-types";
import {
  addLink,
  addNext,
  addObject,
  linkProblem,
  openAsEdit,
  zoomToFit,
} from "./commands";
import { keyOf } from "./runs";
import { edit, engine, get, prefer, set } from "./store";
import { text } from "./strings";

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
  "../../../examples/*/{model,layout}.json",
);
async function loadExample(name: string): Promise<Doc> {
  const read = async (file: string) => {
    const load = files[`../../../examples/${name}/${file}.json`];
    if (!load) throw new Error(`There is no example ${name}`);
    return structuredClone((await load()).default);
  };
  const [model, layout] = await Promise.all([read("model"), read("layout")]);
  return toDoc(model as ModelDocument, layout as LayoutDocument);
}

/** The learner's own model is one undo away. */
function replaceModel(doc: Doc) {
  engine.clear();
  openAsEdit(doc);
  set({ selected: null, popup: null });
  zoomToFit();
}

export async function startLesson(lesson: Lesson) {
  const doc = lesson.start ? await loadExample(lesson.start) : emptyDoc();
  doc.model.name = lesson.title;
  const isEmpty = Object.keys(get().doc.model.blocks).length === 0;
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
  const { doc, frame, runs, preferences } = get();
  const { lesson } = preferences;
  if (!lesson) return null;
  const finished = runs.some(
    (run) =>
      run.stopped === undefined &&
      run.at >= lesson.since &&
      keyOf(run.doc) === keyOf(doc),
  );
  const started = finished || !["ready", "failed"].includes(frame.status);
  return { doc, started, finished, answer: lesson.answer };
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

/** "Do it for me". Leaves alone what the learner did already. */
export function perform(actions: Action[]) {
  for (const action of actions) {
    switch (action.do) {
      case "add": {
        if (idOf(action.kind)) break;
        const after = action.after && idOf(action.after);
        if (after) addNext(after, action.kind);
        else addObject(action.kind);
        zoomToFit();
        break;
      }
      case "link": {
        const [from, to] = [idOf(action.from), idOf(action.to)];
        if (from && to && !linkProblem(get().doc, from, to)) addLink(from, to);
        break;
      }
      case "set": {
        const id = idOf(action.kind);
        edit(({ model }) => {
          const block = id ? model.blocks[id] : undefined;
          const { key, value } = action;
          if (block) Object.assign(block.settings, { [key]: value });
        });
        if (id) set({ selected: id });
        break;
      }
      case "name": {
        const [id, other] = [idOf(action.kind), idOf(action.of)];
        edit(({ model }) => {
          const block = id ? model.blocks[id] : undefined;
          if (block) Object.assign(block.settings, { [action.key]: other });
        });
        if (id) set({ selected: id });
        break;
      }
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
    const isEmpty = Object.keys(get().doc.model.blocks).length === 0;
    replaceModel(toDoc(shared.model, shared.layout));
    if (!isEmpty) set({ notice: text.lesson.replaced });
  }
}
