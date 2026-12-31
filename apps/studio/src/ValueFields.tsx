// Values that can vary, such as `lognormal(5 min, 2 min)`. The field holds the
// function that the simulation uses, and that text is all that is stored. The
// fields below it only read and rewrite the text. What it means, and what is
// wrong with it, the engine says.

import {
  attributeKeys,
  averageOf,
  baseValue,
  dimensionOf,
  examples,
  fromOrder,
  hasFormula,
  kindOf,
  logicField,
  parseQuantity,
  partsOf,
  round,
  showNumber,
  showQuantity,
  standardUnits,
  type VaryingKind,
  written,
} from "@jamlong/document";
import type {
  ValueDescription,
  ValueQuestion,
  ValueSpread,
} from "@jamlong/engine-host";
import type {
  Dimension,
  Kind as Holds,
  ModelDocument,
} from "@jamlong/schema-types";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChoiceField, SettingRow } from "./DetailsPanel";
import { pickTable } from "./files";
import { endStep, engine, set } from "./store";
import { text } from "./strings";

const t = text.varying;

/** What the engine needs to know, apart from the text. */
interface Use {
  model: ModelDocument;
  dimension: Dimension;
  whole: boolean;
  asksOrder: boolean;
}

/* What the engine says */

const known = new Map<string, Promise<ValueDescription | null>>();

const versions = new WeakMap<object, number>();
let count = 0;
/** Another text after anything changed that a formula can name. */
function wordsKey(model: ModelDocument): string {
  const { attributes, parameters, variables, tables, functions } = model;
  const all = [attributes, parameters, variables, tables, functions];
  return all
    .map((it) => {
      if (!it) return 0;
      // Nothing in the model is ever changed in place.
      const old = versions.get(it) ?? ++count;
      versions.set(it, old);
      return old;
    })
    .join();
}

/** The same question is asked once. */
function ask(typed: string, { model, ...of }: Use) {
  const question: ValueQuestion = { ...of, text: typed };
  const key = `${JSON.stringify(question)} ${wordsKey(model)}`;
  const old = known.get(key);
  if (old) return old;
  if (known.size > 500) known.clear();
  const answer = engine.describeValue(model, question);
  known.set(key, answer);
  // It may only have been busy, or not there yet.
  answer.then((it) => it ?? known.delete(key));
  return answer;
}

/** How a text varies. Null until the engine has said so. */
function useSpread(typed: string, use: Use): ValueSpread | null {
  const [spread, setSpread] = useState<ValueSpread | null>(null);
  const { model, dimension, whole, asksOrder } = use;
  const words = wordsKey(model);
  useEffect(() => {
    let isOld = false;
    ask(typed, { model, dimension, whole, asksOrder }).then((it) => {
      if (!isOld) setSpread(it?.spread ?? null);
    });
    return () => {
      isOld = true;
    };
  }, [typed, words, dimension, whole, asksOrder]);
  return spread;
}

/** A plain value as it is written, or null if the engine has to look at it. */
function plain(typed: string, { dimension, whole }: Use): string | null {
  const it = parseQuantity(typed, dimension);
  if (!it || (whole && !(it.value >= 1 && it.value % 1 === 0))) return null;
  return it.value < 1e5 ? showQuantity(it) : null;
}

/* Numbers for people */

function say(value: number, dimension: Dimension, digits = 3): string {
  const short = (it: number) =>
    showNumber(it, it >= 100 && digits === 3 ? 4 : digits);
  if (dimension !== "time") {
    return `${short(value)} ${standardUnits[dimension]}`.trim();
  }
  if (value < 59.97) return `${short(value)} s`;
  if (value < 5400) return `${short(value / 60)} min`;
  return `${short(value / 3600)} h`;
}

/* The picture */

