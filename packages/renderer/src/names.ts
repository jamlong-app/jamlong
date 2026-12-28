// Keeps names on the floor from covering each other.
import type { Point } from "@jamlong/schema-types";
import type { FloorBlock } from "./floor";

/** A rectangle on the screen, in pixels. */
export interface NameBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** This share of a name may be covered at each side, where it stays readable. */
const COVERED = 0.15;

const core = ({ x, y, width, height }: NameBox): NameBox => ({
  ...{ x: x + COVERED * width, width: width * (1 - 2 * COVERED) },
  ...{ y: y + COVERED * height, height: height * (1 - 2 * COVERED) },
});
const covers = (a: NameBox, b: NameBox) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

/** The room for names. Whoever asks first gets it. */
export class NameRoom {
  readonly #taken: NameBox[] = [];

  /** Whether a name can go there. With `always` it goes there in any case. */
  take(all: NameBox, always = false): boolean {
    const box = core(all);
    if (!always && this.#taken.some((other) => covers(box, other))) {
      return false;
    }
    this.#taken.push(box);
    return true;
  }
}

/**
 * The objects whose names have room, large ones first. `at` says where the
 * middle of a name begins, for the middle of the lower edge of its object.
 */
export function namesWithRoom(
  blocks: FloorBlock[],
  nameOf: (id: string) => string,
  at: (point: Point) => Point,
  { letter, padding, height }: Record<"letter" | "padding" | "height", number>,
): Set<string> {
  const room = new NameRoom();
  const area = ({ place }: FloorBlock) => place.width * place.length;
  const shown = [...blocks]
    .sort((a, b) => area(b) - area(a))
    .filter(({ id, place: p }) => {
      const { x, y } = at({ x: p.x + p.width / 2, y: p.y + p.length });
      const width = nameOf(id).length * letter + padding;
      return room.take({ x: x - width / 2, y, width, height });
    });
  return new Set(shown.map(({ id }) => id));
}
