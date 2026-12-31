// Whether the numbers that people read are those of the engine. Every example
// runs in the real engine. Then the Results panel, the list of runs, the report
// and the CSV files are made from it, and each number in them is read back and
// compared with the JSON of the engine. What each number should be is written
// down here again, and not taken from the code that shows it.
import { readdirSync, readFileSync } from "node:fs";
import {
  type Doc,
  experimentsOf,
  findIn,
  parseCsv,
  titleOf,
  toDoc,
} from "@jamlong/document";
import {
  type Evaluation,
  type Frame,
  type Kpi,
  type LogLine,
  logKinds,
  type Results,
} from "@jamlong/engine-host";
import { type AllIds, liveOf } from "@jamlong/engine-host/frame";
import { namesFrom, search } from "@jamlong/engine-host/search";
import {
  evaluateExperiment,
  initSync,
  runModel,
  ScenarioRuns,
  StudioRun,
} from "@jamlong/engine-host/wasm";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, expect, test, vi } from "vitest";
import { BottomPanel } from "./BottomPanel";
import { wordsOf } from "./experiment";
import {
  saveExperiment,
  saveExperimentRuns,
  saveOutput,
  saveResults,
  saveRuns,
} from "./export";
import { reportOf } from "./report";
import { addSamples, type History, type Run } from "./runs";
import { engine, get, set, type Tab, useStudio } from "./store";

const files: { name: string; parts: (string | Blob)[] }[] = [];
vi.mock("./files", async (load) => ({
  ...(await load<typeof import("./files")>()),
  saveAs: (name: string, _: string, parts: (string | Blob)[]) =>
    files.push({ name, parts }),
}));

const root = new URL("../../../", import.meta.url);
const wasm = "packages/engine-host/src/generated/wasm/sim_wasm_bg.wasm";
const LONGEST = 60_000;
const SEED = 42;
/** Samples of the chart after the first one. */
const SAMPLES = 240;
const [EVERYTHING, ALL_KINDS] = [1e12, 0xffffffff];
beforeAll(() => {
  initSync({ module: readFileSync(new URL(wasm, root)) });
});

/* What the engine says */

type Unit = "time" | "share" | "money" | "count" | "metres";
interface Total {
  of: string;
  label: string;
  value: number;
  unit: Unit;
}

/** The name in the CSV file of every total that the engine can give. */
const names: Record<string, [string, Unit]> = {
  created: ["Created", "count"],
  left: ["Completed", "count"],
  used: ["Became a part", "count"],
  lost: ["Reneged", "count"],
  timeInSystem: ["Average time in system", "time"],
  mostWaiting: ["Maximum queue length", "count"],
  utilisation: ["Utilisation", "share"],
  "blocks.entered": ["Came in", "count"],
  "blocks.left": ["Went on", "count"],
  "blocks.averageWaiting": ["Average queue length", "count"],
  "blocks.mostWaiting": ["Maximum queue length", "count"],
  "blocks.waitingTime": ["Mean wait", "time"],
  "blocks.utilisation": ["Utilisation", "share"],
  "blocks.blocked": ["Blocked, on average", "count"],
  "blocks.gaveUp": ["Reneged", "count"],
  "blocks.timed": ["Time measured, on average", "time"],
  "pools.inUse": ["In use, on average", "count"],
  "pools.utilisation": ["Utilisation", "share"],
  "outages.count": ["Stops", "count"],
  "outages.down": ["Stopped", "share"],
  "fleets.trips": ["Delivered", "count"],
  "fleets.waitingTime": ["Wait for a vehicle, on average", "time"],
  "fleets.emptyDistance": ["Driven without a load", "metres"],
  "fleets.loadedDistance": ["Driven with a load", "metres"],
  "fleets.idle": ["Without work", "share"],
  "fleets.empty": ["Drives without a load", "share"],
  "fleets.handling": ["Loads and unloads", "share"],
  "fleets.loaded": ["Drives with a load", "share"],
  "fleets.charging": ["Charges, or waits to", "share"],
  "fleets.heldUp": ["Held up by others", "share"],
  "storages.average": ["Places in use, on average", "count"],
  "storages.most": ["Places in use at most", "count"],
  "storages.stored": ["Put away", "count"],
  "storages.taken": ["Taken out", "count"],
  "storages.stayTime": ["Time in storage, on average", "time"],
  "storages.machines.waitingTime": ["Wait for a machine, on average", "time"],
  "storages.machines.idle": ["Without work", "share"],
  "storages.machines.empty": ["Moves without a load", "share"],
  "storages.machines.handling": ["Picks up and puts down", "share"],
  "storages.machines.loaded": ["Moves with a load", "share"],
  "belts.trips": ["Got on", "count"],
  "belts.average": ["On it, on average", "count"],
  "belts.most": ["On it at most", "count"],
  "belts.blocked": ["First one waits", "share"],
  "types.created": ["Created", "count"],
  "types.left": ["Completed", "count"],
  "types.timeInSystem": ["Average time in system", "time"],
  "states.entered": ["Came in", "count"],
  "states.average": ["In it, on average", "count"],
  "states.most": ["In it, at most", "count"],
  "states.time": ["Stay, on average", "time"],
  "states.share": ["Share that finishes in it", "share"],
  "costs.total": ["Cost", "money"],
  "costs.each": ["Cost per completed entity", "money"],
  "costs.work": ["Cost while busy", "money"],
  "costs.idle": ["Cost of idle time", "money"],
  "costs.orders": ["Cost per entity, in total", "money"],
  "costs.keep": ["Holding cost", "money"],
};
const statistics: Record<string, string> = {
  average: "Mean",
  orders: "Count",
  smallest: "Minimum",
  largest: "Maximum",
  within: "In target",
};
const below = ["Median", "90th percentile", "95th percentile"];

