// What is drawn on the floor: its names and handles there, and its fields in
// the Details panel.

import {
  drawnOn,
  endsOf,
  floorItem,
  floorNameOf,
  PATH_WIDTH,
  parseMetres,
  showMetres,
} from "@jamlong/document";
import { distance, toScreen } from "@jamlong/renderer";
import type { FloorPlan, Point } from "@jamlong/schema-types";
import { type MouseEvent, type PointerEvent, useState } from "react";
import { rename, snap } from "./commands";
import {
  ChoiceField,
  ColorField,
  MetresField,
  Section,
  TextField,
} from "./DetailsPanel";
import {
  changeDrawn,
  changePlan,
  choosePlan,
  finePoint,
  removePlan,
  scalePlan,
  turnAround,
} from "./drawing";
import { at, type Drag, Grip, type OpenMenu } from "./FloorView";
import { set, type Tool, useStudio } from "./store";
import { text } from "./strings";

const [t, d] = [text.details, text.drawing];

/** The names of areas and the lengths of measurements. */
export function DrawnLabels(props: {
  move: (id: string, event: PointerEvent) => void;
  menu: OpenMenu;
}) {
  const { doc, view, selected, tool, preferences } = useStudio();
  // While something is drawn, the pointer belongs to the floor.
  const isFree = !tool;
  const { areas, measures } = drawnOn(doc);
  const label = (id: string, className: string, place: Point) => (
    <button
      key={id}
      type="button"
      className={className}
      aria-pressed={selected === id}
      aria-label={`${text.drawing.types[floorItem(doc, id)?.is ?? "area"]} ${floorNameOf(doc, id)}`}
      style={{ ...at(place), pointerEvents: isFree ? undefined : "none" }}
      onPointerDown={(event) => props.move(id, event)}
      onClick={(event) => {
        // A mouse click was handled when the button went down.
        if (event.detail === 0) set({ selected: id });
      }}
      onContextMenu={(event) => {
        event.stopPropagation();
        props.menu(event, id);
      }}
    >
      {floorNameOf(doc, id)}
    </button>
  );
  return (
    <>
      {preferences.labels &&
        areas.map((area) => {
          const p = toScreen(view, area);
          return label(area.id, "area-name", { x: p.x + 5, y: p.y + 5 });
        })}
      {measures.map(({ id, from, to }) => {
        const p = toScreen(view, {
          x: (from.x + to.x) / 2,
          y: (from.y + to.y) / 2,
        });
        return label(id, "tag", p);
      })}
    </>
  );
}

/** The corners of an area and the ends of a measurement, to drag. */
export function DrawnGrips(props: {
  id: string;
  follow: (event: PointerEvent, drag: Drag) => void;
  menu: (event: MouseEvent) => void;
}) {
  const { id, follow, menu } = props;
  const { doc } = useStudio();
  const found = floorItem(doc, id);
  if (found?.is === "measure") {
    return (["from", "to"] as const).map((end) => (
      <Grip
        key={end}
        className="pull"
        place={found.it[end]}
        title={text.floor.resize}
        menu={menu}
        down={(event) =>
          follow(event, {
            move: (to) =>
              changeDrawn(
                "measure",
                id,
                (it) => {
                  it[end] = finePoint(to);
                },
                "drawing.end",
              ),
          })
        }
      />
    ));
  }
  if (found?.is !== "area") return null;
  const { x, y, width, length } = found.it;
  return [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([right = 0, front = 0]) => (
    <Grip
      key={`${right}${front}`}
      className="pull"
      place={{ x: x + right * width, y: y + front * length }}
      title={text.floor.resize}
      cursor={right === front ? "nwse-resize" : "nesw-resize"}
      menu={menu}
      down={(event) => {
        // The opposite corner stays where it is.
        const [ox, oy] = [right ? x : x + width, front ? y : y + length];
        follow(event, {
          move: (to) =>
            changeDrawn(
              "area",
              id,
              (it) => {
                const [w, l] = [snap(to.x - ox), snap(to.y - oy)];
                if (w === 0 || l === 0) return;
                it.x = Math.min(ox, ox + w);
                it.y = Math.min(oy, oy + l);
                it.width = Math.abs(w);
                it.length = Math.abs(l);
              },
              "drawing.size",
            ),
        });
      }}
    />
  ));
}

/** What to do with the chosen tool. */
export function ToolMessage({ tool }: { tool: Tool }) {
  const { path } = useStudio();
  const [length, setLength] = useState("");
  const line = tool.is === "scale" ? tool.line : undefined;
  const metres = parseMetres(length);
  const say = line
    ? d.scaleLength
    : tool.is === "path" && tool.from
      ? d.pathOn
      : d[tool.is];
  return (
    <form
      className="panel message"
      data-below={path.length > 0 || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (line && metres !== null) scalePlan(line, metres);
      }}
    >
      {line ? (
        <label htmlFor="scale-length">{say}</label>
      ) : (
        <span role="status">{say}</span>
      )}
      {line && (
        <>
          <input
            id="scale-length"
            className="field"
            // biome-ignore lint/a11y/noAutofocus: the line was just drawn, and this is the question about it.
            autoFocus
            placeholder="10 m"
            autoComplete="off"
            value={length}
            onChange={(event) => setLength(event.target.value)}
          />
          <button
            type="submit"
            className="button main"
            disabled={metres === null || metres <= 0}
          >
            {d.use}
          </button>
        </>
      )}
      <button
        type="button"
        className="button soft"
        onClick={() => set({ tool: null })}
      >
        {tool.is === "path" ? d.done : text.link.cancel}
      </button>
    </form>
  );
}

