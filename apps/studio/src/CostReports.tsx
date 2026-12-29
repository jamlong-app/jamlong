// The page of the reports on costs, and their charts.
import { currencyOf, titleOf } from "@jamlong/document";
import type { CostBridge, CostReports } from "@jamlong/engine-host";
import { type ReactNode, useEffect, useState } from "react";
import { AmountCell, type Item, PopList, ShowIn } from "./Amounts";
import { choosePlace, useChosenPlace } from "./Costs";
import { saveTable } from "./export";
import {
  type Bar,
  bridgeOn,
  type Cell,
  type Chart,
  type Column,
  type Report,
  reportOn,
  tableOf,
} from "./findings";
import { PageTable, type Row, Words } from "./PageTable";
import {
  cash,
  cashChange,
  type Ended,
  endedRuns,
  isCosting,
  placeKey,
  useCosts,
  worthBetween,
} from "./pricing";
import { findPlace } from "./scope";
import { engine, get, type ReportKind, set, useStudio } from "./store";
import { text } from "./strings";

const r = text.costs.reports;

export function ReportPage({ tabs }: { tabs: ReactNode }) {
  const kind = useStudio((s) => s.report);
  const isAny = useStudio((s) => isCosting(s.root));
  const costs = useCosts();
  if (!isAny) return <NoReport {...{ tabs }} why={r.noCosts} />;
  if (kind === "bridge") return <CompareRuns {...{ tabs }} />;
  if (!costs) return <NoReport {...{ tabs }} why={r.noRun} isKept />;
  return <OneRun {...{ tabs, costs, kind }} />;
}

/** Nothing to report on yet. The other reports can still be chosen. */
function NoReport(props: { tabs: ReactNode; why: string; isKept?: boolean }) {
  const { tabs, why, isKept } = props;
  return (
    <PageTable
      title={text.costs.section}
      {...{ tabs, columns: [], rows: [], selected: null }}
      above={isKept && <Kinds />}
      empty={why}
    />
  );
}

function Kinds() {
  const open = useStudio((s) => s.report);
  const all = Object.keys(r.kinds) as ReportKind[];
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lie in a row in every browser.
    <div className="report-kinds" role="group" aria-label={r.label}>
      {all.map((kind) => (
        <button
          key={kind}
          type="button"
          className="button"
          aria-pressed={kind === open}
          title={r.kinds[kind][1]}
          onClick={() => set({ report: kind })}
        >
          {r.kinds[kind][0]}
        </button>
      ))}
    </div>
  );
}

function OneRun(props: {
  tabs: ReactNode;
  costs: CostReports;
  kind: Exclude<ReportKind, "bridge">;
}) {
  const { tabs, costs, kind } = props;
  // Amounts are written in the currency that is shown.
  useStudio((s) => s.showIn);
  const { root, frame } = useStudio();
  const report = reportOn(kind, costs, {
    ...{ root, time: frame.time },
    isAtEnd: frame.status === "finished",
  });
  return <ReportTable {...{ tabs, report, costs }} />;
}

/** The two latest scenarios, or those that somebody chose. */
function CompareRuns({ tabs }: { tabs: ReactNode }) {
  const { pair, root, scenarios, runs } = useStudio();
  useStudio((s) => s.showIn);
  const [bridge, setBridge] = useState<{ of: string; it: CostBridge } | null>(
    null,
  );
  const all = endedRuns();
  const pick = (id: string | undefined) => all.find(({ run }) => run.id === id);
  const after = pick(pair.after) ?? all[0];
  const before = pick(pair.before) ?? all.find((it) => it !== after);
  const worth =
    before && after ? worthBetween(before.run.doc, after.run.doc) : null;
  const of = `${before?.run.id} ${after?.run.id} ${worth}`;
  useEffect(() => {
    if (!before || !after || worth === null) return;
    let isOld = false;
    engine.compareCosts(before.costs, after.costs, worth).then((it) => {
      if (it && !isOld) setBridge({ of, it });
    });
    return () => {
      isOld = true;
    };
    // A run that was counted again is in another list.
  }, [of, runs, scenarios]);
  const nameOf = (it: Ended) => currencyOf(it.run.doc.model)?.name ?? "";
  const why =
    !before || !after
      ? r.bridge.none
      : worth === null
        ? r.bridge.noRate(nameOf(before), nameOf(after))
        : null;
  const report =
    before && after && bridge?.of === of
      ? bridgeOn(before, after, bridge.it)
      : null;
  const list = (side: "before" | "after", now: Ended): ReactNode => (
    <span className="legend">
      {side === "before" ? r.from : r.to}
      <PopList
        title={r.chooseRun}
        className="button soft"
        items={all.map(
          ({ run, label, total }): Item => ({
            ...{ key: run.id, name: label, isOn: run === now.run },
            note: cash(run.doc.model, total),
            run: () => set({ pair: { ...get().pair, [side]: run.id } }),
          }),
        )}
      >
        {now.label}
      </PopList>
    </span>
  );
  const empty: Report = {
    ...{ keys: [], finding: why ?? "", chart: null, heads: [], rows: [] },
    hasTotal: false,
  };
  return (
    <ReportTable
      {...{ tabs, report: report ?? empty }}
      model={after?.run.doc.model ?? root.model}
      pair={
        before &&
        after && (
          <>
            {list("before", before)}
            {list("after", after)}
          </>
        )
      }
    />
  );
}

