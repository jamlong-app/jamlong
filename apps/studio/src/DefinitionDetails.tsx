// Details of what is chosen in the Definitions tab.
import {
  type Doc,
  definitionOf,
  dimensionOf,
  examples,
  showQuantity,
  specOf,
  stepsOf,
  usersOf,
} from "@jamlong/document";
import type {
  Attribute,
  Dimension,
  Kind as Holds,
} from "@jamlong/schema-types";
import type { ReactNode } from "react";
import { BaseSection, CurrencyFields } from "./Costs";
import { changeMeasure } from "./commands";
import { Facts, TableRows } from "./Database";
import {
  formulaIn,
  nothing,
  setGives,
  setInput,
  setInputs,
  setTypeValue,
} from "./Definitions";
import {
  ChoiceField,
  ColorField,
  Notes,
  Section,
  TextField,
} from "./DetailsPanel";
import {
  change,
  changeChoices,
  copyDefinition,
  formulaOf,
  goToUser,
  nameOfUser,
  oneOf,
  pickedOf,
  renameTo,
  undefine,
} from "./define";
import { joinable } from "./groups";
import { ChoiceItems, KindSetting, kindOfValue, zeroOf } from "./KindFields";
import { arrows, CollapseButton } from "./ObjectsPanel";
import { filesOf, removeDatabase } from "./outside";
import { type Kind, kindOf } from "./parts";
import {
  isTally,
  StatisticFields,
  StatisticNumbers,
  TallyDetails,
} from "./Statistics";
import { set, useStudio } from "./store";
import { text } from "./strings";
import { removeTable } from "./tables";
import { ModelHours, SingleDates } from "./WeekFields";

const t = text.definitions;
const d = text.details;

const icons = {
  copy: "M5 5h8v8H5zM11 5V3H3v8h2",
  remove: "M3 4.5h10M6 4V2.5h4V4M4.5 4.5l.7 9h5.6l.7-9",
};

export function HeadButton(props: {
  label: string;
  icon: keyof typeof icons;
  run: () => void;
}) {
  return (
    <button
      type="button"
      className="button"
      aria-label={props.label}
      title={props.label}
      onClick={props.run}
    >
      <svg
        aria-hidden="true"
        width="15"
        height="15"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path d={icons[props.icon]} />
      </svg>
    </button>
  );
}

/** The panel for something that is not on the floor. */
export function SidePanel(props: {
  title: string;
  type?: string | undefined;
  buttons?: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside className="panel details" aria-label={text.panels.details}>
      <div className="panel-head">
        <h2>
          <span className="cut">{props.title}</span>
          <span className="mute">{props.type}</span>
        </h2>
        {props.buttons}
        <CollapseButton panel="details" d={arrows.right} />
      </div>
      {props.children}
    </aside>
  );
}

export function DefinitionDetails({ kind }: { kind: Kind }) {
  const root = useStudio((s) => s.root);
  const picks = useStudio((s) => s.picks);
  const id = pickedOf({ root, picks }, kind);
  if (!id) {
    return (
      <SidePanel title={text.panels.details}>
        <p className="mute side-note">{t.nothing.defs}</p>
      </SidePanel>
    );
  }
  if (isTally(id)) return <TallyDetails key={id} {...{ root, id }} />;
  return <Chosen key={id} {...{ root, kind, id }} />;
}

interface Has {
  root: Doc;
  id: string;
}

function Chosen({ root, kind, id }: Has & { kind: Kind }) {
  const { name, notes } = definitionIn(root, id);
  return (
    <SidePanel
      title={name}
      type={t.one[kind]}
      buttons={
        <>
          {kind !== "database" && (
            <HeadButton
              label={text.commands.duplicate}
              icon="copy"
              run={() => copyDefinition(kind, id)}
            />
          )}
          <HeadButton
            label={text.commands.delete}
            icon="remove"
            run={() => {
              if (kind === "table") removeTable(id);
              else if (kind === "database") removeDatabase(id);
              else undefine(kind, id);
            }}
          />
        </>
      }
    >
      <Problems id={id} />
      <Section name={t.general}>
        <TextField
          label={kind === "currency" ? text.costs.columns.code : d.name}
          help={kind === "currency" ? text.costs.codeTip : undefined}
          field="name"
          value={name}
          change={(typed) => renameTo(kind, id, typed)}
        />
        {general[kind]?.({ root, id })}
        <Notes
          help={kind === "currency" ? text.costs.notesTip : undefined}
          value={notes ?? ""}
          change={(value) =>
            change(kind, id, "notes", (it) => {
              if (value) it.notes = value;
              else delete it.notes;
            })
          }
        />
      </Section>
      {more[kind]?.({ root, id })}
      <InFormula code={formulaOf(root, kind, id)} />
      <UsedBy {...{ root, kind, id }} />
    </SidePanel>
  );
}

