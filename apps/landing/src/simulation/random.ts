/** Numbers from 0 to 1, always the same ones for a seed (mulberry32). */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A time that is often short and sometimes long (exponential). */
export const often = (draw: () => number, mean: number) =>
  -Math.log(1 - draw()) * mean;

/** How many wait, from each change on: [minute, number waiting]. */
export type Line = [minute: number, waiting: number][];

/** The line over time, from when people joined it (+1) and left it (-1). */
export function lineOf(moves: Line): { line: Line; most: number } {
  const line: Line = [[0, 0]];
  let waiting = 0;
  let most = 0;
  for (const [minute, change] of moves.sort(
    (a, b) => a[0] - b[0] || a[1] - b[1],
  )) {
    waiting += change;
    most = Math.max(most, waiting);
    line.push([minute, waiting]);
  }
  return { line, most };
}
