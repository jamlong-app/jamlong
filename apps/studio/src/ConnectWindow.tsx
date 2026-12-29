// Connects a database or files with data to the model.
import type { DatabaseSystem } from "@jamlong/schema-types";
import { useEffect, useRef, useState } from "react";
import { type Chosen, chooseFiles } from "./files";
import { connectTo, letGo, sayProblem, type Tried, tryFiles } from "./outside";
import { set, useStudio } from "./store";
import { text } from "./strings";

const t = text.outside;
const systems = Object.entries(t.systems) as [DatabaseSystem, string][];

export function ConnectWindow() {
  const isOpen = useStudio((s) => s.popup?.type === "connect");
  return isOpen ? <Connect /> : null;
}

function Connect() {
  const [system, setSystem] = useState<DatabaseSystem>("sqlite");
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [says, setSays] = useState({ text: "", isWrong: false });
  const [isBusy, setBusy] = useState(false);
  /** What Test opened, until Connect takes it over. */
  const tried = useRef<Tried | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const forget = () => {
    if (tried.current) letGo(tried.current);
    tried.current = null;
  };
  useEffect(() => {
    dialog.current?.showModal();
    return () => {
      if (tried.current) letGo(tried.current);
    };
  }, []);
  const close = () => set({ popup: null });
  const wrong = (error: unknown) =>
    setSays({ text: sayProblem(error), isWrong: true });

  const choose = async () => {
    try {
      const found = await chooseFiles(system);
      if (!found) return;
      forget();
      setChosen(found);
      const names = found.files.map((it) => it.name);
      setSays({ text: t.chosen(names), isWrong: false });
    } catch (error) {
      wrong(error);
    }
  };
  const open = async () => {
    if (!chosen) {
      setSays({ text: t.first, isWrong: true });
      return null;
    }
    setBusy(true);
    try {
      tried.current ??= await tryFiles(system, chosen);
      return tried.current;
    } catch (error) {
      wrong(error);
      return null;
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    const found = await open();
    if (!found) return;
    setSays({ text: t.works(found.outside.tables.length), isWrong: false });
  };
  const connect = async () => {
    const found = await open();
    // Somebody may have closed the window in the meantime.
    if (!found || !dialog.current) return;
    tried.current = null;
    connectTo(found);
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a dialog by itself.
    <dialog
      ref={dialog}
      className="popup"
      aria-label={t.connect}
      onClose={close}
      onClick={(event) => event.target === dialog.current && close()}
    >
      <div className="connect">
        <h2>{t.connect}</h2>
        <fieldset aria-label={t.system} disabled={isBusy}>
          {systems.map(([key, name]) => (
            <button
              key={key}
              type="button"
              className="button"
              aria-pressed={key === system}
              onClick={() => {
                forget();
                setSystem(key);
                setChosen(null);
                setSays({ text: "", isWrong: false });
              }}
            >
              {name}
            </button>
          ))}
        </fieldset>
        <div>
          <button
            type="button"
            className="button soft"
            disabled={isBusy}
            onClick={() => void choose()}
          >
            {t.choose[system]}
          </button>
        </div>
        <p className="mute">{t.about}</p>
        <p role="status" className={says.isWrong ? "bad" : "good"}>
          {says.text}
        </p>
        <footer>
          <button
            type="button"
            className="button soft"
            disabled={isBusy}
            onClick={() => void test()}
          >
            {t.test}
          </button>
          <span className="grow" />
          <button type="button" className="button" onClick={close}>
            {t.cancel}
          </button>
          <button
            type="button"
            className="button main"
            disabled={isBusy}
            onClick={() => void connect()}
          >
            {t.ok}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
