// What can be added to the open floor: every kind of object, the subsystems of
// the model, and the parts of the packs.

import { contains, type Doc, specs } from "@jamlong/document";
import { type Part, packs } from "@jamlong/domain-packs";
import type { BlockSpec } from "@jamlong/schema-types";
import { get } from "./store";

export interface Offer {
  /** For `addObject`. */
  kind: string;
  name: string;
  spec: BlockSpec;
  description: string;
  /** The group of the object library: of the spec, or a pack. */
  group: string;
}

/** The part of a pack with this ID. */
export const partOf = (id: string | undefined): Part | undefined =>
  packs.flatMap(({ parts }) => parts).find((part) => part.id === id);

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Whether a subsystem of a model is a part of a pack, as the pack has it. */
export const isPart = (doc: Doc, of: string, part = partOf(of)) =>
  part !== undefined &&
  same(doc.model.subsystems?.[of], part.subsystem) &&
  same(doc.layout.subsystems?.[of], part.places);

export function offers(): Offer[] {
  const { doc, path } = get();
  const open = path.at(-1)?.of;
  const kinds = specs
    .filter(({ kind }) => open || !["wayIn", "wayOut"].includes(kind))
    .map((spec) => ({ ...spec, spec, group: spec.group as string }));
  const spec = specs.find(({ kind }) => kind === "subsystem") as BlockSpec;
  const own = Object.entries(doc.model.subsystems ?? {})
    // One that contains this one would never end. A part shows in its pack.
    .filter(([of]) => (!open || !contains(doc, of, open)) && !isPart(doc, of))
    .map(([of, { name, notes }]) => ({
      ...{ kind: `subsystem:${of}`, name, spec, group: spec.group },
      description: notes || spec.description,
    }));
  const ready = packs.flatMap((pack) =>
    pack.parts.map(({ id, subsystem: { name, notes } }) => ({
      ...{ kind: `pack:${id}`, name, spec, group: pack.id },
      description: notes || spec.description,
    })),
  );
  return [...kinds, ...own, ...ready];
}

export const matches = ({ name, description, spec }: Offer, find: string) =>
  [name, description, ...spec.search]
    .join(" ")
    .toLowerCase()
    .includes(find.trim().toLowerCase());
