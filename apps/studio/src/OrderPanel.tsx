// The order that somebody follows: what it is, where it is, and what happened to
// it since it was created.

import {
  around,
  findState,
  periodOf,
  round,
  showClock,
  showDuration,
} from "@jamlong/document";
import { describe, type LogLine } from "@jamlong/engine-host";
import type { EntityType } from "@jamlong/schema-types";
import { useEffect, useRef, useState } from "react";
import { goToLine } from "./BottomPanel";
import {
  events,
  hasStop,
  isOfAgents,
  journeyOf,
  showInOutput,
  toggleStop,
  unfollow,
} from "./follow";
import { goTo, nameOf } from "./scope";
import { useStudio } from "./store";
import { text } from "./strings";

const f = text.follow;

/** A state with those around it, from outside to inside. */
const stateIn = (type: EntityType | undefined, id: string) => {
  const states = type?.states ?? {};
  const path = [id, ...around(states, id)].reverse();
  return path.map((it) => states[it]?.name ?? it).join(" › ");
};

export function OrderPanel({ number }: { number: number }) {
  const { root, about, frame, stops } = useStudio();
  const [journey, setJourney] = useState<LogLine[]>([]);
  const isBusy = useRef(false);
  // Skips frames while an answer is on its way. The next one asks again.
  useEffect(() => {
    if (isBusy.current) return;
    isBusy.current = true;
    journeyOf(number).then((lines) => {
      isBusy.current = false;
      setJourney(lines);
    });
  }, [number, frame]);
  const { start } = periodOf(root.model.run);
  const { attributes = {}, entityTypes = {} } = root.model;
  const stop = { number, kinds: events };
  const isLoad = about?.load ?? journey.at(-1)?.load ?? false;
  const ofState = findState(root.model, journey.at(-1)?.element ?? "")?.of;
  const type = about?.type ?? ofState;
  const isAgent = !isLoad && type != null && isOfAgents(type);
  const title = (isAgent ? f.agent : isLoad ? f.load : f.order)(number);
  const facts: [string, string][] = [];
  if (about) {
    const { type, state, rush, created, seen } = about;
    if (type) facts.push([f.type, entityTypes[type]?.name ?? type]);
    if (state) facts.push([f.state, stateIn(entityTypes[type ?? ""], state)]);
    if (rush) facts.push([f.rush, f.yes]);
    facts.push([f.created, showClock(start + created)]);
    facts.push([f.age, showDuration(Math.max(0, frame.time - created))]);
    facts.push([
      f.where,
      seen
        ? f.places[isAgent ? "agent" : seen.place](nameOf(seen.element))
        : f.inLoad,
    ]);
    for (const [id, value] of Object.entries(about.attributes)) {
      const { name = id, measures } = attributes[id] ?? {};
      const say =
        measures === "time"
          ? showDuration(value)
          : `${round(Number(value.toPrecision(4)))}`;
      facts.push([name, say]);
    }
  }
  return (
    <aside className="panel details" aria-label={text.panels.details}>
      <div className="panel-head">
        <h2>
          <span className="cut">{title}</span>
          <span className="mute">{f.following}</span>
        </h2>
        <button
          type="button"
          className="button"
          aria-label={f.unfollow}
          title={f.unfollow}
          onClick={unfollow}
        >
          ✕
        </button>
      </div>
      {about ? (
        <dl className="facts order-facts" aria-label={text.facts.label}>
          {facts.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mute rows">{journey.length > 0 ? f.left : f.notThere}</p>
      )}
      <div className="rows">
        <label className="check">
          <input
            type="checkbox"
            checked={hasStop(stops, stop)}
            onChange={() => toggleStop(stop)}
          />
          {f.stopNext}
        </label>
        <button
          type="button"
          className="button soft"
          onClick={() => showInOutput(number)}
        >
          {f.output}
        </button>
      </div>
      <h3 className="journey-head">{f.journey}</h3>
      <ol className="journey" aria-label={f.journey}>
        {journey.map((line) => (
          <li key={line.line}>
            <button
              type="button"
              className="line"
              title={text.output.goTo}
              onClick={() => {
                if (!findState(root.model, line.element)) goTo(line.element);
                goToLine(line);
              }}
            >
              <span className="mute">{showClock(start + line.time)}</span>
              <span>
                <strong>{nameOf(line.element)}</strong>
                <br />
                {describe(line)}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </aside>
  );
}
