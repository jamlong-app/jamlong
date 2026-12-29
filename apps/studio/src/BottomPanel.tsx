import {
  asDrawn,
  type Doc,
  dayMarks,
  findIn,
  findState,
  periodOf,
  prefixOf,
  round,
  showDuration,
  showTime,
  titleOf,
  viewOf,
} from "@jamlong/document";
import {
  describe,
  type LogKind,
  type LogLine,
  type LogQuery,
  logKinds,
} from "@jamlong/engine-host";
import type { Diagnostic } from "@jamlong/schema-types";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ShowIn } from "./Amounts";
import { Bars } from "./CostReports";
import { openProperty } from "./commands";
import { goPage } from "./define";
import { saveOutput, saveResults, saveRuns } from "./export";
import { barsOf } from "./findings";
import { followOrder } from "./follow";
import { isReadable, limitOf } from "./limits";
import { recordsTime } from "./logic";
import { Fold, SlidingMark } from "./motion";
import { Arrow, arrows } from "./ObjectsPanel";
import { cash, costKinds, isCosting, useCosts } from "./pricing";
import {
  type History,
  type Run,
  renameScenario,
  replay,
  SAMPLES,
  scenarioOf,
} from "./runs";
import { sayStatistic } from "./Statistics";
import { fullId, goTo, nameOf } from "./scope";
import {
  engine,
  get,
  type LineKind,
  set,
  showTab,
  type Tab,
  togglePanel,
  useStudio,
} from "./store";
import { text } from "./strings";

/** Holds the results, the output and the list of runs. */
export function BottomPanel() {
  const { preferences, problems, frame } = useStudio();
  const { tab } = preferences;
  const open = preferences.panels.results;
  const label = (open ? text.panels.collapse : text.panels.expand)(
    text.panels.bottom,
  );
  const errors = [...problems, ...frame.problems].filter(
    (p) => p.severity === "error",
  ).length;
  const tabs: Tab[] = ["results", "output", "runs"];
  return (
    <section className="panel" aria-label={text.panels.bottom}>
      <div className="panel-head bottom-head" data-slide>
        {tabs.map((name) => (
          <button
            key={name}
            type="button"
            className="button"
            aria-pressed={open && tab === name}
            onClick={() => showTab(name)}
          >
            {text.panels[name]}
            {name === "output" && errors > 0 && (
              <strong className="error"> {errors}</strong>
            )}
          </button>
        ))}
        <SlidingMark at={`${open} ${tab} ${errors}`} />
        <div className="tools">
          {open && tab === "results" && <ResultsTools />}
          {open && tab === "output" && <OutputTools />}
          {open && tab === "runs" && <RunTools />}
        </div>
        <button
          type="button"
          className="button"
          aria-label={label}
          title={label}
          onClick={() => togglePanel("results")}
        >
          <Arrow d={open ? arrows.down : arrows.up} size={12} />
        </button>
      </div>
      <Fold open={open}>
        {tab === "results" && <ResultsTab />}
        {tab === "output" && <OutputTab />}
        {tab === "runs" && <RunsTab />}
      </Fold>
    </section>
  );
}

/* Results */

/** The run whose totals are on show, if any. */
export function shownRun() {
  const { frame, runs, current, ended } = get();
  // While a run goes on there are no totals yet. After an edit, the last run
  // that ended stays on show.
  const isGoing = frame.status === "running" || frame.status === "paused";
  if (isGoing) return undefined;
  return (
    runs.find((it) => it.id === current?.id) ??
    runs.find((it) => it.id === ended?.run)
  );
}

function CsvButton(props: { save: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      className="button"
      title={text.csv.saveTip}
      disabled={props.disabled}
      onClick={props.save}
    >
      {text.csv.save}
    </button>
  );
}

/** Whether Results shows costs now. Without any there is no choice. */
const isOnCosts = () => get().resultsView === "costs" && isCosting(get().root);

