import {
  type Doc,
  isShown,
  messagesIn,
  settingOf,
  specOf,
} from "@jamlong/document";
import type { LogicStep, Settings } from "@jamlong/schema-types";
import { useEffect, useRef } from "react";
import type { Chosen } from "./LogicEditor";
import {
  BOX,
  canSend,
  canTakeTime,
  chartOf,
  type Fixed,
  flowOf,
  hooks,
  newStep,
  numbered,
  populationsAt,
  type Site,
  type Spot,
  type StepKind,
  type Steps,
  sayMoment,
  sayStep,
  valuesAt,
} from "./logic";
import { showValue } from "./runs";
import { text } from "./strings";

const l = text.logic;

/** White text is readable on all of these. */
const colors: Record<StepKind, string> = {
  if: "#8f4068",
  set: "#2a6cad",
  count: "#2f7543",
  record: "#2f7543",
  print: "#2f7543",
  send: "#a8491c",
  wait: "#1f7070",
  seize: "#1f7070",
  release: "#1f7070",
  call: "#5c4a9e",
  give: "#5c4a9e",
  message: "#a8491c",
  move: "#1f7070",
  create: "#a8491c",
  remove: "#a8491c",
};

/** The moments of a kind of object, and what steps there can do. */
export const allPlaces = (site: Site) =>
  hooks
    .filter((hook) => flowOf(site).some((it) => it.hook === hook))
    .map((hook) => ({ hook, takesTime: canTakeTime(site, hook) }));

/** The settings that decide about a built-in step, in a few words. */
export function settingsOf(of: Fixed, settings: Settings, doc: Doc) {
  const spec = specOf(settings.kind);
  return of.settings.flatMap((key) => {
    const it = spec.settings.find((s) => s.key === key);
    if (!it || !isShown(it, settings)) return [];
    return [
      { name: it.label, value: showValue(settingOf(settings, key), it, doc) },
    ];
  });
}

