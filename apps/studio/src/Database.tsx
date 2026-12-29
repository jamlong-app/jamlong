// The Database tab: tables of data that are saved with the model.
import { columnKinds, showCell, usersOf } from "@jamlong/document";
import type { Column, ColumnKind } from "@jamlong/schema-types";
import { useState } from "react";
import { DefinitionDetails, HeadButton, SidePanel } from "./DefinitionDetails";
import { ChoiceField, Notes, Section, TextField } from "./DetailsPanel";
import { define, listed, nameOfUser } from "./define";
import { SlidingMark } from "./motion";
import { Arrow, arrows } from "./ObjectsPanel";
import { PageTable, type Row, TextCell, Words } from "./PageTable";
import { LineIcon } from "./PageTabs";
import { useStudio } from "./store";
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

const icons = {
  base: "M3 4.500c0-1.200 2.700-2 6-2s6 .8 6 2-2.700 2-6 2-6-.8-6-2zM3 4.500v9c0 1.200 2.700 2 6 2s6-.8 6-2v-9M3 9c0 1.200 2.700 2 6 2s6-.8 6-2",
  table: "M2.500 3h13v12h-13zM2.500 7h13M7 7v8M2.500 11h13",
  key: "M6.500 8.500a3 3 0 1 0-.01 0M8.500 8 15 14.500M12 11.500l-1.500 1.500",
  column: "M6 3h6v12H6z",
};

/** All tables with their columns. */
export function DatabaseTree() {
  const root = useStudio((s) => s.root);
  const picks = useStudio((s) => s.picks);
  const column = useStudio((s) => s.column);
  const [find, setFind] = useState("");
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const chosen = chosenTable({ root, picks, column });
  const word = find.trim().toLowerCase();
  const has = (name: string) => name.toLowerCase().includes(word);
  const tables = Object.entries(root.model.tables ?? {}).flatMap(([id, it]) => {
    const columns = it.columns ?? [];
    const found = has(it.name) ? columns : columns.filter((c) => has(c.name));
    return has(it.name) || found.length > 0 ? [{ id, it, found }] : [];
  });
  // Only the table that is open shows its columns by itself.
  const isOpen = (id: string) =>
    word !== "" || (folds[id] ?? (id === "" || id === chosen.id));
  const leaf = (props: {
    id: string;
    level: number;
    name: string;
    icon: string;
    note?: string;
    isOn: boolean;
    folds: boolean;
    pick: () => void;
  }) => {
    const { id, level, name, icon, note, isOn, folds: canFold, pick } = props;
    const open = isOpen(id);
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
          ...{ isOn: !chosen.table, folds: tables.length > 0 },
          pick: () => openTable(null),
        })}
        {isOpen("") &&
          tables.flatMap(({ id, it, found }) => [
            leaf({
              ...{ id, level: 2, name: it.name, icon: icons.table },
              isOn: chosen.id === id && !chosen.column,
              folds: found.length > 0,
              pick: () => openTable(id),
            }),
            ...(isOpen(id)
              ? found.map((c) =>
                  leaf({
                    ...{ id: `${id}/${c.id}`, level: 3, name: c.name },
                    ...{ icon: c.key ? icons.key : icons.column, folds: false },
                    note: t.kinds[holdsOf(c)].toLowerCase(),
                    isOn: chosen.id === id && chosen.column?.id === c.id,
                    pick: () => openTable(id, c.id),
                  }),
                )
              : []),
          ])}
      </div>
      {word && tables.length === 0 && (
        <p className="mute side-note">{text.definitions.noMatch}</p>
      )}
    </nav>
  );
}

export function DatabasePage() {
  const root = useStudio((s) => s.root);
  const picks = useStudio((s) => s.picks);
  const column = useStudio((s) => s.column);
  const tab = useStudio((s) => s.dataTab);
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
      about={t.made}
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
      actions={<Button name={t.addColumn} run={() => addColumn(id)} />}
    />
  );
}

const MOST_DRAWN = 200;

function RowsTable({ id }: { id: string }) {
  const root = useStudio((s) => s.root);
  const pageFind = useStudio((s) => s.pageFind);
  const wrong = useWrong(id);
  const table = root.model.tables?.[id];
  const columns = table?.columns ?? [];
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
        ...columns.map((it, i) => (
          <TextCell
            key={it.id}
            label={t.cell(it.name, at + 1)}
            value={showCell(holdsOf(it), cells[i] ?? "")}
            wrong={wrong(`rows.${at}.${it.id}`)}
            change={(typed) => setCell(id, at, i, typed)}
          />
        )),
        <button
          key="remove"
          type="button"
          className="button"
          aria-label={t.removeRow(at + 1)}
          title={t.removeRow(at + 1)}
          onClick={() => removeRow(id, at)}
        >
          ✕
        </button>,
      ],
    }),
  );
  return (
    <PageTable
      {...{ title: table?.name ?? "", rows, find: t.findRow, isFound: true }}
      about={t.count(found.length, found.length > MOST_DRAWN)}
      tabs={<Tabs />}
      least={90 + columns.length * 120}
      columns={[
        { name: "#", width: "48px" },
        ...columns.map((it) => ({
          ...{ name: it.name, note: t.kinds[holdsOf(it)].toLowerCase() },
          width: "minmax(110px, 1fr)",
        })),
        { name: "", width: "36px" },
      ]}
      empty={t.noRowsYet}
      selected={null}
      actions={<Button name={t.addRow} run={() => addRow(id)} />}
    />
  );
}

/* Details */

export function DatabaseDetails() {
  const root = useStudio((s) => s.root);
  const picks = useStudio((s) => s.picks);
  const picked = useStudio((s) => s.column);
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

/** Rows from a file, in place of those of the table. */
export const TableRows = ({ id }: { id: string }) => (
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

function ColumnDetails({ id, column }: { id: string; column: Column }) {
  const root = useStudio((s) => s.root);
  const wrong = useWrong(id)(`columns.${column.id}`);
  const table = root.model.tables?.[id];
  const key = table?.columns?.find((it) => it.key);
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
        <HeadButton
          label={text.commands.delete}
          icon="remove"
          run={() => removeColumn(id, column.id)}
        />
      }
    >
      {wrong && (
        <p role="alert" className="side-note bad">
          {wrong}
        </p>
      )}
      <Section name={text.definitions.general}>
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
