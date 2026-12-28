import type { Settings } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import { type Doc, linkLength, starterDoc, titleOf } from "./document";
import {
  contains,
  findIn,
  group,
  prefixOf,
  putBack,
  shownOf,
  ungroup,
  validPath,
  viewOf,
  whyNotGroup,
} from "./subsystems";

let count = 0;
const newId = () => `n${++count}`;

/** Orders, a queue and packing with a crew, then shipping. */
function model(): Doc {
  const doc = starterDoc();
  const packing = doc.model.blocks.packing?.settings as Record<string, unknown>;
  packing.pool = "crew";
  doc.model.blocks.crew = {
    name: "Crew",
    settings: { kind: "resourcePool", size: 2 } as Settings,
  };
  doc.layout.blocks.crew = { x: 12, y: 20 };
  return doc;
}

const copyOf = (doc: Doc, id: string) => {
  const settings = doc.model.blocks[id]?.settings;
  if (settings?.kind !== "subsystem") throw new Error(`${id} is no copy`);
  return settings;
};

test("grouping makes doors, and links take as long as before", () => {
  const before = model();
  const lengths = ["l1", "l2"].map((id) => linkLength(before, id).value);
  const { doc, copy } = group(before, ["packing"], "Table", newId);
  const { of, values = {} } = copyOf(doc, copy);
  const part = doc.model.subsystems?.[of ?? ""];
  const kinds = Object.values(part?.blocks ?? {}).map((b) => b.settings.kind);
  expect(kinds.sort()).toEqual(["service", "wayIn", "wayOut"]);
  expect(Object.keys(doc.model.blocks).sort()).toEqual(
    ["crew", "orders", "shipped", copy].sort(),
  );
  ["l1", "l2"].forEach((id, i) => {
    expect(linkLength(doc, id).value).toBeCloseTo(lengths[i] as number, 3);
  });
  // The crew stays outside, so it is a setting of the copy.
  const [shown] = shownOf(doc, of);
  expect(shown?.spec.key).toBe("pool");
  expect(values[shown?.id ?? ""]).toBe("crew");
  // The model before did not change.
  expect(before.model.blocks.packing).toBeDefined();
});

test("ungrouping gives back what was grouped", () => {
  const before = model();
  const grouped = group(before, ["packing"], "Table", newId);
  const next = ungroup(grouped.doc, grouped.copy, newId);
  if (!next) throw new Error("It did not ungroup");
  const [id = ""] = next.ids;
  expect(next.ids).toHaveLength(1);
  expect(next.doc.model.blocks[id]).toEqual(before.model.blocks.packing);
  expect(next.doc.layout.blocks[id]).toEqual(before.layout.blocks.packing);
  const links = Object.entries(next.doc.model.connections);
  expect(links.map(([, l]) => [l.from, l.to])).toEqual(
    expect.arrayContaining([
      ["orders", id],
      [id, "shipped"],
    ]),
  );
  for (const [key, link] of links) {
    const old = link.from === "orders" ? "l1" : "l2";
    expect(linkLength(next.doc, key).value).toBeCloseTo(
      linkLength(before, old).value,
      2,
    );
  }
});

test("an object cannot go in without the one that uses it", () => {
  expect(whyNotGroup(model(), ["crew"])).toEqual(["Packing", "Crew"]);
  expect(whyNotGroup(model(), ["crew", "packing"])).toBeNull();
});

