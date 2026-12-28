// Runs a model again to read lines of its log that the engine has dropped. The
// same model and seed give the same lines (`docs/LIMITS.md`).
import init, { StudioRun } from "./generated/wasm/sim_wasm.js";
import type { LogLine, LogQuery } from "./index";
import type { FromReader, Source, ToReader } from "./log-reader";
import { type Ids, namesFrom, search } from "./search";
import { SEED } from "./seed";

/** Lines to keep for the next question about the same ones. */
const KEPT = 100_000;
/** Work between two looks at new questions, as `StudioRun.runFor` counts it. */
const PIECE = 20_000;
/** Lines that go to the page at once. Making text of them takes its time. */
const PART = 5000;
const SLICE_MS = 30;

const reply = (message: FromReader) => self.postMessage(message);
const engine = init();

/** All lines between `from` and `to` that fit `about`, the oldest first. */
let cache = { about: "", from: 0, to: 0, lines: [] as LogLine[] };
/** The latest question. Earlier ones end when they see that it changed. */
let latest = -1;
let taken = () => {};

self.onmessage = async ({ data }: MessageEvent<ToReader>) => {
  if (data.type === "next") return taken();
  const { id } = data;
  latest = id;
  taken();
  try {
    await engine;
    if (data.type === "page") {
      const lines = await page(data);
      if (lines) reply({ type: "page", id, lines });
    } else if (await read(data)) reply({ type: "read", id });
  } catch (error) {
    reply({ type: "failed", id, message: String(error) });
  }
};

type Question = Exclude<ToReader, { type: "next" }>;

const everything = Number.MAX_SAFE_INTEGER;

/** Gives all lines that fit, part by part, until `each` returns false. */
async function replay(
  { id, source, query, count }: Question,
  /** Up to this line. */
  end: number,
  each: (lines: LogLine[], next: number) => boolean | Promise<boolean>,
): Promise<boolean> {
  const { model, layout }: Source = source;
  const names = namesFrom(model);
  const run = new StudioRun(model, layout, SEED);
  try {
    run.keepLines();
    const ids: Ids = JSON.parse(run.ids());
    const last = Math.min(count, end);
    // Where to look is up to whoever asks.
    const { before: _, after = -1, ...rest } = query;
    const about: LogQuery = { ...rest, most: everything };
    let began = performance.now();
    while (true) {
      const isOver = goOn(run);
      const [, next = 0] = run.lineNumbers();
      if (next > after + 1) {
        const found = search(run, ids, names, { ...about, before: last });
        if (!(await each(found.lines.reverse(), Math.min(next, last)))) break;
      }
      run.forgetLines();
      if (isOver || next >= last) break;
      if (performance.now() - began > SLICE_MS) {
        reply({ type: "progress", id, share: next / last });
        await new Promise((go) => setTimeout(go, 0));
        if (latest !== id) return false;
        began = performance.now();
      }
    }
    return latest === id;
  } finally {
    run.free();
  }
}

/** Whether it is at its end, which can be the event where the run failed. */
function goOn(run: StudioRun): boolean {
  try {
    return run.runFor(everything, PIECE);
  } catch (error) {
    if (typeof error !== "string") throw error;
    return true;
  }
}

async function page(question: Question): Promise<LogLine[] | null> {
  const { source, query, count } = question;
  const { before = everything, after, most, ...rest } = query;
  const about = JSON.stringify([source, rest]);
  const fromCache = () => {
    const { from, to, lines } = cache;
    if (cache.about !== about) return null;
    if (after === undefined) {
      const older = lines.filter(({ line }) => line < before);
      const isAll = from === 0 || older.length >= most;
      const isNew = to >= Math.min(before, count);
      return isAll && isNew ? older.slice(-most).reverse() : null;
    }
    const later = lines.filter(({ line }) => line > after);
    const isAll = to >= count || later.length >= most;
    return isAll && from <= after + 1 ? later.slice(0, most).reverse() : null;
  };
  const known = fromCache();
  if (known) return known;

  let lines: LogLine[] = [];
  let from = after === undefined ? 0 : after + 1;
  let to = from;
  const isDone = await replay(question, before, (found, next) => {
    for (const line of found) if (line.line >= from) lines.push(line);
    to = next;
    // The first ones are enough, with some more for the next page.
    if (after !== undefined) return lines.length < Math.max(most, PART);
    // The last ones count. Cutting them seldom keeps this quick.
    if (lines.length > 2 * KEPT) {
      lines = lines.slice(-KEPT);
      from = lines[0]?.line ?? from;
    }
    return true;
  });
  if (!isDone) return null;
  cache = { about, from, to, lines };
  return fromCache() ?? [];
}

async function read(question: Question): Promise<boolean> {
  const { id } = question;
  let left: LogLine[] = [];
  const hand = async (lines: LogLine[]) => {
    const isTaken = new Promise<void>((resolve) => {
      taken = resolve;
    });
    reply({ type: "part", id, lines });
    await isTaken;
    return latest === id;
  };
  const isDone = await replay(question, everything, async (found) => {
    left = left.concat(found);
    while (left.length >= PART) {
      if (!(await hand(left.slice(0, PART)))) return false;
      left = left.slice(PART);
    }
    return true;
  });
  return isDone && (left.length === 0 || (await hand(left)));
}
