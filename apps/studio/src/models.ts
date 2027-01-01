// The open models. Each has a tab. The one in front is in the store itself, and
// the others keep there what they need to come back as they were left.

import { type Doc, emptyDoc, toDoc } from "@jamlong/document";
import { cancelExperiment } from "./experiment";
import { withLastCurrency } from "./pricing";
import {
  freshState,
  get,
  type ModelState,
  newModelId,
  type OpenModel,
  prefer,
  type Studio,
  set,
} from "./store";
import { text } from "./strings";
import { aim, fitAtOnce, showView } from "./view";

type Models = Pick<Studio, "models" | "root">;

export const rootOf = ({ root }: Models, { held }: OpenModel): Doc =>
  held?.root ?? root;

/** Whether it has changes that are not in its file. */
export const isChanged = (state: Models, model: OpenModel) =>
  rootOf(state, model) !== model.saved;

/** A new model in which nobody did anything yet. */
export const isUntouched = (state: Studio, model: OpenModel) =>
  !model.inFile &&
  !isChanged(state, model) &&
  Object.keys(rootOf(state, model).model.blocks).length === 0 &&
  state.preferences.lesson?.model !== model.id;

/** What the tabs say. Two models can have one name, so the next gets a number. */
export function namesOfModels(state: Models) {
  const seen = new Map<string, number>();
  return state.models.map((model) => {
    const name = rootOf(state, model).model.name || text.models.noName;
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return { name, number: count > 1 ? ` (${count})` : "" };
  });
}

/** What a field says goes into the model before that goes away. */
function finishTyping() {
  const it = globalThis.document?.activeElement;
  if (it?.matches("input, textarea")) (it as HTMLElement).blur();
}

const keysOfModel = Object.keys(
  freshState(get().root, get()),
) as (keyof ModelState)[];

const closed = {
  ...{ popup: null, linking: null, tool: null, notice: "" },
  viewTo: null,
} satisfies Partial<Studio>;

/** The open models, with everything of the one in front put away. */
function putAway(): OpenModel[] {
  finishTyping();
  if (get().experiment.is === "running") cancelExperiment();
  // A glide would go on over the next model.
  showView(aim());
  const state = get();
  const held = Object.fromEntries(
    keysOfModel.map((key) => [key, state[key]]),
  ) as unknown as ModelState;
  return state.models.map((it) =>
    it.id === state.opened ? { ...it, held: { ...held, editing: null } } : it,
  );
}

/** Puts one of these in front. The floor fits its view if it has another size. */
function bring(models: OpenModel[], id: number) {
  const it = models.find((model) => model.id === id);
  if (!it?.held) return;
  set({
    ...{ ...it.held, ...closed, opened: id },
    models: models.map((model) =>
      model === it ? { ...it, held: null } : model,
    ),
  });
}

export function showModel(id: number) {
  if (id !== get().opened) bring(putAway(), id);
}

/** Opens a model beside the others. Only an untouched new one goes for it. */
export function openDoc(doc: Doc, inFile = false) {
  const { model, layout, experiments, tests, assets } = doc;
  const root = toDoc(model, layout, experiments, tests, assets);
  const state = get();
  const spare = state.models.find(
    (it) => it.id === state.opened && isUntouched(state, it),
  );
  const others = putAway().filter((it) => it.id !== spare?.id);
  const id = newModelId();
  const held = freshState(root, get());
  bring([...others, { id, saved: root, inFile, held }], id);
  fitAtOnce();
}

export function openNew() {
  const state = get();
  const names = state.models.map((it) => rootOf(state, it).model.name);
  const doc = withLastCurrency(emptyDoc());
  const { name } = doc.model;
  let [now, count] = [name, 1];
  while (names.includes(now)) now = `${name} ${++count}`;
  openDoc({ ...doc, model: { ...doc.model, name: now } });
}

/** Goes to the next tab, or with -1 to the one before. */
export function turnModel(step: 1 | -1) {
  const { models, opened } = get();
  const at = models.findIndex((it) => it.id === opened);
  const next = models[(at + step + models.length) % models.length];
  if (next) showModel(next.id);
}

/** Closes a model, after a question if that would lose something. */
export function closeModel(id: number) {
  const model = get().models.find((it) => it.id === id);
  if (!model) return;
  if (id === get().opened) finishTyping();
  if (!isChanged(get(), model)) {
    dropModel(id);
    return;
  }
  // Whoever is asked about a model should see it.
  showModel(id);
  set({ popup: { type: "close", id } });
}

/** Closes a model, whatever is lost. The last one leaves a new one. */
export function dropModel(id: number) {
  const { models, opened, preferences } = get();
  const at = models.findIndex((it) => it.id === id);
  if (at < 0) return;
  if (preferences.lesson?.model === id) prefer({ lesson: null });
  if (id !== opened) {
    set({ models: models.filter((it) => it.id !== id) });
    return;
  }
  const others = putAway().filter((it) => it.id !== id);
  const next = others[Math.min(at, others.length - 1)];
  if (next) {
    bring(others, next.id);
    return;
  }
  const root = withLastCurrency(emptyDoc());
  const held = freshState(root, get());
  const fresh = newModelId();
  bring([{ id: fresh, saved: root, inFile: false, held }], fresh);
  fitAtOnce();
}

/** The model in front is now as in its file. */
export const markSaved = () =>
  set(({ models, opened, root }) => ({
    models: models.map((it) =>
      it.id === opened ? { ...it, saved: root, inFile: true } : it,
    ),
  }));

/** A model that the browser kept. */
export interface Kept {
  id: number;
  doc: Doc;
  inFile: boolean;
  isChanged: boolean;
  /** From before there could be several. */
  isOld?: boolean;
}

/** Opens what was open when the window was closed. */
export function openKept(kept: Kept[], front: number) {
  const { view, preferences } = get();
  // None was on the floor yet, so each is fitted when it first comes in front.
  const size = { width: 0, height: 0 };
  const models = kept.map(
    ({ id, doc, inFile, isChanged }): OpenModel => ({
      ...{ id, inFile, saved: isChanged ? null : doc },
      held: freshState(doc, { view, size }),
    }),
  );
  const it = kept.find(({ id }) => id === front) ?? kept.at(-1);
  if (!it) return;
  newModelId(Math.max(...kept.map(({ id }) => id)));
  bring(models, it.id);
  const { lesson } = preferences;
  if (!lesson) return;
  // Before there were tabs, a lesson was about the only model.
  const { model = it.id } = lesson;
  const isOpen = kept.some(({ id }) => id === model);
  prefer({ lesson: isOpen ? { ...lesson, model } : null });
}
