import { expect, test } from "vitest";
import { starterDoc } from "./document";
import {
  changeableOf,
  changeables,
  experimentsOf,
  followBlocks,
  stepsBetween,
  withNumber,
} from "./experiments";
import { group, putBack, viewOf } from "./subsystems";

const withScenario = () => {
  const doc = starterDoc();
  const block = Object.keys(doc.model.blocks).find(
    (id) => doc.model.blocks[id]?.settings.kind === "service",
  ) as string;
  const it = experimentsOf(doc);
  it.factors.push({ id: "f1", block, key: "workers" });
  it.scenarios.push({ id: "s1", name: "Two", values: { f1: 2 } });
  return { doc: { ...doc, experiments: it }, block };
};

test("steps of a range include both ends and have no rounding noise", () => {
  expect(stepsBetween(0.1, 0.5, 5, false)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5]);
  // Whole numbers, each once.
  expect(stepsBetween(1, 3, 5, true)).toEqual([1, 2, 3]);
});

test("a range changes the number and keeps how it varies", () => {
  expect(withNumber("exponential(4 min)", 3)).toBe("exponential(3 min)");
  const usual = "triangular(2 min, 4 min, 10 min)";
  expect(withNumber(usual, 2)).toBe("triangular(1 min, 2 min, 5 min)");
  expect(withNumber("weibull(4 h, 2)", 6)).toBe("weibull(6 h, 2)");
  expect(withNumber(2, 3)).toBe(3);
});

test("settings with the same name are told apart", () => {
  const { doc, block } = withScenario();
  const labels = changeables(doc, null, block).map((it) => it.spec.label);
  expect(new Set(labels).size).toBe(labels.length);
});

test("a scenario follows an object into a subsystem", () => {
  const { doc, block } = withScenario();
  expect(followBlocks(doc)).toBeNull();
  let ids = 0;
  const made = group(viewOf(doc, []), [block], "Table", () => `n${++ids}`);
  const root = putBack(doc, [], made.doc);
  expect(root.experiments).toEqual(doc.experiments);
  const next = followBlocks(root);
  const factor = next?.factors?.[0];
  expect(factor?.subsystem).toBeTruthy();
  expect(next?.scenarios?.[0]?.values).toEqual({ f1: 2 });
  expect(changeableOf(root, factor ?? { block, key: "" })?.now).toBe(1);
});

test("a setting of an object that is gone is dropped", () => {
  const { doc, block } = withScenario();
  const { [block]: _, ...blocks } = doc.model.blocks;
  const next = followBlocks({ ...doc, model: { ...doc.model, blocks } });
  expect(next?.factors).toEqual([]);
  expect(next?.scenarios?.[0]?.values).toEqual({});
});
