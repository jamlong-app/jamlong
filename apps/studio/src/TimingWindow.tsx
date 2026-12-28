// How long the logic of the model takes on this computer. It is measured in a
// run of its own, so the run on the floor is not slower for it.
import { showDuration } from "@jamlong/document";
import type { LogicTimes } from "@jamlong/engine-host";
import { useCallback, useEffect, useRef, useState } from "react";
import { openProperty } from "./commands";
import { nameOf } from "./scope";
import { engine, get, set, useStudio } from "./store";
import { text } from "./strings";

const t = text.timing;

export function TimingWindow() {
  const isOpen = useStudio((s) => s.popup?.type === "timing");
  return isOpen ? <Timing /> : null;
}

/** Milliseconds as people read them: 1.2 s, 35 ms, 0.4 µs. */
export function showTime(ms: number): string {
  const [value, unit] =
    ms >= 1000 ? [ms / 1000, "s"] : ms >= 1 ? [ms, "ms"] : [ms * 1000, "µs"];
  return `${value >= 100 ? value.toFixed(0) : value.toPrecision(2)} ${unit}`;
}

/** A share of the run, never more than all of it. */
export function showPart(part: number, total: number): string {
  const percent = total > 0 ? Math.min(100, (100 * part) / total) : 0;
  return percent > 0 && percent < 1 ? "< 1%" : `${percent.toFixed(0)}%`;
}

function Timing() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [found, setFound] = useState<LogicTimes | null>(null);
  const measure = useCallback(async () => {
    setFound(null);
    setFound(await engine.timeLogic(get().root));
  }, []);
  useEffect(() => {
    dialog.current?.showModal();
    void measure();
  }, [measure]);
  const close = () => set({ popup: null });
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a dialog by itself.
    <dialog
      ref={dialog}
      className="popup"
      aria-label={t.title}
      aria-busy={!found}
      onClose={close}
      onClick={(event) => event.target === dialog.current && close()}
    >
      <div className="limits timing">
        <h2>{t.title}</h2>
        <p>{t.about}</p>
        <div className="scroll">
          {found ? <Found of={found} /> : <p role="status">{t.busy}</p>}
        </div>
        <footer>
          <button
            type="button"
            className="button soft"
            disabled={!found}
            onClick={() => void measure()}
          >
            {t.again}
          </button>
          <button type="button" className="button main" onClick={close}>
            {text.limits.close}
          </button>
        </footer>
      </div>
    </dialog>
  );
}

function Found({ of }: { of: LogicTimes }) {
  if (of.problems) {
    return (
      <>
        <p className="error">{t.failed}</p>
        <ul>
          {of.problems.map((p) => (
            <li key={`${p.element} ${p.message}`}>{p.message}</li>
          ))}
        </ul>
      </>
    );
  }
  const { total, logic, ended, simulated } = of;
  if (logic.length === 0) return <p>{t.none}</p>;
  const sum = logic.reduce((all, it) => all + it.time, 0);
  return (
    <>
      <p role="status">
        {t.total(showTime(total), showPart(sum, total))}
        {!ended && ` ${t.partly(showDuration(simulated))}`}
      </p>
      <table>
        <thead>
          <tr className="mute">
            <th scope="col">{t.object}</th>
            <th scope="col">{t.moment}</th>
            <th scope="col">{t.runs}</th>
            <th scope="col">{t.each}</th>
            <th scope="col">{t.share}</th>
          </tr>
        </thead>
        <tbody>
          {logic.map(({ element, hook, runs, time }) => {
            const name = nameOf(element);
            return (
              <tr key={`${element} ${hook}`}>
                <th scope="row">
                  <button
                    type="button"
                    className="button soft"
                    title={t.open(name)}
                    onClick={() => openProperty(element, "logic")}
                  >
                    {name}
                  </button>
                </th>
                <td>{text.logic.when[hook]}</td>
                <td>{runs.toLocaleString("en")}</td>
                <td>{showTime(time / runs)}</td>
                <td>{showPart(time, total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
