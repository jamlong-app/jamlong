// The logic of one object or function, as a diagram or as a script. Nothing
// changes in the model until Apply.

import {
  followNames,
  putBack,
  type States,
  showDuration,
  signature,
  titleOf,
} from "@jamlong/document";
import type { LogicDescription, Trial } from "@jamlong/engine-host";
import type {
  Diagnostic,
  FunctionLogic,
  Logic,
  LogicStep,
  SharedFunction,
} from "@jamlong/schema-types";
import { produce } from "immer";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { TextField } from "./DetailsPanel";
import { allPlaces, ProcessDiagram, StepPicker } from "./LogicDiagram";
import {
  changeStep,
  flowOf,
  insertStep,
  moveStep,
  numbered,
  populationsAt,
  removeStep,
  type Site,
  type Spot,
  type Steps,
} from "./logic";
import type { ScriptHandle } from "./ScriptView";
import { BuiltInDetails, StepDetails } from "./StepDetails";
import { fullId } from "./scope";
import { partOf, setPart } from "./states";
import {
  edit,
  editAll,
  engine,
  get,
  type Popup,
  set,
  useStudio,
} from "./store";
import { text } from "./strings";

// Only those who write scripts need the code field.
const ScriptView = lazy(() => import("./ScriptView"));

const l = text.logic;

export function LogicEditor() {
  const { popup, doc } = useStudio();
  if (popup?.type === "function") {
    const { id, line } = popup;
    return <Editor key={id} {...{ line }} subject={ofFunction(id)} />;
  }
  if (popup?.type === "part") {
    const { of, id, setting, line } = popup;
    const key = `${id} ${setting}`;
    if (!doc.model.entityTypes?.[of]?.states?.[id]) return null;
    return <Editor key={key} {...{ line }} subject={ofPart(of, id, setting)} />;
  }
  if (popup?.type !== "logic" || !doc.model.blocks[popup.id]) return null;
  const { id, line } = popup;
  return <Editor key={id} {...{ line }} subject={ofObject(id)} />;
}

/** What is chosen in the diagram. */
export type Chosen =
  { step: number } | { spot: Spot } | { builtIn: number } | null;

interface Draft {
  view: "diagram" | "script";
  steps: Steps;
  script: string;
  /** Of a function. */
  head?: Head;
}
type Head = Required<Pick<SharedFunction, "name" | "inputs" | "notes">>;

/** What the editor is about. */
interface Subject {
  start: () => Draft;
  title: (draft: Draft) => string;
  site: (draft: Draft) => Site;
  describe: (draft: Draft) => Promise<LogicDescription<Steps> | null>;
  /** One day of the whole model, with this logic in place. */
  tryOut: (draft: Draft) => Promise<Trial | null>;
  isOurs: (problem: Diagnostic) => boolean;
  /** How often each step went on with yes and with no, in the run so far. */
  branches: () => Promise<number[]>;
  /** Without any logic if there is nothing in it. */
  keep: (draft: Draft, isEmpty: boolean) => void;
  /** What opens after it. */
  back?: Popup;
  /** What stands above the words for scripts. */
  about?: string;
  /** False where an order goes nowhere, as in a state. */
  hasExits?: boolean;
}

type Check =
  | { is: "none" | "busy" | "bad" }
  | { is: "good"; say: string }
  | { is: "refused"; say: string; anyway?: () => void };

function ofObject(id: string): Subject {
  const logicOf = ({ view, steps, script }: Draft): Logic =>
    view === "diagram" ? { steps } : { script };
  return {
    start: () => {
      const saved = get().doc.model.blocks[id]?.logic;
      return {
        view: saved && "script" in saved ? "script" : "diagram",
        steps: saved && "steps" in saved ? saved.steps : {},
        script: saved && "script" in saved ? saved.script : "",
      };
    },
    title: () => l.title(titleOf(get().doc, id)),
    site: () => {
      const { doc } = get();
      return { doc, id, kind: doc.model.blocks[id]?.settings.kind ?? "" };
    },
    describe: (draft) =>
      engine.describeLogic(get().doc.model, id, logicOf(draft)),
    tryOut: (draft) => {
      const { root, path, doc } = get();
      const next = produce(doc, ({ model }) => {
        const block = model.blocks[id];
        if (block) block.logic = logicOf(draft);
      });
      return engine.tryOut(putBack(root, path, next), fullId(id));
    },
    isOurs: (p) => p.setting === "logic" && p.element?.split("/").at(-1) === id,
    branches: () => engine.branches(fullId(id)),
    keep: (draft, isEmpty) =>
      edit(({ model }) => {
        const block = model.blocks[id];
        if (!block) return;
        if (isEmpty) delete block.logic;
        else block.logic = logicOf(draft);
      }),
  };
}

