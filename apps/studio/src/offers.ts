// What can be added to the open floor: every kind of object, and the
// subsystems of the model.

import { contains, specs } from "@jamlong/document";
import type { BlockSpec } from "@jamlong/schema-types";
import { get } from "./store";

export interface Offer {
  /** For `addObject`. */
  kind: string;
  name: string;
  spec: BlockSpec;
  description: string;
}

export function offers(): Offer[] {
  const { doc, path } = get();
  const open = path.at(-1)?.of;
  const kinds = specs
    .filter(({ kind }) => open || !["wayIn", "wayOut"].includes(kind))
    .map((spec) => ({ ...spec, spec }));
  const spec = specs.find(({ kind }) => kind === "subsystem") as BlockSpec;
  const own = Object.entries(doc.model.subsystems ?? {})
    // One that contains this one would never end.
    .filter(([of]) => !open || !contains(doc, of, open))
    .map(([of, { name, notes }]) => ({
      ...{ kind: `subsystem:${of}`, name, spec },
      description: notes || spec.description,
    }));
  return [...kinds, ...own];
}

export const matches = ({ name, description, spec }: Offer, find: string) =>
  [name, description, ...spec.search]
    .join(" ")
    .toLowerCase()
    .includes(find.trim().toLowerCase());
