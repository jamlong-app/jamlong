// Every setting of the model and of its objects in one list, to change the
// same one in many objects without going from one to the next.
import {
  costsFor,
  currencyOf,
  type Doc,
  examples,
  isShown,
  linkLength,
  parseCount,
  parsePercent,
  parseQuantity,
  periodOf,
  STANDARD_SPEED,
  settingOf,
  shownOf,
  showPeriod,
  showQuantity,
  specOf,
  titleOf,
  viewOf,
} from "@jamlong/document";
import type {
  Block,
  Connection,
  Quantity,
  SettingSpec,
} from "@jamlong/schema-types";
import type { ReactNode } from "react";
import { AmountCell } from "./Amounts";
import { pathTo } from "./define";
import { Arrow, arrows } from "./ObjectsPanel";
import { PageTable, type Row, TextCell, Words } from "./PageTable";
import { showValue } from "./runs";
import { editAll, get, openPath, set, useStudio } from "./store";
import { text } from "./strings";
import { ValueCell } from "./ValueFields";

const t = text.definitions;
const c = t.columns;
const d = text.details;

interface Line {
  key: string;
  label: string;
  help?: string;
  section: string;
  /** The value in words, for Find. */
  say: string;
  cell: ReactNode;
}
interface Owner {
  id: string;
  /** Null for the floor of the model. */
  of: string | null;
  name: string;
  type: string;
  lines: Line[];
  isLink?: boolean;
}

/** Selects an object, on whatever floor it is. */
export function selectPlace({
  id,
  of,
}: {
  id: string | null;
  of: string | null;
}) {
  const { root, path, selected } = get();
  if (of === (path.at(-1)?.of ?? null)) {
    if (selected !== id) set({ selected: id });
    return;
  }
  const to = of === null ? [] : pathTo(root, of);
  if (to) openPath(to, id);
}

export function SettingsTable() {
  const root = useStudio((s) => s.root);
  const turned = useStudio((s) => s.turned);
  const pageFind = useStudio((s) => s.pageFind);
  const word = pageFind.trim().toLowerCase();
  const fits = (...words: string[]) =>
    words.join(" ").toLowerCase().includes(word);
  const rows: Row[] = [];
  const put = ({ id, of, name, type, lines, isLink = false }: Owner) => {
    const key = `${of ?? ""}|${id}`;
    const hits = lines.filter((it) =>
      fits(name, type, it.label, it.say, it.help ?? ""),
    );
    if (hits.length === 0) return;
    const open = word ? true : turned.includes(key) === isLink;
    const turn = () =>
      set({
        turned: turned.includes(key)
          ? turned.filter((it) => it !== key)
          : [...turned, key],
      });
    const chosen = { id: id || null, of };
    rows.push({
      ...{ id: key, words: name, cells: [] },
      head: (
        <button
          type="button"
          className="section"
          aria-expanded={open}
          onClick={() => {
            turn();
            selectPlace(chosen);
          }}
        >
          <Arrow d={open ? arrows.down : arrows.right} />
          <strong>{name}</strong>
          <span className="mute">{type}</span>
        </button>
      ),
    });
    if (!open) return;
    for (const { key: at, label, help, section, say, cell } of hits) {
      rows.push({
        ...{ id: `${key}|${at}`, words: say },
        cells: [
          <Words key="label" title={help}>
            {label}
          </Words>,
          cell,
          <Words key="section" mute>
            {section}
          </Words>,
        ],
      });
    }
  };
  for (const owner of ownersIn(root)) put(owner);
  return (
    <PageTable
      title={t.parts.props[0] ?? ""}
      about={t.settingsAbout}
      find={t.findSetting}
      columns={[
        { name: c.setting, width: "minmax(140px, 1fr)" },
        { name: c.value, width: "minmax(180px, 2fr)" },
        { name: c.section, width: "minmax(100px, 1fr)" },
      ]}
      {...{ rows }}
      isFound
      selected={null}
      select={(key) => {
        const [of = "", id = ""] = key.split("|");
        selectPlace({ id: id || null, of: of || null });
      }}
      empty={t.noMatch}
    />
  );
}

