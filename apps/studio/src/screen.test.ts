// Whether the screen shows what the engine does. Every example runs in the real
// engine, goes through the code of the worker, and is drawn by the real renderer.
// What is expected comes from the model and the times of the engine, and not from
// the code that draws.
import { readdirSync, readFileSync } from "node:fs";
import {
  type Doc,
  linkLength,
  metres,
  metresPerSecond,
  type Path,
  prefixOf,
  STANDARD_SPEED,
  settingOf,
  toDoc,
  toFloorData,
  viewOf,
} from "@jamlong/document";
import { type AllIds, liveOf, motionOf } from "@jamlong/engine-host/frame";
import { initSync, StudioRun } from "@jamlong/engine-host/wasm";
import { type Floor, machineAt, RackPlan, route } from "@jamlong/renderer";
import { type Motion, Traffic } from "@jamlong/renderer/traffic";
import type { Point, Quantity } from "@jamlong/schema-types";
import { afterAll, beforeAll, test, vi } from "vitest";
import { motionOnFloor } from "./scope";

const root = new URL("../../../", import.meta.url);
const wasm = "packages/engine-host/src/generated/wasm/sim_wasm_bg.wasm";
/** How often to compare in each run, and in runs with other settings. */
const MOMENTS = 30;
const FEWER = 10;
/** The largest model takes some seconds, and more on a slow computer. */
const LONGEST = 60_000;
/** Simulated seconds in each real one, and real ms between two pictures. */
const [RATE, FRAME] = [60, 33];
const AHEAD = (RATE * FRAME) / 1000;
/** Everybody, so that nothing is left out on purpose. */
const MOST = 1e6;
/** The engine cuts lines after so many. */
const MOST_IN_LINE = 300;
const [WAITING, WORKING, FINISHED, TRAVELLING] = [0, 1, 2, 3];
const [IDLE, EMPTY, HANDLING, LOADED, CHARGING, HELD_UP, STUCK] = [
  0, 1, 2, 3, 4, 5, 6,
];
/** A vehicle has a length, and stands beside others. */
const NEAR_VEHICLE = 4;

let now = 0;
beforeAll(() => {
  initSync({ module: readFileSync(new URL(wasm, root)) });
  vi.spyOn(performance, "now").mockImplementation(() => now);
});
afterAll(() => vi.restoreAllMocks());

const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** The place on a line after a part of its length. */
function along(points: Point[], share: number): Point {
  const pieces = points.slice(1).map((b, i) => far(points[i] as Point, b));
  let left =
    pieces.reduce((a, b) => a + b, 0) * Math.max(0, Math.min(1, share));
  for (const [i, long] of pieces.entries()) {
    const [a, b] = [points[i] as Point, points[i + 1] as Point];
    if (left <= long && long > 0) {
      const part = left / long;
      return { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part };
    }
    left -= long;
  }
  return points.at(-1) as Point;
}

interface Entity {
  slot: number;
  generation: number;
  element: string;
  isLink: boolean;
  type: number;
  where: number;
  index: number;
  start: number;
  end: number;
}
const entitiesOf = ({ values, elements }: Motion, blocks: number): Entity[] =>
  Array.from({ length: values.length / 7 }, (_, i) => {
    const [slot, generation, element, code, index, start, end] =
      values.subarray(i * 7, i * 7 + 7) as unknown as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ];
    return {
      ...{ slot, generation, index, start, end },
      ...{ element: elements[element] ?? "?", isLink: element >= blocks },
      ...{ where: code % 4, type: Math.floor(code / 8) },
    };
  });

interface Vehicle {
  owner: string;
  index: number;
  phase: number;
  link: string | null;
  slot: number;
  from: Point;
  to: Point;
  start: number;
  end: number;
  first: number;
  last: number;
}
const vehiclesOf = ({ vehicles, elements }: Motion): Vehicle[] =>
  Array.from({ length: vehicles.length / 13 }, (_, i) => {
    const [
      owner,
      index,
      phase,
      link,
      slot,
      x0,
      y0,
      x1,
      y1,
      start,
      end,
      first,
      last,
    ] = vehicles.subarray(i * 13, i * 13 + 13) as unknown as number[] as [
      ...[number, number, number, number, number, number, number],
      ...[number, number, number, number, number, number],
    ];
    return {
      ...{ index, phase, slot, start, end, first, last },
      owner: elements[owner] ?? "?",
      link: link < 0 ? null : (elements[link] ?? "?"),
      ...{ from: { x: x0, y: y0 }, to: { x: x1, y: y1 } },
    };
  });

