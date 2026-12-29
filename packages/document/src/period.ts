// The simulated period and its days. Everything that shows or reads a moment of
// a run goes through here, so that all places say it the same way.
import type { RunPeriod } from "@jamlong/schema-types";
import { parseClock, showClock } from "./quantity";

export const DAY = 86400;
/** As in the compiler. */
export const MOST_DAYS = 366;

/** As on screen, from Monday. */
export const WEEKDAYS = "Mon Tue Wed Thu Fri Sat Sun".split(" ");
const LONG_WEEKDAYS = [
  ...["monday", "tuesday", "wednesday", "thursday", "friday"],
  ...["saturday", "sunday"],
];
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
/** As in `sim-schema`: day 1 of a model without a date, which is a Monday. */
const NO_DATE = "2026-01-05";

export interface Period {
  /** Seconds after midnight of day 1. */
  start: number;
  /** In seconds. */
  length: number;
  /** The day of the stop, where 1 is the day of the start. */
  days: number;
  /** Day 1 as days since 1970, so that adding days is adding numbers. */
  date: number;
}

/** Days since 1970 of a day that exists. */
function dateOf(year: number, month: number, day: number): number | null {
  const at = new Date(0);
  // Unlike Date.UTC, this takes the years before 100 as they are.
  at.setUTCFullYear(year, month, day);
  return at.getUTCMonth() === month && at.getUTCDate() === day
    ? at.getTime() / (DAY * 1000)
    : null;
}
const calendar = (date: number) => new Date(date * DAY * 1000);
const isoOf = (date: number) => calendar(date).toISOString().slice(0, 10);

function parseIso(text: string | null | undefined): number | null {
  const [, year, month, day] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text ?? "") ?? [];
  return year ? dateOf(Number(year), Number(month) - 1, Number(day)) : null;
}

/** 05/01, and with the year 05/01/2026. */
export function showDate(date: number, year = true): string {
  const [y, month, day] = isoOf(date).split("-");
  return year ? `${day}/${month}/${y}` : `${day}/${month}`;
}

/** The weekday of a date, where 0 is Monday. 1 January 1970 was a Thursday. */
export const weekdayOf = (date: number) => (((date + 3) % 7) + 7) % 7;

/** Without a number of days, a stop at or before the start is a day later. */
export function periodOf(run: RunPeriod): Period {
  const start = parseClock(run.start) ?? 0;
  const stop = parseClock(run.stop) ?? 0;
  const days = Math.max(run.days ?? 1, stop > start ? 1 : 2);
  const date = parseIso(run.date) ?? parseIso(NO_DATE) ?? 0;
  return { start, length: (days - 1) * DAY + stop - start, days, date };
}

/** A run that ends at 24:00 ends on its last day, not on the one after it. */
const isEnd = ({ start, length, days }: Period, time: number) =>
  time >= length && start + length === days * DAY;

/** The day of a moment, by the seconds since the start of the run. */
export function dayAt(period: Period, time: number): number {
  if (isEnd(period, time)) return period.days;
  // Rounded as in showClock, so that both change at the same moment.
  const ms = Math.floor((period.start + time) * 1000 + 1e-4);
  return Math.floor(ms / (DAY * 1000)) + 1;
}

/** The time of day at a moment of the run. */
export function showTimeOfDay(period: Period, time: number, precise = true) {
  const text = showClock(period.start + time, precise);
  return isEnd(period, time) ? text.replace("00", "24") : text;
}

/** The moment with its date, as in the clock: 06/01/2026 09:15:00.000. */
export function showMoment(period: Period, time: number, precise = true) {
  const date = showDate(period.date + dayAt(period, time) - 1);
  return `${date} ${showTimeOfDay(period, time, precise)}`;
}

/** The same in lists and charts, where a run of one day needs no dates. */
export const showTime = (period: Period, time: number, precise = true) =>
  period.days > 1
    ? showMoment(period, time, precise)
    : showTimeOfDay(period, time, precise);

/** For a table: with the date in a form that sorts. */
export function showTimeInTable(period: Period, time: number): string {
  const clock = showTimeOfDay(period, time).slice(0, 8);
  return period.days === 1
    ? clock
    : `${isoOf(period.date + dayAt(period, time) - 1)} ${clock}`;
}

