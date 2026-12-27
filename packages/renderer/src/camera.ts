import type { Point } from "@jamlong/schema-types";

/** How the floor is seen. Plan and 3D are the same camera at another angle. */
export interface View {
  plan: boolean;
  /** Degrees around the vertical, in 3D. */
  turn: number;
  /** Pixels per metre. */
  zoom: number;
  /** Where the origin of the floor is on screen, in pixels. */
  x: number;
  y: number;
}

/** How far the 3D camera looks down, in radians. */
const TILT = 0.86;
export const zoomLimits = { min: 3, max: 90 };

export function angles({ plan, turn }: View) {
  const a = plan ? 0 : (turn * Math.PI) / 180;
  return {
    cos: Math.cos(a),
    sin: Math.sin(a),
    /** Share of a floor distance, and of a height, that shows on screen. */
    down: plan ? 1 : Math.sin(TILT),
    up: plan ? 0 : Math.cos(TILT),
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

/** Shows all these places, with a margin for labels. */
export function fit(
  view: View,
  points: Point[],
  size: { width: number; height: number },
): View {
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
