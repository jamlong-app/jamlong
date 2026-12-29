// The Definitions tab: what a model is made with, besides its floor.
import {
  DAY,
  type Doc,
  daysOf,
  dimensionOf,
  examples,
  hasCosts,
  hoursProblem,
  levelAt,
  parseQuantity,
  periodOf,
  placesIn,
  round,
  showClock,
  showDate,
  showHours,
  showQuantity,
  titleOf,
  usersOf,
  WEEKDAYS,
  weekdayOf,
} from "@jamlong/document";
import type { Attribute, Dimension, Schedule } from "@jamlong/schema-types";
import { type ReactNode, useMemo } from "react";
import { CostsPage } from "./Costs";
import {
  change,
  define,
  formulaOf,
  goPage,
  listed,
  nameOfUser,
  pickedOf,
  renameTo,
} from "./definitions";
import { KindCell, kindOfValue, zeroOf } from "./KindFields";
import { type Column, PageTable, type Row, TextCell, Words } from "./PageTable";
import { LineIcon } from "./PageTabs";
import { allOf, type Kind, type Part, parts } from "./parts";
import { SettingsTable } from "./SettingsTable";
import {
  countedIn,
  statisticCells,
  statisticColumns,
  tallyCells,
  useMeasured,
} from "./Statistics";
import { set, useStudio } from "./store";
import { text } from "./strings";
import { WeekPicture } from "./WeekFields";

const t = text.definitions;
const c = t.columns;

/** Chooses what the table lists. */
export function DefinitionsList() {
  const root = useStudio((s) => s.root);
  const open = useStudio((s) => s.part);
  return (
    <nav className="panel definitions-list" aria-label={text.pages.defs}>
      {parts.map(({ part, icon, head }) => {
        const [name, about] = t.parts[part];
        const own =
          part === "props"
            ? 0
            : part === "cost"
              ? placesIn(root.model).filter(({ it }) => hasCosts(it)).length
              : Object.keys(allOf(root, part)).length;
        const count =
          own + (part === "stat" ? countedIn(root, null).length : 0);
        return (
          <div key={part}>
            {head && <p className="mute">{t.heads[head]}</p>}
            <button
              type="button"
              className="button"
              aria-current={part === open}
              title={about}
              onClick={() => goPage("defs", part)}
            >
              <LineIcon d={icon} />
              <span className="grow">{name}</span>
              {count > 0 && <span className="mute">{count}</span>}
            </button>
          </div>
        );
      })}
    </nav>
  );
}

export function DefinitionsTable() {
  const part = useStudio((s) => s.part);
  if (part === "props") return <SettingsTable />;
  if (part === "stat") return <StatisticsTable />;
  if (part === "cost") return <CostsPage />;
  return <KindTable key={part} kind={part} />;
}

interface Made {
  columns: Column[];
  row: (id: string) => { words: string[]; cells: ReactNode[] };
  least?: number;
}

type Listed = Exclude<Part, "props" | "stat" | "cost">;

const AddButton = ({ kind }: { kind: Kind }) => (
  <button type="button" className="button soft" onClick={() => define(kind)}>
    {t.add[kind]}
  </button>
);

/** What a run measures, and below that what logic counts. */
function StatisticsTable() {
  const root = useStudio((s) => s.root);
  const picks = useStudio((s) => s.picks);
  const problems = useStudio((s) => s.problems);
  const results = useMeasured();
  const selected = pickedOf({ root, picks }, "stat");
  const rows = Object.entries(root.model.statistics ?? {}).map(
    ([id, it]): Row => {
      const problem = problems.find(({ element }) => element === id);
      const { words, cells } = statisticCells(
        ...([root, id, results, problem?.message ?? null] as const),
      );
      const name = (
        <TextCell
          key="name"
          label={c.name}
          strong
          value={it.name}
          change={(typed) => renameTo("stat", id, typed)}
        />
      );
      return {
        ...{ id, cells: [name, ...cells] },
        words: [it.name, it.notes, ...words].join(" "),
      };
    },
  );
  const tallies = countedIn(root, results).map((it): Row => {
    const { words, cells } = tallyCells(root, it, results);
    return { id: it.id, cells, words: words.join(" ") };
  });
  return (
    <PageTable
      title={t.parts.stat[0] ?? ""}
      {...{ selected, find: t.find, empty: t.empty.stat, least: 820 }}
      columns={statisticColumns}
      rows={[...rows, ...tallies]}
      select={(id) => set({ picks: { ...picks, stat: id }, notice: "" })}
      actions={<AddButton kind="stat" />}
    />
  );
}

