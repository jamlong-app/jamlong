// Groups of objects, and which objects and groups fit in a setting.
import { type Doc, specOf } from "@jamlong/document";
import type { Block, ModelDocument, Settings } from "@jamlong/schema-types";

type Fits = (settings: Settings) => boolean;

/** Objects that a group can have: everything that orders or workers are at. */
export const canJoin: Fits = ({ kind }) =>
  !["downtime", "fleet", "storage", "subsystem", "wayIn", "wayOut"].includes(
    kind,
  );

/** The groups of which all objects fit there, with their names. */
export function groupsFor(
  model: ModelDocument,
  fits: Fits,
): [string, string][] {
  return Object.entries(model.groups ?? {}).flatMap(([id, it]) => {
    const items = it.items ?? [];
    const isRight =
      items.length > 0 &&
      items.every((item) => {
        const block = model.blocks?.[item];
        return block !== undefined && fits(block.settings);
      });
    return isRight ? [[id, it.name]] : [];
  });
}

/** Objects and groups to choose from, the groups first. */
export const placesFor = (
  model: ModelDocument,
  fits: Fits,
): [string, string][] => [
  ...groupsFor(model, fits),
  ...Object.entries(model.blocks ?? {})
    .filter(([, { settings }]) => fits(settings))
    .map(([id, { name }]): [string, string] => [id, name]),
];

/** An object that is removed leaves its groups. Null if nothing changes. */
export function leaveGroups<M extends ModelDocument>(model: M): M | null {
  const { groups, blocks = {} } = model;
  const isGone = (item: string) => !item.includes("/") && !(item in blocks);
  const all = Object.entries(groups ?? {});
  if (!all.some(([, { items }]) => items?.some(isGone))) return null;
  const next = all.map(([id, it]) => [
    id,
    { ...it, items: (it.items ?? []).filter((item) => !isGone(item)) },
  ]);
  return { ...model, groups: Object.fromEntries(next) };
}

/** Every object that can be in a group, with its type. */
export const joinable = ({ model }: Doc): [string, Block, string][] =>
  Object.entries(model.blocks)
    .filter(([, { settings }]) => canJoin(settings))
    .map(([id, block]) => [id, block, specOf(block.settings.kind).name]);
