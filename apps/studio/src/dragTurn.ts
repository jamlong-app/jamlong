import { distance } from "@jamlong/renderer";
import type { PointerEvent } from "react";
import { beginTurn, endTurn } from "./view";

const CLICK_PIXELS = 4;

/** Turns the floor while the pointer moves. */
export function dragTurn(event: PointerEvent, end: (moved: boolean) => void) {
  const { pointerId, clientX, clientY } = event;
  let turn: ReturnType<typeof beginTurn> | null = null;
  const onMove = (e: globalThis.PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    const way = { x: e.clientX - clientX, y: e.clientY - clientY };
    if (!turn && distance({ x: 0, y: 0 }, way) < CLICK_PIXELS) return;
    turn ??= beginTurn();
    turn(way);
  };
  const onEnd = (e: globalThis.PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onEnd);
    window.removeEventListener("pointercancel", onEnd);
    if (turn) endTurn();
    end(turn !== null);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onEnd);
  window.addEventListener("pointercancel", onEnd);
}
