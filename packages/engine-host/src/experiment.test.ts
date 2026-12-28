import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  type FromRunner,
  type Job,
  runJob,
  type Task,
  type ToRunner,
} from "./experiment";
import { type FakeWorker, fakes } from "./fake-worker";

type Runner = FakeWorker<ToRunner, FromRunner>;

const MB = 2 ** 20;
const module = Promise.resolve({} as WebAssembly.Module);
const soon = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The run that a worker has now. */
function runOf(worker: Runner): Task {
  const last = worker.got.at(-1);
  if (last?.type !== "run") throw new Error("It has no run");
  const { scenario, replication } = last;
  return { scenario, replication };
}

async function begin(count: number) {
  const { all, open } = fakes<ToRunner, FromRunner>();
  const done: number[] = [];
  const tasks = Array.from({ length: count }, (_, replication) => ({
    ...{ scenario: 0, replication },
  }));
  const job: Job = {
    ...{ model: "", layout: "", experiments: "", tasks, memory: 1000 * MB },
    done: ({ replication }) => done.push(replication),
  };
  const { ended } = runJob(job, { open, load: () => module });
  await soon();
  const openOnes = () => all.filter(({ isOpen }) => isOpen);
  const finish = (worker: Runner) =>
    worker.say({ ...runOf(worker), outcome: "{}" });
  const busy = () =>
    openOnes().filter((it) => !done.includes(runOf(it).replication));
  return { all, done, ended, openOnes, busy, finish };
}

beforeEach(() => vi.stubGlobal("navigator", { hardwareConcurrency: 5 }));
afterEach(() => vi.unstubAllGlobals());

test("runs on all cores but one, and each run once", async () => {
  const { all, done, ended, openOnes, busy, finish } = await begin(9);
  expect(all).toHaveLength(4);
  while (done.length < 9) for (const it of busy().slice(0, 1)) finish(it);
  expect(await ended).toBeNull();
  expect(done.toSorted()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  expect(openOnes()).toEqual([]);
});

test("runs fewer at once if they need too much memory together", async () => {
  const { all, done, ended, openOnes, busy, finish } = await begin(6);
  for (const it of all) it.say({ ...runOf(it), bytes: 300 * MB });
  // Four of them would take 1200 MB.
  expect(openOnes()).toHaveLength(3);
  // What the last one did begins again first, and nothing is lost.
  const [first] = openOnes();
  if (!first) throw new Error("There is one");
  finish(first);
  expect(runOf(first)).toEqual({ scenario: 0, replication: 3 });
  expect(openOnes()).toHaveLength(3);
  while (done.length < 6) for (const it of busy().slice(0, 1)) finish(it);
  expect(await ended).toBeNull();
  expect(done.toSorted()).toEqual([0, 1, 2, 3, 4, 5]);
});

test("one run may take more than all are allowed together", async () => {
  const { all, openOnes } = await begin(2);
  for (const it of all) it.say({ ...runOf(it), bytes: 3000 * MB });
  expect(openOnes()).toHaveLength(1);
});

test("tries a run that crashed once more, alone", async () => {
  const { all, done, ended, busy, finish } = await begin(4);
  const [bad] = all;
  if (!bad) throw new Error("There is one");
  expect(runOf(bad).replication).toBe(0);
  bad.say({ ...runOf(bad), crash: "unreachable" });
  expect(bad.isOpen).toBe(false);
  expect(busy().map((it) => runOf(it).replication)).toEqual([1, 2, 3]);
  for (const it of busy()) {
    expect(busy().every((other) => runOf(other).replication !== 0)).toBe(true);
    finish(it);
  }
  expect(busy().map((it) => runOf(it).replication)).toEqual([0]);
  for (const it of busy()) finish(it);
  expect(await ended).toBeNull();
  expect(done).toEqual([1, 2, 3, 0]);
});

test("says which scenario has a run that always crashes", async () => {
  const { ended, openOnes } = await begin(1);
  for (let i = 0; i < 2; i++) {
    const [it] = openOnes();
    it?.say({ ...runOf(it), crash: "unreachable" });
  }
  const ending = await ended;
  if (!Array.isArray(ending)) throw new Error("It failed");
  expect(ending).toMatchObject({ scenario: 0, replication: 0 });
  expect(ending[0]?.message).toContain("crashed, also when it ran alone");
});
