// Connects the document to the engine: problems after each edit, and the run.

import { countingLayout, type Doc, hasSameFlow } from "@jamlong/document";
import {
  type EngineHost,
  type Frame,
  type Motion,
  openEngine,
} from "@jamlong/engine-host";
import { limitOf } from "./limits";
import { addSamples, begin, record } from "./runs";
import { engine, get, noFrame, type Studio, set, useStudio } from "./store";

/** Whether a run of both goes the same way, so that only what it cost and what
 * it measured has to be counted again. */
const goesTheSame = (a: Doc, b: Doc) =>
  hasSameFlow(a, b) &&
  JSON.stringify(countingLayout(a.layout)) ===
    JSON.stringify(countingLayout(b.layout));

/** Whether the same model is in both. Areas, colours, models and pictures are
 * for people, so a run goes on. */
const isSame = ({ model, layout: a }: Doc, { model: other, layout: b }: Doc) =>
  model === other &&
  (a === b ||
    JSON.stringify(countingLayout(a)) === JSON.stringify(countingLayout(b)));

/** The engine of one model. It has its own, so a run can wait for its return. */
interface Side {
  host: EngineHost;
  loaded: Doc | null;
  checked: Doc | null;
  /** False until a run is loaded for the first time. A replay keeps its ID. */
  isLoaded: boolean;
  /** Until the results of the run that was given up have come. */
  isRestarting: boolean;
  /** What it said while another model was in front. */
  missed: Frame[];
  close: () => void;
}

