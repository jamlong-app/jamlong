import {
  emptyDoc,
  linksAt,
  numbersOf,
  placeOf,
  placesOn,
  starterDoc,
  usersOf,
} from "@jamlong/document";
import { beforeEach, expect, test, vi } from "vitest";
import {
  addLink,
  addNext,
  addObject,
  changeMeasure,
  copy,
  duplicate,
  goOut,
  groupChosen,
  linkProblem,
  moveBy,
  moveOnBelt,
  newId,
  openCopy,
  paste,
  remove,
  renumber,
  reverse,
  toggleShown,
} from "./commands";
import { define, formulaOf, nameOfUser, renameTo, undefine } from "./define";
import { pack, unpack } from "./files";
import { openDoc } from "./models";
import { edit, endStep, get, redo, set, undo } from "./store";

// There is no page here to look for a field in.
vi.stubGlobal("requestAnimationFrame", () => 0);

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

test("links are numbered as they are drawn, and can change places", () => {
  addObject("select");
  const select = get().selected as string;
  const ends = Array.from({ length: 4 }, () => {
    addNext(select, "sink");
    return get().selected as string;
  });
  const targets = () =>
    linksAt(get().doc, select, "exit").map(
      (id) => get().doc.model.connections[id]?.to,
    );
  expect(targets()).toEqual(ends);
  const [, , third = ""] = linksAt(get().doc, select, "exit");
  expect(numbersOf(get().doc, third)).toEqual({ exit: 3, entrance: null });
  renumber(third, "exit", 1);
  const [a, b, c, d] = ends;
  expect(targets()).toEqual([c, a, b, d]);

  // An object in the middle of a link keeps the numbers at both ends.
  addObject("combine");
  const combine = get().selected as string;
  addLink(select, combine);
  addNext(select, "queue");
  addLink(get().selected as string, combine);
  const [first = ""] = linksAt(get().doc, combine, "entrance");
  addObject("delay", { x: 0, y: 0 }, { into: first });
  const delay = get().selected;
  const [now = ""] = linksAt(get().doc, combine, "entrance");
  expect(get().doc.model.connections[now]?.from).toBe(delay);
  expect(numbersOf(get().doc, now).entrance).toBe(1);
  expect(numbersOf(get().doc, first).exit).toBe(5);
});

test("the first Storage is for those that wait for one", () => {
  addObject("store");
  const store = get().selected as string;
  const settings = () => get().doc.model.blocks[store]?.settings;
  expect(settings()).not.toHaveProperty("storage");
  addObject("storage");
  const first = get().selected as string;
  expect(settings()).toMatchObject({ storage: first });
  addObject("retrieve");
  expect(
    get().doc.model.blocks[get().selected as string]?.settings,
  ).toMatchObject({ storage: first });
  // A second one takes nobody away.
  addObject("storage");
  expect(settings()).toMatchObject({ storage: first });
});

test("an object that needs another one finds the only one, and forgets it", () => {
  addObject("startTimer");
  const start = get().selected as string;
  addObject("stopTimer");
  const stop = get().selected as string;
  const settings = () => get().doc.model.blocks[stop]?.settings;
  expect(settings()).toMatchObject({ start });
  duplicate();
  expect(
    get().doc.model.blocks[get().selected as string]?.settings,
  ).toMatchObject({ start });
  remove(start);
  expect(settings()).not.toHaveProperty("start");

  // Pasted into a model without it, it names nobody.
  undo();
  set({ selected: stop });
  duplicate();
  const { clip } = get();
  const block = get().doc.model.blocks[stop];
  const layout = get().doc.layout.blocks[stop];
  if (!block || !layout) throw new Error("it is there");
  openDoc(emptyDoc());
  set({ clip: { block, layout } });
  paste();
  expect(Object.values(get().doc.model.blocks)[0]?.settings).toEqual({
    kind: "stopTimer",
    route: "shortestQueue",
  });
  set({ clip });
});