/** The start and stop as in their fields. */
export function showPeriod(run: RunPeriod): [string, string] {
  const { date, days } = periodOf(run);
  return [
    `${showDate(date)} ${run.start}`,
    `${showDate(date + days - 1)} ${run.stop}`,
  ];
}

/** 4 days and 8 hours. */
export function showSpan(seconds: number): string {
  const parts: [number, string][] = [
    [Math.floor(seconds / DAY), "day"],
    [Math.floor((seconds % DAY) / 3600), "hour"],
    [Math.floor((seconds % 3600) / 60), "minute"],
    [Math.round((seconds % 60) * 1000) / 1000, "second"],
  ];
  const all = parts
    .filter(([n]) => n > 0)
    .map(([n, unit]) => `${n} ${unit}${n === 1 ? "" : "s"}`);
  const last = all.pop() ?? "";
  return all.length > 0 ? `${all.join(", ")} and ${last}` : last;
}

/* What people type */

/** A moment as typed. Without a time, only the day was typed. */
interface Moment {
  day?: number;
  weekday?: number;
  date?: number;
  /** As typed, and in seconds after midnight. */
  time?: { text: string; seconds: number };
}

/**
 * 9:15, 06/01/2026 9:15, 6/1 9:15, 6 Jan 9:15, Wed 9:15 or day 2 9:15. Null if
 * it cannot be read. A date without a year is the first one from day 1 on.
 */
export function readMoment(text: string, period: Period): Moment | null {
  const clean = text
    .trim()
    .toLowerCase()
    .replace(/[,\s]+/g, " ");
  const only = parseClock(clean);
  if (only !== null) return { time: { text: clean, seconds: only } };
  const [, head = "", clock] = /^(.*?)(?: (\d+:\S+))?$/.exec(clean) ?? [];
  const seconds = clock === undefined ? null : parseClock(clock);
  if (clock !== undefined && seconds === null) return null;
  const time =
    clock !== undefined && seconds !== null
      ? { time: { text: clock, seconds } }
      : {};
  const [, day] = /^day ?(\d{1,3})$/.exec(head) ?? [];
  if (day) return { day: Number(day), ...time };

  const iso = parseIso(head);
  if (iso !== null) return { date: iso, ...time };
  const [, on, name = "", year] =
    /^(\d{1,2})(?:[/.](?=\d)| (?=[a-z]))(\d{1,2}|[a-z]{3,9})(?:[/. ](\d{4}))?$/.exec(
      head,
    ) ?? [];
  if (on) {
    const month = /\d/.test(name)
      ? Number(name) - 1
      : MONTHS.findIndex((it) => name.startsWith(it));
    if (month < 0 || month > 11) return null;
    const now = calendar(period.date).getUTCFullYear();
    let date = dateOf(Number(year ?? now), month, Number(on));
    if (!year && (date === null || date < period.date)) {
      date = dateOf(now + 1, month, Number(on)) ?? date;
    }
    return date === null ? null : { date, ...time };
  }
  const weekday = LONG_WEEKDAYS.findIndex(
    (it) => head.length >= 3 && it.startsWith(head),
  );
  return weekday < 0 ? null : { weekday, ...time };
}

/**
 * The seconds since the start for a typed moment, or null outside the run. A
 * time alone is on the day that shows, or else on the first day that has it.
 */
export function timeOf(text: string, period: Period, now: number) {
  const moment = readMoment(text, period);
  if (!moment) return null;
  const { start, length, days } = period;
  const on = (day: number) => {
    // A day alone is its beginning.
    const clock = moment.time?.seconds ?? (day === 1 ? start : 0);
    const time = (day - 1) * DAY + clock - start;
    return time >= 0 && time <= length ? time : null;
  };
  if (moment.day !== undefined) return on(moment.day);
  if (moment.date !== undefined) return on(moment.date - period.date + 1);
  const { weekday } = moment;
  for (const from of [dayAt(period, now), 1]) {
    for (let day = from; day <= days; day++) {
      const isOther = weekdayOf(period.date + day - 1) !== weekday;
      if (weekday !== undefined && isOther) continue;
      const time = on(day);
      if (time !== null) return time;
    }
  }
  return null;
}

/** Why a start or stop is refused. */
export type PeriodProblem = "start" | "stop" | "days" | "order";