/** Whether logic records seconds under this name. In the examples, that is how
 * long an entity has been there. */
function isTime({ model }: Doc, name: string): boolean {
  const [, after = ""] = JSON.stringify(model).split(
    new RegExp(`(?:"record","name":|record\\(\\\\?)"${name}`),
  );
  return after.slice(0, 40).includes("entity.age");
}

const isKpi = (it: unknown): it is Kpi =>
  typeof it === "object" && it !== null && "mean" in it;

/** Every total in the JSON, whatever it is. One without a name here fails. */
function totalsIn(doc: Doc, results: Results): Total[] {
  const all: Total[] = [];
  const add = (of: string, label: string, kpi: Kpi, unit: Unit) =>
    kpi.mean !== null && all.push({ of, label, value: kpi.mean, unit });
  const walk = (it: object, path: string, of: string) => {
    for (const [key, value] of Object.entries(it)) {
      const at = path ? `${path}.${key}` : key;
      if (at === "statistics") {
        for (const s of value as NonNullable<Results["statistics"]>) {
          const unit: Unit = s.shows === "number" ? "count" : s.shows;
          const name = titleOf(doc, s.id);
          for (const [part, kpi] of Object.entries(s)) {
            if (part === "below")
              (kpi as unknown as Kpi[]).forEach((it, i) => {
                add(name, below[i] as string, it, unit);
              });
            else if (isKpi(kpi)) {
              const own = { orders: "count", within: "share" }[part] as Unit;
              add(name, statistics[part] ?? `? ${part}`, kpi, own ?? unit);
            }
          }
        }
      } else if (at === "tallies") {
        for (const t of value as NonNullable<Results["tallies"]>) {
          const name = titleOf(doc, t.block);
          add(name, `${t.name}, how often`, t.count, "count");
          const unit = isTime(doc, t.name) ? "time" : "count";
          if (t.value) add(name, `${t.name}, average`, t.value, unit);
        }
      } else if (isKpi(value)) {
        const [label, unit] = names[at] ?? [`? ${at}`, "count" as const];
        // Most objects have only some kinds of cost, and are never blocked.
        const isRare = /^(costs\.(work|idle|orders|keep)|blocks\.blocked)$/;
        if (isRare.test(at) && !value.mean) continue;
        add(of, label, value, unit);
      } else if (Array.isArray(value)) {
        for (const item of value) {
          const name = titleOf(doc, item.id);
          walk(item, at === "costs.rows" ? "costs" : at, name);
        }
      } else if (value && typeof value === "object") walk(value, at, of);
    }
  };
  walk(results, "", "");
  return all;
}

/* What is on the page */