/** A filled curve, or a bar for each value. And where the average is. */
function draw(it: ValueSpread, width: number, height: number) {
  const { points, end, isSmooth, average } = it;
  const last = points.at(-1)?.[0] || 1;
  const x = (value: number) =>
    round(
      Number(
        (
          (isSmooth ? value / end : 0.05 + (value / last) * 0.9) * width
        ).toFixed(1),
      ),
    );
  const y = (share: number) => Number((share * (height - 2)).toFixed(1));
  if (isSmooth) {
    const line = points.map(([at, share]) => `L${x(at)} ${height - y(share)}`);
    const [from, to] = [points[0]?.[0] ?? 0, last];
    const path = `M${x(from)} ${height}${line.join("")}L${x(to)} ${height}z`;
    return { path, average: x(average) };
  }
  const bar = Math.max(2, Math.min(9, (width / points.length) * 0.6));
  const path = points.map(([at, share]) => {
    const left = Math.max(0, Math.min(width - bar, x(at) - bar / 2));
    const tall = Math.max(1, y(share));
    return `M${left.toFixed(1)} ${height}v${-tall}h${bar.toFixed(1)}v${tall}z`;
  });
  return { path: path.join(""), average: x(average) };
}

const always = "M46.5 30V2h3v28z";
const drawings: Partial<Record<Kind, string>> = {
  constant: always,
  // A table, and orders of several sizes.
  table:
    "M2 3H94V28H2zM4 11H31V17H4zM34 11H62V17H34zM65 11H92V17H65zM4 20H31V26H4zM34 20H62V26H34zM65 20H92V26H65z",
  order: "M8 20h10v10H8zM34 13h17v17H34zM64 4h26v26H64z",
};

function Curve(props: { spread: ValueSpread | null; path?: string }) {
  const { spread } = props;
  const path = props.path ?? (spread ? draw(spread, 96, 30).path : always);
  return <path d={path} fill="currentColor" fillRule="evenodd" />;
}

function SpreadTip(props: { spread: ValueSpread; dimension: Dimension }) {
  const { spread, dimension } = props;
  const { path, average } = draw(spread, 216, 44);
  const { isEstimate, below, isRedrawn } = spread;
  const steps = !spread.isSmooth;
  const digits = isEstimate ? 2 : 3;
  const share = `${Math.round(below * 1000) / 10}%`;
  return (
    <div className="likely" role="tooltip">
      <svg
        role="img"
        aria-label={t.picture}
        width="216"
        height="44"
        viewBox="0 0 216 44"
      >
        <path d={path} fill="var(--in)" />
        <path
          d={`M${average} 0V44`}
          stroke="var(--ink)"
          strokeDasharray="2 2"
        />
      </svg>
      <div>{t.average(say(spread.average, dimension, digits), isEstimate)}</div>
      <div className="ends mute">
        <span>{t.half(say(spread.half, dimension, digits), steps)}</span>
        <span>{t.most(say(spread.most, dimension, digits), steps)}</span>
      </div>
      {below > 0.005 && <p className="warn">{t.below(share, isRedrawn)}</p>}
    </div>
  );
}

/* Fields */

interface AskedProps {
  value: string;
  use: Use;
  /** The whole function with this in its place. */
  whole: (typed: string) => string;
  change: (text: string | null) => void;
  setWrong: (wrong: string | null) => void;
  id?: string | undefined;
  label?: string | undefined;
  /** What an empty field means, if it can be empty. */
  blank?: string | undefined;
  tip?: { onFocus: () => void; onBlur: () => void } | undefined;
  className?: string;
  title?: string | undefined;
}