function ReportTable(props: {
  tabs: ReactNode;
  report: Report;
  costs?: CostReports;
  model?: ReturnType<typeof get>["root"]["model"];
  /** The buttons that choose two runs. */
  pair?: ReactNode;
}) {
  const { tabs, report, costs, pair } = props;
  const root = useStudio((s) => s.root);
  const kind = useStudio((s) => s.report);
  const model = props.model ?? root.model;
  const chosen = useChosenPlace();
  const { heads, hasTotal, keys, finding, chart } = report;
  const placeOf = (id: string) => {
    const place = findPlace(root, id);
    return place && placeKey(place.of, place.id);
  };
  const say = (cell: Cell, key: number, strong: boolean) => {
    if (typeof cell === "string") {
      return (
        <Words key={key} {...{ strong }}>
          {cell}
        </Words>
      );
    }
    if (typeof cell === "number") {
      const isNone = Math.abs(cell) < 0.005;
      return (
        <Words key={key} {...{ strong }} mute={isNone}>
          {isNone ? "–" : cash(model, cell)}
        </Words>
      );
    }
    if ("change" in cell) {
      const { change } = cell;
      const color =
        change > 0.005
          ? "var(--err)"
          : change < -0.005
            ? "var(--out)"
            : undefined;
      return (
        <Words key={key} {...{ strong, color }}>
          {cashChange(model, change)}
        </Words>
      );
    }
    const place = findPlace(root, cell.budget);
    if (!place) return <Words key={key}>{""}</Words>;
    return (
      <AmountCell
        key={key}
        {...place}
        field="budget"
        label={r.budget.fieldOf(titleOf(root, cell.budget))}
        help={r.budget.tip}
        blank={r.budget.noBudget}
      />
    );
  };
  // A subsystem with several copies has the same place more than once.
  const selected =
    report.rows.find(({ id }) => placeOf(id) === chosen)?.id ?? null;
  const rows = report.rows.map(({ id, cells }, i): Row => {
    const isTotal = hasTotal && i === report.rows.length - 1;
    // Lines without an object still need an ID, which selects nothing.
    return {
      ...{ id: id || `line ${i}`, words: "" },
      cells: cells.map((cell, k) => say(cell, k, k === 0 || isTotal)),
    };
  });
  const choose = (id: string) => {
    const place = placeOf(id);
    if (place) choosePlace(place);
  };
  const budgetOf = (id: string) =>
    costs?.budget?.rows.find((it) => it.id === id)?.budget ?? null;
  const [name, about] = r.kinds[kind];
  const isEmpty = report.rows.length === 0;
  return (
    <PageTable
      title={text.costs.section}
      {...{ tabs, rows, selected }}
      select={choose}
      least={Math.max(560, 170 + 100 * (heads.length - 1))}
      tools={<ShowIn />}
      actions={
        <button
          type="button"
          className="button soft"
          title={r.saveTip}
          disabled={isEmpty}
          onClick={() =>
            saveTable(
              `${text.costs.section} ${name.toLowerCase()}`,
              tableOf({ ...root, model }, get().showIn, report, budgetOf),
            )
          }
        >
          {r.save}
        </button>
      }
      columns={heads.map((name, i) => ({
        ...{ name },
        width: i === 0 ? "minmax(170px, 1.6fr)" : "minmax(92px, 1fr)",
      }))}
      empty=""
      above={
        <section className="report" aria-label={r.table}>
          <Kinds />
          {finding && <h3>{finding}</h3>}
          <p className="mute">{about}</p>
          {(pair || keys.length > 0) && (
            <div className="keys">
              {pair}
              {keys.map(({ name, color, is = "area" }) => (
                <span className="legend mute" key={name}>
                  <span
                    className={is === "area" ? "swatch" : `swatch ${is}`}
                    style={{ background: color }}
                  />
                  {name}
                </span>
              ))}
            </div>
          )}
          {chart && (
            <ReportChart
              {...{ chart, choose }}
              isOn={(id) => placeOf(id) === chosen}
            />
          )}
        </section>
      }
    />
  );
}

