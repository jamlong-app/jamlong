// Which objects and links have their name on the floor. Each name is an element
// of the page, and thousands of them make every movement slow (`docs/LIMITS.md`).
// Names that would cover others wait until somebody zooms in.
import {
  along,
  type Floor,
  NameRoom,
  toScreen,
  type View,
} from "@jamlong/renderer";
import type { Point } from "@jamlong/schema-types";

/** Names reach this far around their place, in pixels. */
const MARGIN = 80;

/** Pixels of a letter in a name, and around all of them. */
const LETTER = 8;
const PADDING = 16;
/** Each number below a name needs this much while a run goes on. */
const COUNT = 52;
const PLATE_HEIGHT = 44;
/** The same for links, whose letters are smaller. */
const TAG = { letter: 6.8, padding: 12, height: 22 };

const spots = new WeakMap<Floor, Map<string, Point>>();

/** Where the name of a link goes: beside all objects, or else in the middle. */
export function spotOf(floor: Floor, link: Floor["links"][number]): Point {
  const known = spots.get(floor) ?? new Map<string, Point>();
  spots.set(floor, known);
  const old = known.get(link.id);
  if (old) return old;
  const isClear = (p: Point) =>
    floor.blocks.every(
      ({ place: q }) =>
        p.x < q.x ||
        p.x > q.x + q.width ||
        p.y < q.y ||
        p.y > q.y + q.length + 2,
    );
  const free = [0.5, 0.4, 0.6, 0.3, 0.7].map((share) =>
    along(link.points, share),
  );
  const spot = free.find(isClear) ?? along(link.points, 0.5);
  known.set(link.id, spot);
  return spot;
}

/**
 * Leaves out names that would cover others. What is chosen comes first, then
 * large objects, and links last.
 */
function apart(
  floor: Floor,
  view: View,
  labels: Labels,
  chosen: string[],
  nameOf: (id: string) => string,
): Labels {
  const room = new NameRoom();
  const size = ({ id, place }: Floor["blocks"][number]) =>
    chosen.includes(id) ? Number.POSITIVE_INFINITY : place.width * place.length;
  const blocks = floor.blocks
    .filter(({ id }) => labels.blocks.has(id))
    .map((block) => ({ block, size: size(block) }))
    // Equal ones keep their order, so nothing changes while the view moves.
    .sort((a, b) => (a.size === b.size ? 0 : b.size - a.size))
    .filter(({ block: { id, place: p, spec } }) => {
      const at = toScreen(view, { x: p.x + p.width / 2, y: p.y + p.length });
      // How many passed only shows where there is nothing else.
      const numbers = spec.live.filter((it) => it !== "passed").length;
      const counts = Math.max(1, numbers) * COUNT;
      const name = nameOf(id).length * LETTER;
      const width = Math.max(counts, name) + PADDING;
      const box = { x: at.x - width / 2, y: at.y + 7 };
      return room.take(
        { ...box, width, height: PLATE_HEIGHT },
        chosen.includes(id),
      );
    })
    .map(({ block }) => block.id);
  const links = floor.links
    .filter(({ id }) => labels.links.has(id))
    .filter((link) => {
      const at = toScreen(view, spotOf(floor, link));
      const width = nameOf(link.id).length * TAG.letter + TAG.padding;
      const box = { x: at.x - width / 2, y: at.y - 16 - TAG.height / 2 };
      return room.take(
        { ...box, width, height: TAG.height },
        chosen.includes(link.id),
      );
    })
    .map(({ id }) => id);
  const { isCut } = labels;
  return { blocks: new Set(blocks), links: new Set(links), isCut };
}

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
  nameOf: (id: string) => string,
): Labels {
  const labels = inView(floor, view, size, most, chosen);
  return apart(floor, view, labels, chosen, nameOf);
}

function inView(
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
