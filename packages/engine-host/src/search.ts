// Finds lines in the log of a run. Two workers do this: the one with the run
// that people watch, and the one that runs it again for older lines.
import { allStates, namesOf, stateName, toDoc } from "@jamlong/document";
import type { StudioRun } from "./generated/wasm/sim_wasm.js";
import type { Crowd, LogLine, LogQuery } from "./index";
import { bitsOf, logKinds } from "./log-kinds";
import { describe, sayState } from "./words";

export interface Ids {
  blocks: string[];
  links: string[];
  /** Of all types. In lines, they come after the links. */
  states: string[];
  crowds: Crowd[];
}

export const elementsOf = ({ blocks, links, states }: Ids) => [
  ...[...blocks, ...links, ...states],
];

/** Names of the elements in a model, by ID. */
export function namesFrom(text: string): Record<string, string> {
  const doc = toDoc(JSON.parse(text));
  const names = namesOf(doc);
  for (const { id } of allStates(doc.model)) {
    names[id] = stateName(doc.model, id) ?? "";
  }
  return names;
}

/** Numbers in groups, from one flat list. */
export function reader(list: ArrayLike<number>) {
  let at = 0;
  const next = () => list[at++] ?? 0;
  const share = () => {
    const value = next();
    return Number.isNaN(value) ? null : value;
  };
  return { next, share, more: () => at < list.length };
}

/** Lines to look at in one go, if words decide which of them fit. */
const PART = 2000;

/**
 * The newest lines first. With `after`, those that follow that line. `isAll` is
 * false if lines that the engine has dropped could belong to them.
 */
export function search(
  run: StudioRun,
  ids: Ids,
  names: Record<string, string>,
  { kinds, element, find, most, number = 0, before, after }: LogQuery,
): { lines: LogLine[]; isAll: boolean } {
  const elements = elementsOf(ids);
  // Populations, and the states of the types that live there.
  const ofAgents = new Set(ids.crowds.flatMap((it) => [it.id, ...it.states]));
  const only = element === null ? -1 : elements.indexOf(element);
  // A subsystem is not in the run itself, but what is inside it is.
  const inside = only < 0 && element !== null ? `${element}/` : "";
  if (!elements.some((id) => id.startsWith(inside))) {
    return { lines: [], isAll: true };
  }
  const bits = bitsOf(kinds);
  const word = find.trim().toLowerCase();
  const [first = 0] = run.lineNumbers();
  const isShort = after === undefined;
  let lines: LogLine[] = [];
  let at = before ?? Number.MAX_SAFE_INTEGER;
  let isOver = false;
  while (!isOver && !(isShort && lines.length >= most)) {
    const size = word || inside || !isShort ? PART : most;
    const part = run.log(at, bits, only, number, size);
    if (part.length === 0) break;
    const { next, more } = reader(part);
    while (more()) {
      const line: LogLine = {
        ...{ line: next(), time: next(), element: elements[next()] ?? "" },
        ...{ kind: logKinds[next()] ?? "enters", number: next() },
        ...{ seconds: next(), load: next() === 1 },
      };
      at = line.line;
      if (after !== undefined && line.line <= after) {
        isOver = true;
        break;
      }
      if (ofAgents.has(line.element)) line.agent = true;
      if (line.kind === "writes") line.text = run.written(line.line) ?? "";
      if (ids.states.includes(line.element)) {
        line.text = sayState(line, names[line.element] ?? "");
      }
      if (!line.element.startsWith(inside)) continue;
      const words = () => `${names[line.element] ?? ""} ${describe(line)}`;
      if (!word || words().toLowerCase().includes(word)) lines.push(line);
      if (isShort && lines.length >= most) break;
    }
    // Only the last ones found are those right after the line.
    if (!isShort && lines.length > most) lines = lines.slice(-most);
  }
  const isAll =
    first === 0 || (isShort ? lines.length >= most : after + 1 >= first);
  return { lines, isAll };
}
