import { angles, openView, wrapTurn } from "@jamlong/renderer";
import type { Point } from "@jamlong/schema-types";
import { dragTurn } from "./dragTurn";
import { useStudio } from "./store";
import { text } from "./strings";
import { resetView, turnBy } from "./view";

const RADIUS = 19;
const keys: Record<string, [number, number]> = {
  ArrowLeft: [15, 0],
  ArrowRight: [-15, 0],
  ArrowUp: [0, 10],
  ArrowDown: [0, -10],
};

/** Shows where x and y point, and turns the floor. */
export function Compass() {
  const view = useStudio((state) => state.view);
  const { cos, sin, down } = angles(view);
  const x = { x: cos * RADIUS, y: sin * down * RADIUS };
  const y = { x: -sin * RADIUS, y: cos * down * RADIUS };
  const { turn, tilt } = openView(view);
  const c = text.commands;
  const say = c.compass(Math.round(wrapTurn(turn)), Math.round(tilt));
  return (
    <button
      type="button"
      className="panel compass"
      aria-label={say}
      title={`${say} ${c.compassTip}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        dragTurn(event, (moved) => {
          if (!moved) resetView();
        });
      }}
      onClick={(event) => {
        // The pointer was handled above, and this is the keyboard.
        if (event.detail === 0) resetView();
      }}
      onKeyDown={(event) => {
        const by = keys[event.key];
        if (!by) return;
        event.preventDefault();
        event.stopPropagation();
        turnBy(...by);
      }}
    >
      <svg
        aria-hidden="true"
        width="68"
        height="68"
        viewBox="-34 -34 68 68"
        fill="none"
      >
        <ellipse className="compass-ring" rx={RADIUS} ry={RADIUS * down} />
        <Axis to={x} name="x" color="var(--err)" />
        <Axis to={y} name="y" color="var(--out)" />
        <circle r="2.5" fill="var(--ink)" />
      </svg>
    </button>
  );
}

function Axis({ to, name, color }: { to: Point; name: string; color: string }) {
  const length = Math.hypot(to.x, to.y) || 1;
  const far = (length + 8) / length;
  return (
    <>
      <path
        d={`M0 0L${to.x} ${to.y}`}
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <text x={to.x * far} y={to.y * far + 3.5} textAnchor="middle">
        {name}
      </text>
    </>
  );
}