const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replace(/&#(39|x27);/g, "'")
    .replaceAll("&amp;", "&");

/** Pairs of a name and what stands beside it. */
const pairsIn = (html: string) =>
  [...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map(
    ([, name = "", value = ""]) =>
      [plain(name), plain(value)] as [string, string],
  );
const rowsIn = (html: string) =>
  [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].map(([, row = ""]) =>
    [...row.matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/gs)].map(([, it = ""]) =>
      plain(it),
    ),
  );

const SIZES: Record<string, number> = { s: 1, min: 60, h: 3600, "%": 0.01 };
/** All numbers in a text, in seconds and shares, and how exact each one is. */
function numbersIn(text: string) {
  const found = text.matchAll(
    /([−-]?)[^\d\s−-]?(\d[\d,]*(?:\.(\d+))?(?:e([+-]\d+))?)(?: ?(%|(?:min|s|h)\b))?/g,
  );
  return [...found].map(([, sign, digits = "", after = "", power, unit]) => {
    const size = SIZES[unit ?? ""] ?? 1;
    const value = Number(digits.replaceAll(",", "")) * size;
    return {
      value: sign ? -value : value,
      // Half of the last digit, with a little for how computers count.
      exact: 0.5001 * 10 ** (Number(power ?? 0) - after.length) * size,
    };
  });
}

type Say = (rule: string, about: string) => void;
/** Whether the numbers in a text are these ones, as exactly as it says them. */
function reads(text: string, values: (number | null | undefined)[]) {
  const all = numbersIn(text);
  const some = values.filter((it) => it !== null && it !== undefined);
  return (
    all.length === some.length &&
    all.every(
      ({ value, exact }, i) =>
        Math.abs(value - (some[i] as number)) <= exact + 1e-9,
    )
  );
}

/* The checks */

const readCsv = async (name: string) => {
  const file = files.find((it) => it.name.endsWith(` ${name}`));
  if (!file) throw new Error(`No file ${name}`);
  files.length = 0;
  const bytes = Buffer.from(await new Blob(file.parts).arrayBuffer());
  // Without this mark, Excel does not read it as UTF-8.
  expect(bytes.subarray(0, 3).toString("hex")).toBe("efbbbf");
  return parseCsv(bytes.toString("utf8"));
};

const key = (...parts: unknown[]) => JSON.stringify(parts);
const currency = ({ model }: Doc) =>
  model.currencies?.[model.currency ?? ""]?.name ?? "money";
const unitIn = (doc: Doc, unit: Unit) =>
  ({ time: "seconds", share: "share", metres: "m", count: "" })[
    unit as "time"
  ] ?? currency(doc);

/** Every total is in the file, exactly, and nothing else is. */
async function checkResultsFile(doc: Doc, run: Run, totals: Total[], say: Say) {
  saveResults(doc, run.results);
  const [, ...rows] = await readCsv("results");
  const left = new Map<string, number>();
  for (const row of rows)
    left.set(key(...row), (left.get(key(...row)) ?? 0) + 1);
  for (const { of, label, value, unit } of totals) {
    const row = key(of || "Whole model", label, `${value}`, unitIn(doc, unit));
    const times = left.get(row) ?? 0;
    if (times === 0) say("every total is in the CSV file", row);
    else left.set(row, times - 1);
  }
  for (const [row, times] of left)
    if (times > 0) say("the CSV file has only totals of the engine", row);
  const seen = new Set<string>();
  for (const [of, label] of rows) {
    if (seen.has(key(of, label)))
      say("no two lines of the CSV file have the same name", key(of, label));
    seen.add(key(of, label));
  }
}

/** The numbers beside the chart. */
function checkPanel(doc: Doc, it: Results, say: Say) {
  const html = renderPanel("results");
  const of = (id: string) => titleOf(doc, id);
  const wanted: [string, (number | null | undefined)[]][] = [
    ["Average time in system", [it.timeInSystem.mean]],
    ["Maximum queue length", [it.mostWaiting.mean ?? 0]],
    ["Utilisation", [it.utilisation?.mean]],
    ["Entities completed", [it.left.mean]],
  ];
  if (it.used) wanted.push(["Became a part", [it.used.mean]]);
  if (it.lost) wanted.push(["Reneged", [it.lost.mean]]);
  for (const o of it.outages ?? [])
    wanted.push([of(o.id), [o.count.mean, o.down.mean]]);
  for (const f of it.fleets ?? [])
    wanted.push([of(f.id), [f.trips.mean, f.waitingTime.mean, f.heldUp?.mean]]);
  for (const s of it.storages ?? [])
    wanted.push([of(s.id), [s.average.mean, s.most.mean, s.stayTime.mean]]);
  for (const b of it.belts ?? [])
    wanted.push([of(b.id), [b.average.mean, b.most.mean, b.blocked.mean]]);
  for (const t of it.tallies ?? [])
    wanted.push([t.name, [t.count.mean, t.value?.mean]]);
  for (const s of it.statistics ?? [])
    wanted.push([
      of(s.id),
      [s.average.mean, s.below?.[2]?.mean, s.within?.mean],
    ]);
  for (const t of it.types ?? [])
    wanted.push([of(t.id), [t.left.mean, t.timeInSystem.mean]]);
  for (const s of it.states ?? [])
    wanted.push([of(s.id), [s.time.mean, s.share.mean]]);

  const pairs = pairsIn(html);
  if (pairs.length !== wanted.length)
    say(
      "the panel has one line for each total",
      `${pairs.length}, not ${wanted.length}`,
    );
  for (const [name, values] of wanted) {
    // In "95th percentile" the number is part of the name.
    const lines = pairs.flatMap(([title, text]) =>
      title === name || title.startsWith(`${name}, `)
        ? [text.replace("95th percentile", "")]
        : [],
    );
    if (!lines.some((text) => reads(text, values)))
      say(
        "the panel shows the totals of the engine",
        `${name}: ${lines.join(" | ")}, not ${values.join(", ")}`,
      );
  }
}

function checkCosts(doc: Doc, it: Results, say: Say) {
  if (!it.costs) return;
  set({ resultsView: "costs" });
  const html = renderPanel("results");
  set({ resultsView: "orders" });
  const { total, each, idle, rows } = it.costs;
  const texts = pairsIn(html).map(([, text]) => text);
  const wanted = [total.mean, each.mean, idle.mean, it.left.mean];
  wanted.forEach((value, i) => {
    if (!reads(texts[i] ?? "", [value]))
      say("the panel shows the costs", `${texts[i]}, not ${value}`);
  });
  const bars = [
    ...html.matchAll(
      /<span class="cut">([^<]*)<\/span><span class="pieces">.*?<\/span><span>([^<]*)<\/span><\/button>/g,
    ),
  ].map(([, name = "", all = ""]) => [plain(name), plain(all)] as const);
  for (const row of rows) {
    // Less than a cent has no bar.
    if ((row.total.mean ?? 0) < 0.01) continue;
    const name = titleOf(doc, row.id);
    if (!bars.some(([n, text]) => n === name && reads(text, [row.total.mean])))
      say(
        "each object has a bar with its cost",
        `${name}: ${row.total.mean}, bars ${bars.join(" | ")}`,
      );
  }
}

/** The list of runs, on the page and as a file. */
async function checkRuns(run: Run, say: Say) {
  const { left, timeInSystem, costs } = run.results;
  const [, cells = []] = rowsIn(renderPanel("runs"));
  const wanted = [
    left.mean,
    timeInSystem.mean,
    ...(costs ? [costs.each.mean] : []),
  ];
  wanted.forEach((value, i) => {
    if (!reads(cells[4 + i] ?? "", [value]))
      say("the list of runs has its totals", `${cells[4 + i]}, not ${value}`);
  });
  saveRuns(() => "Scenario 1");
  const [, row = []] = await readCsv("runs");
  const exact = [
    left.mean,
    timeInSystem.mean,
    ...(costs ? [costs.each.mean] : []),
  ];
  exact.forEach((value, i) => {
    if (row[5 + i - 1] !== `${value ?? ""}`)
      say("the file of runs has its totals", `${row[4 + i]}, not ${value}`);
  });
}

function checkReport(doc: Doc, totals: Total[], say: Say) {
  const html = reportOf(doc, null, new Date(0));
  const [, part = ""] = html.split("<h2>One run</h2>");
  const [, ...rows] = rowsIn(part.split("</section>")[0] ?? "");
  if (rows.length !== totals.length)
    say(
      "the report has every total",
      `${rows.length} lines, not ${totals.length}`,
    );
  for (const { of, label, value } of totals) {
    const texts = rows.flatMap(([a, b, text = ""]) =>
      a === (of || "Whole model") && b === label ? [text] : [],
    );
    if (!texts.some((text) => reads(text, [value])))
      say(
        "the report shows the totals of the engine",
        `${of} ${label}: ${texts.join(" | ")}, not ${value}`,
      );
  }
}

/** One sample of the chart: waiting, working and finished of each block. */
type Moment = Pick<Frame, "blocks" | "links" | "pools">;
function checkChart(ids: AllIds, moments: Moment[], say: Say) {
  const chart = (rule: string, countOf: (it: Moment) => number) => {
    const html = renderPanel("results");
    const [, highest] = /At most (\d+)"/.exec(html) ?? [];
    const values = moments.map(countOf);
    const most = Math.max(1, ...values);
    if (Number(highest) !== most) say(rule, `at most ${highest}, not ${most}`);
    // The top of the last area is all of them together.
    const areas = [...html.matchAll(/<path d="M0 ([^"]*)Z" fill="var/g)];
    const [first = "", ...points] = (areas.at(-1)?.[1] ?? "").split("L");
    const ys = [`0 ${first}`, ...points.slice(0, values.length)];
    values.forEach((value, i) => {
      const [x, y] = (ys[i + 1] ?? "").split(" ").map(Number);
      const shown = ((100 - (y ?? Number.NaN)) / 96) * most;
      if (x !== i || !(Math.abs(shown - value) <= (0.051 / 96) * most))
        say(rule, `sample ${i}: ${shown.toFixed(2)}, not ${value}`);
    });
  };
  const all = ({ blocks }: Moment, only: (id: string) => boolean) =>
    Object.entries(blocks).reduce(
      (sum, [id, it]) =>
        sum +
        (only(id) ? it.waiting + it.working + it.blocked + it.finished : 0),
      0,
    );
  set({ selected: null });
  chart("the chart shows the whole model", (it) => all(it, () => true));
  const { model } = get().root;
  for (const [id, { settings }] of Object.entries(model.blocks)) {
    if (["sink", "downtime"].includes(settings.kind)) continue;
    set({ selected: id });
    const isPool = ids.pools.includes(id) && !ids.blocks.includes(id);
    if (settings.kind === "subsystem")
      chart(`the chart of a subsystem`, (it) =>
        all(it, (other) => other.startsWith(`${id}/`)),
      );
    else if (isPool)
      chart("the chart of a pool", ({ pools }) => pools[id]?.used ?? -1);
    else if (ids.blocks.includes(id) && !ids.pools.includes(id))
      chart("the chart of a block", (it) => all(it, (other) => other === id));
  }
  for (const id of Object.keys(model.connections)) {
    if (!ids.links.includes(id)) continue;
    set({ selected: id });
    chart("the chart of a link", ({ links }) => links[id] ?? -1);
  }
  set({ selected: null });
}

