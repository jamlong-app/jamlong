// The hours of a schedule or an arrival rate: by weekday, on single days, and
// what they make of a week.
import {
  DAY,
  dayAt,
  daysOf,
  hoursProblem,
  mondayAt,
  monthOf,
  monthPage,
  mostOf,
  parseClock,
  periodOf,
  piecesOf,
  readDates,
  round,
  showClock,
  showDate,
  showDates,
  showDays,
  timesFrom,
  WEEK,
  WEEKDAYS,
  weekdayOf,
} from "@jamlong/document";
import type {
  Schedule,
  ScheduleTime,
  SingleDays,
  Weekday,
  WeekHours,
} from "@jamlong/schema-types";
import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DraftInput } from "./DetailsPanel";
import { change, listed } from "./definitions";
import { pickTable } from "./files";
import { Arrow, arrows } from "./ObjectsPanel";
import { allOf } from "./parts";
import { endStep, set, useStudio } from "./store";
import { text } from "./strings";

const t = text.week;
const d = text.details;
type Kind = "schedule" | "rate";

const numberOf = (iso: string) => Date.parse(iso) / (DAY * 1000);
const isoOf = (date: number) =>
  new Date(date * DAY * 1000).toISOString().slice(0, 10);

/** Times of the day, and the number that holds from each on. */
function TimeRows(props: {
  kind: Kind;
  times: ScheduleTime[];
  /** Whether it is one step with the change before. */
  put: (times: ScheduleTime[], step?: string) => void;
}) {
  const { kind, times, put } = props;
  const [wrong, setWrong] = useState<string | null>(null);
  const one = (i: number, part: Partial<ScheduleTime>, step: string) =>
    put(
      times.map((it, at) => (at === i ? { ...it, ...part } : it)),
      `${step}${i}`,
    );
  const add = () => {
    // An hour after the last one, unless the day is over.
    const last = times.at(-1);
    const next = ((last && parseClock(last.from)) ?? 7 * 3600) + 3600;
    const from = showClock(next % DAY, false);
    put([...times, { from, level: last?.level ?? 1 }]);
  };
  const read = async () => {
    try {
      const file = await pickTable();
      if (!file) return;
      const found = timesFrom(file.rows);
      if (found.length === 0) return set({ notice: d.wrongTable });
      put(found);
    } catch (error) {
      set({ notice: (error as Error).message });
    }
  };
  const tip = { onFocus: () => {}, onBlur: endStep };
  return (
    <>
      <div className="times">
        {times.length > 0 && (
          <div className="mute">
            <span>{t.from}</span>
            <span>{t.level[kind]}</span>
          </div>
        )}
        {times.map((time, i) => (
          <div key={i}>
            <DraftInput
              label={d.timeFrom(i + 1)}
              value={time.from}
              {...{ setWrong, tip }}
              change={(typed) => {
                const clock = parseClock(typed);
                if (clock === null || clock >= DAY) return d.wrongClock;
                one(i, { from: typed.trim() }, "from");
                return null;
              }}
            />
            <DraftInput
              label={d.timeLevel(i + 1)}
              value={`${time.level}`}
              {...{ setWrong, tip }}
              change={(typed) => {
                const level = Number(typed.replace(",", "."));
                if (!typed.trim() || !(level >= 0 && level < 1e9)) {
                  return d.wrongLevel;
                }
                one(i, { level }, "level");
                return null;
              }}
            />
            <Remove
              label={d.removeTime(i + 1)}
              run={() => put(times.filter((_, at) => at !== i))}
            />
          </div>
        ))}
      </div>
      {wrong && (
        <p className="bad" role="alert">
          {wrong}
        </p>
      )}
      <div className="buttons">
        <button type="button" className="button soft" onClick={add}>
          {d.addTime}
        </button>
        <button
          type="button"
          className="button soft"
          title={d.importTip}
          onClick={read}
        >
          {t.fromCsv}
        </button>
      </div>
    </>
  );
}

function Remove({ label, run }: { label: string; run: () => void }) {
  return (
    <button
      type="button"
      className="button"
      aria-label={label}
      title={label}
      onClick={run}
    >
      ×
    </button>
  );
}

function Problem(props: { days: unknown[]; times: ScheduleTime[] }) {
  const wrong = hoursProblem(props.days, props.times);
  if (!wrong) return null;
  return <p className="bad">{t.wrong[wrong]}</p>;
}

/** The hours of a definition. */
export function ModelHours({ kind, id }: { kind: Kind; id: string }) {
  const root = useStudio((s) => s.root);
  const { hours } = allOf(root, kind)[id] as Schedule;
  return (
    <DayHours
      {...{ kind, hours }}
      change={(next, step) => {
        change(kind, id, step ? `hours.${step}` : "hours", (it) => {
          it.hours = next;
        });
        if (!step) endStep();
      }}
    />
  );
}

