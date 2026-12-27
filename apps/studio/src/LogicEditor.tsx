// The logic of one object, as a diagram or as a script. Nothing changes in the
// model until Apply.

import { putBack, showDuration, specOf, titleOf } from "@jamlong/document";
import type { LogicDescription, Trial } from "@jamlong/engine-host";
import type { Diagnostic, Logic, LogicStep } from "@jamlong/schema-types";
import { produce } from "immer";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { allPlaces, ProcessDiagram, StepPicker } from "./LogicDiagram";
import {
  changeStep,
  insertStep,
  moveStep,
  numbered,
  removeStep,
  type Spot,
  type Steps,
} from "./logic";
import type { ScriptHandle } from "./ScriptView";
import { BuiltInDetails, StepDetails } from "./StepDetails";
import { fullId } from "./scope";
import { edit, engine, get, set, useStudio } from "./store";
import { text } from "./strings";

// Only those who write scripts need the code field.
const ScriptView = lazy(() => import("./ScriptView"));

const l = text.logic;

export function LogicEditor() {
  const { popup, doc } = useStudio();
  if (popup?.type !== "logic" || !doc.model.blocks[popup.id]) return null;
  return <Editor key={popup.id} id={popup.id} line={popup.line} />;
}

/** What is chosen in the diagram. */
export type Chosen =
  { step: number } | { spot: Spot } | { builtIn: number } | null;

interface Draft {
  view: "diagram" | "script";
  steps: Steps;
  script: string;
}

type Check =
  | { is: "none" | "busy" | "bad" }
  | { is: "good"; say: string }
  | { is: "refused"; say: string; anyway?: () => void };

const logicOf = ({ view, steps, script }: Draft): Logic =>
  view === "diagram" ? { steps } : { script };

const isError = (p: Diagnostic) => p.severity === "error";

