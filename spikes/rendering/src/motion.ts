// Paths and synthetic motion segments, evaluated at display time.

/** One piece of a path: a straight line, or an arc when `radius` is not 0. */
interface Piece {
  start: number;
  length: number;
  x: number;
  z: number;
  heading: number;
  cos: number;
  sin: number;
  radius: number;
}

export interface Path {
  length: number;
  pieces: Piece[];
}

/** A position and the cosine and sine of the heading. */
export interface Pose {
  x: number;
  z: number;
  cos: number;
  sin: number;
}

/** Small seeded generator (mulberry32), so every run draws the same scene. */
export function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A closed rectangle with rounded corners. Heading 0 points along +x. */
export function loop(
  x0: number,
  z0: number,
  width: number,
  depth: number,
  radius: number,
): Path {
  const pieces: Piece[] = [];
  let start = 0;
  let x = x0 + radius;
  let z = z0;
  let heading = 0;
  for (const side of [width, depth, width, depth]) {
    const straight = side - 2 * radius;
    const cos = Math.round(Math.cos(heading));
    const sin = Math.round(Math.sin(heading));
    const turn = { heading, cos, sin };
    pieces.push({ start, length: straight, x, z, ...turn, radius: 0 });
    start += straight;
    x += cos * straight;
    z += sin * straight;
    const arc = (radius * Math.PI) / 2;
    pieces.push({ start, length: arc, x, z, ...turn, radius });
    start += arc;
    x += radius * (cos - sin);
    z += radius * (sin + cos);
    heading += Math.PI / 2;
  }
  return { length: start, pieces };
}

export function poseAt(path: Path, distance: number, out: Pose) {
  let piece = path.pieces[0] as Piece;
  for (const next of path.pieces) {
    if (next.start > distance) break;
    piece = next;
  }
  const along = distance - piece.start;
  // Only corners need trigonometry; most entities are on a straight piece.
  if (piece.radius === 0) {
    out.x = piece.x + piece.cos * along;
    out.z = piece.z + piece.sin * along;
    out.cos = piece.cos;
    out.sin = piece.sin;
  } else {
    const r = piece.radius;
    const heading = piece.heading + along / r;
    out.cos = Math.cos(heading);
    out.sin = Math.sin(heading);
    out.x = piece.x + r * (out.sin - piece.sin);
    out.z = piece.z - r * (out.cos - piece.cos);
  }
}

const topSpeed = 2;
const rate = 1;

/**
 * "Entity E follows path P from distance s0 with speed v0 and acceleration a,
 * from t0 to t1." Each entity speeds up, cruises, slows down and waits.
 */
export class Motion {
  readonly path: Uint16Array;
  readonly s0: Float64Array;
  readonly v0: Float32Array;
  readonly a: Float32Array;
  readonly t0: Float64Array;
  readonly t1: Float64Array;
  private readonly phase: Uint8Array;
  private readonly next = random(7);
  segments = 0;

  constructor(
    readonly count: number,
    readonly paths: Path[],
  ) {
    this.path = new Uint16Array(count);
    this.s0 = new Float64Array(count);
    this.v0 = new Float32Array(count);
    this.a = new Float32Array(count);
    this.t0 = new Float64Array(count);
    this.t1 = new Float64Array(count);
    this.phase = new Uint8Array(count);
    for (let e = 0; e < count; e++) {
      const p = e % paths.length;
      this.path[e] = p;
      this.s0[e] = this.next() * (paths[p] as Path).length;
      this.v0[e] = topSpeed;
      this.phase[e] = 1;
      this.t1[e] = this.next() * 8;
    }
  }

  private advance(e: number) {
    const time = (this.t1[e] as number) - (this.t0[e] as number);
    const v = this.v0[e] as number;
    const a = this.a[e] as number;
    const length = (this.paths[this.path[e] as number] as Path).length;
    this.s0[e] =
      ((this.s0[e] as number) + v * time + (a * time * time) / 2) % length;
    this.t0[e] = this.t1[e] as number;
    const phase = ((this.phase[e] as number) + 1) % 4;
    this.phase[e] = phase;
    this.v0[e] = phase === 1 || phase === 2 ? topSpeed : 0;
    this.a[e] = phase === 0 ? rate : phase === 2 ? -rate : 0;
    const ramp = topSpeed / rate;
    const duration =
      phase === 1 ? 2 + this.next() * 8 : phase === 3 ? this.next() * 2 : ramp;
    this.t1[e] = (this.t0[e] as number) + duration;
    this.segments++;
  }

  /** Writes a column-major 4x4 matrix for every entity. */
  write(time: number, y: number, matrices: Float32Array) {
    const pose: Pose = { x: 0, z: 0, cos: 1, sin: 0 };
    for (let e = 0; e < this.count; e++) {
      while (time >= (this.t1[e] as number)) this.advance(e);
      const path = this.paths[this.path[e] as number] as Path;
      const t = time - (this.t0[e] as number);
      const s =
        (this.s0[e] as number) +
        (this.v0[e] as number) * t +
        ((this.a[e] as number) * t * t) / 2;
      poseAt(path, s < path.length ? s : s % path.length, pose);
      const { cos, sin } = pose;
      const m = e * 16;
      matrices[m] = cos;
      matrices[m + 2] = sin;
      matrices[m + 5] = 1;
      matrices[m + 8] = -sin;
      matrices[m + 10] = cos;
      matrices[m + 12] = pose.x;
      matrices[m + 13] = y;
      matrices[m + 14] = pose.z;
      matrices[m + 15] = 1;
    }
  }
}