test("what an object uses cannot be removed", () => {
  define("otype");
  define("otype");
  define("attribute");
  const { entityTypes = {}, attributes = {} } = get().doc.model;
  const [type = "", other = ""] = Object.keys(entityTypes);
  const [lines = ""] = Object.keys(attributes);
  expect(entityTypes[other]?.name).toBe("Type 2");
  addObject("source");
  const source = get().selected as string;
  addObject("service");
  const service = get().selected as string;
  const now = (id: string) => get().doc.model.blocks[id]?.settings;
  edit(({ model }) => {
    Object.assign(model.blocks[source]?.settings ?? {}, { entityType: type });
    Object.assign(model.blocks[service]?.settings ?? {}, {
      ...{ order: "highestFirst", orderBy: lines },
      time: "entity.attribute * 1 min",
      patience: "2 * entity.attribute * 1 min",
    });
    const values = { [lines]: "3" };
    Object.assign(model.entityTypes?.[type] ?? {}, { values });
  });

  // As a time, it needs no time for each, and the number 3 means nothing.
  changeMeasure(lines, "time");
  // A longer formula stays, and shows what is wrong with it.
  expect(now(service)).toMatchObject({
    ...{ time: "entity.attribute", patience: "2 * entity.attribute * 1 min" },
  });
  expect(get().doc.model.entityTypes?.[type]?.values).toEqual({});

  undefine("attribute", lines);
  expect(get().notice).toContain("Service");
  expect(Object.keys(get().doc.model.attributes ?? {})).toEqual([lines]);
  undefine("otype", type);
  expect(get().notice).toContain("Source");
  // The other one is not used, and a removed line gives way to the next.
  if (other) undefine("otype", other);
  expect(Object.keys(get().doc.model.entityTypes ?? {})).toEqual([type]);
  expect(get().picks.otype).toBe(type);
  remove(source);
  remove(service);
  undefine("attribute", lines);
  expect(get().doc.model.attributes).toEqual({});
});

test("a new name is followed wherever it is written", () => {
  define("input");
  const id = Object.keys(get().root.model.parameters ?? {})[0] ?? "";
  addObject("service");
  const service = get().selected as string;
  edit(({ model }) => {
    Object.assign(model.blocks[service]?.settings ?? {}, {
      time: `${formulaOf(get().root, "input", id)} * 1 min`,
    });
  });
  const users = usersOf(get().root, id).map(nameOfUser);
  expect(users).toEqual(["Service"]);
  expect(renameTo("input", id, "")).not.toBeNull();
  expect(renameTo("input", id, "Minutes for each")).toBeNull();
  expect(get().doc.model.blocks[service]?.settings).toMatchObject({
    time: "minutes_for_each * 1 min",
  });
  define("input");
  const other = get().picks.input ?? "";
  expect(renameTo("input", other, "minutes for each")).not.toBeNull();
});

/* Subsystems */

const idNamed = (name: string) =>
  Object.entries(get().doc.model.blocks).find(
    ([, b]) => b.name === name,
  )?.[0] ?? "";

function openTable() {
  openDoc(starterDoc());
  set({ selected: idNamed("Packing") });
  groupChosen();
  openCopy(get().selected as string);
}

test("the inside of a subsystem is a floor, with one history for all", () => {
  openTable();
  expect(names().sort()).toEqual(["Packing", "Way in", "Way out"]);
  const steps = get().past.length;
  addObject("queue");
  expect(names()).toContain("Queue");
  expect(Object.values(get().root.model.blocks)).toHaveLength(3);
  expect(get().past).toHaveLength(steps + 1);
  undo();
  expect(names()).not.toContain("Queue");
  expect(get().path).toHaveLength(1);
  // Without the subsystem there is nothing to be in.
  undo();
  expect(get().path).toHaveLength(0);
  expect(names()).toContain("Packing");
});

test("a second copy has a setting of its own", () => {
  openTable();
  const packing = idNamed("Packing");
  toggleShown(packing, "workers", "Packers");
  goOut();
  duplicate();
  const id = get().selected as string;
  const { subsystems = {} } = get().doc.model;
  expect(Object.keys(subsystems)).toHaveLength(1);
  const [key = ""] = Object.keys(Object.values(subsystems)[0]?.settings ?? {});
  edit(({ model }) => {
    const settings = model.blocks[id]?.settings;
    if (settings?.kind === "subsystem") settings.values = { [key]: 4 };
  });
  // Hiding it inside takes the value away in every copy.
  openCopy(id);
  toggleShown(packing, "workers", "Packers");
  goOut();
  const settings = get().doc.model.blocks[id]?.settings;
  expect(settings?.kind === "subsystem" && settings.values).toEqual({});
});

test("a door that goes takes its links outside with it", () => {
  openTable();
  const count = Object.keys(get().root.model.connections).length;
  const steps = get().past.length;
  remove(idNamed("Way out"));
  expect(Object.keys(get().root.model.connections)).toHaveLength(count - 1);
  // It is one step to undo.
  expect(get().past).toHaveLength(steps + 1);
});

test("a subsystem cannot go into itself", () => {
  openTable();
  goOut();
  const id = get().selected as string;
  copy();
  openCopy(id);
  paste();
  expect(get().notice).toContain("cannot contain itself");
  expect(names()).toHaveLength(3);
});