function KindTable({ kind }: { kind: Listed }) {
  const root = useStudio((s) => s.root);
  const picks = useStudio((s) => s.picks);
  const problems = useStudio((s) => s.problems);
  const selected = pickedOf({ root, picks }, kind);
  const all = allOf(root, kind) as Record<
    string,
    { name: string; notes?: string }
  >;
  const users = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(allOf(root, kind)).map((id) => [
          id,
          listed([...new Set(usersOf(root, id).map(nameOfUser))]),
        ]),
      ),
    [root, kind],
  );
  const wrongIn = (id: string, setting: string) =>
    problems.find(
      (it) =>
        it.element === id &&
        it.severity === "error" &&
        (it.setting ?? "name") === setting,
    )?.message ?? null;
  const name = (id: string) => (
    <TextCell
      label={c.name}
      strong
      value={all[id]?.name ?? ""}
      wrong={wrongIn(id, "name")}
      change={(typed) => renameTo(kind, id, typed)}
    />
  );
  const notes = (id: string) => (
    <TextCell
      label={c.notes}
      mute
      value={all[id]?.notes ?? ""}
      change={(typed) => {
        change(kind, id, "notes", (it) => {
          it.notes = typed;
        });
        return null;
      }}
    />
  );
  const usedBy = (id: string) => (
    <Words mute={!users[id]}>{users[id] || "–"}</Words>
  );
  const made = tables[kind]({
    ...{ root, name, notes, usedBy, wrongIn },
    usersOf: (id) => users[id] ?? "",
  });
  const rows = Object.entries(all).map(([id, it]): Row => {
    const { words, cells } = made.row(id);
    return { id, cells, words: [it.name, it.notes, ...words].join(" ") };
  });
  const title = t.parts[kind][0] ?? "";
  const isWeek = kind === "schedule" || kind === "rate";
  return (
    <PageTable
      {...{ title, rows, selected }}
      find={t.find}
      columns={made.columns}
      empty={t.empty[kind]}
      least={made.least ?? 480}
      select={(id) =>
        set({ picks: { ...picks, [kind]: id }, week: null, notice: "" })
      }
      actions={<AddButton kind={kind} />}
    >
      {isWeek && selected && <WeekPicture kind={kind} id={selected} />}
    </PageTable>
  );
}

interface Has {
  root: Doc;
  name: (id: string) => ReactNode;
  notes: (id: string) => ReactNode;
  usedBy: (id: string) => ReactNode;
  usersOf: (id: string) => string;
  wrongIn: (id: string, setting: string) => string | null;
}

const NAME = { name: c.name, width: "minmax(130px, 1.2fr)" };
const NOTES = { name: c.notes, width: "minmax(130px, 1.8fr)" };
const USED = { name: c.usedBy, width: "minmax(120px, 1.2fr)" };

