// Values of what attributes and variables hold: a number, a time, yes or no, a
// text, or one of some choices.
import { dimensionIn, hasFormula, standardUnits } from "@jamlong/document";
import type { Kind, ModelDocument } from "@jamlong/schema-types";
import { useState } from "react";
import { ChoiceField, TextField } from "./DetailsPanel";
import { TextCell } from "./PageTable";
import { endStep } from "./store";
import { text } from "./strings";
import { ValueCell, ValueSetting } from "./ValueFields";

const t = text.definitions;

/** An attribute or a variable. */
export interface Held {
  measures?: Kind;
  choices?: string[];
}

export const kindOfValue = ({ measures = "number" }: Held) => measures;

/** Without a value of its own. */
export const zeroOf = (kind: Kind): string => {
  if (kind === "yesNo") return "no";
  if (kind === "text" || kind === "choice") return "";
  return `0 ${standardUnits[dimensionIn(kind)]}`.trim();
};

/** Why it cannot be this word, or null. */
export function wrongWord(it: Held, value: string): string | null {
  const kind = kindOfValue(it);
  if (kind === "yesNo") {
    return ["yes", "no"].includes(value) ? null : t.wrongYesNo;
  }
  const { choices = [] } = it;
  if (kind !== "choice" || !value || choices.includes(value)) return null;
  return choices.length > 0 ? t.wrongChoice(choices) : t.noChoices;
}

interface Props {
  label: string;
  help?: string;
  of: Held;
  value: string;
  model: ModelDocument;
  change: (value: string) => void;
}

/** A row for the value in Details. */
export function KindSetting(
  props: Props & { field: string; usual?: string | undefined },
) {
  const { label, help = "", of, value, model, change, field, usual } = props;
  const kind = kindOfValue(of);
  const common = { label, help, field, value };
  const standard = usual !== undefined && usual !== value ? usual : undefined;
  if (hasFormula(of)) {
    return (
      <ValueSetting
        {...common}
        dimension={dimensionIn(kind)}
        asksOrder={false}
        usual={usual ?? null}
        model={model}
        change={(next) => next && change(next)}
      />
    );
  }
  if (kind === "text") {
    return (
      <TextField
        {...common}
        standard={standard}
        change={(typed) => {
          change(typed);
          return null;
        }}
      />
    );
  }
  const names: [string, string][] =
    kind === "yesNo"
      ? [
          ["yes", t.yes],
          ["no", t.no],
        ]
      : [
          ["", t.noChoice],
          ...(of.choices ?? []).map((it): [string, string] => [it, it]),
        ];
  const wrong = wrongWord(of, value);
  return (
    <>
      <ChoiceField
        {...common}
        standard={standard && (names.find(([it]) => it === usual)?.[1] ?? "")}
        options={wrong ? [...names, [value, value]] : names}
        change={(next) => {
          change(next);
          endStep();
        }}
      />
      {wrong && <p className="side-note bad">{wrong}</p>}
    </>
  );
}

/** The same in a table. */
export function KindCell({ label, help, of, value, model, change }: Props) {
  const kind = kindOfValue(of);
  if (hasFormula(of)) {
    return (
      <ValueCell
        {...{ label, model, value, ...(help && { help }) }}
        dimension={dimensionIn(kind)}
        change={(next) => next && change(next)}
      />
    );
  }
  return (
    <TextCell
      {...{ label, value }}
      title={help}
      blank={kind === "choice" ? t.noChoice : undefined}
      wrong={wrongWord(of, value)}
      change={(typed) => {
        const next = kind === "yesNo" ? typed.trim().toLowerCase() : typed;
        const wrong = wrongWord(of, next);
        if (!wrong) change(next);
        return wrong;
      }}
    />
  );
}

/** What an attribute can be. Two that are the same could not be told apart. */
export function ChoiceItems(props: {
  choices: string[];
  change: (choices: string[], step: string) => void;
}) {
  const { choices, change } = props;
  // The last one stays open for the next choice.
  const [isNew, setIsNew] = useState(false);
  const all = isNew || choices.length === 0 ? [...choices, ""] : choices;
  return (
    <>
      {all.map((it, i) => (
        <div className="row choice-item" key={i}>
          <input
            className="field"
            autoComplete="off"
            aria-label={t.choiceNumber(i + 1)}
            // biome-ignore lint/a11y/noAutofocus: it was asked for just now.
            autoFocus={isNew && i === choices.length}
            value={it}
            aria-invalid={all.indexOf(it) !== i}
            onChange={(event) => {
              const next = [...choices];
              next[i] = event.target.value;
              setIsNew(false);
              change(next, `choice.${i}`);
            }}
            onBlur={() => {
              endStep();
              const kept = choices.filter((it) => it.trim());
              if (kept.length < choices.length) change(kept, "choices");
              setIsNew(false);
            }}
          />
          <button
            type="button"
            className="button"
            aria-label={t.removeOne(it)}
            title={t.removeOne(it)}
            disabled={i >= choices.length}
            onClick={() => {
              change(
                choices.filter((_, at) => at !== i),
                "choices",
              );
              endStep();
            }}
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button soft"
        disabled={all.length > choices.length}
        onClick={() => setIsNew(true)}
      >
        {t.addChoice}
      </button>
    </>
  );
}
