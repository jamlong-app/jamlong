// The page Costs in Definitions: what everything costs, the reports on it and
// the currencies. The same amounts are in the Details of each object.
import {
  type AmountKey,
  CURRENCIES,
  costsFor,
  currencyOf,
  hasCosts,
  placesIn,
  round,
  specOf,
  titleOf,
  usersOf,
  viewOf,
  worthOf,
} from "@jamlong/document";
import type { Block, Connection } from "@jamlong/schema-types";
import { AddCurrency, AmountCell, AmountField, ShowIn } from "./Amounts";
import { ReportPage } from "./CostReports";
import { ChoiceField, Section, TextField } from "./DetailsPanel";
import { change, listed, nameOfUser, pickedOf, renameTo } from "./define";
import { SlidingMark } from "./motion";
import { PageTable, type Row, TextCell, Words } from "./PageTable";
import {
  addCurrency,
  cash,
  changeCosts,
  costKinds,
  costsByPlace,
  isCosting,
  placeKey,
  sayCosts,
  setBase,
  useCosts,
} from "./pricing";
import { selectPlace } from "./SettingsTable";
import { set, useStudio } from "./store";
import { text } from "./strings";

const t = text.costs;
const c = t.columns;
const NONE = "–";

export function CostsPage() {
  const tab = useStudio((s) => s.costTab);
  if (tab === "reports") return <ReportPage tabs={<CostTabs />} />;
  if (tab === "currencies") return <CurrencyTable />;
  return <AmountsTable />;
}

function CostTabs() {
  const open = useStudio((s) => s.costTab);
  return (
    <div className="data-tabs" data-slide>
      {(["amounts", "reports", "currencies"] as const).map((tab) => (
        <button
          key={tab}
          type="button"
          className="button"
          aria-pressed={tab === open}
          onClick={() => set({ costTab: tab, pageFind: "", notice: "" })}
        >
          {t.tabs[tab]}
        </button>
      ))}
      <SlidingMark at={open} />
    </div>
  );
}

/* Amounts */

/** The lines of a place in the table: null for the whole model. */
export const useChosenPlace = () => {
  const selected = useStudio((s) => s.selected);
  const of = useStudio((s) => s.path.at(-1)?.of ?? null);
  return selected ? placeKey(of, selected) : "|";
};

export const choosePlace = (key: string) => {
  const [of = "", id = ""] = key.split("|");
  selectPlace({ id: id || null, of: (id && of) || null });
};

function AmountsTable() {
  const root = useStudio((s) => s.root);
  useStudio((s) => s.showIn);
  const isAtEnd = useStudio(({ frame }) => frame.status === "finished");
  const selected = useChosenPlace();
  const reports = useCosts();
  const { model } = root;
  const sums = costsByPlace(root, reports?.rows ?? []);
  const isAny = isCosting(root);
  const say = (value: number | undefined, strong = false) => (
    <Words strong={strong && !!value} mute={!value}>
      {value === undefined ? NONE : cash(model, value)}
    </Words>
  );
  const rows = placesIn(model)
    .filter(({ it }) =>
      "settings" in it ? !it.off && costsFor(it).length > 0 : hasCosts(it),
    )
    .map(({ of, id, it }): Row => {
      const view = of ? viewOf(root, [{ copy: "", of }]) : root;
      const around = of ? `${model.subsystems?.[of]?.name ?? ""} › ` : "";
      const name = around + titleOf(view, id);
      const type =
        "settings" in it ? specOf(it.settings.kind).name : text.link.type;
      const specs = costsFor(it);
      const amount = (field: AmountKey) => {
        const spec = specs.find(({ key }) => key === field);
        if (!spec) return <Words>{""}</Words>;
        return (
          <AmountCell
            {...{ of, id, it, field }}
            label={`${spec.label}, ${name}`}
            help={`${spec.label}. ${spec.help}`}
          />
        );
      };
      const isPaid = specs.some(({ key }) => key === "workerHour");
      const paid = it.costs?.workerHour && (it.costs.paid ?? "allHours");
      const sum = sums.get(placeKey(of, id));
      return {
        ...{ id: placeKey(of, id), words: `${name} ${type}` },
        cells: [
          <Words key="name" strong title={type}>
            {name}
          </Words>,
          amount("workerHour"),
          <Words key="paid" title={t.inDetails}>
            {isPaid && paid ? t.paid[paid].toLowerCase() : ""}
          </Words>,
          amount("eachOrder"),
          amount("orderHour"),
          say(sum?.idle),
          say(sum?.total, true),
        ],
      };
    });
  if (rows.length > 0) {
    const all = isAny ? reports?.all : undefined;
    rows.push({
      ...{ id: "|", words: t.wholeModel },
      cells: [
        <Words key="name" strong>
          {t.wholeModel}
        </Words>,
        ...["", "", "", ""].map((it) => <Words key="none">{it}</Words>),
        say(all?.idle, true),
        say(all?.total, true),
      ],
    });
  }
  const { all, each } = reports ?? { each: null };
  const about = !isAny
    ? undefined
    : all
      ? t.total(
          isAtEnd ? t.wholeRun : t.upToNow,
          cash(model, all.total),
          each === null ? null : cash(model, each),
        )
      : t.runFirst;
  return (
    <PageTable
      title={t.section}
      {...{ about, rows, selected, select: choosePlace }}
      find={t.findObject}
      tabs={<CostTabs />}
      tools={<ShowIn />}
      least={760}
      empty={t.noObjects}
      columns={[
        { name: c.object, width: "minmax(130px, 1.4fr)" },
        {
          ...{ name: c.workerHour, title: c.workerTip },
          width: "minmax(112px, 1fr)",
        },
        { name: c.paid, title: c.paidTip, width: "100px" },
        {
          ...{ name: c.eachOrder, title: c.eachTip },
          width: "minmax(112px, 1fr)",
        },
        {
          ...{ name: c.orderHour, title: c.orderTip },
          width: "minmax(112px, 1fr)",
        },
        { name: c.idle, title: c.idleTip, width: "84px" },
        { name: c.cost, title: c.costTip, width: "84px" },
      ]}
    />
  );
}

