// What the heatmap shows: numbers from the run, as colours on the open floor.
import { type Doc, type Path, prefixOf } from "@jamlong/document";
import type { Frame } from "@jamlong/engine-host";
import { cellsUnder, type Floor, tripHeat } from "@jamlong/renderer";

export const heatKinds = ["waiting", "busy", "trips"] as const;
export type HeatKind = (typeof heatKinds)[number];

/** Around an object, in metres. */
const MARGIN = 0.6;

const cells = new WeakMap<Floor["links"], ReturnType<typeof cellsUnder>>();

/** Where it is how hot, and what the darkest colour stands for. */
export function heatOn(
  kind: HeatKind,
  floor: Floor,
  frame: Frame,
  doc: Doc,
  path: Path,
) {
  const prefix = prefixOf(path);
  if (kind === "trips") {
    let under = cells.get(floor.links);
    if (!under) {
      under = cellsUnder(floor.links);
      cells.set(floor.links, under);
    }
    const trips = floor.links.map(
      ({ id }) => [id, frame.trips[prefix + id] ?? 0] as const,
    );
    return tripHeat(under, Object.fromEntries(trips));
  }
  /** Of an object, or of everything inside a subsystem. */
  const heatAt = (id: string): number | null => {
    const inside =
      doc.model.blocks[id]?.settings.kind === "subsystem"
        ? Object.keys(frame.blocks).filter((it) =>
            it.startsWith(`${prefix}${id}/`),
          )
        : [prefix + id];
    if (kind === "waiting") {
      const all = inside.map((it) => frame.blocks[it]?.averageWaiting ?? 0);
      return all.reduce((sum, it) => sum + it, 0) || null;
    }
    // As busy as the busiest one inside.
    const all = inside.flatMap(
      (it) => frame.blocks[it]?.busyShare ?? frame.pools[it]?.share ?? [],
    );
    return all.length > 0 ? Math.max(...all) : null;
  };
  const found = floor.blocks.flatMap(({ id, place: p }) => {
    const value = heatAt(id);
    return value === null ? [] : [{ p, value }];
  });
  const most =
    kind === "busy" ? 1 : Math.max(0, ...found.map(({ value }) => value));
  const spots = found.map(({ p, value }) => ({
    ...{ x: p.x - MARGIN, y: p.y - MARGIN },
    ...{ width: p.width + 2 * MARGIN, length: p.length + 2 * MARGIN },
    share: most > 0 ? value / most : 0,
  }));
  return { spots, most };
}