/** What is typed is taken over as soon as the engine finds it right. */
function AskedInput(props: AskedProps) {
  const { value, use, whole, change, setWrong, id, label, blank, tip } = props;
  const { className = "field", title } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const [isWrong, setIsWrong] = useState(false);
  const latest = useRef<string | null>(null);
  const isIn = useRef(false);
  const tell = (wrong: string | null) => {
    setIsWrong(wrong !== null);
    setWrong(wrong);
  };
  const type = async (typed: string) => {
    setDraft(typed);
    latest.current = typed;
    if (!typed.trim()) {
      if (blank !== undefined) change(null);
      const example = use.whole ? t.exampleCount : examples[use.dimension];
      return tell(blank === undefined ? t.empty(example) : null);
    }
    const next = whole(typed.trim());
    const simple = plain(next, use);
    if (simple) {
      change(simple);
      return tell(null);
    }
    const answer = await ask(next, use);
    // Something else was typed since.
    if (latest.current !== typed) return;
    if (!answer?.problem) change(next);
    // Who has left the field sees the value that was kept.
    if (isIn.current) tell(answer?.problem ?? null);
  };
  return (
    <input
      id={id}
      className={className}
      title={title}
      autoComplete="off"
      spellCheck={false}
      aria-label={label}
      aria-invalid={isWrong}
      placeholder={blank}
      value={draft ?? value}
      onFocus={() => {
        isIn.current = true;
        tip?.onFocus();
      }}
      onChange={(event) => type(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.stopPropagation();
        event.currentTarget.blur();
      }}
      onBlur={() => {
        setDraft(null);
        isIn.current = false;
        tell(null);
        tip?.onBlur();
        if (!tip) endStep();
      }}
    />
  );
}

/** A value in a table, where nothing shows how it varies. */
export function ValueCell(props: {
  label: string;
  value: string;
  model: ModelDocument;
  dimension: Dimension;
  whole?: boolean;
  asksOrder?: boolean;
  blank?: string | undefined;
  help?: string;
  change: (value: string | null) => void;
}) {
  const { label, value, blank, help, change, ...use } = props;
  const [wrong, setWrong] = useState<string | null>(null);
  return (
    <AskedInput
      {...{ label, value, blank, change, setWrong }}
      className="cell"
      title={wrong ?? help ?? value}
      use={{ whole: false, asksOrder: false, ...use }}
      whole={(typed) => typed}
    />
  );
}

/** A number with a comma, as many people write it, would be two values. */
const clean = (typed: string) => typed.replace(/(\d),(\d)/g, "$1.$2");

function PartField(props: {
  label: string;
  help: string;
  value: string;
  use: Use;
  whole: (typed: string) => string;
  change: (text: string) => void;
}) {
  const { label, help, change, ...rest } = props;
  const [wrong, setWrong] = useState<string | null>(null);
  return (
    <SettingRow {...{ label, help, wrong }}>
      {(id, tip) => (
        <AskedInput
          {...{ ...rest, id, tip, setWrong }}
          change={(text) => text && change(text)}
        />
      )}
    </SettingRow>
  );
}

/* Ways to vary */

type Kind = VaryingKind | "order" | "table";
type Part = keyof typeof t.parts;

const kindsOf = (typed: string): Kind =>
  fromOrder(typed) ? "order" : kindOf(typed);

const partsFor = (kind: Kind, dimension: Dimension): Part[] => {
  const isTime = dimension === "time";
  const [low, high]: Part[] = isTime
    ? ["shortest", "longest"]
    : ["lowest", "highest"];
  const all: Partial<Record<Kind, (Part | undefined)[]>> = {
    exponential: ["average"],
    uniform: [low, high],
    triangular: [low, "usual", high],
    normal: ["average", "spread"],
    lognormal: ["average", "spread"],
    gamma: ["average", "spread"],
    erlang: ["average", "steps"],
    weibull: ["average", "ageing"],
    whole: ["fewest", "largest"],
    poisson: ["average"],
  };
  return (all[kind] ?? []).filter((it) => it !== undefined);
};