/** The totals counted again, from every line that the run wrote. */
function checkLog(
  doc: Doc,
  ids: AllIds,
  log: Float64Array,
  it: Results,
  say: Say,
) {
  const elements = [...ids.blocks, ...ids.links, ...ids.states];
  const found = new Map<string, { count: number; seconds: number }>();
  for (let i = 0; i < log.length; i += 7) {
    const kind = logKinds[log[i + 3] as number];
    for (const at of [`${kind}`, `${kind} ${elements[log[i + 2] as number]}`]) {
      const sum = found.get(at) ?? { count: 0, seconds: 0 };
      sum.count++;
      sum.seconds += log[i + 5] as number;
      found.set(at, sum);
    }
  }
  const count = (...at: string[]) =>
    at.reduce((sum, one) => sum + (found.get(one)?.count ?? 0), 0);
  const mean = (...at: string[]) =>
    at.reduce((sum, one) => sum + (found.get(one)?.seconds ?? 0), 0) /
    count(...at);
  const same = (rule: string, kpi: Kpi | undefined, value: number) => {
    if (!kpi) return;
    const is = kpi.mean ?? Number.NaN;
    const isSame =
      Number.isNaN(is) === Number.isNaN(value) &&
      !(Math.abs(is - value) > 1e-6 * Math.max(1, Math.abs(value)));
    if (!isSame) say(`the log adds up: ${rule}`, `${is}, not ${value}`);
  };
  same("created", it.created, count("arrives", "copied"));
  same("completed", it.left, count("leaves"));
  same("time in system", it.timeInSystem, mean("leaves"));
  same("used up", it.used, count("usedUp"));
  for (const b of it.blocks) {
    const { id } = b;
    same("measured", b.timed, mean(`timed ${id}`));
    same("reneged", b.gaveUp, count(`givesUp ${id}`));
    const { id: own, path } = findIn(doc, id);
    if (path.length > 0) continue;
    const { settings } = doc.model.blocks[own] ?? {};
    if (settings?.kind !== "service") continue;
    same(`came in at ${id}`, b.entered, count(`enters ${id}`));
    same(`wait at ${id}`, b.waitingTime, mean(`starts ${id}`, `givesUp ${id}`));
  }
  for (const f of it.fleets ?? []) {
    same("delivered", f.trips, count(`delivered ${f.id}`));
    same("wait for a vehicle", f.waitingTime, mean(`collected ${f.id}`));
  }
  for (const s of it.storages ?? []) {
    same("taken out", s.taken, count(`takenOut ${s.id}`));
    same("time in storage", s.stayTime, mean(`takenOut ${s.id}`));
  }
  for (const o of it.outages ?? [])
    same("stops", o.count, count(`breaks ${o.id}`));
}

