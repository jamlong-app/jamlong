import { emptyDoc, toFloorData } from "@jamlong/document";
import { expect, test } from "vitest";
import { addObject } from "./commands";
import { labelsFor } from "./labels";
import { openDoc } from "./models";
import { get } from "./store";

/** Ten objects in a row with 8 m between them, and a large one below. */
function floor() {
  openDoc(emptyDoc());
  for (let i = 0; i < 10; i++) addObject("queue", { x: i * 8, y: 0 });
  addObject("storage", { x: 36, y: 5 });
  return toFloorData(get().doc, null, false, null);
}

const shown = (zoom: number, chosen: string[] = [], most = 300) => {
  const all = floor();
  const names = get().doc.model.blocks;
  const ids = all.blocks.map(({ id }) => id);
  const view = { ...get().view, zoom };
  const size = { width: 1e5, height: 1e5 };
  const picked = chosen.map((it) => ids[Number(it)] ?? "");
  const nameOf = (id: string) => names[id]?.name ?? "";
  const labels = labelsFor(all, view, size, most, picked, nameOf);
  return ids.map((id) => labels.blocks.has(id));
};

test("names that would cover others wait until somebody zooms in", () => {
  expect(shown(30)).toEqual(Array(11).fill(true));
  const far = shown(4);
  const count = far.filter(Boolean).length;
  expect(count).toBeGreaterThan(1);
  expect(count).toBeLessThan(8);
  // The large one comes before those in the row.
  expect(far[10]).toBe(true);
});

test("what is chosen always has its name", () => {
  const free = shown(4).indexOf(false);
  expect(free).toBeGreaterThan(-1);
  expect(shown(4, [`${free}`])[free]).toBe(true);
  expect(shown(4, ["3", "4"]).slice(3, 5)).toEqual([true, true]);
});
