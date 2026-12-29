// The Database tab: tables of data that are saved with the model.
import { columnKinds, type Doc, showCell, usersOf } from "@jamlong/document";
import type { OutsideColumn, OutsideTable } from "@jamlong/engine-host/data";
import type {
  Column,
  ColumnKind,
  CopyOf,
  Database,
  Table,
} from "@jamlong/schema-types";
import { useState } from "react";
import { DefinitionDetails, HeadButton, SidePanel } from "./DefinitionDetails";
import { ChoiceField, Notes, Section, TextField } from "./DetailsPanel";
import { define, listed, nameOfUser } from "./define";
import { SlidingMark } from "./motion";
import { Arrow, arrows } from "./ObjectsPanel";
import {
  chosenFar,
  copiesOf,
  copyAgain,
  copyIn,
  filesOf,
  openFar,
  reopen,
  showOriginal,
} from "./outside";
import { PageTable, type Row, TextCell, Words } from "./PageTable";
import { LineIcon } from "./PageTabs";
import { set, useStudio } from "./store";
import { text } from "./strings";
import {
  addColumn,
  addFromFile,
  addRow,
  changeColumn,
  changeHolds,
  chosenTable,
  fillsKey,
  holdsOf,
  openTable,
  refillFromFile,
  removeColumn,
  removeRow,
  renameColumn,
  sayFills,
  setCell,
  setDefault,
  setFills,
  setKey,
  setRequired,
} from "./tables";

const t = text.database;
const o = text.outside;

const icons = {
  base: "M3.500 2.500h7l4 4v9h-11zM10.500 2.500v4h4",
  table: "M2.500 3h13v12h-13zM2.500 7h13M7 7v8M2.500 11h13",
  key: "M6.500 8.500a3 3 0 1 0-.01 0M8.500 8 15 14.500M12 11.500l-1.500 1.500",
  column: "M6 3h6v12H6z",
  far: "M3 4.500c0-1.200 2.700-2 6-2s6 .8 6 2-2.700 2-6 2-6-.8-6-2zM3 4.500v9c0 1.200 2.700 2 6 2s6-.8 6-2v-9M3 9c0 1.200 2.700 2 6 2s6-.8 6-2",
  plug: "M6 2v4M12 2v4M4 6h10v3a5 5 0 0 1-10 0zM9 14v3",
};