const f = text.functions;

function ofFunction(id: string): Subject {
  const functionOf = ({ view, steps, script, head }: Draft): SharedFunction => {
    const { name, inputs, notes } = head ?? { name: "", inputs: [], notes: "" };
    return {
      ...{ name, ...(notes && { notes }), inputs },
      logic: view === "diagram" ? { steps: steps.function ?? [] } : { script },
    };
  };
  const saved = () => get().root.model.functions?.[id];
  return {
    start: () => {
      const it = saved();
      const logic = it?.logic ?? { steps: [] };
      return {
        view: "script" in logic ? "script" : "diagram",
        steps: "steps" in logic ? { function: logic.steps } : {},
        script: "script" in logic ? logic.script : "",
        head: {
          name: it?.name ?? f.newName,
          ...{ inputs: it?.inputs ?? [], notes: it?.notes ?? "" },
        },
      };
    },
    title: ({ head }) => f.title(head?.name || "?"),
    site: ({ head }) => {
      const { root } = get();
      // A diagram cannot use itself.
      const { [id]: _, ...functions } = root.model.functions ?? {};
      const doc = { ...root, model: { ...root.model, functions } };
      return { doc, inputs: head?.inputs ?? [] };
    },
    describe: async (draft) => {
      const { model } = get().root;
      const it = await engine.describeFunction(model, id, functionOf(draft));
      return it && { ...it, steps: it.steps && { function: it.steps } };
    },
    tryOut: (draft) => {
      const { root } = get();
      const next = produce(root, ({ model }) => {
        model.functions = { ...model.functions, [id]: functionOf(draft) };
      });
      // Whoever uses it knows its new name, as after Apply.
      const model = followNames(root.model, next.model) ?? next.model;
      return engine.tryOut({ ...next, model }, "");
    },
    isOurs: (p) => p.element === id,
    branches: async () => [],
    keep: (draft) =>
      editAll(({ model }) => {
        model.functions = { ...model.functions, [id]: functionOf(draft) };
      }),
  };
}

/** What runs when an order comes into a state, leaves it or takes an arrow. */
function ofPart(of: string, id: string, setting: string): Subject {
  const logicOf = ({ view, steps, script }: Draft): FunctionLogic =>
    view === "diagram" ? { steps: steps.state ?? [] } : { script };
  const { logic, arrow } = partOf(get().root, id, setting);
  const { model } = get().root;
  const name = (it: string) =>
    model.entityTypes?.[of]?.states?.[it]?.name ?? "";
  const state = model.entityTypes?.[of]?.states?.[id];
  const own = name(id);
  const s = text.states;
  const way = state?.arrows?.[arrow ?? -1];
  const to = name(way?.to ?? "");
  const around: [string, string] =
    arrow !== null
      ? way?.stay
        ? [s.isIn(own), s.keepsTo(own)]
        : [s.leaves(own), s.enters(to)]
      : setting === "leave"
        ? [s.leaves(own), s.isOut(own)]
        : [s.enters(own), s.isIn(own)];
  return {
    start: () => ({
      view: "script" in logic ? "script" : "diagram",
      steps: "steps" in logic ? { state: logic.steps } : {},
      script: "script" in logic ? logic.script : "",
    }),
    title: () =>
      arrow !== null
        ? way?.stay
          ? s.keepsTo(own)
          : s.onTheWay(own, to)
        : around[0],
    site: () => ({ doc: get().root, around, of }),
    describe: async (draft) => {
      const { model } = get().root;
      const it = await engine.describePart(model, id, setting, logicOf(draft));
      return it && { ...it, steps: it.steps && { state: it.steps } };
    },
    tryOut: (draft) => {
      const next = produce(get().root, ({ model }) => {
        const states = model.entityTypes?.[of]?.states ?? {};
        setPart(states as States, id, setting, logicOf(draft));
      });
      return engine.tryOut(next, "");
    },
    isOurs: (p) => p.element === id && p.setting === setting,
    branches: async () => [],
    keep: (draft, isEmpty) =>
      editAll(({ model }) => {
        const states = model.entityTypes?.[of]?.states ?? {};
        const next = isEmpty ? null : logicOf(draft);
        setPart(states as States, id, setting, next);
      }),
    back: { type: "states", of, state: id, arrow: arrow ?? undefined },
    about: s.wordsAbout,
    hasExits: false,
  };
}