/** The hours of the week, with others for some of its days. */
export function DayHours(props: {
  kind: Kind;
  hours: WeekHours[];
  /** Whether it is one step with the change before. */
  change: (hours: WeekHours[], step?: string) => void;
}) {
  const { kind, hours } = props;
  const put = (next: WeekHours[], step?: string) =>
    props.change(
      // Without a list of days, it is every day.
      next.map(({ days, times }) =>
        days?.length === 7 || !days ? { times } : { days, times },
      ),
      step,
    );
  const lists = hours.map(daysOf);
  const free = WEEK.filter((day) => !lists.some((it) => it.includes(day)));
  /** A weekday is in one of them: choosing it here takes it out of the others. */
  const flip = (at: number, day: Weekday) =>
    put(
      hours.map((it, i) => {
        const days = daysOf(it);
        const isOn = i === at && !days.includes(day);
        const next = days.filter((other) => other !== day);
        if (isOn) next.push(day);
        return { ...it, days: WEEK.filter((other) => next.includes(other)) };
      }),
    );
  const other = () => {
    const weekend: Weekday[] = ["sat", "sun"];
    const days = free.length > 0 ? free : hours.length === 1 ? weekend : [];
    const times = structuredClone(hours[0]?.times ?? []);
    put([
      ...hours.map((it) => ({
        ...it,
        days: daysOf(it).filter((day) => !days.includes(day)),
      })),
      { days, times },
    ]);
  };
  const names = free.map((day) => WEEKDAYS[WEEK.indexOf(day)] ?? "");
  const all = free.length === 7 ? t.everyDay : listed(names);
  return (
    <div className="hours" id="setting-hours">
      {hours.map((it, i) => (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lie in a row in every browser.
        <div key={i} role="group" aria-label={showDays(daysOf(it)) || t.noDays}>
          <div className="weekdays">
            {WEEK.map((day, at) => {
              const name = WEEKDAYS[at] ?? "";
              return (
                <button
                  key={day}
                  type="button"
                  aria-label={name}
                  title={name}
                  aria-pressed={daysOf(it).includes(day)}
                  onClick={() => flip(i, day)}
                >
                  {name.slice(0, 2)}
                </button>
              );
            })}
            {hours.length > 1 && (
              <Remove
                label={t.removeHours}
                run={() => put(hours.filter((_, at) => at !== i))}
              />
            )}
          </div>
          <TimeRows
            {...{ kind }}
            times={it.times}
            put={(times, step) =>
              put(
                hours.map((other, at) =>
                  at === i ? { ...other, times } : other,
                ),
                step && `${i}.${step}`,
              )
            }
          />
          <Problem days={daysOf(it)} times={it.times} />
        </div>
      ))}
      {free.length > 0 && (
        <p className="mute">
          {t.freeOn[kind](all, free.length === 1 || free.length === 7)}
        </p>
      )}
      <button
        type="button"
        className="button soft"
        disabled={hours.length > 6}
        onClick={other}
      >
        {t.otherHours}
      </button>
    </div>
  );
}

