import { specs, titleOf } from "@jamlong/document";
import { groupColors, icon } from "@jamlong/renderer";
import type { BlockSpec, Group } from "@jamlong/schema-types";
import { useState } from "react";
import { addObject, toggleChosen } from "./commands";
import { matches, type Offer, offers } from "./offers";
import { prefer, set, toggleFold, togglePanel, useStudio } from "./store";
import { text } from "./strings";

export const DRAG_TYPE = "application/x-jamlong-object";
const groups = Object.keys(text.groups) as Group[];

export const Arrow = ({ d, size = 10 }: { d: string; size?: number }) => (
  <svg
    aria-hidden="true"
    width={size}
    height={size}
    viewBox="0 0 12 12"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
  >
    <path d={d} />
  </svg>
);
export const arrows = {
  up: "m2 8 4-4 4 4",
  down: "m2 4 4 4 4-4",
  left: "M8 2 4 6l4 4",
  right: "m4 2 4 4-4 4",
  open: "m3 4 3-3 3 3M3 8l3 3 3-3",
};

function ObjectIcon({ spec }: { spec: BlockSpec }) {
  const it = icon(spec.kind, spec.symbol, spec.group);
  const { footprint } = spec;
  // A Queue shows its lane as well.
  const width = spec.kind === "queue" ? footprint.model : it.tile.width;
  return (
    <svg
      aria-hidden="true"
      viewBox={`${it.tile.x - 0.2} ${it.tile.y - 0.2} ${width + 0.4} ${it.tile.length + 0.4}`}
    >
      {spec.kind === "queue" && (
        <rect
          {...{ x: 0, y: 0.35, width: footprint.model, height: 2.3 }}
          fill="var(--pick)"
          stroke="var(--line)"
          strokeWidth="0.1"
        />
      )}
      <path d={it.outline} fill={groupColors[spec.group]} />
      <path
        d={it.strokes}
        fill="none"
        stroke="#fff"
        strokeWidth={it.strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d={it.fills} fill="#fff" />
    </svg>
  );
}

export function ObjectTile({
  offer: { kind, name, spec, description },
  add,
}: {
  offer: Offer;
  add: () => void;
}) {
  return (
    <button
      type="button"
      className="button tile"
      data-tour={kind}
      title={description}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, kind);
        event.dataTransfer.effectAllowed = "copy";
      }}
      onClick={add}
    >
      <ObjectIcon spec={spec} />
      <span className="cut">{name}</span>
    </button>
  );
}

