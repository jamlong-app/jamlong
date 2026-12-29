import type { RunPeriod } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import {
  dayMarks,
  monthOf,
  monthPage,
  periodOf,
  showDate,
  showMoment,
  showPeriod,
  showSpan,
  showTime,
  showTimeInTable,
  timeOf,
  withFirstDate,
  withLastDate,
  withStart,
  withStop,
} from "./period";

const HOUR = 3600;
const day: RunPeriod = { start: "08:00", stop: "16:00" };
const week: RunPeriod = { ...day, days: 5 };
const dated: RunPeriod = { ...day, days: 7, date: "2026-12-30" };

/** The date of 5 January 2026, on which a run without a date begins. */
const monday = periodOf(day).date;

test("a run of one day has its date in the clock, but not in lists", () => {
  const period = periodOf(day);
  expect(period).toMatchObject({ length: 8 * HOUR, days: 1 });
  const time = 75 * 60 + 30.25;
  expect(showMoment(period, time)).toBe("05/01/2026 09:15:30.250");
  expect(showTime(period, time)).toBe("09:15:30.250");
  expect(showTimeInTable(period, 0)).toBe("08:00:00");
  expect(showPeriod(day)).toEqual(["05/01/2026 08:00", "05/01/2026 16:00"]);
  expect(dayMarks(period)).toEqual([]);
});

test("without a number of days, a run can pass midnight", () => {
  const night = periodOf({ start: "22:00", stop: "06:00" });
  expect(night).toMatchObject({ length: 8 * HOUR, days: 2 });
  expect(showTime(night, HOUR, false)).toBe("05/01/2026 23:00");
  expect(showTime(night, 4 * HOUR, false)).toBe("06/01/2026 02:00");
  const { length } = periodOf({ start: "08:00", stop: "08:00" });
  expect(length).toBe(24 * HOUR);
});

test("moments of several days have their date", () => {
  const period = periodOf(week);
  expect(period.length).toBe((4 * 24 + 8) * HOUR);
  expect(showTime(period, 16 * HOUR - 0.001)).toBe("05/01/2026 23:59:59.999");
  expect(showTime(period, 16 * HOUR)).toBe("06/01/2026 00:00:00.000");
  expect(showPeriod(week)).toEqual(["05/01/2026 08:00", "09/01/2026 16:00"]);
  expect(showSpan(period.length)).toBe("4 days and 8 hours");

  const dates = periodOf(dated);
  expect(showPeriod(dated)).toEqual(["30/12/2026 08:00", "05/01/2027 16:00"]);
  expect(showTime(dates, 48 * HOUR, false)).toBe("01/01/2027 08:00");
  expect(showTimeInTable(dates, 48 * HOUR)).toBe("2027-01-01 08:00:00");
});

test("midnight at the end belongs to the last day only if it is 24:00", () => {
  const whole = periodOf({ start: "00:00", stop: "24:00", days: 2 });
  const end = (period: typeof whole) => showMoment(period, period.length);
  expect(end(whole)).toBe("06/01/2026 24:00:00.000");
  expect(showTime(whole, 24 * HOUR, false)).toBe("06/01/2026 00:00");
  const evening = { start: "08:00", stop: "24:00" };
  expect(end(periodOf(evening))).toBe("05/01/2026 24:00:00.000");
  const next = { start: "08:00", stop: "00:00" };
  expect(end(periodOf(next))).toBe("06/01/2026 00:00:00.000");
});

test("reads moments as people type them", () => {
  const period = periodOf(week);
  const read = (text: string, now = 0) => {
    const time = timeOf(text, period, now);
    return time === null ? null : showTime(period, time, false).slice(0, 16);
  };
  expect(read("9:15")).toBe("05/01/2026 09:15");
  // On the day that shows, or on the first day that has it.
  expect(read("9:15", 30 * HOUR)).toBe("06/01/2026 09:15");
  expect(read("7:00")).toBe("06/01/2026 07:00");
  for (const same of [
    ...["07/01/2026 9:15", "7/1 9:15", "7.1.2026 9:15", "2026-01-07 9:15"],
    ...["7 Jan 9:15", "7 January 2026, 9:15", "wed 9:15", "day 3 9:15"],
  ]) {
    expect(read(same), same).toBe("07/01/2026 09:15");
  }
  expect(read("Thursday")).toBe("08/01/2026 00:00");
  expect(read("5/1")).toBe("05/01/2026 08:00");
  for (const bad of [
    ...["", "x", "7/1 25:00", "day 6 9:00", "9/1 17:00", "5/1 7:00"],
    ...["sat 9:00", "7/13 9:00", "31/2 9:00", "10/1 9:00", "9"],
  ]) {
    expect(read(bad), bad).toBeNull();
  }
  // Without a year, it is the first such date of the run.
  const dates = periodOf(dated);
  expect(showTime(dates, timeOf("2/1 9:00", dates, 0) ?? 0)).toContain(
    "02/01/2027 09:00",
  );
});

