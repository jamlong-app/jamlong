// Connects the document to the engine: problems after each edit, and the run.
import { type EngineHost, WorkerHost } from "@jamlong/engine-host";
import type { Doc } from "./model";
import { engine, get, noFrame, set, useStudio } from "./store";

export function connect(): () => void {
  const host: EngineHost = new WorkerHost(
    new Worker(new URL("./engine.worker.ts", import.meta.url), {
      type: "module",
    }),
  );
  let loaded: Doc | null = null;
  let checked: Doc | null = null;
  let timer = 0;

  /** Gives the engine the model as it is now, if it can run. */
  const load = () => {
    const { doc, problems } = get();
    if (doc === loaded || problems.some((p) => p.severity === "error")) return;
    loaded = doc;
    host.load(doc.model, doc.layout);
  };
  const check = async () => {
    const { doc } = get();
    checked = doc;
    const problems = await host.check(doc.model, doc.layout);
    if (get().doc !== doc) return;
    set({ problems });
    // A run that has begun is replayed with the new settings.
    if (get().frame.status !== "ready") load();
  };

  engine.send = async (command) => {
    if (["run", "fastForward", "step", "jump"].includes(command.do)) {
      clearTimeout(timer);
      if (checked !== get().doc) await check();
      if (get().problems.some((p) => p.severity === "error")) return;
      const { status } = get().frame;
      if (
        command.do !== "jump" &&
        (status === "stopped" || status === "finished")
      ) {
        host.command({ do: "clear" });
        loaded = null;
      }
      load();
    }
    host.command(command);
  };

  const stopFrames = host.onFrame((frame) => set({ frame }));
  const stopDocs = useStudio.subscribe((now, before) => {
    if (now.doc === before.doc) return;
    // A new period or another model starts from the beginning.
    if (
      now.doc.model.run !== before.doc.model.run ||
      now.opened !== before.opened
    ) {
      loaded = null;
      host.command({ do: "clear" });
      set({ frame: noFrame });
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
