import {
  allFloors,
  type Doc,
  floorItem,
  linkLength,
  nodeOf,
  numbersOf,
  placeOf,
  placesOn,
  settingOf,
  showDuration,
  specOf,
  specs,
  starterDoc,
  titleOf,
  toFloorData,
  viewOf,
} from "@jamlong/document";
import type { Frame } from "@jamlong/engine-host";
import { lessons } from "@jamlong/learn";
import {
  along,
  angles,
  distance,
  extent,
  type Floor,
  hit,
  pairs,
  toFloor,
  toScreen,
  type View,
  zoomAt,
} from "@jamlong/renderer";
import type { FloorScene } from "@jamlong/renderer/scene";
import type { Point } from "@jamlong/schema-types";
import {
  type CSSProperties,
  Fragment,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Compass } from "./Compass";
import {
  addLink,
  addNext,
  addObject,
  addTurn,
  changeLayout,
  changeLinkLayout,
  choose,
  chosen,
  goOut,
  openCopy,
  openProperty,
  removeTurn,
  rename,
  snap,
  toggleChosen,
} from "./commands";
import { DrawnGrips, DrawnLabels, ToolMessage } from "./Drawings";
import { dragTurn } from "./dragTurn";
import { addBetween, addPathPoint, placeDrawn } from "./drawing";
import { followMover } from "./follow";
import { HeatPanel } from "./Heatmap";
import { heatOn } from "./heat";
import { labelsFor, spotOf } from "./labels";
import { lessonHere, openTemplate, startLesson, templates } from "./lesson";
import { limitOf } from "./limits";
import { openDoc } from "./models";
import { SlidingMark } from "./motion";
import { DRAG_TYPE, ObjectTile } from "./ObjectsPanel";
import { matches, offers } from "./offers";
import { motionOnFloor, useLive } from "./scope";
import { edit, endStep, engine, get, prefer, set, useStudio } from "./store";
import { text } from "./strings";
import { fitAtOnce, lookFrom, showView, turnBy, zoom, zoomToFit } from "./view";

/** Follows the pointer until it is released. `start` says what moving does. */
export type Drag = {
  move: (at: Point, screen: Point) => void;
  end?: (at: Point, moved: boolean) => void;
};

const CLICK_PIXELS = 4;
const MOST_STARTS = 5;