/** All tables with their columns. */
export function DatabaseTree() {
  const root = useStudio((s) => s.root);
  const picks = useStudio((s) => s.picks);
  const column = useStudio((s) => s.column);
  const far = useStudio((s) => s.far);
  const outside = useStudio((s) => s.outside);
  const [find, setFind] = useState("");
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const other = chosenFar({ root, far, outside, column });
  const own = chosenTable({ root, picks, column });
  const chosen = other ? null : own;
  const word = find.trim().toLowerCase();
  const has = (name: string) => name.toLowerCase().includes(word);
  const tables = Object.entries(root.model.tables ?? {}).flatMap(([id, it]) => {
    const columns = it.columns ?? [];
    const found = has(it.name) ? columns : columns.filter((c) => has(c.name));
    return has(it.name) || found.length > 0 ? [{ id, it, found }] : [];
  });
  const databases = Object.entries(root.model.databases ?? {}).flatMap(
    ([id, base]) => {
      const all = (outside[id]?.tables ?? []).flatMap((it) => {
        const { name, columns } = it;
        const found = has(name) ? columns : columns.filter((c) => has(c.name));
        return has(name) || found.length > 0 ? [{ name, found }] : [];
      });
      return has(base.name) || all.length > 0 ? [{ id, base, all }] : [];
    },
  );
  const farId = (database: string, table: string) => `${database} ${table}`;
  // Only the table that is open shows its columns by itself.
  const openId = other?.table
    ? farId(other.id, other.table.name)
    : (chosen?.id ?? "");
  const isOpen = (id: string, isRoot = false) =>
    word !== "" || (folds[id] ?? (isRoot || id === openId));
  const leaf = (props: {
    id: string;
    level: number;
    name: string;
    icon: string;
    note?: string;
    isOn: boolean;
    folds: boolean;
    isRoot?: boolean;
    pick: () => void;
  }) => {
    const { id, level, name, icon, note, isOn, folds: canFold, pick } = props;
    const open = isOpen(id, props.isRoot);
    return (
      // biome-ignore lint/a11y/useFocusableInteractive: its buttons are.
      <div
        key={id}
        role="treeitem"
        aria-level={level}
        aria-selected={isOn}
        aria-expanded={canFold ? open : undefined}
        className="leaf"
        style={{ paddingLeft: 4 + (level - 1) * 14 }}
      >
        <button
          type="button"
          className="button twig"
          aria-label={t.fold(name, open)}
          style={{ visibility: canFold ? undefined : "hidden" }}
          onClick={() => setFolds({ ...folds, [id]: !open })}
        >
          <Arrow d={open ? arrows.down : arrows.right} />
        </button>
        <button type="button" className="button stem" onClick={pick}>
          <LineIcon d={icon} size={16} />
          <span className="grow cut">{name}</span>
          {note && <span className="mute">{note}</span>}
        </button>
      </div>
    );
  };
  return (
    <nav className="panel database-tree" aria-label={t.tree}>
      <div className="tree-find">
        <input
          type="search"
          className="field"
          aria-label={t.find}
          placeholder={t.find}
          autoComplete="off"
          value={find}
          onChange={(event) => setFind(event.target.value)}
        />
      </div>
      <div role="tree" aria-label={t.tree}>
        {leaf({
          ...{ id: "", level: 1, name: t.inModel, icon: icons.base },
          ...{ isOn: chosen !== null && !chosen.table, isRoot: true },
          folds: tables.length > 0,
          pick: () => openTable(null),
        })}
        {isOpen("", true) &&
          tables.flatMap(({ id, it, found }) => [
            leaf({
              ...{ id, level: 2, name: it.name, icon: icons.table },
              isOn: chosen?.id === id && !chosen.column,
              folds: found.length > 0,
              ...(it.copy && { note: o.note }),
              pick: () => openTable(id),
            }),
            ...(isOpen(id)
              ? found.map((c) =>
                  leaf({
                    ...{ id: `${id}/${c.id}`, level: 3, name: c.name },
                    ...{ icon: c.key ? icons.key : icons.column, folds: false },
                    note: t.kinds[holdsOf(c)].toLowerCase(),
                    isOn: chosen?.id === id && chosen.column?.id === c.id,
                    pick: () => openTable(id, c.id),
                  }),
                )
              : []),
          ])}
        {databases.flatMap(({ id, base, all }) => [
          leaf({
            ...{ id, level: 1, name: base.name, icon: icons.far, isRoot: true },
            ...(!outside[id] && { note: o.closed }),
            ...{
              isOn: other?.id === id && !other.table,
              folds: all.length > 0,
            },
            pick: () => openFar(id),
          }),
          ...(isOpen(id, true)
            ? all.flatMap(({ name, found }) => [
                leaf({
                  ...{ id: farId(id, name), level: 2, name, icon: icons.table },
                  isOn:
                    other?.id === id &&
                    other.table?.name === name &&
                    !other.column,
                  folds: found.length > 0,
                  pick: () => openFar(id, name),
                }),
                ...(isOpen(farId(id, name))
                  ? found.map(({ copy, ...it }) =>
                      leaf({
                        ...{ id: `${farId(id, name)}/${copy.id}`, level: 3 },
                        ...{ name: it.name, folds: false },
                        icon: it.key ? icons.key : icons.column,
                        note: t.kinds[holdsOf(copy)].toLowerCase(),
                        isOn:
                          other?.id === id &&
                          other.table?.name === name &&
                          other.column?.copy.id === copy.id,
                        pick: () => openFar(id, name, copy.id),
                      }),
                    )
                  : []),
              ])
            : []),
        ])}
      </div>
      {word && tables.length === 0 && databases.length === 0 && (
        <p className="mute side-note">{text.definitions.noMatch}</p>
      )}
      <button
        type="button"
        className="button connect-button"
        onClick={() => set({ popup: { type: "connect" } })}
      >
        <LineIcon d={icons.plug} size={18} />
        {o.connect}
      </button>
    </nav>
  );
}