/** Holidays, and dates with hours of their own. */
export function SingleDates({ kind, id }: { kind: Kind; id: string }) {
  const root = useStudio((s) => s.root);
  const { hours, singles = [] } = allOf(root, kind)[id] as Schedule;
  const period = periodOf(root.model.run);
  const [open, setOpen] = useState<{ at: number; top: number } | null>(null);
  // A new line is only kept once a day is chosen.
  const list: SingleDays[] =
    open?.at === singles.length ? [...singles, { dates: [] }] : singles;
  const put = (next: SingleDays[], step?: string) => {
    change(kind, id, step ? `singles.${step}` : "singles", (it) => {
      const kept = next.filter(({ dates }) => dates.length > 0);
      if (kept.length > 0) it.singles = kept;
      else delete it.singles;
    });
    if (!step) endStep();
  };
  /** A date is in one of them, as a weekday is. */
  const setDates = (at: number, dates: string[]) => {
    put(
      list.map((it, i) => ({
        ...it,
        dates: i === at ? dates : it.dates.filter((d) => !dates.includes(d)),
      })),
    );
    // One before it can be empty now, and is gone.
    const gone = list
      .slice(0, at)
      .filter((it) => it.dates.every((day) => dates.includes(day))).length;
    if (open && gone > 0) setOpen({ ...open, at: at - gone });
    if (dates[0]) set({ week: numberOf(dates[0]) });
  };
  const show = (at: number, field: HTMLElement) => {
    if (open?.at === at) return;
    setOpen({ at, top: field.getBoundingClientRect().top });
    const [first] = singles[at]?.dates ?? [];
    if (first) set({ week: numberOf(first) });
  };
  const box = useRef<HTMLDivElement>(null);
  const [isNew, setIsNew] = useState(false);
  useEffect(() => {
    if (!isNew) return;
    setIsNew(false);
    const fields = box.current?.querySelectorAll<HTMLElement>("[data-dates]");
    fields?.[fields.length - 1]?.focus();
  }, [isNew]);
  const mine = open ? (list[open.at]?.dates ?? []) : [];
  return (
    <div className="hours" id="setting-singles" ref={box}>
      {list.length === 0 && <p className="mute">{t.noSingles}</p>}
      {list.map((it, i) => {
        const setTimes = (times: ScheduleTime[] | undefined, step?: string) =>
          put(
            singles.map((other, at) =>
              at === i
                ? { dates: other.dates, ...(times && { times }) }
                : other,
            ),
            step && `${i}.${step}`,
          );
        const isKept = i < singles.length;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lie in a row in every browser.
          <div key={i} role="group" aria-label={t.ofSingle(i + 1)}>
            <div className="dates">
              <DatesInput
                dates={it.dates}
                read={(typed) => readDates(typed, period)}
                use={(field) => show(i, field)}
                change={(dates) => setDates(i, dates)}
                close={() => setOpen(null)}
              />
              <Remove
                label={t.remove}
                run={() => {
                  setOpen(null);
                  if (isKept) put(singles.filter((_, at) => at !== i));
                }}
              />
            </div>
            <div className="buttons">
              <button
                type="button"
                className="button"
                aria-pressed={!it.times}
                onClick={() => isKept && it.times && setTimes(undefined)}
              >
                {t.free[kind]}
              </button>
              <button
                type="button"
                className="button"
                aria-pressed={!!it.times}
                disabled={!isKept}
                onClick={() =>
                  it.times || setTimes(structuredClone(hours[0]?.times ?? []))
                }
              >
                {t.ownHours}
              </button>
            </div>
            {it.times && (
              <>
                <TimeRows {...{ kind }} times={it.times} put={setTimes} />
                <Problem days={it.dates} times={it.times} />
              </>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className="button soft"
        onClick={(event) => {
          show(singles.length, event.currentTarget);
          setIsNew(true);
        }}
      >
        {t.addDays}
      </button>
      {open && (
        <DaysCalendar
          key={open.at}
          top={open.top}
          dates={mine}
          change={(dates) => setDates(open.at, dates)}
          close={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function DatesInput(props: {
  dates: string[];
  read: (typed: string) => string[] | null;
  use: (field: HTMLElement) => void;
  change: (dates: string[]) => void;
  close: () => void;
}) {
  const { dates, read, use, change, close } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const value = showDates(dates);
  const keep = () => {
    setDraft(null);
    if (draft === null || !draft.trim() || draft === value) return;
    const next = read(draft);
    if (next) change(next);
    else set({ notice: t.wrongDates });
  };
  return (
    <input
      className="field cut"
      data-dates
      aria-label={t.dates}
      title={value}
      placeholder={showDate(numberOf("2026-12-25"))}
      autoComplete="off"
      value={draft ?? value}
      onFocus={(event) => use(event.currentTarget)}
      onClick={(event) => use(event.currentTarget)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={keep}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.stopPropagation();
        if (event.key === "Enter") keep();
        else setDraft(null);
        close();
      }}
    />
  );
}

/** As many days as wanted, one click each. */
function DaysCalendar(props: {
  top: number;
  dates: string[];
  change: (dates: string[]) => void;
  close: () => void;
}) {
  const { top, change, close } = props;
  const run = useStudio((s) => s.root.model.run);
  const { date, days } = periodOf(run);
  const chosen = props.dates.map(numberOf);
  const [month, setMonth] = useState(monthOf(chosen[0] ?? date));
  const { name, dates } = monthPage(month);
  const r = text.run;
  const box = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const height = box.current?.offsetHeight ?? 0;
    setLift(Math.max(0, top + height + 8 - window.innerHeight));
  }, [top]);
  return createPortal(
    <>
      <div
        className="picker-back"
        role="presentation"
        onPointerDown={() => {
          // Takes over what was typed, before the calendar is gone.
          (document.activeElement as HTMLElement | null)?.blur();
          close();
        }}
      />
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a grid in all browsers. */}
      <div
        ref={box}
        className="popup calendar days"
        role="group"
        aria-label={t.singles}
        style={{ top: Math.max(8, top - 8 - lift) }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") close();
        }}
      >
        <header>
          <button
            type="button"
            className="button"
            aria-label={r.monthBefore}
            onClick={() => setMonth(month - 1)}
          >
            <Arrow d={arrows.left} />
          </button>
          <h2 aria-live="polite">{name}</h2>
          <button
            type="button"
            className="button"
            aria-label={r.monthAfter}
            onClick={() => setMonth(month + 1)}
          >
            <Arrow d={arrows.right} />
          </button>
        </header>
        <div className="month">
          {WEEKDAYS.map((it) => (
            <span key={it} className="mute" aria-hidden="true">
              {it.slice(0, 2)}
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
                  on >= date && on < date + days && "within",
                  chosen.includes(on) && "end",
                  weekdayOf(on) > 4 && "mute",
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-label={`${WEEKDAYS[weekdayOf(on)]} ${showDate(on)}`}
                aria-pressed={chosen.includes(on)}
                onClick={() => {
                  const rest = chosen.filter((it) => it !== on);
                  const next =
                    rest.length < chosen.length ? rest : [...rest, on];
                  change(next.sort((a, b) => a - b).map(isoOf));
                }}
              >
                {Number(showDate(on).slice(0, 2))}
              </button>
            ),
          )}
        </div>
        <p className="mute">{t.chosen(chosen.length)}</p>
      </div>
    </>,
    document.querySelector(".app") ?? document.body,
  );
}

/** What the hours make of a week, by the same rules as the run. */
export function WeekPicture({ kind, id }: { kind: Kind; id: string }) {
  const root = useStudio((s) => s.root);
  const week = useStudio((s) => s.week);
  const period = periodOf(root.model.run);
  // The line of the clock moves on by minutes, not with every frame.
  const minute = useStudio((s) => Math.floor(s.frame.time / 60));
  const isReady = useStudio((s) => s.frame.status === "ready");
  const it = allOf(root, kind)[id];
  if (!it) return null;
  const time = minute * 60;
  const today = period.date + dayAt(period, time) - 1;
  const here = mondayAt(period, time);
  const monday = week === null ? here : week - weekdayOf(week);
  const week7 = Array.from({ length: 7 }, (_, i) => monday + i);
  const singles = (it.singles ?? []).flatMap(({ dates }) => dates);
  const isSingle = (date: number) => singles.includes(isoOf(date));
  // One line while every day is the same.
  const isSame =
    week === null &&
    singles.length === 0 &&
    it.hours.length === 1 &&
    it.hours.every((hours) => daysOf(hours).length === 7);
  const dates = isSame ? [today] : week7;
  const most = Math.max(1, mostOf(it));
  const clock = (period.start + time - (dayAt(period, time) - 1) * DAY) / DAY;
  const inRun = (date: number) =>
    date >= period.date && date < period.date + period.days;
  const hasNight = kind === "schedule" && !isSame;
  const say = week7.some(isSingle) && !isSame ? t.singleFirst : t.holds;
  const arrow = (label: string, d: string, to: number) => (
    <button
      type="button"
      className="button"
      aria-label={label}
      title={label}
      onClick={() => set({ week: to })}
    >
      <Arrow d={d} size={12} />
    </button>
  );
  return (
    <section className="week" aria-label={t.picture}>
      <header>
        <h2>{isSame ? t.everyDay : t.weekOf(showDate(monday))}</h2>
        {arrow(t.before, arrows.left, monday - 7)}
        {arrow(t.after, arrows.right, monday + 7)}
        <button
          type="button"
          className="button"
          disabled={week === null || monday === here}
          onClick={() => set({ week: null })}
        >
          {t.ofClock}
        </button>
        <span className="grow mute">
          {say} {hasNight && t.night}
        </span>
      </header>
      <div className="days">
        <span />
        <div className="scale mute" aria-hidden="true">
          {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((hour) => (
            <span key={hour}>{hour}</span>
          ))}
        </div>
        {dates.map((date) => {
          const pieces = piecesOf(it, date).filter(({ level }) => level > 0);
          const name = `${WEEKDAYS[weekdayOf(date)]} ${showDate(date, false)}`;
          const looks = [
            !isSame && !inRun(date) && "mute",
            isSingle(date) && "strong",
          ];
          return (
            <Fragment key={date}>
              <span className={looks.filter(Boolean).join(" ")}>
                {isSame ? t.everyDay : name}
              </span>
              <div className="hours-line">
                {pieces.map(({ from, to, level }) => (
                  <span
                    key={from}
                    style={{
                      left: `${(from / DAY) * 100}%`,
                      width: `${((to - from) / DAY) * 100}%`,
                      background: `color-mix(in srgb, var(--in) ${Math.round(18 + (32 * level) / most)}%, var(--panel))`,
                    }}
                    title={`${showClock(from, false)} – ${showClock(to, false)}: ${round(level)}`}
                  >
                    {(to - from) / 600 >= 3 + 2 * `${level}`.length &&
                      round(level)}
                  </span>
                ))}
                {pieces.length === 0 && (
                  <span className="mute free">{t.free[kind]}</span>
                )}
                {!isReady && date === today && (
                  <i style={{ left: `${clock * 100}%` }} />
                )}
              </div>
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}
