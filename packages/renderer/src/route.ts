// The shortest way over the paths of a floor. The same rules as
// crates/sim-compiler/src/route.rs, which measures it: both are tested with the
// same fixture.
import type { FloorPlan, Point } from "@jamlong/schema-types";

interface Way {
  from: number;
  to: number;
  oneWay: boolean;
}

/** The place on a path that is nearest to somewhere beside it. */
interface Access {
  way: Way;
  /** How far along the path, from 0 to 1. */
  share: number;
  at: Point;
}

interface Network {
  points: Point[];
  ways: Way[];
  /** From each point: the next one, and how far it is. */
  next: [number, number][][];
  /** Ways that were asked for before. */
  known: Map<string, Point[] | null>;
}

const far = (a: Point, b: Point) => {
  const [x, y] = [b.x - a.x, b.y - a.y];
  return Math.sqrt(x * x + y * y);
};

const byId = <T>(all: Record<string, T> = {}) =>
  Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1));

// A floor is a new object after each change, so an old answer is never used.
const networks = new WeakMap<FloorPlan, Network>();

function networkOf(plan: FloorPlan): Network {
  const old = networks.get(plan);
  if (old) return old;
  const list = byId(plan.points);
  const index = new Map(list.map(([id], i) => [id, i]));
  const points = list.map(([, { x, y }]) => ({ x, y }));
  const ways = byId(plan.paths).flatMap(([, path]) => {
    const [from, to] = [index.get(path.from), index.get(path.to)];
    return from === undefined || to === undefined || from === to
      ? []
      : [{ from, to, oneWay: path.oneWay ?? false }];
  });
  const next: Network["next"] = points.map(() => []);
  for (const { from, to, oneWay } of ways) {
    const step = far(points[from] as Point, points[to] as Point);
    next[from]?.push([to, step]);
    if (!oneWay) next[to]?.push([from, step]);
  }
  const network = { points, ways, next, known: new Map() };
  networks.set(plan, network);
  return network;
}

/** The nearest place on the straight line from a to b, and how far along it is. */
export function nearestOn(p: Point, a: Point, b: Point) {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const size = x * x + y * y;
  const share =
    size > 0
      ? Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / size))
      : 0;
  return { share, at: { x: a.x + share * x, y: a.y + share * y } };
}

function access({ points, ways }: Network, p: Point): Access | null {
  let best: Access | null = null;
  let least = Number.POSITIVE_INFINITY;
  for (const way of ways) {
    const [a, b] = [points[way.from] as Point, points[way.to] as Point];
    const near = nearestOn(p, a, b);
    const distance = far(p, near.at);
    if (distance < least) [best, least] = [{ way, ...near }, distance];
  }
  return best;
}

/**
 * Straight to the nearest path, over the paths, and straight to the goal. Null
 * if no path leads there.
 */
export function route(plan: FloorPlan, from: Point, to: Point): Point[] | null {
  const network = networkOf(plan);
  const key = `${from.x} ${from.y} ${to.x} ${to.y}`;
  let line = network.known.get(key);
  if (line === undefined) {
    line = find(network, from, to);
    network.known.set(key, line);
  }
  return line;
}

function find(network: Network, from: Point, to: Point): Point[] | null {
  const [start, goal] = [access(network, from), access(network, to)];
  if (!start || !goal) return null;
  const line = [from, start.at];
  const { way } = start;
  if (way !== goal.way || (way.oneWay && goal.share < start.share)) {
    const between = search(network, start, goal);
    if (!between) return null;
    line.push(...between);
  }
  line.push(goal.at, to);
  return line.filter((p, i) => {
    const before = line[i - 1];
    return !before || before.x !== p.x || before.y !== p.y;
  });
}

/** The points on the way (Dijkstra). */
function search(
  { points, next }: Network,
  start: Access,
  goal: Access,
): Point[] | null {
  const at = (i: number) => points[i] as Point;
  const best = points.map(() => Number.POSITIVE_INFINITY);
  const before: (number | undefined)[] = [];
  const open = new Set<number>();
  const enter = (point: number) => {
    best[point] = far(start.at, at(point));
    open.add(point);
  };
  enter(start.way.to);
  // At the point itself, every other path there is open as well.
  if (!start.way.oneWay || start.share === 0) enter(start.way.from);
  const last = goal.way;
  let end = -1;
  let least = Number.POSITIVE_INFINITY;
  while (open.size > 0) {
    let point = -1;
    let now = Number.POSITIVE_INFINITY;
    for (const it of open) {
      const its = best[it] as number;
      if (its < now || (its === now && it < point)) [point, now] = [it, its];
    }
    if (point < 0 || least <= now) break;
    open.delete(point);
    const isEnd =
      point === last.from ||
      (point === last.to && (!last.oneWay || goal.share === 1));
    const all = now + far(at(point), goal.at);
    if (isEnd && all < least) [end, least] = [point, all];
    for (const [to, step] of next[point] ?? []) {
      if (now + step < (best[to] as number)) {
        best[to] = now + step;
        before[to] = point;
        open.add(to);
      }
    }
  }
  if (end < 0) return null;
  const line: Point[] = [];
  for (let i: number | undefined = end; i !== undefined; i = before[i]) {
    line.unshift(at(i));
  }
  return line;
}