const tables: Record<Listed, (has: Has) => Made> = {
  input: ({ root, name, notes, usedBy, usersOf }) => ({
    columns: [
      ...[NAME, { name: c.kind, width: "90px" }],
      { name: c.value, title: c.valueTip, width: "110px" },
      ...[USED, NOTES],
    ],
    row: (id) => {
      const { value } = root.model.parameters?.[id] ?? {
        value: { value: 0, unit: "" as const },
      };
      const kind = dimensionOf(value.unit);
      const measures = t.dimensions[kind as keyof typeof t.dimensions];
      return {
        words: [showQuantity(value), usersOf(id), measures],
        cells: [
          name(id),
          <Words key="kind">{measures}</Words>,
          <TextCell
            key="value"
            label={c.value}
            value={showQuantity(value)}
            change={(typed) => setInput(id, typed, kind)}
          />,
          usedBy(id),
          notes(id),
        ],
      };
    },
  }),
  otype: ({ root, name, notes }) => {
    const attributes = Object.entries(root.model.attributes ?? {});
    return {
      least: 330 + attributes.length * 90,
      columns: [
        ...[NAME, { name: c.colour, width: "64px" }],
        ...attributes.map(([, it]) => ({
          ...{ name: it.name, title: c.typeTip, width: "minmax(90px, 1fr)" },
        })),
        NOTES,
      ],
      row: (id) => {
        const type = root.model.entityTypes?.[id];
        return {
          words: Object.values(type?.values ?? {}),
          cells: [
            name(id),
            <span key="colour" className="cell">
              <i className="dot" style={{ background: type?.color }} />
            </span>,
            ...attributes.map(([key, it]) => (
              <TypeValueCell
                key={key}
                {...{ root, id }}
                attribute={key}
                it={it}
              />
            )),
            notes(id),
          ],
        };
      },
    };
  },
  attribute: ({ root, name, notes }) => ({
    columns: [
      ...[NAME, { name: c.kind, width: "90px" }],
      { name: c.standard, title: t.standardTip, width: "110px" },
      { name: c.formula, width: "minmax(130px, 1.2fr)" },
      NOTES,
    ],
    row: (id) => {
      const it = root.model.attributes?.[id] ?? {
        ...{ name: "", measures: "number" },
      };
      const kind = t.kinds[kindOfValue(it)];
      const formula = formulaOf(root, "attribute", id) ?? "";
      return {
        words: [formula, kind],
        cells: [
          name(id),
          <Words key="kind">{kind}</Words>,
          <KindCell
            key="default"
            label={c.standard}
            of={it}
            model={root.model}
            value={nothing(it)}
            change={(value) =>
              change("attribute", id, "default", (it) => {
                it.default = value;
              })
            }
          />,
          <Words key="formula" mute>
            {formula}
          </Words>,
          notes(id),
        ],
      };
    },
  }),
  variable: ({ root, name, notes, usedBy, usersOf }) => ({
    columns: [
      ...[NAME, { name: c.kind, width: "90px" }],
      { name: c.startsAt, title: t.startTip, width: "110px" },
      ...[USED, NOTES],
    ],
    row: (id) => {
      const it = root.model.variables?.[id] ?? {
        ...{ name: "", measures: "number", start: "" },
      };
      const kind = t.kinds[kindOfValue(it)];
      return {
        words: [kind, usersOf(id)],
        cells: [
          name(id),
          <Words key="kind">{kind}</Words>,
          <KindCell
            key="start"
            label={c.startsAt}
            of={it}
            model={root.model}
            value={it.start ?? zeroOf(kindOfValue(it))}
            change={(value) =>
              change("variable", id, "start", (it) => {
                it.start = value;
              })
            }
          />,
          usedBy(id),
          notes(id),
        ],
      };
    },
  }),
  group: ({ root, name, notes, usedBy, usersOf }) => ({
    columns: [
      { name: c.name, width: "minmax(130px, 1fr)" },
      { name: c.objects, width: "minmax(200px, 2.4fr)" },
      ...[USED, NOTES],
    ],
    row: (id) => {
      const items = root.model.groups?.[id]?.items ?? [];
      const all = items.map((it) => titleOf(root, it)).join(", ");
      return {
        words: [all, usersOf(id)],
        cells: [
          name(id),
          <Words key="objects" mute={!all}>
            {all || t.chooseObjects}
          </Words>,
          usedBy(id),
          notes(id),
        ],
      };
    },
  }),
  function: ({ root, name, usedBy, usersOf, wrongIn }) => ({
    columns: [
      NAME,
      { name: c.inputs, width: "minmax(100px, 0.8fr)" },
      { name: c.gives, width: "minmax(200px, 2.4fr)" },
      USED,
    ],
    row: (id) => {
      const it = root.model.functions?.[id];
      const gives = formulaIn(it?.logic);
      const inputs = (it?.inputs ?? []).join(", ");
      return {
        words: [inputs, gives ?? "", usersOf(id)],
        cells: [
          name(id),
          <TextCell
            key="inputs"
            label={c.inputs}
            value={inputs}
            wrong={wrongIn(id, "inputs")}
            change={(typed) => setInputs(id, typed)}
          />,
          gives === null ? (
            <Words key="gives" mute>
              {it && "script" in it.logic ? t.isScript : t.severalSteps}
            </Words>
          ) : (
            <TextCell
              key="gives"
              label={c.gives}
              value={gives}
              wrong={wrongIn(id, "logic")}
              change={(typed) => setGives(id, typed)}
            />
          ),
          usedBy(id),
        ],
      };
    },
  }),
  schedule: (has) => weekTable("schedule", has),
  rate: (has) => weekTable("rate", has),
};