function groupsFor({ dimension, whole }: Use, hasOrder: boolean) {
  const order: Kind[] = hasOrder ? ["order"] : [];
  if (whole) {
    const all: Kind[] = ["constant", "whole", "poisson", "values", "table"];
    return [["", all]] as [string, Kind[]][];
  }
  const often: Kind[] = [
    ...(["constant", "exponential", "uniform", "triangular"] as const),
    ...(["normal", "lognormal", "values", "table"] as const),
    ...order,
  ];
  const groups: [string, Kind[]][] = [
    [t.often, often],
    [t.special, ["erlang", "gamma", "weibull"]],
  ];
  if (dimension === "number") groups.push([t.numbers, ["whole", "poisson"]]);
  return groups;
}

/** Of each kind, for its picture. */
const samples: Partial<Record<Kind, string>> = {
  exponential: "exponential(4)",
  uniform: "uniform(2, 7)",
  triangular: "triangular(2, 3.4, 7)",
  normal: "normal(4, 1.1)",
  lognormal: "lognormal(4, 2.6)",
  values: "values(2, 3, 3.5, 5, 6, 2)",
  erlang: "erlang(4, 3)",
  gamma: "gamma(4, 2.8)",
  weibull: "weibull(4, 3)",
  whole: "math.random(1, 5)",
  poisson: "poisson(4)",
};

/** The function for a kind that was just chosen. The average stays the same. */
function startWith(
  kind: Kind,
  old: string,
  spread: ValueSpread | null,
  { model, dimension, whole }: Use,
): string {
  const now = averageOf(old);
  const usual = dimension === "time" ? 300 : 1;
  const average = spread?.average ?? (now && baseValue(now)) ?? usual;
  const isCount = whole || kind === "whole";
  const amount = (value: number) =>
    isCount
      ? `${Math.max(0, Math.round(value))}`
      : say(value, dimension).replace(/^(\S+) $/, "$1");
  // What people typed stays as they typed it.
  const one =
    now && Math.abs(baseValue(now) / average - 1) < 0.001 && !isCount
      ? showQuantity(now)
      : isCount
        ? `${round(Math.round(average * 10) / 10)}`
        : amount(average);
  switch (kind) {
    case "constant":
      return whole ? amount(Math.max(1, average)) : one;
    case "uniform":
      return written(kind, [amount(average / 2), amount(average * 1.5)]);
    case "triangular":
      return written(kind, [amount(average / 2), one, amount(average * 1.5)]);
    case "normal":
      return written(kind, [one, amount(average / 5)]);
    case "lognormal":
    case "gamma":
      return written(kind, [one, amount(average / 2)]);
    case "erlang":
      return written(kind, [one, "3"]);
    case "weibull":
      return written(kind, [one, "2"]);
    case "whole": {
      const low = amount(Math.min(1, average));
      return written(kind, [low, amount(Math.max(2, 2 * average - 1))]);
    }
    case "values":
      return written(
        kind,
        whole
          ? ["1", "50", "2", "30", "5", "20"]
          : [
              ...[amount(average / 2), "30", one, "50"],
              ...[amount(average * 1.75), "20"],
            ],
      );
    case "order": {
      const [id, it] =
        Object.entries(model.attributes ?? {}).find(([, it]) =>
          hasFormula(it),
        ) ?? [];
      const name = logicField(attributeKeys(model)[id ?? ""] ?? "");
      return followed(name, it?.measures, dimension, one);
    }
    case "exponential":
    case "poisson":
      return written(kind, [one]);
    default:
      return old;
  }
}

/** A number of something needs a time for each. */
const followed = (
  name: string,
  measures: Holds | undefined,
  dimension: Dimension,
  each: string,
) => (measures === dimension ? name : `${name} * ${each}`);