export function DatabasePage() {
  const root = useStudio((s) => s.root);
  const picks = useStudio((s) => s.picks);
  const column = useStudio((s) => s.column);
  const tab = useStudio((s) => s.dataTab);
  const far = useStudio((s) => s.far);
  const outside = useStudio((s) => s.outside);
  const other = chosenFar({ root, far, outside, column });
  if (other?.table) {
    const { id, base, table } = other;
    const key = `${id} ${table.name}`;
    return tab === "rows" ? (
      <FarRows key={key} {...{ base, table }} id={id} />
    ) : (
      <FarColumns key={key} {...{ base, table }} id={id} />
    );
  }
  if (other) return <FarTables key={other.id} id={other.id} />;
  const { id, table } = chosenTable({ root, picks, column });
  if (!table) return <AllTables />;
  return tab === "rows" ? (
    <RowsTable key={id} id={id} />
  ) : (
    <ColumnsTable key={id} id={id} />
  );
}

const Button = (props: { name: string; title?: string; run: () => void }) => (
  <button
    type="button"
    className="button soft"
    title={props.title}
    onClick={props.run}
  >
    {props.name}
  </button>
);

function AllTables() {
  const root = useStudio((s) => s.root);
  const { databases = {} } = root.model;
  const hasOthers = Object.keys(databases).length > 0;
  const rows = Object.entries(root.model.tables ?? {}).map(([id, it]): Row => {
    const users = listed([...new Set(usersOf(root, id).map(nameOfUser))]);
    return {
      ...{ id, words: [it.name, it.notes, users].join(" ") },
      cells: [
        <button
          key="name"
          type="button"
          className="cell strong"
          onClick={() => openTable(id)}
        >
          {it.name}
        </button>,
        <Words key="rows">{`${it.rows?.length ?? 0}`}</Words>,
        <Words key="columns">{`${it.columns?.length ?? 0}`}</Words>,
        ...(hasOthers
          ? [
              <Words key="from" mute={!it.copy}>
                {it.copy
                  ? o.from(
                      databases[it.copy.database]?.name ?? t.gone,
                      showCell("dateTime", it.copy.at),
                    )
                  : o.madeHere}
              </Words>,
            ]
          : []),
        <Words key="users" mute>
          {users || "–"}
        </Words>,
        <Words key="notes" mute>
          {it.notes ?? ""}
        </Words>,
      ],
    };
  });
  return (
    <PageTable
      {...{ title: t.inModel, about: t.about, find: t.findTable, rows }}
      columns={[
        { name: t.columns.table, width: "minmax(140px, 1fr)" },
        { name: t.columns.rows, width: "80px" },
        { name: t.columns.columns, width: "80px" },
        ...(hasOthers
          ? [{ name: t.columns.copied, width: "minmax(180px, 2fr)" }]
          : []),
        { name: text.definitions.columns.usedBy, width: "minmax(180px, 2fr)" },
        { name: text.definitions.columns.notes, width: "minmax(120px, 1fr)" },
      ]}
      empty={t.empty}
      selected={null}
      actions={
        <>
          <Button name={t.newTable} run={() => define("table")} />
          <Button
            name={t.fromCsv}
            title={t.csvTip}
            run={() => void addFromFile()}
          />
        </>
      }
    />
  );
}

function Tabs() {
  const open = useStudio((s) => s.dataTab);
  return (
    <span className="data-tabs" data-slide>
      {(["columns", "rows"] as const).map((tab) => (
        <button
          key={tab}
          type="button"
          className="button"
          aria-pressed={tab === open}
          onClick={() =>
            useStudio.setState({ dataTab: tab, pageFind: "", column: null })
          }
        >
          {t.columns[tab]}
        </button>
      ))}
      <SlidingMark at={open} />
    </span>
  );
}

/** What is wrong with a part of a table, such as `columns.c2`. */
function useWrong(id: string) {
  const problems = useStudio((s) => s.problems);
  const own = new Map(
    problems
      .filter((it) => it.element === id && it.setting)
      .map((it) => [it.setting, it.message]),
  );
  return (setting: string) => own.get(setting) ?? null;
}

