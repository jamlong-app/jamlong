import type { Point } from "@jamlong/schema-types";

/** How the floor is seen. Plan and 3D are the same camera at another angle. */
export interface View {
  plan: boolean;
  /** Degrees around the vertical, in 3D. */
  turn: number;
  /** Degrees that the camera is above the floor, in 3D. From straight above it is 90. */
  tilt: number;
  /** Pixels per metre. */
  zoom: number;
  /** Where the origin of the floor is on screen, in pixels. */
  x: number;
  y: number;
}

type Size = { width: number; height: number };

/** How 3D begins, and what a reset returns to. */
export const standardView = { turn: 14, tilt: (0.86 * 180) / Math.PI };
/** Lower than this, the floor is too thin to work on. */
export const tiltLimits = { min: 15, max: 90 };
export const zoomLimits = { min: 3, max: 90 };

/** The same direction, from -180 to 180 degrees. */
export const wrapTurn = (turn: number) =>
  ((((turn + 180) % 360) + 360) % 360) - 180;

export function angles({ plan, turn, tilt }: View) {
  const a = plan ? 0 : (turn * Math.PI) / 180;
  const above = plan || tilt >= 90 ? null : (tilt * Math.PI) / 180;
  return {
    cos: Math.cos(a),
    sin: Math.sin(a),
    /** Share of a floor distance, and of a height, that shows on screen. */
    down: above === null ? 1 : Math.sin(above),
    up: above === null ? 0 : Math.cos(above),
  };
}

export function toScreen(view: View, p: Point, height = 0): Point {
  const { cos, sin, down, up } = angles(view);
  return {
    x: view.x + view.zoom * (p.x * cos - p.y * sin),
    y: view.y + view.zoom * ((p.x * sin + p.y * cos) * down - height * up),
  };
}

export function toFloor(view: View, p: Point): Point {
  const { cos, sin, down } = angles(view);
  const x = (p.x - view.x) / view.zoom;
  const y = (p.y - view.y) / view.zoom / down;
  return { x: x * cos + y * sin, y: y * cos - x * sin };
}

/** Zooms while the place under `at` stays there. */
export function zoomAt(view: View, factor: number, at: Point): View {
  const { min, max } = zoomLimits;
  const zoom = Math.max(min, Math.min(max, view.zoom * factor));
  const f = zoom / view.zoom;
  return {
    ...view,
    zoom,
    x: at.x + (view.x - at.x) * f,
    y: at.y + (view.y - at.y) * f,
  };
}

/** The plan is 3D from straight above, so the camera can go on from there. */
export const openView = (view: View): View =>
  view.plan ? { ...view, plan: false, turn: 0, tilt: tiltLimits.max } : view;

/** Moves the view until a place on the floor is in the middle of the screen. */
export function centreOn(view: View, at: Point, size: Size): View {
  const { x, y } = toScreen({ ...view, x: 0, y: 0 }, at);
  return { ...view, x: size.width / 2 - x, y: size.height / 2 - y };
}

export const centreOf = (view: View, { width, height }: Size) =>
  toFloor(view, { x: width / 2, y: height / 2 });

/** Turns and tilts around the middle of what is seen. */
export function swing(
  view: View,
  { turn, tilt }: { turn: number; tilt: number },
  size: Size,
  around = centreOf(view, size),
): View {
  const { min, max } = tiltLimits;
  const next = {
    ...{ ...view, plan: false, turn: wrapTurn(turn) },
    tilt: Math.max(min, Math.min(max, tilt)),
  };
  return centreOn(next, around, size);
}

/** A view on the way from one to another, at a part from 0 to 1. It turns the shorter way. */
export function between(from: View, to: View, part: number, size: Size): View {
  if (part >= 1) return to;
  const [a, b] = [openView(from), openView(to)];
  const [start, end] = [centreOf(a, size), centreOf(b, size)];
  const mix = (p: number, q: number) => p + (q - p) * part;
  const view = {
    ...a,
    turn: wrapTurn(a.turn + wrapTurn(b.turn - a.turn) * part),
    tilt: mix(a.tilt, b.tilt),
    zoom: a.zoom * (b.zoom / a.zoom) ** part,
  };
  const middle = { x: mix(start.x, end.x), y: mix(start.y, end.y) };
  return centreOn(view, middle, size);
}

/** Shows all these places, with a margin for labels. */
export function fit(view: View, points: Point[], size: Size): View {
  const all =
    points.length > 0
      ? points
      : [
          { x: 0, y: 0 },
          { x: 30, y: 15 },
        ];
  const seen = all.map((p) => toScreen({ ...view, zoom: 1, x: 0, y: 0 }, p));
  const range = (values: number[]) =>
    [Math.min(...values), Math.max(...values)] as const;
  const [left, right] = range(seen.map((p) => p.x));
  const [top, bottom] = range(seen.map((p) => p.y));
  const zoom = Math.max(
    zoomLimits.min,
    Math.min(
      34,
      (size.width - 140) / Math.max(1, right - left),
      (size.height - 150) / Math.max(1, bottom - top),
    ),
  );
  return {
    ...view,
    zoom,
    x: size.width / 2 - (zoom * (left + right)) / 2,
    y: size.height / 2 - (zoom * (top + bottom)) / 2,
  };
}