/** The value itself, how it varies, and what that needs. */
export function ValueSetting(props: {
  label: string;
  help: string;
  field: string;
  dimension: Dimension;
  /** Whether it is a number of orders. */
  whole?: boolean;
  /** What it means without a value, if it can be empty. */
  empty?: string | undefined;
  /** Whether it can follow from an attribute of the order. */
  asksOrder: boolean;
  value: string | null;
  usual: string | null;
  model: ModelDocument;
  change: (value: string | null) => void;
}) {
  const { label, help, field, dimension, empty, usual, model, change } = props;
  const { whole = false, asksOrder, value } = props;
  const use: Use = { model, dimension, whole, asksOrder };
  const now = value ?? `0 ${standardUnits[dimension]}`.trim();
  const spread = useSpread(now, use);
  const kind = kindsOf(now);
  const found = partsOf(now);
  const order = fromOrder(now);
  const names = attributeKeys(model);
  const attributes = Object.entries(model.attributes ?? {}).filter(
    ([, it]) => it.measures === dimension || it.measures === "number",
  );
  const [wrong, setWrong] = useState<string | null>(null);
  const isNew = value !== usual;
  const put = (at: number, typed: string) =>
    found
      ? written(
          found.kind,
          found.args.map((arg, i) => (i === at ? clean(typed) : arg)),
        )
      : typed;
  return (
    <>
      <SettingRow
        {...{ label, help, wrong, field }}
        // As "Interarrival time".
        oneLine={label.length < 18}
        standard={isNew ? (usual ?? empty) : undefined}
      >
        {(id, tip) => (
          <div className="varying">
            <AskedInput
              {...{ id, tip, use, setWrong, change }}
              value={value ?? ""}
              blank={empty}
              whole={(typed) => typed}
            />
            {value !== null && spread && wrong === null && (
              <SpreadTip {...{ spread, dimension }} />
            )}
          </div>
        )}
      </SettingRow>
      {value !== null && (
        <VariationField
          {...{ use, kind, spread }}
          field={`${field}-variation`}
          hasOrder={asksOrder && attributes.length > 0}
          choose={(next) => {
            change(startWith(next, now, spread, use));
            endStep();
          }}
        />
      )}
      {value !== null &&
        found &&
        partsFor(kind, dimension).map((part, i) => (
          <PartField
            key={part}
            label={t.parts[part][0] ?? ""}
            help={t.parts[part][1] ?? ""}
            value={found.args[i] ?? ""}
            use={use}
            whole={(typed) => put(i, typed)}
            change={change}
          />
        ))}
      {value !== null && kind === "values" && found && (
        <OwnValues {...{ use, change }} args={found.args} />
      )}
      {order && (
        <ChoiceField
          label={t.attribute}
          value={order.name}
          options={attributes.map(([id, it]) => [
            logicField(names[id] ?? ""),
            it.name,
          ])}
          change={(name) => {
            const it = attributes.find(
              ([id]) => logicField(names[id] ?? "") === name,
            );
            const each = order.each ?? `1 ${standardUnits[dimension]}`.trim();
            change(followed(name, it?.[1].measures, dimension, each));
            endStep();
          }}
        />
      )}
      {order?.each && (
        <PartField
          label={text.details.each}
          help={text.tips.each}
          value={order.each}
          use={use}
          whole={(typed) => `${order.name} * ${typed.replace(",", ".")}`}
          change={change}
        />
      )}
    </>
  );
}