export function FloorView() {
  const state = useStudio();
  const { doc, path, selected, also, view, linking, popup, preferences } =
    state;
  const { tool, heat } = state;
  const { dark } = preferences;
  const box = useRef<HTMLElement>(null);
  const scene = useRef<FloorScene>(null);
  /** Where the button of the mouse went down. */
  const down = useRef<Point>(null);
  const [ready, setReady] = useState(false);
  /** Counts how often the graphics had to start again. */
  const [starts, setStarts] = useState(0);
  const [pulling, setPulling] = useState<Floor["pulling"]>(null);
  /** What a drag with Shift takes in, on the screen. */
  const [area, setArea] = useState<[Point, Point] | null>(null);
  const { tiles } = preferences;
  const floor = useMemo(() => {
    const all = toFloorData(doc, selected, dark, pulling, also);
    if (!tiles) return all;
    return { ...all, blocks: all.blocks.map((it) => ({ ...it, look: null })) };
  }, [doc, selected, dark, pulling, also, tiles]);
  const { frame } = state;
  const heated = useMemo(
    () => heat && heatOn(heat, floor, frame, doc, path),
    [heat, floor, frame, doc, path],
  );

  useEffect(() => {
    if (tool?.is !== "path" || !tool.from) setPulling(null);
  }, [tool]);

  // Three.js loads on its own, so the panels show without waiting for it.
  useEffect(() => {
    let closed = false;
    import("@jamlong/renderer/scene").then(({ FloorScene }) => {
      if (closed || !box.current) return;
      const now = new FloorScene(
        () => {
          if (starts < MOST_STARTS) setStarts(starts + 1);
          else set({ notice: text.graphics });
        },
        (pace) => set({ pace }),
      );
      scene.current = now;
      box.current.prepend(now.canvas);
      setReady(true);
    });
    return () => {
      closed = true;
      scene.current?.close();
      scene.current = null;
      setReady(false);
    };
  }, [starts]);

  useEffect(() => {
    if (!ready) return;
    return engine.onMotion((motion) =>
      scene.current?.move(motionOnFloor(motion, path)),
    );
  }, [ready, path]);

  useEffect(() => {
    if (!ready) return;
    const mark = () => scene.current?.follow(get().about?.seen ?? null);
    mark();
    return useStudio.subscribe((now, before) => {
      if (now.about !== before.about) mark();
    });
  }, [ready]);

  useEffect(() => {
    const it = box.current;
    if (!it) return;
    let first = true;
    const measure = () => {
      const size = { width: it.clientWidth, height: it.clientHeight };
      const old = get().size;
      // Behind another tab it has no size, and comes back as it was left.
      if (size.width === 0) return;
      if (!first && size.width === old.width && size.height === old.height) {
        return;
      }
      set({ size });
      // The model stays in view when a panel opens or closes.
      const all = extent(toFloorData(get().doc, null, false, null));
      if (first || all.length > 0) fitAtOnce();
      first = false;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(it);
    // A model comes back with the view it had, if the floor has its size too.
    const stop = useStudio.subscribe((now, before) => {
      if (now.opened !== before.opened) requestAnimationFrame(measure);
    });
    // React listens to the wheel passively, so it could not stop the page.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015));
      showView(zoomAt(get().view, factor, localOf(event, it)));
    };
    it.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      stop();
      observer.disconnect();
      it.removeEventListener("wheel", onWheel);
    };
  }, []);

  useEffect(() => {
    if (ready && state.size.width > 0)
      scene.current?.show(floor, view, state.size);
  }, [ready, floor, view, state.size]);

  const gliding = limitOf(preferences.limits, "gliding");
  useEffect(() => {
    if (ready) scene.current?.glide(gliding);
  }, [ready, gliding]);

  const mostLabels = limitOf(preferences.limits, "labels");
  const nameOf = useMemo(() => {
    const known = new Map<string, string>();
    return (id: string) => {
      const name =
        known.get(id) ?? doc.model.blocks[id]?.name ?? tagOf(doc, id);
      known.set(id, name);
      return name;
    };
  }, [doc]);
  const labels = useMemo(() => {
    const ids = selected ? [selected, ...also] : also;
    return labelsFor(floor, view, state.size, mostLabels, ids, nameOf);
  }, [floor, view, state.size, mostLabels, selected, also, nameOf]);
  // One without its name shows it while the pointer is there.
  const [pointed, setPointed] = useState<string | null>(null);
  const named = [...labels.blocks];
  if (pointed && !labels.blocks.has(pointed)) named.push(pointed);

  useEffect(() => {
    if (ready) scene.current?.heat(heated?.spots ?? [], dark);
  }, [ready, heated, dark]);

  const local = (event: { clientX: number; clientY: number }) =>
    localOf(event, box.current);
  const under = (event: { clientX: number; clientY: number }) =>
    toFloor(get().view, local(event));

  /** Starts a drag that goes on outside the element it began on. */
  const follow = (event: PointerEvent, drag: Drag) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const began = { x: event.clientX, y: event.clientY };
    let moved = false;
    const onMove = (e: globalThis.PointerEvent) => {
      moved ||= distance(began, { x: e.clientX, y: e.clientY }) >= CLICK_PIXELS;
      if (moved) drag.move(under(e), local(e));
    };
    const onEnd = (e: globalThis.PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      drag.end?.(under(e), moved);
      endStep();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };

  /** Clicks with the link tool choose its two ends. */
  const pickEnd = (id: string | null) => {
    if (!linking) return false;
    if (id && id in doc.model.blocks) {
      if (linking.from) addLink(linking.from, id);
      else set({ linking: { from: id }, selected: id });
    }
    return true;
  };

  const moveObject = (id: string, event: PointerEvent) => {
    const from = under(event);
    const ids = chosen().includes(id) ? chosen() : [id];
    const { blocks } = get().doc.layout;
    const old = ids.flatMap((it) => {
      const place = blocks[it];
      return place && !place.locked ? [[it, place] as const] : [];
    });
    if (old.length === 0) return;
    follow(event, {
      move: (at) =>
        edit(({ layout }) => {
          for (const [it, { x, y }] of old) {
            const place = layout.blocks[it];
            if (!place) continue;
            place.x = snap(x + at.x - from.x);
            place.y = snap(y + at.y - from.y);
          }
        }, "move"),
    });
  };

  const moveDrawn = (id: string, event: PointerEvent) => {
    const from = under(event);
    const before = get().doc.layout.floor;
    if (!before) return;
    follow(event, {
      move: (to) =>
        placeDrawn(id, before, { x: to.x - from.x, y: to.y - from.y }),
    });
  };

  /** Selects an object, and keeps the others if it is one of them. */
  const pick = (id: string, event: PointerEvent) => {
    if (event.shiftKey) return toggleChosen(id);
    if (chosen().includes(id)) set({ popup: null, notice: "" });
    else set({ selected: id, popup: null, notice: "" });
    moveObject(id, event);
  };

  /** Selects what is in a rectangle on the screen. */
  const pickArea = (event: PointerEvent) => {
    const start = local(event);
    const between = (value: number, a: number, b: number) =>
      value >= Math.min(a, b) && value <= Math.max(a, b);
    let end = start;
    follow(event, {
      move: (_, to) => {
        end = to;
        setArea([start, to]);
      },
      end: (_, moved) => {
        setArea(null);
        if (!moved) return;
        const inside = floor.blocks.filter(({ place: p }) => {
          const middle = toScreen(get().view, {
            x: p.x + p.width / 2,
            y: p.y + p.length / 2,
          });
          return (
            between(middle.x, start.x, end.x) &&
            between(middle.y, start.y, end.y)
          );
        });
        choose(inside.map(({ id }) => id));
      },
    });
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const at = under(event);
    if (tool?.is === "path") return addPathPoint(at);
    if (tool) {
      const { is } = tool;
      const from = is === "area" ? { x: snap(at.x), y: snap(at.y) } : at;
      return follow(event, {
        move: (to, screen) => {
          if (is === "area") setArea([toScreen(view, from), screen]);
          else setPulling([from, to]);
        },
        end: (to, moved) => {
          setArea(null);
          setPulling(null);
          if (!moved) return;
          if (is === "scale") set({ tool: { is, line: [from, to] } });
          else addBetween(is, from, to);
        },
      });
    }
    const id = hit(floor, at, view.zoom);
    if (pickEnd(id)) return;
    const wasSelected = id !== null && id === selected;
    if (id && id in doc.model.blocks) return pick(id, event);
    if (!id && event.shiftKey) return pickArea(event);
    set({ selected: id, popup: null, notice: "" });
    if (id && floorItem(doc, id)) return moveDrawn(id, event);
    const isOwnWay = id && doc.layout.connections[id]?.line === "paths";
    if (id && wasSelected && !isOwnWay) {
      let index = -1;
      return follow(event, {
        move: (to) => {
          if (index < 0) index = addTurn(id, to, "turn");
          else moveTurn(id, index, to, "turn");
        },
      });
    }
    const { x, y } = get().view;
    const start = local(event);
    follow(event, {
      move: (_, to) =>
        showView({
          ...get().view,
          ...{ x: x + to.x - start.x, y: y + to.y - start.y },
        }),
    });
  };

  /** A drag with the right button turns the view, and a click opens the menu. */
  const turning = useRef<{ menu: (() => void) | null } | null>(null);
  const turnedAt = useRef(Number.NEGATIVE_INFINITY);
  const onTurn = (event: PointerEvent) => {
    if (event.button !== 1 && event.button !== 2) return;
    if ((event.target as Element).closest(".popup, .panel, input")) return;
    // Some systems ask for the menu when the button goes down, others when it goes up.
    turning.current = { menu: null };
    dragTurn(event, (moved) => {
      const { menu } = turning.current ?? {};
      turning.current = null;
      if (moved) turnedAt.current = performance.now();
      else menu?.();
    });
  };

  const openMenu: OpenMenu = (event, id) => {
    event.preventDefault();
    if (turning.current) {
      const { clientX, clientY } = event;
      const later = { clientX, clientY, preventDefault: () => {} };
      turning.current.menu ??= () => openMenu(later, id);
      return;
    }
    if (performance.now() - turnedAt.current < 300) return;
    const screen = { x: event.clientX, y: event.clientY };
    set({
      popup: { type: "context", id, screen, floor: under(event) },
      ...{ selected: id ?? selected, linking: null },
    });
  };

  const pullLink = (door: Door, event: PointerEvent) => {
    const { from, way } = door;
    const start = nodeOf(doc, from, "out", way);
    if (!start) return;
    follow(event, {
      move: (at) => setPulling([start, at]),
      end: (at, moved) => {
        setPulling(null);
        if (!moved) return set({ popup: { type: "next", from, way } });
        const to = hit(
          toFloorData(get().doc, null, false, null),
          at,
          view.zoom,
        );
        if (to && to in get().doc.model.blocks) {
          const ways = placeOf(get().doc, to)?.ways?.in ?? [];
          const near = ways.toSorted(
            (a, b) => distance(a.at, at) - distance(b.at, at),
          )[0];
          addLink(from, to, { fromWay: way, toWay: near?.id });
        } else set({ popup: { type: "quick", floor: at, from, way } });
      },
    });
  };

  return (
    <main
      ref={box}
      className="floor"
      aria-label={text.floor.label}
      onPointerDownCapture={onTurn}
      onMouseDown={(event) => {
        // The middle button would scroll the page.
        if (event.button === 1) event.preventDefault();
      }}
      onContextMenu={(event) => {
        if ((event.target as Element).closest(".popup, input")) return;
        openMenu(event, hit(floor, under(event), view.zoom));
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(DRAG_TYPE))
          event.preventDefault();
      }}
      onDrop={(event) => {
        const kind = event.dataTransfer.getData(DRAG_TYPE);
        if (kind) addObject(kind, under(event));
      }}
    >
      <div
        className="surface"
        role="presentation"
        data-testid="floor"
        style={{ cursor: linking || tool ? "crosshair" : "default" }}
        onPointerMove={(event) => {
          // The next piece of a path, until its end is chosen.
          const last = tool?.is === "path" && tool.from;
          const start = last && doc.layout.floor?.points?.[last];
          if (start) setPulling([start, under(event)]);
          setPointed(hit(floor, under(event), view.zoom));
        }}
        onPointerDown={(event) => {
          down.current = local(event);
          onPointerDown(event);
        }}
        onClick={(event) => {
          // Orders lie on objects, so a drag still moves the object.
          const at = local(event);
          const from = down.current;
          const isClick = from && distance(from, at) < CLICK_PIXELS;
          if (!isClick || event.shiftKey || linking || tool) return;
          const mover = scene.current?.entityAt(at);
          if (mover) followMover(mover);
        }}
        onDoubleClick={(event) => {
          if (tool) return;
          const at = under(event);
          const id = hit(floor, at, view.zoom);
          if (id) openObject(id);
          else set({ popup: { type: "quick", floor: at } });
        }}
      />
      <DrawnLabels
        move={(id, event) => {
          if (event.button !== 0) return;
          set({ selected: id, popup: null, notice: "" });
          moveDrawn(id, event);
        }}
        menu={openMenu}
      />
      {preferences.labels && (
        <>
          {floor.links
            .filter(({ id }) => labels.links.has(id))
            .map((link) => (
              <LinkTag
                key={link.id}
                {...{ link, floor }}
                onContextMenu={openMenu}
              />
            ))}
          {named.map((id) => (
            <NamePlate
              key={id}
              id={id}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                if (pickEnd(id)) return event.stopPropagation();
                pick(id, event);
              }}
              onContextMenu={openMenu}
            />
          ))}
        </>
      )}
      {area && <AreaBox area={area} />}
      <StickyNotes />
      {selected && also.length === 0 && !linking && (
        <Handles id={selected} follow={follow} openMenu={openMenu} />
      )}
      <AddButtons floor={floor} pull={pullLink} />
      {popup?.type === "next" && <NextMenu {...popup} />}
      {popup?.type === "quick" && <QuickAdd {...popup} />}
      {popup?.type === "rename" && <RenameField key={popup.id} id={popup.id} />}
      {floor.blocks.length === 0 && !popup && !lessonHere(state) && (
        <EmptyFloor />
      )}
      <PathBar />
      <MessageBar />
      <ViewControls />
      <ShownNote isCut={preferences.labels && labels.isCut} />
      {heat && <HeatPanel kind={heat} most={heated?.most ?? 0} />}
    </main>
  );
}

