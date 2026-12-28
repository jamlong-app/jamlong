import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type FakeWorker, fakes } from "./fake-worker";
import type { Frame, FromWorker, LogQuery, ToWorker } from "./index";
import { standardLimits } from "./limits";
import type { FromReader, ToReader } from "./log-reader";
import { WorkerHost } from "./worker-host";

const model = {} as Parameters<WorkerHost["check"]>[0];
const layout = {} as Parameters<WorkerHost["check"]>[1];
const query: LogQuery = { kinds: [], element: null, find: "", most: 2 };

const block = { waiting: 0, finished: 0 };
const running = {
  ...{ status: "running", time: 5, problems: [] },
  blocks: { a: block, b: { ...block, waiting: 12_000_000 } },
  ...{ links: {}, trips: {}, pools: {} },
  log: { first: 100, count: 500, rate: 0 },
} as unknown as Frame;

function open() {
  const engines = fakes<ToWorker, FromWorker>();
  const readers = fakes<ToReader, FromReader>();
  const host = new WorkerHost(engines.open, readers.open);
  const frames: Frame[] = [];
  host.onFrame((frame) => frames.push(frame));
  const now = () => engines.all.at(-1) as FakeWorker<ToWorker, FromWorker>;
  return { host, frames, now, engines: engines.all, readers: readers.all };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("opens another engine after a crash, and says where most orders were", async () => {
  const { host, frames, now, engines } = open();
  now().say({ type: "ready", hash: "x" });
  host.command({ do: "speed", speed: 600 });
  host.stopAt([{ element: "a", kinds: [] }]);
  host.limit({ ...standardLimits, orders: 7 });
  now().say({ type: "frame", frame: running });
  const checked = host.check(model, layout);
  const about = host.about(3);
  now().say({ type: "crashed", message: "unreachable", bytes: 3e9 });

  expect(engines.map(({ isOpen }) => isOpen)).toEqual([false, true]);
  const { status, problems } = frames.at(-1) ?? {};
  expect(status).toBe("failed");
  expect(problems).toHaveLength(1);
  expect(problems?.[0]).toMatchObject({ element: "b", severity: "error" });
  expect(problems?.[0]?.message).toContain("ran out of memory");
  // Nobody waits for ever.
  expect((await checked)[0]?.message).toContain("ran out of memory");
  expect(await about).toBeNull();
  // The new one knows all that the old one knew.
  expect(now().got).toEqual([
    { type: "command", command: { do: "speed", speed: 600 } },
    { type: "limits", limits: { ...standardLimits, orders: 7 } },
    { type: "stops", stops: [{ element: "a", kinds: [] }] },
  ]);
  host.close();
});

test("an engine that never loads is not opened again", async () => {
  const { host, now, engines } = open();
  const checked = host.check(model, layout);
  now().onerror?.({ message: "404" });
  expect(engines).toHaveLength(1);
  expect((await checked)[0]?.message).toContain("failed to load");
  expect((await host.check(model, layout))[0]?.message).toContain("Load the");
  expect(await host.log(query)).toEqual([]);
  host.close();
});

test("notices when the engine does not answer, and can end it", async () => {
  const { host, frames, now, engines } = open();
  const silence: boolean[] = [];
  host.onSilence((isSilent) => silence.push(isSilent));
  now().say({ type: "ready", hash: "x" });
  await vi.advanceTimersByTimeAsync(10_000);
  // Without anything to do there is no question.
  expect(now().got).toEqual([]);

  now().say({ type: "frame", frame: running });
  await vi.advanceTimersByTimeAsync(1000);
  expect(now().got).toEqual([{ type: "ping" }]);
  now().say({ type: "pong" });
  await vi.advanceTimersByTimeAsync(4500);
  expect(silence).toEqual([true]);
  now().say({ type: "pong" });
  expect(silence).toEqual([true, false]);

  await vi.advanceTimersByTimeAsync(4500);
  host.restart();
  expect(silence).toEqual([true, false, true, false]);
  expect(engines).toHaveLength(2);
  expect(frames.at(-1)?.problems[0]?.message).toContain("You stopped");
  host.close();
});

test("asks a second engine for lines that the first one dropped", async () => {
  const { host, now, readers } = open();
  now().say({ type: "ready", hash: "x" });
  host.load(model, layout, "run");
  now().say({ type: "frame", frame: running });
  const answer = async (isAll: boolean) => {
    const last = now().got.at(-1);
    if (last?.type !== "log") throw new Error("It was asked");
    now().say({ type: "answer", id: last.id, answer: { lines: [], isAll } });
  };

  // What there is, is enough while the run goes on.
  const live = host.log(query);
  answer(false);
  expect(await live).toEqual([]);
  expect(readers).toHaveLength(0);

  const shares: (number | null)[] = [];
  host.onReading((share) => shares.push(share));
  const old = host.log({ ...query, all: true });
  answer(false);
  await vi.advanceTimersByTimeAsync(0);
  const [reader] = readers;
  const asked = reader?.got[0];
  expect(asked).toMatchObject({ type: "page", count: 500 });
  if (asked?.type !== "page") throw new Error("It was asked");
  reader?.say({ type: "progress", id: asked.id, share: 0.5 });
  const line = { line: 3 } as never;
  reader?.say({ type: "page", id: asked.id, lines: [line] });
  expect(await old).toEqual([line]);
  expect(shares).toEqual([0.5, null]);

  // One that is cancelled still gets an end.
  const taken: number[] = [];
  const read = host.readLog(query, (lines) => taken.push(lines.length));
  const next = reader?.got.at(-1);
  if (next?.type !== "read") throw new Error("It was asked");
  reader?.say({ type: "part", id: next.id, lines: [line, line] });
  expect(reader?.got.at(-1)).toEqual({ type: "next" });
  host.cancelReading();
  expect(await read).toBe(false);
  expect(taken).toEqual([2]);
  expect(reader?.isOpen).toBe(false);
  host.close();
});
