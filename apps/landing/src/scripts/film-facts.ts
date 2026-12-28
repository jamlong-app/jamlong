import type { Point } from "../scenes/canvas";

// What the films show at each moment, taken from the scene in art/scene.py.
// The 3D film, the plan and the film of the robot show the same 16 seconds.

export const FILM_SECONDS = 16;
const FRAMES_PER_SECOND = 24;

type Runs<T> = [frames: number, value: T][];
const waiting: Runs<number> = [
  ...([
    [18, 11],
    [47, 9],
    [4, 10],
    [26, 11],
    [70, 9],
  ] as Runs<number>),
  ...([
    [5, 10],
    [2, 11],
    [46, 9],
    [31, 10],
    [97, 8],
  ] as Runs<number>),
  ...([
    [7, 9],
    [4, 10],
    [27, 11],
  ] as Runs<number>),
];
const crane: Runs<string> = [
  [26, "Storing"],
  [118, "Coming back"],
  [129, "Waiting"],
  [111, "Storing"],
];

function at<T>(runs: Runs<T>, seconds: number): T {
  let frame = Math.floor((seconds % FILM_SECONDS) * FRAMES_PER_SECOND);
  for (const [frames, value] of runs) {
    if (frame < frames) return value;
    frame -= frames;
  }
  return runs[0][1];
}
export const waitingAt = (seconds: number) => at(waiting, seconds);
export const craneAt = (seconds: number) => at(crane, seconds);

/** Where each plate stands, as a part of the width and height of the film. */
export const spots: Record<"3d" | "plan", Record<string, Point>> = {
  "3d": {
    queue: [0.7711, 0.5165],
    rack: [0.4968, 0.1785],
    dock: [0.854, 0.2013],
  },
  plan: {
    queue: [0.6918, 0.735],
    rack: [0.577, 0.2538],
    dock: [0.9, 0.4629],
  },
};
export const robotSpot: Point = [0.415, 0.3683];

/** Puts a plate at a spot of a film that covers its box. `position` is the
 * part of the film that stays in view, as in the CSS object-position. */
export function placeOnFilm(
  plate: HTMLElement,
  { clientWidth: width, clientHeight: height }: HTMLElement,
  spot: Point,
  position: Point = [0.5, 0.5],
) {
  const scale = Math.max(width / 16, height / 9);
  const [filmWidth, filmHeight] = [16 * scale, 9 * scale];
  const x = (width - filmWidth) * position[0] + spot[0] * filmWidth;
  const y = (height - filmHeight) * position[1] + spot[1] * filmHeight;
  const left = Math.round(Math.min(x, width - 70));
  plate.style.transform = `translate(${left}px, ${Math.round(y)}px) translate(-50%, -100%)`;
}