function ColumnsTable({ id }: { id: string }) {
  const root = useStudio((s) => s.root);
  const column = useStudio((s) => s.column);
  const wrong = useWrong(id);
  const table = root.model.tables?.[id];
  const all = table?.columns ?? [];
  const from = originOf(root, table);
  const tick = (label: string, isOn: boolean, set: (isOn: boolean) => void) => (
    <span className="cell">
      <input
        type="checkbox"
        aria-label={label}
        checked={isOn}
        onChange={({ target }) => set(target.checked)}
      />
    </span>
  );
  const rows = all.map((it, i): Row => {
    const fills = sayFills({ root }, it);
    // Everything but what they fill comes from the database.
    if (from !== null) {
      return structureRow(i, {
        ...{ id: it.id, name: it.name, holds: t.kinds[holdsOf(it)] },
        ...{ key: it.key === true, required: it.required === true },
        default: showCell(holdsOf(it), it.default ?? ""),
        last: fills,
        wrong: wrong(`columns.${it.id}`),
      });
    }
    const problem = wrong(`columns.${it.id}`);
    return {
      ...{ id: it.id, words: [it.name, t.kinds[holdsOf(it)], fills].join(" ") },
      cells: [
        <Words key="number" mute>{`${i + 1}`}</Words>,
        <TextCell
          key="name"
          label={text.definitions.columns.name}
          strong
          value={it.name}
          wrong={problem}
          change={(typed) => renameColumn(id, it.id, typed)}
        />,
        <Words key="holds">{t.kinds[holdsOf(it)]}</Words>,
        tick(t.columns.key, it.key === true, (on) => setKey(id, it.id, on)),
        tick(t.columns.required, it.required === true, (on) =>
          setRequired(id, it.id, on),
        ),
        <TextCell
          key="default"
          label={t.columns.default}
          value={showCell(holdsOf(it), it.default ?? "")}
          change={(typed) => setDefault(id, it, typed)}
        />,
        <Words key="fills" mute={!fills}>
          {fills || "–"}
        </Words>,
      ],
    };
  });
  return (
    <PageTable
      {...{ title: table?.name ?? "", rows, find: t.findColumn, least: 640 }}
      about={from === null ? t.made : o.copyFrom(from)}
      tabs={<Tabs />}
      columns={[
        { name: "#", width: "40px" },
        { name: t.columns.column, width: "minmax(130px, 1.3fr)" },
        { name: t.columns.holds, width: "minmax(110px, 1fr)" },
        { name: t.columns.key, title: t.tips.key, width: "50px" },
        { name: t.columns.required, title: t.tips.required, width: "80px" },
        { name: t.columns.default, title: t.tips.default, width: "100px" },
        {
          ...{ name: t.columns.fills, title: t.tips.fills },
          width: "minmax(120px, 1fr)",
        },
      ]}
      empty={t.noColumns}
      selected={column}
      select={(it) => useStudio.setState({ column: it, notice: "" })}
      actions={
        from === null ? (
          <Button name={t.addColumn} run={() => addColumn(id)} />
        ) : (
          <CopyAgain id={id} />
        )
      }
    />
  );
}

/** The database that a table is a copy from. Null for one that was made here. */
const originOf = ({ model }: Doc, table: Table | undefined) =>
  table?.copy ? (model.databases?.[table.copy.database]?.name ?? t.gone) : null;

const CopyAgain = ({ id }: { id: string }) => {
  const where = useStudio((s) => s.root.model.tables?.[id]?.copy?.where);
  return (
    <Button
      name={o.again}
      title={o.againTip}
      run={() => void copyAgain(id, where ?? "")}
    />
  );
};

