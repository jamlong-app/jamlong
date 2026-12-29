// The timeline, and the start and stop with their calendar.
import {
  allFloors,
  dayAt,
  dayMarks,
  monthOf,
  monthPage,
  type PeriodProblem,
  periodOf,
  showDate,
  showMoment,
  showPeriod,
  showSpan,
  showTime,
  WEEKDAYS,
  weekdayOf,
  withFirstDate,
  withLastDate,
  withStart,
  withStop,
} from "@jamlong/document";
import type { RunPeriod as Run } from "@jamlong/schema-types";
import { type CSSProperties, useState } from "react";
import { runActions } from "./actions";
import { CommitField } from "./CommitField";
import { Arrow } from "./ObjectsPanel";
import { edit, engine, get, set, useStudio } from "./store";
import { text } from "./strings";

const t = text.run;
type Side = "start" | "stop";

/** Takes a change of the period over, or says why not. */
function change(to: (run: Run) => Run | PeriodProblem): boolean {
  const { run } = get().doc.model;
  const next = to(run);
  if (typeof next === "string") {
    set({ notice: t.wrong[next] });
    return false;
  }
  set({ notice: "" });
  if (JSON.stringify(next) !== JSON.stringify(run)) {
    edit(({ model }) => {
      model.run = next;
    });
  }
  return true;
}

const typed = (side: Side, value: string) =>
  change((run) => (side === "start" ? withStart : withStop)(run, value));

export function RunPeriod() {
  const { run } = useStudio((s) => s.doc.model);
  const [open, setOpen] = useState<Side | null>(null);
  const [start, stop] = showPeriod(run);
  const field = (side: Side, label: string, value: string) => (
    <>
      <label htmlFor={`${side}-at`}>{label}</label>
      <CommitField
        id={`${side}-at`}
        label={label}
        className="moment"
        value={value}
        commit={(value) => typed(side, value)}
        onUse={() => setOpen(side)}
        onLeave={() => setOpen(null)}
      />
    </>
  );
  return (
    <>
      <Timeline />
      <div
        className={`run-period ${open ? "open" : ""}`}
        onBlur={({ currentTarget, relatedTarget }) => {
          if (relatedTarget && !currentTarget.contains(relatedTarget))
            setOpen(null);
        }}
      >
        {field("start", t.startAt, start)}
        {field("stop", t.stopAt, stop)}
        {open && (
          <PeriodCalendar key={open} side={open} close={() => setOpen(null)} />
        )}
      </div>
    </>
  );
}

function Timeline() {
  const { doc, frame } = useStudio();
  const [hover, setHover] = useState<number | null>(null);
  const period = periodOf(doc.model.run);
  const { length, days, date } = period;
  const share = (value: number) => ({ "--at": value }) as CSSProperties;
  const say = (time: number) => {
    const weekday = WEEKDAYS[weekdayOf(date + dayAt(period, time) - 1)];
    const at = showTime(period, time, false);
    return days > 1 ? `${weekday} ${at}` : at;
  };
  return (
    <div
      className="track"
      onPointerMove={({ currentTarget, clientX }) => {
        const { left, width } = currentTarget.getBoundingClientRect();
        // The middle of the dot stays half its width from both ends.
        const at = (clientX - left - 6) / Math.max(1, width - 12);
        setHover(Math.min(1, Math.max(0, at)) * length);
      }}
      onPointerLeave={() => setHover(null)}
    >
      <input
        type="range"
        className="slider"
        aria-label={t.timeline}
        aria-valuetext={showMoment(period, frame.time)}
        min={0}
        max={length}
        step="any"
        value={Math.min(frame.goal ?? frame.time, length)}
        disabled={runActions().step.disabled}
        onChange={(event) =>
          engine.send({ do: "jump", time: Number(event.target.value) })
        }
      />
      {dayMarks(period).map(({ day, from, to, name, isWeekend, isWeek }) => (
        <span
          key={day}
          aria-hidden="true"
          className={[
            "day",
            isWeekend && days <= 60 && "weekend",
            day > 1 && (days <= 60 || isWeek) && "begins",
          ]
            .filter(Boolean)
            .join(" ")}
          style={{ ...share(from), "--part": to - from } as CSSProperties}
        >
          {name && <span className="mute">{name}</span>}
        </span>
      ))}
      {hover !== null && (
        <span className="bubble" style={share(hover / length)}>
          {say(hover)}
        </span>
      )}
    </div>
  );
}

function PeriodCalendar({ side, close }: { side: Side; close: () => void }) {
  const { root, doc } = useStudio();
  const { run } = doc.model;
  const { days, date, length } = periodOf(run);
  const last = date + days - 1;
  const chosen = side === "start" ? date : last;
  // Follows the chosen date until somebody turns the page.
  const [page, setPage] = useState<number | null>(null);
  const month = page ?? monthOf(chosen);
  const { name, dates } = monthPage(month);
  const hasSchedule = allFloors(root).some((blocks) =>
    Object.values(blocks).some(
      ({ settings, off }) => settings.kind === "schedule" && !off,
    ),
  );
  const to = (on: number) => (run: Run) =>
    (side === "start" ? withFirstDate : withLastDate)(run, on);
  return (
    <>
      <div
        className="backdrop"
        role="presentation"
        onPointerDown={() => {
          // Takes over what was typed, before the field is gone.
          (document.activeElement as HTMLElement | null)?.blur();
          close();
        }}
      />
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a grid in all browsers */}
      <div
        className="popup calendar"
        role="group"
        aria-label={t.calendar[side]}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
        }}
      >
        <header>
          <button
            type="button"
            className="button"
            aria-label={t.monthBefore}
            onClick={() => setPage(month - 1)}
          >
            <Arrow d="m8 2-4 4 4 4" />
          </button>
          <h2 aria-live="polite">{name}</h2>
          <button
            type="button"
            className="button"
            aria-label={t.monthAfter}
            onClick={() => setPage(month + 1)}
          >
            <Arrow d="m4 2 4 4-4 4" />
          </button>
        </header>
        <div className="month">
          {WEEKDAYS.map((name) => (
            <span key={name} className="mute" aria-hidden="true">
              {name.slice(0, 2)}
            </span>
          ))}
          {dates.map((on, i) =>
            on === null ? (
              <span key={`empty ${i}`} />
            ) : (
              <button
                key={on}
                type="button"
                className={[
                  on >= date && on <= last && "within",
                  (on === date || on === last) && "end",
                  weekdayOf(on) > 4 && "mute",
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-label={`${WEEKDAYS[weekdayOf(on)]} ${showDate(on)}`}
                aria-pressed={on === chosen}
                disabled={typeof to(on)(run) === "string"}
                onClick={() => change(to(on))}
              >
                {Number(showDate(on).slice(0, 2))}
              </button>
            ),
          )}
        </div>
        <div className="calendar-time">
          <label htmlFor="calendar-time">{t.timeOf[side]}</label>
          <CommitField
            id="calendar-time"
            label={t.timeOf[side]}
            className="time-of-day"
            value={run[side]}
            commit={(value) => typed(side, value)}
            onLeave={close}
          />
        </div>
        <p>
          {t.runsFor(showSpan(length))}
          {days > 1 && !hasSchedule && <span className="mute">{t.nights}</span>}
        </p>
      </div>
    </>
  );
}