/** Every line of the run is in the file, in order. */
async function checkOutput(run: StudioRun, ids: AllIds, doc: Doc, say: Say) {
  const names = namesFrom(JSON.stringify(doc.model));
  const query = { kinds: [...logKinds], element: null, find: "", most: 1e9 };
  engine.readLog = async (it, take) => {
    const { lines } = search(run, ids, names, { ...it, most: 1e9 });
    take(lines.toReversed() as LogLine[]);
    return true;
  };
  await saveOutput(query);
  const [, ...rows] = await readCsv("output");
  const log = run.log(Number.MAX_SAFE_INTEGER, ALL_KINDS, -1, 0, 1e9);
  const count = log.length / 7;
  if (rows.length !== count)
    say("every line is in the file", `${rows.length} of ${count}`);
  const { start = "00:00" } = doc.model.run;
  const [h = 0, min = 0, s = 0] = start.split(":").map(Number);
  rows.forEach(([clock = "", seconds, , number, kind], i) => {
    const at = (count - 1 - i) * 7;
    const [, time = 0, , what = 0, who = 0] = log.subarray(at, at + 7);
    if (Number(seconds) !== time || Number(number) !== who)
      say("lines are those of the engine", `${i}: ${seconds} ${number}`);
    if (kind !== logKinds[what])
      say("lines say what happened", `${i}: ${kind}`);
    const all = Math.floor(h * 3600 + min * 60 + s + time + 1e-7);
    const day = [all / 3600, all / 60, all].map((it, n) =>
      `${Math.floor(it) % (n ? 60 : 24)}`.padStart(2, "0"),
    );
    // A run of many days has the date before the time.
    const { date } = doc.model.run;
    const midnight = Date.parse(date ?? "") + Math.floor(all / 86400) * 864e5;
    if (date && clock.length > 8 && !clock.endsWith("24:00:00")) {
      const today = new Date(midnight).toISOString().slice(0, 10);
      if (clock.slice(0, 10) !== today)
        say("the date is that of the run", `${i}: ${clock}, not ${today}`);
    }
    if (clock.slice(-8) !== day.join(":") && !clock.endsWith("24:00:00"))
      say(
        "the clock is that of the run",
        `${i}: ${clock}, not ${day.join(":")}`,
      );
  });
}

