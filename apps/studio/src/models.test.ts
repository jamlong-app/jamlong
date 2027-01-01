import { type Doc, emptyDoc, starterDoc } from "@jamlong/document";
import { beforeEach, expect, test } from "vitest";
import { lessonHere } from "./lesson";
import {
  closeModel,
  dropModel,
  isChanged,
  markSaved,
  namesOfModels,
  openDoc,
  openKept,
  openNew,
  showModel,
  turnModel,
} from "./models";
import { edit, get, prefer, set, undo } from "./store";

const names = () =>
  namesOfModels(get()).map(({ name, number }) => name + number);
const ids = () => get().models.map(({ id }) => id);
const called = (name: string): Doc => {
  const doc = starterDoc();
  return { ...doc, model: { ...doc.model, name } };
};
const rename = (name: string) =>
  edit(({ model }) => {
    model.name = name;
  });
const front = () => {
  const { models, opened } = get();
  const it = models.find(({ id }) => id === opened);
  if (!it) throw new Error("No model is in front");
  return it;
};

beforeEach(() => {
  prefer({ lesson: null });
  for (const id of ids()) dropModel(id);
});

test("an untouched new model gives its place away, and nothing else does", () => {
  expect(names()).toEqual(["New model"]);
  openDoc(called("A"));
  expect(names()).toEqual(["A"]);
  openDoc(called("A"));
  openNew();
  expect(names()).toEqual(["A", "A (2)", "New model"]);
  rename("Mine");
  openNew();
  openDoc(called("B"));
  expect(names()).toEqual(["A", "A (2)", "Mine", "B"]);
});

test("each keeps what belongs to it, and shares what belongs to the person", () => {
  openDoc(called("A"));
  const [a = 0] = ids();
  set({ selected: "packing", page: "defs", stops: [{ kinds: ["done"] }] });
  rename("A1");
  openDoc(called("B"));
  expect(get()).toMatchObject({ selected: null, page: "work", stops: [] });
  expect(get().past).toEqual([]);
  prefer({ speed: 5 });
  rename("B1");
  undo();
  expect(get().root.model.name).toBe("B");

  showModel(a);
  expect(get()).toMatchObject({ selected: "packing", page: "defs" });
  expect(get().stops).toHaveLength(1);
  expect(get().preferences.speed).toBe(5);
  expect(front().held).toBeNull();
  undo();
  expect(get().root.model.name).toBe("A");
  turnModel(1);
  expect(get().root.model.name).toBe("B");
  turnModel(1);
  expect(get().root.model.name).toBe("A");
});

test("knows what is not in a file, also after an undo", () => {
  openDoc(called("A"), true);
  expect(isChanged(get(), front())).toBe(false);
  rename("A1");
  expect(isChanged(get(), front())).toBe(true);
  undo();
  expect(isChanged(get(), front())).toBe(false);
  rename("A2");
  markSaved();
  expect(isChanged(get(), front())).toBe(false);
  undo();
  expect(isChanged(get(), front())).toBe(true);
});

test("asks about a model with changes, which comes in front", () => {
  openDoc(called("A"));
  rename("A1");
  openDoc(called("B"));
  const [a = 0, b = 0] = ids();
  closeModel(a);
  expect(get().opened).toBe(a);
  expect(get().popup).toEqual({ type: "close", id: a });
  expect(ids()).toEqual([a, b]);
  dropModel(a);
  expect(get().popup).toBeNull();
  expect(names()).toEqual(["B"]);
  closeModel(b);
  expect(names()).toEqual(["New model"]);
});

test("closing brings the next one in front, or the last", () => {
  for (const name of ["A", "B", "C"]) openDoc(called(name));
  const [, b = 0, c = 0] = ids();
  showModel(b);
  dropModel(b);
  expect(get().opened).toBe(c);
  dropModel(c);
  expect(get().root.model.name).toBe("A");
});

test("a lesson belongs to one model, and goes with it", () => {
  openDoc(called("A"));
  const [a = 0] = ids();
  openDoc(called("Lesson"));
  const { opened } = get();
  const step = { step: 0, done: false, answer: null, since: 0 };
  prefer({ lesson: { id: "first-queue", ...step, model: opened } });
  expect(lessonHere(get())).not.toBeNull();
  showModel(a);
  expect(lessonHere(get())).toBeNull();
  dropModel(opened);
  expect(get().preferences.lesson).toBeNull();
});

test("brings back what was open, with its marks", () => {
  const [one, two] = [called("A"), called("B")];
  const step = { step: 0, done: false, answer: null, since: 0 };
  // From before there were tabs, so it does not say which model.
  prefer({ lesson: { id: "first-queue", ...step } });
  openKept(
    [
      { id: 5, doc: one, inFile: true, isChanged: true },
      { id: 7, doc: two, inFile: true, isChanged: false },
    ],
    7,
  );
  expect(get().opened).toBe(7);
  expect(get().models.map((it) => isChanged(get(), it))).toEqual([true, false]);
  expect(get().preferences.lesson?.model).toBe(7);
  openDoc(emptyDoc());
  expect(new Set(ids()).size).toBe(3);
});
