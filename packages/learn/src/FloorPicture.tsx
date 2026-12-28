// A model as a plain picture. The website shows it before the engine is loaded
// and where scripts are off, so it is drawn while the page is built.
import { type Doc, toFloorData } from "@jamlong/document";
import { extent, groupColors, icon, namesWithRoom } from "@jamlong/renderer";
import type { Point } from "@jamlong/schema-types";

const path = (points: Point[]) =>
  points.map(({ x, y }, i) => `${i ? "L" : "M"}${x} ${y}`).join("");

export function FloorPicture({ doc, label }: { doc: Doc; label: string }) {
  const floor = toFloorData(doc, null, false, null);
  const corners = extent(floor);
  const [left, top] = [
    Math.min(...corners.map(({ x }) => x)) - 1.5,
    Math.min(...corners.map(({ y }) => y)) - 1.5,
  ];
  const width = Math.max(...corners.map(({ x }) => x)) + 1.5 - left;
  const height = Math.max(...corners.map(({ y }) => y)) + 2.6 - top;
  const nameOf = (id: string) => doc.model.blocks[id]?.name ?? "";
  const named = namesWithRoom(floor.blocks, nameOf, (point) => point, {
    ...{ letter: 0.62, padding: 0, height: 1.2 },
  });
  return (
    <svg
      className="jl-picture"
      role="img"
      aria-label={label}
      viewBox={`${left} ${top} ${width} ${height}`}
    >
      {floor.links.map(({ id, points }) => (
        <path key={id} d={path(points)} className="jl-link" />
      ))}
      {floor.blocks.map(({ id, spec, place: p, color }) => {
        const it = icon(spec.kind, spec.symbol, spec.group);
        const { incoming, model, outgoing } = spec.footprint;
        const scale = p.width / (incoming + model + outgoing);
        const zone = (x: number, wide: number, className: string) =>
          wide > 0 && (
            <rect
              {...{ className, x: p.x + x * scale, y: p.y }}
              {...{ width: wide * scale, height: p.length }}
            />
          );
        const fill = color ?? groupColors[spec.group];
        const move = `translate(${p.x + incoming * scale} ${p.y})`;
        return (
          <g key={id}>
            {zone(0, incoming, "jl-in")}
            {zone(incoming + model, outgoing, "jl-out")}
            <g transform={move}>
              <path d={it.outline} fill={fill} />
              <path
                d={it.strokes}
                fill="none"
                stroke="#fff"
                strokeWidth={it.strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path d={it.fills} fill="#fff" />
            </g>
            {named.has(id) && (
              <text x={p.x + p.width / 2} y={p.y + p.length + 1.3}>
                {nameOf(id)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