/** Takes from the engine in front, whichever that is. */
class Relay<T> {
  readonly #listeners = new Set<(value: T | null) => void>();
  #last: T | null = null;
  readonly add = (listener: (value: T | null) => void) => {
    this.#listeners.add(listener);
    listener(this.#last);
    return () => void this.#listeners.delete(listener);
  };
  readonly say = (value: T | null) => {
    this.#last = value;
    for (const listener of this.#listeners) listener(value);
  };
}

export function connect(): () => void {
  const sides = new Map<number, Side>();
  const motions = new Relay<Motion>();
  const readings = new Relay<number>();
  let timer = 0;
  const hasError = () => get().problems.some((p) => p.severity === "error");

  const open = (): Side => {
    const host = openEngine();
    const stops = [
      host.onSilence((isSilent) => side === front && set({ isSilent })),
      host.onReading((share) => side === front && readings.say(share)),
      host.onFrame((frame) => {
        if (side === front) take(frame);
        else side.missed.push(frame);
      }),
    ];
    const side: Side = {
      ...{ host, loaded: null, checked: null, missed: [] },
      ...{ isLoaded: false, isRestarting: false },
      close: () => {
        for (const stop of stops) stop();
        host.close();
      },
    };
    return side;
  };
  let front = open();
  let stopMotion = front.host.onMotion(motions.say);
  sides.set(get().opened, front);

  /** Gives the engine the model as it is now, if it can run. */
  const load = () => {
    const { root: doc, runs, current } = get();
    const { loaded, isLoaded } = front;
    if (doc === loaded || hasError()) return;
    const isSameRun = loaded !== null && goesTheSame(loaded, doc);
    front.loaded = doc;
    // A changed model is another run, unless this one is not in the list yet.
    const isListed = runs.some((r) => r.id === current?.id);
    if (!current || (isLoaded && isListed && !isSameRun)) {
      begin();
    }
    front.isLoaded = true;
    const { id = "", at = 0 } = get().current ?? {};
    set({ current: { id, at, doc } });
    front.host.load(doc.model, doc.layout, id);
  };
  const empty = (side: Side) => {
    side.loaded = null;
    side.isLoaded = false;
    side.isRestarting = false;
    side.host.command({ do: "clear" });
  };
  const clear = () => {
    empty(front);
    set({ frame: noFrame, current: null });
  };
  const check = async () => {
    const { root: doc } = get();
    const side = front;
    side.checked = doc;
    const problems = await side.host.check(doc.model, doc.layout);
    if (side !== front || !isSame(get().root, doc)) return;
    set({ problems });
    const { status } = get().frame;
    const { loaded } = side;
    // A run that goes on is replayed with the new settings.
    if (status === "running" || status === "paused") load();
    else if (loaded && doc !== loaded) {
      // One that has ended is counted again, as long as nothing else changed.
      const isOver = status === "finished" || status === "stopped";
      if (isOver && !hasError() && goesTheSame(loaded, doc)) load();
      else clear();
    }
  };

  function take(frame: Frame) {
    const { samples } = frame;
    if (samples && frame.run !== undefined) {
      set({ history: addSamples(get().history, samples, frame.run) });
    }
    set({ frame });
    if (frame.status === "finished" || frame.status === "stopped") {
      record(frame);
      const { history } = get();
      if (history?.run === frame.run) set({ ended: history });
      if (front.isRestarting) {
        clear();
        engine.send({ do: "run" });
      }
    }
  }

  engine.clear = clear;
  engine.runAgain = () => {
    const { status } = get().frame;
    front.isRestarting = status === "running" || status === "paused";
    if (front.isRestarting) front.host.command({ do: "stop" });
    else engine.send({ do: "run" });
  };
  engine.log = (query) => front.host.log(query);
  engine.readLog = (...of) => front.host.readLog(...of);
  engine.cancelReading = () => front.host.cancelReading();
  engine.onReading = readings.add;
  engine.restart = () => front.host.restart();
  engine.describeLogic = (...of) => front.host.describeLogic(...of);
  engine.tryOut = ({ model, layout }, block) =>
    front.host.tryOut(model, layout, block);
  engine.describeFunction = (...of) => front.host.describeFunction(...of);
  engine.describePart = (...of) => front.host.describePart(...of);
  engine.describeValue = (...of) => front.host.describeValue(...of);
  engine.timeLogic = ({ model, layout }) => front.host.timeLogic(model, layout);
  engine.branches = (block) => front.host.branches(block);
  engine.checkExperiment = ({ model, layout }, experiments) =>
    front.host.checkExperiment(model, layout, experiments);
  engine.evaluate = (...of) => front.host.evaluate(...of);
  engine.stopAt = (stops) => front.host.stopAt(stops);
  engine.about = (number) => front.host.about(number);
  engine.statistics = () => front.host.statistics();
  engine.costs = () => front.host.costs();
  engine.compareCosts = (...of) => front.host.compareCosts(...of);
  engine.numberOf = (...of) => front.host.numberOf(...of);
  engine.onMotion = motions.add;
  engine.send = async (command) => {
    const side = front;
    // A command after an edit is about the edited model.
    if (command.do !== "speed" && side.checked !== get().root) {
      clearTimeout(timer);
      await check();
      if (side !== front) return;
    }
    if (["run", "fastForward", "step", "jump"].includes(command.do)) {
      if (hasError()) return;
      const { status } = get().frame;
      const isOver = ["stopped", "finished", "failed"].includes(status);
      if (command.do !== "jump" && isOver) clear();
      load();
    }
    side.host.command(command);
  };

  const limit = () => {
    const { preferences, pace } = get();
    const shown = limitOf(preferences.limits, "shown");
    front.host.limit({
      shown: Math.min(shown, pace ?? shown),
      objects: limitOf(preferences.limits, "objects"),
      orders: limitOf(preferences.limits, "orders"),
      events: limitOf(preferences.limits, "events"),
    });
  };

  /** Lets the run of the model before wait, and brings the engine of this one. */
  const turn = (now: Studio, before: Studio) => {
    clearTimeout(timer);
    const old = front;
    stopMotion();
    old.host.cancelReading();
    // One without a run can serve the next model, which saves starting another.
    const isOpen = now.models.some(({ id }) => id === before.opened);
    const isFree = !isOpen || before.frame.status === "ready";
    let next = sides.get(now.opened);
    if (!next && isFree) {
      sides.delete(before.opened);
      empty(old);
      next = old;
      next.checked = null;
    } else {
      old.host.command({ do: "pause" });
    }
    front = next ?? open();
    sides.set(now.opened, front);
    // Nothing glides from one model to the other.
    motions.say(null);
    stopMotion = front.host.onMotion(motions.say);
    readings.say(null);
    front.host.command({ do: "speed", speed: now.preferences.speed });
    front.host.stopAt(now.stops);
    limit();
    set({ isSilent: false });
    for (const frame of front.missed.splice(0)) take(frame);
    check();
  };

  const stopDocs = useStudio.subscribe((now, before) => {
    if (now.opened !== before.opened) turn(now, before);
    if (now.models !== before.models) {
      for (const [id, side] of sides) {
        if (side === front || now.models.some((it) => it.id === id)) continue;
        side.close();
        sides.delete(id);
      }
    }
    if (now.opened !== before.opened) return;
    const isOther = now.preferences.limits !== before.preferences.limits;
    if (isOther || now.pace !== before.pace) limit();
    // One of them brings a warning about the model.
    if (isOther) check();
    if (now.root === before.root) return;
    // Scenarios of an experiment are not part of the run.
    if (isSame(now.root, before.root)) {
      if (front.loaded === before.root) front.loaded = now.root;
      if (front.checked === before.root) front.checked = now.root;
      return;
    }
    // A new period starts from the beginning.
    if (now.root.model.run !== before.root.model.run) clear();
    clearTimeout(timer);
    timer = window.setTimeout(check, 80);
  });
  front.host.selfCheck.then((engineHash) => set({ engineHash }));
  front.host.command({ do: "speed", speed: get().preferences.speed });
  limit();
  check();
  return () => {
    clearTimeout(timer);
    stopDocs();
    stopMotion();
    for (const side of sides.values()) side.close();
  };
}