/** The fields of one of them. */
export function DrawnDetails({ id }: { id: string }) {
  const { doc } = useStudio();
  const found = floorItem(doc, id);
  if (!found) return null;
  const { is, it } = found;
  const name = is !== "measure" && (
    <TextField
      label={t.name}
      field="name"
      value={it.name ?? ""}
      blank={is === "area" ? "" : d.types[is]}
      change={(value) => {
        if (is === "area") rename(id, value);
        else {
          changeDrawn(is, id, (now) => {
            now.name = value.trim();
          });
        }
        return null;
      }}
    />
  );
  const fact = (label: string, value: string) => (
    <div className="row">
      <span className="label">{label}</span>
      <strong>{value}</strong>
    </div>
  );
  if (is === "point") {
    return (
      <Section name={t.property}>
        {name}
        {(["x", "y"] as const).map((axis) => (
          <MetresField
            key={axis}
            label={axis === "x" ? t.across : t.down}
            value={it[axis]}
            change={(value) =>
              changeDrawn("point", id, (now) => {
                if (value !== null) now[axis] = value;
              })
            }
          />
        ))}
      </Section>
    );
  }
  if (is === "path") {
    const ends = endsOf(doc.layout.floor as FloorPlan, it);
    return (
      <Section name={t.property}>
        {name}
        {ends && fact(t.length, showMetres(distance(...ends)))}
        <ChoiceField
          label={d.direction}
          help={text.tips.direction}
          value={it.oneWay ? "one" : "both"}
          options={Object.entries(d.directions)}
          change={(value) =>
            changeDrawn("path", id, (now) => {
              now.oneWay = value === "one";
            })
          }
        />
        {!it.oneWay && (
          <ChoiceField
            label={d.meet}
            help={text.tips.meet}
            value={it.narrow ? "narrow" : "pass"}
            options={Object.entries(d.meets)}
            change={(value) =>
              changeDrawn("path", id, (now) => {
                if (value === "narrow") now.narrow = true;
                else delete now.narrow;
              })
            }
          />
        )}
        {it.oneWay && (
          <button
            type="button"
            className="button soft"
            onClick={() => turnAround(id)}
          >
            {d.turnAround}
          </button>
        )}
        <MetresField
          label={t.width}
          help={text.tips.pathWidth}
          value={it.width}
          standard={PATH_WIDTH}
          least={0.1}
          change={(value) =>
            changeDrawn("path", id, (now) => {
              now.width = value;
            })
          }
        />
      </Section>
    );
  }
  if (is === "area") {
    const field = (key: "x" | "y" | "width" | "length", label: string) => (
      <MetresField
        label={label}
        value={it[key]}
        {...(key === "width" || key === "length" ? { least: 0.1 } : {})}
        change={(value) =>
          changeDrawn("area", id, (now) => {
            if (value !== null) now[key] = value;
          })
        }
      />
    );
    return (
      <Section name={t.property}>
        {name}
        {field("x", t.across)}
        {field("y", t.down)}
        {field("width", t.width)}
        {field("length", t.length)}
        <ColorField
          value={it.color ?? null}
          standard="#6d7068"
          change={(color) =>
            changeDrawn(
              "area",
              id,
              (now) => {
                now.color = color;
              },
              `${id}.color`,
            )
          }
        />
      </Section>
    );
  }
  return (
    <Section name={t.property}>
      {fact(t.length, showMetres(distance(it.from, it.to)))}
      {(["from", "to"] as const).flatMap((end) =>
        (["x", "y"] as const).map((axis) => (
          <MetresField
            key={end + axis}
            label={`${d[end]}, ${(axis === "x" ? t.across : t.down).toLowerCase()}`}
            value={it[end][axis]}
            change={(value) =>
              changeDrawn("measure", id, (now) => {
                if (value !== null) now[end][axis] = value;
              })
            }
          />
        )),
      )}
    </Section>
  );
}

/** The drawing of the building, while nothing is selected. */
export function PlanSection() {
  const { doc } = useStudio();
  const picture = doc.layout.floor?.picture;
  if (!picture) {
    return (
      <Section name={d.plan}>
        <p className="mute">{d.planNone}</p>
        <button type="button" className="button soft" onClick={choosePlan}>
          {d.choose}
        </button>
      </Section>
    );
  }
  const strength = picture.strength ?? 0.5;
  return (
    <Section name={d.plan}>
      <button
        type="button"
        className="button soft"
        onClick={() => set({ tool: { is: "scale" }, notice: "" })}
      >
        {d.setScale}
      </button>
      <MetresField
        label={t.width}
        help={text.tips.planWidth}
        value={picture.width}
        least={0.1}
        change={(value) => {
          if (value === null) return;
          changePlan((it) => {
            it.length *= value / it.width;
            it.width = value;
          });
        }}
      />
      {(["x", "y"] as const).map((axis) => (
        <MetresField
          key={axis}
          label={axis === "x" ? t.across : t.down}
          value={picture[axis]}
          change={(value) =>
            changePlan((it) => {
              if (value !== null) it[axis] = value;
            })
          }
        />
      ))}
      <TextField
        label={d.strength}
        help={text.tips.strength}
        value={`${Math.round(strength * 100)}%`}
        change={(value) => {
          const next = Number.parseFloat(value) / 100;
          if (!(next >= 0 && next <= 1)) return t.wrongPercent;
          changePlan((it) => {
            it.strength = next;
          });
          return null;
        }}
      />
      <button type="button" className="button soft" onClick={choosePlan}>
        {d.another}
      </button>
      <button type="button" className="button soft" onClick={removePlan}>
        {d.remove}
      </button>
    </Section>
  );
}