const renderPanel = (tab: Tab) => {
  const { preferences } = get();
  const panels = { ...preferences.panels, results: true };
  set({ preferences: { ...preferences, tab, panels } });
  // Without a browser, React reads the state of the start.
  Object.assign(useStudio.getInitialState(), get());
  return renderToStaticMarkup(<BottomPanel />);
};

const read = (folder: string, file: string) =>
  JSON.parse(readFileSync(new URL(`${folder}/${file}`, root), "utf8"));
const has = (folder: string, file: string) => {
  try {
    return Boolean(read(folder, file));
  } catch {
    return false;
  }
};
const folders = [
  ...readdirSync(new URL("examples", root)).map((it) => `examples/${it}`),
  "packages/domain-packs/warehousing",
  "packages/domain-packs/manufacturing",
].filter((it) => has(it, "model.json"));

/** Collects what is wrong, and says it at the end. */
function collect() {
  const found = new Map<string, { times: number; first: string }>();
  const say: Say = (rule, about) => {
    const it = found.get(rule) ?? { times: 0, first: about };
    it.times++;
    found.set(rule, it);
  };
  const end = () => {
    const list = [...found].map(
      ([rule, { times, first }]) =>
        `Not so, ${times} times: ${rule}. First ${first}`,
    );
    if (list.length > 0) throw new Error(list.join("\n"));
  };
  return { say, end };
}

