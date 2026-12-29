// The table in the middle of Definitions and Database.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { endStep, set, useStudio } from "./store";
import { text } from "./strings";

const t = text.definitions;

export interface Column {
  name: string;
  /** What it means, or its data type. */
  title?: string | undefined;
  note?: string;
  /** As in CSS, such as `minmax(120px, 1fr)`. */
  width: string;
}

export interface Row {
  id: string;
  /** What Find looks at. */
  words: string;
  cells: ReactNode[];
  /** A header over the rows after it, in place of cells. */
  head?: ReactNode;
}

export function PageTable(props: {
  title: string;
  about?: string | undefined;
  /** Of the field to search in. Without it there is none. */
  find?: string;
  columns: Column[];
  rows: Row[];
  /** What it says without any row. */
  empty: string;
  selected: string | null;
  select?: (id: string) => void;
  /** Before Find. */
  tools?: ReactNode;
  /** Buttons after Find. */
  actions?: ReactNode;
  /** Beside the title. */
  tabs?: ReactNode;
  /** Pixels below which it scrolls sideways. */
  least?: number;
  /** Over the table, and scrolls with it. */
  above?: ReactNode;
  /** Below the table. */
  children?: ReactNode;
  /** Whether the rows are searched already. */
  isFound?: boolean;
}) {
  const { title, about, find, columns, rows, empty, selected } = props;
  const { select, actions, tabs, least = 480, children, isFound } = props;
  const { tools, above } = props;
  const pageFind = useStudio((it) => it.pageFind);
  const notice = useStudio((it) => it.notice);
  const word = find ? pageFind.trim().toLowerCase() : "";
  const shown =
    word && !isFound
      ? rows.filter((it) => it.words.toLowerCase().includes(word))
      : rows;
  const grid = { gridTemplateColumns: columns.map((it) => it.width).join(" ") };
  const table = useRef<HTMLDivElement>(null);
  // A new line is at the end, which can be out of sight.
  useEffect(() => {
    if (!selected) return;
    const row = table.current?.querySelector("[aria-selected=true]");
    row?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);
  return (
    <main className="panel page" aria-label={title}>
      <div className="page-head">
        <h2 className="cut">{title}</h2>
        {about && <span className="mute cut">{about}</span>}
        {tabs}
        <span className="grow" />
        {tools}
        {find && (
          <input
            type="search"
            className="field"
            aria-label={find}
            placeholder={find}
            autoComplete="off"
            value={pageFind}
            onChange={(event) => set({ pageFind: event.target.value })}
          />
        )}
        {actions}
      </div>
      {notice && (
        <div className="page-note" role="status">
          <span className="grow">{notice}</span>
          <button
            type="button"
            className="button"
            onClick={() => set({ notice: "" })}
          >
            {t.close}
          </button>
        </div>
      )}
      <div className="page-body">
        {above}
        {/* biome-ignore lint/a11y/useSemanticElements: rows of a table element cannot share columns as a grid. */}
        <div
          hidden={columns.length === 0}
          role="grid"
          aria-label={title}
          ref={table}
          style={{ minWidth: least }}
        >
          {/* biome-ignore lint/a11y/useSemanticElements: as above. */}
          {/* biome-ignore lint/a11y/useFocusableInteractive: its fields are. */}
          <div role="row" className="line head" style={grid}>
            {columns.map((it, i) => (
              // biome-ignore lint/a11y/useSemanticElements: as above.
              // biome-ignore lint/a11y/useFocusableInteractive: as above.
              <span key={i} role="columnheader" title={it.title}>
                {it.name}
                {it.note && <span className="mute"> {it.note}</span>}
              </span>
            ))}
          </div>
          {shown.map((row) =>
            row.head ? (
              <div key={row.id}>{row.head}</div>
            ) : (
              // biome-ignore lint/a11y/useSemanticElements: as above.
              // biome-ignore lint/a11y/useFocusableInteractive: as above.
              // biome-ignore lint/a11y/useKeyWithClickEvents: focus in one of its fields selects it.
              <div
                key={row.id}
                role="row"
                className="line"
                style={grid}
                aria-selected={row.id === selected}
                onClick={() => row.id !== selected && select?.(row.id)}
                onFocus={() => row.id !== selected && select?.(row.id)}
              >
                {row.cells.map((cell, i) => (
                  // biome-ignore lint/a11y/useSemanticElements: as above.
                  // biome-ignore lint/a11y/useFocusableInteractive: as above.
                  <div key={i} role="gridcell">
                    {cell}
                  </div>
                ))}
              </div>
            ),
          )}
        </div>
        {shown.length === 0 && (
          <p className="mute empty-table">{word ? t.noMatch : empty}</p>
        )}
      </div>
      {children}
    </main>
  );
}

/** Words in a cell that cannot be typed there. */
export function Words(props: {
  children: ReactNode;
  title?: string | undefined;
  mute?: boolean;
  bad?: boolean;
  strong?: boolean;
  color?: string | undefined;
}) {
  const { children, title, mute, bad, strong, color } = props;
  const looks = [mute && "mute", bad && "bad", strong && "strong"];
  return (
    <span
      className={["cell", ...looks].filter(Boolean).join(" ")}
      title={title ?? (typeof children === "string" ? children : undefined)}
      style={color ? { color } : undefined}
    >
      {children}
    </span>
  );
}

/** A cell to type in. What is typed stays until it loses the focus. */
export function TextCell(props: {
  label: string;
  value: string;
  /** Takes over a value, or returns why it cannot. */
  change: (value: string) => string | null;
  blank?: string | undefined;
  /** What is wrong with the value that it has. */
  wrong?: string | null | undefined;
  title?: string | undefined;
  strong?: boolean;
  mute?: boolean;
}) {
  const { label, value, change, blank, title, strong, mute } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const [own, setOwn] = useState<string | null>(null);
  const wrong = own ?? props.wrong ?? null;
  const looks = [mute && "mute", strong && "strong"].filter(Boolean);
  return (
    <input
      className={["cell", ...looks].join(" ")}
      autoComplete="off"
      spellCheck={false}
      aria-label={label}
      aria-invalid={wrong !== null}
      title={wrong ?? title ?? (value || undefined)}
      placeholder={blank}
      value={draft ?? value}
      onChange={(event) => {
        setDraft(event.target.value);
        setOwn(change(event.target.value));
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      onBlur={() => {
        setDraft(null);
        setOwn(null);
        endStep();
      }}
    />
  );
}