const isError = (p: Diagnostic) => p.severity === "error";

function Editor(props: { subject: Subject; line?: number | undefined }) {
  const { line } = props;
  // It is made anew with each picture, and always about the same.
  const [subject] = useState(props.subject);
  const [draft, setDraft] = useState<Draft>(subject.start);
  const [start] = useState(draft);
  const [chosen, setChosen] = useState<Chosen>(line ? { step: line } : null);
  const [check, setCheck] = useState<Check>({ is: "none" });
  const [info, setInfo] = useState<LogicDescription<Steps> | null>(null);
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
      const next = await subject.describe(draft);
      if (isLatest) setInfo(next);
    }, 150);
    return () => {
      isLatest = false;
      clearTimeout(timer);
    };
  }, [subject, draft]);

  // While nothing was changed, the counts are those of the run.
  const time = useStudio((s) => s.frame.time);
  useEffect(() => {
    let isLatest = true;
    if (!isChanged && draft.view === "diagram") {
      subject.branches().then((next) => {
        if (isLatest) setCounts(next);
      });
    }
    return () => {
      isLatest = false;
    };
  }, [subject, time, isChanged, draft.view]);

  const site = subject.site(draft);
  const title = subject.title(draft);
  const problems = info?.problems ?? [];
  const close = () => set({ popup: subject.back ?? null });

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
    const it = await subject.describe(draft);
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

  /** Whether there is nothing in it, or null if something is wrong with it. */
  const validate = async (): Promise<{ isEmpty: boolean } | null> => {
    setCheck({ is: "busy" });
    const it = await subject.describe(draft);
    setInfo(it);
    if (!it || it.problems.some(isError)) {
      setCheck({ is: "bad" });
      return null;
    }
    // Functions without anything in them are no logic.
    const isEmpty =
      draft.view === "diagram"
        ? numbered(draft.steps).length === 0
        : draft.script.trim() === "" ||
          (it.steps !== null &&
            !it.hasComments &&
            numbered(it.steps).length === 0);
    const trial = await subject.tryOut(draft);
    if (!trial) return null;
    setCounts(trial.branches);
    const wrong = trial.problems.filter(isError);
    const ours = wrong.filter(subject.isOurs);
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
    return { isEmpty };
  };

  const apply = async () => {
    const it = await validate();
    if (!it) return;
    subject.keep(draft, it.isEmpty);
    close();
  };

  const go = (p: Diagnostic) => {
    // It is about the name or the inputs.
    if (!p.line) return setChosen(null);
    if (draft.view === "script") code.current?.goTo(p.line);
    else setChosen({ step: p.line });
  };
  const insert = (step: LogicStep) => {
    if (!chosen || !("spot" in chosen)) return;
    const { steps, result } = insertStep(draft.steps, chosen.spot, step);
    setSteps(steps);
    setChosen(result ? { step: result } : null);
  };
  const step =
    chosen && "step" in chosen
      ? numbered(draft.steps)[chosen.step - 1]
      : undefined;
  const builtIn =
    chosen && "builtIn" in chosen ? flowOf(site)[chosen.builtIn] : undefined;
  const { head } = draft;
  const functions = Object.values(site.doc.model.functions ?? {}).map(
    (it): [string, string] => [signature(it), it.notes ?? ""],
  );
  const fields = [...(head?.inputs ?? []), ...(info?.fields ?? [])];
  const headForm = head && (
    <HeadFields
      {...{ head, problems }}
      change={(next) => change({ head: { ...head, ...next } })}
    />
  );

  return (
    <dialog
      ref={dialog}
      className="popup logic"
      aria-label={title}
      onClose={close}
      onCancel={(event) => {
        if (event.target !== dialog.current || !isChanged) return;
        event.preventDefault();
        setCheck({ is: "refused", say: l.unsaved });
      }}
    >
      <header>
        <h2 className="cut">{title}</h2>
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
            {...{ site, chosen, setChosen, counts }}
            steps={draft.steps}
            wrong={problems.filter(isError).map((p) => p.line ?? 0)}
          />
        ) : (
          <div className="script-frame">
            {/* These two lines are not a part of the script. */}
            {head && <code>function {signature(functionLine(head))}</code>}
            <Suspense fallback={<div className="diagram" />}>
              <ScriptView
                ref={code}
                {...{ fields, functions, problems, line }}
                value={draft.script}
                change={(script) => change({ script })}
              />
            </Suspense>
            {head && <code>end</code>}
          </div>
        )}
        <aside className="logic-side">
          {draft.view === "script" ? (
            <>
              {headForm}
              <Words
                {...{ fields, functions }}
                hasExits={
                  subject.hasExits !== false &&
                  !("id" in site && site.kind === "population")
                }
                hasOthers={populationsAt(site).length > 0}
                about={subject.about ?? (head ? f.wordsAbout : l.wordsAbout)}
                insert={(word) => code.current?.insert(word)}
              />
            </>
          ) : step ? (
            <StepDetails
              key={step.n}
              {...{ site }}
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
            <StepPicker {...{ site, insert }} spot={chosen.spot} />
          ) : headForm ? (
            headForm
          ) : builtIn ? (
            <BuiltInDetails {...{ site }} of={builtIn} />
          ) : (
            <>
              <p>{l.intro}</p>
              <p className="mute">
                {subject.about
                  ? text.states.introSteps
                  : allPlaces(site).some((it) => it.takesTime)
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

const functionLine = (head: Head): SharedFunction => ({
  ...head,
  logic: { steps: [] },
});

/** The name of a function, and what it is given. */
function HeadFields(props: {
  head: Head;
  problems: Diagnostic[];
  change: (next: Partial<Head>) => void;
}) {
  const { head, problems, change } = props;
  const wrong = (setting: string) =>
    problems
      .filter((p) => p.setting === setting)
      .map((p) => (
        <p key={p.message} className="error" role="alert">
          {p.message}
        </p>
      ));
  return (
    <>
      <p>{f.about}</p>
      <TextField
        label={f.name}
        value={head.name}
        change={(typed) => {
          change({ name: typed.trim() });
          return null;
        }}
      />
      {wrong("name")}
      <TextField
        label={f.inputs}
        value={head.inputs.join(", ")}
        change={(typed) => {
          const inputs = typed.split(",").map((it) => it.trim());
          change({ inputs: inputs.filter(Boolean) });
          return null;
        }}
      />
      {wrong("inputs")}
      <p className="mute">{f.inputsAbout}</p>
      <TextField
        label={f.notes}
        value={head.notes}
        change={(typed) => {
          change({ notes: typed.trim() });
          return null;
        }}
      />
      <p>
        {f.useIt} <code>{signature(functionLine(head))}</code>
      </p>
    </>
  );
}

/** What a script can say here. */
function Words(props: {
  about: string;
  fields: string[];
  functions: [string, string][];
  hasExits: boolean;
  /** Whether agents can do this, who know others. */
  hasOthers: boolean;
  insert: (word: string) => void;
}) {
  const g = l.wordGroups;
  const all = Object.entries(l.help);
  const isHere = ([word]: [string, string]) =>
    props.hasExits || !word.includes("(exit)");
  const groups: [string, [string, string][]][] = [
    [g.order, props.fields.map((field) => [field, ""])],
    [g.functions, props.functions],
    [g.act, all.slice(0, 5).filter(isHere)],
    [g.ask, all.slice(5, 9).filter(isHere)],
    ...(props.hasOthers
      ? ([[g.others, Object.entries(l.helpAgents)]] as typeof groups)
      : []),
    [g.numbers, all.slice(9)],
  ];
  return (
    <>
      <p>{props.about}</p>
      {groups.map(([name, words]) =>
        words.length === 0 ? null : (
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
        ),
      )}
    </>
  );
}
