import {
  allFloors,
  allStates,
  allSteps,
  BELT_SPEED,
  BELT_WIDTH,
  contains,
  DEFAULT_HEIGHT,
  type Doc,
  dimensionOf,
  examples,
  floorItem,
  inTree,
  isShown,
  linkLength,
  linksAt,
  nodeOf,
  numbersOf,
  parseClock,
  parseCount,
  parseMetres,
  parsePercent,
  parseQuantity,
  placeOf,
  placesOn,
  populationsOf,
  round,
  STANDARD_ROOM,
  STANDARD_SPEED,
  settingOf,
  showClock,
  showDuration,
  shownOf,
  showQuantity,
  signature,
  specOf,
  standardUnits,
  stateName,
  stepsOf,
  timesFrom,
  titleOf,
  usualOf,
  waysOf,
} from "@jamlong/document";
import type { Frame } from "@jamlong/engine-host";
import { groupColors, standardWidth } from "@jamlong/renderer";
import type {
  Block,
  BlockSpec,
  Connection,
  Dimension,
  EntityType,
  Line,
  Quantity,
  ScheduleTime,
  SettingSpec,
  Settings,
  ValueSource,
  WhenBlocked,
} from "@jamlong/schema-types";
import { type ReactNode, useId, useState } from "react";
import {
  addAttribute,
  addFleetFor,
  addTurn,
  addType,
  changeCopy,
  changeLayout,
  changeLinkLayout,
  changeMeasure,
  duplicate,
  fleetsOf,
  fromAttribute,
  moveBy,
  moveOnBelt,
  newFunction,
  oneOf,
  remove,
  removeFromAll,
  removeFunction,
  removeSubsystem,
  removeTurn,
  renumber,
  setTyped,
  toggleShown,
  usesOf,
} from "./commands";
import { DrawnDetails, PlanSection } from "./Drawings";
import { smallest } from "./FloorView";
import { pickTable } from "./files";
import { hasStop, kindsFor, sayStop, stopAt, toggleStop } from "./follow";
import { LookFields } from "./LookFields";
import { Arrow, arrows, CollapseButton, SideButton } from "./ObjectsPanel";
import { OrderPanel } from "./OrderPanel";
import { useLive } from "./scope";
import { edit, editAll, endStep, set, toggleFold, useStudio } from "./store";
import { text } from "./strings";

const t = text.details;

export function DetailsPanel() {
  const { doc, path, selected, preferences, followed } = useStudio();
  const open = path.at(-1)?.of;
  const name = text.panels.details;
  if (!preferences.panels.details) return <SideButton panel="details" />;
  if (followed !== null) return <OrderPanel number={followed} />;
  const block = selected ? doc.model.blocks[selected] : undefined;
  const link = selected ? doc.model.connections[selected] : undefined;
  const drawn = floorItem(doc, selected);
  const type = block
    ? specOf(block.settings.kind).name
    : link
      ? text.link.type
      : drawn
        ? text.drawing.types[drawn.is]
        : "";
  const d = {
    copy: "M5 5h8v8H5zM11 5V3H3v8h2",
    remove: "M3 4.5h10M6 4V2.5h4V4M4.5 4.5l.7 9h5.6l.7-9",
  };
  const button = (label: string, path: string, run: () => void) => (
    <button
      type="button"
      className="button"
      aria-label={label}
      title={label}
      onClick={run}
    >
      <svg
        aria-hidden="true"
        width="15"
        height="15"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path d={path} />
      </svg>
    </button>
  );
  return (
    <aside className="panel details" aria-label={name}>
      <div className="panel-head">
        <h2>
          <span className="cut">
            {selected ? titleOf(doc, selected) : name}
          </span>
          <span className="mute">{type}</span>
        </h2>
        {block && button(text.commands.duplicate, d.copy, duplicate)}
        {selected && button(text.commands.delete, d.remove, () => remove())}
        <CollapseButton panel="details" d={arrows.right} />
      </div>
      {!selected && open && (
        <>
          <div className="rows">
            <SubsystemName
              of={open}
              name={doc.model.subsystems?.[open]?.name ?? ""}
            />
          </div>
          <ShownSettings of={open} />
        </>
      )}
      {!selected && !open && (
        <div className="rows">
          <TextField
            label={t.model}
            value={doc.model.name}
            change={(value) => {
              const name = value.trim();
              if (name) {
                edit(({ model }) => {
                  model.name = name;
                }, "model.name");
              }
              return null;
            }}
          />
          <p className="mute">{t.nothing}</p>
        </div>
      )}
      {!selected && !open && <StopList />}
      {!selected && !open && <SubsystemList />}
      {!selected && !open && <OrderDetails doc={doc} />}
      {!selected && !open && <FunctionList />}
      {selected && <LiveFacts id={selected} />}
      {selected && drawn && <DrawnDetails key={selected} id={selected} />}
      {!selected && <PlanSection />}
      {selected && block && (
        <ObjectDetails key={selected} id={selected} doc={doc} />
      )}
      {selected && link && (
        <LinkDetails key={selected} id={selected} doc={doc} />
      )}
    </aside>
  );
}

/** How many agents there are, and how many in each state. */
function agentsIn(doc: Doc, id: string, frame: Frame): [string, string][] {
  const settings = doc.model.blocks[id]?.settings;
  const of = settings?.kind === "population" ? settings.entityType : null;
  const f = text.facts;
  const { working = 0, passed = 0 } = frame.blocks[id] ?? {};
  // Counts are of all agents of a type, wherever they live.
  const isOnly = of != null && populationsOf(doc.model, of).length === 1;
  const states = doc.model.entityTypes?.[of ?? ""]?.states ?? {};
  return [
    [f.agents, `${working}`],
    ...(passed > 0 ? [[f.gone, `${passed}`] as [string, string]] : []),
    ...(isOnly ? inTree(states) : []).map(([it]): [string, string] => [
      ...([states[it]?.name ?? "", `${frame.states?.[it]?.now ?? 0}`] as const),
    ]),
  ];
}