interface Chosen {
  choose: (id: string) => void;
  isOn: (id: string) => boolean;
}

/** Bars that lie, with the pieces that they are made of. */
export function Bars(props: Chosen & { bars: Bar[]; label: string }) {
  const { bars, label, choose, isOn } = props;
  return (
    <ul className="cost-bars" aria-label={label}>
      {bars.map(({ id, name, all, pieces, mark }) => {
        const say = r.saying(name, pieces.map(({ say }) => say).join(", "));
        return (
          <li key={`${id} ${name}`}>
            <button
              type="button"
              className="button"
              title={say}
              aria-label={say}
              aria-pressed={isOn(id)}
              onClick={() => choose(id)}
            >
              <span className="cut">{name}</span>
              <span className="pieces">
                {pieces.map(({ color, wide }) => (
                  <span
                    key={color}
                    style={{ width: `${wide}%`, background: color }}
                  />
                ))}
                {mark !== undefined && (
                  <span className="mark" style={{ left: `${mark}%` }} />
                )}
              </span>
              <span>{all}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ReportChart(props: Chosen & { chart: Chart }) {
  const { chart, choose, isOn } = props;
  if (chart.is === "bars") {
    return <Bars bars={chart.bars} label={r.chart} {...{ choose, isOn }} />;
  }
  if (chart.is === "columns") {
    const { columns, line } = chart;
    const wide = 100 / columns.length;
    const middle = (i: number) => (i + 0.5) * wide;
    return (
      <div className="cost-plot">
        <div className="field-of">
          {line && (
            <span className="rule" style={{ bottom: "80%" }}>
              <span className="mute">80%</span>
            </span>
          )}
          {columns.map((it: Column, i) => (
            <button
              key={`${it.id} ${it.name}`}
              type="button"
              title={it.say}
              aria-label={it.say}
              style={{
                left: `${i * wide + wide * 0.22}%`,
                width: `${wide * 0.56}%`,
                bottom: `${it.from}%`,
                height: `${it.high}%`,
                background: it.color,
              }}
              onClick={() => it.id && choose(it.id)}
            />
          ))}
          {columns.map((it, i) => (
            <span
              key={`${it.id} ${it.name}`}
              className="value"
              aria-hidden="true"
              style={{ left: `${middle(i)}%`, bottom: `${it.from + it.high}%` }}
            >
              {it.value}
            </span>
          ))}
          {line && (
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              <path
                d={`M${line
                  .map(({ at }, i) => `${middle(i).toFixed(2)} ${100 - at}`)
                  .join("L")}`}
              />
            </svg>
          )}
          {line?.map(({ at, say }, i) => (
            <span
              key={i}
              className="point"
              aria-hidden="true"
              style={{ left: `${middle(i)}%`, bottom: `${at}%` }}
            >
              {say && <strong>{say}</strong>}
            </span>
          ))}
        </div>
        <div className="under mute" aria-hidden="true">
          {columns.map(({ id, name }, i) => (
            <span
              key={`${id} ${name}`}
              className="cut"
              style={{ left: `${i * wide}%`, width: `${wide}%` }}
            >
              {name}
            </span>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="cost-plot">
      <div className="field-of">
        <span className="rule high" style={{ bottom: `${chart.highAt}%` }}>
          <span className="mute">{chart.high}</span>
        </span>
        <svg
          role="img"
          aria-label={r.chart}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          {chart.areas.map(({ color, path }) => (
            <path
              key={color}
              className="layer"
              d={path}
              style={{ fill: color }}
            />
          ))}
        </svg>
      </div>
      <div className="under mute" aria-hidden="true">
        {chart.ticks.map(({ at, say }) => (
          <span
            key={at}
            style={{ left: `${at}%`, transform: `translateX(-${at}%)` }}
          >
            {say}
          </span>
        ))}
      </div>
    </div>
  );
}
