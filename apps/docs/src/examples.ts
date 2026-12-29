// The models in examples/ and those of the packs, with their results. Pages
// name a model and never contain one, and every number in the text comes from
// here.
import type {
  ExperimentsDocument,
  LayoutDocument,
  ModelDocument,
  TestsDocument,
} from "@jamlong/schema-types";

interface Kpi {
  mean: number | null;
  halfWidth: number | null;
}
export interface Results {
  replications: number;
  created: Kpi;
  left: Kpi;
  timeInSystem: Kpi;
  mostWaiting: Kpi;
  utilisation: Kpi | null;
  costs?: { total: Kpi; each: Kpi };
}
export interface Example {
  model: ModelDocument;
  layout: LayoutDocument;
  experiments?: ExperimentsDocument;
  tests?: TestsDocument;
  results: Results;
}

const files = import.meta.glob<unknown>(
  [
    "../../../examples/*/*.json",
    "../../../packages/domain-packs/*/{model,layout,results}.json",
  ],
  { eager: true, import: "default" },
);
const folderOf = new Map(
  Object.keys(files).map((path) => {
    const folder = path.slice(0, path.lastIndexOf("/"));
    return [folder.slice(folder.lastIndexOf("/") + 1), folder] as const;
  }),
);
export const names = [...folderOf.keys()].sort();

export function example(name: string): Example {
  const read = (file: string) => files[`${folderOf.get(name)}/${file}.json`];
  if (!read("model")) throw new Error(`There is no example "${name}"`);
  return {
    model: read("model"),
    layout: read("layout"),
    experiments: read("experiments"),
    tests: read("tests"),
    results: read("results"),
  } as Example;
}

/** Where the studio is. */
export const studio = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/studio/`;

export type Measure =
  "timeInSystem" | "mostWaiting" | "utilisation" | "left" | "costPerOrder";
/** A result in the unit that people read: minutes, orders, percent or money. */
export function measure(name: string, of: Measure) {
  const { results, model } = example(name);
  const [size, unit] = {
    timeInSystem: [1 / 60, "minutes"],
    mostWaiting: [1, "orders"],
    utilisation: [100, "%"],
    left: [1, "orders"],
    costPerOrder: [1, model.currencies?.[model.currency ?? ""]?.name ?? ""],
  }[of] as [number, string];
  const { mean, halfWidth } =
    (of === "costPerOrder" ? results.costs?.each : results[of]) ?? {};
  if (mean == null) throw new Error(`"${name}" has no ${of}`);
  return {
    ...{ unit, runs: results.replications },
    mean: mean * size,
    halfWidth: (halfWidth ?? 0) * size,
  };
}
