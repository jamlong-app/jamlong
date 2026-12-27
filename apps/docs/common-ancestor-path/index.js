// The deepest folder that holds all paths. Astro needs a package of this name
// whose licence is not on our list (CLAUDE.md, invariant 10), so this is our own.
import { parse, resolve, sep } from "node:path";
export function commonAncestorPath(...paths) {
  const [first = [], ...rest] = paths.map((p) => resolve(p).split(sep));
  let n = 0;
  while (n < first.length && rest.every((parts) => parts[n] === first[n])) n++;
  if (n === 0) return null;
  return first.slice(0, n).join(sep) || parse(resolve(paths[0])).root;
}
