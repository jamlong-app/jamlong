import { useState } from "react";

/** A field that takes its value over on Enter or when it loses the focus. */
export function CommitField(props: {
  label: string;
  className: string;
  value: string;
  disabled?: boolean;
  id?: string;
  placeholder?: string;
  /** When somebody begins to use it. */
  onUse?: () => void;
  /** On Enter, if the value is right, and on Escape. */
  onLeave?: () => void;
  /** False if the value is wrong. */
  commit: (value: string) => boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  // The value can move on during a run, which is not a change by the user.
  const [before, setBefore] = useState("");
  const done = () => {
    if (draft !== null && draft !== before && !props.commit(draft)) {
      setWrong(true);
      return false;
    }
    setDraft(null);
    setWrong(false);
    return true;
  };
  return (
    <input
      id={props.id}
      className={`field ${props.className}`}
      aria-label={props.label}
      title={props.label}
      aria-invalid={wrong}
      autoComplete="off"
      spellCheck={false}
      disabled={props.disabled}
      value={draft ?? props.value}
      placeholder={props.placeholder}
      onClick={props.onUse}
      onFocus={(event) => {
        setDraft(event.target.value);
        setBefore(event.target.value);
        event.target.select();
        props.onUse?.();
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        done();
        setDraft(null);
        setWrong(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && done()) props.onLeave?.();
        if (event.key === "Escape") {
          setDraft(null);
          setWrong(false);
          props.onLeave?.();
        }
      }}
    />
  );
}
