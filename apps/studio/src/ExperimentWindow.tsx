// Compares variants of the model. Each scenario is a row with what it changes
// and how it came out.

import {
  type Changeable,
  changeableOf,
  changeables,
  currencyOf,
  type Doc,
  type Experiments,
  experimentsOf,
  floorOf,
  namesOf,
  numberOf,
  parseCount,
  parsePercent,
  parseQuantity,
  periodOf,
  readAmount,
  round,
  showAmount,
  showDuration,
  showQuantity,
  titleOf,
  worthOf,
} from "@jamlong/document";
import type { Evaluation, MeasureResults, Spread } from "@jamlong/engine-host";
import type { Measure, ModelTest, WeekHours } from "@jamlong/schema-types";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BlockSetting,
  ChoiceField,
  DraftInput,
  SettingRow,
  TextField,
} from "./DetailsPanel";
import {
  addRange,
  addScenario,
  cancelExperiment,
  change,
  changeTests,
  isNumber,
  keepAsTest,
  MOST_RUNS,
  MOST_SCENARIOS,
  measureKey,
  removeScenario,
  runExperiment,
  sayValue,
  setValue,
  wordsOf,
} from "./experiment";
import { saveExperiment, saveExperimentRuns } from "./export";
import { LessonPanel } from "./LessonPanel";
import { allOf } from "./parts";
import { saveReport } from "./report";
import { set, useStudio } from "./store";
import { text } from "./strings";
import { DayHours } from "./WeekFields";

const x = text.experiment;

export function ExperimentWindow() {
  const isOpen = useStudio((s) => s.popup?.type === "experiment");
  return isOpen ? <Experiment /> : null;
}

function Experiment() {
  const { root, experiment } = useStudio();
  const it = experimentsOf(root);
  const dialog = useRef<HTMLDialogElement>(null);
  const [wanted, choose] = useState(0);
  const [measure, setMeasure] = useState("timeInSystem||");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const chosen = Math.min(wanted, it.scenarios.length);
  // While new results are on their way, those of another table are of no use.
  const known = experiment.results;
  const results =
    known?.scenarios.length === it.scenarios.length + 1 ? known : null;
  const close = () => set({ popup: null });
  return (
    <dialog
      ref={dialog}
      className="popup logic experiment"
      aria-label={x.title}
      onClose={close}
    >
      <header>
        <h2 className="cut">{x.title}</h2>
        <button
          type="button"
          className="button"
          aria-label={x.back}
          onClick={close}
        >
          ✕
        </button>
      </header>
      <div className="logic-body">
        <div className="experiment-main">
          <ScenarioTable
            {...{ root, it, results, chosen, choose, measure, setMeasure }}
          />
          {results && (
            <ScenarioPictures {...{ root, it, results, chosen, measure }} />
          )}
          <ExperimentTests {...{ root, it, results, chosen, measure }} />
          {results?.scenarios.some(({ runs }) => runs > 0) && (
            <div className="logic-buttons">
              <button
                type="button"
                className="button soft"
                onClick={() => saveExperiment(root, results)}
              >
                {x.csv}
              </button>
              <button
                type="button"
                className="button soft"
                onClick={() => saveExperimentRuns(root, results)}
              >
                {x.csvRuns}
              </button>
              <button
                type="button"
                className="button soft"
                onClick={saveReport}
              >
                {text.commands.report}
              </button>
            </div>
          )}
        </div>
        <aside className="logic-side">
          <LessonPanel inExperiment />
          {chosen === 0 ? (
            <AsItIs {...{ root, it, choose }} />
          ) : (
            <ScenarioDetails
              key={chosen}
              {...{ root, it, choose }}
              number={chosen}
            />
          )}
        </aside>
      </div>
      <ExperimentControls {...{ root, it }} />
    </dialog>
  );
}

/* The table */

const useWords = (root: Doc) => useMemo(() => wordsOf(root), [root]);

