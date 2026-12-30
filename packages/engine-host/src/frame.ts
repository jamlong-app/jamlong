// Gives names to the plain lists of numbers that the engine sends. The worker
// uses this, and so do the tests that compare the screen with the engine.
import type { StudioRun } from "./generated/wasm/sim_wasm.js";
import type { Frame, Motion } from "./index";
import { type Ids, reader } from "./search";

export interface AllIds extends Ids {
  pools: string[];
  types: string[];
  /** How many each state has. */
  arrows: number[];
}

/** What each object, link and pool holds at this moment. */
export function liveOf(
  run: StudioRun,
  ids: AllIds,
): Pick<Frame, "blocks" | "links" | "trips" | "pools" | "states"> {
  const frame: ReturnType<typeof liveOf> = {
    ...{ blocks: {}, links: {}, trips: {}, pools: {} },
  };
  const { next, share } = reader(run.live());
  const heat = reader(run.heat());
  for (const id of ids.blocks) {
    frame.blocks[id] = {
      waiting: next(),
      working: next(),
      blocked: next(),
      finished: next(),
      passed: next(),
      busyShare: share(),
      blockedShare: share(),
      waitingTime: share(),
      averageWaiting: heat.next(),
      timed: share(),
      gaveUp: next(),
      capacity: share(),
      level: next(),
    };
  }
  for (const id of ids.links) frame.links[id] = next();
  for (const id of ids.links) frame.trips[id] = heat.next();
  const used = ids.pools.map(next);
  const shares = ids.pools.map(() => share() ?? 0);
  const sizes = ids.pools.map(next);
  ids.pools.forEach((id, i) => {
    const [size = 0, part = 0] = [sizes[i], shares[i]];
    frame.pools[id] = { used: used[i] ?? 0, share: part, size };
  });
  if (ids.states.length > 0) {
    const all = reader(run.states());
    const now = ids.states.map(all.next);
    frame.states = Object.fromEntries(
      ids.states.map((id, i) => {
        const taken = Array.from({ length: ids.arrows[i] ?? 0 }, all.next);
        return [id, { now: now[i] ?? 0, taken }];
      }),
    );
  }
  return frame;
}

/** Where everybody is, for at most so many. `rate` and `run` are the host's. */
export function motionOf(
  run: StudioRun,
  ids: AllIds,
  most: number,
): Omit<Motion, "rate" | "run"> {
  const values = run.motion(most) as Float32Array<ArrayBuffer>;
  const vehicles = run.vehicles(most) as Float64Array<ArrayBuffer>;
  const { next, share } = reader(run.staff());
  const staff: Record<string, number> = {};
  const inUse: Record<string, number> = {};
  const down: string[] = [];
  for (const id of ids.blocks) {
    const count = share();
    if (count !== null) staff[id] = count;
    if (next() === 1) down.push(id);
  }
  for (const id of ids.pools) {
    inUse[id] = next();
    staff[id] = next();
  }
  return {
    elements: [...ids.blocks, ...ids.links],
    types: [...ids.types, ...ids.states],
    ...{ inUse, staff, down },
    ...{ values, vehicles },
  };
}
