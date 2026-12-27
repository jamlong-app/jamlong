import { type ReactNode, useState } from "react";
import { type Action, runActions } from "./actions";
import { titleOf } from "./model";
import { Arrow, arrows } from "./ObjectsPanel";
import { parseClock, periodOf, showClock, showDuration } from "./quantity";
import { edit, engine, prefer, set, togglePanel, useStudio } from "./store";
import { text } from "./strings";

const t = text.run;

/** A field that takes its value over on Enter or when it loses the focus. */
function CommitField(props: {
  label: string;
  className: string;
  value: string;
  disabled?: boolean;
  id?: string;
  /** False if the value is wrong. */
  commit: (value: string) => boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const done = () => {
    if (draft !== null && draft !== props.value && !props.commit(draft)) {
      setWrong(true);
      return;
    }
    setDraft(null);
    setWrong(false);
  };
  return (
    <input
      id={props.id}
      className={`field ${props.className}`}
      aria-label={props.label}
      title={props.label}
      aria-invalid={wrong}
      autoComplete="off"
      spellCheck={false}
      disabled={props.disabled}
      value={draft ?? props.value}
      onFocus={(event) => {
        setDraft(event.target.value);
        event.target.select();
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        done();
        setDraft(null);
        setWrong(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") done();
        if (event.key === "Escape") {
          setDraft(null);
          setWrong(false);
        }
      }}
    />
  );
}

const icons: Record<string, string> = {
  run: "M2.5 1l8 5-8 5z",
  pause: "M2 1h3v10H2zM7 1h3v10H7z",
  stop: "M1.5 1.5h9v9h-9z",
  fastForward: "M0 1l5 5-5 5zM5 1l5 5-5 5zM10 1h2v10h-2z",
};
const tips: Record<string, string> = {
  stop: t.stopTip,
  fastForward: t.fastTip,
  step: t.stepTip,
};

function RunControls() {
  return Object.entries(runActions()).map(
    ([name, action]: [string, Action]) => (
      <button
        key={name}
        type="button"
        className={`button ${name === "run" ? "main" : ""}`}
        title={tips[name] ?? action.label}
        disabled={action.disabled ?? false}
        onClick={action.run}
      >
        {icons[name] && (
          <svg
            aria-hidden="true"
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="currentColor"
          >
            <path d={icons[name]} />
          </svg>
        )}
        {action.label}
      </button>
    ),
  );
}

export function TimelineBar() {
  const { doc, frame } = useStudio();
  const { run } = doc.model;
  const { start, length } = periodOf(run);
  const cannot = runActions().step.disabled;

  const setPeriod = (key: "start" | "stop", value: string) => {
    if (parseClock(value) === null) {
      set({ notice: t.wrongTime });
      return false;
    }
    set({ notice: "" });
    edit(({ model }) => {
      model.run[key] = value.trim();
    });
    return true;
  };
  const jump = (value: string) => {
    const typed = parseClock(value);
    // After midnight, a time belongs to the second day.
    const time =
      typed === null
        ? -1
        : typed >= start
          ? typed - start
          : typed + 86400 - start;
    if (time < 0 || time > length) {
      const from = showClock(start, false);
      set({ notice: t.outside(from, showClock(start + length, false)) });
      return false;
    }
    set({ notice: "" });
    engine.send({ do: "jump", time });
    return true;
  };

  return (
    <footer className="timeline">
      <RunControls />
      <CommitField
        label={t.clock}
        className="clock"
        value={showClock(start + frame.time)}
        disabled={cannot}
        commit={jump}
      />
      <label htmlFor="start-at">{t.startAt}</label>
      <CommitField
        id="start-at"
        label={t.startAt}
        className="time-of-day"
        value={run.start}
        commit={(value) => setPeriod("start", value)}
      />
      <input
        type="range"
        className="slider"
        aria-label={t.timeline}
        aria-valuetext={showClock(start + frame.time)}
        min={0}
        max={length}
        step="any"
        value={Math.min(frame.time, length)}
        disabled={cannot}
        onChange={(event) =>
          engine.send({ do: "jump", time: Number(event.target.value) })
        }
      />
      <label htmlFor="stop-at">{t.stopAt}</label>
      <CommitField
        id="stop-at"
        label={t.stopAt}
        className="time-of-day"
        value={run.stop}
        commit={(value) => setPeriod("stop", value)}
      />
      <SpeedControl />
    </footer>
  );
}

const speeds = [0.1, 0.25, 0.5, 1, 1.5, 2, 5, 60, 600];

function SpeedControl() {
  const { speed } = useStudio((s) => s.preferences);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const own = Number(typed.replace(",", "."));
  const isGood = own > 0 && own <= 1e6;
  const use = (value: number) => {
    prefer({ speed: value });
    engine.send({ do: "speed", speed: value });
    setOpen(false);
    setTyped("");
  };
  return (
    <div className="speed">
      <button
        type="button"
        className="button soft"
        aria-expanded={open}
        title={t.realTime}
        onClick={() => setOpen(!open)}
      >
        {t.speed} <strong>x{speed}</strong>
        <Arrow d={arrows.up} />
      </button>
      {open && (
        <>
          <div
            className="backdrop"
            role="presentation"
            onPointerDown={() => setOpen(false)}
          />
          <div className="popup speeds">
            <div>
              {speeds.map((value) => (
                <button
                  key={value}
                  type="button"
                  className="button"
                  aria-pressed={value === speed}
                  onClick={() => use(value)}
                >
                  x{value}
                </button>
              ))}
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (isGood) use(own);
              }}
            >
              <label htmlFor="own-speed">{t.otherSpeed}</label>
              <input
                id="own-speed"
                className="field grow"
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={typed !== "" && !isGood}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
              />
              <button type="submit" className="button soft" disabled={!isGood}>
                {t.use}
              </button>
            </form>
            <p className="mute">{t.realTime}</p>
          </div>
        </>
      )}
    </div>
  );
}

