// A model that runs inside a page. It loads nothing until it is on screen: the
// page builder starts it then (client:visible).
import {
  type Doc,
  findIn,
  periodOf,
  putBack,
  settingOf,
  showClock,
  showDuration,
  showQuantity,
  toDoc,
  toFloorData,
  viewOf,
} from "@jamlong/document";
import type { EngineHost, Frame } from "@jamlong/engine-host";
import {
  extent,
  fit,
  namesWithRoom,
  toScreen,
  type View,
} from "@jamlong/renderer";
import type { FloorScene } from "@jamlong/renderer/scene";
import type {
  ExperimentsDocument,
  LayoutDocument,
  ModelDocument,
  Quantity,
  TestsDocument,
  Unit,
  ValueSource,
} from "@jamlong/schema-types";
import { useEffect, useMemo, useRef, useState } from "react";
import { numberOf } from "./checks";
import { FloorPicture } from "./FloorPicture";
import { toHash } from "./share";

/** A setting that the reader can change. */
export interface Control {
  /** Inside a subsystem, such as `table/packing`, it changes every copy. */
  block: string;
  setting: string;
  label: string;
  min: number;
  max: number;
  step?: number;
  /** Absent for a plain number, such as workers. */
  unit?: Unit;
}

interface Props {
  model: ModelDocument;
  layout: LayoutDocument;
  /** Only for the studio, which gets them with the model. */
  experiments?: ExperimentsDocument | undefined;
  tests?: TestsDocument | undefined;
  /** What the model shows, for people who do not see it. */
  description: string;
  controls?: Control[];
  /** Address of the studio. */
  studio: string;
}

/** Changes a setting, and keeps how it varies. */
function changed(old: unknown, value: number, unit?: Unit): unknown {
  if (unit === undefined) return value;
  const next: Quantity = { value, unit };
  const source = old as ValueSource | Quantity;
  if (!source || !("from" in source)) return next;
  return source.from === "exponential"
    ? { ...source, mean: next }
    : { from: "constant", value: next };
}

const perUnit: Partial<Record<Unit, number>> = { s: 1, min: 60, h: 3600 };

/** Two at most. A third one pauses the one that began first. */
const running: (() => void)[] = [];
function takeTurn(pause: () => void) {
  const at = running.indexOf(pause);
  if (at >= 0) running.splice(at, 1);
  running.push(pause);
  if (running.length > 2) running.shift()?.();
}

const speeds: [number, string][] = [
  [60, "1 minute"],
  [300, "5 minutes"],
  [1200, "20 minutes"],
];

