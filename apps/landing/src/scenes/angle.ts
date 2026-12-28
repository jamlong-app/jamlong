import type { Pen, Point } from "./canvas";
import { iso } from "./sprites";

// The view of the pictures: turned by 30 degrees and seen from 36 above.
const [COS_TURN, SIN_TURN] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
const [COS_TILT, SIN_TILT] = [Math.cos(Math.PI / 5), Math.sin(Math.PI / 5)];

interface Piece {
  name: string;
  at: [x: number, y: number, z: number];
  alpha: number;
  depth: number;
}

/** A scene at an angle. Pieces further back are drawn first. */
export class Angle {
  private pieces: Piece[] = [];

  /** @param origin Where the point (0, 0) of the floor is on the screen.
   * @param scale Pixels for each metre. */
  constructor(
    private origin: Point,
    private scale: number,
  ) {}

  /** Where a point of the scene is on the screen. */
  at(x: number, y: number, z = 0): Point {
    const across = x * COS_TURN - y * SIN_TURN;
    const back = x * SIN_TURN + y * COS_TURN;
    return [
      this.origin[0] + across * this.scale,
      this.origin[1] - (back * SIN_TILT + z * COS_TILT) * this.scale,
    ];
  }

  /** @param near Metres by which the piece counts as closer than it stands. */
  put(name: string, x: number, y: number, z = 0, alpha = 1, near = 0) {
    const depth = x * SIN_TURN + y * COS_TURN - near;
    this.pieces.push({ name, at: [x, y, z], alpha, depth });
  }

  draw(pen: Pen) {
    if (!iso.ready) return;
    for (const { name, at, alpha } of this.pieces) {
      const fades = Math.max(0, 1 - at[2] / 4);
      const on = this.at(at[0], at[1]);
      iso.stamp(pen, `${name}.s`, ...on, this.scale, alpha * fades);
    }
    this.pieces.sort((a, b) => b.depth - a.depth);
    for (const { name, at, alpha } of this.pieces) {
      iso.stamp(pen, `${name}.o`, ...this.at(...at), this.scale, alpha);
    }
  }
}

/** The name of the picture of a forklift that points this way. */
export function forklift(load: string, heading: number) {
  const step = Math.round(heading / (Math.PI / 12)) % 24;
  return `lift${load}${(step + 24) % 24}`;
}
