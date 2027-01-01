// Where the floor is seen from. Buttons let the view glide to its new place, and
// dragging follows the hand at once.
import { toFloorData } from "@jamlong/document";
import {
  between,
  extent,
  fit,
  openView,
  standardView,
  swing,
  tiltLimits,
  type View,
  zoomAt,
} from "@jamlong/renderer";
import type { Point } from "@jamlong/schema-types";
import { isCalm } from "./motion";
import { get, set } from "./store";

const GLIDE_MS = 280;
/** Degrees for each pixel of a drag. */
const TURN = 0.4;
const TILT = 0.3;

let next = 0;
/** The last view that showed the whole model, which then stays in view. */
let whole: View | null = null;

/** Where the view is going, or where it is. */
export const aim = () => get().viewTo ?? get().view;

/** Shows a view at once, and ends a glide. */
export function showView(view: View) {
  cancelFrame();
  set({ view, viewTo: null });
}

function cancelFrame() {
  if (next) cancelAnimationFrame(next);
  next = 0;
}

function glide(to: View) {
  cancelFrame();
  const { view: from, size } = get();
  if (isCalm() || size.width === 0) return showView(to);
  set({ viewTo: to });
  const start = performance.now();
  const step = () => {
    const part = Math.min(1, (performance.now() - start) / GLIDE_MS);
    if (part >= 1) return showView(to);
    next = requestAnimationFrame(step);
    set({ view: between(from, to, 1 - (1 - part) ** 3, size) });
  };
  next = requestAnimationFrame(step);
}

function fitted(view: View, only?: string): View {
  const { doc, size } = get();
  const floor = toFloorData(doc, null, false, null);
  const to = fit(view, extent(floor, only), size);
  if (!only) whole = to;
  return to;
}

export function zoomToFit(only?: string) {
  set({ popup: null });
  glide(fitted(aim(), only));
}

/** The same without a glide, for a model that was just opened. */
export function fitAtOnce() {
  showView(fitted(aim()));
}

export function zoom(factor: number) {
  const { width, height } = get().size;
  glide(zoomAt(aim(), factor, { x: width / 2, y: height / 2 }));
}

export function lookFrom(plan: boolean) {
  const now = aim();
  // From nearly straight above, 3D would look like the plan.
  const isFlat = !now.plan && now.tilt > 80;
  const tilt = isFlat ? standardView.tilt : now.tilt;
  glide(fitted({ ...now, plan, tilt }));
}

/** Turns and tilts by so many degrees. The whole model stays in view if it was. */
export function turnBy(turn: number, tilt = 0) {
  const now = aim();
  const wasWhole = now === whole;
  const from = openView(now);
  const to = { turn: from.turn + turn, tilt: from.tilt + tilt };
  const view = swing(from, to, get().size);
  glide(wasWhole ? fitted(view) : view);
}

export function resetView() {
  glide(fitted({ ...aim(), plan: false, ...standardView }));
}

/** Begins to turn the floor. The function it returns takes the way of the pointer. */
export function beginTurn(): (way: Point) => void {
  const { view, size } = get();
  showView(view);
  const from = openView(view);
  return ({ x, y }) => {
    const tilt = from.tilt + y * TILT;
    const to = {
      turn: from.turn - x * TURN,
      // It holds on to straight above, which is easy to miss by hand.
      tilt: tilt > 86 ? tiltLimits.max : tilt,
    };
    showView(swing(from, to, size));
  };
}

/** From straight above and not turned, it is the plan again. */
export function endTurn() {
  const { view, size } = get();
  if (view.plan || view.tilt < tiltLimits.max || Math.abs(view.turn) >= 4) {
    return;
  }
  const flat = swing(view, { turn: 0, tilt: tiltLimits.max }, size);
  showView({ ...flat, plan: true, ...standardView });
}