function localOf(
  event: { clientX: number; clientY: number },
  box: Element | null,
): Point {
  const { left = 0, top = 0 } = box?.getBoundingClientRect() ?? {};
  return { x: event.clientX - left, y: event.clientY - top };
}

/** Where a link starts: an object, and the door if it is a subsystem. */
interface Door {
  from: string;
  way?: string | undefined;
}

/** What a double click does. */
function openObject(id: string) {
  const settings = get().doc.model.blocks[id]?.settings;
  if (settings?.kind === "subsystem" && settings.of) openCopy(id);
  else openProperty(id);
}

function AreaBox({ area: [a, b] }: { area: [Point, Point] }) {
  const style = {
    ...{ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y) },
    ...{ width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) },
  };
  return <div className="area" style={style} />;
}

/** The subsystems around the open floor, and the way back. */
function PathBar() {
  const { root, path } = useStudio();
  if (path.length === 0) return null;
  const s = text.subsystem;
  const copies = allFloors(root)
    .flatMap((blocks) => Object.values(blocks))
    .filter(
      ({ settings }) =>
        settings.kind === "subsystem" && settings.of === path.at(-1)?.of,
    ).length;
  return (
    <nav className="panel path" aria-label={s.path}>
      <button type="button" className="button" onClick={() => goOut(0)}>
        {root.model.name}
      </button>
      {path.map(({ copy }, i) => {
        const name = viewOf(root, path.slice(0, i)).model.blocks[copy]?.name;
        const isOpen = i === path.length - 1;
        return (
          <Fragment key={copy}>
            <span aria-hidden="true">›</span>
            {isOpen ? (
              <strong aria-current="page">{name}</strong>
            ) : (
              <button
                type="button"
                className="button"
                onClick={() => goOut(i + 1)}
              >
                {name}
              </button>
            )}
          </Fragment>
        );
      })}
      <span className="mute">{s.copies(copies)}</span>
    </nav>
  );
}