function ScenarioTable(props: {
  root: Doc;
  it: Experiments;
  results: Evaluation | null;
  chosen: number;
  choose: (scenario: number) => void;
  measure: string;
  setMeasure: (key: string) => void;
}) {
  const { root, it, results, chosen, choose, measure, setMeasure } = props;
  const { show, title } = useWords(root);
  const measures = results?.measures ?? [];
  const of = measures.find((m) => measureKey(m) === measure) ?? measures[0];
  const factors = it.factors.map((factor) => ({
    id: factor.id,
    of: changeableOf(root, factor),
  }));
  const say = of ? show(of) : String;
  const signed = (value: number) =>
    `${value < 0 ? "−" : "+"}${say(Math.abs(value))}`;
  const ends = (of?.scenarios ?? []).flatMap((s) => [
    ...[s.low, s.high, s.mean].filter((v) => v !== null),
    ...(s.mean !== null && s.halfWidth !== null
      ? [s.mean - s.halfWidth, s.mean + s.halfWidth]
      : []),
  ]);
  const range = { from: Math.min(...ends), to: Math.max(...ends) };
  return (
    <div className="experiment-table">
      <table>
        <thead>
          <tr>
            <th scope="col">{x.scenario}</th>
            {factors.map(({ id, of }) => (
              <th key={id} scope="col">
                <span className="mute">{of?.object}</span>
                <br />
                {of?.spec.label}
              </th>
            ))}
            {of && (
              <>
                <th scope="col" colSpan={2}>
                  <select
                    className="field"
                    aria-label={x.measure}
                    value={measureKey(of)}
                    onChange={(event) => setMeasure(event.target.value)}
                  >
                    {measures.map((m) => (
                      <option key={measureKey(m)} value={measureKey(m)}>
                        {title(m)}
                      </option>
                    ))}
                  </select>
                </th>
                <th scope="col">{x.difference}</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {[x.asItIs, ...it.scenarios.map((s) => s.name)].map((name, i) => {
            const spread = of?.scenarios[i];
            const values = it.scenarios[i - 1]?.values ?? {};
            return (
              <tr
                key={it.scenarios[i - 1]?.id ?? "now"}
                aria-selected={i === chosen}
                onClick={() => choose(i)}
              >
                <th scope="row">
                  <button
                    type="button"
                    className="button"
                    aria-pressed={i === chosen}
                    onClick={() => choose(i)}
                  >
                    {name}
                  </button>
                </th>
                {factors.map(({ id, of }) => {
                  const own = i > 0 && id in values;
                  return (
                    <td key={id} className={own ? "" : "mute"}>
                      {of && sayValue(of, own ? values[id] : of.now, root)}
                    </td>
                  );
                })}
                {of && spread && (
                  <>
                    <td className="number">
                      <Average {...{ spread, say }} />
                    </td>
                    <td className="interval">
                      <Interval
                        {...{ spread, range, say }}
                        now={of.scenarios[0]?.mean ?? null}
                      />
                    </td>
                    <td>
                      {spread.difference && (
                        <DifferenceText {...{ spread, signed, say }} />
                      )}
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {of && <p className="mute">{x.legend}</p>}
      {it.scenarios.length === 0 && <p className="mute">{x.empty}</p>}
    </div>
  );
}

type Say = (value: number) => string;

function Average({ spread, say }: { spread: Spread; say: Say }) {
  const { mean, halfWidth } = spread;
  if (mean === null) return <span className="mute">{x.notRun}</span>;
  return (
    <>
      <strong>{say(mean)}</strong>
      {halfWidth !== null && <span className="mute"> ± {say(halfWidth)}</span>}
    </>
  );
}

function DifferenceText(props: { spread: Spread; signed: Say; say: Say }) {
  const { spread, signed, say } = props;
  const { difference: d } = spread;
  if (!d) return null;
  if (d.mean === 0 && d.halfWidth === 0) return x.same;
  return (
    <>
      <span>
        <strong>{signed(d.mean)}</strong>
        <span className="mute"> ± {say(d.halfWidth)}</span>
      </span>
      <br />
      <span className={d.isClear ? "" : "mute"}>
        {d.isClear
          ? d.mean < 0
            ? x.less
            : x.more
          : d.needed === null
            ? x.unclear
            : x.unclearYet(d.needed)}
      </span>
    </>
  );
}

const WIDE = 200;

/** The average, its interval, and where most runs lie, on one scale for all. */
function Interval(props: {
  spread: Spread;
  range: { from: number; to: number };
  now: number | null;
  say: Say;
}) {
  const { spread, range, now, say } = props;
  const { mean, halfWidth, low, high } = spread;
  if (mean === null || low === null || high === null) return null;
  const size = range.to - range.from || 1;
  const at = (value: number) => 8 + ((value - range.from) / size) * (WIDE - 16);
  const half = halfWidth ?? 0;
  return (
    <svg
      role="img"
      width={WIDE}
      height={28}
      aria-label={x.most(say(low), say(high))}
    >
      <title>{x.most(say(low), say(high))}</title>
      {now !== null && <path className="now-line" d={`M${at(now)} 0V28`} />}
      <path className="most" d={`M${at(low)} 14H${at(high)}`} />
      <path className="sure" d={`M${at(mean - half)} 14H${at(mean + half)}`} />
      <circle cx={at(mean)} cy={14} r={5} />
    </svg>
  );
}

/* Pictures of the chosen scenario */

function ScenarioPictures(props: {
  root: Doc;
  it: Experiments;
  results: Evaluation;
  chosen: number;
  measure: string;
}) {
  const { root, it, results, chosen, measure } = props;
  const { show, title } = useWords(root);
  const { measures } = results;
  const of = measures.find((m) => measureKey(m) === measure) ?? measures[0];
  const scenario = results.scenarios[chosen];
  if (!of || !scenario || scenario.runs === 0) return null;
  const name = chosen === 0 ? x.asItIs : (it.scenarios[chosen - 1]?.name ?? "");
  return (
    <div className="experiment-pictures">
      <Histogram
        {...{ of, chosen }}
        name={name}
        title={title(of)}
        say={show(of)}
      />
      <OverTime {...{ root, it, name }} scenario={scenario} />
    </div>
  );
}

const TALL = 110;
const FEW = 5;

/** How many runs came out where. All scenarios have the same scale. */
function Histogram(props: {
  of: MeasureResults;
  chosen: number;
  name: string;
  title: string;
  say: Say;
}) {
  const { of, chosen, name, title, say } = props;
  const [at, setAt] = useState<number | null>(null);
  const all = of.scenarios.flatMap((s) => s.values.filter((v) => v !== null));
  const own = (of.scenarios[chosen]?.values ?? []).filter((v) => v !== null);
  const [from, to] = [Math.min(...all), Math.max(...all)];
  if (own.length < FEW) {
    return (
      <figure>
        <figcaption>{x.spread(name)}</figcaption>
        <p className="mute">{x.fewRuns(FEW)}</p>
      </figure>
    );
  }
  const count =
    from === to
      ? 1
      : Math.min(30, Math.max(8, Math.ceil(own.length ** 0.5) * 2));
  const width = (to - from) / count || 1;
  const bins = Array.from({ length: count }, () => 0);
  for (const value of own) {
    const bin = Math.min(count - 1, Math.floor((value - from) / width));
    bins[bin] = (bins[bin] ?? 0) + 1;
  }
  const highest = Math.max(...bins);
  const wide = 360 / count;
  const sayBin = (i: number) =>
    x.bin(bins[i] ?? 0, say(from + i * width), say(from + (i + 1) * width));
  return (
    <figure>
      <figcaption>{x.spread(name)}</figcaption>
      <svg
        role="img"
        aria-label={`${title}: ${x.most(
          say(of.scenarios[chosen]?.low ?? 0),
          say(of.scenarios[chosen]?.high ?? 0),
        )}`}
        viewBox={`0 0 360 ${TALL}`}
      >
        {bins.map((n, i) => {
          const tall = (n / highest) * (TALL - 6);
          return (
            <g
              key={i}
              onPointerEnter={() => setAt(i)}
              onPointerLeave={() => setAt(null)}
            >
              <rect
                className="hit"
                {...{ x: i * wide, y: 0, width: wide, height: TALL }}
              />
              {n > 0 && (
                <rect
                  className="bar"
                  {...{ x: i * wide + 1, y: TALL - tall }}
                  {...{ width: wide - 2, height: tall, rx: 2 }}
                />
              )}
            </g>
          );
        })}
        <path className="base" d={`M0 ${TALL}H360`} />
      </svg>
      <div className="axis mute">
        <span>{say(from)}</span>
        <span>{say(to)}</span>
      </div>
      <p className="mute">{at === null ? title : sayBin(at)}</p>
    </figure>
  );
}

/** Orders in the model over time, to see when a run has settled. */
function OverTime(props: {
  root: Doc;
  it: Experiments;
  name: string;
  scenario: Evaluation["scenarios"][number];
}) {
  const { root, it, name, scenario } = props;
  const [at, setAt] = useState<number | null>(null);
  const { length } = periodOf(root.model.run);
  const { inside, warmUp } = scenario;
  const last = inside.length - 1;
  const highest = Math.max(1, ...inside);
  const y = (value: number) => TALL - (value / highest) * (TALL - 6);
  const wide = (sample: number) => (sample / last) * 360;
  const line = inside.map((v, i) => `${wide(i).toFixed(1)} ${y(v).toFixed(1)}`);
  const hours =
    warmUp === null ? 0 : round(Math.ceil((warmUp * length) / 360) / 10);
  const suggested = { value: hours, unit: "h" as const };
  const own = it.warmUp ? seconds(it.warmUp) / length : 0;
  const isSame = Math.abs(own * length - hours * 3600) < 1;
  return (
    <figure>
      <figcaption>{x.overTime(name)}</figcaption>
      <svg
        role="img"
        aria-label={x.overTime(name)}
        viewBox={`0 0 360 ${TALL}`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const share = (event.clientX - box.left) / box.width;
          setAt(Math.max(0, Math.min(last, Math.round(share * last))));
        }}
        onPointerLeave={() => setAt(null)}
      >
        {own > 0 && (
          <rect className="left-out" width={own * 360} height={TALL} />
        )}
        <path className="line" d={`M${line.join("L")}`} />
        {warmUp !== null && warmUp > 0 && (
          <path className="now-line" d={`M${warmUp * 360} 0V${TALL}`} />
        )}
        {at !== null && <circle cx={wide(at)} cy={y(inside[at] ?? 0)} r={4} />}
        <path className="base" d={`M0 ${TALL}H360`} />
      </svg>
      <div className="axis mute">
        <span>{showDuration(0)}</span>
        <span>{showDuration(length)}</span>
      </div>
      <p className="mute">
        {at !== null
          ? x.insideAt(
              round(Math.round((inside[at] ?? 0) * 10) / 10),
              showDuration((at / last) * length),
            )
          : warmUp === null
            ? x.neverSettles
            : hours === 0
              ? x.settlesAtOnce
              : x.settles(showQuantity(suggested))}
      </p>
      {hours > 0 && !isSame && (
        <button
          type="button"
          className="button soft"
          onClick={() =>
            change((e) => {
              e.warmUp = suggested;
            })
          }
        >
          {x.leaveOut(showQuantity(suggested))}
        </button>
      )}
    </figure>
  );
}

const seconds = ({ value, unit }: { value: number; unit: string }) =>
  value * ({ ms: 0.001, min: 60, h: 3600, d: 86400 }[unit] ?? 1);

/* Tests */

/** What people expect of the scenarios, and a way to expect what is there now. */
function ExperimentTests(props: {
  root: Doc;
  it: Experiments;
  results: Evaluation | null;
  chosen: number;
  measure: string;
}) {
  const { root, it, results, chosen, measure } = props;
  const { show, title, kindOf } = useWords(root);
  const [wrong, setWrong] = useState<string | null>(null);
  const tests = root.tests?.tests ?? [];
  const measures = results?.measures ?? [];
  const of = measures.find((m) => measureKey(m) === measure) ?? measures[0];
  const now = of?.scenarios[chosen];
  if (tests.length === 0 && !now) return null;
  const e = x.tests;
  const nameOf = (id?: string | null) =>
    id ? it.scenarios.find((s) => s.id === id)?.name : x.asItIs;
  const write = (of: Measure, value: number) => {
    const kind = kindOf(of);
    if (kind === "share") return `${round(value * 100)}%`;
    if (kind === "plain") return `${round(value)}`;
    if (kind === "money") {
      return showAmount(round(value), currencyOf(root.model), true);
    }
    if (value < 60) return `${round(value)} s`;
    if (value < 7200) return `${round(value / 60)} min`;
    return `${round(value / 3600)} h`;
  };
  const read = (of: Measure, typed: string) => {
    const kind = kindOf(of);
    if (kind === "share") {
      const percent = parsePercent(typed);
      return percent === null ? null : percent / 100;
    }
    if (kind === "plain") {
      const value = Number(typed.replace(",", "."));
      return Number.isFinite(value) ? value : null;
    }
    if (kind === "money") {
      const read = readAmount(root.model, typed.replaceAll(",", ""));
      const worth = worthOf(root.model, read.currency) ?? Number.NaN;
      const value = Number(read.amount || Number.NaN) * worth;
      return Number.isFinite(value) ? value : null;
    }
    const time = parseQuantity(typed, "time");
    return time && seconds(time);
  };
  const keep = () => {
    if (!of || !now || now.mean === null) return;
    // Later changes are fine as long as they stay within chance, or 5%.
    const room = Math.max(now.halfWidth ?? 0, Math.abs(now.mean) * 0.05);
    const end = (value: number) => read(of, show(of)(value)) ?? value;
    const least = Math.max(0, now.mean - room);
    const min = end(now.mean < 0 ? now.mean - room : least);
    keepAsTest(chosen, of, { min, max: end(now.mean + room) });
  };
  const field = (test: ModelTest, key: "min" | "max", label: string) => {
    const value = test[key];
    return (
      <DraftInput
        label={label}
        value={value == null ? "" : write(test.measure, value)}
        setWrong={setWrong}
        change={(typed) => {
          const next = typed.trim() ? read(test.measure, typed.trim()) : null;
          if (typed.trim() && next === null) {
            return e.wrong[kindOf(test.measure)];
          }
          changeTests((all) => {
            const found = all.find(({ id }) => id === test.id);
            if (!found) return;
            if (next === null) delete found[key];
            else found[key] = next;
          }, `${test.id}.${key}`);
          return null;
        }}
      />
    );
  };
  return (
    <section className="tests" aria-label={e.title}>
      <h3>{e.title}</h3>
      <p className="mute">{e.about}</p>
      {tests.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">{e.result}</th>
              <th scope="col">{x.scenario}</th>
              <th scope="col">{e.expected}</th>
              <th scope="col">{x.from}</th>
              <th scope="col">{x.to}</th>
              <th scope="col">{e.now}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {tests.map((test) => {
              const result = results?.tests?.find(({ id }) => id === test.id);
              const passes = result?.passes ?? null;
              const name = title(test.measure);
              return (
                <tr key={test.id}>
                  <td
                    className={passes === false ? "error" : "mute"}
                    data-passes={passes}
                  >
                    {passes === null
                      ? x.notRun
                      : passes
                        ? `✓ ${e.passes}`
                        : `✕ ${e.fails}`}
                  </td>
                  <td>{nameOf(test.scenario) ?? e.gone}</td>
                  <td>{name}</td>
                  <td>{field(test, "min", e.from(name))}</td>
                  <td>{field(test, "max", e.to(name))}</td>
                  <td className="number">
                    {result?.mean == null
                      ? "–"
                      : show(test.measure)(result.mean)}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="button"
                      aria-label={e.remove(name)}
                      title={e.remove(name)}
                      onClick={() =>
                        changeTests((all) => {
                          const at = all.findIndex(({ id }) => id === test.id);
                          all.splice(at, 1);
                        })
                      }
                    >
                      ×
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {wrong && <p className="error">{wrong}</p>}
      {of && now && now.mean !== null && (
        <button type="button" className="button soft" onClick={keep}>
          {e.keep(nameOf(it.scenarios[chosen - 1]?.id) ?? "", title(of))}
        </button>
      )}
    </section>
  );
}

/* The side */

function AsItIs(props: {
  root: Doc;
  it: Experiments;
  choose: (scenario: number) => void;
}) {
  const { root, it, choose } = props;
  const isFull = it.scenarios.length >= MOST_SCENARIOS;
  return (
    <>
      <p>{x.intro}</p>
      <button
        type="button"
        className="button main"
        disabled={isFull}
        onClick={() => choose(addScenario(0))}
      >
        {x.add}
      </button>
      <RangeForm root={root} disabled={isFull} />
    </>
  );
}

const NONE = "";

/** Definitions that scenarios can change. */
const inScenarios = ["input", "schedule", "rate"] as const;
const idsOf = (root: Doc, kind: (typeof inScenarios)[number]) =>
  Object.keys(allOf(root, kind));

/** Every object, with those inside subsystems. */
function useObjects(root: Doc) {
  return useMemo(() => {
    const places = [null, ...Object.keys(root.model.subsystems ?? {})];
    return places.flatMap((subsystem) =>
      [
        ...Object.keys(floorOf(root, subsystem).model.blocks),
        ...(subsystem ? [] : inScenarios.flatMap((it) => idsOf(root, it))),
      ].flatMap((block) => {
        const all = changeables(root, subsystem, block);
        const key = `${subsystem ?? ""}|${block}`;
        return all[0] ? [{ key, name: all[0].object, all }] : [];
      }),
    );
  }, [root]);
}

/** Chooses an object, and then one of its settings. */
function PlaceFields(props: {
  root: Doc;
  fits: (of: Changeable) => boolean;
  setting: string;
  pick: (of: Changeable | null) => void;
}) {
  const { root, fits, setting, pick } = props;
  const [object, setObject] = useState(NONE);
  const objects = useObjects(root).flatMap((it) => {
    const all = it.all.filter(fits);
    return all.length > 0 ? [{ ...it, all }] : [];
  });
  const found = objects.find((it) => it.key === object);
  return (
    <>
      <ChoiceField
        label={x.object}
        value={object}
        options={[
          [NONE, x.choose],
          ...objects.map(({ key, name }): [string, string] => [key, name]),
        ]}
        change={(key) => {
          setObject(key);
          pick(null);
        }}
      />
      {found && (
        <ChoiceField
          label={x.setting}
          value={setting}
          options={[
            [NONE, x.choose],
            ...found.all.map(({ spec }): [string, string] => [
              spec.key,
              spec.label,
            ]),
          ]}
          change={(key) =>
            pick(found.all.find(({ spec }) => spec.key === key) ?? null)
          }
        />
      )}
    </>
  );
}

function RangeForm({ root, disabled }: { root: Doc; disabled: boolean }) {
  const [of, setOf] = useState<Changeable | null>(null);
  const [typed, setTyped] = useState({ from: "", to: "", steps: "5" });
  const unit = of ? (numberOf(of.now)?.unit ?? "") : "";
  const least = of && "min" in of.spec.type ? Number(of.spec.type.min) : 0;
  const number = (written: string) => {
    const value = Number(written.replace(",", "."));
    return written.trim() && value >= least && value < 1e9 ? value : null;
  };
  const [from, to] = [number(typed.from), number(typed.to)];
  const steps = parseCount(typed.steps, 2);
  const isGood =
    from !== null && to !== null && steps !== null && steps <= MOST_SCENARIOS;
  const row = (key: keyof typeof typed, label: string) => (
    <SettingRow label={label}>
      {(id) => (
        <input
          id={id}
          className="field"
          autoComplete="off"
          value={typed[key]}
          onChange={(event) =>
            setTyped({ ...typed, [key]: event.target.value })
          }
        />
      )}
    </SettingRow>
  );
  return (
    <section aria-label={x.range}>
      <h3>{x.range}</h3>
      <p className="mute">{x.rangeAbout}</p>
      <PlaceFields
        root={root}
        fits={isNumber}
        setting={of?.spec.key ?? NONE}
        pick={(next) => {
          setOf(next);
          const now = next && numberOf(next.now);
          const start = now ? `${round(now.value)}` : "";
          setTyped({ ...typed, from: start, to: "" });
        }}
      />
      {of && (
        <>
          {row("from", unit ? `${x.from} (${unit})` : x.from)}
          {row("to", unit ? `${x.to} (${unit})` : x.to)}
          {row("steps", x.steps)}
          <button
            type="button"
            className="button soft"
            disabled={!isGood || disabled}
            onClick={() => isGood && addRange(of, { from, to, steps })}
          >
            {x.addRange}
          </button>
        </>
      )}
    </section>
  );
}

function ScenarioDetails(props: {
  root: Doc;
  it: Experiments;
  number: number;
  choose: (scenario: number) => void;
}) {
  const { root, it, number, choose } = props;
  const scenario = it.scenarios[number - 1];
  /** Starts the two fields again after each setting. */
  const [added, setAdded] = useState(0);
  if (!scenario) return null;
  const { name, values } = scenario;
  const own = it.factors.flatMap((factor) => {
    const of = changeableOf(root, factor);
    return of && factor.id in values ? [{ id: factor.id, of }] : [];
  });
  /** What other scenarios change is what this one most likely changes too. */
  const others = it.factors.flatMap((factor) => {
    const of = changeableOf(root, factor);
    return of && !(factor.id in values) ? [{ id: factor.id, of }] : [];
  });
  const begin = (of: Changeable) => {
    setValue(number, of.factor, of.now ?? null);
    setAdded(added + 1);
  };
  return (
    <>
      <TextField
        label={x.name}
        value={name}
        change={(typed) => {
          if (!typed.trim()) return x.needsName;
          change((e) => {
            const found = e.scenarios[number - 1];
            if (found) found.name = typed.trim();
          }, `${number}.name`);
          return null;
        }}
      />
      {own.map(({ id, of }) => (
        <section key={id} aria-label={`${of.object}, ${of.spec.label}`}>
          <h3>
            <span className="cut">{of.object}</span>
            <button
              type="button"
              className="button"
              aria-label={x.take(of.spec.label)}
              title={x.take(of.spec.label)}
              onClick={() => setValue(number, of.factor, undefined)}
            >
              ×
            </button>
          </h3>
          {of.hours ? (
            <DayHours
              kind={of.hours}
              hours={values[id] as WeekHours[]}
              change={(next) => setValue(number, of.factor, next)}
            />
          ) : (
            <BlockSetting
              id={of.factor.block}
              spec={{ ...of.spec, help: "" }}
              settings={of.settings}
              doc={floorOf(root, of.factor.subsystem)}
              own={{
                ...{ value: values[id], usual: values[id], kind: of.kind },
                change: (next) => setValue(number, of.factor, next ?? null),
              }}
            />
          )}
          <p className="mute">{x.now(sayValue(of, of.now, root))}</p>
        </section>
      ))}
      <section aria-label={x.changeOne}>
        <h3>{x.changeOne}</h3>
        {others.length > 0 && (
          <div className="logic-buttons">
            {others.map(({ id, of }) => (
              <button
                key={id}
                type="button"
                className="button soft"
                onClick={() => begin(of)}
              >
                {x.alsoChange(of.object, of.spec.label.toLowerCase())}
              </button>
            ))}
          </div>
        )}
        <PlaceFields
          key={added}
          root={root}
          fits={(of) =>
            !own.some(
              (it) =>
                JSON.stringify(it.of.factor) === JSON.stringify(of.factor),
            )
          }
          setting={NONE}
          pick={(of) => of && begin(of)}
        />
      </section>
      <div className="logic-buttons">
        <button
          type="button"
          className="button soft"
          disabled={it.scenarios.length >= MOST_SCENARIOS}
          onClick={() => choose(addScenario(number))}
        >
          {x.copy}
        </button>
        <button
          type="button"
          className="button soft"
          onClick={() => {
            removeScenario(number);
            choose(number - 1);
          }}
        >
          {x.remove}
        </button>
      </div>
    </>
  );
}

/* How to run it */

function ExperimentControls({ root, it }: { root: Doc; it: Experiments }) {
  const { experiment, problems: ofModel } = useStudio();
  const { is, done, total, problems, failedIn } = experiment;
  const cannot = ofModel.some((p) => p.severity === "error");
  const isEmpty = Object.keys(root.model.blocks).length === 0;
  const isRunning = is === "running";
  const isDone = total > 0 && done === total;
  return (
    <footer>
      {is === "failed" && (
        <ul>
          {problems.map((p) => (
            <li key={`${p.element} ${p.message}`} className="error">
              {failedIn && <strong>{failedIn} </strong>}
              {p.element ? `${titleOfFull(root, p.element)}: ` : ""}
              {p.message}
            </li>
          ))}
        </ul>
      )}
      <div className="logic-buttons">
        <TextField
          label={x.runs}
          value={`${it.replications}`}
          change={(typed) => {
            const next = parseCount(typed, 1);
            if (next === null || next > MOST_RUNS)
              return x.wrongRuns(MOST_RUNS);
            change((e) => {
              e.replications = next;
            }, "runs");
            return null;
          }}
        />
        <TextField
          label={x.warmUp}
          value={it.warmUp ? showQuantity(it.warmUp) : ""}
          blank={x.nothing}
          change={(typed) => {
            const next = typed.trim() ? parseQuantity(typed, "time") : null;
            if (typed.trim() && !next) return x.wrongTime;
            change((e) => {
              if (next) e.warmUp = next;
              else delete e.warmUp;
            }, "warmUp");
            return null;
          }}
        />
        <TextField
          label={x.seed}
          value={`${it.seed}`}
          change={(typed) => {
            const next = parseCount(typed, 0);
            if (next === null) return x.wrongSeed;
            change((e) => {
              e.seed = next;
            }, "seed");
            return null;
          }}
        />
        <div className="grow">
          <progress
            max={Math.max(1, total)}
            value={done}
            aria-label={x.progress}
          />
          <p role="status" data-testid="experiment-status" className="mute">
            {cannot
              ? x.cannot
              : isEmpty
                ? x.noModel
                : isRunning
                  ? x.running(done, total)
                  : isDone
                    ? x.done(total)
                    : done > 0
                      ? x.partly(done, total)
                      : x.ready}
          </p>
        </div>
        {isRunning ? (
          <button type="button" className="button" onClick={cancelExperiment}>
            {x.cancel}
          </button>
        ) : (
          <button
            type="button"
            className="button main"
            data-tour="run-experiment"
            disabled={cannot || isEmpty || isDone}
            onClick={() => void runExperiment()}
          >
            {done > 0 && !isDone ? x.goOn : x.run}
          </button>
        )}
      </div>
    </footer>
  );
}

const titleOfFull = (root: Doc, element: string) =>
  namesOf(root)[element] ?? titleOf(root, element);
