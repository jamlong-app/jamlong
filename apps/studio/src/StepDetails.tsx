import {
  type Doc,
  linksAt,
  messagesIn,
  parseCount,
  titleOf,
} from "@jamlong/document";
import type {
  Goal,
  LogicStep,
  Receiver,
  SharedFunction,
} from "@jamlong/schema-types";
import { useState } from "react";
import { ChoiceField, TextField } from "./DetailsPanel";
import { hasStop, toggleStop } from "./follow";
import { settingsOf } from "./LogicDiagram";
import {
  type Fixed,
  fromFormula,
  fromText,
  functionsIn,
  isGrid,
  isNamed,
  isText,
  type Numbered,
  namesFor,
  populationsAt,
  readCall,
  readChance,
  readSet,
  readTest,
  type Sign,
  type Site,
  sayMoment,
  signs,
  startTest,
  toFormula,
  toText,
  type Value,
  valuesAt,
  valuesFor,
  type Way,
  writeCall,
  writeSet,
  writeTest,
} from "./logic";
import { fullId } from "./scope";
import { useStudio } from "./store";
import { text } from "./strings";

const l = text.logic;
const FORMULA = "formula";
const CHANCE = "chance";
const HELPER = "helper";
const CALL = "call";

/** A value or a formula. Times can have a unit. */
export const FormulaField = (props: {
  label: string;
  value: string;
  change: (formula: string) => void;
}) => (
  <TextField
    label={props.label}
    value={fromFormula(props.value)}
    change={(typed) => {
      props.change(toFormula(typed));
      return null;
    }}
  />
);