function ownersIn(root: Doc): Owner[] {
  const floors: (string | null)[] = [
    null,
    ...Object.keys(root.model.subsystems ?? {}),
  ];
  return [
    modelLines(root),
    ...floors.flatMap((of): Owner[] => {
      const view = of ? viewOf(root, [{ copy: "", of }]) : root;
      const around = of ? `${root.model.subsystems?.[of]?.name ?? ""} › ` : "";
      return [
        ...Object.entries(view.model.blocks).map(([id, block]) => ({
          ...{ id, of, name: around + block.name },
          type: specOf(block.settings.kind).name,
          lines: [
            ...blockLines(view, of, id, block),
            ...costLines(of, id, block),
          ],
        })),
        ...Object.entries(view.model.connections).map(([id, link]) => ({
          ...{ id, of, name: around + titleOf(view, id), isLink: true },
          type: text.link.type,
          lines: [...linkLines(view, of, id, link), ...costLines(of, id, link)],
        })),
      ];
    }),
  ];
}

/** The name of the model, and what is for people. */
export function setModel(key: "name" | "madeBy" | "notes", typed: string) {
  const value = key === "name" ? typed.trim() : typed;
  if (key === "name" && !value) return t.needsName;
  editAll(({ model }) => {
    if (value || key === "name") model[key] = value;
    else delete model[key];
  }, `model.${key}`);
  return null;
}

function modelLines({ model }: Doc): Owner {
  const field = (key: "name" | "madeBy" | "notes", label: string): Line => ({
    ...{ key, label, section: t.general, say: model[key] ?? "" },
    cell: (
      <TextCell
        key={key}
        {...{ label }}
        value={model[key] ?? ""}
        change={(typed) => setModel(key, typed)}
      />
    ),
  });
  const currency = currencyOf(model)?.name ?? t.none;
  const { days } = periodOf(model.run);
  const [start, stop] =
    days > 1 || model.run.date
      ? showPeriod(model.run)
      : [model.run.start, model.run.stop];
  const time = (key: string, label: string, say: string): Line => ({
    ...{ key, label, section: t.runSection, say },
    cell: <Words title={t.setBelow}>{say}</Words>,
  });
  return {
    ...{ id: "", of: null, name: model.name, type: t.modelType },
    lines: [
      field("name", d.name),
      field("madeBy", t.madeBy),
      {
        ...{ key: "currency", label: text.costs.currency },
        ...{ help: text.costs.currencyTip, section: t.general },
        say: currency,
        cell: <Words title={text.costs.inDetails}>{currency}</Words>,
      },
      field("notes", d.notes),
      time("start", t.starts, start ?? ""),
      time("stop", t.stops, stop ?? ""),
    ],
  };
}

/** What it costs. */
function costLines(
  of: string | null,
  id: string,
  it: Block | Connection,
): Line[] {
  return costsFor(it).map(({ key, label, help }) => ({
    ...{ key: `costs.${key}`, label, help, section: text.costs.section },
    say: it.costs?.[key]?.amount ?? "",
    cell: <AmountCell {...{ of, id, it, label, help }} field={key} />,
  }));
}

/** Changes something of an object on any floor. */
function changeAt(
  of: string | null,
  step: string,
  recipe: (floor: {
    blocks?: Record<string, Block>;
    connections?: Record<string, Connection>;
  }) => void,
) {
  editAll(({ model }) => {
    const floor = of === null ? model : model.subsystems?.[of];
    if (floor) recipe(floor as never);
  }, step);
}

function blockLines(
  view: Doc,
  of: string | null,
  id: string,
  { settings }: Block,
): Line[] {
  const isCopy = settings.kind === "subsystem";
  const line = (
    spec: SettingSpec,
    value: unknown,
    kind: string,
    change: (value: unknown) => void,
  ): Line => ({
    ...{ key: spec.key, label: spec.label, help: spec.help },
    section: spec.section,
    say: showValue(value, spec, view),
    cell: <SettingCell {...{ spec, value, kind, change, view }} />,
  });
  const own = specOf(settings.kind)
    .settings.filter((it) => isShown(it, settings) && it.type.type !== "shown")
    .map((spec) =>
      line(spec, settingOf(settings, spec.key), settings.kind, (value) =>
        changeAt(of, `${id}.${spec.key}`, ({ blocks }) => {
          const now = blocks?.[id]?.settings as unknown as
            | Record<string, unknown>
            | undefined;
          if (now) now[spec.key] = value;
        }),
      ),
    );
  if (!isCopy) return own;
  return [
    ...own,
    ...shownOf(view, settings.of).map(
      ({ id: key, name, spec, usual, kind }) => {
        const values = settings.values ?? {};
        const isName = spec.type.type === "reference";
        const value = key in values ? values[key] : isName ? null : usual;
        const row = { ...spec, key, label: name };
        return line(row, value, kind, (next) =>
          changeAt(of, `${id}.${key}`, ({ blocks }) => {
            const now = blocks?.[id]?.settings;
            if (now?.kind !== "subsystem") return;
            now.values ??= {};
            const isUsual =
              JSON.stringify(next) === JSON.stringify(usual ?? null);
            if (isUsual) delete now.values[key];
            else now.values[key] = next;
          }),
        );
      },
    ),
  ];
}

