// How much the studio takes on, and how far each limit can go.
import { useEffect, useRef, useState } from "react";
import { DraftInput } from "./DetailsPanel";
import { type LimitKey, limitKeys, limitOf, limits } from "./limits";
import { prefer, set, useStudio } from "./store";
import { text } from "./strings";

const t = text.limits;

export function LimitsWindow() {
  const isOpen = useStudio((s) => s.popup?.type === "limits");
  return isOpen ? <Limits /> : null;
}

function Limits() {
  const saved = useStudio((s) => s.preferences.limits);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const close = () => set({ popup: null });
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a dialog by itself.
    <dialog
      ref={dialog}
      className="popup"
      aria-label={t.title}
      onClose={close}
      onClick={(event) => event.target === dialog.current && close()}
    >
      <div className="limits">
        <h2>{t.title}</h2>
        <p>{t.about}</p>
        <table>
          <thead>
            <tr className="mute">
              <th scope="col">{t.limit}</th>
              <th scope="col">{t.value}</th>
              <th scope="col">{t.standard}</th>
              <th scope="col">{t.most}</th>
            </tr>
          </thead>
          <tbody>
            {limitKeys.map((key) => (
              <LimitRow key={key} {...{ name: key, saved }} />
            ))}
          </tbody>
        </table>
        <footer>
          <button
            type="button"
            className="button soft"
            disabled={Object.keys(saved ?? {}).length === 0}
            onClick={() => prefer({ limits: {} })}
          >
            {t.reset}
          </button>
          <button type="button" className="button main" onClick={close}>
            {t.close}
          </button>
        </footer>
      </div>
    </dialog>
  );
}

function LimitRow(props: {
  name: LimitKey;
  saved: Partial<Record<LimitKey, number>>;
}) {
  const { name, saved } = props;
  const [wrong, setWrong] = useState<string | null>(null);
  const { least, standard, most } = limits[name];
  const [title, tip] = t.of[name];
  const change = (typed: string) => {
    const digits = typed.replace(/[\s,]/g, "");
    if (!/^\d+$/.test(digits)) return t.wrong;
    const value = Number(digits);
    if (value > most) return t.tooMany(most);
    if (value < least) return t.tooFew(least);
    const { [name]: _, ...others } = saved ?? {};
    const isOwn = value !== standard;
    prefer({ limits: isOwn ? { ...others, [name]: value } : others });
    return null;
  };
  return (
    <tr>
      <th scope="row">
        {title}
        <small className="mute">{tip}</small>
        {wrong && (
          <small className="error" role="alert">
            {wrong}
          </small>
        )}
      </th>
      <td>
        <DraftInput
          label={title}
          value={t.number(limitOf(saved, name))}
          {...{ change, setWrong }}
        />
      </td>
      <td>{t.number(standard)}</td>
      <td>{t.number(most)}</td>
    </tr>
  );
}