test.each(folders)(
  "%s: the results are those of the engine",
  async (folder) => {
    const doc = toDoc(read(folder, "model.json"), read(folder, "layout.json"));
    const [model, layout] = [doc.model, doc.layout].map((it) =>
      JSON.stringify(it),
    ) as [string, string];
    const run = new StudioRun(model, layout, SEED);
    run.keepLines();
    const ids: AllIds = JSON.parse(run.ids());
    const { say, end } = collect();
    const moments: Moment[] = [liveOf(run, ids)];
    let history: History | null = null;
    let taken = 0;
    const size = ids.blocks.length * 3 + ids.links.length + ids.pools.length;
    const { blocks, links, pools } = ids;
    for (let i = 1; i <= SAMPLES; i++) {
      const to = i === SAMPLES ? EVERYTHING : (run.length() * i) / SAMPLES;
      while (!run.runFor(to, 1e6)) if (run.now() >= to - 1e-6) break;
      moments.push(liveOf(run, ids));
      // News comes in parts of any size.
      if (i % 7 !== 0 && i !== SAMPLES) continue;
      const values = run.history(taken);
      const samples = { from: taken, blocks, links, pools, values };
      history = addSamples(history, samples, "abc1234");
      taken += values.length / size;
    }
    const results: Results = JSON.parse(run.report());
    const {
      replications: _,
      seed: __,
      ...whole
    } = JSON.parse(runModel(model, layout, 1, SEED));
    // The command line prints the same as this one (`pnpm test:golden`).
    expect(results).toMatchObject(whole);

    const one: Run = {
      ...{ id: "abc1234", at: 0, doc, results, changes: null },
    };
    set({
      ...{ root: doc, doc, path: [], selected: null, showIn: null },
      ...{ runs: [one], current: { id: one.id, at: 0, doc }, scenarios: {} },
      ...{ history, ended: history, resultsView: "orders" },
      frame: { ...get().frame, status: "finished", time: run.now() },
    });
    const totals = totalsIn(doc, results);
    await checkResultsFile(doc, one, totals, say);
    checkPanel(doc, results, say);
    checkCosts(doc, results, say);
    await checkRuns(one, say);
    checkReport(doc, totals, say);
    checkChart(ids, moments, say);
    const log = run.log(Number.MAX_SAFE_INTEGER, ALL_KINDS, -1, 0, 1e9);
    checkLog(doc, ids, log, results, say);
    await checkOutput(run, ids, doc, say);
    run.free();
    end();
  },
  LONGEST,
);