/** A column that can only be read. */
const structureRow = (
  i: number,
  it: {
    id: string;
    name: string;
    holds: string;
    key: boolean;
    required: boolean;
    default: string;
    last: string;
    wrong?: string | null;
  },
): Row => ({
  ...{ id: it.id, words: [it.name, it.holds, it.last].join(" ") },
  cells: [
    <Words key="number" mute>{`${i + 1}`}</Words>,
    <Words
      key="name"
      strong
      bad={Boolean(it.wrong)}
      title={it.wrong ?? it.name}
    >
      {it.name}
    </Words>,
    <Words key="holds">{it.holds || "–"}</Words>,
    <Words key="key">{it.key ? "✓" : ""}</Words>,
    <Words key="required">{it.required ? "✓" : ""}</Words>,
    <Words key="default" mute>
      {it.default || "–"}
    </Words>,
    <Words key="last" mute={!it.last}>
      {it.last || "–"}
    </Words>,
  ],
});

const MOST_DRAWN = 200;
/** A date with its time needs more room than most values. */
const widthFor = (it: Column) =>
  holdsOf(it) === "dateTime" ? "minmax(150px, 1fr)" : "minmax(110px, 1fr)";

function RowsTable({ id }: { id: string }) {
  const root = useStudio((s) => s.root);
  const pageFind = useStudio((s) => s.pageFind);
  const wrong = useWrong(id);
  const table = root.model.tables?.[id];
  const columns = table?.columns ?? [];
  const from = originOf(root, table);
  const word = pageFind.trim().toLowerCase();
  const found = (table?.rows ?? []).flatMap((cells, at) => {
    const say = () =>
      cells
        .map((it, i) => showCell(holdsOf(columns[i] as Column), it))
        .join(" ");
    return !word || say().toLowerCase().includes(word) ? [{ cells, at }] : [];
  });
  const rows = found.slice(0, MOST_DRAWN).map(
    ({ cells, at }): Row => ({
      ...{ id: `${at}`, words: "" },
      cells: [
        <Words key="number" mute>{`${at + 1}`}</Words>,
        ...columns.map((it, i) =>
          from !== null ? (
            <Words
              key={it.id}
              bad={Boolean(wrong(`rows.${at}.${it.id}`))}
              title={wrong(`rows.${at}.${it.id}`) ?? undefined}
            >
              {showCell(holdsOf(it), cells[i] ?? "")}
            </Words>
          ) : (
            <TextCell
              key={it.id}
              label={t.cell(it.name, at + 1)}
              value={showCell(holdsOf(it), cells[i] ?? "")}
              wrong={wrong(`rows.${at}.${it.id}`)}
              change={(typed) => setCell(id, at, i, typed)}
            />
          ),
        ),
        from === null && (
          <button
            key="remove"
            type="button"
            className="button"
            aria-label={t.removeRow(at + 1)}
            title={t.removeRow(at + 1)}
            onClick={() => removeRow(id, at)}
          >
            ✕
          </button>
        ),
      ],
    }),
  );
  return (
    <PageTable
      {...{ title: table?.name ?? "", rows, find: t.findRow, isFound: true }}
      about={[
        from !== null && o.copyFrom(from),
        t.count(found.length, found.length > MOST_DRAWN),
      ]
        .filter(Boolean)
        .join(". ")}
      tabs={<Tabs />}
      least={90 + columns.length * 120}
      columns={[
        { name: "#", width: "48px" },
        ...columns.map((it) => ({
          ...{ name: it.name, note: t.kinds[holdsOf(it)].toLowerCase() },
          width: widthFor(it),
        })),
        { name: "", width: "36px" },
      ]}
      empty={t.noRowsYet}
      selected={null}
      actions={
        from === null ? (
          <Button name={t.addRow} run={() => addRow(id)} />
        ) : (
          <CopyAgain id={id} />
        )
      }
    />
  );
}

/* Outside the model */

interface Far {
  id: string;
  base: Database;
  table: OutsideTable;
}

const namesOf = (copies: [string, Table][]) =>
  listed(copies.map(([, it]) => it.name));

