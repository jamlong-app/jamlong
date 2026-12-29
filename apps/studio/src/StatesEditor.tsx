// The states of a type of orders as a diagram, with a form beside it. Changes
// are in the model at once, as on the floor.

import {
  around,
  type Doc,
  inTree,
  periodOf,
  populationsOf,
  type States,
  showClock,
  stateColor,
} from "@jamlong/document";
import type { Arrow, EntityType, Point, State } from "@jamlong/schema-types";
import {
  BaseEdge,
  type Edge,
  type EdgeProps,
  Handle,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  type ReactFlowInstance,
  ViewportPortal,
} from "@xyflow/react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import "@xyflow/react/dist/base.css";
import { runActions } from "./actions";
import { openProperty } from "./commands";
import {
  CheckField,
  ChoiceField,
  ColorField,
  SettingRow,
  TextField,
  ValueSetting,
} from "./DetailsPanel";
import { hasStop, toggleStop } from "./follow";
import { looksAgain, startTest } from "./logic";
import { FormulaField, TestFields } from "./StepDetails";
import {
  arrowsOf,
  type Box,
  boxesOf,
  type DrawnArrow,
  groupAt,
  STATE,
  STEP,
} from "./stateChart";
import {
  addAround,
  addArrow,
  addState,
  changeArrow,
  changeState,
  groupsFor,
  isEmpty,
  isFirst,
  isGroup,
  makeFirst,
  moveArrow,
  type Picked,
  pick,
  placeStates,
  placesFor,
  putInside,
  removeArrow,
  removeState,
  sayArrow,
  shifted,
  startWhen,
  valuesFor,
  type WhenKind,
} from "./states";
import { endStep, get, set, useStudio } from "./store";
import { text } from "./strings";

const s = text.states;

type StateNode = Node<{
  name: string;
  color: string;
  isFirst: boolean;
  isWrong: boolean;
  /** Whether something runs when orders come in or leave. */
  steps: string;
}>;
type ArrowEdge = Edge<{ path: string; isWrong: boolean }>;

const nodeTypes = { state: memo(StateBox), stateGroup: memo(GroupBox) };
const edgeTypes = { arrow: memo(ArrowLine) };

/** With room for the start on the left, which is no part of a state. */
const WHOLE = { padding: "60px", maxZoom: 1 } as const;

const edgeId = ({ from, index }: Pick<DrawnArrow, "from" | "index">) =>
  `${from} ${index}`;