const definitionIn = ({ model }: Doc, id: string) =>
  definitionOf(model, id) ?? { name: "", notes: "" };

/** What the engine says about it, besides what a field shows. */
function Problems({ id }: { id: string }) {
  const problems = useStudio((s) => s.problems);
  const own = problems.filter((it) => it.element === id);
  return own.map((it, i) => (
    <p
      key={i}
      role="alert"
      className={it.severity === "error" ? "side-note bad" : "side-note warn"}
    >
      {it.message}
    </p>
  ));
}

/** What a kind has besides its name and its notes. */
const general: Partial<Record<Kind, (has: Has) => ReactNode>> = {
  input: ({ root, id }) => {
    const value = root.model.parameters?.[id]?.value;
    if (!value) return null;
    const kind = dimensionOf(value.unit);
    return (
      <>
        <ChoiceField
          label={t.columns.kind}
          help={text.tips.measures}
          field="kind"
          value={kind}
          options={Object.entries(t.dimensions)}
          change={(to) =>
            change("input", id, "kind", (it) => {
              it.value = oneOf(to as Dimension);
            })
          }
        />
        <TextField
          label={t.columns.value}
          help={t.inputTip}
          field="value"
          blank={examples[kind]}
          value={showQuantity(value)}
          change={(typed) => setInput(id, typed, kind)}
        />
      </>
    );
  },
  otype: ({ root, id }) => (
    <ColorField
      value={root.model.entityTypes?.[id]?.color ?? null}
      change={(color) =>
        change("otype", id, "color", (it) => {
          if (color) it.color = color;
        })
      }
    />
  ),
  attribute: ({ root, id }) => {
    const it = root.model.attributes?.[id];
    if (!it) return null;
    return (
      <>
        <KindField of={it} change={(to) => changeMeasure(id, to)} />
        <KindSetting
          label={t.columns.standard}
          help={t.standardTip}
          field="default"
          of={it}
          usual={zeroOf(kindOfValue(it))}
          model={root.model}
          value={nothing(it)}
          change={(value) =>
            change("attribute", id, "default", (it) => {
              it.default = value;
            })
          }
        />
      </>
    );
  },
  variable: ({ root, id }) => {
    const it = root.model.variables?.[id];
    if (!it) return null;
    return (
      <>
        <KindField
          of={it}
          change={(to) =>
            change("variable", id, "measures", (it) => {
              it.measures = to;
              it.start = zeroOf(to);
              if (to !== "choice") delete it.choices;
            })
          }
        />
        <KindSetting
          label={t.columns.startsAt}
          help={t.startTip}
          field="start"
          of={it}
          model={root.model}
          value={it.start ?? zeroOf(kindOfValue(it))}
          change={(value) =>
            change("variable", id, "start", (it) => {
              it.start = value;
            })
          }
        />
      </>
    );
  },
  stat: ({ root, id }) => <StatisticFields {...{ root, id }} />,
  currency: ({ id }) => <CurrencyFields id={id} />,
  database: ({ root, id }) => {
    const it = root.model.databases?.[id];
    const o = text.outside;
    if (!it) return null;
    return (
      <Facts
        all={[
          [o.system, o.systems[it.system]],
          [o.file, filesOf(it) || o.none],
        ]}
      />
    );
  },
  function: ({ root, id }) => {
    const it = root.model.functions?.[id];
    const gives = formulaIn(it?.logic);
    return (
      <>
        <TextField
          label={t.columns.inputs}
          help={t.inputNames}
          field="inputs"
          value={(it?.inputs ?? []).join(", ")}
          change={(typed) => setInputs(id, typed)}
        />
        {gives !== null && (
          <TextField
            label={t.columns.gives}
            help={t.gives}
            field="logic"
            value={gives}
            change={(typed) => setGives(id, typed)}
          />
        )}
      </>
    );
  },
};

function KindField(props: { of: Attribute; change: (to: Holds) => void }) {
  return (
    <ChoiceField
      label={t.columns.kind}
      help={text.tips.measures}
      field="measures"
      value={kindOfValue(props.of)}
      options={Object.entries(t.kinds)}
      change={(to) => props.change(to as Holds)}
    />
  );
}

function Choices({ root, kind, id }: Has & { kind: "attribute" | "variable" }) {
  const { model } = root;
  const all = kind === "attribute" ? model.attributes : model.variables;
  const it = all?.[id];
  if (!it || kindOfValue(it) !== "choice") return null;
  return (
    <Section name={t.choices} color="var(--work)">
      <ChoiceItems
        choices={it.choices ?? []}
        change={(choices, step) => changeChoices(kind, id, choices, step)}
      />
    </Section>
  );
}

