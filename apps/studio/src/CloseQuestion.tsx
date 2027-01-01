import { useEffect, useRef } from "react";
import { save } from "./actions";
import { dropModel, rootOf } from "./models";
import { set, useStudio } from "./store";
import { text } from "./strings";

const t = text.models;

/** Asks before the changes of a model are lost. */
export function CloseQuestion() {
  const popup = useStudio((s) => s.popup);
  const id = popup?.type === "close" ? popup.id : null;
  const model = useStudio((s) => s.models.find((it) => it.id === id));
  const name = useStudio((s) => model && rootOf(s, model).model.name);
  const dialog = useRef<HTMLDialogElement>(null);
  const isOpen = model !== undefined;
  useEffect(() => {
    if (!isOpen) return;
    dialog.current?.showModal();
    // The one that loses nothing.
    dialog.current?.querySelector<HTMLElement>(".main")?.focus();
  }, [isOpen]);
  if (!model) return null;
  const stay = () => set({ popup: null });
  const drop = () => dropModel(model.id);
  return (
    <dialog
      ref={dialog}
      className="popup question"
      role="alertdialog"
      aria-labelledby="close-title"
      aria-describedby="close-text"
      onClose={stay}
    >
      <h2 id="close-title">{t.ask(name || t.noName)}</h2>
      <p id="close-text">{model.inFile ? t.changed : t.neverSaved}</p>
      <div>
        <button type="button" className="button danger" onClick={drop}>
          {t.drop}
        </button>
        <button type="button" className="button" onClick={stay}>
          {t.stay}
        </button>
        <button
          type="button"
          className="button main"
          onClick={() => {
            save();
            drop();
          }}
        >
          {t.save}
        </button>
      </div>
    </dialog>
  );
}