export function StatusBar() {
  const { doc, frame, problems } = useStudio();
  const s = text.status;
  const all = [...problems, ...frame.problems];
  const count = (severity: string) =>
    all.filter((p) => p.severity === severity).length;
  const [errors, warnings] = [count("error"), count("warning")];
  const empty = Object.keys(doc.model.blocks).length === 0;
  const say = empty
    ? s.empty
    : [errors > 0 && s.errors(errors), warnings > 0 && s.warnings(warnings)]
        .filter(Boolean)
        .join(", ") || s[frame.status];
  const took =
    frame.took === undefined
      ? ""
      : t.took(frame.took < 10 ? "<0.01" : (frame.took / 1000).toFixed(2));
  return (
    <div className="status">
      <span className="mute">{s.model}</span>
      <strong className="cut">{doc.model.name}</strong>
      <span
        role="status"
        data-testid="status"
        className={
          empty ? "" : errors > 0 ? "error" : warnings > 0 ? "warning" : ""
        }
      >
        {say}
        {frame.status === "finished" && took && (
          <span className="mute"> {took}</span>
        )}
      </span>
    </div>
  );
}

export function BottomPanel() {
  const { frame, preferences, doc } = useStudio();
  const open = preferences.panels.results;
  const r = text.results;
  const { results } = frame;
  const label = (open ? text.panels.collapse : text.panels.expand)(
    text.panels.results,
  );
  const totals: [string, ReactNode][] = results
    ? [
        [r.created, results.created.mean],
        [r.left, results.left.mean],
        [r.time, showDuration(results.timeInSystem.mean)],
      ]
    : [];
  return (
    <section className="panel" aria-label={text.panels.results}>
      <div className="panel-head">
        <h2>{text.panels.results}</h2>
        <span className="mute grow" style={{ paddingLeft: 12 }}>
          {results && r.one}
        </span>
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
      {open && !results && (
        <div className="results-body">
          <p className="mute">{r.none}</p>
        </div>
      )}
      {open && results && (
        <div className="results-body">
          <dl>
            {totals.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <table>
            <thead>
              <tr>
                {[r.object, r.entered, r.waiting, r.waited, r.busy].map(
                  (name) => (
                    <th key={name}>{name}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {results.blocks.map((b) => (
                <tr key={b.id}>
                  <td>{titleOf(doc, b.id)}</td>
                  <td>{b.entered.mean}</td>
                  <td>{b.averageWaiting.mean?.toFixed(2)}</td>
                  <td>{showDuration(b.waitingTime.mean)}</td>
                  <td>
                    {b.utilisation?.mean == null
                      ? "–"
                      : `${(b.utilisation.mean * 100).toFixed(1)}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