export default function StatesEditor(props: { of: string; picked: Picked }) {
  const { of, picked } = props;
  const root = useStudio((it) => it.root);
  const problems = useStudio((it) => it.problems);
  const dark = useStudio((it) => it.preferences.dark);
  const type = root.model.entityTypes?.[of] as EntityType;
  const states: States = type.states ?? {};
  const dialog = useRef<HTMLDialogElement>(null);
  const flow = useRef<ReactFlowInstance<StateNode, ArrowEdge>>(null);
  /** While somebody drags a state: where it is, and the groups before that. */
  const [drag, setDrag] = useState<{
    id: string;
    places: Record<string, Point>;
    held: Record<string, Box>;
  } | null>(null);

  // The diagram measures its place, so there has to be one.
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    setIsOpen(true);
  }, []);

  const saved = useMemo(() => placesFor(root, type), [root, type]);
  const places = drag?.places ?? saved;
  const boxes = useMemo(() => {
    const now = boxesOf(states, places);
    if (!drag) return now;
    // A group keeps its size until something is dropped, to drag out of it.
    const moves = (id: string) =>
      id === drag.id || around(states, id).includes(drag.id);
    const all = Object.entries(now).map(([id, box]) => {
      const stays = isGroup(states, id) && !moves(id);
      return [id, (stays && drag.held[id]) || box] as const;
    });
    return Object.fromEntries(all);
  }, [states, places, drag]);
  const own = drag && boxes[drag.id];
  const over =
    drag && own
      ? groupAt(
          states,
          drag.held,
          { x: own.x + own.width / 2, y: own.y + own.height / 2 },
          drag.id,
        )
      : null;

  const ours = problems.filter(
    ({ element, setting }) =>
      element && (element in states || (element === of && setting === "start")),
  );
  const wrong = ours.filter((it) => it.severity === "error");
  const isWrong = (id: string, arrow?: number) =>
    wrong.some(({ element, setting = "" }) => {
      const [, at] = /^arrows\.(\d+)/.exec(setting ?? "") ?? [];
      return element === id && at === (arrow === undefined ? at : `${arrow}`);
    });

  const nodes = Object.entries(states).map(([id, state]): StateNode => {
    const { x = 0, y = 0, width = 0, height = 0 } = boxes[id] ?? {};
    const isAround = isGroup(states, id);
    const { enter, leave } = state;
    const steps = [!isEmpty(enter) && s.enter, !isEmpty(leave) && s.leave];
    return {
      ...{ id, position: { x, y }, width, height },
      type: isAround ? "stateGroup" : "state",
      selected: picked.state === id && picked.arrow === undefined,
      zIndex: around(states, id).length + (isAround ? 0 : 100),
      ariaLabel: s.stateLabel(state.name),
      className: over === id ? "over" : "",
      // The floor inside a group belongs to the diagram.
      ...(isAround && {
        dragHandle: ".group-head",
        style: { pointerEvents: "none" },
      }),
      data: {
        ...{ name: state.name, color: stateColor(type, id) },
        ...{ isFirst: isFirst(type, id), isWrong: isWrong(id) },
        steps: steps.filter(Boolean).join(", "),
      },
    };
  });
  const drawn = useMemo(() => arrowsOf(states, boxes), [states, boxes]);
  const edges = drawn.map((it): ArrowEdge => {
    const name = (id: string) => states[id]?.name ?? "";
    return {
      ...{ id: edgeId(it), source: it.from, target: it.to, type: "arrow" },
      ...{ zIndex: 50, ariaLabel: s.arrowLabel(name(it.from), name(it.to)) },
      selected: picked.state === it.from && picked.arrow === it.index,
      data: { path: it.path, isWrong: isWrong(it.from, it.index) },
    };
  });

  const close = () => set({ popup: null });
  const title = s.title(type.name);
  const isNew = nodes.length === 0;

  return (
    <dialog
      ref={dialog}
      className="popup logic states"
      aria-label={title}
      onClose={close}
    >
      <header>
        <h2 className="cut">{title}</h2>
        <RunButtons />
        <button
          type="button"
          className="button"
          aria-label={text.logic.back}
          onClick={close}
        >
          ✕
        </button>
      </header>
      <div className="logic-body">
        <div className="diagram script">
          <svg width="0" height="0" aria-hidden="true">
            <defs>
              {["", " picked", " is-wrong"].map((kind) => (
                <marker
                  key={kind}
                  id={`state-tip${kind.trim() && `-${kind.trim()}`}`}
                  viewBox="0 0 8 8"
                  {...{ refX: 7, refY: 4, markerWidth: 8, markerHeight: 8 }}
                  orient="auto-start-reverse"
                >
                  <path className={`state-tip${kind}`} d="M0 0l8 4-8 4z" />
                </marker>
              ))}
            </defs>
          </svg>
          {isOpen && (
            <ReactFlow<StateNode, ArrowEdge>
              {...{ nodes, edges, nodeTypes, edgeTypes }}
              forceColorMode={dark ? "dark" : "light"}
              onInit={(it) => {
                flow.current = it;
              }}
              fitView
              fitViewOptions={WHOLE}
              minZoom={0.2}
              maxZoom={2}
              snapToGrid
              snapGrid={[STEP, STEP]}
              elevateNodesOnSelect={false}
              elevateEdgesOnSelect={false}
              selectionKeyCode={null}
              multiSelectionKeyCode={null}
              deleteKeyCode={["Delete", "Backspace"]}
              zoomOnDoubleClick={false}
              onNodesChange={(changes) => {
                for (const change of changes) {
                  if (change.type === "select" && change.selected) {
                    pick(of, { state: change.id });
                  }
                  if (change.type !== "position" || !change.position) continue;
                  const { id, position } = change;
                  const move = (from: Record<string, Point>) => {
                    const box = boxesOf(states, from)[id] ?? position;
                    const by = { x: position.x - box.x, y: position.y - box.y };
                    return shifted(states, from, id, by);
                  };
                  if (drag) {
                    setDrag((it) => it && { ...it, places: move(it.places) });
                  } else placeStates(move(saved), `states.${id}`);
                }
              }}
              onNodeDragStart={(_, { id }) => {
                const held = boxesOf(states, saved);
                setDrag({ id, places: saved, held });
              }}
              onNodeDragStop={(_, { id }) => {
                setDrag(null);
                if (!drag) return;
                if (over !== (around(states, id)[0] ?? null)) {
                  putInside(of, id, over, drag.places);
                } else if (drag.places !== saved) placeStates(drag.places);
                endStep();
              }}
              onEdgesChange={(changes) => {
                for (const change of changes) {
                  if (change.type !== "select" || !change.selected) continue;
                  const [state = "", arrow] = change.id.split(" ");
                  pick(of, { state, arrow: Number(arrow) });
                }
              }}
              onPaneClick={() => pick(of)}
              onPaneContextMenu={(event) => event.preventDefault()}
              onDoubleClick={(event) => {
                const isPane = (event.target as Element).matches(
                  ".react-flow__pane",
                );
                const at = flow.current?.screenToFlowPosition({
                  ...{ x: event.clientX, y: event.clientY },
                });
                if (isPane && at) addState(of, middle(at));
              }}
              isValidConnection={({ source, target }) => source !== target}
              onConnect={({ source, target }) => addArrow(of, source, target)}
              onConnectEnd={(_, { fromNode, toNode, to }) => {
                if (fromNode && !toNode && to) {
                  addState(of, middle(to), fromNode.id);
                }
              }}
              onBeforeDelete={async ({ nodes: [node], edges: [edge] }) => {
                // The model changes, and the diagram follows it.
                if (node) removeState(of, node.id);
                else if (edge) {
                  const [from = "", index] = edge.id.split(" ");
                  removeArrow(of, from, Number(index));
                }
                return false;
              }}
            >
              <ViewportPortal>
                {drawn.map((it) => {
                  const arrow = states[it.from]?.arrows?.[it.index];
                  const isPicked =
                    picked.state === it.from && picked.arrow === it.index;
                  return (
                    arrow && (
                      <button
                        key={edgeId(it)}
                        type="button"
                        className="arrow-words nodrag nopan"
                        // The arrow itself has the focus for the keyboard.
                        tabIndex={-1}
                        aria-pressed={isPicked}
                        style={{ left: it.at.x, top: it.at.y }}
                        onClick={() =>
                          pick(of, { state: it.from, arrow: it.index })
                        }
                      >
                        {sayArrow(arrow, root)}
                        <Taken id={it.from} index={it.index} />
                      </button>
                    )
                  );
                })}
                {Object.entries(boxes).map(([id, box]) => (
                  <Now key={id} {...{ id, box }} />
                ))}
                <Followed {...{ boxes }} />
              </ViewportPortal>
            </ReactFlow>
          )}
          {isNew && (
            <div className="states-start">
              <p>{s.about}</p>
              <button
                type="button"
                className="button main"
                onClick={() => addState(of, { x: 0, y: 0 })}
              >
                {s.addFirst}
              </button>
            </div>
          )}
        </div>
        <aside className="logic-side" aria-label={text.panels.details}>
          <Side {...{ of, type, picked, doc: root }} />
        </aside>
      </div>
      <footer>
        {ours.length > 0 && (
          <ul>
            {ours.map((p) => (
              <li key={`${p.element} ${p.setting} ${p.message}`}>
                <button
                  type="button"
                  className="line"
                  onClick={() =>
                    p.element &&
                    openProperty(p.element, p.setting ?? "name", p.line ?? 1)
                  }
                >
                  <strong className={p.severity}>
                    {states[p.element ?? ""]?.name ?? type.name}
                  </strong>
                  <span>{p.message}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="logic-buttons">
          <button
            type="button"
            className="button soft"
            onClick={() => addState(of)}
          >
            {s.add}
          </button>
          <button
            type="button"
            className="button"
            disabled={isNew}
            onClick={() => flow.current?.fitView(WHOLE)}
          >
            {s.showAll}
          </button>
          <p className="grow mute">{!isNew && s.how}</p>
          <button type="button" className="button main" onClick={close}>
            {s.done}
          </button>
        </div>
      </footer>
    </dialog>
  );
}

/** The corner of a new state whose middle is here. */
const middle = ({ x, y }: Point) => ({
  x: x - STATE.width / 2,
  y: y - STATE.height / 2,
});

/* The diagram */

/** Arrows begin at the first one and may end at the whole state. */
const handles = (
  <>
    <Handle type="source" position={Position.Right} title={s.drag} />
    <Handle
      type="target"
      className="cover"
      position={Position.Top}
      isConnectableStart={false}
    />
  </>
);

const Name = ({ data }: { data: StateNode["data"] }) => (
  <>
    <span className="swatch" style={{ background: data.color }} />
    <span className="grow">
      <strong className="cut">{data.name || "?"}</strong>
      {data.steps && <span className="mute cut">{data.steps}</span>}
    </span>
    {data.isWrong && (
      <strong className="error" role="img" aria-label={s.wrong}>
        !
      </strong>
    )}
  </>
);

function StateBox({ data }: NodeProps<StateNode>) {
  return (
    <div className="state-box">
      {data.isFirst && <Start />}
      <Name data={data} />
      {handles}
    </div>
  );
}

function GroupBox({ data }: NodeProps<StateNode>) {
  return (
    <div className="state-group" style={{ borderColor: data.color }}>
      {data.isFirst && <Start />}
      <div className="group-head">
        <Name data={data} />
      </div>
      {handles}
    </div>
  );
}

/** A dot with an arrow, where orders begin. */
const Start = () => (
  <svg className="state-start" viewBox="0 0 30 12" role="img">
    <title>{s.begins}</title>
    <path className="wire" d="M8 6h16" />
    <circle className="tip-of-wire" cx="5" cy="6" r="4.5" />
    <path className="tip-of-wire" d="M22 2l8 4-8 4z" />
  </svg>
);

function ArrowLine({ data, selected }: EdgeProps<ArrowEdge>) {
  const kind = data?.isWrong ? "is-wrong" : selected ? "picked" : "";
  return (
    <BaseEdge
      path={data?.path ?? ""}
      className={`state-arrow ${kind}`}
      markerEnd={`url(#state-tip${kind && `-${kind}`})`}
      interactionWidth={16}
    />
  );
}

/* What the run does, drawn over the diagram. */

function Now({ id, box }: { id: string; box: Box }) {
  const now = useStudio(({ frame }) => frame.states?.[id]?.now);
  if (now === undefined) return null;
  return (
    <span
      className="state-now code"
      data-testid={`now-${id}`}
      style={{ left: box.x + box.width, top: box.y }}
    >
      {now}
    </span>
  );
}

function Taken({ id, index }: { id: string; index: number }) {
  const n = useStudio(({ frame }) => frame.states?.[id]?.taken[index]);
  return n === undefined ? null : <span className="code">{s.times(n)}</span>;
}

/** The state of the order that somebody follows. */
function Followed({ boxes }: { boxes: Record<string, Box> }) {
  const state = useStudio(({ about }) => about?.state);
  const box = state ? boxes[state] : undefined;
  if (!box) return null;
  const { x, y, width, height } = box;
  return (
    <span
      className="state-followed"
      style={{ left: x, top: y, width, height }}
    />
  );
}

function RunButtons() {
  const status = useStudio(({ frame }) => frame.status);
  const time = useStudio(({ frame }) => frame.time);
  const { run, pause, fastForward } = runActions();
  const { start } = periodOf(get().root.model.run);
  const main = status === "running" ? pause : run;
  return (
    <>
      <span className="code mute">{showClock(start + time)}</span>
      {[main, fastForward].map((it) => (
        <button
          key={it.label}
          type="button"
          className="button soft"
          disabled={it.disabled}
          onClick={it.run}
        >
          {it.label}
        </button>
      ))}
    </>
  );
}

/* The form */

interface SideProps {
  of: string;
  type: EntityType;
  doc: Doc;
}

function Side({ picked, ...rest }: SideProps & { picked: Picked }) {
  const { of, type } = rest;
  const { state: id = "", arrow: index = -1 } = picked;
  const states = type.states ?? {};
  const state = states[id];
  const arrow = state?.arrows?.[index];
  if (state && arrow) {
    const key = `${id} ${index}`;
    return <ArrowForm key={key} {...{ ...rest, id, state, arrow, index }} />;
  }
  if (state) return <StateForm key={id} {...{ ...rest, id, state }} />;
  return (
    <>
      {Object.keys(states).length > 0 && <p>{s.about}</p>}
      <p className="mute">
        {populationsOf(rest.doc.model, of).length > 0
          ? s.aboutAgents
          : s.aboutOrders}
      </p>
      {Object.keys(states).length > 0 && (
        <section aria-label={s.section}>
          <h3>{s.section}</h3>
          {inTree(states).map(([it, depth]) => (
            <button
              key={it}
              type="button"
              className="word"
              style={{ paddingLeft: 6 + depth * 14 }}
              onClick={() => pick(of, { state: it })}
            >
              <span>
                <span
                  className="swatch"
                  style={{ background: stateColor(type, it) }}
                />{" "}
                {states[it]?.name}
              </span>
            </button>
          ))}
        </section>
      )}
    </>
  );
}

const Wrong = (props: { id: string; settings: string[] }) => {
  const problems = useStudio((it) => it.problems);
  return problems
    .filter(
      ({ element, setting, severity }) =>
        severity === "error" &&
        element === props.id &&
        props.settings.includes(setting ?? ""),
    )
    .map(({ message }) => (
      <p key={message} className="wrong" role="alert">
        {message}
      </p>
    ));
};

/** The way to the steps that run at one moment. */
function StepsRow(props: {
  of: string;
  id: string;
  setting: string;
  label: string;
  logic: State["enter"];
}) {
  const { of, id, setting, label, logic } = props;
  const l = text.logic;
  const say = isEmpty(logic)
    ? s.addSteps
    : logic && "steps" in logic
      ? s.steps(logic.steps.length)
      : l.isScript;
  return (
    <>
      <div className="row">
        <span className="label">{label}</span>
        <button
          type="button"
          className="button soft"
          aria-label={`${label}: ${say}`}
          onClick={() => set({ popup: { type: "part", of, id, setting } })}
        >
          {say}
        </button>
      </div>
      <Wrong {...{ id }} settings={[setting]} />
    </>
  );
}

function StateForm(props: SideProps & { id: string; state: State }) {
  const { of, type, id, state, doc } = props;
  const stops = useStudio((it) => it.stops);
  const states = type.states ?? {};
  const [outer] = around(states, id);
  const name = (it: string) => states[it]?.name ?? "";
  const { color: _, ...plain } = state;
  const standard = stateColor(
    { ...type, states: { ...states, [id]: plain } },
    id,
  );
  const stop = { element: id, kinds: ["changes" as const] };
  const { arrows = [] } = state;
  return (
    <>
      <h3>{isGroup(states, id) ? s.group : s.state}</h3>
      <TextField
        label={text.details.name}
        field={`${id}-name`}
        value={state.name}
        change={(typed) => {
          const next = typed.trim();
          const isTaken = Object.entries(states).some(
            ([it, other]) => it !== id && other.name === next,
          );
          if (isTaken) return s.sameName;
          if (!next) return s.needsName;
          changeState(
            ...([of, id] as const),
            (it) => {
              it.name = next;
            },
            "name",
          );
          return null;
        }}
      />
      <Wrong {...{ id }} settings={["name"]} />
      <ColorField
        value={state.color ?? null}
        standard={standard}
        change={(color) =>
          changeState(
            ...([of, id] as const),
            (it) => {
              if (color) it.color = color;
              else delete it.color;
            },
            "color",
          )
        }
      />
      <ChoiceField
        label={s.inside}
        field={`${id}-inside`}
        value={outer ?? ""}
        options={[
          ["", s.nothing],
          ...groupsFor(states, id).map((it): [string, string] => [
            ...([it, name(it)] as const),
          ]),
        ]}
        change={(to) => putInside(of, id, to || null)}
      />
      <Wrong {...{ id }} settings={["inside", "start"]} />
      {isFirst(type, id) ? (
        <p className="mute">{outer ? s.firstIn(name(outer)) : s.first1}</p>
      ) : (
        <button
          type="button"
          className="button soft"
          onClick={() => makeFirst(of, id)}
        >
          {outer ? s.makeFirstIn(name(outer)) : s.makeFirst}
        </button>
      )}
      <section aria-label={s.steps0}>
        <h3>{s.steps0}</h3>
        <StepsRow
          {...{ of, id, setting: "enter", label: s.enter }}
          logic={state.enter}
        />
        <StepsRow
          {...{ of, id, setting: "leave", label: s.leave }}
          logic={state.leave}
        />
      </section>
      <section aria-label={s.arrows}>
        <h3>{s.arrows}</h3>
        {arrows.map((arrow, i) => (
          <button
            key={i}
            type="button"
            className="word"
            onClick={() => pick(of, { state: id, arrow: i })}
          >
            <span>→ {name(arrow.to) || "?"}</span>
            <span className="mute">{sayArrow(arrow, doc)}</span>
          </button>
        ))}
        <ChoiceField
          label={s.addArrow}
          value=""
          options={[
            ["", text.details.choose],
            ...Object.keys(states).map((it): [string, string] => [
              ...([it, it === id ? s.itself : name(it)] as const),
            ]),
          ]}
          change={(to) => to && addArrow(of, id, to)}
        />
      </section>
      {!isGroup(states, id) && (
        <label className="check">
          <input
            type="checkbox"
            checked={hasStop(stops, stop)}
            onChange={() => toggleStop(stop)}
          />
          {s.stopHere}
        </label>
      )}
      <SettingRow label={text.details.notes}>
        {(field, tip) => (
          <textarea
            id={field}
            className="field"
            rows={2}
            value={state.notes ?? ""}
            onChange={({ target }) =>
              changeState(
                ...([of, id] as const),
                (it) => {
                  if (target.value) it.notes = target.value;
                  else delete it.notes;
                },
                "notes",
              )
            }
            {...tip}
          />
        )}
      </SettingRow>
      <div className="step-buttons">
        <button
          type="button"
          className="button soft"
          onClick={() => addAround(of, id)}
        >
          {s.addAround}
        </button>
        <button
          type="button"
          className="button soft"
          onClick={() => removeState(of, id)}
        >
          {s.remove}
        </button>
      </div>
    </>
  );
}

function ArrowForm(
  props: SideProps & { id: string; state: State; arrow: Arrow; index: number },
) {
  const { of, type, id, state, arrow, index, doc } = props;
  const states = type.states ?? {};
  const { when, test } = arrow;
  const at = `arrows.${index}`;
  const change = (recipe: (it: Arrow) => void, step?: string) =>
    changeArrow(of, id, index, recipe, step);
  const setWhen = (next: Arrow["when"], step?: string) =>
    change((it) => {
      it.when = next;
    }, step);
  const isLasting = when.kind === "test";
  const values = valuesFor(doc, of, isLasting);
  const populations = populationsOf(doc.model, of);
  const whens = Object.entries(s.whens).filter(
    ([kind]) =>
      kind !== "arrives" || populations.length > 0 || when.kind === kind,
  );
  const [first] = values;
  const condition = (it: string) =>
    change((arrow) => {
      arrow.test = it;
    }, "test");
  const count = state.arrows?.length ?? 0;
  return (
    <>
      <h3>{s.arrow}</h3>
      <p className="mute">{s.from(state.name)}</p>
      <ChoiceField
        label={s.to}
        field={`${id}-${at}.to`}
        value={arrow.to}
        options={Object.entries(states).map(([it, { name }]) => [it, name])}
        change={(to) =>
          change((it) => {
            it.to = to;
            if (to !== id) delete it.stay;
          })
        }
      />
      {arrow.to === id && (
        <CheckField
          label={s.stay}
          value={arrow.stay ?? false}
          change={(on) =>
            change((it) => {
              if (on) it.stay = true;
              else delete it.stay;
            })
          }
        />
      )}
      <Wrong {...{ id }} settings={[`${at}.to`]} />
      <ChoiceField
        label={s.when}
        field={`${id}-${at}.when`}
        value={when.kind}
        options={whens}
        change={(kind) =>
          change((it) => {
            it.when = startWhen(kind as WhenKind);
            if (kind === "test" && !it.test && first) {
              it.test = startTest(first, doc);
            }
          })
        }
      />
      {when.kind === "after" && (
        <ValueSetting
          label={s.time}
          help=""
          field={`${id}-${at}.time`}
          dimension="time"
          asksOrder
          value={when.time}
          usual={null}
          doc={doc}
          change={(time) => time && setWhen({ kind: "after", time }, "time")}
        />
      )}
      {when.kind === "chance" && (
        <>
          <FormulaField
            label={s.perHour}
            value={when.hourly}
            change={(hourly) => setWhen({ kind: "chance", hourly }, "hourly")}
          />
          <p className="mute">{s.perHourAbout}</p>
        </>
      )}
      {when.kind === "message" && (
        <>
          <TextField
            label={text.logic.message}
            value={when.text}
            change={(typed) => {
              setWhen({ kind: "message", text: typed.trim() }, "message");
              return null;
            }}
          />
          <p className="mute">{s.messageAbout(text.logic.kinds.message)}</p>
        </>
      )}
      <Wrong {...{ id }} settings={[`${at}.when`]} />
      {!isLasting && (
        <CheckField
          label={s.only}
          value={test != null}
          change={(on) =>
            change((it) => {
              if (on && first) it.test = startTest(first, doc);
              else delete it.test;
            })
          }
        />
      )}
      {test != null && (
        <TestFields
          {...{ doc, values, test }}
          noChance={isLasting && !looksAgain(populations)}
          change={condition}
        />
      )}
      <Wrong {...{ id }} settings={[`${at}.test`]} />
      {isGroup(states, arrow.to) && (
        <CheckField
          label={s.back}
          value={arrow.back ?? false}
          change={(on) =>
            change((it) => {
              if (on) it.back = true;
              else delete it.back;
            })
          }
        />
      )}
      <StepsRow
        {...{ of, id, setting: `${at}.steps`, label: s.onWay }}
        logic={arrow.steps}
      />
      {count > 1 && <p className="mute">{s.sooner}</p>}
      <div className="step-buttons">
        {count > 1 &&
          ([-1, 1] as const).map((by) => (
            <button
              key={by}
              type="button"
              className="button soft"
              disabled={by < 0 ? index === 0 : index === count - 1}
              onClick={() => moveArrow(of, id, index, by)}
            >
              {by < 0 ? text.logic.up : text.logic.down}
            </button>
          ))}
        <button
          type="button"
          className="button soft"
          onClick={() => removeArrow(of, id, index)}
        >
          {s.removeArrow}
        </button>
      </div>
      <button
        type="button"
        className="button"
        onClick={() => pick(of, { state: id })}
      >
        {s.backTo(state.name)}
      </button>
    </>
  );
}
