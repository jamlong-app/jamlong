// Connects the document to the engine: problems after each edit, and the run.

import type { Doc } from "@jamlong/document";
import { openEngine } from "@jamlong/engine-host";
import { addSamples, begin, record } from "./runs";
import { engine, get, noFrame, set, useStudio } from "./store";

/** Whether the same model is in both. Areas, measurements and pictures are for
 * people, so a run goes on. */
const isSame = ({ model, layout: a }: Doc, { model: other, layout: b }: Doc) =>
  model === other &&
  a.blocks === b.blocks &&
  a.connections === b.connections &&
  a.subsystems === b.subsystems &&
  isAlike(a.floor?.points, b.floor?.points) &&
  isAlike(a.floor?.paths, b.floor?.paths);
const isAlike = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

export function connect(): () => void {
  const host = openEngine();
  let loaded: Doc | null = null;
  let checked: Doc | null = null;
  let timer = 0;
  /** False until a run is loaded for the first time. A replay keeps its ID. */
  let isLoaded = false;
  const hasError = () => get().problems.some((p) => p.severity === "error");

  /** Gives the engine the model as it is now, if it can run. */
  const load = () => {
    const { root: doc, runs, current } = get();
    if (doc === loaded || hasError()) return;
    loaded = doc;
    // A changed model is another run, unless this one is not in the list yet.
    if (!current || (isLoaded && runs.some((r) => r.id === current.id))) {
      begin();
    }
    isLoaded = true;
    const { id = "", at = 0 } = get().current ?? {};
    set({ current: { id, at, doc } });
    host.load(doc.model, doc.layout, id);
  };
  const clear = () => {
    loaded = null;
    isLoaded = false;
    host.command({ do: "clear" });
    set({ frame: noFrame, current: null });
  };
  const check = async () => {
    const { root: doc } = get();
    checked = doc;
    const problems = await host.check(doc.model, doc.layout);
    if (!isSame(get().root, doc)) return;
    set({ problems });
    const { status } = get().frame;
    // A run that goes on is replayed with the new settings.
    if (status === "running" || status === "paused") load();
    else if (loaded && doc !== loaded) clear();
  };

  engine.clear = clear;
  engine.log = (query) => host.log(query);
  engine.describeLogic = (...of) => host.describeLogic(...of);
  engine.tryOut = ({ model, layout }, block) =>
    host.tryOut(model, layout, block);
  engine.branches = (block) => host.branches(block);
  engine.checkExperiment = ({ model, layout }, experiments) =>
    host.checkExperiment(model, layout, experiments);
  engine.evaluate = (...of) => host.evaluate(...of);
  engine.stopAt = (stops) => host.stopAt(stops);
  engine.about = (number) => host.about(number);
  engine.numberOf = (...of) => host.numberOf(...of);
  engine.onMotion = (listener) => host.onMotion(listener);
  engine.send = async (command) => {
    // A command after an edit is about the edited model.
    if (command.do !== "speed" && checked !== get().root) {
      clearTimeout(timer);
      await check();
    }
    if (["run", "fastForward", "step", "jump"].includes(command.do)) {
      if (hasError()) return;
      const { status } = get().frame;
      const isOver = ["stopped", "finished", "failed"].includes(status);
      if (command.do !== "jump" && isOver) clear();
      load();
    }
    host.command(command);
  };

  const stopFrames = host.onFrame((frame) => {
    const { samples } = frame;
    if (samples && frame.run !== undefined) {
      set({ history: addSamples(get().history, samples, frame.run) });
    }
    set({ frame });
    if (frame.status === "finished" || frame.status === "stopped") {
      record(frame);
      const { history } = get();
      if (history?.run === frame.run) set({ ended: history });
    }
  });
  const stopDocs = useStudio.subscribe((now, before) => {
    if (now.root === before.root) return;
    // Scenarios of an experiment are not part of the run.
    if (isSame(now.root, before.root)) {
      if (loaded === before.root) loaded = now.root;
      if (checked === before.root) checked = now.root;
      return;
    }
    // A new period or another model starts from the beginning.
    if (
      now.root.model.run !== before.root.model.run ||
      now.opened !== before.opened
    ) {
      clear();
    }
    if (now.opened !== before.opened) {
      set({
        runs: [],
        scenarios: {},
        picked: null,
        history: null,
        ended: null,
      });
    }
    clearTimeout(timer);
    timer = window.setTimeout(check, 80);
  });
  host.selfCheck.then((engineHash) => set({ engineHash }));
  host.command({ do: "speed", speed: get().preferences.speed });
  check();
  return () => {
    clearTimeout(timer);
    stopFrames();
    stopDocs();
    host.close();
  };
}