function FarTables({ id }: { id: string }) {
  const root = useStudio((s) => s.root);
  const open = useStudio((s) => s.outside[id]);
  const base = root.model.databases?.[id];
  if (!base) return null;
  const rows = (open?.tables ?? []).map((it): Row => {
    const copies = namesOf(copiesOf(root, id, it.name));
    return {
      ...{ id: it.name, words: it.name },
      cells: [
        <button
          key="name"
          type="button"
          className="cell strong"
          onClick={() => openFar(id, it.name)}
        >
          {it.name}
        </button>,
        <Words key="rows">{it.count.toLocaleString("en")}</Words>,
        <Words key="columns">{`${it.columns.length}`}</Words>,
        <Words key="copies" mute={!copies}>
          {copies ? o.as(copies) : o.notYet}
        </Words>,
      ],
    };
  });
  return (
    <PageTable
      {...{ title: base.name, about: o.systems[base.system], rows }}
      {...(open && { find: t.findTable })}
      columns={
        open
          ? [
              { name: t.columns.table, width: "minmax(140px, 1fr)" },
              { name: t.columns.rows, width: "80px" },
              { name: t.columns.columns, width: "80px" },
              { name: o.columns.inModel, width: "minmax(180px, 2fr)" },
            ]
          : []
      }
      empty={o.notOpen}
      selected={null}
      actions={
        !open && (
          <Button name={o.open(filesOf(base))} run={() => void reopen(id)} />
        )
      }
    />
  );
}

const CopyIn = ({ id, table }: Far) => (
  <Button name={o.copyIn} run={() => void copyIn(id, table, "")} />
);

function FarColumns(far: Far) {
  const column = useStudio((s) => s.column);
  const { base, table } = far;
  return (
    <PageTable
      {...{ title: table.name, find: t.findColumn, least: 640 }}
      about={o.onlyRead(base.name)}
      tabs={<Tabs />}
      rows={table.columns.map((it, i) =>
        structureRow(i, {
          ...{ id: it.copy.id, name: it.name, holds: it.native, key: it.key },
          ...{ required: it.required || it.key, default: it.default },
          last: t.kinds[holdsOf(it.copy)],
        }),
      )}
      columns={[
        { name: "#", width: "40px" },
        { name: t.columns.column, width: "minmax(130px, 1.3fr)" },
        { name: t.columns.holds, width: "minmax(110px, 1fr)" },
        { name: t.columns.key, title: t.tips.key, width: "50px" },
        { name: t.columns.required, title: t.tips.required, width: "80px" },
        { name: t.columns.default, title: t.tips.default, width: "120px" },
        {
          ...{ name: o.columns.inModel, title: o.inModelTip },
          width: "minmax(110px, 1fr)",
        },
      ]}
      empty={t.noColumns}
      selected={column}
      select={(it) => useStudio.setState({ column: it, notice: "" })}
      actions={<CopyIn {...far} />}
    />
  );
}

function FarRows(far: Far) {
  const pageFind = useStudio((s) => s.pageFind);
  const { base, table } = far;
  const word = pageFind.trim().toLowerCase();
  const say = (cells: string[]) =>
    cells.map((it, i) => {
      const column = table.columns[i];
      return column ? showCell(holdsOf(column.copy), it) : it;
    });
  const rows = table.first.map((it, at): Row => {
    const cells = say(it);
    return {
      ...{ id: `${at}`, words: cells.join(" ") },
      cells: [
        <Words key="number" mute>{`${at + 1}`}</Words>,
        ...cells.map((it, i) => <Words key={i}>{it}</Words>),
      ],
    };
  });
  const some = word
    ? rows.filter((it) => it.words.toLowerCase().includes(word))
    : rows;
  const { length: shown } = table.first;
  const count =
    shown < table.count
      ? o.firstOf(shown, table.count)
      : t.count(some.length, false);
  return (
    <PageTable
      {...{ title: table.name, rows: some, find: t.findRow, isFound: true }}
      about={`${o.onlyRead(base.name)}. ${count}`}
      tabs={<Tabs />}
      least={60 + table.columns.length * 120}
      columns={[
        { name: "#", width: "48px" },
        ...table.columns.map((it) => ({
          ...{ name: it.name, note: it.native.toLowerCase() },
          width: widthFor(it.copy),
        })),
      ]}
      empty={t.noRowsYet}
      selected={null}
      actions={<CopyIn {...far} />}
    />
  );
}

