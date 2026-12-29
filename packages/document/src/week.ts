// Working hours and arrival rates: what their weekdays and single days come to.
// The engine has the same rules (`crates/sim-compiler/src/hours.rs`).
import type { Schedule, ScheduleTime, Weekday } from "@jamlong/schema-types";
import {
  DAY,
  dayAt,
  type Period,
  readMoment,
  showDate,
  WEEKDAYS,
  weekdayOf,
} from "./period";
import { parseClock, showClock } from "./quantity";

/** As in files, from Monday. */
export const WEEK: Weekday[] = [
  ...(["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const),
];

export interface Step {
  /** Seconds after midnight, or after the midnight of 1 January 1970. */
  at: number;
  level: number;
}

/** What a new schedule begins with: two people who take turns at lunch. */
export const DAY_SHIFT: ScheduleTime[] = [
  { from: "08:00", level: 2 },
  { from: "12:00", level: 1 },
  { from: "13:00", level: 2 },
  { from: "16:00", level: 0 },
];

/** The weekdays of some hours. Without a list, it is every day. */
export const daysOf = ({ days }: { days?: Weekday[] }) => days ?? WEEK;

/** Those that can be read, from morning to evening. Null if there are none. */
function inOrder(times: ScheduleTime[] | undefined): Step[] | null {
  const steps = (times ?? []).flatMap(({ from, level }) => {
    const clock = parseClock(from);
    return clock === null ? [] : [{ at: clock % DAY, level }];
  });
  return steps.length > 0 ? steps.sort((a, b) => a.at - b.at) : null;
}

const isoOf = (date: number) =>
  new Date(date * DAY * 1000).toISOString().slice(0, 10);

/** The hours of one date. Null if it is free. */
function hoursOn({ hours, singles }: Schedule, date: number): Step[] | null {
  const single = singles?.find((it) => it.dates.includes(isoOf(date)));
  if (single) return inOrder(single.times);
  const day = WEEK[weekdayOf(date)] as Weekday;
  return inOrder(hours.find((it) => daysOf(it).includes(day))?.times);
}

/**
 * How the number changes from one date to another, and what it is at the first
 * midnight. A free day begins when the work of the evening before ends: at the
 * first time of the day before.
 */
export function changesOf(schedule: Schedule, from: number, to: number) {
  let before = hoursOn(schedule, from - 1);
  let level = before?.at(-1)?.level ?? 0;
  const first = level;
  const steps: Step[] = [];
  const put = (at: number, next: number) => {
    if (next !== level) steps.push({ at, level: next });
    level = next;
  };
  for (let date = from; date <= to; date++) {
    const hours = hoursOn(schedule, date);
    if (hours) for (const it of hours) put(date * DAY + it.at, it.level);
    else if (before?.[0]) put(date * DAY + before[0].at, 0);
    before = hours;
  }
  return { first, steps };
}

/** The number at a time of the run, and when it changes next. */
export function levelAt(schedule: Schedule, period: Period, time: number) {
  const now = period.date * DAY + period.start + time;
  const date = Math.floor(now / DAY);
  // Long enough to come past every holiday of a year.
  const { first, steps } = changesOf(schedule, date, date + 370);
  const at = steps.findIndex((it) => it.at > now);
  const past = at < 0 ? steps : steps.slice(0, at);
  return {
    level: past.at(-1)?.level ?? first,
    next: at < 0 ? null : (steps[at]?.at ?? 0) - now + time,
  };
}

/** One date in pieces with the same number each, from 0:00 to 24:00. */
export function piecesOf(schedule: Schedule, date: number) {
  const { first, steps } = changesOf(schedule, date, date);
  const pieces: { from: number; to: number; level: number }[] = [];
  let [from, level] = [0, first];
  for (const it of [...steps, { at: (date + 1) * DAY, level: 0 }]) {
    const to = it.at - date * DAY;
    if (to > from) pieces.push({ from, to, level });
    [from, level] = [to, it.level];
  }
  return pieces;
}

export const allTimes = ({ hours, singles }: Schedule): ScheduleTime[] => [
  ...hours.flatMap((it) => it.times),
  ...(singles ?? []).flatMap((it) => it.times ?? []),
];

export const mostOf = (schedule: Schedule) =>
  Math.max(0, ...allTimes(schedule).map((it) => it.level));

/** What is wrong with the hours of some days. */
export type HoursProblem = "days" | "times" | "clock" | "level" | "twice";

export function hoursProblem(
  days: unknown[],
  times: ScheduleTime[],
): HoursProblem | null {
  if (days.length === 0) return "days";
  if (times.length === 0) return "times";
  const clocks = times.map((it) => parseClock(it.from));
  if (clocks.includes(null)) return "clock";
  if (times.some((it) => !(it.level >= 0))) return "level";
  return new Set(clocks.map((it) => (it ?? 0) % DAY)).size < clocks.length
    ? "twice"
    : null;
}

const listed = (all: string[]) =>
  all.length < 2
    ? all.join("")
    : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;

/** Neighbours together, as 0 to 4, 6. Two of them stay two. */
function joined(all: number[], show: (it: number) => string, between: string) {
  const spans: [number, number][] = [];
  for (const it of [...all].sort((a, b) => a - b)) {
    const last = spans.at(-1);
    if (last && it - last[1] <= 1) last[1] = it;
    else spans.push([it, it]);
  }
  return spans.flatMap(([a, b]) => {
    if (b - a > 1) return [show(a) + between + show(b)];
    return b > a ? [show(a), show(b)] : [show(a)];
  });
}

export function showDays(days: Weekday[]): string {
  const all = days.map((it) => WEEK.indexOf(it));
  if (all.length === 7) return "Every day";
  return listed(joined(all, (it) => WEEKDAYS[it] ?? "", " to "));
}

const numberOf = (iso: string) => Date.parse(iso) / (DAY * 1000);

export const showDates = (dates: string[]): string =>
  joined(
    dates.map(numberOf).filter(Number.isFinite),
    (it) => showDate(it),
    " – ",
  ).join(", ");

/** The most dates that can be typed as one span. */
const LONGEST = 366;

/**
 * 25/12, 24/12/2026 – 1/1/2027 or 25 Dec. A date without a year is the next one
 * from the start of the run. Null if it cannot be read.
 */
export function readDates(text: string, period: Period): string[] | null {
  const found = new Set<number>();
  for (const part of text.split(/[,;]/)) {
    if (!part.trim()) continue;
    const ends = part.split(/\s+to\s+|\s*–\s*|\s+-\s+/).map((it) => {
      const moment = readMoment(it, period);
      return moment?.time ? null : (moment?.date ?? null);
    });
    const [from, to = from] = ends;
    if (ends.length > 2 || from == null || to == null) return null;
    if (to < from || to - from > LONGEST) return null;
    for (let date = from; date <= to; date++) found.add(date);
  }
  const dates = [...found].sort((a, b) => a - b).map(isoOf);
  return dates.length > 0 ? dates : null;
}

const showTimes = (times: ScheduleTime[] | undefined) =>
  (inOrder(times) ?? [])
    .map(({ at, level }) => `${showClock(at, at % 60 !== 0)} ${level}`)
    .join(", ");

/** All of it in one line. `free` is what a day without hours is called. */
export const showHours = ({ hours, singles }: Schedule, free: string) =>
  [
    ...hours.map((it) => `${showDays(daysOf(it))} ${showTimes(it.times)}`),
    ...(singles ?? []).map(
      ({ dates, times }) => `${showDates(dates)} ${showTimes(times) || free}`,
    ),
  ].join("; ");

/** The Monday of the week in which the clock is. */
export function mondayAt(period: Period, time: number): number {
  const date = period.date + dayAt(period, time) - 1;
  return date - weekdayOf(date);
}