export const at = ({ x, y }: Point): CSSProperties => ({ left: x, top: y });

function moveTurn(id: string, index: number, to: Point, step: string) {
  changeLinkLayout(
    id,
    (it) => {
      const turn = it.turns?.[index];
      if (turn) Object.assign(turn, { x: snap(to.x), y: snap(to.y) });
    },
    step,
  );
}

export type OpenMenu = (
  event: { clientX: number; clientY: number; preventDefault: () => void },
  id: string | null,
) => void;

/** The middle of the front edge, where the name goes. */
const plateAt = (doc: Doc, id: string): Point | null => {
  const p = placeOf(doc, id);
  return p && { x: p.x + p.width / 2, y: p.y + p.length };
};

let down: { doc: Doc; frame: Frame; ids: Set<string> } | null = null;

/** Each Downtime that goes on, and the object that it stops. */
function downIn(doc: Doc, frame: Frame): Set<string> {
  // Every name plate asks, so the answer is kept.
  if (down?.doc !== doc || down.frame !== frame) {
    const ids = new Set<string>();
    for (const [id, { settings }] of Object.entries(doc.model.blocks)) {
      if (settings.kind !== "downtime" || frame.blocks[id]?.level !== 1) {
        continue;
      }
      ids.add(id);
      if (settings.stops) ids.add(settings.stops);
    }
    down = { doc, frame, ids };
  }
  return down.ids;
}

