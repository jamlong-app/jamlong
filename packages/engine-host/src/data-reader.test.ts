import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DataReader, type FromData, type ToData } from "./data-reader";
import { fakes } from "./fake-worker";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const nothing = { tables: [], mayBeOld: false };

test("gives each answer to the question it belongs to", async () => {
  const workers = fakes<ToData, FromData>();
  const reader = new DataReader(workers.open);
  // Nothing is open yet, so there is nothing to close.
  await reader.close("a");
  expect(workers.all).toHaveLength(0);
  const opened = reader.open("a", "csv", []);
  const copied = reader.copy("a", "orders", "");
  const [worker] = workers.all;
  worker?.say({ id: 1, problem: { is: "noTable", table: "orders" } });
  worker?.say({ id: 0, gives: nothing });
  await expect(opened).resolves.toBe(nothing);
  await expect(copied).rejects.toMatchObject({
    problem: { is: "noTable", table: "orders" },
  });
});

test("ends a condition that never ends, and can open again", async () => {
  const workers = fakes<ToData, FromData>();
  const reader = new DataReader(workers.open);
  const slow = reader.copy("a", "orders", "endless");
  const next = reader.copy("a", "orders", "");
  const all = Promise.all(
    [slow, next].map((it) =>
      expect(it).rejects.toMatchObject({ problem: { is: "tooSlow" } }),
    ),
  );
  vi.advanceTimersByTime(60_000);
  await all;
  const opened = reader.open("a", "csv", []);
  expect(workers.all).toHaveLength(2);
  workers.all[1]?.say({ id: 2, gives: nothing });
  await expect(opened).resolves.toBe(nothing);
  // Nobody waits any more.
  expect(vi.getTimerCount()).toBe(0);
});