/* Details */

export function DatabaseDetails() {
  const root = useStudio((s) => s.root);
  const picks = useStudio((s) => s.picks);
  const picked = useStudio((s) => s.column);
  const far = useStudio((s) => s.far);
  const outside = useStudio((s) => s.outside);
  const other = chosenFar({ root, far, outside, column: picked });
  if (other) {
    const { id, base, table, column } = other;
    if (!table) return <DefinitionDetails kind="database" />;
    if (column) return <FarColumn column={column} />;
    return <FarTable key={`${id} ${table.name}`} {...{ id, base, table }} />;
  }
  const chosen = chosenTable({ root, picks, column: picked });
  const { id, table, column } = chosen;
  if (!table) {
    return (
      <SidePanel title={text.panels.details}>
        <p className="mute side-note">{text.definitions.nothing.data}</p>
      </SidePanel>
    );
  }
  if (!column) return <DefinitionDetails kind="table" />;
  return <ColumnDetails key={column.id} {...{ id, column }} />;
}

/** Where the rows are from: a database, or a file in place of those there are. */
export function TableRows({ id }: { id: string }) {
  const root = useStudio((s) => s.root);
  const table = root.model.tables?.[id];
  const from = originOf(root, table);
  if (table?.copy && from !== null) {
    return (
      <CopyOfTable key={table.copy.at} {...{ id, from }} copy={table.copy} />
    );
  }
  return (
    <Section name={t.columns.rows} color="var(--work)">
      <button
        type="button"
        className="button soft"
        title={t.refillTip}
        onClick={() => void refillFromFile(id)}
      >
        {t.refill}
      </button>
    </Section>
  );
}

/** Which rows to take. It counts when they are copied, not while it is typed. */
const Where = (props: { value: string; change: (value: string) => void }) => (
  <TextField
    label={o.where}
    help={o.whereTip}
    field="where"
    blank={o.allRows}
    value={props.value}
    change={(typed) => {
      props.change(typed);
      return null;
    }}
  />
);

function CopyOfTable(props: { id: string; from: string; copy: CopyOf }) {
  const { id, from, copy } = props;
  const [where, setWhere] = useState(copy.where ?? "");
  return (
    <Section name={o.copy} color="var(--in)" short={from}>
      <p className="mute">
        {o.copyAbout(from, copy.table, showCell("dateTime", copy.at))}
      </p>
      <Where value={where} change={setWhere} />
      <div className="row wrap">
        <Button
          name={o.again}
          title={o.againTip}
          run={() => void copyAgain(id, where)}
        />
        <Button name={o.original} run={() => showOriginal(copy)} />
      </div>
    </Section>
  );
}

function FarTable({ id, table }: Far) {
  const root = useStudio((s) => s.root);
  const [where, setWhere] = useState("");
  const copies = copiesOf(root, id, table.name);
  return (
    <SidePanel title={table.name} type={t.columns.table}>
      <Section name={o.use} color="var(--in)">
        <p className="mute">
          {copies.length > 0 ? o.already(namesOf(copies)) : o.useAbout}
        </p>
        <Where value={where} change={setWhere} />
        <div className="row wrap">
          <Button name={o.copyIn} run={() => void copyIn(id, table, where)} />
          {copies[0] && (
            <Button
              name={o.showCopy}
              run={() => openTable(copies[0]?.[0] ?? null)}
            />
          )}
        </div>
      </Section>
    </SidePanel>
  );
}

/** Lines that can only be read. */
export const Facts = ({ all }: { all: [string, string][] }) =>
  all.map(([label, value]) => (
    <div className="row" key={label}>
      <span className="label">{label}</span>
      <span className="grow fact">{value}</span>
    </div>
  ));

function FarColumn({ column }: { column: OutsideColumn }) {
  const { yes, no } = text.definitions;
  return (
    <SidePanel title={column.name} type={t.columns.column}>
      <Section name={t.columns.column}>
        <p className="mute">{o.becomes(t.kinds[holdsOf(column.copy)])}</p>
        <Facts
          all={[
            [t.columns.holds, column.native || o.none],
            [t.columns.key, column.key ? yes : no],
            [t.columns.required, column.required || column.key ? yes : no],
            [t.columns.default, column.default || o.none],
          ]}
        />
      </Section>
    </SidePanel>
  );
}

