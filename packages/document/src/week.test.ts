import type { Schedule } from "@jamlong/schema-types";
import { expect, test } from "vitest";
import v2 from "../../../crates/sim-schema/fixtures/v2/hours.json";
import v4 from "../../../crates/sim-schema/fixtures/v4/hours.json";
import { DAY, periodOf } from "./period";
import { upgrade } from "./upgrade";
import {
  changesOf,
  hoursProblem,
  levelAt,
  piecesOf,
  readDates,
  showDates,
  showHours,
} from "./week";

const run = { start: "08:00", stop: "16:00", days: 14, date: "2026-12-21" };
const period = periodOf(run);
const at = (from: string, level: number) => ({ from, level });
/** The same as in `crates/sim-compiler/tests/hours.rs`. */
const shifts: Schedule = {
  name: "Shifts",
  hours: [
    {
      days: ["mon", "tue", "wed", "thu", "fri"],
      times: [at("08:00", 2), at("16:00", 0)],
    },
    { days: ["sat"], times: [at("12:00", 0), at("09:00", 1)] },
  ],
  singles: [
    { dates: ["2026-12-25", "2026-12-26"] },
    { dates: ["2026-12-27"], times: [at("10:00", 4), at("11:00", 0)] },
  ],
};

test("a week has free days and single days", () => {
  const { first, steps } = changesOf(shifts, period.date, period.date + 13);
  expect(first).toBe(0);
  const seen = steps.map((it) => [
    ...[Math.floor(it.at / DAY) - period.date, (it.at % DAY) / 3600, it.level],
  ]);
  const work = [0, 1, 2, 3, 7, 8, 9, 10, 11].map((day) => [day, 8, 2, 16]);
  const days = [...work, [6, 10, 4, 11], [12, 9, 1, 12]];
  days.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  expect(seen).toEqual(
    days.flatMap(([day, from, level, to]) => [
      [day, from, level],
      [day, to, 0],
    ]),
  );
});

test("a free day begins when the night ends", () => {
  const nights: Schedule = {
    name: "Nights",
    hours: [
      {
        days: ["mon", "tue", "wed", "thu", "fri"],
        times: [at("22:00", 3), at("06:00", 1)],
      },
    ],
  };
  const saturday = period.date + 5;
  expect(piecesOf(nights, saturday)).toEqual([
    { from: 0, to: 6 * 3600, level: 3 },
    { from: 6 * 3600, to: DAY, level: 0 },
  ]);
  const nine = saturday * DAY + 9 * 3600;
  const time = nine - period.date * DAY - period.start;
  expect(levelAt(nights, period, time)).toEqual({
    level: 0,
    next: time + 45 * 3600,
  });
});

test("one list of times holds for every day", () => {
  const daily: Schedule = { name: "", hours: [{ times: [at("08:00", 2)] }] };
  expect(changesOf(daily, 0, 30)).toEqual({ first: 2, steps: [] });
  expect(levelAt(daily, period, 0)).toEqual({ level: 2, next: null });
});

test("says the hours in one line", () => {
  expect(showHours(shifts, "free")).toBe(
    "Mon to Fri 08:00 2, 16:00 0; Sat 09:00 1, 12:00 0; " +
      "25/12/2026, 26/12/2026 free; 27/12/2026 10:00 4, 11:00 0",
  );
});

test("reads dates as people write them", () => {
  expect(readDates("25/12, 1 Jan", period)).toEqual([
    ...["2026-12-25", "2027-01-01"],
  ]);
  const span = readDates("30/12/2026 – 2/1/2027", period);
  expect(span).toHaveLength(4);
  expect(showDates(span ?? [])).toBe("30/12/2026 – 02/01/2027");
  for (const bad of ["", "31/2", "Monday", "2/1/2027 – 30/12/2026", "8:00"]) {
    expect(readDates(bad, period), bad).toBeNull();
  }
});

test("finds what is wrong with hours", () => {
  expect(hoursProblem([], [])).toBe("days");
  expect(hoursProblem(["mon"], [])).toBe("times");
  expect(hoursProblem(["mon"], [at("8", 1)])).toBe("clock");
  expect(hoursProblem(["mon"], [at("8:00", -1)])).toBe("level");
  expect(hoursProblem(["mon"], [at("0:00", 1), at("24:00", 1)])).toBe("twice");
  expect(hoursProblem(["mon"], [at("8:00", 0)])).toBeNull();
});

test("schedules of version 2 leave the floor", () => {
  // The engine also writes what a file does not say.
  const { model } = upgrade({ model: v2 });
  const { blocks, subsystems, ...rest } = model as unknown as typeof v4;
  expect(rest.schedules).toEqual(v4.schedules);
  expect(rest.arrivalRates).toEqual(v4.arrivalRates);
  expect(Object.keys(blocks)).toEqual(Object.keys(v4.blocks));
  expect(blocks.crew.settings.schedule).toBe("both");
  expect(blocks.orders.settings.schedule).toBe("both-rate");
  expect((blocks.door.settings as { schedule?: null }).schedule).toBeNull();
  expect(blocks.copy.settings).toEqual(v4.blocks.copy.settings);
  expect(subsystems.line.settings).toEqual(v4.subsystems.line.settings);
  expect(subsystems.line.blocks.work.settings.schedule).toBe("shift-2");
});

test("scenarios that changed the times of a schedule change its hours", () => {
  const times = [{ from: "08:00", level: 3 }];
  const old = {
    model: {
      ...{ schemaVersion: 2, name: "Old" },
      blocks: {
        shift: { name: "Shift", settings: { kind: "schedule", times } },
        orders: { name: "Orders", settings: { kind: "source" } },
      },
    },
    experiments: {
      schemaVersion: 2,
      factors: [
        { id: "f1", block: "shift", key: "times" },
        { id: "f2", block: "orders", key: "every" },
      ],
      scenarios: [
        { id: "s1", name: "More", values: { f1: times, f2: "3 min" } },
      ],
    },
  };
  const { experiments } = upgrade(old);
  expect(experiments).toMatchObject({
    factors: [
      { id: "f1-hours", block: "shift", key: "hours" },
      { id: "f2", block: "orders", key: "every" },
    ],
    scenarios: [{ values: { "f1-hours": [{ times }], f2: "3 min" } }],
  });
});