/** The name of how it varies. It opens all of them. */
function VariationField(props: {
  use: Use;
  field: string;
  kind: Kind;
  spread: ValueSpread | null;
  hasOrder: boolean;
  choose: (kind: Kind) => void;
}) {
  const { use, field, kind, spread, hasOrder, choose } = props;
  const [at, setAt] = useState<DOMRect | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const name = t.kinds[kind][0];
  const close = () => {
    setAt(null);
    button.current?.focus();
  };
  return (
    <SettingRow
      label={t.title}
      help={use.whole ? text.tips.variationCount : text.tips.variation}
      field={field}
    >
      {(id) => (
        <>
          <button
            ref={button}
            id={id}
            type="button"
            className="field variation"
            aria-label={`${t.title}: ${name}`}
            aria-haspopup="dialog"
            aria-expanded={at !== null}
            onClick={(event) =>
              setAt(event.currentTarget.getBoundingClientRect())
            }
          >
            <svg
              aria-hidden="true"
              width="22"
              height="14"
              viewBox="0 0 96 30"
              preserveAspectRatio="none"
            >
              <Curve
                spread={spread}
                {...(kind in drawings && { path: drawings[kind] ?? "" })}
              />
            </svg>
            <span className="grow cut">{name}</span>
            <svg
              aria-hidden="true"
              width="9"
              height="9"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="m2 4 4 4 4-4" />
            </svg>
          </button>
          {at && (
            <VariationPicker
              {...{ use, at, kind, hasOrder, close }}
              choose={(next) => {
                close();
                if (next !== kind) choose(next);
              }}
            />
          )}
        </>
      )}
    </SettingRow>
  );
}

const PICKER = { width: 372, margin: 8 };

function VariationPicker(props: {
  use: Use;
  at: DOMRect;
  kind: Kind;
  hasOrder: boolean;
  choose: (kind: Kind) => void;
  close: () => void;
}) {
  const { use, at, kind, hasOrder, choose, close } = props;
  const [shown, setShown] = useState<Kind>(kind);
  const [top, setTop] = useState(at.top);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const it = box.current;
    if (!it) return;
    const most = window.innerHeight - it.offsetHeight - PICKER.margin;
    setTop(Math.max(PICKER.margin, Math.min(at.top - 40, most)));
    const on = it.querySelector<HTMLElement>('[aria-pressed="true"]');
    (on ?? it.querySelector("button"))?.focus();
  }, [at]);
  // Left of the row with its label, or else over it.
  const left = at.left - 96 - PICKER.margin * 2 - PICKER.width;
  const [name, , about] = t.kinds[shown];
  return createPortal(
    <>
      <div className="picker-back" onPointerDown={close} />
      <div
        ref={box}
        className="picker"
        role="dialog"
        aria-label={t.title}
        style={{ top, left: Math.max(PICKER.margin, left) }}
        onKeyDown={(event) => {
          // Not for the floor, nor for a window around it.
          event.stopPropagation();
          if (event.key !== "Escape") return;
          event.preventDefault();
          close();
        }}
      >
        {groupsFor(use, hasOrder).map(([title, kinds]) => (
          <div key={title}>
            {title && <div className="mute">{title}</div>}
            <div className="tiles">
              {kinds.map((it) => (
                <Tile
                  key={it}
                  kind={it}
                  on={it === kind}
                  look={() => setShown(it)}
                  choose={() => it !== "table" && choose(it)}
                />
              ))}
            </div>
          </div>
        ))}
        <p>
          <strong>{name}.</strong> {about}
        </p>
      </div>
    </>,
    document.querySelector("dialog[open]") ??
      document.querySelector(".app") ??
      document.body,
  );
}

const noModel = { schemaVersion: 4, name: "" };

function Tile(props: {
  kind: Kind;
  on: boolean;
  look: () => void;
  choose: () => void;
}) {
  const { kind, on, look, choose } = props;
  const isLater = kind === "table";
  const spread = useSpread(samples[kind] ?? "0", {
    ...{ model: noModel, dimension: "number", whole: false, asksOrder: false },
  });
  const path = drawings[kind];
  return (
    <button
      type="button"
      className="button"
      aria-pressed={on}
      aria-disabled={isLater}
      onClick={choose}
      onPointerEnter={look}
      onFocus={look}
    >
      <svg aria-hidden="true" width="96" height="30" viewBox="0 0 96 30">
        {(path || spread) && <Curve spread={spread} {...(path && { path })} />}
        <path d="M0 29.5H96" stroke="var(--mute)" />
      </svg>
      <span>{t.kinds[kind][0]}</span>
      <small>{t.kinds[kind][1]}</small>
    </button>
  );
}

