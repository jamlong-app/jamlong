// Fields for money: an amount with its currency beside it, and the list that
// chooses one.
import {
  type AmountKey,
  CURRENCIES,
  currencyOf,
  type Doc,
} from "@jamlong/document";
import type { Block, Connection } from "@jamlong/schema-types";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { addAndShow, setAmount, setCurrency, useProblem } from "./costs";
import { SettingRow } from "./DetailsPanel";
import { goPage, reveal } from "./definitions";
import { Arrow, arrows } from "./ObjectsPanel";
import { TextCell } from "./PageTable";
import { set, useStudio } from "./store";
import { text } from "./strings";

const t = text.costs;

export interface Item {
  key: string;
  name: string;
  note?: string;
  isOn?: boolean;
  run: () => void;
}

const LIST = { width: 240, height: 250, margin: 6 };

/** A button that opens a short list below it. */
export function PopList(props: {
  /** What the list is for. */
  title: string;
  /** The same for this button, if there are several. */
  label?: string;
  children: string;
  items: Item[];
  className?: string;
}) {
  const { title, label, children, items, className = "button" } = props;
  const [at, setAt] = useState<DOMRect | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const on = list.current?.querySelector<HTMLElement>(
      '[aria-pressed="true"]',
    );
    (on ?? list.current?.querySelector("button"))?.focus();
  }, [at]);
  const close = () => {
    setAt(null);
    button.current?.focus();
  };
  const { width, height, margin } = LIST;
  const place = at && {
    left: Math.max(
      margin,
      Math.min(at.left, window.innerWidth - width - margin),
    ),
    top: Math.max(
      margin,
      Math.min(at.bottom + 2, window.innerHeight - height - margin),
    ),
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-haspopup="true"
        aria-expanded={at !== null}
        aria-label={label}
        title={title}
        onClick={(event) => {
          setAt(event.currentTarget.getBoundingClientRect());
        }}
      >
        <span className="cut">{children}</span>
        <Arrow d={arrows.down} size={9} />
      </button>
      {place &&
        createPortal(
          <>
            <div className="picker-back" onPointerDown={close} />
            {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot stand here. */}
            <div
              ref={list}
              className="picker pop-list"
              role="group"
              aria-label={title}
              style={{ ...place, width, maxHeight: height }}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key !== "Escape") return;
                event.preventDefault();
                close();
              }}
            >
              <div className="mute">{title}</div>
              {items.map(({ key, name, note, isOn = false, run }) => (
                <button
                  key={key}
                  type="button"
                  className="button"
                  aria-pressed={isOn}
                  onClick={() => {
                    close();
                    run();
                  }}
                >
                  <span className="nowrap">{name}</span>
                  <span className="mute cut">{note}</span>
                </button>
              ))}
            </div>
          </>,
          document.querySelector(".app") ?? document.body,
        )}
    </>
  );
}

/** Goes to the table of currencies. */
function showCurrencies(model: Doc["model"]) {
  const base = currencyOf(model);
  if (base) return void reveal(base.id);
  goPage("defs", "cost");
  set({ costTab: "currencies", pageFind: "" });
}

/** The currencies of the model, and the way to their rates. */
export const currencyItems = (
  model: Doc["model"],
  now: string | null | undefined,
  choose: (id: string) => void,
): Item[] => {
  const all = Object.entries(model.currencies ?? {});
  return [
    ...all.map(([key, { name, title = "" }]) => ({
      ...{ key, name, note: title, isOn: key === now },
      run: () => choose(key),
    })),
    {
      key: "more",
      name: all.length > 0 ? t.rates : t.addFirst,
      run: () => showCurrencies(model),
    },
  ];
};

/** The well-known currencies that a model does not have yet. */
export function AddCurrency() {
  const all = useStudio((s) => s.root.model.currencies);
  const names = Object.values(all ?? {}).map(({ name }) => name);
  return (
    <PopList
      title={t.addOne}
      className="button soft"
      items={[
        ...CURRENCIES.filter(([name]) => !names.includes(name)).map(
          ([name, sign, title]) => ({
            ...{ key: name, name, note: title },
            run: () => addAndShow(name, sign, title),
          }),
        ),
        {
          ...{ key: "own", name: t.own, note: t.ownTip },
          run: () => addAndShow(text.definitions.fresh.currency, "", ""),
        },
      ]}
    >
      {t.addOne}
    </PopList>
  );
}

/** Which currency every total is shown in. */
export function ShowIn() {
  const model = useStudio((s) => s.root.model);
  const showIn = useStudio((s) => s.showIn);
  const now = currencyOf(model, showIn);
  if (!now) return null;
  return (
    <PopList
      title={t.showIn}
      label={`${t.showIn}: ${now.name}`}
      items={currencyItems(model, now.id, (id) => set({ showIn: id }))}
    >
      {now.name}
    </PopList>
  );
}

interface AmountProps {
  /** The subsystem that the object is in. Null for the floor of the model. */
  of: string | null;
  id: string;
  field: AmountKey;
  label: string;
  help?: string | undefined;
  blank?: string;
  it: Pick<Block | Connection, "costs">;
}

/** What a field for an amount needs, wherever it stands. */
function useAmount({ of, id, field, label, it }: AmountProps) {
  const model = useStudio((s) => s.root.model);
  const wrong = useProblem(id, field);
  const amount = it.costs?.[field];
  // It outlives that the field is empty for a moment.
  const last = useRef(amount?.currency);
  if (amount) last.current = amount.currency;
  const now = currencyOf(model, amount?.currency);
  const name = now?.name ?? t.noCurrency;
  return {
    wrong,
    value: amount?.amount ?? "",
    change: (typed: string) => setAmount(of, id, field, typed, last.current),
    currency: amount ? (
      <PopList
        className="button currency"
        title={t.ofAmount}
        label={t.currencyOf(label, name)}
        items={currencyItems(model, now?.id, (next) =>
          setCurrency(of, id, field, next),
        )}
      >
        {name}
      </PopList>
    ) : null,
  };
}

/** An amount in Details. */
export function AmountField(props: AmountProps) {
  const { field, label, help, blank = t.nothing } = props;
  const { value, change, currency, wrong } = useAmount(props);
  const [draft, setDraft] = useState<string | null>(null);
  const [own, setOwn] = useState<string | null>(null);
  const why = own ?? wrong;
  return (
    <SettingRow {...{ label, help, wrong: why, field: `costs.${field}` }}>
      {(id, tip) => (
        <div className="amount">
          <input
            id={id}
            className="field"
            autoComplete="off"
            spellCheck={false}
            placeholder={blank}
            aria-invalid={why !== null}
            value={draft ?? value}
            onFocus={tip.onFocus}
            onChange={(event) => {
              setDraft(event.target.value);
              setOwn(change(event.target.value));
            }}
            onBlur={() => {
              setDraft(null);
              setOwn(null);
              tip.onBlur();
            }}
          />
          {currency}
        </div>
      )}
    </SettingRow>
  );
}

/** An amount in a table. */
export function AmountCell(props: AmountProps) {
  const { label, help, blank = t.nothing } = props;
  const { value, change, currency, wrong } = useAmount(props);
  return (
    <div className="amount">
      <TextCell {...{ label, value, change, wrong, blank }} title={help} />
      {currency}
    </div>
  );
}