/** The examples are small, but a real model can count millions. */
test(
  "large numbers keep all their digits",
  async () => {
    const grow = (it: unknown): unknown => {
      if (isKpi(it)) return { ...it, mean: it.mean && it.mean * 12_345.678 };
      if (Array.isArray(it)) return it.map(grow);
      if (typeof it !== "object" || it === null) return it;
      return Object.fromEntries(
        Object.entries(it).map(([k, v]) => [k, grow(v)]),
      );
    };
    const { say, end } = collect();
    for (const folder of folders) {
      const doc = toDoc(
        read(folder, "model.json"),
        read(folder, "layout.json"),
      );
      const [model, layout] = [doc.model, doc.layout].map((it) =>
        JSON.stringify(it),
      ) as [string, string];
      const results = grow(JSON.parse(runModel(model, layout, 1, SEED)));
      const one = { id: "abc1234", at: 0, doc, results: results as Results };
      const run: Run = { ...one, changes: null };
      set({
        ...{ root: doc, doc, path: [], selected: null, showIn: null },
        ...{ runs: [run], current: { id: one.id, at: 0, doc }, scenarios: {} },
        ...{ history: null, ended: null, resultsView: "orders" },
        frame: { ...get().frame, status: "finished" },
      });
      checkPanel(doc, one.results, say);
      checkCosts(doc, one.results, say);
      checkReport(doc, totalsIn(doc, one.results), say);
      const { show } = wordsOf(doc);
      for (const what of ["left", "timeInSystem", "totalCost"] as const)
        for (const value of [1.2345, 123.45, 1234.5, 123_456]) {
          const shown = show({ what })(value);
          if (!reads(shown, [value]))
            say("the experiment window shows it", `${shown}, not ${value}`);
        }
    }
    end();
  },
  LONGEST,
);

/** Fewer than the examples have, so that this stays quick. */
const RUNS = 4;

test.each(folders.filter((it) => has(it, "experiments.json")))(
  "%s: the tables of the experiment are those of the engine",
  async (folder) => {
    const doc = toDoc(read(folder, "model.json"), read(folder, "layout.json"), {
      ...read(folder, "experiments.json"),
      replications: RUNS,
    });
    const experiments = JSON.stringify(experimentsOf(doc));
    const [model, layout] = [doc.model, doc.layout].map((it) =>
      JSON.stringify(it),
    ) as [string, string];
    const { scenarios } = experimentsOf(doc);
    const outcomes = [null, ...scenarios].map((_, number) => {
      const runs = new ScenarioRuns(model, layout, experiments, number);
      return Array.from({ length: RUNS }, (_, i) => {
        const run = runs.begin(i);
        let outcome: string | undefined;
        while (outcome === undefined) outcome = run.goOn(1e9);
        return JSON.parse(outcome);
      });
    });
    const tests = JSON.stringify({ schemaVersion: 4, tests: [] });
    const results: Evaluation = JSON.parse(
      evaluateExperiment(experiments, tests, JSON.stringify(outcomes)),
    );
    const { say, end } = collect();
    set({ root: doc, doc, path: [] });
    const names = ["As it is", ...scenarios.map(({ name }) => name)];

    saveExperimentRuns(doc, results);
    const [, ...runs] = await readCsv("experiment runs");
    saveExperiment(doc, results);
    const [, ...averages] = await readCsv("experiment");
    if (averages.length !== results.measures.length * names.length)
      say("every measure of every scenario has a line", `${averages.length}`);
    results.measures.forEach((of, m) => {
      of.scenarios.forEach((it, s) => {
        const about = `${of.what} ${of.element ?? ""} ${names[s]}`;
        const row = averages[m * names.length + s] ?? [];
        const own = it.values.map((value) => value ?? null);
        const cells = runs.slice(s * RUNS, (s + 1) * RUNS);
        cells.forEach((cell, i) => {
          if (cell[0] !== names[s] || cell[1] !== `${i + 1}`)
            say("each run has its scenario and number", `${cell}`);
          if (cell[2 + m] !== `${own[i] ?? ""}`)
            say("each run has its values", `${about}: ${cell[2 + m]}`);
        });
        // The average of the values that people take along is the average.
        const some = own.filter((value) => value !== null);
        const mean = some.reduce((a, b) => a + b, 0) / some.length;
        const near = (a: number, b: number) =>
          Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
        if (some.length > 0 && !near(Number(row[3]), mean))
          say("averages are those of the runs", `${about}: ${row[3]}, ${mean}`);
        const { halfWidth, low, high, difference } = it;
        const wanted = [
          ...[it.mean, halfWidth, low, high],
          ...[difference?.mean, difference?.halfWidth],
        ].map((value) => `${value ?? ""}`);
        const isClear = difference ? (difference.isClear ? "yes" : "no") : "";
        if (
          row[0] !== names[s] ||
          key(...row.slice(3)) !== key(...wanted, isClear)
        )
          say("averages are those of the engine", `${about}: ${row}`);
      });
    });
    end();
  },
  LONGEST,
);