/** A value to type. What is chosen from a list is changed in Details. */
function SettingCell(props: {
  spec: SettingSpec;
  value: unknown;
  kind: string;
  view: Doc;
  change: (value: unknown) => void;
}) {
  const { spec, value, kind, view, change } = props;
  const { type, label, help } = spec;
  const say = showValue(value, spec, view);
  const cell = (
    shown: string,
    read: (typed: string) => unknown,
    wrong: string,
    blank?: string,
  ) => (
    <TextCell
      {...{ label, blank }}
      title={help}
      value={shown}
      change={(typed) => {
        const isEmpty = blank !== undefined && !typed.trim();
        const next = isEmpty ? null : read(typed);
        if (next === null && !isEmpty) return wrong;
        change(next);
        return null;
      }}
    />
  );
  switch (type.type) {
    case "value":
      return (
        <ValueCell
          {...{ label, help, change }}
          model={view.model}
          dimension={type.dimension}
          whole={type.whole}
          asksOrder={kind !== "source"}
          blank={type.empty ?? undefined}
          value={typeof value === "string" ? value : ""}
        />
      );
    case "quantity":
      return cell(
        showQuantity(value as Quantity),
        (typed) => parseQuantity(typed, type.dimension),
        d.wrongQuantity(examples[type.dimension]),
      );
    case "count":
    case "limit":
      return cell(
        value == null ? "" : `${value}`,
        (typed) => parseCount(typed, type.min),
        d.wrongCount(type.min),
        type.type === "limit" ? type.empty : undefined,
      );
    case "percent":
      return cell(`${value}%`, parsePercent, d.wrongPercent);
    default:
      return (
        <Words title={t.inDetails} mute={value == null}>
          {value == null ? t.none : say}
        </Words>
      );
  }
}

function linkLines(
  view: Doc,
  of: string | null,
  id: string,
  link: Connection,
): Line[] {
  const line = (key: string, label: string, say: string, cell: ReactNode) => ({
    ...{ key, label, say, cell, section: d.travel },
  });
  const change = (key: string, recipe: (it: Connection) => void) =>
    changeAt(of, `${id}.${key}`, ({ connections }) => {
      const now = connections?.[id];
      if (now) recipe(now);
    });
  const fleet = view.model.blocks[link.movedBy ?? ""]?.name;
  const by = link.belt ? d.belt : (fleet ?? d.itself);
  const length = linkLength(view, id);
  const isTyped = link.distance?.mode === "typed";
  const metres = showQuantity({ ...length, value: +length.value.toFixed(2) });
  const speed = showQuantity(link.speed ?? STANDARD_SPEED);
  return [
    line("movedBy", d.movedBy, by, <Words title={t.inDetails}>{by}</Words>),
    line(
      ...(["distance", d.distanceFrom, metres] as const),
      isTyped ? (
        <TextCell
          label={d.distanceFrom}
          value={metres}
          change={(typed) => {
            const next = parseQuantity(typed, "length");
            if (!next) return d.wrongQuantity(examples.length);
            change("length", (it) => {
              it.distance = { mode: "typed", length: next };
            });
            return null;
          }}
        />
      ) : (
        <Words title={d.drawn}>{metres}</Words>
      ),
    ),
    ...(fleet
      ? []
      : [
          line(
            ...(["speed", d.speed, speed] as const),
            <TextCell
              label={d.speed}
              value={speed}
              change={(typed) => {
                const next = parseQuantity(typed, "speed");
                if (!next) return d.wrongQuantity(examples.speed);
                change("speed", (it) => {
                  it.speed = next;
                });
                return null;
              }}
            />,
          ),
        ]),
    ...(fleet || link.belt
      ? []
      : [
          line(
            ...([
              "maxMoving",
              d.maxMoving,
              `${link.maxMoving ?? d.noLimit}`,
            ] as const),
            <TextCell
              label={d.maxMoving}
              blank={d.noLimit}
              value={link.maxMoving == null ? "" : `${link.maxMoving}`}
              change={(typed) => {
                const next = typed.trim() ? parseCount(typed, 1) : null;
                if (typed.trim() && next === null) return d.wrongCount(1);
                change("maxMoving", (it) => {
                  it.maxMoving = next;
                });
                return null;
              }}
            />,
          ),
        ]),
  ];
}