/** The logic as a flowchart, from top to bottom. */
export function ProcessDiagram(props: {
  site: Site;
  steps: Steps;
  chosen: Chosen;
  setChosen: (chosen: Chosen) => void;
  /** Numbers of the steps with an error. */
  wrong: number[];
  /** As in `Trial.branches`. */
  counts: number[];
}) {
  const { site, steps, chosen, setChosen, wrong, counts } = props;
  const { doc } = site;
  const flow = flowOf(site);
  const settings = "id" in site ? doc.model.blocks[site.id]?.settings : null;
  const all = numbered(steps);
  const chart = chartOf(flow, steps);
  const area = useRef<HTMLDivElement>(null);
  /** The counts before these: a side that grew was just taken. */
  const before = useRef<number[]>([]);
  const last = before.current;
  useEffect(() => {
    before.current = counts;
  }, [counts]);
  // Arrives with the middle in view, or at the step that a message is about.
  useEffect(() => {
    const it = area.current;
    if (it) it.scrollLeft = (it.scrollWidth - it.clientWidth) / 2;
    it?.querySelector("[aria-pressed=true]")?.scrollIntoView({
      block: "center",
    });
  }, []);

  const say = (n: number) => {
    const it = all[n - 1];
    return it ? sayStep(it.step, valuesAt(site, it.hook), doc) : "";
  };
  const isSame = (a: Spot, b: Spot) =>
    a.hook === b.hook &&
    a.index === b.index &&
    a.inside === b.inside &&
    a.side === b.side;
  /** Tells where a + is to those who cannot see it. */
  const placeOf = ({ hook, inside, side, index }: Spot) => {
    const around = inside ? all[inside - 1]?.step : undefined;
    const own = around?.do === "if" ? around[side ?? "yes"] : steps[hook];
    const list = all.filter((it) => it.list === own);
    const above = list[index - 1];
    if (above) return l.after(say(above.n));
    if (inside) return `${say(inside)} ${l.first(l[side ?? "yes"])}`;
    return sayMoment(site, hook);
  };
  return (
    <div className="diagram" ref={area}>
      <div
        className="chart-area"
        role="presentation"
        style={{ width: chart.width, height: chart.height }}
        onPointerDown={(event) =>
          event.target === event.currentTarget && setChosen(null)
        }
      >
        <svg aria-hidden="true" width={chart.width} height={chart.height}>
          <path d={chart.lines} className="wire" />
          <path d={chart.tips} className="tip-of-wire" />
        </svg>
        {chart.boxes.map(({ x, y, n, builtIn }) => {
          const place = { left: x, top: y, ...BOX };
          if (builtIn) {
            const index = flow.indexOf(builtIn);
            const facts = settings ? settingsOf(builtIn, settings, doc) : [];
            const isEnd = index === 0 || index === flow.length - 1;
            return (
              <button
                key={builtIn.name}
                type="button"
                className={`step own ${isEnd ? "end" : ""}`}
                style={place}
                aria-pressed={
                  chosen !== null &&
                  "builtIn" in chosen &&
                  chosen.builtIn === index
                }
                onClick={() => setChosen({ builtIn: index })}
              >
                <strong className="cut">{builtIn.name}</strong>
                {facts.length > 0 && (
                  <span className="cut">
                    {facts.map((it) => it.value).join(", ")}
                  </span>
                )}
              </button>
            );
          }
          const step = all[(n ?? 0) - 1]?.step;
          if (!step || !n) return null;
          return (
            <button
              key={`step ${n}`}
              type="button"
              className={`step ${step.do === "if" ? "decision" : ""} ${wrong.includes(n) ? "is-wrong" : ""}`}
              style={{ ...place, background: colors[step.do] }}
              aria-pressed={
                chosen !== null && "step" in chosen && chosen.step === n
              }
              aria-invalid={wrong.includes(n)}
              title={say(n)}
              onClick={() => setChosen({ step: n })}
            >
              <span className="two-lines">{say(n)}</span>
            </button>
          );
        })}
        {chart.adds.map(({ x, y, spot }) => (
          <button
            key={`${spot.hook} ${spot.inside} ${spot.side} ${spot.index}`}
            type="button"
            className="add-step"
            style={{ left: x, top: y }}
            aria-label={l.addAt(placeOf(spot))}
            title={l.addHere}
            aria-pressed={
              chosen !== null && "spot" in chosen && isSame(chosen.spot, spot)
            }
            onClick={() => setChosen({ spot })}
          >
            +
          </button>
        ))}
        {chart.tags.map(({ x, y, n, side }) => {
          const at = n * 2 + (side === "yes" ? 0 : 1);
          const count = counts[at];
          const isNow = last.length > 0 && (count ?? 0) > (last[at] ?? 0);
          return (
            <span
              key={`${n} ${side}`}
              className={`tag ${side} ${isNow ? "now" : ""}`}
              style={{ left: x, top: y }}
              data-testid={`branch-${n}-${side}`}
            >
              {l[side]} {count}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** What can be added at one place. */
export function StepPicker(props: {
  site: Site;
  spot: Spot;
  insert: (step: LogicStep) => void;
}) {
  const { site, spot, insert } = props;
  const list: StepKind[] = ["if", "set"];
  if (canSend(site, spot.hook)) list.push("send");
  if (canTakeTime(site, spot.hook)) list.push("wait", "seize", "release");
  list.push("count", "record", "print");
  const { functions = {} } = site.doc.model;
  if (Object.keys(functions).length > 0) list.push("call");
  if (messagesIn(site.doc.model).length > 0) list.push("message");
  if (populationsAt(site).length > 0) list.push("move", "create", "remove");
  if (spot.hook === "function") list.push("give");
  return (
    <>
      <h3>{l.addHere}</h3>
      <p className="mute">{sayMoment(site, spot.hook)}</p>
      {list.map((it) => (
        <button
          key={it}
          type="button"
          className="word"
          onClick={() => insert(newStep(it, site))}
        >
          <span>
            <span className="swatch" style={{ background: colors[it] }} />{" "}
            <strong>{l.kinds[it]}</strong>
          </span>
          <span className="mute">{l.about[it]}</span>
        </button>
      ))}
    </>
  );
}