/** The floor of the model, and the inside of each copy of a subsystem. */
function pathsOf(doc: Doc, path: Path = []): Path[] {
  const { blocks } = viewOf(doc, path).model;
  const inside = Object.entries(blocks).flatMap(([copy, { settings, off }]) =>
    settings.kind === "subsystem" && settings.of && !off
      ? pathsOf(doc, [...path, { copy, of: settings.of }])
      : [],
  );
  return [path, ...inside];
}

type Say = (rule: string, about: string) => void;

/** What the engine sends has to make sense by itself. */
function checkData(run: StudioRun, ids: AllIds, motion: Motion, say: Say) {
  const { blocks, links, pools } = liveOf(run, ids);
  const entities = entitiesOf(motion, ids.blocks.length);
  if (![...motion.values, ...motion.vehicles].every(Number.isFinite))
    say("every number is finite", "motion");
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  for (const it of entities) {
    const who = `${it.slot}.${it.generation}`;
    if (seen.has(who)) say("nobody is there twice", `${who} at ${it.element}`);
    seen.add(who);
    if (it.element === "?") say("every element exists", who);
    if (it.type > motion.types.length) say("every type exists", who);
    if (it.isLink !== (it.where === TRAVELLING))
      say("those on links travel, others do not", `${who} at ${it.element}`);
    if (
      it.isLink &&
      (it.start > 0.01 || (it.end < -0.01 && !notFree.has(it.element)))
    )
      say("a trip goes on now", `${it.element} ${it.start} ${it.end}`);
    if (it.where === WORKING && it.start > 0.01)
      say("work has begun", `${it.element} ${it.start}`);
    const key = `${it.element} ${it.where}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const count = (id: string, where: number) =>
    counts.get(`${id} ${where}`) ?? 0;
  const same = (rule: string, id: string, sent: number, is: number) => {
    const cut = Math.min(is, MOST_IN_LINE);
    if (sent !== is && sent !== cut) say(rule, `${id}: sent ${sent}, is ${is}`);
  };
  for (const [id, it] of Object.entries(blocks)) {
    if (carriers.has(id)) continue;
    same("all that wait are sent", id, count(id, WAITING), it.waiting);
    same(
      "all at work are sent",
      id,
      count(id, WORKING),
      it.working + it.blocked,
    );
    same(
      "all that are finished are sent",
      id,
      count(id, FINISHED),
      it.finished,
    );
  }
  for (const [id, is] of Object.entries(links)) {
    same("all on links are sent", id, count(id, TRAVELLING), is);
  }
  for (const [id, it] of Object.entries(pools)) {
    if (motion.inUse[id] !== it.used || motion.staff[id] !== it.size)
      say("pools are the same in both lists", id);
  }
  const bySlot = new Map(entities.map((it) => [it.slot, it]));
  for (const it of vehiclesOf(motion)) {
    const who = `${it.owner} ${it.index}`;
    if (it.slot < 0) continue;
    const load = bySlot.get(it.slot);
    if (!load) say("a load is an entity", who);
    else if (it.link !== null && load.element !== it.link)
      say("a load is on the link of its vehicle", `${who}: ${load.element}`);
  }
}
/** Fleets and Storages. Their numbers count calls, jobs and vehicles. */
const carriers = new Set<string>();
/** Links on which somebody can wait at the end, or be held up on the way. */
const notFree = new Set<string>();

/** How long everything takes, from the lengths on the screen. */
function checkTimes(
  doc: Doc,
  floor: Floor,
  motion: Motion,
  blocks: number,
  say: Say,
) {
  const links = new Map(floor.links.map((it) => [it.id, it]));
  const near = (rule: string, who: string, is: number, should: number) => {
    if (Math.abs(is - should) > 0.02 + should * 1e-4)
      say(rule, `${who}: ${is.toFixed(2)} s, not ${should.toFixed(2)} s`);
  };
  const speedOf = (speed: unknown) => metresPerSecond(speed as Quantity);
  for (const it of entitiesOf(motion, blocks)) {
    const link = doc.model.connections[it.element];
    if (!it.isLink || !link || link.movedBy || link.belt) continue;
    const speed = speedOf(link.speed ?? STANDARD_SPEED);
    const long = metres(linkLength(doc, it.element));
    near(
      "a trip takes its length by its speed",
      it.element,
      it.end - it.start,
      long / speed,
    );
  }
  for (const it of vehiclesOf(motion)) {
    const who = `${it.owner} ${it.index}`;
    const block = floor.blocks.find(({ id }) => id === it.owner);
    if (block?.rack?.machines) {
      const machines = block.rack.machines;
      const takes = it.end - it.start;
      const moves = it.phase === EMPTY || it.phase === LOADED;
      if (!moves || takes <= 0) continue;
      if (far(machineAt(it.from, it.to, takes + 1e-3, machines), it.to) > 0.01)
        say("a machine is there when its trip ends", who);
      if (far(machineAt(it.from, it.to, takes * 0.98, machines), it.to) < 1e-6)
        say("a machine is not there before its trip ends", who);
      continue;
    }
    if (!block?.vehicles) continue;
    const link = it.link === null ? undefined : links.get(it.link);
    if (it.link !== null && !link) say("the link of a vehicle is drawn", who);
    if (link && link.movedBy !== it.owner)
      say("the link of a vehicle is one of its Fleet", `${who}: ${it.link}`);
    const { settings } = doc.model.blocks[it.owner] ?? {};
    if (it.phase === EMPTY && settings && !block.vehicles.keepsApart) {
      const way = wayOf(floor, it);
      const long = way
        .slice(1)
        .reduce((sum, p, i) => sum + far(way[i] as Point, p), 0);
      near(
        "an empty trip takes its length by its speed",
        who,
        it.end - it.start,
        long / speedOf(settingOf(settings, "speed")),
      );
    }
    if (it.phase === LOADED && link) {
      const [a, b] = [link.points[0] as Point, link.points.at(-1) as Point];
      if (far(a, it.from) > 0.01 || far(b, it.to) > 0.01)
        say("a loaded trip has the ends of its link", `${who} on ${it.link}`);
      if (!settings || block.vehicles.keepsApart) continue;
      const speed =
        settingOf(settings, "loadedSpeed") ?? settingOf(settings, "speed");
      const long = metres(linkLength(doc, link.id));
      near(
        "a loaded trip takes its length by its speed",
        who,
        it.end - it.start,
        long / speedOf(speed),
      );
    }
  }
}

/** The way of a vehicle without a load. Its length is checked with the time that
 * the engine needs for it. */
function wayOf(floor: Floor, { owner, from, to }: Vehicle): Point[] {
  const plan = floor.blocks.find(({ id }) => id === owner)?.vehicles?.plan;
  return (plan && route(plan, from, to)) ?? [from, to];
}

const where = (traffic: Traffic) => ({
  entities: new Map([...traffic.shown()].map((it) => [it.slot, it])),
  vehicles: new Map(
    traffic.vehicles.map((it) => [`${it.fleet} ${it.index}`, { ...it }]),
  ),
});

/** Whether everybody is drawn where the engine says. */
function checkPicture(
  floor: Floor,
  motion: Motion,
  blocks: number,
  traffic: Traffic,
  goals: Map<string, Point>,
  say: Say,
) {
  const links = new Map(floor.links.map((it) => [it.id, it]));
  const places = new Map(floor.blocks.map((it) => [it.id, it]));
  const all = [...traffic.shown()];
  const { entities, vehicles } = where(traffic);
  if (all.length !== entities.size)
    say("nobody is drawn twice", `${all.length}`);
  const sent = new Set<number>();
  const loads = new Map(vehiclesOf(motion).map((it) => [it.slot, it]));
  const spots = new Map<string, string>();
  const onBelt = new Map<string, number[]>();
  for (const it of entitiesOf(motion, blocks)) {
    const link = links.get(it.element);
    const block = places.get(it.element);
    if (!link && !block) continue;
    sent.add(it.slot);
    const who = `${it.slot} at ${it.element}`;
    const drawn = entities.get(it.slot);
    const load = loads.get(it.slot);
    if (!drawn) {
      // Lines and workers have only so much room on the screen.
      if (link || block?.rack)
        say("everybody on links and in racks is drawn", who);
      continue;
    }
    if (drawn.generation !== it.generation)
      say("everybody is who they are", who);
    if (link && !link.movedBy) {
      const share = it.end > it.start ? -it.start / (it.end - it.start) : 1;
      if (link.room === null) {
        const off = far(along(link.points, share), drawn);
        if (off > 0.05)
          say(
            "everybody on a link is where they should be",
            `${who}: ${off.toFixed(1)} m off`,
          );
      } else {
        const list = onBelt.get(link.id) ?? [];
        onBelt.set(link.id, list);
        const long = link.points
          .slice(1)
          .reduce((sum, b, i) => sum + far(link.points[i] as Point, b), 0);
        // The front has to stand at `index`, and the middle is half a room behind.
        const front = Math.min(it.index, Math.max(0, share));
        const at = link.room / 2 + front * Math.max(0, long - link.room);
        const off = far(along(link.points, at / long), drawn);
        if (off > 0.05)
          say(
            "everybody on a conveyor is where they should be",
            `${who}: ${off.toFixed(2)} m off`,
          );
        list.push(at);
      }
    }
    if (block?.rack && it.where === WAITING && !load) {
      const goal = goals.get(`${it.element} ${it.slot}.${it.generation}`);
      const plan = new RackPlan(block, block.rack);
      if (
        goal &&
        Math.hypot(plan.along(goal.x) - drawn.x, goal.y - drawn.z) > 0.2
      )
        say(
          "a stored order is where its machine brought it",
          `${who}: ${goal.x}, ${goal.y}`,
        );
    }
    if (block) {
      const { x, y, width, length } = block.place;
      const [dx, dy] = [drawn.x - x, drawn.y - y];
      if (Math.min(dx, dy, width - dx, length - dy) < -0.5)
        say(
          "everybody in an object is drawn inside it",
          `${who}: ${dx.toFixed(1)}, ${dy.toFixed(1)}`,
        );
      const spot = [drawn.x, drawn.y, drawn.z]
        .map((n) => n.toFixed(2))
        .join(" ");
      const other = spots.get(spot);
      if (other && !load)
        say("nobody is drawn inside somebody else", `${who} and ${other}`);
      spots.set(spot, who);
    }
  }
  for (const slot of entities.keys())
    if (!sent.has(slot)) say("nobody is drawn who is not there", `${slot}`);
  for (const [id, list] of onBelt) {
    const room = links.get(id)?.room ?? 0;
    const sorted = list.toSorted((a, b) => a - b);
    for (const [i, at] of sorted.entries()) {
      const gap = at - (sorted[i - 1] ?? Number.NEGATIVE_INFINITY);
      if (gap < room * 0.9)
        say(
          "nobody overlaps on a conveyor",
          `${id}: ${gap.toFixed(2)} of ${room.toFixed(2)} m`,
        );
    }
  }
  for (const it of vehiclesOf(motion)) {
    const who = `${it.owner} ${it.index}`;
    if (!places.get(it.owner)?.vehicles) continue;
    const drawn = vehicles.get(who);
    if (!drawn) {
      if (it.phase !== IDLE && it.phase !== CHARGING)
        say("every vehicle is drawn", `${who} phase ${it.phase}`);
      continue;
    }
    const part =
      it.end > it.start ? Math.min(1, -it.start / (it.end - it.start)) : 1;
    const share = it.first + part * (it.last - it.first);
    const isUnderWay =
      it.phase === LOADED ||
      ((it.phase === HELD_UP || it.phase === STUCK) && it.slot >= 0);
    const link = it.link === null ? undefined : links.get(it.link);
    if (isUnderWay && link) {
      const off = far(along(link.points, share), drawn);
      if (off > NEAR_VEHICLE)
        say(
          "a loaded vehicle is where it should be",
          `${who} on ${link.id}: ${off.toFixed(1)} m off`,
        );
    }
    if (it.phase === HANDLING && far(drawn, it.to) > 9)
      say(
        "a vehicle loads and unloads at its stop",
        `${who}: ${far(drawn, it.to).toFixed(1)} m off`,
      );
    if (it.phase === EMPTY && it.end > it.start) {
      const off = far(along(wayOf(floor, it), share), drawn);
      if (off > NEAR_VEHICLE)
        say(
          "an empty vehicle is where it should be",
          `${who}: ${off.toFixed(1)} m off`,
        );
    }
    const load = it.slot < 0 ? undefined : entities.get(it.slot);
    if (load && far(load, drawn) > 2)
      say(
        "a load is on its vehicle",
        `${who}: ${far(load, drawn).toFixed(1)} m off`,
      );
  }
}

/** Remembers where machines bring orders, to look for them there later. */
function keepGoals(motion: Motion, blocks: number, goals: Map<string, Point>) {
  const all = new Map(entitiesOf(motion, blocks).map((it) => [it.slot, it]));
  for (const { slot, owner, to } of vehiclesOf(motion)) {
    const load = all.get(slot);
    // Those that go out again are brought to the front.
    if (load) goals.set(`${owner} ${slot}.${load.generation}`, to);
  }
}

/** The live numbers and the results have to agree when a run is over. */
function checkEnd(run: StudioRun, ids: AllIds, say: Say) {
  type Kpi = { mean: number | null } | null;
  const report: { blocks: Record<string, Kpi>[] } = JSON.parse(run.report());
  const { blocks } = liveOf(run, ids);
  for (const it of report.blocks) {
    const id = it.id as unknown as string;
    const live = blocks[id];
    if (!live || carriers.has(id)) continue;
    const pairs = {
      left: live.passed,
      averageWaiting: live.averageWaiting,
      waitingTime: live.waitingTime,
      utilisation: live.busyShare,
    };
    for (const [key, shown] of Object.entries(pairs)) {
      const is = it[key]?.mean ?? null;
      if (
        shown === null
          ? is !== null
          : Math.abs(shown - (is ?? Number.NaN)) > 1e-9 || is === null
      )
        say(
          `live numbers end as the results: ${key}`,
          `${id}: ${shown}, not ${is}`,
        );
    }
  }
}

const read = (folder: string, file: string) =>
  JSON.parse(readFileSync(new URL(`${folder}/${file}`, root), "utf8"));
const folders = [
  ...readdirSync(new URL("examples", root)).map((it) => `examples/${it}`),
  "packages/domain-packs/warehousing",
  "packages/domain-packs/manufacturing",
].filter((it) => {
  try {
    return read(it, "model.json");
  } catch {
    return false;
  }
});

/** The same models with other settings, because the examples use only some. */
const variants: Record<string, (doc: Doc) => void> = {
  "as it is": () => {},
  "conveyors that close up": (doc) => belts(doc, "closeUp"),
  "conveyors that stop": (doc) => belts(doc, "stop"),
  "curved links": (doc) => lines(doc, "curve"),
  "links at right angles": (doc) => lines(doc, "grid"),
  "vehicles that keep apart": (doc) => {
    // Without paths, there is nothing to keep apart on.
    if (Object.keys(doc.layout.floor?.paths ?? {}).length === 0) return;
    settings(doc, "fleet", { meet: "keepApart" });
  },
  "vehicles that drive straight": (doc) =>
    settings(doc, "fleet", { drives: "straight" }),
  "machines that lift standing still": (doc) =>
    settings(doc, "storage", {
      lifts: "standing",
      sides: "one",
      machines: 2,
      stock: 20,
    }),
};
function settings(doc: Doc, kind: string, change: Record<string, unknown>) {
  for (const it of Object.values(doc.model.blocks))
    if (it.settings.kind === kind) Object.assign(it.settings, change);
}
function belts(doc: Doc, whenBlocked: "closeUp" | "stop") {
  for (const it of Object.values(doc.model.connections)) {
    if (it.movedBy || it.distance?.mode === "typed") continue;
    delete it.maxMoving;
    it.belt = { room: { value: 0.6, unit: "m" }, whenBlocked };
  }
}
function lines(doc: Doc, line: "curve" | "grid") {
  for (const id of Object.keys(doc.model.connections)) {
    const { line: _, ...own } = doc.layout.connections[id] ?? {};
    doc.layout.connections[id] = { ...own, line };
  }
}
const cases = Object.keys(variants).flatMap((variant) =>
  folders.map((folder) => [folder, variant] as const),
);

test.each(cases)(
  "%s, %s: the screen shows what the engine does",
  (folder, variant) => {
    const doc = toDoc(read(folder, "model.json"), read(folder, "layout.json"));
    const before = JSON.stringify(doc);
    variants[variant]?.(doc);
    const isOwn = variant === "as it is";
    if (!isOwn && JSON.stringify(doc) === before) return;
    const moments = isOwn ? MOMENTS : FEWER;
    const run = new StudioRun(
      JSON.stringify(doc.model),
      JSON.stringify(doc.layout),
      42,
    );
    const ids: AllIds = JSON.parse(run.ids());
    const found = new Map<string, { times: number; first: string }>();
    let time = 0;
    const say: Say = (rule, about) => {
      const it = found.get(rule) ?? {
        times: 0,
        first: `${about} (at ${time.toFixed(0)} s)`,
      };
      it.times++;
      found.set(rule, it);
    };
    const floors = pathsOf(doc).map((path) => {
      const view = viewOf(doc, path);
      const floor = toFloorData(view, null, false, null);
      const traffic = new Traffic();
      traffic.setFloor(floor);
      /** Where machines set out to with an order, by the order. */
      const goals = new Map<string, Point>();
      return { path, view, floor, traffic, goals };
    });
    carriers.clear();
    notFree.clear();
    for (const { path, view, floor } of floors) {
      for (const it of floor.blocks)
        if (it.rack || it.spec.kind === "fleet")
          carriers.add(prefixOf(path) + it.id);
      for (const [id, it] of Object.entries(view.model.connections))
        if (it.belt || it.movedBy) notFree.add(prefixOf(path) + id);
    }
    const goTo = (to: number) => {
      time = to;
      // The engine rounds to nanoseconds, so it may stop just before.
      while (run.now() < to - 1e-6 && run.runFor(to, 1e6)) {}
    };
    const sent = (rate: number): Motion => ({
      ...motionOf(run, ids, MOST),
      rate,
      run: 1,
    });
    const settle = (traffic: Traffic) => {
      for (let i = 0; i < 10; i++) {
        now += 100;
        traffic.draw();
      }
    };
    for (let i = 1; i <= moments; i++) {
      // Not at round times, where much happens at once.
      goTo((run.length() * (i - 0.37)) / moments);
      const motion = sent(0);
      checkData(run, ids, motion, say);
      const guesses = floors.map(({ path, view, floor, traffic, goals }) => {
        const own = motionOnFloor(motion, path) as Motion;
        keepGoals(own, ids.blocks.length, goals);
        traffic.setMotion(own);
        settle(traffic);
        checkTimes(view, floor, own, ids.blocks.length, say);
        checkPicture(floor, own, ids.blocks.length, traffic, goals, say);
        // The renderer goes on by itself until there is news.
        traffic.setMotion({ ...own, rate: RATE });
        now += FRAME;
        traffic.draw();
        return { own, guess: where(traffic) };
      });
      goTo(time + AHEAD);
      const next = sent(0);
      for (const [n, { path, floor, traffic, goals }] of floors.entries()) {
        const { own, guess } = guesses[n] as (typeof guesses)[number];
        const news = motionOnFloor(next, path) as Motion;
        keepGoals(news, ids.blocks.length, goals);
        traffic.setMotion(news);
        settle(traffic);
        const is = where(traffic);
        const before = new Map(
          entitiesOf(own, ids.blocks.length).map((it) => [it.slot, it]),
        );
        for (const it of entitiesOf(news, ids.blocks.length)) {
          const old = before.get(it.slot);
          const [a, b] = [
            guess.entities.get(it.slot),
            is.entities.get(it.slot),
          ];
          const isSame =
            old?.generation === it.generation &&
            old.element === it.element &&
            it.isLink;
          const link = floor.links.find(({ id }) => id === it.element);
          if (!isSame || !a || !b || link?.movedBy || link?.room !== null)
            continue;
          if (far(a, b) > 0.05)
            say(
              "the renderer goes on as the engine does",
              `${it.slot} at ${it.element}: ${far(a, b).toFixed(2)} m`,
            );
        }
        const drove = new Map(
          vehiclesOf(own).map((it) => [`${it.owner} ${it.index}`, it]),
        );
        for (const it of vehiclesOf(news)) {
          const who = `${it.owner} ${it.index}`;
          const old = drove.get(who);
          const [a, b] = [guess.vehicles.get(who), is.vehicles.get(who)];
          const isSame =
            old?.phase === it.phase &&
            Math.abs(old.start - it.start - AHEAD) < 1e-3 &&
            far(old.to, it.to) < 0.01;
          if (!isSame || !a || !b) continue;
          if (far(a, b) > 1)
            say(
              "vehicles go on as the engine does",
              `${who} phase ${it.phase}: ${far(a, b).toFixed(2)} m`,
            );
        }
      }
    }
    goTo(run.length());
    checkEnd(run, ids, say);
    for (const { traffic } of floors) traffic.dispose();
    run.free();
    const problems = [...found].map(
      ([rule, { times, first }]) =>
        `Not so, ${times} times: ${rule}. First ${first}`,
    );
    if (problems.length > 0) throw new Error(problems.join("\n"));
  },
  LONGEST,
);
