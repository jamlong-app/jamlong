import { type Doc, linksAt, parseCount, titleOf } from "@jamlong/document";
import type { BuiltIn, LogicStep } from "@jamlong/schema-types";
import { useState } from "react";
import { ChoiceField, TextField } from "./DetailsPanel";
import { hasStop, toggleStop } from "./follow";
import { settingsOf } from "./LogicDiagram";
import {
  fromFormula,
  fromText,
  isText,
  type Numbered,
  readChance,
  readSet,
  readTest,
  type Sign,
  signs,
  startTest,
  toFormula,
  toText,
  type Value,
  valuesAt,
  type Way,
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

/** A value or a formula. Times can have a unit. */
const FormulaField = (props: {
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
export function BuiltInDetails(props: { doc: Doc; id: string; of: BuiltIn }) {
  const { doc, id, of } = props;
  const settings = doc.model.blocks[id]?.settings;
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
  doc: Doc;
  id: string;
  of: Numbered;
  change: (step: LogicStep) => void;
  move: (by: -1 | 1) => void;
  remove: () => void;
}) {
  const { doc, id, of, change, move, remove } = props;
  const { step, hook, n, index, list } = of;
  const { stops } = useStudio();
  const stop = { element: fullId(id), kinds: [], step: n };
  const values = valuesAt(doc, id, hook);
  return (
    <>
      <h3>{l.kinds[step.do]}</h3>
      <p className="mute">
        {l.atStep(n)}. {l.when[hook]}.
      </p>
      <Fields {...{ doc, id, step, values, change }} />
      <label className="check">
        <input
          type="checkbox"
          checked={hasStop(stops, stop)}
          onChange={() => toggleStop(stop)}
        />
        {text.follow.stopHere}
      </label>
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
  id: string;
  step: S;
  values: Value[];
  change: (step: LogicStep) => void;
}
type Of<K extends LogicStep["do"]> = Extract<LogicStep, { do: K }>;

function Fields({ step, ...rest }: FieldsProps<LogicStep>) {
  const { doc, change } = rest;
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
      return <TestFields {...rest} step={step} />;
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
            value={step.value}
            values={rest.values}
            change={(value) => change({ ...step, value })}
          />
        </>
      );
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

function TestFields({ doc, step, values, change }: FieldsProps<Of<"if">>) {
  const set = (test: string) => change({ ...step, test });
  const read = readTest(step.test, values);
  // Whoever chose to type a formula can go on, even if it would fit in fields.
  const [asFormula, setAsFormula] = useState(read.on === "formula");
  const test = asFormula ? ({ on: "formula" } as const) : read;
  const on = test.on === "value" ? test.value.formula : test.on;
  const options: [string, string][] = [
    ...values.map((it): [string, string] => [it.formula, it.label]),
    [CHANCE, l.fields.chance],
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
        <FormulaField label={l.formula} value={step.test} change={set} />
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
              .filter((it) => test.value.is !== "type" || /[=~]=/.test(it))
              .map((it) => [it, l.signs[it]])}
            change={(sign) => set(writeTest({ ...test, sign: sign as Sign }))}
          />
          {test.value.is === "type" ? (
            <ChoiceField
              label={l.than}
              value={fromText(test.to)}
              options={typeOptions(doc, fromText(test.to))}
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

const typeOptions = (doc: Doc, now: string): [string, string][] => {
  const names = Object.values(doc.model.entityTypes ?? {}).map((t) => t.name);
  const all = names.includes(now) ? names : [now, ...names];
  return all.map((name) => [name, name || text.details.nobody]);
};

/** One of the values that there are, or a formula. */
function ValueFields(props: {
  value: string;
  values: Value[];
  change: (value: string) => void;
}) {
  const { value, change } = props;
  const values = props.values.filter((it) =>
    ["number", "time"].includes(it.is),
  );
  const isKnown = values.some((it) => it.formula === value);
  const [asFormula, setAsFormula] = useState(!isKnown);
  return (
    <>
      <ChoiceField
        label={l.value}
        value={asFormula ? FORMULA : value}
        options={[
          ...values.map((it): [string, string] => [it.formula, it.label]),
          [FORMULA, l.fields.formula],
        ]}
        change={(next) => {
          setAsFormula(next === FORMULA);
          if (next !== FORMULA) change(next);
        }}
      />
      {asFormula && (
        <FormulaField label={l.formula} value={value} change={change} />
      )}
    </>
  );
}

function SetFields({ step, values, change }: FieldsProps<Of<"set">>) {
  const set = (what: string, to: string) => change({ ...step, what, to });
  const value = values.find((it) => it.formula === step.what);
  const { way, by } = readSet(step.what, step.to);
  const isPlain = step.to === "true" || step.to === "false";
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
            value={way}
            options={Object.entries(l.ways)}
            change={(next) =>
              set(step.what, writeSet(step.what, next as Way, by))
            }
          />
          <FormulaField
            label={l.value}
            value={by}
            change={(next) => set(step.what, writeSet(step.what, way, next))}
          />
        </>
      )}
    </>
  );
}

function PrintFields({ step, values, change }: FieldsProps<Of<"print">>) {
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
        <ValueFields value={step.value} values={values} change={set} />
      )}
    </>
  );
}

function SendFields({ doc, id, step, change }: FieldsProps<Of<"send">>) {
  const set = (to: string) => change({ ...step, to });
  const exits = linksAt(doc, id, "exit").map((link, i): [string, string] => [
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
