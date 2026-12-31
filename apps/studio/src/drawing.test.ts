import { emptyDoc, lineOf, linkLength, titleOf } from "@jamlong/document";
import { lengthOf } from "@jamlong/renderer";
import { beforeEach, expect, test } from "vitest";
import {
  addObject,
  changeLinkLayout,
  goOut,
  groupChosen,
  openCopy,
  remove,
  ungroupCopy,
} from "./commands";
import {
  addBetween,
  addPathPoint,
  placeDrawn,
  scalePlan,
  splitPath,
  startTool,
} from "./drawing";
import { pack, unpack } from "./files";
import { openDoc } from "./models";
import { keyOf } from "./runs";
import { edit, get, set, undo } from "./store";

beforeEach(() => openDoc(emptyDoc()));

const floor = () => get().doc.layout.floor ?? {};
const count = () => [
  Object.keys(floor().points ?? {}).length,
  Object.keys(floor().paths ?? {}).length,
];
const drawPath = (...points: [number, number][]) => {
  startTool("path");
  for (const [x, y] of points) addPathPoint({ x, y });
  set({ tool: null });
};

test("paths meet where one begins on another", () => {
  drawPath([0, 0], [20, 0]);
  expect(count()).toEqual([2, 1]);
  // On the first path, a little beside its middle line.
  drawPath([10.2, 0.4], [10, 8]);
  expect(count()).toEqual([4, 3]);
  const crossing = Object.values(floor().points ?? {}).find((p) => p.x === 10);
  expect(crossing?.y).toBe(0);
  undo();
  expect(count()).toEqual([3, 2]);
});

test("a point takes its paths along, and leaves nothing behind", () => {
  drawPath([0, 0], [10, 0], [10, 10], [0, 0]);
  expect(count()).toEqual([3, 3]);
  const [corner = ""] = Object.entries(floor().points ?? {})
    .filter(([, p]) => p.x === 10 && p.y === 0)
    .map(([id]) => id);
  placeDrawn(corner, floor(), { x: 3.1, y: -1.8 });
  expect(floor().points?.[corner]).toEqual({ x: 13, y: -2 });
  remove(corner);
  expect(count()).toEqual([2, 1]);
  const [last = ""] = Object.keys(floor().paths ?? {});
  splitPath(last, { x: 5, y: 5 });
  expect(count()).toEqual([3, 2]);
});

/** Two objects and a link that takes the aisle in front of them. */
function aisle() {
  addObject("source", { x: 0, y: 0 });
  const from = get().selected ?? "";
  addObject("service", { x: 30, y: 0 }, { from });
  const to = get().selected ?? "";
  const [link = ""] = Object.keys(get().doc.model.connections);
  drawPath([-10, 12], [50, 12]);
  const direct = linkLength(get().doc, link).value;
  changeLinkLayout(link, (it) => {
    it.line = "paths";
  });
  return { from, to, link, direct };
}

test("a link along the paths is longer, and stays so in a group", () => {
  const { from, to, link, direct } = aisle();
  const long = linkLength(get().doc, link).value;
  expect(long).toBeGreaterThan(direct + 15);
  set({ selected: from, also: [to] });
  groupChosen();
  const copy = get().selected ?? "";
  openCopy(copy);
  expect(linkLength(get().doc, link).value).toBe(long);
  goOut();
  ungroupCopy(copy);
  const { doc } = get();
  const lengths = Object.keys(doc.model.connections).map((id) =>
    lengthOf(lineOf(doc, id) ?? []),
  );
  expect(lengths).toEqual([expect.closeTo(long, 9)]);
});

test("areas and measurements are no other scenario, paths are", () => {
  aisle();
  const before = keyOf(get().root);
  addBetween("area", { x: 0, y: 0 }, { x: 9.8, y: 6 });
  expect(titleOf(get().doc, get().selected ?? "")).toBe("Area 1");
  addBetween("measure", { x: 0, y: 0 }, { x: 3, y: 4 });
  expect(titleOf(get().doc, get().selected ?? "")).toBe("5 m");
  expect(keyOf(get().root)).toBe(before);
  drawPath([0, 20], [10, 20]);
  expect(keyOf(get().root)).not.toBe(before);
});

test("a plan gets its scale from a known length, and is saved", () => {
  const url = "data:image/png;base64,iVBORw0KGgo=";
  edit((doc) => {
    doc.assets = { "plan.png": url };
    doc.layout.floor = {
      picture: {
        ...{ file: "plan.png", x: 0, y: 0, width: 40, length: 20 },
        strength: 0.5,
      },
    };
  });
  // What is 10 m wide on the floor is 25 m in the building.
  scalePlan(
    [
      { x: 10, y: 10 },
      { x: 20, y: 10 },
    ],
    25,
  );
  expect(floor().picture).toMatchObject({ x: -15, y: -15, width: 100 });
  const read = unpack(pack(get().root));
  expect(read.assets).toEqual({ "plan.png": url });
  expect(read.layout.floor?.picture).toEqual(floor().picture);
});