function Editor({ id, line }: { id: string; line?: number | undefined }) {
  const { doc } = useStudio();
  const block = doc.model.blocks[id];
  const saved = block?.logic;
  const [draft, setDraft] = useState<Draft>(() => ({
    view: saved && "script" in saved ? "script" : "diagram",
    steps: saved && "steps" in saved ? saved.steps : {},
    script: saved && "script" in saved ? saved.script : "",
  }));
  const [start] = useState(draft);
  const [chosen, setChosen] = useState<Chosen>(line ? { step: line } : null);
  const [check, setCheck] = useState<Check>({ is: "none" });
  const [info, setInfo] = useState<LogicDescription | null>(null);
  const [counts, setCounts] = useState<number[]>([]);
  /** The diagram that the script was made from. */
  const origin = useRef<Draft | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const code = useRef<ScriptHandle>(null);
  const isChanged = draft !== start;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  // Problems show while typing, the latest text only.
  useEffect(() => {
    let isLatest = true;
    const timer = setTimeout(async () => {
      const next = await describe(id, draft);
      if (isLatest) setInfo(next);
    }, 150);
    return () => {
      isLatest = false;
      clearTimeout(timer);
    };
  }, [id, draft]);

  // While nothing was changed, the counts are those of the run.
  const time = useStudio((s) => s.frame.time);
  useEffect(() => {
    let isLatest = true;
    if (!isChanged && draft.view === "diagram") {
      engine.branches(fullId(id)).then((next) => {
        if (isLatest) setCounts(next);
      });
    }
    return () => {
      isLatest = false;
    };
  }, [id, time, isChanged, draft.view]);

  if (!block) return null;
  const spec = specOf(block.settings.kind);
  const problems = info?.problems ?? [];
  const close = () => set({ popup: null });

  const change = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setCounts([]);
    if (check.is !== "bad") setCheck({ is: "none" });
  };
  const setSteps = (steps: Steps) => change({ steps });

  /** Shows the same logic in the other view, if it can. */
  const switchTo = async (view: Draft["view"], anyway = false) => {
    if (view === draft.view) return;
    const show = (next: Partial<Draft>) => {
      setDraft({ ...draft, ...next, view });
      setCheck({ is: "none" });
      setChosen(null);
    };
    const made = origin.current;
    if (view === "diagram" && made?.script === draft.script) {
      return show({ steps: made.steps });
    }
    const it = await describe(id, draft);
    if (!it) return;
    if (view === "script") {
      if (it.script === null) {
        const say = `${l.staysDiagram} ${it.why ?? ""}`;
        return setCheck({ is: "refused", say });
      }
      origin.current = { ...draft, script: it.script };
      return show({ script: it.script });
    }
    if (it.steps === null) {
      const say = `${l.staysScript} ${it.why ?? ""}`;
      return setCheck({ is: "refused", say });
    }
    if (it.hasComments && !anyway) {
      return setCheck({
        ...{ is: "refused", say: l.comments },
        anyway: () => switchTo(view, true),
      });
    }
    show({ steps: it.steps });
  };

  /** The logic to keep, or null if something is wrong with it. */
  const validate = async (): Promise<{ logic: Logic | null } | null> => {
    setCheck({ is: "busy" });
    const it = await describe(id, draft);
    setInfo(it);
    if (!it || it.problems.some(isError)) {
      setCheck({ is: "bad" });
      return null;
    }
    // Functions without anything in them are no logic.
    const isEmpty =
      draft.script.trim() === "" ||
      (it.steps !== null && !it.hasComments && numbered(it.steps).length === 0);
    const logic =
      draft.view === "diagram"
        ? numbered(draft.steps).length > 0
          ? logicOf(draft)
          : null
        : isEmpty
          ? null
          : logicOf(draft);
    const trial = await tryOut(id, logic);
    if (!trial) return null;
    setCounts(trial.branches);
    const wrong = trial.problems.filter(isError);
    const ours = wrong.filter(
      (p) => p.setting === "logic" && p.element?.split("/").at(-1) === id,
    );
    if (ours.length > 0) {
      setInfo({ ...it, problems: [...it.problems, ...ours] });
      setCheck({ is: "bad" });
      return null;
    }
    const say = !trial.began
      ? l.notTried
      : wrong[0]
        ? l.otherProblem(wrong[0].message)
        : l.tried(
            trial.time === 86400 ? l.aDay : showDuration(trial.time),
            trial.finished,
          );
    setCheck({ is: "good", say: `${l.good} ${say}` });
    return { logic };
  };

  const apply = async () => {
    const it = await validate();
    if (!it) return;
    edit(({ model }) => {
      const block = model.blocks[id];
      if (!block) return;
      if (it.logic) block.logic = it.logic;
      else delete block.logic;
    });
    close();
  };

  const go = (p: Diagnostic) => {
    if (!p.line) return;
    if (draft.view === "script") code.current?.goTo(p.line);
    else setChosen({ step: p.line });
  };
  const insert = (step: LogicStep) => {
    if (!chosen || !("spot" in chosen)) return;
    const { steps, result } = insertStep(draft.steps, chosen.spot, step);
    setSteps(steps);
    setChosen(result ? { step: result } : null);
  };
  const values = { doc, id, kind: block.settings.kind };
  const step =
    chosen && "step" in chosen
      ? numbered(draft.steps)[chosen.step - 1]
      : undefined;
  const builtIn =
    chosen && "builtIn" in chosen ? spec.flow[chosen.builtIn] : undefined;

  return (
    <dialog
      ref={dialog}
      className="popup logic"
      aria-label={l.title(titleOf(doc, id))}
      onClose={close}
      onCancel={(event) => {
        if (event.target !== dialog.current || !isChanged) return;
        event.preventDefault();
        setCheck({ is: "refused", say: l.unsaved });
      }}
    >
      <header>
        <h2 className="cut">{l.title(titleOf(doc, id))}</h2>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lie in a row in every browser. */}
        <div className="chips" role="group" aria-label={l.views}>
          {(["diagram", "script"] as const).map((view) => (
            <button
              key={view}
              type="button"
              className="button"
              aria-pressed={draft.view === view}
              onClick={() => switchTo(view)}
            >
              {l[view]}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="button"
          aria-label={l.back}
          onClick={() =>
            isChanged ? setCheck({ is: "refused", say: l.unsaved }) : close()
          }
        >
          ✕
        </button>
      </header>
      <div className="logic-body">
        {draft.view === "diagram" ? (
          <ProcessDiagram
            {...{ ...values, chosen, setChosen, counts }}
            steps={draft.steps}
            wrong={problems.filter(isError).map((p) => p.line ?? 0)}
          />
        ) : (
          <Suspense fallback={<div className="diagram" />}>
            <ScriptView
              ref={code}
              value={draft.script}
              fields={info?.fields ?? []}
              problems={problems}
              line={line}
              change={(script) => change({ script })}
            />
          </Suspense>
        )}
        <aside className="logic-side">
          {draft.view === "script" ? (
            <Words
              fields={info?.fields ?? []}
              insert={(word) => code.current?.insert(word)}
            />
          ) : step ? (
            <StepDetails
              key={step.n}
              {...values}
              of={step}
              change={(next) => setSteps(changeStep(draft.steps, step.n, next))}
              move={(by) => {
                const { steps, result } = moveStep(draft.steps, step.n, by);
                setSteps(steps);
                setChosen({ step: result });
              }}
              remove={() => {
                setSteps(removeStep(draft.steps, step.n));
                setChosen(null);
              }}
            />
          ) : chosen && "spot" in chosen ? (
            <StepPicker {...values} spot={chosen.spot} insert={insert} />
          ) : builtIn ? (
            <BuiltInDetails {...values} of={builtIn} />
          ) : (
            <>
              <p>{l.intro}</p>
              <p className="mute">
                {allPlaces(block.settings.kind).some((it) => it.takesTime)
                  ? l.introTime
                  : l.introNoTime}
              </p>
            </>
          )}
        </aside>
      </div>
      <CheckList
        {...{ check, problems, go, close, apply }}
        isScript={draft.view === "script"}
        validate={validate}
      />
    </dialog>
  );
}

function CheckList(props: {
  check: Check;
  problems: Diagnostic[];
  isScript: boolean;
  go: (problem: Diagnostic) => void;
  validate: () => void;
  close: () => void;
  apply: () => void;
}) {
  const { check, problems, isScript, go } = props;
  // A step that was just added is not finished, so diagrams wait for Validate.
  const list =
    isScript || check.is === "bad"
      ? problems
      : problems.filter((p) => check.is === "good" && !isError(p));
  return (
    <footer>
      {list.length > 0 && (
        <ul>
          {list.map((p) => (
            <li key={`${p.line} ${p.message}`}>
              <button type="button" className="line" onClick={() => go(p)}>
                <strong className={p.severity}>
                  {p.line ? (isScript ? l.atLine : l.atStep)(p.line) : ""}
                </strong>
                <span>{p.message}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="logic-buttons">
        <button
          type="button"
          className="button soft"
          disabled={check.is === "busy"}
          onClick={props.validate}
        >
          {l.validate}
        </button>
        <p
          className={`grow ${check.is}`}
          role="status"
          data-testid="logic-check"
        >
          {check.is === "busy" && l.checking}
          {(check.is === "good" || check.is === "refused") && check.say}
          {check.is === "refused" && check.anyway && (
            <button
              type="button"
              className="button soft"
              onClick={check.anyway}
            >
              {l.dropThem}
            </button>
          )}
        </p>
        <button type="button" className="button" onClick={props.close}>
          {l.cancel}
        </button>
        <button
          type="button"
          className="button main"
          disabled={check.is === "busy"}
          onClick={props.apply}
        >
          {l.apply}
        </button>
      </div>
    </footer>
  );
}

/** What a script can say here. */
function Words(props: { fields: string[]; insert: (word: string) => void }) {
  const g = l.wordGroups;
  const all = Object.entries(l.help);
  const groups: [string, [string, string][]][] = [
    [g.order, props.fields.map((field) => [field, ""])],
    [g.act, all.slice(0, 4)],
    [g.ask, all.slice(4, 7)],
    [g.numbers, all.slice(7)],
  ];
  return (
    <>
      <p>{l.wordsAbout}</p>
      {groups.map(([name, words]) => (
        <section key={name} aria-label={name}>
          <h3>{name}</h3>
          {words.map(([word, help]) => (
            <button
              key={word}
              type="button"
              className="word"
              onClick={() => props.insert(word)}
            >
              <code>{word}</code>
              {help && <span className="mute">{help}</span>}
            </button>
          ))}
        </section>
      ))}
    </>
  );
}

const describe = (id: string, draft: Draft) =>
  engine.describeLogic(get().doc.model, id, logicOf(draft));

/** One day of the whole model, with this logic in place. */
function tryOut(id: string, logic: Logic | null): Promise<Trial | null> {
  const { root, path, doc } = get();
  const next = produce(doc, ({ model }) => {
    const block = model.blocks[id];
    if (block) block.logic = logic;
  });
  return engine.tryOut(putBack(root, path, next), fullId(id));
}
