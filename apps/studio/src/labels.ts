// Which objects and links have their name on the floor. Each name is an element
// of the page, and thousands of them make every movement slow (`docs/LIMITS.md`).
import { along, type Floor, toScreen, type View } from "@jamlong/renderer";
import type { Point } from "@jamlong/schema-types";

/** Names reach this far around their place, in pixels. */
const MARGIN = 80;

export interface Labels {
  blocks: Set<string>;
  links: Set<string>;
  /** Whether some in view have no name. */
  isCut: boolean;
}

export function labelsFor(
  floor: Floor,
  view: View,
  size: { width: number; height: number },
  most: number,
  chosen: string[],
): Labels {
  const toLabels = (blocks: string[], links: string[], isCut: boolean) => ({
    blocks: new Set(blocks),
    links: new Set(links),
    isCut,
  });
  const all = {
    blocks: floor.blocks.map(({ id }) => id),
    links: floor.links.map(({ id }) => id),
  };
  if (all.blocks.length + all.links.length <= most) {
    return toLabels(all.blocks, all.links, false);
  }
  const isSeen = (at: Point) => {
    const { x, y } = toScreen(view, at);
    return (
      x > -MARGIN &&
      x < size.width + MARGIN &&
      y > -MARGIN &&
      y < size.height + MARGIN
    );
  };
  const blocks = floor.blocks
    .filter(({ place: p }) =>
      isSeen({ x: p.x + p.width / 2, y: p.y + p.length }),
    )
    .map(({ id }) => id);
  if (blocks.length > most) {
    const own = (ids: string[]) => ids.filter((id) => chosen.includes(id));
    return toLabels(own(all.blocks), own(all.links), true);
  }
  const links = floor.links
    .filter(({ points }) => isSeen(along(points, 0.5)))
    .map(({ id }) => id);
  const fits = blocks.length + links.length <= most;
  return toLabels(
    blocks,
    fits ? links : links.filter((id) => chosen.includes(id)),
    !fits,
  );
}