function weekTable(kind: "schedule" | "rate", has: Has): Made {
  const { root, name, usedBy, usersOf } = has;
  const isRate = kind === "rate";
  return {
    columns: [
      NAME,
      { name: c.now, title: isRate ? c.nowRate : c.nowSchedule, width: "60px" },
      { name: c.until, width: "112px" },
      { name: isRate ? c.rate : c.hours, width: "minmax(190px, 2.4fr)" },
      USED,
    ],
    row: (id) => {
      const it = allOf(root, kind)[id] as Schedule;
      const wrong = problemOf(it);
      const free = text.week.free[kind].toLowerCase();
      const hours = showHours(it, free);
      return {
        words: [hours, usersOf(id)],
        cells: [
          name(id),
          <Now key="now" {...{ it, root }} is="level" />,
          <Now key="until" {...{ it, root }} is="until" />,
          <Words key="hours" bad={wrong !== null}>
            {wrong ? text.week.wrong[wrong] : hours}
          </Words>,
          usedBy(id),
        ],
      };
    },
  };
}

/** The first thing that is wrong with some hours. */
export const problemOf = ({ hours, singles = [] }: Schedule) =>
  hours
    .map((it) => hoursProblem(daysOf(it), it.times))
    .concat(
      singles.map(({ dates, times }) =>
        // A free day has no times, and needs none.
        hoursProblem(dates, times ?? [{ from: "08:00", level: 0 }]),
      ),
    )
    .find((it) => it !== null) ?? null;

/** What the hours come to at the time of the clock. */
function Now(props: { it: Schedule; root: Doc; is: "level" | "until" }) {
  const { it, root, is } = props;
  // It only draws again when the words are others.
  const say = useStudio((s) => {
    const period = periodOf(root.model.run);
    const { level, next } = levelAt(it, period, s.frame.time);
    if (is === "level") return `${round(level)}`;
    if (next === null) return t.always;
    const now = period.date * DAY + period.start;
    const [from, to] = [now + s.frame.time, now + next];
    const date = Math.floor(to / DAY);
    const clock = showClock(to % DAY, to % 60 !== 0);
    if (date === Math.floor(from / DAY)) return clock;
    const isNear = to - from < 7 * DAY;
    const day = isNear ? WEEKDAYS[weekdayOf(date)] : showDate(date, false);
    return `${day} ${clock}`;
  });
  return <Words>{say}</Words>;
}

export function setInput(id: string, typed: string, kind: Dimension) {
  const value = parseQuantity(typed, kind);
  if (!value) return text.details.wrongQuantity(examples[kind]);
  change("input", id, "value", (it) => {
    it.value = value;
  });
  return null;
}

/** The formula of a function that does nothing else. Null for any other. */
export function formulaIn(logic: unknown): string | null {
  const { steps } = (logic ?? {}) as {
    steps?: { do: string; value: string }[];
  };
  const [only] = steps ?? [];
  return steps?.length === 1 && only?.do === "give" ? only.value : null;
}

export function setGives(id: string, typed: string) {
  const value = typed.trim();
  if (!value) return t.needsValue;
  change("function", id, "gives", (it) => {
    it.logic = { steps: [{ do: "give", value }] };
  });
  return null;
}

export function setInputs(id: string, typed: string) {
  const names = typed.split(",").map((it) => it.trim());
  const inputs = names.filter(Boolean);
  const isRight = inputs.every((it) => /^[A-Za-z_]\w*$/.test(it));
  if (!isRight || new Set(inputs).size < inputs.length) return t.wrongInputs;
  change("function", id, "inputs", (it) => {
    it.inputs = inputs;
  });
  return null;
}

/** What orders of a type have for an attribute when nobody said anything. */
export const nothing = (it: Attribute) => it.default ?? zeroOf(kindOfValue(it));

export const setTypeValue = (id: string, attribute: string, value: string) =>
  change("otype", id, attribute, (it) => {
    it.values ??= {};
    it.values[attribute] = value;
  });

function TypeValueCell(props: {
  root: Doc;
  id: string;
  attribute: string;
  it: Attribute;
}) {
  const { root, id, attribute, it } = props;
  const own = root.model.entityTypes?.[id]?.values?.[attribute];
  return (
    <KindCell
      label={it.name}
      of={it}
      model={root.model}
      value={own ?? nothing(it)}
      change={(value) => setTypeValue(id, attribute, value)}
    />
  );
}
