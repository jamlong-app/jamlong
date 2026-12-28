import { ease, type Point } from "./canvas";

/** A stop: where, facing which way, and the load before and after it. */
interface Stop {
  at: Point;
  heading: number;
  turn?: number;
  before: string;
  after: string;
  seconds: number;
}
/** A drive along curves of two or three points, forwards or backwards. */
interface Drive {
  along: Point[][];
  backwards?: boolean;
  load: string;
  seconds: number;
}
export interface Spot {
  x: number;
  y: number;
  heading: number;
  load: string;
}

interface Track extends Drive {
  points: Point[];
  /** Metres from the start to each point. */
  length: number[];
}

const SLICES = 16;

function track(drive: Drive): Track {
  const points = drive.along.flatMap((curve) =>
    Array.from({ length: SLICES + 1 }, (_, i): Point => {
      const u = i / SLICES;
      const v = 1 - u;
      const [a, b, c] = curve;
      const on = (k: 0 | 1) =>
        c
          ? v * v * a[k] + 2 * u * v * b[k] + u * u * c[k]
          : v * a[k] + u * b[k];
      return [on(0), on(1)];
    }),
  );
  const length = [0];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    length.push(length[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return { ...drive, points, length };
}

/** A round trip of a vehicle: drives and stops, again and again. */
export class Way {
  readonly seconds: number;
  private parts: (Stop | Track)[];

  constructor(parts: (Stop | Drive)[]) {
    this.parts = parts.map((part) => ("along" in part ? track(part) : part));
    this.seconds = parts.reduce((sum, part) => sum + part.seconds, 0);
  }

  at(time: number): Spot {
    let left = ((time % this.seconds) + this.seconds) % this.seconds;
    let index = 0;
    while (index < this.parts.length - 1 && left >= this.parts[index].seconds) {
      left -= this.parts[index++].seconds;
    }
    const part = this.parts[index];
    const u = left / part.seconds;
    if ("points" in part) return onTrack(part, ease(u));
    return {
      x: part.at[0],
      y: part.at[1],
      heading: part.heading + (part.turn ?? 0) * ease(u),
      load: u < 0.5 ? part.before : part.after,
    };
  }
}

function onTrack({ points, length, load, backwards }: Track, u: number): Spot {
  const gone = u * length[length.length - 1];
  let i = 1;
  while (i < points.length - 1 && length[i] < gone) i++;
  const [from, to] = [points[i - 1], points[i]];
  const part = (gone - length[i - 1]) / (length[i] - length[i - 1] || 1);
  // Two curves share a point, which has no direction: look one further back.
  const same = from[0] === to[0] && from[1] === to[1] && i > 1;
  const back = same ? points[i - 2] : from;
  const along = Math.atan2(to[1] - back[1], to[0] - back[0]);
  return {
    x: from[0] + (to[0] - from[0]) * part,
    y: from[1] + (to[1] - from[1]) * part,
    heading: along + (backwards ? Math.PI : 0),
    load,
  };
}