/** What a step is about, why it is there, and the settings of the object. */
export function BuiltInDetails({ site, of }: { site: Site; of: Fixed }) {
  const { doc } = site;
  const settings = "id" in site ? doc.model.blocks[site.id]?.settings : null;
  const facts = settings ? settingsOf(of, settings, doc) : [];
  return (
    <>
      <h3>{of.name}</h3>
      <p>{facts.length > 0 ? l.builtIn : l.builtInFixed}</p>
      <dl className="step-facts">
        {facts.map(({ name, value }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** The settings of one step. */
export function StepDetails(props: {
  site: Site;
  of: Numbered;
  change: (step: LogicStep) => void;
  move: (by: -1 | 1) => void;
  remove: () => void;
}) {
  const { site, of, change, move, remove } = props;
  const { step, hook, n, index, list } = of;
  const { stops } = useStudio();
  const stop = "id" in site && {
    ...{ element: fullId(site.id), kinds: [], step: n },
  };
  const values = valuesAt(site, hook);
  const { doc } = site;
  return (
    <>
      <h3>{l.kinds[step.do]}</h3>
      <p className="mute">
        {l.atStep(n)}. {sayMoment(site, hook)}.
      </p>
      <Fields {...{ doc, site, step, values, change }} />
      {stop && (
        <label className="check">
          <input
            type="checkbox"
            checked={hasStop(stops, stop)}
            onChange={() => toggleStop(stop)}
          />
          {text.follow.stopHere}
        </label>
      )}
      <div className="step-buttons">
        <button
          type="button"
          className="button soft"
          disabled={index === 0}
          onClick={() => move(-1)}
        >
          {l.up}
        </button>
        <button
          type="button"
          className="button soft"
          disabled={index === list.length - 1}
          onClick={() => move(1)}
        >
          {l.down}
        </button>
        <button type="button" className="button soft" onClick={remove}>
          {l.remove}
        </button>
      </div>
    </>
  );
}

interface FieldsProps<S> {
  doc: Doc;
  site: Site;
  step: S;
  values: Value[];
  change: (step: LogicStep) => void;
}
type Of<K extends LogicStep["do"]> = Extract<LogicStep, { do: K }>;

function Fields({ step, ...rest }: FieldsProps<LogicStep>) {
  const { doc, site, change } = rest;
  const populations = populationsAt(site);
  const name = (value: string, set: (name: string) => void) => (
    <TextField
      label={l.label}
      value={value}
      change={(typed) => {
        set(typed);
        return null;
      }}
    />
  );
  const pool = (
    value: string | null | undefined,
    set: (id: string) => void,
  ) => {
    const pools = Object.entries(doc.model.blocks).filter(
      ([, block]) => block.settings.kind === "resourcePool",
    );
    if (pools.length === 0) return <p>{l.needPool}</p>;
    const options = pools.map(([id, it]): [string, string] => [id, it.name]);
    const isThere = pools.some(([id]) => id === value);
    return (
      <ChoiceField
        label={l.pool}
        value={isThere ? (value ?? "") : ""}
        options={isThere ? options : [["", l.noPool], ...options]}
        change={set}
      />
    );
  };
  switch (step.do) {
    case "if":
      return <IfFields {...rest} step={step} />;
    case "set":
      return <SetFields {...rest} step={step} />;
    case "send":
      return <SendFields {...rest} step={step} />;
    case "count":
      return name(step.name, (it) => change({ ...step, name: it }));
    case "record":
      return (
        <>
          {name(step.name, (it) => change({ ...step, name: it }))}
          <ValueFields
            {...{ doc, value: step.value, values: rest.values }}
            change={(value) => change({ ...step, value })}
          />
        </>
      );
    case "give":
      return (
        <ValueFields
          {...{ doc, value: step.value, values: rest.values }}
          change={(value) => change({ ...step, value })}
        />
      );
    case "call":
      return (
        <CallFields
          {...{ doc, name: step.function, values: step.values ?? [] }}
          all={Object.values(doc.model.functions ?? {})}
          change={(name, values) => change({ ...step, function: name, values })}
        />
      );
    case "message": {
      const known = messagesIn(doc.model);
      const all = known.includes(step.text) ? known : [step.text, ...known];
      const { to = "itself", ...plain } = step;
      return (
        <>
          <ChoiceField
            label={l.message}
            value={step.text}
            options={all.map((it) => [it, it || l.noMessage])}
            change={(it) => change({ ...step, text: it })}
          />
          {(populations.length > 0 || to !== "itself") && (
            <ChoiceField
              label={l.receiver}
              value={to}
              options={Object.entries(l.receivers)}
              change={(it) =>
                change(
                  it === "itself" ? plain : { ...plain, to: it as Receiver },
                )
              }
            />
          )}
        </>
      );
    }
    case "move":
      return (
        <>
          <ChoiceField
            label={l.goal}
            value={step.to}
            options={Object.entries(l.goals)}
            change={(it) => {
              const isFar = it === "near" && !isGrid(populations);
              change({
                ...{ do: "move", to: it as Goal },
                ...(isFar && { within: step.within ?? "5" }),
              });
            }}
          />
          {step.to === "near" && step.within != null && (
            <FormulaField
              label={l.within}
              value={step.within}
              change={(within) => change({ ...step, within })}
            />
          )}
        </>
      );
    case "create":
    case "remove":
      return <p>{l.about[step.do]}.</p>;
    case "print":
      return <PrintFields {...rest} step={step} />;
    case "wait":
      return (
        <FormulaField
          label={l.time}
          value={step.time}
          change={(time) => change({ ...step, time })}
        />
      );
    case "seize":
      return (
        <>
          {pool(step.pool, (id) => change({ ...step, pool: id }))}
          <TextField
            label={l.howMany}
            value={`${step.count ?? 1}`}
            change={(typed) => {
              const count = parseCount(typed, 1);
              if (count === null) return text.details.wrongCount(1);
              change({ ...step, count });
              return null;
            }}
          />
        </>
      );
    case "release":
      return pool(step.pool, (id) => change({ ...step, pool: id }));
  }
}

function IfFields({ doc, step, values, change }: FieldsProps<Of<"if">>) {
  return (
    <TestFields
      {...{ doc, values }}
      test={step.test}
      change={(test) => change({ ...step, test })}
    />
  );
}

/** A condition: what it asks about, and what for. */
export function TestFields(props: {
  doc: Doc;
  test: string;
  values: Value[];
  /** Absent if it has to be the same each time that it is asked. */
  noChance?: boolean;
  change: (test: string) => void;
}) {
  const { doc, values, noChance, change: set } = props;
  const read = readTest(props.test, values);
  // Whoever chose to type a formula can go on, even if it would fit in fields.
  const [asFormula, setAsFormula] = useState(read.on === "formula");
  const test = asFormula ? ({ on: "formula" } as const) : read;
  const on = test.on === "value" ? test.value.formula : test.on;
  const options: [string, string][] = [
    ...values.map((it): [string, string] => [it.formula, it.label]),
    ...(noChance ? [] : [[CHANCE, l.fields.chance] as [string, string]]),
    [FORMULA, l.fields.formula],
  ];
  return (
    <>
      <ChoiceField
        label={l.ask}
        value={on}
        options={options}
        change={(next) => {
          setAsFormula(next === FORMULA);
          if (next === CHANCE) set(writeTest({ on: "chance", percent: 50 }));
          const value = values.find((it) => it.formula === next);
          if (value) set(startTest(value, doc));
        }}
      />
      {test.on === "formula" && (
        <FormulaField label={l.formula} value={props.test} change={set} />
      )}
      {test.on === "chance" && (
        <TextField
          label={l.chance}
          value={`${test.percent}%`}
          change={(typed) => {
            const percent = readChance(typed);
            if (percent === null) return text.details.wrongPercent;
            set(writeTest({ on: "chance", percent }));
            return null;
          }}
        />
      )}
      {test.on === "value" && test.value.is === "yesNo" && (
        <ChoiceField
          label={l.is}
          value={test.to}
          options={[
            ["yes", l.yes],
            ["no", l.no],
          ]}
          change={(to) => set(writeTest({ ...test, to }))}
        />
      )}
      {test.on === "value" && test.value.is !== "yesNo" && (
        <>
          <ChoiceField
            label={l.is}
            value={test.sign}
            options={signs
              .filter((it) => !isNamed(test.value) || /[=~]=/.test(it))
              .map((it) => [it, l.signs[it]])}
            change={(sign) => set(writeTest({ ...test, sign: sign as Sign }))}
          />
          {isNamed(test.value) ? (
            <ChoiceField
              label={l.than}
              value={fromText(test.to)}
              options={nameOptions(test.value, doc, fromText(test.to))}
              change={(to) => set(writeTest({ ...test, to: toText(to) }))}
            />
          ) : (
            <FormulaField
              label={l.than}
              value={test.to}
              change={(to) => set(writeTest({ ...test, to }))}
            />
          )}
        </>
      )}
    </>
  );
}

const nameOptions = (
  value: Value,
  doc: Doc,
  now: string,
): [string, string][] => {
  const names = namesFor(value, doc);
  const all = names.includes(now) ? names : [now, ...names];
  return all.map((name) => [name, name || text.details.nobody]);
};

/** A function of the model, and a value for each of its inputs. */
function CallFields(props: {
  doc: Doc;
  all: SharedFunction[];
  name: string;
  values: string[];
  change: (name: string, values: string[]) => void;
}) {
  const { doc, all, name, values, change } = props;
  if (all.length === 0) return <p>{text.functions.need}</p>;
  const now = all.find((it) => it.name === name);
  const options = all.map((it): [string, string] => [it.name, it.name]);
  return (
    <>
      <ChoiceField
        label={text.functions.one}
        value={now ? name : ""}
        options={now ? options : [["", l.noPool], ...options]}
        change={(next) => change(next, valuesFor(doc, next, []))}
      />
      {now?.notes && <p className="mute">{now.notes}</p>}
      {now?.inputs?.map((input, i) => (
        <FormulaField
          key={input}
          label={input}
          value={values[i] ?? ""}
          change={(value) => {
            const next = valuesFor(doc, name, values);
            next[i] = value;
            change(name, next);
          }}
        />
      ))}
    </>
  );
}

/** One of the values that there are, or a formula. */
function ValueFields(props: {
  doc: Doc;
  value: string;
  values: Value[];
  change: (value: string) => void;
}) {
  const { doc, value, change } = props;
  const values = props.values.filter((it) =>
    ["number", "time"].includes(it.is),
  );
  const isKnown = values.some((it) => it.formula === value);
  const functions = functionsIn(doc);
  const call = readCall(value, doc);
  const [asFormula, setAsFormula] = useState(!isKnown && !call);
  return (
    <>
      <ChoiceField
        label={l.value}
        value={asFormula ? FORMULA : call ? CALL : value}
        options={[
          ...values.map((it): [string, string] => [it.formula, it.label]),
          ...(functions.length > 0 || call
            ? [[CALL, text.functions.result] as [string, string]]
            : []),
          [FORMULA, l.fields.formula],
        ]}
        change={(next) => {
          setAsFormula(next === FORMULA);
          const name = functions[0]?.name ?? "";
          if (next === CALL) change(writeCall(name, valuesFor(doc, name, [])));
          else if (next !== FORMULA) change(next);
        }}
      />
      {asFormula ? (
        <FormulaField label={l.formula} value={value} change={change} />
      ) : (
        call && <ResultFields {...{ doc, call, change }} />
      )}
    </>
  );
}

/** What a function gives back, as a formula. */
const ResultFields = (props: {
  doc: Doc;
  call: { function: string; values: string[] };
  change: (formula: string) => void;
}) => (
  <CallFields
    doc={props.doc}
    all={functionsIn(props.doc).map(({ it }) => it)}
    name={props.call.function}
    values={props.call.values}
    change={(name, values) => props.change(writeCall(name, values))}
  />
);

function SetFields({ doc, step, values, change }: FieldsProps<Of<"set">>) {
  const set = (what: string, to: string) => change({ ...step, what, to });
  const value = values.find((it) => it.formula === step.what);
  const { way, by } = readSet(step.what, step.to);
  const isPlain = step.to === "true" || step.to === "false";
  const functions = functionsIn(doc);
  const call = way === "=" ? readCall(by, doc) : null;
  return (
    <>
      <ChoiceField
        label={l.what}
        value={value ? value.formula : HELPER}
        options={[
          ...values
            .filter((it) => !it.readOnly)
            .map((it): [string, string] => [it.formula, it.label]),
          [HELPER, l.fields.helper],
        ]}
        change={(next) => {
          const it = values.find((v) => v.formula === next);
          if (!it) set("my_value", "1");
          else if (it.is === "yesNo") set(next, "true");
          else if (it.is === "time") set(next, "minutes(1)");
          else set(next, "1");
        }}
      />
      {!value && (
        <TextField
          label={l.helperName}
          value={step.what}
          change={(typed) => {
            set(typed.trim(), step.to);
            return null;
          }}
        />
      )}
      {value?.is === "yesNo" && isPlain ? (
        <ChoiceField
          label={l.value}
          value={step.to}
          options={[
            ["true", l.yes],
            ["false", l.no],
          ]}
          change={(to) => set(step.what, to)}
        />
      ) : value?.is === "yesNo" ? (
        <FormulaField
          label={l.value}
          value={step.to}
          change={(to) => set(step.what, to)}
        />
      ) : (
        <>
          <ChoiceField
            label={l.how}
            value={call ? CALL : way}
            options={[
              ...Object.entries(l.ways),
              ...(functions.length > 0 || call
                ? [[CALL, text.functions.result] as [string, string]]
                : []),
            ]}
            change={(next) => {
              const name = functions[0]?.name ?? "";
              const plain = call ? "1" : by;
              set(
                step.what,
                next === CALL
                  ? writeCall(name, valuesFor(doc, name, []))
                  : writeSet(step.what, next as Way, plain),
              );
            }}
          />
          {call ? (
            <ResultFields
              {...{ doc, call }}
              change={(to) => set(step.what, to)}
            />
          ) : (
            <FormulaField
              label={l.value}
              value={by}
              change={(next) => set(step.what, writeSet(step.what, way, next))}
            />
          )}
        </>
      )}
    </>
  );
}

function PrintFields({ doc, step, values, change }: FieldsProps<Of<"print">>) {
  const set = (value: string) => change({ ...step, value });
  const kind = isText(step.value) ? "text" : "value";
  return (
    <>
      <ChoiceField
        label={l.writes}
        value={kind}
        options={[
          ["text", l.writesText],
          ["value", l.value],
        ]}
        change={(next) =>
          set(next === "text" ? toText(l.newText) : "order.age")
        }
      />
      {kind === "text" ? (
        <TextField
          label={l.writesText}
          value={fromText(step.value)}
          change={(typed) => {
            set(toText(typed));
            return null;
          }}
        />
      ) : (
        <ValueFields {...{ doc, value: step.value, values }} change={set} />
      )}
    </>
  );
}

function SendFields({ doc, site, step, change }: FieldsProps<Of<"send">>) {
  const set = (to: string) => change({ ...step, to });
  const links = "id" in site ? linksAt(doc, site.id, "exit") : [];
  const exits = links.map((link, i): [string, string] => [
    `${i + 1}`,
    l.exitTo(i + 1, titleOf(doc, doc.model.connections[link]?.to ?? "")),
  ]);
  const options: [string, string][] = [
    ['"shortest"', l.shortest],
    ['"nearest"', l.nearest],
    ...exits,
  ];
  const isKnown = options.some(([key]) => key === step.to);
  const [asFormula, setAsFormula] = useState(!isKnown);
  return (
    <>
      <ChoiceField
        label={l.toExit}
        value={asFormula ? FORMULA : step.to}
        options={[...options, [FORMULA, l.fields.formula]]}
        change={(next) => {
          setAsFormula(next === FORMULA);
          set(next === FORMULA ? "1" : next);
        }}
      />
      {asFormula && (
        <FormulaField label={l.formula} value={step.to} change={set} />
      )}
    </>
  );
}
