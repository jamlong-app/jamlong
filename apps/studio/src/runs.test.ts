import { emptyDoc, settingOf, starterDoc, toDoc } from "@jamlong/document";
import { expect, test } from "vitest";
import { changes, keyOf } from "./runs";

const change = (edit: (doc: ReturnType<typeof starterDoc>) => void) => {
  const doc = structuredClone(starterDoc());
  edit(doc);
  return toDoc(doc.model, doc.layout);
};

test("says what changed between two runs, by hand", () => {
  const was = starterDoc();
  const is = change(({ model, layout }) => {
    model.run.stop = "18:00";
    const packing = model.blocks.packing;
    if (packing?.settings.kind !== "service") throw new Error("no service");
    packing.settings.workers = 2;
    packing.settings.maxFinished = null;
    packing.settings.time = "3 min";
    (layout.blocks.packing as { x: number }).x = 14;
    delete model.connections.l2;
    delete model.blocks.shipped;
  });
  expect(changes(was, is)).toEqual([
    "Stop time 16:00 → 18:00",
    "Moved Packing",
    "Packing, processing time exponential(4 min) → 3 min",
    "Packing, capacity 1 → 2",
    "Packing, buffer capacity 3 → no limit",
    "Removed Shipped",
    "Removed Packing → Shipped",
  ]);
  expect(changes(was, was)).toEqual([]);
  expect(changes(emptyDoc(), was)[0]).toBe("Added Orders arrive");
});

test("says what changed in the days of a run", () => {
  const was = starterDoc();
  const days = change(({ model }) => {
    model.run.days = 5;
  });
  expect(changes(was, days)).toEqual([
    "Stop time 05/01/2026 16:00 → 09/01/2026 16:00",
  ]);
  const dated = change(({ model }) => {
    model.run.days = 5;
    model.run.date = "2026-01-07";
  });
  expect(changes(days, dated)).toEqual([
    "Start time 05/01/2026 08:00 → 07/01/2026 08:00",
    "Stop time 09/01/2026 16:00 → 11/01/2026 16:00",
  ]);
});

test("the name of a model does not make another scenario", () => {
  const renamed = change(({ model }) => {
    model.name = "Something else";
  });
  expect(keyOf(renamed)).toBe(keyOf(starterDoc()));
  const later = change(({ model }) => {
    model.run.stop = "17:00";
  });
  expect(keyOf(later)).not.toBe(keyOf(starterDoc()));
});

test("a limit that is not in the file is no limit, as in the engine", () => {
  const { model } = change(({ model }) => {
    const packing = model.blocks.packing;
    if (packing?.settings.kind === "service")
      delete packing.settings.maxFinished;
  });
  const settings = model.blocks.packing?.settings;
  if (!settings) throw new Error("no service");
  expect(settingOf(settings, "maxFinished")).toBeNull();
  expect(settingOf(settings, "route")).toBe("shortestQueue");
});