function NamePlate(props: {
  id: string;
  onPointerDown: (event: PointerEvent) => void;
  onContextMenu: OpenMenu;
}) {
  const { id } = props;
  const { doc, selected, also, view } = useStudio();
  const frame = useLive();
  const isSelected = selected === id || also.includes(id);
  const block = doc.model.blocks[id];
  const front = plateAt(doc, id);
  if (!block || !front) return null;
  const live = frame.blocks[id];
  const pool = frame.pools[id];
  const { settings } = block;
  const isDown = downIn(doc, frame).has(id);
  const spec = specOf(settings.kind);
  const t = text.floor;
  const of = (count: number, key: string, now?: number | null) => {
    const limit = now ?? settingOf(settings, key);
    return limit == null ? `${count}` : `${count}/${limit}`;
  };
  const counts: [string, string, string][] = [];
  if (live) {
    const busy = live.working + live.blocked;
    for (const value of spec.live) {
      if (value === "waiting")
        counts.push(["--in", t.in, of(live.waiting, "maxWaiting")]);
      if (value === "working") {
        const service =
          settings.kind === "assemble" ||
          (settings.kind === "service" && !settings.pool);
        counts.push([
          "--ink",
          service ? t.work : t.stays,
          of(busy, service ? "workers" : "atOnce", live.capacity),
        ]);
      }
      if (value === "finished")
        counts.push(["--out", t.out, of(live.finished, "maxFinished")]);
      if (value === "inside")
        counts.push(["--ink", t.stays, of(pool?.used ?? 0, "most")]);
      if (value === "inUse")
        counts.push(["--ink", t.used, of(pool?.used ?? 0, "size", pool?.size)]);
      if (value === "timed")
        counts.push(["--ink", t.timed, showDuration(live.timed)]);
    }
    if (settings.kind === "sink")
      counts.push(["--ink", t.finished, `${live.passed}`]);
    else if (counts.length === 0 && spec.live.includes("passed"))
      counts.push(["--ink", t.passed, `${live.passed}`]);
  } else if (pool) {
    counts.push(["--ink", t.used, of(pool.used, "size", pool.size)]);
  }
  const limit = settingOf(settings, "maxWaiting");
  const isFull =
    live && typeof limit === "number" && limit > 0 && live.waiting >= limit;
  const problem = block.off
    ? t.off
    : isDown
      ? t.down
      : live?.blocked
        ? t.blocked
        : isFull
          ? t.full
          : "";
  const place = toScreen(view, front);
  return (
    <button
      type="button"
      className="plate"
      aria-pressed={isSelected}
      style={at({ x: place.x, y: place.y + 7 })}
      onPointerDown={props.onPointerDown}
      onClick={(event) => {
        // A mouse click was handled when the button went down.
        if (event.detail === 0) set({ selected: id });
      }}
      onDoubleClick={() => openObject(id)}
      onContextMenu={(event) => {
        event.stopPropagation();
        props.onContextMenu(event, id);
      }}
    >
      <strong>{block.name}</strong>
      {problem && <span className="problem">{problem}</span>}
      {counts.length > 0 && (
        <span className="counts">
          {counts.map(([color, name, value]) => (
            <span
              key={name}
              style={isSelected ? undefined : { color: `var(${color})` }}
            >
              {name} {value}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

/** What stands at a link: its name, its place at both ends, and its length. */
function tagOf(doc: Doc, id: string) {
  const { name } = doc.model.connections[id] ?? {};
  const { exit, entrance } = numbersOf(doc, id);
  const { value, unit } = linkLength(doc, id);
  const parts = [
    name,
    exit !== null && text.link.exit(exit),
    entrance !== null && text.link.entrance(entrance),
    `${Math.round(value * 10) / 10} ${unit}`,
  ];
  return parts.filter(Boolean).join(", ");
}

function LinkTag(props: {
  link: Floor["links"][number];
  floor: Floor;
  onContextMenu: OpenMenu;
}) {
  const { link, floor } = props;
  const { doc, selected, view, linking } = useStudio();
  const frame = useLive();
  const data = doc.model.connections[link.id];
  if (!data) return null;
  const place = toScreen(view, spotOf(floor, link));
  const moving = frame.links[link.id];
  const most = data.belt
    ? placesOn(doc, link.id)
    : data.movedBy
      ? null
      : data.maxMoving;
  const busy =
    most != null && moving !== undefined ? `, ${moving}/${most}` : "";
  return (
    <button
      type="button"
      className="tag"
      aria-pressed={selected === link.id}
      aria-label={`${text.link.type} ${titleOf(doc, link.id)}`}
      style={at({ x: place.x, y: place.y - 16 })}
      disabled={linking !== null}
      onClick={() => set({ selected: link.id, popup: null })}
      onDoubleClick={() => openProperty(link.id)}
      onContextMenu={(event) => {
        event.stopPropagation();
        props.onContextMenu(event, link.id);
      }}
    >
      {tagOf(doc, link.id)}
      {busy}
    </button>
  );
}

function StickyNotes() {
  const { doc, view } = useStudio();
  const isShown = ([, { showNotes }]: [string, { showNotes?: boolean }]) =>
    showNotes === true;
  const notes = [
    ...Object.entries(doc.layout.blocks)
      .filter(isShown)
      .map(([id, layout]) => {
        const p = placeOf(doc, id);
        return {
          ...{ id, shown: layout.showNotes, note: doc.model.blocks[id]?.notes },
          place: p && { x: p.x + p.width / 2, y: p.y },
        };
      }),
    ...Object.entries(doc.layout.connections)
      .filter(isShown)
      .map(([id, layout]) => {
        const link = toFloorData(doc, null, false, null).links.find(
          (l) => l.id === id,
        );
        return {
          ...{
            id,
            shown: layout.showNotes,
            note: doc.model.connections[id]?.notes,
          },
          place: link ? along(link.points, 0.5) : null,
        };
      }),
  ];
  return notes.map(({ id, shown, note, place }) => {
    if (!shown || !note || !place) return null;
    const p = toScreen(view, place);
    return (
      <div key={id} className="sticky" style={at({ x: p.x, y: p.y - 30 })}>
        {note}
      </div>
    );
  });
}

export function Grip(props: {
  place: Point;
  title: string;
  className?: string;
  cursor?: string;
  down: (event: PointerEvent) => void;
  twice?: () => void;
  menu: (event: MouseEvent) => void;
}) {
  const { view } = useStudio();
  return (
    // Details has the same values as fields, for the keyboard.
    <span
      role="presentation"
      className={`grip ${props.className ?? ""}`}
      title={props.title}
      style={{ ...at(toScreen(view, props.place)), cursor: props.cursor }}
      onPointerDown={props.down}
      onDoubleClick={props.twice}
      onContextMenu={props.menu}
    />
  );
}

/** The arrows that point the way that a corner moves on the screen. */
function resizeCursor(view: View, falls: boolean) {
  const { cos, sin, down } = angles(view);
  const y = falls ? 1 : -1;
  const at = Math.atan2((sin + y * cos) * down, cos - y * sin);
  const part = Math.round(at / (Math.PI / 4)) & 3;
  return ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][part];
}

/** What can be dragged on the selection: corners, nodes and turning points. */
function Handles(props: {
  id: string;
  follow: (event: PointerEvent, drag: Drag) => void;
  openMenu: OpenMenu;
}): ReactNode {
  const { id, follow } = props;
  const { doc, view } = useStudio();
  const menu = (event: MouseEvent) => {
    event.stopPropagation();
    props.openMenu(event, id);
  };
  const block = doc.model.blocks[id];
  const place = placeOf(doc, id);
  if (block && place) {
    const { footprint, hasIn, hasOut } = specOf(block.settings.kind);
    const locked = doc.layout.blocks[id]?.locked;
    const least = smallest(footprint);
    const corners = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ].map(([right = 0, front = 0]) => (
      <Grip
        key={`${right}${front}`}
        place={{
          x: place.x + right * place.width,
          y: place.y + front * place.length,
        }}
        title={text.floor.resize}
        cursor={resizeCursor(view, right === front)}
        menu={menu}
        down={(event) =>
          follow(event, {
            move: (to) =>
              changeLayout(
                id,
                (it) => {
                  // The opposite corner stays where it is.
                  const x = right ? place.x : place.x + place.width;
                  const y = front ? place.y : place.y + place.length;
                  it.width = Math.max(least.width, snap(Math.abs(to.x - x)));
                  it.length = Math.max(least.length, snap(Math.abs(to.y - y)));
                  it.x = right ? x : x - it.width;
                  it.y = front ? y : y - it.length;
                },
                "resize",
              ),
          })
        }
      />
    ));
    const node = (key: "inNode" | "outNode", name: string) => (
      <Grip
        key={key}
        place={place[key]}
        title={text.floor.moveNode(name)}
        menu={menu}
        twice={() => changeLayout(id, (it) => void delete it[key])}
        down={(event) =>
          follow(event, {
            move: (to) =>
              changeLayout(
                id,
                (it) => {
                  it[key] = {
                    x: snap(to.x - place.x),
                    y: snap(to.y - place.y),
                  };
                },
                "node",
              ),
          })
        }
      />
    );
    return [
      ...(locked ? [] : corners),
      // The doors of a subsystem have their places.
      hasIn && !place.ways && node("inNode", "IN"),
      hasOut && !place.ways && node("outNode", "OUT"),
    ];
  }
  if (floorItem(doc, id)) return <DrawnGrips {...{ id, follow, menu }} />;
  const link = toFloorData(doc, null, false, null).links.find(
    (l) => l.id === id,
  );
  if (!link || doc.layout.connections[id]?.line === "paths") return null;
  const { points, turns } = link;
  const stops = [points[0], ...turns, points.at(-1)] as Point[];
  const dots = turns.map((turn, i) => (
    <Grip
      key={`turn${i}`}
      place={turn}
      title={text.floor.moveTurn}
      menu={menu}
      twice={() => removeTurn(id, i)}
      down={(event) =>
        follow(event, { move: (to) => moveTurn(id, i, to, "turn") })
      }
    />
  ));
  const isPlain =
    (doc.layout.connections[id]?.line ?? "straight") === "straight";
  const rings = isPlain
    ? [...pairs(stops)].map(([a, b], i) =>
        distance(a, b) * view.zoom < 60 ? null : (
          <Grip
            key={`ring${i}`}
            className="pull"
            place={{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }}
            title={text.floor.pullTurn}
            menu={menu}
            down={(event) => {
              let index = -1;
              follow(event, {
                move: (to) => {
                  if (index < 0) index = addTurn(id, to, "turn");
                  else moveTurn(id, index, to, "turn");
                },
              });
            }}
          />
        ),
      )
    : [];
  return [...dots, ...rings];
}

export const smallest = (f: {
  incoming: number;
  model: number;
  outgoing: number;
  length: number;
}) => ({
  width: snap((f.incoming + f.model + f.outgoing) * 0.6),
  length: snap(f.length * 0.6),
});

/** A + at the selected object, and at each object without a way out. */
function AddButtons({
  floor,
  pull,
}: {
  floor: Floor;
  pull: (door: Door, event: PointerEvent) => void;
}) {
  const { doc, selected, view, linking, tool } = useStudio();
  const { connections } = doc.model;
  const linked = useMemo(
    () =>
      new Set(
        Object.values(connections).flatMap(({ from, fromWay }) => [
          from,
          `${from} ${fromWay}`,
        ]),
      ),
    [connections],
  );
  if (linking || tool) return null;
  return floor.blocks
    .flatMap(({ id, spec, place }): (Door & { id: string; node: Point })[] =>
      place.ways
        ? place.ways.out.map((it) => ({
            ...{ id, from: id, way: it.id, node: it.at },
          }))
        : spec.hasOut
          ? [{ id, from: id, node: place.outNode }]
          : [],
    )
    .filter(
      ({ id, way }) =>
        id === selected || !linked.has(way ? `${id} ${way}` : id),
    )
    .map(({ id, way, node }) => {
      const p = toScreen(view, node);
      const block = doc.model.blocks[id];
      const of = block?.settings.kind === "subsystem" && block.settings.of;
      const door = way && doc.model.subsystems?.[of || ""]?.blocks?.[way]?.name;
      const label = text.objects.addNext(
        [titleOf(doc, id), door].filter(Boolean).join(", "),
      );
      return (
        <button
          key={`${id} ${way ?? ""}`}
          type="button"
          className="add"
          data-tour="add-next"
          aria-label={label}
          title={text.objects.addNextTip}
          style={at({ x: p.x + 20, y: p.y - 18 })}
          onPointerDown={(event) => pull({ from: id, way }, event)}
          onClick={(event) => {
            // A mouse click was handled when the button was released.
            if (event.detail === 0)
              set({ popup: { type: "next", from: id, way } });
          }}
        >
          +
        </button>
      );
    });
}

function NextMenu({ from, way }: Door) {
  const { doc, view, size } = useStudio();
  const node = nodeOf(doc, from, "out", way);
  if (!node) return null;
  const p = toScreen(view, node);
  const isInside = get().path.length > 0;
  const kinds = ["service", "queue", "delay", isInside ? "wayOut" : "sink"];
  const next = specs.filter((spec) => kinds.includes(spec.kind));
  return (
    <div
      className="popup next"
      role="menu"
      aria-label={text.objects.next}
      style={at({
        x: Math.min(p.x + 38, size.width - 180),
        y: Math.min(p.y - 20, size.height - 170),
      })}
    >
      <p className="mute">{text.objects.next}</p>
      {next.map((spec, i) => (
        <button
          key={spec.kind}
          type="button"
          role="menuitem"
          className="button"
          // biome-ignore lint/a11y/noAutofocus: the menu opens because of a click on +.
          autoFocus={i === 0}
          onClick={() => addNext(from, spec.kind, way)}
        >
          {spec.name}
        </button>
      ))}
    </div>
  );
}

function QuickAdd({
  floor,
  from,
  way,
  into,
}: {
  floor: Point;
  from?: string;
  way?: string | undefined;
  into?: string;
}) {
  const { view, size, preferences } = useStudio();
  const [find, setFind] = useState("");
  const fits = offers().filter(
    ({ spec: s }) => (!into || (s.hasIn && s.hasOut)) && (!from || s.hasIn),
  );
  const found = find.trim() ? fits.filter((it) => matches(it, find)) : [];
  const recent = [...preferences.recent, "service", "queue", "delay"]
    .filter((kind, i, all) => all.indexOf(kind) === i)
    .flatMap((kind) => fits.find((it) => it.kind === kind) ?? [])
    .slice(0, 3);
  const shown = find.trim() ? found.slice(0, 6) : recent;
  const add = (kind: string) => addObject(kind, floor, { from, way, into });
  const p = toScreen(view, floor);
  return (
    <div
      className="popup quick"
      role="dialog"
      aria-label={text.objects.addOne}
      style={at({
        x: Math.max(6, Math.min(p.x - 20, size.width - 266)),
        y: Math.max(6, Math.min(p.y - 20, size.height - 200)),
      })}
    >
      <input
        type="search"
        className="field"
        // biome-ignore lint/a11y/noAutofocus: it opens to be typed in.
        autoFocus
        aria-label={text.objects.find}
        placeholder={text.objects.find}
        autoComplete="off"
        value={find}
        onChange={(event) => setFind(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && shown[0]) add(shown[0].kind);
        }}
      />
      <p className="mute">
        {find.trim() ? text.objects.matching : text.objects.lastUsed}
      </p>
      <div className="tiles">
        {shown.map((offer) => (
          <ObjectTile
            key={offer.kind}
            offer={offer}
            add={() => add(offer.kind)}
          />
        ))}
      </div>
      {shown.length === 0 && <p className="mute">{text.objects.none}</p>}
      <button
        type="button"
        className="button"
        onClick={() => {
          set({ popup: null });
          prefer({ panels: { ...get().preferences.panels, objects: true } });
          requestAnimationFrame(() =>
            document.getElementById("find-object")?.focus(),
          );
        }}
      >
        {text.objects.all}
      </button>
    </div>
  );
}

function RenameField({ id }: { id: string }) {
  const { doc, view } = useStudio();
  const [name, setName] = useState(titleOf(doc, id));
  const link = toFloorData(doc, null, false, null).links.find(
    (l) => l.id === id,
  );
  const floor = plateAt(doc, id) ?? (link && along(link.points, 0.5));
  // Escape closes the field, which also takes the focus away.
  const dropped = useRef(false);
  if (!floor) return null;
  const p = toScreen(view, floor);
  const keep = () => {
    if (!dropped.current && name !== titleOf(doc, id)) rename(id, name);
    dropped.current = true;
    set({ popup: null });
  };
  return (
    <input
      className="field rename"
      aria-label={text.floor.newName}
      style={at({ x: p.x, y: p.y + 6 })}
      // biome-ignore lint/a11y/noAutofocus: it opens to be typed in.
      autoFocus
      value={name}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setName(event.target.value)}
      onBlur={keep}
      onKeyDown={(event) => {
        if (event.key === "Escape") dropped.current = true;
        if (event.key === "Enter" || event.key === "Escape") keep();
        event.stopPropagation();
      }}
    />
  );
}

function EmptyFloor() {
  const t = text.floor;
  return (
    <section className="popup empty">
      <h2>{t.emptyTitle}</h2>
      <p className="mute">{t.emptyText}</p>
      <div>
        <button
          type="button"
          className="button main"
          onClick={() => addObject("source")}
        >
          {t.addSource}
        </button>
        <button
          type="button"
          className="button soft"
          onClick={() => openDoc(starterDoc())}
        >
          {t.openStarter}
        </button>
        <button
          type="button"
          className="button soft"
          onClick={() => lessons[0] && startLesson(lessons[0])}
        >
          {text.lesson.first}
        </button>
        {templates.map((name) => (
          <button
            key={name}
            type="button"
            className="button soft"
            onClick={() => openTemplate(name)}
          >
            {text.commands.template(text.templates[name])}
          </button>
        ))}
      </div>
    </section>
  );
}

/** What to do next, or the first problem with a way to solve it. */
/** Says so if not everything is on the floor. */
function ShownNote({ isCut }: { isCut: boolean }) {
  const { frame, pace, preferences } = useStudio();
  const t = text.limits;
  const { drawn } = frame;
  const isSlow = pace !== null && pace < limitOf(preferences.limits, "shown");
  const says = [
    drawn && t.drawn(drawn.shown, drawn.moving, drawn.stored),
    drawn && isSlow && t.slow,
  ].filter(Boolean);
  if (says.length === 0 && !isCut) return null;
  return (
    <div className="panel shown">
      {says.length > 0 && <span>{says.join(", ")}</span>}
      {isCut && <span>{t.zoomIn}</span>}
    </div>
  );
}

function MessageBar() {
  const { notice, linking, problems, frame, root: doc, path } = useStudio();
  const { tool, isSilent } = useStudio();
  if (isSilent) {
    return (
      <div
        className="panel message error"
        data-below={path.length > 0 || undefined}
        role="alert"
      >
        <span>{text.limits.silent}</span>
        <button
          type="button"
          className="button soft"
          onClick={() => engine.restart()}
        >
          {text.limits.restart}
        </button>
      </div>
    );
  }
  if (tool && !notice) return <ToolMessage tool={tool} />;
  if (notice || linking) {
    const say = notice || (linking?.from ? text.link.second : text.link.first);
    return (
      <div
        className="panel message"
        data-below={path.length > 0 || undefined}
        role="status"
      >
        <span>{say}</span>
        <button
          type="button"
          className="button soft"
          onClick={() => set({ notice: "", linking: null })}
        >
          {linking ? text.link.cancel : text.problems.dismiss}
        </button>
      </div>
    );
  }
  const empty = Object.keys(doc.model.blocks).length === 0;
  const all = [...problems, ...frame.problems].sort(
    (a, b) => Number(b.severity === "error") - Number(a.severity === "error"),
  );
  const [first] = all;
  if (!first || empty) return null;
  const t = text.problems;
  const { element: id } = first;
  const block = id ? doc.model.blocks[id] : undefined;
  const spec = block && specOf(block.settings.kind);
  const noWayOut =
    !first.setting &&
    spec?.hasOut &&
    !Object.values(doc.model.connections).some((link) => link.from === id);
  const noSource =
    !id &&
    !Object.values(doc.model.blocks).some((b) => b.settings.kind === "source");
  return (
    <div
      className={`panel message ${first.severity}`}
      data-below={path.length > 0 || undefined}
      role="status"
    >
      <strong>{first.severity === "error" ? t.title : t.advice}</strong>
      <span>{first.message}</span>
      {id && noWayOut && (
        <button
          type="button"
          className="button soft"
          onClick={() =>
            set({ selected: id, popup: { type: "next", from: id } })
          }
        >
          {t.addNext}
        </button>
      )}
      {noSource && (
        <button
          type="button"
          className="button soft"
          onClick={() => addObject("source")}
        >
          {text.floor.addSource}
        </button>
      )}
      {id && (
        <button
          type="button"
          className="button soft"
          onClick={() => openProperty(id, first.setting ?? "name")}
        >
          {t.show}
        </button>
      )}
      {all.length > 1 && <span className="mute">{t.more(all.length - 1)}</span>}
    </div>
  );
}

const icons = {
  left: "M4 3v4h4M4.4 7A5 5 0 1 1 4 11",
  right: "M12 3v4H8M11.6 7A5 5 0 1 0 12 11",
  out: "M3 8h10",
  in: "M3 8h10M8 3v10",
};

function ViewControls() {
  const { heat } = useStudio();
  const view = useStudio((state) => state.viewTo ?? state.view);
  const c = text.commands;
  const button = (label: string, d: string, run: () => void) => (
    <button
      type="button"
      className="button"
      aria-label={label}
      title={label}
      onClick={run}
    >
      <svg
        aria-hidden="true"
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      >
        <path d={d} />
      </svg>
    </button>
  );
  const camera = (label: string, plan: boolean) => (
    <button
      type="button"
      className="button"
      aria-pressed={view.plan === plan}
      onClick={() => lookFrom(plan)}
    >
      {label}
    </button>
  );
  return (
    <>
      <div className="panel view" style={{ top: 10 }}>
        <div className="switch" data-slide>
          {camera(c.threeD, false)}
          {camera(c.plan, true)}
          <SlidingMark at={`${view.plan}`} />
        </div>
        <button
          type="button"
          className="button"
          data-tour="heatmap"
          aria-pressed={heat !== null}
          onClick={() => set({ heat: heat ? null : "waiting" })}
        >
          {text.heat.title}
        </button>
      </div>
      <div className="view-corner">
        <Compass />
        <div className="panel view">
          {!view.plan && button(c.turnLeft, icons.left, () => turnBy(-15))}
          {!view.plan && button(c.turnRight, icons.right, () => turnBy(15))}
          {button(c.zoomOut, icons.out, () => zoom(0.8))}
          {button(c.zoomIn, icons.in, () => zoom(1.25))}
          <button
            type="button"
            className="button"
            title={c.fit}
            onClick={() => zoomToFit()}
          >
            {text.floor.fit}
          </button>
        </div>
      </div>
    </>
  );
}