/** Which objects belong to a group. */
function GroupMembers({ root, id }: Has) {
  const items = root.model.groups?.[id]?.items ?? [];
  const all = joinable(root);
  return (
    <Section name={t.columns.objects} color="var(--work)">
      {all.length === 0 && <p className="mute">{t.noObjects}</p>}
      {all.map(([key, block, type]) => (
        <label className="check member" key={key}>
          <input
            type="checkbox"
            checked={items.includes(key)}
            onChange={({ target }) =>
              change("group", id, `item.${key}`, (it) => {
                const others = (it.items ?? []).filter((item) => item !== key);
                it.items = target.checked ? [...others, key] : others;
              })
            }
          />
          <span className="grow cut">{block.name}</span>
          <span className="mute">{type}</span>
        </label>
      ))}
    </Section>
  );
}

/** Sections of their own. */
const more: Partial<Record<Kind, (has: Has) => ReactNode>> = {
  otype: ({ root, id }) => <TypeSections {...{ root, id }} />,
  attribute: (has) => <Choices {...has} kind="attribute" />,
  variable: (has) => <Choices {...has} kind="variable" />,
  group: (has) => <GroupMembers {...has} />,
  stat: (has) => <StatisticNumbers {...has} />,
  table: ({ id }) => <TableRows id={id} />,
  currency: ({ id }) => <BaseSection id={id} />,
  database: () => (
    <Section name={text.outside.safety}>
      <p className="mute">{text.outside.safetyAbout}</p>
    </Section>
  ),
  function: ({ root, id }) => {
    const logic = root.model.functions?.[id]?.logic;
    const l = text.logic;
    const isScript = logic && "script" in logic;
    return (
      <Section name={l.section} color="var(--plum)">
        <div className="row">
          <span className="label mute">
            {isScript ? l.isScript : l.added(stepsOf(logic).length)}
          </span>
          <button
            type="button"
            className="button soft"
            onClick={() => set({ popup: { type: "function", id } })}
          >
            {l.edit}
          </button>
        </div>
      </Section>
    );
  },
  schedule: ({ id }) => <WeekSections kind="schedule" id={id} />,
  rate: ({ id }) => <WeekSections kind="rate" id={id} />,
};

function WeekSections(props: { kind: "schedule" | "rate"; id: string }) {
  return (
    <>
      <Section name={text.week.hours} color="var(--work)">
        <ModelHours {...props} />
      </Section>
      <Section name={text.week.singles} color="var(--work)">
        <SingleDates {...props} />
      </Section>
    </>
  );
}

function TypeSections({ root, id }: Has) {
  const type = root.model.entityTypes?.[id];
  const attributes = Object.entries(root.model.attributes ?? {});
  const states = Object.keys(type?.states ?? {}).length;
  return (
    <>
      {attributes.length > 0 && (
        <Section name={t.values} color="var(--work)">
          {attributes.map(([key, it]) => (
            <KindSetting
              key={key}
              label={it.name}
              help={it.notes || text.tips.typeValue}
              field={key}
              of={it}
              value={type?.values?.[key] ?? nothing(it)}
              usual={nothing(it)}
              model={root.model}
              change={(value) => setTypeValue(id, key, value)}
            />
          ))}
        </Section>
      )}
      <Section name={text.states.section} color="var(--plum)">
        <button
          type="button"
          className="button soft"
          onClick={() => set({ popup: { type: "states", of: id } })}
        >
          {states > 0 ? text.states.count(states) : text.states.first}
        </button>
      </Section>
    </>
  );
}

/** How to write it in a formula or in logic. */
export function InFormula({ code }: { code: string | null }) {
  if (!code) return null;
  return (
    <Section name={t.formula}>
      <input
        className="field code"
        readOnly
        aria-label={t.formula}
        title={t.formulaTip}
        value={code}
        onFocus={(event) => event.currentTarget.select()}
      />
    </Section>
  );
}

export function UsedBy({ root, kind, id }: Has & { kind: Kind }) {
  const users = usersOf(root, id);
  const typeOf = (user: { id: string; of: string | null }) => {
    const other = kindOf(root, user.id);
    if (other) return t.one[other];
    const { blocks } = user.of
      ? (root.model.subsystems?.[user.of] ?? {})
      : root.model;
    const settings = blocks?.[user.id]?.settings;
    return settings ? specOf(settings.kind).name : text.link.type;
  };
  return (
    <Section name={t.usedBy}>
      {users.length === 0 && <p className="mute">{t.unused[kind]}</p>}
      {users.map((user) => (
        <button
          key={`${user.of} ${user.id}`}
          type="button"
          className="button user"
          onClick={() => goToUser(user)}
        >
          <span className="grow cut">{nameOfUser(user)}</span>
          <span className="mute">{typeOf(user)}</span>
        </button>
      ))}
    </Section>
  );
}