function ResultsTools() {
  // It depends on all of the state that `shownRun` reads.
  const { root } = useStudio();
  const run = shownRun();
  const v = text.costs.view;
  const onCosts = isOnCosts();
  return (
    <>
      {isCosting(root) && (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lie in a row in every browser.
        <div className="chips" data-slide role="group" aria-label={v.label}>
          {(["orders", "costs"] as const).map((view) => (
            <button
              key={view}
              type="button"
              className="button"
              aria-pressed={(view === "costs") === onCosts}
              onClick={() => set({ resultsView: view })}
            >
              {v[view]}
            </button>
          ))}
          <SlidingMark at={`${onCosts}`} />
        </div>
      )}
      <span className="grow" />
      {onCosts && (
        <>
          <ShowIn />
          <button
            type="button"
            className="button"
            title={v.reportsTip}
            onClick={() => {
              goPage("defs", "cost");
              set({ costTab: "reports" });
            }}
          >
            {v.reports}
          </button>
        </>
      )}
      <CsvButton
        disabled={!run}
        save={() => run && saveResults(run.doc, run.results)}
      />
    </>
  );
}

/** Where the money goes, and what a finished run came to. */
function CostsView() {
  const state = useStudio();
  const { root, selected, frame } = state;
  const reports = useCosts();
  const v = text.costs.view;
  const run = shownRun();
  // After an edit nothing is counted yet, but the last run is still there.
  const ended = run?.results.costs;
  const doc = reports ? root : (run?.doc ?? root);
  const rows =
    reports?.rows ??
    ended?.rows.map(({ id, ...it }) => ({
      ...{ id, work: it.work.mean ?? 0, idle: it.idle.mean ?? 0 },
      ...{ orders: it.orders.mean ?? 0, keep: it.keep.mean ?? 0 },
      total: it.total.mean ?? 0,
    })) ??
    [];
  const used = costKinds.filter(({ key }) => rows.some((it) => it[key] > 0));
  const say = (value: number | null) =>
    value === null ? "–" : cash(run?.doc.model ?? root.model, value);
  return (
    <div className="results-body">
      <figure className="chart grow">
        <figcaption>
          <strong className="cut">{v.title}</strong>
          {used.map(({ key, color }) => (
            <span key={key} className="legend">
              <span className="swatch" style={{ background: color }} />
              {text.costs.kinds[key]}
            </span>
          ))}
        </figcaption>
        {used.length > 0 ? (
          <Bars
            bars={barsOf(doc, rows)}
            label={v.title}
            choose={(id) => set({ selected: goTo(id) })}
            isOn={(id) => selected !== null && id === fullId(selected)}
          />
        ) : (
          <p className="mute">{v.none}</p>
        )}
      </figure>
      <Totals
        {...{ run }}
        list={
          run && ended
            ? [
                [v.total, say(ended.total.mean)],
                [v.each, say(ended.each.mean)],
                [v.idle, say(ended.idle.mean)],
                [v.left, `${Math.round(run.results.left.mean ?? 0)}`],
              ]
            : []
        }
        isNone={!run || !ended || frame.status === "running"}
      />
    </div>
  );
}