/* Currencies */

/** Says what one of a currency is worth, or why that cannot be. */
export function setWorth(id: string, typed: string): string | null {
  const isEmpty = !typed.trim();
  const worth = Number(typed.trim().replace(",", "."));
  if (!isEmpty && !(worth > 0 && Number.isFinite(worth))) return t.wrongWorth;
  change("currency", id, "worth", (it) => {
    if (isEmpty) delete it.worth;
    else it.worth = worth;
  });
  return null;
}

function setWords(id: string, key: "sign" | "title" | "notes", typed: string) {
  const value = key === "notes" ? typed : typed.trim();
  change("currency", id, key, (it) => {
    if (value) it[key] = value;
    else delete it[key];
  });
  return null;
}

function CurrencyTable() {
  const root = useStudio((s) => s.root);
  const picks = useStudio((s) => s.picks);
  const { model } = root;
  const base = currencyOf(model);
  const rows = Object.entries(model.currencies ?? {}).map(([id, it]): Row => {
    const { name, sign = "", title = "", notes = "" } = it;
    const isBase = id === base?.id;
    const worth = worthOf(model, id);
    const users = listed([...new Set(usersOf(root, id).map(nameOfUser))]);
    const field = (
      key: "sign" | "title" | "notes",
      label: string,
      value: string,
      blank?: string,
    ) => (
      <TextCell
        {...{ label, value, blank }}
        mute={key === "notes"}
        change={(typed) => setWords(id, key, typed)}
      />
    );
    return {
      ...{ id, words: [name, sign, title, notes, users].join(" ") },
      cells: [
        <TextCell
          key="name"
          label={c.code}
          strong
          value={name}
          change={(typed) => renameTo("currency", id, typed)}
        />,
        field("sign", c.sign, sign),
        field("title", c.title, title),
        isBase ? (
          <Words key="worth" mute>
            {t.isBase}
          </Words>
        ) : (
          <TextCell
            key="worth"
            label={c.worthOf(name)}
            blank={t.enterRate}
            value={it.worth == null ? "" : `${it.worth}`}
            wrong={worth === null ? t.enterRate : null}
            change={(typed) => setWorth(id, typed)}
          />
        ),
        <Words key="one" mute>
          {isBase || worth === null
            ? ""
            : `${round(Number((1 / worth).toPrecision(4)))}`}
        </Words>,
        <Words key="users" mute={isBase || !users}>
          {isBase ? t.allOthers : users || NONE}
        </Words>,
        field("notes", text.definitions.columns.notes, notes),
      ],
    };
  });
  return (
    <PageTable
      title={t.section}
      {...{ rows, selected: pickedOf({ root, picks }, "currency") }}
      select={(id) => set({ picks: { ...picks, currency: id }, notice: "" })}
      find={t.findCurrency}
      tabs={<CostTabs />}
      actions={<AddCurrency />}
      least={860}
      empty={text.definitions.empty.currency}
      columns={[
        { name: c.code, width: "90px" },
        { name: c.sign, width: "70px" },
        { name: c.title, width: "minmax(130px, 1.2fr)" },
        {
          ...{ name: base ? c.worthIn(base.name) : c.worth, title: c.worthTip },
          width: "minmax(150px, 1fr)",
        },
        {
          ...{ name: base ? c.forOne(base.name) : "", title: c.forOneTip },
          width: "minmax(110px, 1fr)",
        },
        {
          ...{ name: text.definitions.columns.usedBy },
          width: "minmax(130px, 1.2fr)",
        },
        {
          ...{ name: text.definitions.columns.notes },
          width: "minmax(130px, 1.4fr)",
        },
      ]}
    />
  );
}

