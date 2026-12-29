import { expect, test } from "vitest";
import v1Experiments from "../../../crates/sim-schema/fixtures/v1/experiments.json";
import v1Values from "../../../crates/sim-schema/fixtures/v1/values.json";
import v4Experiments from "../../../crates/sim-schema/fixtures/v4/experiments.json";
import v4Values from "../../../crates/sim-schema/fixtures/v4/values.json";
import { followNames, followNamesIn, usesAttribute } from "./logic";
import { upgrade, VERSION } from "./upgrade";
import { averageOf, fromOrder, kindOf, partsOf, withMain } from "./varying";

test("reads the parts of a function", () => {
  expect(partsOf("lognormal(5 min, 2.5 min)")).toEqual({
    ...{ kind: "lognormal", args: ["5 min", "2.5 min"] },
  });
  expect(kindOf("5 min")).toBe("constant");
  expect(kindOf("math.random(1, 5)")).toBe("whole");
  expect(kindOf("values(2 min, 30, 5 min, 70)")).toBe("values");
  // A part can be a formula by itself.
  expect(partsOf("exponential(2 * 2 min)")?.args).toEqual(["2 * 2 min"]);
  for (const longer of [
    "1 min + exponential(4 min)",
    "exponential(4 min) * 2",
    "entity.lines * 30 s",
  ]) {
    expect(kindOf(longer)).toBe("formula");
  }
});

test("knows the average where it can be read", () => {
  const minutes = (value: number) => ({ value, unit: "min" });
  expect(averageOf("gamma(5 min, 1 min)")).toEqual(minutes(5));
  expect(averageOf("uniform(2 min, 6 min)")).toEqual(minutes(4));
  expect(averageOf("1 min + exponential(4 min)")).toBeNull();
});

test("another average keeps the way it varies", () => {
  const to = { value: 10, unit: "min" } as const;
  expect(withMain("lognormal(5 min, 2 min)", to)).toBe(
    "lognormal(10 min, 4 min)",
  );
  expect(withMain("erlang(5 min, 3)", to)).toBe("erlang(10 min, 3)");
  expect(withMain("5 min", to)).toBe("10 min");
});

test("reads what follows from an attribute", () => {
  expect(fromOrder("entity.lines * 30 s")).toEqual({
    ...{ name: "entity.lines", each: "30 s" },
  });
  expect(fromOrder("entity.work")).toEqual({ name: "entity.work", each: null });
  expect(fromOrder('entity["Größe"] * 1 s')?.name).toBe('entity["Größe"]');
  expect(fromOrder("entity.lines * entity.boxes")).toBeNull();
  expect(fromOrder("entity.lines + 30 s")).toBeNull();
});

test("values follow the name of an attribute", () => {
  const model = (name: string, time: string) => ({
    ...{ schemaVersion: VERSION, name: "Test" },
    attributes: { a: { name, measures: "number" as const } },
    blocks: {
      pack: {
        name: "Lines",
        settings: { kind: "service" as const, time, workers: 1 },
      },
    },
  });
  const before = model("Lines", "entity.lines * 30 s + 1 min");
  const after = model("Boxes", "entity.lines * 30 s + 1 min");
  expect(followNames(before, after)).toEqual(
    model("Boxes", "entity.boxes * 30 s + 1 min"),
  );
  expect(followNames(before, before)).toBeNull();
  const scenarios = [{ f1: "entity.lines * 1 s", f2: 3 }, { f1: "4 min" }];
  expect(followNamesIn(before, after, scenarios)).toEqual([
    { f1: "entity.boxes * 1 s", f2: 3 },
    { f1: "4 min" },
  ]);
  expect(usesAttribute("2 * entity.lines * 1 s", "lines")).toBe(true);
  expect(usesAttribute("entity.lines_2 * 1 s", "lines")).toBe(false);
});

test("files of version 1 open as the engine opens them", () => {
  // The same files as in `sim-schema`. The engine also fills in what is
  // standard, so only the values are compared.
  const { model, experiments } = upgrade({
    ...{ model: v1Values, experiments: v1Experiments },
  }) as unknown as {
    model: typeof v4Values;
    experiments: typeof v4Experiments;
  };
  expect(model.schemaVersion).toBe(VERSION);
  expect(v4Values).toMatchObject(model);
  expect(v4Experiments).toMatchObject(experiments);
  // Those of this version stay as they are.
  const now = { model: v4Values, experiments: v4Experiments };
  expect(upgrade(now)).toEqual(now);
});