/** The same period without what says nothing. */
function tidy({ start, stop, days, date }: RunPeriod): RunPeriod {
  const isLater = (parseClock(stop) ?? 0) > (parseClock(start) ?? 0);
  // One day, or two of which the times already say so.
  const isPlain = !days || days === (isLater ? 1 : 2);
  return {
    ...{ start, stop },
    ...(!isPlain && { days }),
    ...(date && date !== NO_DATE && { date }),
  };
}

/** The date that was typed, as days since 1970. */
function dateIn({ date, day, weekday }: Moment, period: Period) {
  if (day !== undefined) return period.date + day - 1;
  if (weekday === undefined) return date;
  return period.date + ((weekday - weekdayOf(period.date) + 7) % 7);
}

/** On another date, the stop moves along, so the run keeps its length. */
export const withFirstDate = (run: RunPeriod, date: number): RunPeriod =>
  tidy({ ...run, date: isoOf(date) });

export function withStart(
  run: RunPeriod,
  text: string,
): RunPeriod | PeriodProblem {
  const period = periodOf(run);
  const moment = readMoment(text, period);
  if (!moment || moment.time?.seconds === DAY) return "start";
  const next = { ...run, ...(moment.time && { start: moment.time.text }) };
  // A run of one day stays one day, or becomes one night.
  const days = Math.max(run.days ?? 1, periodOf(next).days);
  return withFirstDate(
    { ...next, days },
    dateIn(moment, period) ?? period.date,
  );
}

export function withStop(
  run: RunPeriod,
  text: string,
): RunPeriod | PeriodProblem {
  const period = periodOf(run);
  const moment = readMoment(text, period);
  if (!moment) return "stop";
  const stop = moment.time?.text ?? run.stop;
  const date = dateIn(moment, period);
  if (date === undefined) {
    // Only what was chosen as several days stays so.
    const { days: _, ...rest } = run;
    return tidy(run.days ? { ...run, stop } : { ...rest, stop });
  }
  const isLater = (parseClock(stop) ?? 0) > period.start;
  // From Monday to an earlier time on Monday is a week.
  const isNext =
    moment.weekday !== undefined && date === period.date && !isLater;
  return withLastDate({ ...run, stop }, isNext ? date + 7 : date);
}

export function withLastDate(
  run: RunPeriod,
  date: number,
): RunPeriod | PeriodProblem {
  const days = date - periodOf(run).date + 1;
  if (days > MOST_DAYS) return "days";
  const isLater = (parseClock(run.stop) ?? 0) > (parseClock(run.start) ?? 0);
  return days < 1 || (days === 1 && !isLater)
    ? "order"
    : tidy({ ...run, days });
}

/* The calendar */

/** Counts the months, so that the next one is one more. */
export function monthOf(date: number): number {
  const at = calendar(date);
  return at.getUTCFullYear() * 12 + at.getUTCMonth();
}

/** Its name, and six weeks from Monday with null outside of the month. */
export function monthPage(month: number) {
  const year = Math.floor(month / 12);
  const first = dateOf(year, month % 12, 1) ?? 0;
  const dates = Array.from({ length: 42 }, (_, i) => {
    const date = first + i - weekdayOf(first);
    return monthOf(date) === month ? date : null;
  });
  const name = calendar(first).toLocaleString("en-GB", {
    ...{ month: "long", timeZone: "UTC" },
  });
  return { name: `${name} ${year}`, dates };
}

/* Pictures */

export interface DayMark {
  day: number;
  /** Where it begins and ends, as a share of the run. */
  from: number;
  to: number;
  /** Empty if there is no room for a name. */
  name: string;
  isWeekend: boolean;
  /** Whether a week of the run begins. */
  isWeek: boolean;
}

/** The days of a run, or none if there is only one. */
export function dayMarks(period: Period): DayMark[] {
  const { start, length, days, date } = period;
  if (days === 1) return [];
  const each = days <= 8 ? 1 : days <= 60 ? 7 : 28;
  return Array.from({ length: days }, (_, i) => {
    const day = i + 1;
    const weekday = weekdayOf(date + i);
    const name = each === 1 ? WEEKDAYS[weekday] : showDate(date + i, false);
    return {
      day,
      from: Math.max(0, i * DAY - start) / length,
      to: Math.min(1, (day * DAY - start) / length),
      name: i % each ? "" : (name ?? ""),
      isWeekend: weekday > 4,
      isWeek: i % 7 === 0,
    };
  }).filter(({ from, to }) => to > from);
}