test("a copy brings its subsystem into another model", () => {
  openTable();
  goOut();
  copy();
  openDoc(emptyDoc());
  paste();
  expect(names()).toEqual(["Subsystem"]);
  expect(Object.keys(get().doc.model.subsystems ?? {})).toHaveLength(1);
  // A second one uses the same.
  paste();
  expect(Object.keys(get().doc.model.subsystems ?? {})).toHaveLength(1);
});

test("a file keeps subsystems", () => {
  openTable();
  const { root } = get();
  expect(unpack(pack(root))).toEqual(root);
});

test("a new subsystem has a way through and links to what is before it", () => {
  openDoc(starterDoc());
  const orders = idNamed("Orders arrive");
  addNext(orders, "subsystem");
  const link = links().at(-1);
  expect(link?.from).toBe(orders);
  expect(link?.toWay).toBeTruthy();
});

test("a new object comes last, whatever its random ID is", () => {
  const random = vi.spyOn(crypto, "getRandomValues");
  for (const first of [0, 0x12, 0x5f, 0x60, 0x99, 0xff]) {
    random.mockImplementation((bytes) => {
      (bytes as Uint8Array).set([first, 0x34, 0x56, 0x78, 0x90]);
      return bytes;
    });
    expect(newId()).toMatch(/^[a-f][0-9a-f]{9}$/);
  }
  random.mockRestore();
});

test("a link becomes a conveyor with its own speed, and goes back", () => {
  openDoc(starterDoc());
  const [id = ""] = Object.keys(get().doc.model.connections);
  const link = () => get().doc.model.connections[id];
  const before = link();
  expect(placesOn(get().doc, id)).toBeNull();
  moveOnBelt(id);
  expect(link()?.speed).toEqual({ value: 0.5, unit: "m/s" });
  edit(({ model }) => {
    const it = model.connections[id];
    const length = { value: 4.9, unit: "m" as const };
    if (it) it.distance = { mode: "typed", length };
    if (it?.belt) it.belt.room = { value: 70, unit: "cm" };
  });
  // As the compiler counts, see its test about rounding.
  expect(placesOn(get().doc, id)).toBe(7);
  moveBy(id, null);
  expect(link()).toEqual({ ...before, distance: link()?.distance });

  // Somebody chose this speed.
  const speed = { value: 2, unit: "m/s" as const };
  edit(({ model }) => {
    Object.assign(model.connections[id] ?? {}, { speed });
  });
  moveOnBelt(id);
  moveBy(id, null);
  expect(link()?.speed).toEqual(speed);
});

test("a part of a pack is there once, until somebody changes it", () => {
  const parts = () => get().root.model.subsystems ?? {};
  const ofLast = () => {
    const it = get().doc.model.blocks[get().selected as string]?.settings;
    return it?.kind === "subsystem" ? it.of : undefined;
  };
  addObject("pack:warehousing-packing");
  expect(ofLast()).toBe("warehousing-packing");
  expect(parts()["warehousing-packing"]?.name).toBe("Packing");
  addObject("pack:warehousing-packing");
  expect(Object.keys(parts())).toHaveLength(1);
  expect(names()).toEqual(["Packing", "Packing 2"]);

  // Changed inside, it is one of the model. The pack still gives the first one.
  openCopy(get().selected as string);
  edit(({ model }) => {
    if (model.blocks.pack) model.blocks.pack.name = "Pack by hand";
  });
  goOut();
  addObject("pack:warehousing-packing");
  expect(Object.keys(parts())).toHaveLength(2);
  expect(ofLast()).not.toBe("warehousing-packing");
  expect(parts()[ofLast() ?? ""]?.blocks?.pack?.name).toBe("Pack");

  // Inside itself, it would never end.
  openCopy(get().selected as string);
  const open = get().path.at(-1)?.of;
  addObject("pack:warehousing-packing");
  expect(ofLast()).not.toBe(open);
});

test("a copied object brings the functions that it uses", () => {
  const logic = { script: "return 1" };
  addObject("sink");
  const id = get().selected as string;
  edit(({ model }) => {
    model.functions = {
      ...{ a: { name: "one", logic }, b: { name: "two", logic } },
      c: { name: "three", logic: { script: "return one()" } },
    };
    Object.assign(model.blocks[id] ?? {}, {
      logic: { script: "function on_arrive(entity) print(three()) end" },
    });
  });
  copy();
  const { clip } = get();
  const names = () =>
    Object.values(get().root.model.functions ?? {}).map((it) => it.name);
  // Here they are already.
  paste();
  expect(names()).toEqual(["one", "two", "three"]);
  expect(usersOf(get().root, "c")).toHaveLength(2);
  openDoc(emptyDoc());
  set({ clip });
  paste();
  expect(names().sort()).toEqual(["one", "three"]);
  paste();
  expect(names()).toHaveLength(2);
});