/* Details */

/** What a currency has besides its code and its notes. */
export function CurrencyFields({ id }: { id: string }) {
  const model = useStudio((s) => s.root.model);
  const it = model.currencies?.[id];
  if (!it) return null;
  return (
    <>
      <TextField
        label={c.sign}
        help={t.signTip}
        field="sign"
        value={it.sign ?? ""}
        change={(typed) => setWords(id, "sign", typed)}
      />
      <TextField
        label={c.title}
        field="title"
        value={it.title ?? ""}
        change={(typed) => setWords(id, "title", typed)}
      />
      {id !== model.currency && (
        <TextField
          label={c.worth}
          help={`${c.worthTip}.`}
          field="worth"
          blank={t.enterRate}
          value={it.worth == null ? "" : `${it.worth}`}
          change={(typed) => setWorth(id, typed)}
        />
      )}
    </>
  );
}

/** Whether it is that of the model, and the way to make it so. */
export function BaseSection({ id }: { id: string }) {
  const model = useStudio((s) => s.root.model);
  const base = currencyOf(model);
  const isBase = base?.id === id;
  const name = model.currencies?.[id]?.name ?? "";
  return (
    <Section name={t.isBase}>
      <p className="mute">{isBase ? t.baseIs : t.baseNow(base?.name ?? "")}</p>
      {!isBase && (
        <button
          type="button"
          className="button soft"
          onClick={() => setBase(id)}
        >
          {t.useInstead(name)}
        </button>
      )}
    </Section>
  );
}

/** The currency of the model, in its Details. */
export function CurrencyField() {
  const model = useStudio((s) => s.root.model);
  const all = Object.entries(model.currencies ?? {});
  const now = currencyOf(model)?.id ?? "";
  const known = all.length === 0 ? CURRENCIES : [];
  return (
    <ChoiceField
      label={t.currency}
      help={t.currencyTip}
      field="currency"
      value={now}
      options={[
        ...(now ? [] : [["", text.definitions.none] as [string, string]]),
        ...all.map(([id, it]): [string, string] => [
          id,
          it.title ? `${it.name}, ${it.title}` : it.name,
        ]),
        ...known.map(([name, , title]): [string, string] => [
          ...([name, `${name}, ${title}`] as const),
        ]),
      ]}
      change={(next) => {
        const it = known.find(([name]) => name === next);
        if (it) addCurrency(...it);
        else if (next) setBase(next);
      }}
    />
  );
}

/** The section Costs of an object or a link. */
export function CostSection(props: { id: string; it: Block | Connection }) {
  const { id, it } = props;
  const of = useStudio((s) => s.path.at(-1)?.of ?? null);
  const model = useStudio((s) => s.root.model);
  const specs = costsFor(it);
  if (specs.length === 0) return null;
  const kind = "settings" in it ? it.settings.kind : "link";
  return (
    <Section
      name={t.section}
      color="var(--plum)"
      short={sayCosts(model, it.costs, kind)}
    >
      {specs.map(({ key, label, help }) => (
        <div key={key}>
          <AmountField {...{ of, id, it, label, help }} field={key} />
          {key === "workerHour" && it.costs?.workerHour && (
            <ChoiceField
              label={c.paid}
              help={t.paidHelp}
              field="costs.paid"
              value={it.costs.paid ?? "allHours"}
              options={Object.entries(t.paid)}
              change={(next) =>
                changeCosts(of, id, "paid", (costs) => {
                  if (next === "atWork") costs.paid = next;
                  else delete costs.paid;
                })
              }
            />
          )}
        </div>
      ))}
    </Section>
  );
}

/** What the chosen object costs up to now, or the whole model without one. */
export function CostFacts({ id }: { id: string | null }) {
  const root = useStudio((s) => s.root);
  const of = useStudio((s) => s.path.at(-1)?.of ?? null);
  useStudio((s) => s.showIn);
  const reports = useCosts();
  if (!reports) return null;
  const { all, each, rows } = reports;
  const it = id ? costsByPlace(root, rows).get(placeKey(of, id)) : all;
  if (!it) return null;
  const say = (value: number) => cash(root.model, value);
  const share = all.total > 0 ? Math.round((100 * it.total) / all.total) : null;
  const list: [string, string][] = [
    [t.facts.cost, say(it.total)],
    id
      ? [t.facts.share, share === null ? NONE : `${share}%`]
      : [t.facts.each, each === null ? NONE : say(each)],
    ...costKinds
      .filter(({ key }) => it[key] > 0)
      .map(({ key }): [string, string] => [t.kinds[key], say(it[key])]),
  ];
  return (
    <dl className="facts" aria-label={t.section}>
      {list.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