function ColumnDetails({ id, column }: { id: string; column: Column }) {
  const root = useStudio((s) => s.root);
  const wrong = useWrong(id)(`columns.${column.id}`);
  const table = root.model.tables?.[id];
  const key = table?.columns?.find((it) => it.key);
  const isCopy = originOf(root, table) !== null;
  const { yes, no } = text.definitions;
  const check = (
    label: string,
    help: string,
    isOn: boolean,
    set: (isOn: boolean) => void,
  ) => (
    <label className="check" title={help}>
      <input
        type="checkbox"
        checked={isOn}
        onChange={({ target }) => set(target.checked)}
      />
      {label}
    </label>
  );
  return (
    <SidePanel
      title={column.name}
      type={t.columns.column}
      buttons={
        !isCopy && (
          <HeadButton
            label={text.commands.delete}
            icon="remove"
            run={() => removeColumn(id, column.id)}
          />
        )
      }
    >
      {wrong && (
        <p role="alert" className="side-note bad">
          {wrong}
        </p>
      )}
      <Section name={text.definitions.general}>
        {isCopy ? (
          <Facts
            all={[
              [text.definitions.columns.name, column.name],
              [t.columns.holds, t.kinds[holdsOf(column)]],
              [t.columns.key, column.key ? yes : no],
              [t.columns.required, column.required ? yes : no],
              [
                t.columns.default,
                showCell(holdsOf(column), column.default ?? "") || o.none,
              ],
            ]}
          />
        ) : (
          <>
            <TextField
              label={text.definitions.columns.name}
              help={t.tips.name}
              field="name"
              value={column.name}
              change={(typed) => renameColumn(id, column.id, typed)}
            />
            <ChoiceField
              label={t.columns.holds}
              help={t.tips.holds}
              field="holds"
              value={holdsOf(column)}
              options={columnKinds.map((it) => [it, t.kinds[it]])}
              change={(to) => changeHolds(id, column.id, to as ColumnKind)}
            />
            {check(t.columns.key, t.tips.key, column.key === true, (on) =>
              setKey(id, column.id, on),
            )}
            {check(
              t.columns.required,
              t.tips.required,
              column.required === true,
              (on) => setRequired(id, column.id, on),
            )}
            <TextField
              label={t.columns.default}
              help={t.tips.default}
              field="default"
              value={showCell(holdsOf(column), column.default ?? "")}
              change={(typed) => setDefault(id, column, typed)}
            />
          </>
        )}
        <ChoiceField
          label={t.columns.fills}
          help={t.tips.fills}
          field="fills"
          value={fillsKey(column.fills)}
          options={[
            ["", t.fills.nothing],
            ["arrival", t.fills.arrival],
            ["type", t.fills.type],
            ...Object.entries(root.model.attributes ?? {}).map(
              ([key, it]): [string, string] => [
                fillsKey({ attribute: key }),
                t.fills.attribute(it.name),
              ],
            ),
          ]}
          change={(to) => setFills(id, column.id, to)}
        />
        <Notes
          value={column.notes ?? ""}
          change={(value) =>
            changeColumn(id, column.id, "notes", (it) => {
              if (value) it.notes = value;
              else delete it.notes;
            })
          }
        />
      </Section>
      {table && key && key !== column && (
        <Section name={text.definitions.formula}>
          <input
            className="field code"
            readOnly
            aria-label={text.definitions.formula}
            title={t.lookTip}
            value={`${table.name}[${exampleKey(table.rows?.[0]?.[table.columns?.indexOf(key) ?? 0], key)}].${column.name}`}
            onFocus={(event) => event.currentTarget.select()}
          />
        </Section>
      )}
    </SidePanel>
  );
}

const exampleKey = (value: string | undefined, key: Column) =>
  ["whole", "number"].includes(holdsOf(key))
    ? value || "1"
    : JSON.stringify(value || "…");
