// Values that can vary, such as `lognormal(5 min, 2 min)`. The text is all that
// is stored. This finds its parts and writes them again, for the forms; what a
// text means, and what is wrong with it, only the engine says.
import type { Quantity } from "@jamlong/schema-types";
import { baseValue, parseQuantity, round, showQuantity } from "./quantity";

/** Each way to vary, with its function. */
const functions = {
  exponential: "exponential",
  uniform: "uniform",
  triangular: "triangular",
  normal: "normal",
  lognormal: "lognormal",
  gamma: "gamma",
  erlang: "erlang",
  weibull: "weibull",
  poisson: "poisson",
  values: "values",
  whole: "math.random",
} as const;
const counts: Record<string, number> = {
  ...{ exponential: 1, uniform: 2, triangular: 3, normal: 2, lognormal: 2 },
  ...{ gamma: 2, erlang: 2, weibull: 2, poisson: 1, whole: 2 },
};

export type VaryingKind = keyof typeof functions | "constant" | "formula";

const DRAWS = new RegExp(
  `(?<![\\w.])(?:${Object.values(functions).join("|").replace(".", "\\.")})\\s*\\(`,
);

/** The one function that a text is, with its values as they are written. */
export function partsOf(
  text: string,
): { kind: keyof typeof functions; args: string[] } | null {
  const [, name, inner] = /^\s*([a-z][\w.]*)\s*\((.*)\)\s*$/is.exec(text) ?? [];
  const found = Object.entries(functions).find(([, it]) => it === name);
  if (!found || inner === undefined) return null;
  const args = [""];
  let depth = 0;
  for (const letter of inner) {
    if (letter === "(") depth++;
    // The first bracket closed already: a(1) + a(2).
    if (letter === ")" && --depth < 0) return null;
    if (letter === "," && depth === 0) args.push("");
    else args[args.length - 1] += letter;
  }
  const kind = found[0] as keyof typeof functions;
  const all = args.map((it) => it.trim());
  if (depth !== 0 || all.length !== (counts[kind] ?? all.length)) return null;
  return { kind, args: all };
}

export function kindOf(text: string): VaryingKind {
  const found = partsOf(text);
  if (found) return found.kind;
  return DRAWS.test(text) || /(?<![\w.])entity\b/.test(text)
    ? "formula"
    : "constant";
}

export const written = (kind: keyof typeof functions, args: string[]): string =>
  `${functions[kind]}(${args.join(", ")})`;

const read = (text = ""): Quantity | null => parseQuantity(text, null) ?? null;

/** Its average as a quantity, if it is easy to see. */
export function averageOf(text: string): Quantity | null {
  const found = partsOf(text);
  if (!found) return read(text);
  const [first, second] = found.args.map(read);
  if (found.kind !== "uniform") {
    return ["triangular", "values", "whole"].includes(found.kind)
      ? null
      : (first ?? null);
  }
  if (!first || !second) return null;
  return first.unit === second.unit
    ? { value: round((first.value + second.value) / 2), unit: first.unit }
    : { value: (baseValue(first) + baseValue(second)) / 2, unit: "s" };
}

/** What follows from one attribute: `entity.lines * 30 s`. */
export function fromOrder(
  text: string,
): { name: string; each: string | null } | null {
  const [, name, , each] =
    /^\s*(entity\s*(\.\s*\w+|\[\s*"(?:[^"\\]|\\.)*"\s*\]))\s*(?:\*\s*(.+))?$/.exec(
      text,
    ) ?? [];
  if (!name || (each && !read(each))) return null;
  return { name: name.replace(/\s*([.[\]])\s*/g, "$1"), each: each ?? null };
}

/** The value that decides the others: the average, or the usual one. */
const mainAt = (kind: string) =>
  kind === "triangular"
    ? 1
    : ["uniform", "values", "whole"].includes(kind)
      ? null
      : 0;

/** The number that a range of an experiment changes, in its unit. */
export function mainOf(text: string): Quantity | null {
  const found = partsOf(text);
  if (!found) return read(text);
  const at = mainAt(found.kind);
  return at === null ? null : read(found.args[at]);
}

/** The same function with another main value. What it varies grows along. */
export function withMain(text: string, to: Quantity): string {
  const [found, now] = [partsOf(text), mainOf(text)];
  if (!now) return text;
  const next = showQuantity(to);
  if (!found) return next;
  const by = now.value === 0 ? 1 : baseValue(to) / baseValue(now);
  const at = mainAt(found.kind);
  // Those without a unit are a number of steps, and how it ages.
  const args = found.args.map((arg, i) => {
    const old = read(arg);
    if (i === at) return next;
    if (!old || ["erlang", "weibull"].includes(found.kind)) return arg;
    return showQuantity({ ...old, value: round(old.value * by) });
  });
  return written(found.kind, args);
}