/** The numbers of the selection at this moment. */
function LiveFacts({ id }: { id: string }) {
  const { doc } = useStudio();
  const frame = useLive();
  const f = text.facts;
  const live = frame.blocks[id];
  const pool = frame.pools[id];
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  const list: [string, string][] = [];
  if (pool && !live) {
    list.push([f.inUse, `${pool.used}/${pool.size}`]);
    list.push([f.average, percent(pool.share)]);
  } else if (live) {
    const kind = doc.model.blocks[id]?.settings.kind;
    const { busyShare, blockedShare, waitingTime, timed } = live;
    if (pool && (kind === "fleet" || kind === "storage")) {
      list.push([f.inUse, `${pool.used}/${pool.size}`]);
    }
    if (pool) list.push([f.average, percent(pool.share)]);
    if (timed !== null) list.push([f.timed, showDuration(timed)]);
    if (busyShare !== null) list.push([f.busy, percent(busyShare)]);
    if (blockedShare !== null) list.push([f.blocked, percent(blockedShare)]);
    if (kind === "population") list.push(...agentsIn(doc, id, frame));
    else if (kind === "schedule") list.push([f.now, `${live.level}`]);
    else if (kind === "downtime")
      list.push([f.now, live.level ? f.down : f.up]);
    else if (kind === "source") list.push([f.created, `${live.passed}`]);
    else if (kind === "sink") list.push([f.finished, `${live.passed}`]);
    else if (kind === "fleet") {
      list.push([f.wait, showDuration(waitingTime)]);
      list.push([f.delivered, `${live.passed}`]);
    } else if (kind === "storage") {
      if (waitingTime !== null) list.push([f.wait, showDuration(waitingTime)]);
      list.push([f.takenOut, `${live.passed}`]);
    } else {
      if (kind !== "subsystem") {
        list.push([f.waitIn, showDuration(waitingTime)]);
      }
      list.push([f.passed, `${live.passed}`]);
      if (live.gaveUp > 0) list.push([f.gaveUp, `${live.gaveUp}`]);
    }
  } else if (id in frame.links) list.push([f.now, `${frame.links[id]}`]);
  if (list.length === 0) return null;
  return (
    <dl className="facts" aria-label={f.label}>
      {list.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Where runs stop, to take those away that are not needed any more. */
function StopList() {
  const { stops } = useStudio();
  if (stops.length === 0) return null;
  return (
    <Section name={text.follow.stops}>
      {stops.map((stop) => {
        const say = sayStop(stop);
        return (
          <div className="row" key={say}>
            <span className="label grow">{say}</span>
            <button
              type="button"
              className="button"
              aria-label={text.follow.removeStop(say)}
              title={text.follow.removeStop(say)}
              onClick={() => toggleStop(stop)}
            >
              ×
            </button>
          </div>
        );
      })}
    </Section>
  );
}

export function Section(props: {
  name: string;
  color?: string;
  children: ReactNode;
}) {
  const { folded } = useStudio((s) => s.preferences);
  const key = `section.${props.name}`;
  const open = !folded.includes(key);
  return (
    <section aria-label={props.name}>
      <button
        type="button"
        className="section"
        aria-expanded={open}
        onClick={() => toggleFold(key)}
      >
        <span
          className="swatch"
          style={{ background: props.color ?? "var(--line)" }}
        />
        <strong className="grow">{props.name}</strong>
        <Arrow d={open ? arrows.up : arrows.down} />
      </button>
      {open && <div className="rows">{props.children}</div>}
    </section>
  );
}

interface RowProps {
  label: string;
  help?: string | undefined;
  /** Its standard value in words, if the value differs from it. */
  standard?: string | undefined;
  wrong?: string | null;
  children: (
    id: string,
    tip: { onFocus: () => void; onBlur: () => void },
  ) => ReactNode;
  /** Name for links from messages to this field. */
  field?: string | undefined;
}

/** One line: label, field, help beside it and a message below. */
export function SettingRow({
  label,
  help,
  standard,
  wrong,
  children,
  field,
}: RowProps) {
  const own = useId();
  const id = field ? `setting-${field}` : own;
  const [top, setTop] = useState<number | null>(null);
  const say = [help, standard !== undefined && t.changed(standard)]
    .filter(Boolean)
    .join(" ");
  const show = () => {
    if (say)
      setTop(document.getElementById(id)?.getBoundingClientRect().top ?? null);
  };
  const hide = () => setTop(null);
  const onBlur = () => {
    hide();
    endStep();
  };
  return (
    <div>
      <div className="row">
        <label htmlFor={id} onPointerEnter={show} onPointerLeave={hide}>
          <span
            className={`${say ? "help" : ""} ${standard !== undefined ? "changed" : ""}`}
          >
            {label}
          </span>
        </label>
        <div className="grow">{children(id, { onFocus: show, onBlur })}</div>
      </div>
      {wrong && (
        <p className="wrong" role="alert">
          {wrong}
        </p>
      )}
      {top !== null && (
        <div className="tip" role="tooltip" style={{ top }}>
          {say}
        </div>
      )}
    </div>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  /** Takes over a value, or returns why it cannot. It is called for every change. */
  change: (value: string) => string | null;
  help?: string | undefined;
  /** What an empty field means. */
  blank?: string;
  standard?: string | undefined;
  field?: string | undefined;
}

export function TextField({
  label,
  value,
  change,
  help,
  blank,
  standard,
  field,
}: TextFieldProps) {
  // What is typed stays as it is until the field loses the focus.
  const [draft, setDraft] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  return (
    <SettingRow {...{ label, help, standard, wrong, field }}>
      {(id, tip) => (
        <input
          id={id}
          className="field"
          autoComplete="off"
          placeholder={blank}
          aria-invalid={wrong !== null}
          value={draft ?? value}
          onFocus={() => tip?.onFocus()}
          onChange={(event) => {
            setDraft(event.target.value);
            setWrong(change(event.target.value));
          }}
          onBlur={() => {
            setDraft(null);
            setWrong(null);
            tip.onBlur();
          }}
        />
      )}
    </SettingRow>
  );
}

export function ChoiceField(props: {
  label: string;
  value: string;
  options: [string, string][];
  change: (value: string) => void;
  help?: string | undefined;
  standard?: string | undefined;
  field?: string | undefined;
}) {
  const { label, value, options, change, help, standard, field } = props;
  return (
    <SettingRow {...{ label, help, standard, field }}>
      {(id, tip) => (
        <select
          id={id}
          className="field"
          value={value}
          onChange={(event) => change(event.target.value)}
          {...tip}
        >
          {options.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      )}
    </SettingRow>
  );
}

export function CheckField(props: {
  label: string;
  value: boolean;
  help?: string;
  change: (on: boolean) => void;
}) {
  return (
    <SettingRow label={props.label} help={props.help ?? ""}>
      {(id, tip) => (
        <input
          id={id}
          type="checkbox"
          checked={props.value}
          onChange={(event) => props.change(event.target.checked)}
          {...tip}
        />
      )}
    </SettingRow>
  );
}

function QuantityField(props: {
  label: string;
  value: Quantity;
  dimension: Dimension;
  change: (value: Quantity) => void;
  help?: string | undefined;
  standard?: string | undefined;
  field?: string | undefined;
}) {
  const { dimension, value, change, ...rest } = props;
  return (
    <TextField
      {...rest}
      value={showQuantity(value)}
      change={(typed) => {
        const next = parseQuantity(typed, dimension);
        if (!next) return t.wrongQuantity(examples[dimension]);
        change(next);
        return null;
      }}
    />
  );
}

/** The way to the states of a type. */
function StatesRow({ of, type }: { of: string; type: EntityType }) {
  const count = Object.keys(type.states ?? {}).length;
  return (
    <div className="row">
      <span className="label">{text.states.section}</span>
      <button
        type="button"
        className="button soft"
        onClick={() => set({ popup: { type: "states", of } })}
      >
        {count > 0 ? text.states.count(count) : text.states.first}
      </button>
    </div>
  );
}

/** Metres on the floor. Empty puts the standard back, if there is one. */
export function MetresField(props: {
  label: string;
  value: number | null | undefined;
  standard?: number;
  least?: number;
  change: (value: number | null) => void;
  help?: string;
}) {
  const { label, value, standard, least, change, help } = props;
  return (
    <TextField
      {...{ label, help }}
      value={value == null ? "" : `${round(value)}`}
      blank={standard === undefined ? "" : `${round(standard)}`}
      standard={
        value != null && standard !== undefined && value !== standard
          ? `${round(standard)} m`
          : undefined
      }
      change={(typed) => {
        if (!typed.trim() && standard !== undefined) {
          change(null);
          return null;
        }
        const next = parseMetres(typed);
        if (next === null) return t.wrongMetres;
        if (least !== undefined && next < least) return t.wrongSize(least);
        change(next);
        return null;
      }}
    />
  );
}

/** Changes one setting of a block. Each field is a step of its own. */
function changeSetting(id: string, key: string, value: unknown) {
  edit(({ model }) => {
    const settings = model.blocks[id]?.settings as
      | Record<string, unknown>
      | undefined;
    if (settings) settings[key] = value;
  }, `${id}.${key}`);
}

export function BlockSetting(props: {
  id: string;
  spec: SettingSpec;
  settings: Settings;
  doc: Doc;
  /** What a copy sets for itself. Its value is not one of the block. */
  own?: {
    value: unknown;
    usual: unknown;
    /** The kind of object that has the setting. */
    kind: string;
    change: (value: unknown) => void;
  };
}) {
  const { id, spec, settings, doc, own } = props;
  const { key, label, help, type } = spec;
  const kind = own?.kind ?? settings.kind;
  const value = own ? own.value : settingOf(settings, key);
  const usual = own ? own.usual : usualOf(settings.kind, key);
  const blank = type.type === "limit" ? type.empty : "";
  const change =
    own?.change ?? ((next: unknown) => changeSetting(id, key, next));
  const isChanged =
    JSON.stringify(value ?? null) !== JSON.stringify(usual ?? null);
  const common = { label, help, field: key };
  const standard = (show: (value: never) => string) =>
    isChanged ? (usual == null ? blank : show(usual as never)) : undefined;

  switch (type.type) {
    case "value":
      return (
        <ValueSetting
          {...{ ...common, change, doc }}
          dimension={type.dimension}
          empty={type.empty ?? undefined}
          // Before it is made, an order has no attributes yet.
          asksOrder={kind !== "source"}
          // A copy can show several, one below the other.
          titled={own !== undefined}
          value={value as ValueSource | null}
          usual={usual as ValueSource | null}
        />
      );
    case "quantity":
      return (
        <QuantityField
          {...{ ...common, change }}
          dimension={type.dimension}
          value={value as Quantity}
          standard={standard(showQuantity)}
        />
      );
    case "count":
    case "limit":
      return (
        <TextField
          {...common}
          value={value == null ? "" : `${value}`}
          blank={blank}
          standard={standard(String)}
          change={(typed) => {
            const empty = type.type === "limit" && !typed.trim();
            const next = empty ? null : parseCount(typed, type.min);
            if (!empty && next === null) return t.wrongCount(type.min);
            change(next);
            return null;
          }}
        />
      );
    case "times":
      return (
        <TimesSetting
          {...{ label, help, change }}
          field={key}
          value={value as ScheduleTime[]}
        />
      );
    case "percent":
      return (
        <TextField
          {...common}
          value={`${round(value as number)}%`}
          standard={standard((v) => `${v}%`)}
          change={(typed) => {
            const next = parsePercent(typed);
            if (next === null) return t.wrongPercent;
            change(next);
            return null;
          }}
        />
      );
    case "choice":
      return (
        <ChoiceField
          {...{ ...common, change }}
          value={value as string}
          options={type.options.map((o) => [o.value, o.label])}
          standard={standard(
            (v) => type.options.find((o) => o.value === v)?.label ?? "",
          )}
        />
      );
    case "attributeValue": {
      const by = settingOf(settings, type.attribute) as string | null;
      const measures = doc.model.attributes?.[by ?? ""]?.measures;
      return measures ? (
        <QuantityField
          {...{ ...common, change }}
          dimension={measures}
          value={value as Quantity}
        />
      ) : null;
    }
    case "attribute": {
      const all = Object.entries(doc.model.attributes ?? {});
      return (
        <ChoiceField
          {...common}
          value={(value as string | null) ?? ""}
          options={[
            ["", all.length > 0 ? t.choose : t.noAttribute],
            ...all.map(([key, it]): [string, string] => [key, it.name]),
          ]}
          change={(next) => {
            change(next || null);
            const measures = doc.model.attributes?.[next]?.measures;
            for (const other of specOf(settings.kind).settings) {
              if (other.type.type !== "attributeValue" || !measures) continue;
              const old = settingOf(settings, other.key) as Quantity;
              if (dimensionOf(old.unit) !== measures) {
                changeSetting(id, other.key, oneOf(measures));
              }
            }
          }}
        />
      );
    }
    case "entityType": {
      const types = doc.model.entityTypes ?? {};
      const of = (value as string | null) ?? "";
      const chosen = types[of];
      return (
        <>
          <ChoiceField
            {...common}
            value={of}
            options={[
              ["", type.empty ?? t.choose],
              ...Object.entries(types).map(([key, it]): [string, string] => [
                ...([key, it.name] as const),
              ]),
            ]}
            change={(next) => change(next || null)}
          />
          {/* What agents do is mostly in their states. */}
          {settings.kind === "population" && chosen && (
            <StatesRow {...{ of }} type={chosen} />
          )}
        </>
      );
    }
    case "state": {
      // Agents begin in a state of their own type.
      const states = allStates(doc.model).filter(
        ({ of }) =>
          settings.kind !== "population" || of === settings.entityType,
      );
      return (
        <ChoiceField
          {...common}
          value={(value as string | null) ?? ""}
          options={[
            ["", states.length > 0 ? t.choose : t.noStates],
            ...states.map((it): [string, string] => [
              ...([it.id, stateName(doc.model, it.id) ?? ""] as const),
            ]),
          ]}
          change={(next) => change(next || null)}
        />
      );
    }
    // Rows of their own, see `CopySettings`.
    case "subsystem":
    case "shown":
      return null;
    case "reference": {
      const fits = Object.entries(doc.model.blocks).filter(([, b]) =>
        type.kinds.includes(b.settings.kind),
      );
      return (
        <ChoiceField
          {...common}
          value={(value as string | null) ?? ""}
          options={[
            ["", own ? text.subsystem.asInside : (type.empty ?? t.choose)],
            ...fits.map(([key, b]): [string, string] => [key, b.name]),
          ]}
          change={(next) => change(next || null)}
        />
      );
    }
  }
}

/** Times of the day, and the number that holds from each on. */
function TimesSetting(props: {
  label: string;
  help: string;
  field: string;
  value: ScheduleTime[];
  change: (value: ScheduleTime[]) => void;
}) {
  const { label, help, field, value, change } = props;
  const [wrong, setWrong] = useState<string | null>(null);
  const put = (i: number, part: Partial<ScheduleTime>) =>
    change(value.map((it, at) => (at === i ? { ...it, ...part } : it)));
  const add = () => {
    // An hour after the last one, unless the day is over.
    const last = value.at(-1);
    const next = ((last && parseClock(last.from)) ?? 7 * 3600) + 3600;
    const from = showClock(next % 86400, false);
    change([...value, { from, level: last?.level ?? 1 }]);
    endStep();
  };
  const read = async () => {
    try {
      const rows = await pickTable();
      if (!rows) return;
      const times = timesFrom(rows);
      if (times.length === 0) return set({ notice: t.wrongTable });
      change(times);
      endStep();
    } catch (error) {
      set({ notice: (error as Error).message });
    }
  };
  return (
    <>
      <SettingRow {...{ label, help, wrong, field }}>
        {(id, tip) => (
          <div className="times">
            {value.map((time, i) => (
              <div key={i}>
                <DraftInput
                  id={i === 0 ? id : undefined}
                  label={t.timeFrom(i + 1)}
                  value={time.from}
                  {...{ setWrong, tip }}
                  change={(typed) => {
                    const clock = parseClock(typed);
                    if (clock === null || clock >= 86400) return t.wrongClock;
                    put(i, { from: typed.trim() });
                    return null;
                  }}
                />
                <DraftInput
                  label={t.timeLevel(i + 1)}
                  value={`${time.level}`}
                  {...{ setWrong, tip }}
                  change={(typed) => {
                    const level = Number(typed);
                    if (!typed.trim() || !(level >= 0 && level < 1e9)) {
                      return t.wrongLevel;
                    }
                    put(i, { level });
                    return null;
                  }}
                />
                <button
                  type="button"
                  className="button"
                  aria-label={t.removeTime(i + 1)}
                  title={t.removeTime(i + 1)}
                  onClick={() => {
                    change(value.filter((_, at) => at !== i));
                    endStep();
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </SettingRow>
      <button type="button" className="button soft" onClick={add}>
        {t.addTime}
      </button>
      <button
        type="button"
        className="button soft"
        title={t.importTip}
        onClick={read}
      >
        {t.importTimes}
      </button>
    </>
  );
}

/** A field without its own row. What is typed stays until it loses the focus. */
export function DraftInput(props: {
  id?: string | undefined;
  label: string;
  value: string;
  change: (value: string) => string | null;
  setWrong: (wrong: string | null) => void;
  tip?: { onFocus: () => void; onBlur: () => void };
}) {
  const { id, label, value, change, setWrong, tip } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const [isWrong, setIsWrong] = useState(false);
  const say = (wrong: string | null) => {
    setWrong(wrong);
    setIsWrong(wrong !== null);
  };
  return (
    <input
      id={id}
      className="field"
      autoComplete="off"
      aria-label={label}
      aria-invalid={isWrong}
      value={draft ?? value}
      onFocus={() => tip?.onFocus()}
      onChange={(event) => {
        setDraft(event.target.value);
        say(change(event.target.value));
      }}
      onBlur={() => {
        setDraft(null);
        say(null);
        tip?.onBlur();
      }}
    />
  );
}

type Spread = ValueSource["from"];

/** The middle of any kind of value, to keep it when the kind changes. */
function typical(value: ValueSource, doc: Doc): Quantity {
  switch (value.from) {
    case "constant":
      return value.value;
    case "exponential":
      return value.mean;
    case "triangular":
      return value.mode;
    case "uniform":
      return value.min.unit === value.max.unit
        ? {
            value: round((value.min.value + value.max.value) / 2),
            unit: value.min.unit,
          }
        : value.max;
    case "parameter":
      return (
        doc.model.parameters?.[value.id]?.value ?? { value: 1, unit: "min" }
      );
    case "attribute":
      return value.each ?? oneOf("time");
  }
}

function toSpread(value: ValueSource, from: Spread, doc: Doc): ValueSource {
  const middle = typical(value, doc);
  const times = (factor: number) => ({
    ...middle,
    value: round(middle.value * factor),
  });
  switch (from) {
    case "constant":
      return { from, value: middle };
    case "exponential":
      return { from, mean: middle };
    case "uniform":
      return { from, min: times(0.5), max: times(1.5) };
    case "triangular":
      return { from, min: times(0.5), mode: middle, max: times(1.5) };
    case "parameter":
      return { from, id: Object.keys(doc.model.parameters ?? {})[0] ?? "" };
    case "attribute": {
      const [id = "", it] = Object.entries(doc.model.attributes ?? {})[0] ?? [];
      return fromAttribute(id, it?.measures, middle);
    }
  }
}

/** The value itself, and below it how much it varies. */
export function ValueSetting(props: {
  label: string;
  help: string;
  field: string;
  dimension: Dimension;
  /** What it means without a value, if it can be empty. */
  empty?: string | undefined;
  /** Whether it can follow from an attribute of the order. */
  asksOrder: boolean;
  /** Whether its name still shows when it has several fields. */
  titled?: boolean;
  value: ValueSource | null;
  usual: ValueSource | null;
  doc: Doc;
  change: (value: ValueSource | null) => void;
}) {
  const { label, help, field, dimension, empty, usual, doc, change } = props;
  const value = props.value ?? {
    from: "constant",
    value: { value: 0, unit: standardUnits[dimension] },
  };
  // A field that can be cleared, for a value that need not be there.
  const clears = empty !== undefined && value.from === "constant";
  const isTime = dimension === "time";
  const [low, high] = isTime ? [t.shortest, t.longest] : [t.lowest, t.highest];
  const fields: [string, string][] = clears
    ? []
    : value.from === "constant"
      ? [["value", label]]
      : value.from === "exponential"
        ? [["mean", label]]
        : value.from === "uniform"
          ? [
              ["min", low],
              ["max", high],
            ]
          : value.from === "triangular"
            ? [
                ["min", low],
                ["mode", t.usual],
                ["max", high],
              ]
            : [];
  const parameters = Object.entries(doc.model.parameters ?? {});
  const { attributes = {} } = doc.model;
  const possible: Record<string, boolean> = {
    parameter: parameters.length > 0,
    attribute: props.asksOrder && Object.keys(attributes).length > 0,
  };
  const spreads = Object.entries(t.variations).filter(
    ([from]) => possible[from] ?? true,
  );
  const same = value.from === usual?.from;
  return (
    <>
      {clears && (
        <TextField
          {...{ label, help, field }}
          value={props.value ? showQuantity(value.value) : ""}
          blank={empty}
          standard={props.value ? empty : undefined}
          change={(typed) => {
            const next = parseQuantity(typed, dimension);
            if (typed.trim() && !next) {
              return t.wrongQuantity(examples[dimension]);
            }
            change(next && { from: "constant", value: next });
            return null;
          }}
        />
      )}
      {props.titled && fields.length > 1 && (
        <strong className="value-title">{label}</strong>
      )}
      {fields.map(([key, name], i) => {
        const now = (value as unknown as Record<string, Quantity>)[key] ?? {
          value: 0,
          unit: standardUnits[dimension],
        };
        const old = same
          ? (usual as unknown as Record<string, Quantity>)[key]
          : undefined;
        return (
          <QuantityField
            key={key}
            {...{ dimension, help }}
            label={name}
            field={i === 0 ? field : undefined}
            value={now}
            standard={
              old && showQuantity(old) !== showQuantity(now)
                ? showQuantity(old)
                : undefined
            }
            change={(next) => change({ ...value, [key]: next } as ValueSource)}
          />
        );
      })}
      {value.from === "parameter" && (
        <ChoiceField
          {...{ label, help, field }}
          value={value.id}
          options={parameters.map(([id, p]) => [
            id,
            `${p.name}: ${showQuantity(p.value)}`,
          ])}
          change={(id) => change({ from: "parameter", id })}
        />
      )}
      {value.from === "attribute" && (
        <ChoiceField
          {...{ label, help, field }}
          value={value.id}
          options={Object.entries(attributes).map(([id, it]) => [id, it.name])}
          change={(id) =>
            change(
              fromAttribute(
                id,
                attributes[id]?.measures,
                value.each ?? undefined,
              ),
            )
          }
        />
      )}
      {value.from === "attribute" && value.each && (
        <QuantityField
          label={t.each}
          help={text.tips.each}
          {...{ dimension }}
          value={value.each}
          change={(each) => change({ ...value, each })}
        />
      )}
      {props.value && (
        <ChoiceField
          label={t.variation}
          field={`${field}-variation`}
          help={text.tips.variation}
          value={value.from}
          options={spreads}
          standard={same || !usual ? undefined : t.variations[usual.from]}
          change={(from) => change(toSpread(value, from as Spread, doc))}
        />
      )}
    </>
  );
}

function Notes({
  value,
  change,
}: {
  value: string;
  change: (value: string) => void;
}) {
  return (
    <SettingRow label={t.notes} help={text.tips.notes}>
      {(id, tip) => (
        <textarea
          id={id}
          className="field"
          rows={2}
          value={value}
          onChange={(event) => change(event.target.value)}
          {...tip}
        />
      )}
    </SettingRow>
  );
}

const swatches: [string, string][] = [
  ["Grey", "#8b9296"],
  ["Blue", "#2b6cab"],
  ["Teal", "#1f7a76"],
  ["Green", "#38804a"],
  ["Yellow", "#e0ad1a"],
  ["Orange", "#c8582b"],
  ["Plum", "#93406a"],
  ["White", "#e9e9e2"],
];

export function ColorField(props: {
  value: string | null;
  /** Absent if a colour has to be chosen. */
  standard?: string;
  change: (color: string | null) => void;
}) {
  const swatch = (name: string, color: string | null) => (
    <button
      key={name}
      type="button"
      title={name}
      aria-label={name}
      aria-pressed={props.value === color}
      style={{ background: color ?? props.standard }}
      onClick={() => props.change(color)}
    />
  );
  return (
    <div className="row">
      <span className="label">{t.colour}</span>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lie in a row in every browser. */}
      <div className="grow swatches" role="group" aria-label={t.colour}>
        {props.standard && swatch(t.standard, null)}
        {swatches.map(([name, color]) => swatch(name, color))}
        <input
          type="color"
          aria-label={t.ownColour}
          title={t.ownColour}
          value={props.value ?? props.standard ?? "#000000"}
          onChange={(event) => props.change(event.target.value)}
          onBlur={endStep}
        />
      </div>
    </div>
  );
}

/** Kinds of orders, and what is known about each of them. */
function OrderDetails({ doc }: { doc: Doc }) {
  const { entityTypes = {}, attributes = {} } = doc.model;
  const change = (id: string, key: string, recipe: (it: EntityType) => void) =>
    edit(({ model }) => {
      const it = model.entityTypes?.[id];
      if (it) recipe(it);
    }, `${id}.${key}`);
  return (
    <>
      <Section
        name={populationsOf(doc.model).length > 0 ? t.typesToo : t.types}
        color="var(--in)"
      >
        {Object.keys(entityTypes).length === 0 && (
          <p className="mute">{t.noTypes}</p>
        )}
        {Object.entries(entityTypes).map(([id, type]) => (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lie in a row in every browser.
          <div
            key={id}
            className="rows part"
            role="group"
            aria-label={type.name}
          >
            <TextField
              label={t.name}
              field={`${id}-name`}
              value={type.name}
              change={(value) => {
                const name = value.trim();
                if (name) {
                  change(id, "name", (it) => {
                    it.name = name;
                  });
                }
                return null;
              }}
            />
            <ColorField
              value={type.color}
              change={(color) =>
                change(id, "color", (it) => {
                  if (color) it.color = color;
                })
              }
            />
            {Object.entries(attributes).map(([key, attribute]) => (
              <ValueSetting
                key={key}
                label={attribute.name}
                help={text.tips.typeValue}
                field={`${id}-${key}`}
                dimension={attribute.measures}
                asksOrder={false}
                titled
                value={type.values?.[key] ?? nothing(attribute.measures)}
                usual={nothing(attribute.measures)}
                doc={doc}
                change={(value) =>
                  change(id, key, (it) => {
                    it.values ??= {};
                    if (value) it.values[key] = value;
                  })
                }
              />
            ))}
            <StatesRow of={id} type={type} />
            <button
              type="button"
              className="button"
              onClick={() => removeFromAll(id)}
            >
              {t.removeType(type.name)}
            </button>
          </div>
        ))}
        <button type="button" className="button soft" onClick={addType}>
          {t.addType}
        </button>
      </Section>
      <Section name={t.attributes} color="var(--in)">
        {Object.keys(attributes).length === 0 && (
          <p className="mute">{t.noAttributes}</p>
        )}
        {Object.entries(attributes).map(([id, attribute]) => (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lie in a row in every browser.
          <div
            key={id}
            className="rows part"
            role="group"
            aria-label={attribute.name}
          >
            <TextField
              label={t.name}
              field={`${id}-name`}
              value={attribute.name}
              change={(value) => {
                const name = value.trim();
                if (name) {
                  edit(({ model }) => {
                    const it = model.attributes?.[id];
                    if (it) it.name = name;
                  }, `${id}.name`);
                }
                return null;
              }}
            />
            <ChoiceField
              label={t.measures}
              help={text.tips.measures}
              field={`${id}-measures`}
              value={attribute.measures}
              options={Object.entries(t.measure)}
              change={(to) => changeMeasure(id, to as Dimension)}
            />
            <button
              type="button"
              className="button"
              onClick={() => removeFromAll(id)}
            >
              {t.removeType(attribute.name)}
            </button>
          </div>
        ))}
        <button type="button" className="button soft" onClick={addAttribute}>
          {t.addAttribute}
        </button>
      </Section>
    </>
  );
}

/** What a type has while nobody said anything else. */
const nothing = (dimension: Dimension): ValueSource => ({
  from: "constant",
  value: { value: 0, unit: standardUnits[dimension] },
});

function ObjectDetails({ id, doc }: { id: string; doc: Doc }) {
  const block = doc.model.blocks[id];
  const layout = doc.layout.blocks[id];
  const place = placeOf(doc, id);
  if (!block || !layout || !place) return null;
  const { settings } = block;
  const spec = specOf(settings.kind);
  const { footprint } = spec;
  const least = smallest(footprint);
  const lay = (key: string, change: Parameters<typeof changeLayout>[1]) =>
    changeLayout(id, change, `${id}.${key}`);
  const size = (
    key: "width" | "length" | "height",
    standard: number,
    min: number,
  ) => (
    <MetresField
      label={t[key]}
      help={text.tips[key]}
      value={layout[key]}
      standard={standard}
      least={min}
      change={(value) =>
        lay(key, (it) => {
          if (value === null) delete it[key];
          else it[key] = value;
        })
      }
    />
  );
  const spot = (key: "x" | "y", name: "across" | "down") => (
    <MetresField
      label={t[name]}
      help={text.tips[name]}
      value={layout[key]}
      change={(value) =>
        lay(key, (it) => {
          if (value !== null) it[key] = value;
        })
      }
    />
  );
  const node = (key: "inNode" | "outNode", axis: "x" | "y", label: string) => {
    const usual = {
      x: key === "inNode" ? 0 : place.width,
      y: place.length / 2,
    };
    return (
      <MetresField
        label={label}
        help={text.tips.node}
        value={layout[key]?.[axis]}
        standard={usual[axis]}
        change={(value) =>
          lay(`${key}.${axis}`, (it) => {
            const next = { ...usual, ...it[key], [axis]: value ?? usual[axis] };
            if (next.x === usual.x && next.y === usual.y) delete it[key];
            else it[key] = next;
          })
        }
      />
    );
  };
  /** How many orders to draw in a line. The label counts all of them. */
  const drawn = (key: "drawWaiting" | "drawFinished", label: string) => (
    <TextField
      label={label}
      help={text.tips.draw}
      value={layout[key] == null ? "" : `${layout[key]}`}
      blank={t.allThatFit}
      standard={layout[key] == null ? undefined : t.allThatFit}
      change={(typed) => {
        const next = typed.trim() ? parseCount(typed, 0) : null;
        if (typed.trim() && next === null) return t.wrongCount(0);
        lay(key, (it) => {
          if (next === null) delete it[key];
          else it[key] = next;
        });
        return null;
      }}
    />
  );
  const sections = [...new Set(spec.settings.map((s) => s.section))];
  const colors: Record<string, string> = {
    Incoming: "var(--in)",
    Waiting: "var(--in)",
    Outgoing: "var(--out)",
  };
  return (
    <>
      <Section name={t.property}>
        <TextField
          label={t.name}
          field="name"
          value={block.name}
          change={(value) => {
            const name = value.trim();
            if (name) {
              edit(({ model }) => {
                const it = model.blocks[id];
                if (it) it.name = name;
              }, `${id}.name`);
            }
            return null;
          }}
        />
        <Notes
          value={block.notes ?? ""}
          change={(notes) =>
            edit(({ model }) => {
              const it = model.blocks[id];
              if (it) it.notes = notes;
            }, `${id}.notes`)
          }
        />
        {size("width", standardWidth(footprint), least.width)}
        {size("length", footprint.length, least.length)}
        {size("height", DEFAULT_HEIGHT, 0.05)}
        {spot("x", "across")}
        {spot("y", "down")}
      </Section>
      {sections.map((name) => (
        <Section key={name} name={name} color={colors[name] ?? "var(--work)"}>
          {spec.settings
            .filter((s) => s.section === name && isShown(s, settings))
            .map((s) => (
              <Showable
                key={s.key}
                {...{ id, spec: s }}
                name={`${block.name}, ${s.label.toLowerCase()}`}
              >
                <BlockSetting {...{ id, settings, doc }} spec={s} />
              </Showable>
            ))}
          {settings.kind === "subsystem" && (
            <CopySettings {...{ id, settings, doc }} title={block.name} />
          )}
        </Section>
      ))}
      {(spec.hasIn || spec.hasOut) && !place.ways && (
        <Section name={t.nodes}>
          {spec.hasIn && node("inNode", "x", t.inAcross)}
          {spec.hasIn && node("inNode", "y", t.inDown)}
          {spec.hasOut && node("outNode", "x", t.outAcross)}
          {spec.hasOut && node("outNode", "y", t.outDown)}
        </Section>
      )}
      <Section name={t.visual}>
        <LookFields id={id} />
        <ColorField
          value={layout.color ?? null}
          standard={groupColors[spec.group]}
          change={(color) =>
            lay("color", (it) => {
              if (color) it.color = color;
              else delete it.color;
            })
          }
        />
        {(settingOf(settings, "maxWaiting") !== undefined ||
          spec.kind === "queue") &&
          drawn("drawWaiting", t.drawWaiting)}
        {footprint.outgoing > 0 && drawn("drawFinished", t.drawFinished)}
        <CheckField
          label={t.showNotes}
          help={text.tips.showNotes}
          value={layout.showNotes ?? false}
          change={(on) =>
            changeLayout(id, (it) => {
              it.showNotes = on;
            })
          }
        />
      </Section>
      {spec.hooks.length > 0 && <LogicSection {...{ id, block }} />}
      <StopSection id={id} spec={spec} />
    </>
  );
}

/** Events of the object at which the run stops by itself. */
function StopSection({ id, spec }: { id: string; spec: BlockSpec }) {
  const { stops } = useStudio();
  const kinds = kindsFor(spec);
  if (kinds.length === 0) return null;
  return (
    <Section name={text.follow.stopWhen}>
      {kinds.map((kind) => (
        <CheckField
          key={kind}
          label={text.follow.kinds[kind] ?? kind}
          value={hasStop(stops, stopAt(id, kind))}
          change={() => toggleStop(stopAt(id, kind))}
        />
      ))}
    </Section>
  );
}

/** What the object does beyond its settings, and the way to change that. */
function LogicSection({ id, block }: { id: string; block: Block }) {
  const l = text.logic;
  const { logic } = block;
  const count = allSteps(stepsOf(logic)).length;
  const now = !logic ? l.standard : count > 0 ? l.added(count) : l.isScript;
  return (
    <Section name={l.section} color="var(--plum)">
      <div className="row">
        <span className="label mute">{now}</span>
        <button
          type="button"
          id="setting-logic"
          className="button soft"
          onClick={() => set({ popup: { type: "logic", id } })}
        >
          {l.edit}
        </button>
      </div>
      {logic && (
        <button
          type="button"
          className="button soft"
          onClick={() => set({ popup: { type: "timing" } })}
        >
          {text.commands.timing}
        </button>
      )}
    </Section>
  );
}

/** Beside a setting inside a subsystem: whether each copy has its own. */
function Showable(props: {
  id: string;
  spec: SettingSpec;
  name: string;
  children: ReactNode;
}) {
  const { root, path } = useStudio();
  const { id, spec, name, children } = props;
  const of = path.at(-1)?.of;
  // What an attribute has to be depends on another setting.
  const { type } = spec.type;
  if (!of || ["attributeValue", "subsystem", "shown"].includes(type)) {
    return children;
  }
  const all = Object.values(root.model.subsystems?.[of]?.settings ?? {});
  const isOn = all.some((it) => it.block === id && it.key === spec.key);
  const s = text.subsystem;
  const label = (isOn ? s.hide : s.show)(name);
  return (
    <div className="showable">
      <div className="grow">{children}</div>
      <button
        type="button"
        className="button"
        aria-pressed={isOn}
        aria-label={label}
        title={label}
        onClick={() => toggleShown(id, spec.key, name)}
      >
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <path d="M7 3H3v10h10V9M9 2h5v5M14 2 7.5 8.5" />
        </svg>
      </button>
    </div>
  );
}

/** Which subsystem a block is a copy of, and what it sets for itself. */
function CopySettings(props: {
  id: string;
  settings: Settings;
  doc: Doc;
  title: string;
}) {
  const { path } = useStudio();
  const { id, settings, doc, title } = props;
  if (settings.kind !== "subsystem") return null;
  const { of, values = {} } = settings;
  const open = path.at(-1)?.of;
  const all = Object.entries(doc.model.subsystems ?? {}).filter(
    ([it]) => !open || !contains(doc, it, open),
  );
  const shown = shownOf(doc, of);
  const change = (key: string, value: unknown, usual: unknown) =>
    edit(({ model }) => {
      const it = model.blocks[id]?.settings;
      if (it?.kind !== "subsystem") return;
      it.values ??= {};
      // Without a value of its own, it follows what is inside.
      const isUsual = JSON.stringify(value) === JSON.stringify(usual ?? null);
      if (isUsual) delete it.values[key];
      else it.values[key] = value;
    }, `${id}.${key}`);
  const [help] = specOf("subsystem").settings;
  return (
    <>
      <ChoiceField
        label={text.subsystem.label}
        help={help?.help}
        field="of"
        value={of ?? ""}
        options={[
          ...(of ? [] : [["", t.choose] as [string, string]]),
          ...all.map(([key, it]): [string, string] => [key, it.name]),
        ]}
        change={(next) => next && changeCopy(id, next)}
      />
      {shown.length === 0 && of && (
        <p className="mute">{text.subsystem.noOwn}</p>
      )}
      {shown.map(({ id: key, name, spec, usual, kind }) => {
        const isName = spec.type.type === "reference";
        // The name of an object inside means nothing out here.
        const standard = isName ? null : usual;
        const value = key in values ? values[key] : standard;
        const row = { ...spec, key, label: name };
        return (
          <Showable
            key={key}
            {...{ id, spec: row }}
            name={`${title}, ${name.toLowerCase()}`}
          >
            <BlockSetting
              {...{ id, settings, doc }}
              spec={row}
              own={{
                ...{ value, usual: standard, kind },
                change: (next) => change(key, next ?? null, standard),
              }}
            />
          </Showable>
        );
      })}
    </>
  );
}

/** What each copy of the open subsystem can set for itself. */
function ShownSettings({ of }: { of: string }) {
  const { root } = useStudio();
  const s = text.subsystem;
  const all = Object.entries(root.model.subsystems?.[of]?.settings ?? {});
  return (
    <Section name={s.shown} color="var(--work)">
      {all.length === 0 && <p className="mute">{s.noneShown}</p>}
      {all.map(([key, it]) => (
        <div key={key} className="showable">
          <div className="grow">
            <TextField
              label={t.name}
              value={it.name}
              change={(value) => {
                const name = value.trim();
                if (name) {
                  editAll((draft) => {
                    const now = draft.model.subsystems?.[of]?.settings?.[key];
                    if (now) now.name = name;
                  }, `${key}.name`);
                }
                return null;
              }}
            />
          </div>
          <button
            type="button"
            className="button"
            aria-label={s.hide(it.name)}
            title={s.hide(it.name)}
            onClick={() => toggleShown(it.block, it.key, it.name)}
          >
            ×
          </button>
        </div>
      ))}
    </Section>
  );
}

/** The subsystems of the model, to rename them and to take one away. */
function SubsystemList() {
  const { root } = useStudio();
  const s = text.subsystem;
  const all = Object.entries(root.model.subsystems ?? {});
  const copies = allFloors(root).flatMap((blocks) =>
    Object.values(blocks).flatMap(({ settings }) =>
      settings.kind === "subsystem" ? [settings.of] : [],
    ),
  );
  return (
    <Section name={s.all} color="var(--work)">
      {all.length === 0 && <p className="mute">{s.none}</p>}
      {all.map(([of, it]) => {
        const count = copies.filter((id) => id === of).length;
        return (
          <div key={of} className="showable">
            <div className="grow">
              <SubsystemName {...{ of }} name={it.name} help={s.count(count)} />
            </div>
            <button
              type="button"
              className="button"
              aria-label={s.remove(it.name)}
              title={count > 0 ? s.inUse : s.remove(it.name)}
              disabled={count > 0}
              onClick={() => removeSubsystem(of)}
            >
              ×
            </button>
          </div>
        );
      })}
    </Section>
  );
}

/** Logic with a name, for every object. */
function FunctionList() {
  const { root } = useStudio();
  const f = text.functions;
  return (
    <Section name={f.all} color="var(--plum)">
      {Object.keys(root.model.functions ?? {}).length === 0 && (
        <p className="mute">{f.none}</p>
      )}
      {Object.entries(root.model.functions ?? {}).map(([id, it]) => {
        const count = usesOf(root, it.name);
        return (
          <div key={id} className="function-row">
            <button
              type="button"
              className="button soft grow cut mono"
              title={it.notes || f.edit(it.name)}
              aria-label={f.edit(it.name)}
              onClick={() => set({ popup: { type: "function", id } })}
            >
              {signature(it)}
            </button>
            <span className="mute">{f.count(count)}</span>
            <button
              type="button"
              className="button"
              aria-label={f.remove(it.name)}
              title={count > 0 ? f.inUse : f.remove(it.name)}
              disabled={count > 0}
              onClick={() => removeFunction(id)}
            >
              ×
            </button>
          </div>
        );
      })}
      <button type="button" className="button soft" onClick={newFunction}>
        {f.add}
      </button>
    </Section>
  );
}

function SubsystemName(props: { of: string; name: string; help?: string }) {
  return (
    <TextField
      label={t.name}
      help={props.help}
      value={props.name}
      change={(value) => {
        const name = value.trim();
        if (name) {
          editAll(({ model }) => {
            const it = model.subsystems?.[props.of];
            if (it) it.name = name;
          }, `${props.of}.name`);
        }
        return null;
      }}
    />
  );
}

/** Which door of a subsystem a link uses, if there are several. */
function WayField(props: { link: string; end: "from" | "to"; doc: Doc }) {
  const { link, end, doc } = props;
  const it = doc.model.connections[link];
  const settings = doc.model.blocks[it?.[end] ?? ""]?.settings;
  if (!it || settings?.kind !== "subsystem") return null;
  const ways = waysOf(doc, settings.of, end === "from" ? "out" : "in");
  const key = end === "from" ? "fromWay" : "toWay";
  const { blocks = {} } = doc.model.subsystems?.[settings.of ?? ""] ?? {};
  if (ways.length < 2) return null;
  const s = text.subsystem;
  return (
    <ChoiceField
      label={end === "from" ? s.leavesBy : s.entersBy}
      field={key}
      value={it[key] ?? ways[0] ?? ""}
      options={ways.map((way) => [way, blocks[way]?.name ?? ""])}
      change={(way) =>
        edit(({ model }) => {
          const now = model.connections[link];
          if (now) now[key] = way;
        }, `${link}.${key}`)
      }
    />
  );
}

const NEW_FLEET = "new";
const BELT = "belt";

function LinkDetails({ id, doc }: { id: string; doc: Doc }) {
  const link = doc.model.connections[id];
  if (!link) return null;
  const layout = doc.layout.connections[id] ?? {};
  const isPath = layout.line === "paths";
  const turns = (!isPath && layout.turns) || [];
  const typed = link.distance?.mode === "typed";
  const numbers = numbersOf(doc, id);
  const fleets = fleetsOf(doc);
  const fleet = fleets.find(([key]) => key === link.movedBy);
  const isCarried = fleet !== undefined && !fleet[1].off;
  const { belt } = link;
  const usual = belt ? BELT_SPEED : STANDARD_SPEED;
  const move = (to: string) => {
    if (to === NEW_FLEET) addFleetFor(id);
    else if (to === BELT) moveOnBelt(id);
    else moveBy(id, to || null);
  };
  const lay = (key: string, change: Parameters<typeof changeLinkLayout>[1]) =>
    changeLinkLayout(id, change, `${id}.${key}`);
  const change = (key: string, recipe: (it: Connection) => void) =>
    edit(({ model }) => {
      const it = model.connections[id];
      if (it) recipe(it);
    }, `${id}.${key}`);
  /** In the middle of the longest part. */
  const addPoint = () => {
    const from = nodeOf(doc, link.from, "out", link.fromWay);
    const to = nodeOf(doc, link.to, "in", link.toWay);
    if (!from || !to) return;
    const stops = [from, ...turns, to];
    const parts = stops.slice(1).map((b, i) => {
      const a = stops[i] ?? b;
      return {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        size: Math.hypot(b.x - a.x, b.y - a.y),
      };
    });
    const longest = parts.sort((a, b) => b.size - a.size)[0];
    if (longest) addTurn(id, longest);
  };
  return (
    <>
      <Section name={t.property}>
        <TextField
          label={t.name}
          field="name"
          value={link.name ?? ""}
          blank={titleOf(doc, id)}
          change={(name) => {
            change("name", (it) => {
              it.name = name.trim();
            });
            return null;
          }}
        />
        <Notes
          value={link.notes ?? ""}
          change={(notes) =>
            change("notes", (it) => {
              it.notes = notes;
            })
          }
        />
        <WayField link={id} end="from" doc={doc} />
        <WayField link={id} end="to" doc={doc} />
        <ChoiceField
          label={t.line}
          field="line"
          help={text.tips.line}
          value={layout.line ?? "straight"}
          options={Object.entries(t.lines)}
          change={(line) =>
            changeLinkLayout(id, (it) => {
              it.line = line as Line;
            })
          }
        />
      </Section>
      {(["exit", "entrance"] as const).map((side) => {
        const now = numbers[side];
        const all = linksAt(doc, side === "exit" ? link.from : link.to, side);
        return now === null || all.length < 2 ? null : (
          <Section key={side} name={t[side]}>
            <ChoiceField
              label={t.order}
              field={`${side}Order`}
              help={text.tips[side]}
              value={`${all.indexOf(id) + 1}`}
              options={all.map((_, i) => [
                `${i + 1}`,
                text.link[side](side === "exit" ? i + 1 : Math.min(2, i + 1)),
              ])}
              change={(to) => renumber(id, side, Number(to))}
            />
          </Section>
        );
      })}
      <Section name={t.turns}>
        {turns.length === 0 && (
          <p className="mute">{isPath ? t.follows : t.noTurns}</p>
        )}
        {turns.map((turn, i) => (
          <div key={i}>
            {(["x", "y"] as const).map((axis) => (
              <MetresField
                key={axis}
                label={`${i + 1}. ${axis === "x" ? t.across : t.down}`}
                value={turn[axis]}
                change={(value) =>
                  lay(`turn${i}${axis}`, (it) => {
                    const point = it.turns?.[i];
                    if (point && value !== null) point[axis] = value;
                  })
                }
              />
            ))}
            <button
              type="button"
              className="button"
              onClick={() => removeTurn(id, i)}
            >
              {t.removeTurn(i + 1)}
            </button>
          </div>
        ))}
        {!isPath && (
          <button type="button" className="button soft" onClick={addPoint}>
            {t.addTurn}
          </button>
        )}
      </Section>
      <Section name={t.travel} color="var(--work)">
        <ChoiceField
          label={t.movedBy}
          field="movedBy"
          help={text.tips.movedBy}
          value={belt ? BELT : (fleet?.[0] ?? "")}
          options={[
            ["", t.itself],
            [BELT, t.belt],
            ...fleets.map(([key, it]): [string, string] => [key, it.name]),
            [NEW_FLEET, t.newFleet],
          ]}
          change={move}
        />
        {belt && (
          <>
            <p className="mute">{t.beltPlaces(placesOn(doc, id) ?? 1)}</p>
            <QuantityField
              label={t.room}
              field="room"
              help={text.tips.room}
              dimension="length"
              value={belt.room ?? STANDARD_ROOM}
              change={(room) =>
                change("room", (it) => {
                  if (it.belt) it.belt.room = room;
                })
              }
            />
            <ChoiceField
              label={t.whenBlocked}
              field="whenBlocked"
              help={text.tips.whenBlocked}
              value={belt.whenBlocked ?? "closeUp"}
              options={Object.entries(t.blockedWays)}
              change={(way) =>
                change("whenBlocked", (it) => {
                  if (it.belt) it.belt.whenBlocked = way as WhenBlocked;
                })
              }
            />
          </>
        )}
        {fleet && (
          <button
            type="button"
            className="button soft"
            onClick={() => set({ selected: fleet[0] })}
          >
            {t.openFleet(fleet[1].name)}
          </button>
        )}
        <ChoiceField
          label={t.distanceFrom}
          field="distance"
          help={text.tips.measure}
          value={typed ? "typed" : "drawn"}
          options={[
            ["drawn", t.drawn],
            ["typed", t.typed],
          ]}
          change={(value) => setTyped(id, value === "typed")}
        />
        {typed && (
          <QuantityField
            label={t.length}
            help={text.tips.distance}
            dimension="length"
            value={linkLength(doc, id)}
            change={(length) =>
              change("length", (it) => {
                it.distance = { mode: "typed", length };
              })
            }
          />
        )}
        {isCarried ? (
          <p className="mute">{t.fleetSpeed(fleet[1].name)}</p>
        ) : (
          <>
            <QuantityField
              label={t.speed}
              field="speed"
              help={text.tips.speed}
              dimension="speed"
              value={link.speed ?? STANDARD_SPEED}
              standard={
                link.speed && showQuantity(link.speed) !== showQuantity(usual)
                  ? showQuantity(usual)
                  : undefined
              }
              change={(speed) =>
                change("speed", (it) => {
                  it.speed = speed;
                })
              }
            />
            {!belt && (
              <TextField
                label={t.maxMoving}
                field="maxMoving"
                help={text.tips.maxMoving}
                blank={t.noLimit}
                value={link.maxMoving == null ? "" : `${link.maxMoving}`}
                standard={link.maxMoving == null ? undefined : t.noLimit}
                change={(value) => {
                  const next = value.trim() ? parseCount(value, 1) : null;
                  if (value.trim() && next === null) return t.wrongCount(1);
                  change("maxMoving", (it) => {
                    it.maxMoving = next;
                  });
                  return null;
                }}
              />
            )}
          </>
        )}
      </Section>
      <Section name={t.visual}>
        <ColorField
          value={layout.color ?? null}
          standard="#3a3c36"
          change={(color) =>
            lay("color", (it) => {
              if (color) it.color = color;
              else delete it.color;
            })
          }
        />
        <MetresField
          label={t.laneWidth}
          help={belt ? text.tips.beltWidth : text.tips.laneWidth}
          value={layout.laneWidth}
          standard={belt ? BELT_WIDTH : 0}
          least={0}
          change={(value) =>
            lay("laneWidth", (it) => {
              if (value) it.laneWidth = value;
              else delete it.laneWidth;
            })
          }
        />
        <CheckField
          label={t.showNotes}
          help={text.tips.showNotes}
          value={layout.showNotes ?? false}
          change={(on) =>
            changeLinkLayout(id, (it) => {
              it.showNotes = on;
            })
          }
        />
      </Section>
    </>
  );
}