test("a Fleet goes in with its links, and comes out with them", () => {
  const doc = model();
  doc.model.blocks.trucks = {
    name: "Trucks",
    settings: { kind: "fleet" } as Settings,
  };
  doc.layout.blocks.trucks = { x: 12, y: 30 };
  Object.assign(doc.model.connections.l2 ?? {}, { movedBy: "trucks" });
  const both = ["packing", "shipped", "crew", "trucks"];
  // A link that goes in needs its Fleet inside, and one that does not, outside.
  const needs = ["Packing → Shipped", "Trucks"];
  expect(whyNotGroup(doc, both.slice(0, 3))).toEqual(needs);
  expect(whyNotGroup(doc, ["packing", "crew", "trucks"])).toEqual(needs);
  expect(whyNotGroup(doc, ["packing", "crew"])).toBeNull();
  expect(whyNotGroup(doc, both)).toBeNull();
  const { doc: grouped, copy } = group(doc, both, "Hall", newId);
  const next = ungroup(grouped, copy, newId);
  const { blocks = {}, connections = {} } = next?.doc.model ?? {};
  const carried = Object.values(connections).flatMap((it) =>
    it.movedBy ? [[it.from, it.movedBy].map((id) => blocks[id]?.name)] : [],
  );
  expect(carried).toEqual([["Packing", "Trucks"]]);
});

test("a conveyor at the border stays one, and only one part of it", () => {
  const doc = model();
  const belt = { room: { value: 1, unit: "m" as const } };
  const speed = { value: 0.4, unit: "m/s" as const };
  Object.assign(doc.model.connections.l1 ?? {}, { belt, speed });
  const { doc: grouped, copy } = group(doc, ["packing"], "Table", newId);
  const belts = (it: Doc) =>
    Object.values(it.model.connections).filter((link) => link.belt);
  expect(belts(grouped)).toHaveLength(1);
  const of = copyOf(grouped, copy).of ?? "";
  const inside = viewOf(grouped, [{ copy, of }]);
  expect(belts(inside)).toHaveLength(0);
  const back = belts(ungroup(grouped, copy, newId)?.doc ?? doc);
  expect(back).toMatchObject([{ from: "orders", belt, speed }]);

  // The part inside can be the conveyor as well.
  const inner = Object.values(
    grouped.model.subsystems?.[of]?.connections ?? {},
  ).find((link) => link.to === "packing");
  const outer = belts(grouped)[0];
  Object.assign(inner ?? {}, { belt, speed });
  delete outer?.belt;
  delete outer?.speed;
  const next = belts(ungroup(grouped, copy, newId)?.doc ?? doc);
  expect(next).toMatchObject([{ from: "orders", belt, speed }]);
});

test("an open subsystem is a floor, and its changes go back", () => {
  const { doc, copy } = group(model(), ["packing"], "Table", newId);
  const of = copyOf(doc, copy).of ?? "";
  const path = [{ copy, of }];
  const view = viewOf(doc, path);
  expect(view.model.blocks.packing?.name).toBe("Packing");
  const changed = structuredClone(view);
  delete changed.model.blocks.packing;
  changed.model.name = "Other";
  const next = putBack(doc, path, changed);
  expect(next.model.name).toBe("Other");
  expect(next.model.blocks[copy]).toBeDefined();
  expect(next.model.subsystems?.[of]?.blocks?.packing).toBeUndefined();
  expect(viewOf(next, path).model.blocks).toEqual(changed.model.blocks);
});

test("names and paths follow the IDs of the engine", () => {
  const first = group(model(), ["packing"], "Table", newId);
  const { doc, copy } = group(first.doc, [first.copy], "Hall", newId);
  const full = `${copy}/${first.copy}/packing`;
  const { path, id } = findIn(doc, full);
  expect(id).toBe("packing");
  expect(prefixOf(path) + id).toBe(full);
  expect(titleOf(doc, full)).toBe("Hall › Table › Packing");
  expect(validPath(doc, path)).toEqual(path);
  expect(validPath(model(), path)).toEqual([]);
  const [hall, table] = [copyOf(doc, copy).of, path[1]?.of];
  expect(contains(doc, hall ?? "", table ?? "")).toBe(true);
  expect(contains(doc, table ?? "", hall ?? "")).toBe(false);
  // The crew goes through both.
  expect(Object.values(copyOf(doc, copy).values ?? {})).toEqual(["crew"]);
});
