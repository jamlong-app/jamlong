// What the Definitions tab lists: its kinds, and where a model keeps each.
import type { Doc } from "@jamlong/document";
import type { ModelDocument } from "@jamlong/schema-types";
import type { text } from "./strings";

/** Where the model has the definitions of a kind. */
const places = {
  input: "parameters",
  otype: "entityTypes",
  attribute: "attributes",
  variable: "variables",
  function: "functions",
  schedule: "schedules",
  rate: "arrivalRates",
  group: "groups",
  stat: "statistics",
  table: "tables",
  currency: "currencies",
  database: "databases",
} as const satisfies Record<string, keyof ModelDocument>;

export type Kind = keyof typeof places;
/** What the list on the left chooses: the settings, the costs, or a kind of
 * definition. */
export type Part =
  "props" | "cost" | Exclude<Kind, "table" | "currency" | "database">;
export type Heading = keyof typeof text.definitions.heads;

export const parts: { part: Part; icon: string; head?: Heading }[] = [
  {
    ...{ part: "props", head: "model" },
    icon: "M2 5h6M12 5h4M2 13h3M9 13h7M10 3v4M7 11v4",
  },
  { part: "input", icon: "M10 3h5.500v12H10M2.500 9h8M7.500 6l3 3-3 3" },
  {
    ...{ part: "otype", head: "orders" },
    icon: "M2.500 6 9 2.500 15.500 6v6.500L9 16l-6.500-3.500zM2.500 6 9 9.500 15.500 6M9 9.500V16",
  },
  {
    part: "attribute",
    icon: "M2.500 2.500H9l6.500 6.500-6 6L3 8.500zM6 6h.01",
  },
  {
    ...{ part: "variable", head: "logic" },
    icon: "M5.500 3C4 5 3 7 3 9s1 4 2.500 6M12.500 3C14 5 15 7 15 9s-1 4-2.500 6M7 6.500l4 5M11 6.500l-4 5",
  },
  {
    part: "function",
    icon: "M9.500 3c-2-1-3.500 0-3.700 2L4.500 14c-.2 1.500-1 2-2 1.600M3.500 8h5M10.500 9l4.500 5M15 9l-4.500 5",
  },
  {
    ...{ part: "schedule", head: "work" },
    icon: "M2.500 4h13v11.500h-13zM2.500 7.500h13M6 2v3M12 2v3M9 9.500V12l2 1",
  },
  {
    part: "rate",
    icon: "M2.500 3v12.500h13M5 12.500h2.500V9H10V5.500h3V11h2.500",
  },
  {
    part: "group",
    icon: "M2.500 2.500h5v5h-5zM10.500 2.500h5v5h-5zM2.500 10.500h5v5h-5zM10.500 10.500h5v5h-5z",
  },
  {
    ...{ part: "stat", head: "results" },
    icon: "M2.500 15.500h13M4.500 15.500V9M8 15.500V5M11.500 15.500V7.500M15 15.500V3",
  },
  {
    part: "cost",
    icon: "M9 2.500a6.500 6.500 0 1 0 .01 0M11.200 6.800c-.4-1-1.200-1.400-2.200-1.400-1.300 0-2.200.7-2.200 1.700 0 2.600 4.600 1.200 4.600 3.800 0 1-1 1.700-2.400 1.700-1.200 0-2-.5-2.400-1.500M9 4.200v1.200M9 12.600v1.200",
  },
];

/** The definitions of one kind, by their IDs. */
export const allOf = <K extends Kind>({ model }: Pick<Doc, "model">, kind: K) =>
  (model[places[kind]] ?? {}) as NonNullable<ModelDocument[(typeof places)[K]]>;

/** The same to change, with a place for the first one. */
export function placeFor<K extends Kind>(model: Doc["model"], kind: K) {
  const all = model as unknown as Record<string, object>;
  all[places[kind]] ??= {};
  return all[places[kind]] as NonNullable<ModelDocument[(typeof places)[K]]>;
}

export const kinds = Object.keys(places) as Kind[];

/** What an ID stands for in the Definitions tab. */
export const kindOf = (doc: Pick<Doc, "model">, id: string) =>
  kinds.find((kind) => id in allOf(doc, kind)) ?? null;
