import { emptyDoc, placeOf, starterDoc } from "@jamlong/document";
import { beforeEach, expect, test } from "vitest";
import {
  addLink,
  addNext,
  addObject,
  duplicate,
  linkProblem,
  openDoc,
  remove,
  reverse,
} from "./commands";
import { pack, unpack } from "./files";
import { edit, endStep, get, redo, set, undo } from "./store";

beforeEach(() => openDoc(emptyDoc()));

const names = () => Object.values(get().doc.model.blocks).map((b) => b.name);
const links = () => Object.values(get().doc.model.connections);

test("one drag is one step, and undo gives back the same document", () => {
  addObject("queue");
  const id = get().selected as string;
  const before = get().doc;
  for (let i = 0; i < 5; i++) {
    edit(({ layout }) => {
      const it = layout.blocks[id];
      if (it) it.x += 1;
    }, "move");
  }
  endStep();
  const after = get().doc;
  undo();
  expect(get().doc).toBe(before);
  redo();
  expect(get().doc).toBe(after);
  expect(get().past).toHaveLength(2);
});

test("an edit that changes nothing is not a step", () => {
  addObject("queue");
  edit(({ model }) => {
    model.name = "New model";
  });
  expect(get().past).toHaveLength(1);
});

test("adds the next object with a link, in free space", () => {
  addObject("source", { x: 0, y: 0 });
  const source = get().selected as string;
  addNext(source, "sink");
  addNext(source, "sink");
  expect(names()).toEqual(expect.arrayContaining(["Source", "Sink", "Sink 2"]));
  expect(links()).toHaveLength(2);
  const { doc } = get();
  const places = Object.keys(doc.model.blocks).map((id) => placeOf(doc, id));
  for (const a of places) {
    for (const b of places) {
      if (!a || !b || a === b) continue;
      const apart =
        a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.length <= b.y ||
        b.y + b.length <= a.y;
      expect(apart).toBe(true);
    }
  }
});

test("puts an object into a link", () => {
  addObject("source");
  addNext(get().selected as string, "sink");
  const [link = ""] = Object.keys(get().doc.model.connections);
  addObject("queue", undefined, { into: link });
  const queue = get().selected;
  expect(links()).toHaveLength(2);
  expect(
    links().filter((l) => l.from === queue || l.to === queue),
  ).toHaveLength(2);
});

test("refuses links that cannot work", () => {
  openDoc(starterDoc());
  const { doc } = get();
  expect(linkProblem(doc, "shipped", "orders")).toContain("cannot leave");
  expect(linkProblem(doc, "packing", "orders")).toContain("cannot enter");
  expect(linkProblem(doc, "orders", "orders")).not.toBeNull();
  expect(linkProblem(doc, "orders", "packing")).toContain("already");
  addLink("orders", "packing");
  reverse("l1");
  expect(get().past).toHaveLength(0);
});

test("deleting an object takes its links and its place in others with it", () => {
  openDoc(starterDoc());
  addObject("resourcePool");
  const pool = get().selected as string;
  edit(({ model }) => {
    const settings = model.blocks.packing?.settings;
    if (settings?.kind === "service") settings.pool = pool;
  });
  remove(pool);
  expect(get().doc.model.blocks.packing?.settings).not.toHaveProperty("pool");
  remove("packing");
  expect(links()).toHaveLength(0);
});

test("copies have their own name and place", () => {
  openDoc(starterDoc());
  set({ selected: "packing" });
  duplicate();
  expect(names()).toContain("Packing 2");
  expect(get().clip).toBeNull();
});

test("a saved file opens as the same model, and other files are refused", () => {
  openDoc(starterDoc());
  const { doc } = get();
  expect(unpack(pack(doc))).toEqual(doc);
  expect(() => unpack(new Uint8Array([1, 2, 3]))).toThrow(
    "not a Jamlong model",
  );
  const broken = structuredClone(doc);
  Object.assign(broken.layout.blocks.packing ?? {}, { x: "far" });
  expect(() => unpack(pack(broken))).toThrow("not a Jamlong model");
  const newer = { ...doc, model: { ...doc.model, schemaVersion: 99 } };
  expect(() => unpack(pack(newer))).toThrow("another version");
});