const MOST_VALUES = 1000;

/** Each value with its share. */
function OwnValues(props: {
  args: string[];
  use: Use;
  change: (text: string) => void;
}) {
  const { args, use, change } = props;
  const [wrong, setWrong] = useState<string | null>(null);
  const rows = Array.from({ length: Math.ceil(args.length / 2) }, (_, i) => ({
    value: args[2 * i] ?? "",
    share: args[2 * i + 1] ?? "",
  }));
  const all = rows.reduce((sum, it) => sum + (Number(it.share) || 0), 0);
  const put = (at: number, typed: string) =>
    written(
      "values",
      args.map((arg, i) => (i === at ? clean(typed) : arg)),
    );
  const read = async () => {
    try {
      const found = await pickTable();
      if (!found) return;
      const next = valuesFrom(found.rows, use);
      if (next.length === 0) return set({ notice: t.wrongCsv });
      change(written("values", next));
      endStep();
    } catch (error) {
      set({ notice: (error as Error).message });
    }
  };
  const input = (at: number, value: string, label: string): ReactNode => (
    <AskedInput
      {...{ use, label, value, setWrong }}
      whole={(typed) => put(at, typed)}
      change={(text) => text && change(text)}
    />
  );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lie in a row in every browser.
    <div className="own-values" role="group" aria-label={t.own}>
      <div className="mute">
        <span>{t.value}</span>
        <span>{t.share}</span>
      </div>
      <div className="list">
        {rows.map((it, i) => (
          <div key={i}>
            {input(2 * i, it.value, t.valueOf(i + 1))}
            {input(2 * i + 1, it.share, t.shareOf(i + 1))}
            <span className="mute">
              {all > 0 && `${Math.round((Number(it.share) / all) * 100)}%`}
            </span>
            <button
              type="button"
              className="button"
              aria-label={t.removeValue(i + 1)}
              title={t.removeValue(i + 1)}
              disabled={rows.length === 1}
              onClick={() => {
                const rest = args.filter((_, at) => at >> 1 !== i);
                change(written("values", rest));
                endStep();
              }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      {wrong && (
        <p className="wrong" role="alert">
          {wrong}
        </p>
      )}
      <div className="buttons">
        <button
          type="button"
          className="button soft"
          disabled={rows.length >= MOST_VALUES}
          onClick={() => {
            const last = rows.at(-1);
            const more = [last?.value ?? "1", last?.share || "10"];
            change(written("values", [...args, ...more]));
            endStep();
          }}
        >
          {t.addValue}
        </button>
        <button
          type="button"
          className="button soft"
          title={t.csvTip}
          onClick={read}
        >
          {t.fromCsv}
        </button>
      </div>
    </div>
  );
}

/**
 * One value on each line, with its share after it if there is one. The same
 * values are counted together. Without a unit, it is the standard one.
 */
export function valuesFrom(
  rows: string[][],
  { dimension }: Pick<Use, "dimension">,
): string[] {
  const found = new Map<string, number>();
  const unit = standardUnits[dimension];
  for (const [first = "", second = ""] of rows) {
    const typed = /^[\d.,]+$/.test(first.trim()) ? `${first} ${unit}` : first;
    const it = parseQuantity(typed, dimension);
    if (!it || dimensionOf(it.unit) !== dimension) continue;
    const share = Number.parseFloat(second.replace(",", "."));
    const count = second.trim() === "" ? 1 : share;
    if (!(count >= 0)) continue;
    const key = showQuantity(it);
    if (!found.has(key) && found.size === MOST_VALUES) break;
    found.set(key, (found.get(key) ?? 0) + count);
  }
  const size = (key: string) => {
    const it = parseQuantity(key, dimension);
    return it ? baseValue(it) : 0;
  };
  return [...found]
    .sort(([a], [b]) => size(a) - size(b))
    .flatMap(([key, share]) => [key, `${round(share)}`]);
}