test("the start is typed, and the stop moves along", () => {
  expect(withStart(day, "9:30")).toEqual({ start: "9:30", stop: "16:00" });
  expect(withStart(week, "07/01/2026 7:00")).toEqual({
    ...week,
    ...{ start: "7:00", date: "2026-01-07" },
  });
  expect(withStart(week, "Wed")).toEqual({ ...week, date: "2026-01-07" });
  for (const bad of ["24:00", "31/2/2026 8:00", "soon"]) {
    expect(withStart(day, bad), bad).toBe("start");
  }
});

test("the stop is typed", () => {
  expect(withStop(day, "09/01/2026 16:00")).toEqual(week);
  expect(withStop(day, "9/1")).toEqual(week);
  expect(withStop(day, "Fri")).toEqual(week);
  expect(withStop(day, "day 5 16:00")).toEqual(week);
  expect(withStop(week, "17:30")).toEqual({ ...week, stop: "17:30" });
  // Monday to Monday is a week, not nothing.
  expect(withStop(day, "Mon 07:00")).toMatchObject({ days: 8 });
  expect(withStop(dated, "3/1 16:00")).toMatchObject({ days: 5 });
  expect(withStop(day, "5/1/2026 07:00")).toBe("order");
  expect(withStop(day, "4/1/2026 16:00")).toBe("order");
  expect(withStop(day, "9/1/2028 16:00")).toBe("days");
  expect(withStop(day, "later")).toBe("stop");
});

test("a night is one night until it is given days", () => {
  const night = withStop({ start: "22:00", stop: "23:00" }, "06:00");
  expect(night).toEqual({ start: "22:00", stop: "06:00" });
  expect(withStop(night as RunPeriod, "23:00")).toEqual({
    ...{ start: "22:00", stop: "23:00" },
  });
  expect(withLastDate(night as RunPeriod, monday)).toBe("order");
  expect(withLastDate(night as RunPeriod, monday + 1)).toEqual(night);
});

test("the first and last date are chosen in the calendar", () => {
  expect(withLastDate(day, monday + 4)).toEqual(week);
  expect(withLastDate(week, monday)).toEqual(day);
  expect(withLastDate(week, monday - 1)).toBe("order");
  expect(withLastDate(week, monday + 365)).toMatchObject({ days: 366 });
  expect(withLastDate(week, monday + 366)).toBe("days");
  const later = withFirstDate(week, monday + 2);
  expect(later).toEqual({ ...week, date: "2026-01-07" });
  // The date of a model without one is not written.
  expect(withFirstDate(later, monday)).toEqual(week);
});

test("a month has six weeks from Monday", () => {
  const { name, dates } = monthPage(monthOf(monday));
  expect(name).toBe("January 2026");
  expect(dates).toHaveLength(42);
  // 1 January 2026 was a Thursday.
  expect(dates.findIndex((date) => date !== null)).toBe(3);
  expect(dates[7]).toBe(monday);
  expect(dates.filter((date) => date !== null)).toHaveLength(31);
  const before = monthPage(monthOf(monday) - 1);
  expect(before.name).toBe("December 2025");
  expect(showDate(before.dates.findLast((it) => it !== null) ?? 0)).toBe(
    "31/12/2025",
  );
});

test("the days have marks, and names where there is room", () => {
  const marks = dayMarks(periodOf({ ...week, date: "2026-01-08" }));
  expect(marks.map(({ name }) => name).join()).toBe("Thu,Fri,Sat,Sun,Mon");
  expect(marks.map(({ isWeekend }) => isWeekend)).toEqual([
    ...[false, false, true, true, false],
  ]);
  expect(marks[0]?.from).toBe(0);
  expect(marks[1]?.from).toBeCloseTo(16 / 104);
  expect(marks.at(-1)?.to).toBe(1);
  const long = dayMarks(periodOf({ ...day, days: 28, date: "2026-01-05" }));
  expect(long.map(({ name }) => name).filter(Boolean)).toEqual([
    ...["05/01", "12/01", "19/01", "26/01"],
  ]);
});