export function LiveModel({
  model,
  layout,
  experiments,
  tests,
  description,
  controls = [],
  studio,
}: Props) {
  const first = useMemo(
    () => toDoc(model, layout, experiments, tests),
    [model, layout, experiments, tests],
  );
  const [doc, setDoc] = useState<Doc>(first);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [plan, setPlan] = useState(true);
  const [speed, setSpeed] = useState(300);
  const [dark, setDark] = useState(false);
  const [calm, setCalm] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [isDrawn, setDrawn] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const host = useRef<EngineHost>(null);
  const scene = useRef<FloorScene>(null);

  const status = frame?.status ?? "ready";
  const floor = useMemo(() => toFloorData(doc, null, dark, null), [doc, dark]);
  const view: View = useMemo(() => {
    const start: View = { plan, turn: 14, zoom: 24, x: 0, y: 0 };
    return fit(start, extent(floor), size);
  }, [floor, plan, size]);

  useEffect(() => {
    let isClosed = false;
    const stops: (() => void)[] = [];
    const root = document.documentElement;
    const look = () => setDark(root.dataset.theme === "dark");
    look();
    const themes = new MutationObserver(look);
    themes.observe(root, { attributeFilter: ["data-theme"] });
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setCalm(still);
    const sizes = new ResizeObserver(([entry]) => {
      if (entry) setSize(entry.contentRect);
    });
    if (box.current) sizes.observe(box.current);

    // Three.js and the engine are only for those who see the model.
    Promise.all([
      import("@jamlong/engine-host"),
      import("@jamlong/renderer/scene"),
    ]).then(([{ openEngine }, { FloorScene }]) => {
      if (isClosed) return;
      const engine = openEngine();
      host.current = engine;
      stops.push(engine.onFrame(setFrame));
      const now = new FloorScene(() => setDrawn(false));
      scene.current = now;
      box.current?.prepend(now.canvas);
      if (!still) stops.push(engine.onMotion((motion) => now.move(motion)));
      setDrawn(true);
    });
    return () => {
      isClosed = true;
      themes.disconnect();
      sizes.disconnect();
      for (const stop of stops) stop();
      scene.current?.close();
      host.current?.close();
    };
  }, []);

  useEffect(() => {
    if (isDrawn) host.current?.load(doc.model, doc.layout, "page");
  }, [isDrawn, doc]);
  useEffect(() => {
    if (isDrawn) host.current?.command({ do: "speed", speed });
  }, [isDrawn, speed]);
  useEffect(() => {
    if (isDrawn && size.width > 0) scene.current?.show(floor, view, size);
  }, [isDrawn, floor, view, size]);

  const pause = useRef(() => host.current?.command({ do: "pause" }));
  const start = (what: "run" | "fastForward") => {
    const engine = host.current;
    if (!engine) return;
    if (status === "finished") {
      engine.command({ do: "clear" });
      engine.load(doc.model, doc.layout, "page");
    }
    if (what === "run") takeTurn(pause.current);
    engine.command({ do: what });
  };
  const change = ({ block, setting, unit }: Control, value: number) => {
    const { path, id } = findIn(doc, block);
    const next = structuredClone(viewOf(doc, path));
    const settings = next.model.blocks[id]?.settings;
    if (!settings) return;
    const old = settingOf(settings, setting);
    Object.assign(settings, { [setting]: changed(old, value, unit) });
    setDoc(putBack(doc, path, next));
  };

  const { start: begins } = periodOf(doc.model.run);
  const blocks = Object.values(frame?.blocks ?? {});
  const waiting = blocks.reduce((sum, block) => sum + block.waiting, 0);
  const { results } = frame ?? {};
  const facts: [string, string][] = results
    ? [
        ["Average time to finish", showDuration(results.timeInSystem.mean)],
        ["Longest line", `${results.mostWaiting.mean ?? 0}`],
        [
          "Workers busy",
          `${Math.round((results.utilisation?.mean ?? 0) * 100)}%`,
        ],
        ["Orders finished", `${results.left.mean}`],
      ]
    : [
        ["Clock", showClock(begins + (frame?.time ?? 0), false)],
        ["Orders waiting", `${waiting}`],
      ];

  const nameOf = (id: string) => doc.model.blocks[id]?.name ?? "";
  const named = namesWithRoom(
    floor.blocks,
    nameOf,
    (point) => toScreen(view, point),
    { letter: 7.4, padding: 12, height: 22 },
  );

  return (
    <figure className="jl jl-model not-content">
      <div className="jl-floor" ref={box}>
        {!isDrawn && <FloorPicture doc={doc} label={description} />}
        {isDrawn && <span className="jl-hidden">{description}</span>}
        {isDrawn &&
          floor.blocks.map(({ id, place: p }) => {
            if (!named.has(id)) return null;
            const at = toScreen(view, {
              x: p.x + p.width / 2,
              y: p.y + p.length,
            });
            return (
              <span
                key={id}
                className="jl-label"
                style={{ left: at.x, top: at.y + 6 }}
              >
                {nameOf(id)}
              </span>
            );
          })}
      </div>
      <div className="jl-bar">
        {!calm && (
          <button
            type="button"
            className="jl-main"
            disabled={!isDrawn}
            onClick={() =>
              status === "running" ? pause.current() : start("run")
            }
          >
            {status === "running" ? "Pause" : "Run"}
          </button>
        )}
        <button
          type="button"
          disabled={!isDrawn}
          onClick={() => start("fastForward")}
        >
          Whole day
        </button>
        <button type="button" onClick={() => setPlan(!plan)}>
          {plan ? "3D" : "Plan"}
        </button>
        {!calm && (
          <label>
            Each second shows{" "}
            <select
              value={speed}
              onChange={(event) => setSpeed(Number(event.target.value))}
            >
              {speeds.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <a href={`${studio}${toHash(doc)}`}>Open in the studio</a>
      </div>
      {controls.length > 0 && (
        <div className="jl-controls">
          {controls.map((control) => {
            const { block, setting, label, min, max, step = 1, unit } = control;
            const { path, id } = findIn(doc, block);
            const { settings } = viewOf(doc, path).model.blocks[id] ?? {};
            const base = settings && numberOf(settingOf(settings, setting));
            const value = (base ?? 0) / (unit ? (perUnit[unit] ?? 1) : 1);
            const shown = unit ? showQuantity({ value, unit }) : `${value}`;
            return (
              <label key={`${block}.${setting}`}>
                <span>
                  {label} <strong>{shown}</strong>
                </span>
                <input
                  type="range"
                  {...{ min, max, step, value }}
                  aria-valuetext={shown}
                  onChange={(event) =>
                    change(control, Number(event.target.value))
                  }
                />
              </label>
            );
          })}
        </div>
      )}
      <dl className="jl-facts">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <figcaption>
        {frame?.problems[0]?.message ??
          (results
            ? "One simulated day, not a forecast."
            : status === "running"
              ? "Move a slider, and the day so far is worked out again."
              : "Press Run, or see the whole day at once.")}
      </figcaption>
    </figure>
  );
}