export function ObjectsPanel() {
  const { preferences, linking } = useStudio();
  const [find, setFind] = useState("");
  const name = text.panels.objects;
  if (!preferences.panels.objects) return <SideButton panel="objects" />;

  const { folded } = preferences;
  const names = groups.map((group) => `group.${group}`);
  const anyOpen = names.some((it) => !folded.includes(it));
  const foldLabel = anyOpen ? text.objects.foldAll : text.objects.unfoldAll;
  const foldAll = () => {
    const others = folded.filter((it) => !names.includes(it));
    prefer({ folded: anyOpen ? [...others, ...names] : others });
  };
  const shown = groups
    .map((group) => ({
      group,
      items: offers().filter(
        (offer) => offer.spec.group === group && matches(offer, find),
      ),
    }))
    .filter(({ items }) => items.length > 0);

  return (
    <aside className="panel objects" aria-label={name}>
      <div className="panel-head">
        <h2 className="grow">{name}</h2>
        <button
          type="button"
          className="button"
          aria-label={foldLabel}
          title={foldLabel}
          onClick={foldAll}
        >
          <Arrow d={arrows.open} size={12} />
        </button>
        <CollapseButton panel="objects" d={arrows.left} />
      </div>
      <div style={{ padding: "0 8px 8px" }}>
        <input
          id="find-object"
          type="search"
          className="field"
          aria-label={text.objects.find}
          placeholder={text.objects.find}
          autoComplete="off"
          value={find}
          onChange={(event) => setFind(event.target.value)}
        />
      </div>
      <div className="scroll">
        {shown.map(({ group, items }) => {
          const open = find.trim() !== "" || !folded.includes(`group.${group}`);
          return (
            <section key={group}>
              <button
                type="button"
                className="section"
                aria-expanded={open}
                onClick={() => toggleFold(`group.${group}`)}
              >
                <span
                  className="swatch"
                  style={{ background: groupColors[group] }}
                />
                <strong className="grow">{text.groups[group]}</strong>
                <span className="mute">{items.length}</span>
                <Arrow d={open ? arrows.up : arrows.down} />
              </button>
              {open && (
                <div className="tiles">
                  {items.map((offer) => (
                    <ObjectTile
                      key={offer.kind}
                      offer={offer}
                      add={() => addObject(offer.kind)}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
        {shown.length === 0 && (
          <p className="mute" style={{ margin: "4px 12px" }}>
            {text.objects.none}
          </p>
        )}
      </div>
      <button
        type="button"
        className="button link-tool"
        aria-pressed={linking !== null}
        title={text.objects.linkTip}
        onClick={() => set({ linking: linking ? null : {}, notice: "" })}
      >
        <svg aria-hidden="true" width="50" height="16" viewBox="0 0 50 16">
          <path d="M5 8h36" stroke="currentColor" strokeWidth="1.5" />
          <path d="m37 4 7 4-7 4z" fill="currentColor" />
          <circle cx="5" cy="8" r="3.5" fill="var(--out)" />
          <circle cx="46" cy="8" r="3.5" fill="var(--in)" />
        </svg>
        {text.commands.link}
      </button>
    </aside>
  );
}

type SidePanel = "objects" | "details" | "outline";

export function SideButton({ panel }: { panel: SidePanel }) {
  const name = text.panels[panel];
  return (
    <button
      type="button"
      className="side"
      aria-label={text.panels.expand(name)}
      onClick={() => togglePanel(panel)}
    >
      {name}
    </button>
  );
}

export function CollapseButton({ panel, d }: { panel: SidePanel; d: string }) {
  const label = text.panels.collapse(text.panels[panel]);
  return (
    <button
      type="button"
      className="button"
      aria-label={label}
      title={label}
      onClick={() => togglePanel(panel)}
    >
      <Arrow d={d} size={12} />
    </button>
  );
}

/** Every object and link as a list, for use without a mouse. */
export function OutlinePanel() {
  const { doc, selected, also, preferences } = useStudio();
  if (!preferences.panels.outline) return null;
  const { blocks, connections } = doc.model;
  const row = (id: string, type: string) => (
    <button
      key={id}
      type="button"
      className="button"
      aria-pressed={selected === id || also.includes(id)}
      onClick={(event) => {
        if (event.shiftKey && id in blocks) toggleChosen(id);
        else set({ selected: id, also: [] });
      }}
      // Focus selects, so that keys such as Delete act on it. With Shift, the
      // click adds to the selection, which focus would clear first.
      onMouseDown={(event) => event.shiftKey && event.preventDefault()}
      onFocus={() => set({ selected: id, also: [] })}
    >
      <span className="grow cut">{titleOf(doc, id)}</span>
      <span className="mute">{type}</span>
    </button>
  );
  return (
    <aside className="panel outline" aria-label={text.panels.outline}>
      <div className="panel-head">
        <h2 className="grow">{text.panels.outline}</h2>
        <CollapseButton panel="outline" d={arrows.left} />
      </div>
      <div>
        {Object.entries(blocks).map(([id, { settings }]) =>
          row(id, specs.find((s) => s.kind === settings.kind)?.name ?? ""),
        )}
        {Object.keys(connections).map((id) => row(id, text.link.type))}
      </div>
    </aside>
  );
}
