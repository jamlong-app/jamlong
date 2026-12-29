import { periodOf, showMoment, timeOf } from "@jamlong/document";
import { useState } from "react";
import { runActions } from "./actions";
import { CommitField } from "./CommitField";
import { openExperiment } from "./experiment";
import { Arrow, arrows } from "./ObjectsPanel";
import { RunPeriod } from "./RunPeriod";
import { keyOf, scenarioOf } from "./runs";
import { engine, prefer, set, showTab, useStudio } from "./store";
import { text } from "./strings";

const t = text.run;

const play = "M2.5 1l8 5-8 5z";
const pause = "M2 1h3v10H2zM7 1h3v10H7z";
/** The buttons beside the large one, in columns of two. */
const others = [
  ["stop", t.stopTip, "M1.5 1.5h9v9h-9z"],
  ["restart", t.restartTip, "M2 2v3.5h3.5M2.3 5.3A4.3 4.3 0 1 1 2 8"],
  ["fastForward", t.fastTip, "M0 1l5 5-5 5zM5 1l5 5-5 5zM10 1h2v10h-2z"],
  ["step", t.stepTip, "M1.5 1h2.4v10H1.5zM5 1l6 5-6 5z"],
] as const;

function RunControls() {
  // The actions read the state themselves, so this only follows its changes.
  const { frame } = useStudio();
  const actions = runActions();
  const { run } = actions;
  return (
    <div className="run-controls">
      <button
        type="button"
        className="button main"
        data-tour="run"
        aria-label={run.label}
        title={`${run.label} (${run.keys})`}
        disabled={run.disabled}
        onClick={run.run}
      >
        <svg aria-hidden="true" viewBox="0 0 12 12" fill="currentColor">
          <path d={frame.status === "running" ? pause : play} />
        </svg>
      </button>
      {others.map(([name, tip, icon]) => (
        <button
          key={name}
          type="button"
          className="button"
          data-tour={name === "fastForward" ? "fast-forward" : name}
          title={tip}
          disabled={actions[name].disabled}
          onClick={actions[name].run}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 12 12"
            {...(name === "restart"
              ? { fill: "none", stroke: "currentColor", strokeWidth: 1.7 }
              : { fill: "currentColor" })}
          >
            <path d={icon} />
          </svg>
          {actions[name].label}
        </button>
      ))}
    </div>
  );
}

export function TimelineBar() {
  return (
    <footer className="timeline">
      <RunControls />
      <ClockField />
      <RunPeriod />
      <SpeedControl />
    </footer>
  );
}

function ClockField() {
  const { doc, frame } = useStudio();
  const period = periodOf(doc.model.run);
  const jump = (value: string) => {
    const time = timeOf(value, period, frame.time);
    if (time === null) {
      const at = (time: number) => showMoment(period, time, false);
      set({ notice: t.outside(at(0), at(period.length)) });
      return false;
    }
    set({ notice: "" });
    engine.send({ do: "jump", time });
    return true;
  };
  return (
    <CommitField
      label={t.clock}
      className="clock"
      value={showMoment(period, frame.time)}
      disabled={runActions().step.disabled}
      commit={jump}
    />
  );
}

const speeds = [0.1, 0.25, 0.5, 1, 1.5, 2, 5, 60, 600, 3600];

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
  const state = useStudio();
  const { root: doc, frame, problems, current, runs } = state;
  const s = text.status;
  const known = runs.findLast((run) => keyOf(run.doc) === keyOf(doc));
  const id = current?.id ?? known?.id;
  const all = [...problems, ...frame.problems];
  const count = (severity: string) =>
    all.filter((p) => p.severity === severity).length;
  const [errors, warnings] = [count("error"), count("warning")];
  const empty = Object.keys(doc.model.blocks).length === 0;
  const say = empty
    ? s.empty
    : [errors > 0 && s.errors(errors), warnings > 0 && s.warnings(warnings)]
        .filter(Boolean)
        .join(", ") ||
      (frame.goal !== undefined && frame.status !== "running"
        ? s.catching
        : s[frame.status]);
  const took =
    frame.took === undefined
      ? ""
      : t.took(frame.took < 10 ? "<0.01" : (frame.took / 1000).toFixed(2));
  return (
    <div className="status">
      <span className="mute">{s.model}</span>
      <strong className="cut">{doc.model.name}</strong>
      <button
        type="button"
        className="button cut"
        data-testid="scenario"
        title={text.panels.runs}
        onClick={() => showTab("runs")}
      >
        <span className="mute">{s.scenario}</span>
        <strong>{scenarioOf(state, doc)}</strong>
        <span className="code mute">{id ?? s.notRun}</span>
      </button>
      {state.experiment.is === "running" && (
        <button type="button" className="button" onClick={openExperiment}>
          {text.experiment.status(
            state.experiment.done,
            state.experiment.total,
          )}
        </button>
      )}
      <span
        role="status"
        data-testid="status"
        className={
          empty ? "" : errors > 0 ? "error" : warnings > 0 ? "warning" : ""
        }
      >
        <button
          type="button"
          className="button"
          title={text.panels.output}
          onClick={() => showTab("output")}
        >
          {say}
          {frame.status === "finished" && took && (
            <span className="mute"> {took}</span>
          )}
        </button>
      </span>
    </div>
  );
}
