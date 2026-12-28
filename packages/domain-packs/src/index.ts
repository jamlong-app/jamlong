// Parts for a kind of business, made only of objects that everybody has.
//
// A pack is a model file like any other. Its subsystems are the parts, and its
// floor uses each of them once, so that the pack can run and be tested. To add
// a part, group objects into a subsystem there, and give it a name, notes and
// the settings that it shows.
import type { LayoutDocument, ModelDocument } from "@jamlong/schema-types";
import manufacturingLayout from "../manufacturing/layout.json" with {
  type: "json",
};
import manufacturing from "../manufacturing/model.json" with { type: "json" };
import warehousingLayout from "../warehousing/layout.json" with {
  type: "json",
};
import warehousing from "../warehousing/model.json" with { type: "json" };

type Subsystem = NonNullable<ModelDocument["subsystems"]>[string];
type Places = NonNullable<LayoutDocument["subsystems"]>[string];

export interface Part {
  /** Its subsystem gets this ID in a model, so it begins with that of the pack. */
  id: string;
  subsystem: Subsystem;
  places: Places;
}
export interface Pack {
  id: string;
  name: string;
  parts: Part[];
  model: ModelDocument;
  layout: LayoutDocument;
}

function pack(id: string, model: unknown, layout: unknown): Pack {
  const [m, l] = [model as ModelDocument, layout as LayoutDocument];
  const parts = Object.entries(m.subsystems ?? {}).map(([of, subsystem]) => ({
    ...{ id: of, subsystem },
    places: l.subsystems?.[of] ?? {},
  }));
  return { id, name: m.name, parts, model: m, layout: l };
}

export const packs: Pack[] = [
  pack("warehousing", warehousing, warehousingLayout),
  pack("manufacturing", manufacturing, manufacturingLayout),
];