/** What a run came to, with its name. */
function Totals(props: {
  run: Run | undefined;
  list: [string, ReactNode][];
  isNone?: boolean;
}) {
  const { run, list, isNone = !run } = props;
  const state = useStudio();
  const r = text.results;
  if (!run || isNone) {
    return (
      <div className="totals">
        <p className="mute">{r.none}</p>
      </div>
    );
  }
  const { doc, stopped } = run;
  return (
    <div className="totals">
      <p className="run-name">
        <strong className="cut">{scenarioOf(state, doc)}</strong>
        <span className="code mute">{run.id}</span>
      </p>
      <dl>
        {list.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mute">
        {stopped === undefined
          ? r.one
          : r.stopped(showTime(periodOf(doc.model.run), stopped, false))}
      </p>
    </div>
  );
}

function ResultsTab() {
  useStudio();
  return isOnCosts() ? <CostsView /> : <OrdersView />;
}

function OrdersView() {
  const state = useStudio();
  const { frame, selected } = state;
  const r = text.results;
  const isGoing = frame.status === "running" || frame.status === "paused";
  const last = state.ended;
  const run = shownRun();
  const history = isGoing || run === undefined ? state.history : last;
  const doc = run?.doc ?? state.root;
  const results = run?.results;
  const number = (value: number | null) => `${Math.round(value ?? 0)}`;
  const totals: [string, ReactNode][] = results
    ? [
        [r.time, showDuration(results.timeInSystem.mean)],
        [r.most, r.orders(number(results.mostWaiting.mean))],
        [
          r.busy,
          results.utilisation?.mean == null
            ? "–"
            : `${Math.round(results.utilisation.mean * 100)}%`,
        ],
        [r.left, number(results.left.mean)],
        ...(results.used
          ? [[r.used, number(results.used.mean)] as [string, string]]
          : []),
        ...(results.lost
          ? [[r.lost, number(results.lost.mean)] as [string, string]]
          : []),
        ...(results.outages ?? []).map((it): [string, string] => [
          titleOf(run?.doc ?? doc, it.id),
          r.outage(number(it.count.mean), number((it.down.mean ?? 0) * 100)),
        ]),
        ...(results.fleets ?? []).map((it): [string, string] => [
          titleOf(run?.doc ?? doc, it.id),
          r.fleet(
            number(it.trips.mean),
            showDuration(it.waitingTime.mean),
            it.heldUp && number((it.heldUp.mean ?? 0) * 100),
          ),
        ]),
        ...(results.storages ?? []).map((it): [string, string] => [
          titleOf(run?.doc ?? doc, it.id),
          r.storage(
            number(it.average.mean),
            number(it.most.mean),
            showDuration(it.stayTime.mean),
          ),
        ]),
        ...(results.belts ?? []).map((it): [string, string] => [
          titleOf(run?.doc ?? doc, it.id),
          r.belt(
            number(it.average.mean),
            number(it.most.mean),
            number((it.blocked.mean ?? 0) * 100),
          ),
        ]),
        ...(results.tallies ?? []).map((it): [string, string] => {
          const { name, block, count, value } = it;
          // The same name in two objects needs both.
          const same = results.tallies?.filter((other) => other.name === name);
          const where = titleOf(run?.doc ?? doc, block);
          const title = same?.length === 1 ? name : `${name}, ${where}`;
          if (!value) return [title, number(count.mean)];
          const from = findIn(run?.doc ?? doc, block);
          const floor = viewOf(run?.doc ?? doc, from.path);
          const average = recordsTime(floor, from.id, name)
            ? showDuration(value.mean)
            : `${round(Number((value.mean ?? 0).toPrecision(3)))}`;
          return [title, r.tally(number(count.mean), average)];
        }),
        ...(results.statistics ?? []).map((it): [string, string] => [
          titleOf(run?.doc ?? doc, it.id),
          sayStatistic(it, run?.doc ?? doc),
        ]),
        ...(results.types ?? []).map((it): [string, string] => [
          titleOf(run?.doc ?? doc, it.id),
          r.typed(number(it.left.mean), showDuration(it.timeInSystem.mean)),
        ]),
        ...asDrawn((run?.doc ?? doc).model, results.states ?? []).map(
          (it): [string, string] => [
            titleOf(run?.doc ?? doc, it.id),
            r.state(
              showDuration(it.time.mean),
              it.share.mean === null ? null : number(it.share.mean * 100),
            ),
          ],
        ),
      ]
    : [];
  return (
    <div className="results-body">
      {history && history.count > 1 ? (
        <Chart {...{ history, doc, selected }} time={isGoing} />
      ) : (
        <p className="mute grow">{r.noChart}</p>
      )}
      <Totals {...{ run }} list={totals} />
    </div>
  );
}

const HEIGHT = 100;

/** Orders waiting, being worked on and leaving, over the run. */
function Chart(props: {
  history: History;
  doc: Doc;
  selected: string | null;
  /** Whether to mark the time of the run. */
  time: boolean;
}) {
  const { history, doc, selected } = props;
  const { frame, path } = useStudio();
  const r = text.results;
  const { blocks, links, pools, rows, count } = history;
  const size = blocks.length * 3 + links.length + pools.length;
  // Nothing ever stays in these, so show the whole model there.
  const floor = viewOf(doc, path);
  const settings = floor.model.blocks[selected ?? ""]?.settings;
  const isEmpty = ["sink", "downtime"].includes(settings?.kind ?? "");
  const full = prefixOf(path) + (selected ?? "");
  // A subsystem has the sum of its inside. So has the open one, while nothing
  // in it is selected.
  const inside =
    settings?.kind === "subsystem"
      ? `${full}/`
      : selected === null || isEmpty
        ? prefixOf(path)
        : null;
  const summed = blocks.flatMap((id, i) =>
    inside !== null && id.startsWith(inside) ? [i] : [],
  );
  const [block, link, pool] = [blocks, links, pools].map((ids) =>
    inside !== null ? -1 : ids.indexOf(full),
  ) as [number, number, number];
  const name = titleOf(doc, inside ? inside.slice(0, -1) : full);
  const single =
    link >= 0
      ? blocks.length * 3 + link
      : pool >= 0
        ? blocks.length * 3 + links.length + pool
        : -1;
  const title =
    link >= 0
      ? r.chartLink(name)
      : pool >= 0
        ? (settings?.kind === "zoneStart" ? r.chartZone : r.chartPool)(name)
        : block >= 0 || inside
          ? r.chartOf(name)
          : r.chart;

  // Three lines on top of each other: work, then waiting, then outgoing.
  const layers: { name: string; color: string; top: number[] }[] = [];
  const at = (sample: number, column: number) =>
    rows[sample * size + column] ?? 0;
  const sum = (sample: number, part: number) => {
    if (block >= 0) return at(sample, block * 3 + part);
    let all = 0;
    for (const i of summed) all += at(sample, i * 3 + part);
    return all;
  };
  const samples = Array.from({ length: count }, (_, i) => i);
  if (single >= 0) {
    const top = samples.map((i) => at(i, single));
    layers.push({ name: "", color: "--work", top });
  } else {
    const parts = [
      { name: r.working, color: "--work", part: 1 },
      { name: r.waiting, color: "--in", part: 0 },
      { name: r.finished, color: "--out", part: 2 },
    ];
    let below = samples.map(() => 0);
    for (const { part, ...layer } of parts) {
      below = below.map((value, i) => value + sum(i, part));
      layers.push({ ...layer, top: below });
    }
  }
  const highest = Math.max(1, ...(layers.at(-1)?.top ?? []));
  const y = (value: number) =>
    (HEIGHT - (value / highest) * (HEIGHT - 4)).toFixed(1);
  const area = (top: number[], bottom: number[]) => {
    const steps = (list: number[], from: number) =>
      list.map((v, i) => `L${from + i} ${y(v)}`);
    const back = bottom.map((v, i) => `L${i} ${y(v)}`).reverse();
    return `M0 ${y(top[0] ?? 0)}${steps(top, 0).join("")}${back.join("")}Z`;
  };
  const period = periodOf(doc.model.run);
  const marks = dayMarks(period);
  const last = SAMPLES - 1;
  return (
    <figure className="chart grow">
      <figcaption>
        <strong className="cut">{title}</strong>
        {single < 0 &&
          layers.map((layer) => (
            <span key={layer.name} className="legend">
              <span
                className="swatch"
                style={{ background: `var(${layer.color})` }}
              />
              {layer.name}
            </span>
          ))}
      </figcaption>
      <div className="plot">
        <span className="mute highest">{highest}</span>
        <svg
          role="img"
          aria-label={`${title}. ${r.highest(highest)}`}
          viewBox={`0 0 ${last} ${HEIGHT}`}
          preserveAspectRatio="none"
        >
          {layers.map((layer, i) => (
            <path
              key={layer.color}
              d={area(layer.top, layers[i - 1]?.top ?? samples.map(() => 0))}
              fill={`var(${layer.color})`}
            />
          ))}
          <path
            d={marks
              .filter(
                ({ from, isWeek }) => from > 0 && (isWeek || period.days <= 14),
              )
              .map(({ from }) => `M${(from * last).toFixed(2)} 0V${HEIGHT}`)
              .join("")}
            className="midnight"
          />
          {props.time && (
            <path
              d={`M${(frame.time / period.length) * last} 0V${HEIGHT}`}
              className="now"
            />
          )}
        </svg>
        {period.days > 1 ? (
          <div className="day-names mute">
            {marks.map(({ day, from, name }) => (
              <span key={day} style={{ left: `${from * 100}%` }}>
                {name}
              </span>
            ))}
          </div>
        ) : (
          <div className="axis mute">
            {[0, 0.5, 1].map((share) => (
              <span key={share}>
                {showTime(period, period.length * share, false)}
              </span>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}

/* Output */

/** With the step or line, if it is about logic. */
const sayProblem = ({ element, line, message }: Diagnostic) => {
  if (!line || !element) return message;
  const { path, id } = findIn(get().root, element);
  const { logic } = viewOf(get().root, path).model.blocks[id] ?? {};
  const l = text.logic;
  const isScript = logic && "script" in logic;
  return `${(isScript ? l.atLine : l.atStep)(line)}: ${message}`;
};

const kinds: LineKind[] = ["event", "calculation", "logic", "warning", "error"];
const kindColors: Record<LineKind, string> = {
  event: "--mute",
  calculation: "--in",
  logic: "--plum",
  warning: "--warn",
  error: "--err",
};
const calculations: LogKind[] = ["nextArrival", "workTime"];
const fromLogic: LogKind[] = ["writes", "yes", "no"];
const kindOf = (kind: LogKind): LineKind =>
  calculations.includes(kind)
    ? "calculation"
    : fromLogic.includes(kind)
      ? "logic"
      : "event";
/** Lines on one page. */
const PAGE = 150;

const onlyOf = () => {
  const { output, selected, doc } = get();
  return output.only && selected && selected in doc.model.blocks
    ? fullId(selected)
    : null;
};

const shows = (kind: LineKind) => !get().output.hidden.includes(kind);
/** The lines that the filters let through. */
const queryOf = (): LogQuery => {
  const { output } = get();
  return {
    kinds: logKinds.filter((kind) => shows(kindOf(kind))),
    ...{ element: onlyOf(), find: output.find, most: PAGE + 1 },
    number: output.number ?? undefined,
  };
};

function OutputTools() {
  const { output, selected, doc, frame } = useStudio();
  const o = text.output;
  const change = (next: Partial<typeof output>) =>
    set({ output: { ...output, ...next } });
  const only = onlyOf();
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lie in a row in every browser. */}
      <div className="chips" role="group" aria-label={o.filter}>
        {kinds.map((kind) => {
          const isOn = !output.hidden.includes(kind);
          const others = output.hidden.filter((it) => it !== kind);
          return (
            <button
              key={kind}
              type="button"
              className="button chip"
              aria-pressed={isOn}
              onClick={() =>
                change({ hidden: isOn ? [...others, kind] : others })
              }
            >
              <span
                className="swatch"
                style={{ background: `var(${kindColors[kind]})` }}
              />
              {o.kinds[kind]}
            </button>
          );
        })}
      </div>
      {output.number !== null && (
        <button
          type="button"
          className="button chip"
          aria-pressed={true}
          title={o.allOrders}
          onClick={() => change({ number: null })}
        >
          {o.onlyOrder(output.number)}
        </button>
      )}
      <button
        type="button"
        className="button cut"
        aria-pressed={only !== null}
        disabled={!selected || !(selected in doc.model.blocks)}
        onClick={() => change({ only: !output.only })}
      >
        {only ? o.onlyOne(titleOf(doc, only)) : o.only}
      </button>
      <input
        type="search"
        className="field"
        aria-label={o.search}
        placeholder={o.search}
        autoComplete="off"
        value={output.find}
        onChange={(event) => change({ find: event.target.value })}
      />
      <CsvButton
        disabled={frame.status === "ready"}
        save={() => saveOutput(queryOf())}
      />
    </>
  );
}

/** The run as it was just after a line, so the line itself has happened. */
export const goToLine = ({ time }: LogLine) => {
  engine.send({ do: "pause" });
  engine.send({ do: "jump", time: time + 1e-6 });
};

type Page = Pick<LogQuery, "before" | "after">;
interface Lines {
  /** The newest first. */
  lines: LogLine[];
  /** Whether nothing comes before them, or after them. */
  isOldest: boolean;
  isNewest: boolean;
}

/** The engine gives one line more than a page has, if there is one. */
function toLines(found: LogLine[], { before, after }: Page): Lines {
  const isMore = found.length > PAGE;
  if (after !== undefined) {
    return {
      lines: isMore ? found.slice(1) : found,
      ...{ isOldest: after < 0, isNewest: !isMore },
    };
  }
  return {
    lines: found.slice(0, PAGE),
    ...{ isOldest: !isMore, isNewest: before === undefined },
  };
}

/** What the engine did up to now, the newest at the bottom. */
function OutputTab() {
  const { output, frame, doc, problems, preferences } = useStudio();
  const [shown, setShown] = useState(toLines([], {}));
  const [paged, setPaged] = useState<{ of: string; page: Page } | null>(null);
  const { lines } = shown;
  const o = text.output;
  const only = onlyOf();
  const isForward = frame.goal !== undefined;
  const isGoing = frame.status === "running" || isForward;
  const { count = 0, rate = 0 } = frame.log ?? {};
  // While it is too fast, nobody could read the lines, and they cost time.
  const wasReadable = useRef(true);
  const isReadableNow =
    !isGoing ||
    (!isForward &&
      isReadable(
        rate,
        limitOf(preferences.limits, "log"),
        wasReadable.current,
      ));
  wasReadable.current = isReadableNow;
  // A page is only about the run as it was, with the same filters.
  const about = JSON.stringify([frame.run, count, only, output]);
  const page = !isGoing && paged?.of === about ? paged.page : newest;
  const go = (to: Page) => setPaged({ of: about, page: to });
  const query = { ...queryOf(), ...page, all: !isGoing };
  // One question at a time, and always the latest one.
  const asked = useRef({ query, busy: false, again: false });
  useEffect(() => {
    const now = asked.current;
    if (!isReadableNow) {
      now.again = false;
      return;
    }
    // It may look through a whole run for an answer that nobody needs now.
    if (now.busy && now.query.all) engine.cancelReading();
    now.query = query;
    now.again = true;
    if (now.busy) return;
    now.busy = true;
    (async () => {
      while (now.again) {
        now.again = false;
        const it = now.query;
        const found = await engine.log(it);
        if (!now.again) setShown(toLines(found, it));
      }
      now.busy = false;
    })();
  }, [frame, only, output, page, isReadableNow]);

  const word = output.find.trim().toLowerCase();
  const found = [...problems, ...frame.problems].filter(
    (p) =>
      output.number === null &&
      shows(p.severity) &&
      (!only || p.element === only || p.element?.startsWith(`${only}/`)) &&
      p.message.toLowerCase().includes(word),
  );
  const period = periodOf(doc.model.run);
  const row = (
    key: string,
    time: string,
    kind: LineKind,
    who: string,
    say: string,
    go: () => void,
  ) => (
    <button
      key={key}
      type="button"
      className="line"
      title={o.goTo}
      onClick={go}
    >
      <span className="mute">{time}</span>
      <span style={{ color: `var(${kindColors[kind]})` }}>{o.kind[kind]}</span>
      <span className="cut">{who}</span>
      <span>{say}</span>
    </button>
  );
  // Whoever goes forward reads on from the top of the page.
  const box = useRef<HTMLDivElement>(null);
  const isForwards = page.after !== undefined;
  useEffect(() => {
    const it = box.current;
    if (it) it.scrollTop = isForwards ? -it.scrollHeight : 0;
  }, [isForwards, page, shown]);

  const visible = isReadableNow ? lines : [];
  const isEmpty = visible.length + found.length === 0;
  const why = !isReadableNow
    ? isForward
      ? o.isForward
      : o.tooFast(Math.round(rate))
    : frame.status === "ready"
      ? o.noRun
      : o.noMatch;
  const list = (
    <div
      ref={box}
      className={`output code ${period.days > 1 ? "with-day" : ""}`}
      role="log"
      aria-label={text.panels.output}
      aria-live="off"
    >
      {(isEmpty || !isReadableNow) && <p className="mute">{why}</p>}
      {visible.map((line) =>
        row(
          `${line.line}`,
          showTime(period, line.time),
          kindOf(line.kind),
          nameOf(line.element),
          describe(line),
          () => {
            // A state is nowhere on the floor, but the order is.
            const isState = findState(get().root.model, line.element) !== null;
            if (isState && line.number) followOrder(line.number);
            else if (!isState) {
              const id = goTo(line.element);
              if (output.number === null) set({ selected: id });
            }
            goToLine(line);
          },
        ),
      )}
      {found.map((p, i) =>
        row(
          `${i} ${p.message}`,
          o.model,
          p.severity,
          p.element ? nameOf(p.element) : "",
          sayProblem(p),
          () => {
            if (!p.element) return;
            openProperty(p.element, p.setting ?? "name", p.line ?? undefined);
          },
        ),
      )}
    </div>
  );
  return (
    <div className="output-tab">
      <OutputPages {...{ shown, count, isGoing, go }} />
      {list}
    </div>
  );
}

const newest: Page = {};

/** Which lines these are, and the way to all others. */
function OutputPages(props: {
  shown: Lines;
  /** Of the whole run. */
  count: number;
  isGoing: boolean;
  go: (page: Page) => void;
}) {
  const { shown, count, isGoing, go } = props;
  const { lines, isOldest, isNewest } = shown;
  /** How much of the run was read, while that goes on. */
  const [share, setShare] = useState<number | null>(null);
  useEffect(() => engine.onReading(setShare), []);
  const o = text.output;
  const [last, first] = [lines[0]?.line, lines.at(-1)?.line];
  const isPart = !isGoing && first !== undefined && last !== undefined;
  const button = (name: string, isEnd: boolean, page: Page) => (
    <button
      type="button"
      className="button"
      disabled={isGoing || isEnd || lines.length === 0}
      onClick={() => go(page)}
    >
      {name}
    </button>
  );
  return (
    <nav className="output-pages" aria-label={o.pages}>
      <span className="mute grow" role="status">
        {share !== null
          ? o.reading(share)
          : isPart
            ? o.part(first + 1, last + 1, count)
            : count > 0 && o.total(count)}
      </span>
      {share !== null && (
        <button
          type="button"
          className="button soft"
          onClick={() => engine.cancelReading()}
        >
          {o.cancel}
        </button>
      )}
      {button(o.oldest, isOldest, { after: -1 })}
      {button(o.older, isOldest, { before: first })}
      {button(o.newer, isNewest, { after: last })}
      {button(o.newest, isNewest, newest)}
    </nav>
  );
}

/* Runs */

const pickedRun = (): Run | undefined => {
  const { runs, picked } = get();
  return runs.find((run) => run.id === picked) ?? runs.at(-1);
};

function RunTools() {
  const { runs } = useStudio();
  const r = text.runs;
  const run = pickedRun();
  return (
    <>
      <span className="mute grow">
        {runs.length > 0 && r.count(runs.length)}
      </span>
      <button
        type="button"
        className="button"
        title={r.renameTip}
        disabled={!run}
        onClick={() => run && set({ naming: run.id, picked: run.id })}
      >
        {r.rename}
      </button>
      <button
        type="button"
        className="button"
        title={r.replayTip}
        disabled={!run}
        onClick={() => run && replay(run.id)}
      >
        {r.replay}
      </button>
      <CsvButton
        disabled={runs.length === 0}
        save={() => saveRuns((doc) => scenarioOf(get(), doc))}
      />
    </>
  );
}

const showDate = (at: number) =>
  new Date(at).toLocaleString("en-GB", {
    ...{ day: "numeric", month: "short", hour: "2-digit" },
    ...{ minute: "2-digit", second: "2-digit" },
  });

function RunsTab() {
  const state = useStudio();
  const { runs, naming, current, frame } = state;
  const r = text.runs;
  const picked = pickedRun();
  if (runs.length === 0) {
    return (
      <div className="output">
        <p className="mute">{r.none}</p>
      </div>
    );
  }
  const isAnyCost = runs.some(({ results }) => results.costs);
  const statusOf = (run: Run) => {
    const isLive =
      run.id === current?.id &&
      (frame.status === "running" || frame.status === "paused");
    if (isLive) return r.replayingNow;
    if (run.stopped === undefined) return text.status.finished;
    const period = periodOf(run.doc.model.run);
    return r.stoppedAt(showTime(period, run.stopped, false));
  };
  return (
    <div className="output">
      <table
        className={isAnyCost ? "runs has-costs" : "runs"}
        aria-label={r.list}
      >
        <thead>
          <tr>
            {[r.started, r.id, r.scenarioColumn, r.changed].map((name) => (
              <th key={name}>{name}</th>
            ))}
            <th className="number">{r.finished}</th>
            <th className="number">{r.time}</th>
            {isAnyCost && <th className="number">{r.each}</th>}
            <th>{r.status}</th>
          </tr>
        </thead>
        <tbody>
          {runs.toReversed().map((run) => {
            const { changes, results } = run;
            const say =
              changes === null ? r.first : changes.join(". ") || r.nothing;
            return (
              <tr
                key={run.id}
                aria-selected={run === picked}
                onClick={() => set({ picked: run.id })}
                onDoubleClick={() => set({ naming: run.id, picked: run.id })}
              >
                <td>
                  <button
                    type="button"
                    className="pick"
                    aria-pressed={run === picked}
                    onClick={() => set({ picked: run.id })}
                  >
                    {showDate(run.at)}
                  </button>
                </td>
                <td className="code">{run.id}</td>
                <td>
                  {naming === run.id ? (
                    <ScenarioName run={run} />
                  ) : (
                    <strong>{scenarioOf(state, run.doc)}</strong>
                  )}
                </td>
                <td className="mute" title={say}>
                  {say}
                </td>
                <td className="number">{results.left.mean}</td>
                <td className="number">
                  {showDuration(results.timeInSystem.mean)}
                </td>
                {isAnyCost && (
                  <td className="number">
                    {results.costs?.each.mean == null
                      ? "–"
                      : cash(run.doc.model, results.costs.each.mean)}
                  </td>
                )}
                <td>{statusOf(run)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ScenarioName({ run }: { run: Run }) {
  const [name, setName] = useState(scenarioOf(get(), run.doc));
  const dropped = useRef(false);
  const done = () => {
    if (!dropped.current) renameScenario(run.doc, name);
    dropped.current = true;
    set({ naming: null });
  };
  return (
    <input
      className="field"
      aria-label={text.runs.name}
      // biome-ignore lint/a11y/noAutofocus: it opens to be typed in.
      autoFocus
      maxLength={60}
      autoComplete="off"
      value={name}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setName(event.target.value)}
      onBlur={done}
      onKeyDown={(event) => {
        if (event.key === "Escape") dropped.current = true;
        if (event.key === "Enter" || event.key === "Escape") done();
        event.stopPropagation();
      }}
    />
  );
}
