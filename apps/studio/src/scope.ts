// The engine knows every block by one long ID, such as `table1/packing`. The
// open floor has short ones. Here one becomes the other, and nowhere else.

import {
  type Doc,
  findIn,
  type Path,
  prefixOf,
  titleOf,
  viewOf,
  waysOf,
} from "@jamlong/document";
import type { Frame, LiveBlock, Motion } from "@jamlong/engine-host";
import type { Block, Connection } from "@jamlong/schema-types";
import { get, openPath, useStudio } from "./store";

/** The ID that the engine uses for something on the open floor. */
export const fullId = (id: string) => prefixOf(get().path) + id;

/** Opens the floor of something that the engine names, and selects it. */
export function goTo(full: string) {
  const { path, id } = findIn(get().root, full);
  if (prefixOf(path) !== prefixOf(get().path)) openPath(path, id);
  return id;
}

/** Where something is that the engine names: the subsystem around it, and its ID
 * there. Null if this model does not have it. */
export function findPlace(root: Doc, full: string) {
  if (!full) return null;
  const { path, id } = findIn(root, full);
  const { blocks, connections } = viewOf(root, path).model;
  const it: Block | Connection | undefined = blocks[id] ?? connections[id];
  return it ? { of: path.at(-1)?.of ?? null, id, it } : null;
}

/** The name of something that the engine names. */
export const nameOf = (full: string) => titleOf(get().root, full);

const nobody: LiveBlock = {
  ...{ waiting: 0, working: 0, blocked: 0, finished: 0, passed: 0 },
  ...{ busyShare: null, blockedShare: null, waitingTime: null, timed: null },
  ...{ gaveUp: 0, capacity: null, level: 0, averageWaiting: 0 },
};

/** What a frame says about one floor. A subsystem has the sum of its inside. */
export function onFloor(frame: Frame, root: Doc, path: Path): Frame {
  const prefix = prefixOf(path);
  const doc = viewOf(root, path);
  const own = <T>(all: Record<string, T>) =>
    Object.entries(all).flatMap(([id, it]): [string, T][] =>
      id.startsWith(prefix) ? [[id.slice(prefix.length), it]] : [],
    );
  const plain = <T>(all: Record<string, T>) =>
    Object.fromEntries(own(all).filter(([id]) => !id.includes("/")));
  const blocks: Frame["blocks"] = {};
  for (const [id, live] of own(frame.blocks)) {
    const [copy = "", ...inside] = id.split("/");
    if (inside.length === 0) {
      blocks[id] = live;
      continue;
    }
    blocks[copy] ??= { ...nobody };
    const sum = blocks[copy];
    sum.waiting += live.waiting;
    sum.working += live.working + live.blocked;
    sum.finished += live.finished;
    sum.gaveUp += live.gaveUp;
    sum.averageWaiting += live.averageWaiting;
  }
  for (const [copy, { settings }] of Object.entries(doc.model.blocks)) {
    const sum = blocks[copy];
    if (settings.kind !== "subsystem" || !sum || copy in frame.blocks) continue;
    for (const way of waysOf(doc, settings.of, "out")) {
      sum.passed += frame.blocks[`${prefix}${copy}/${way}`]?.passed ?? 0;
    }
  }
  const [links, pools] = [plain(frame.links), plain(frame.pools)];
  return { ...frame, blocks, links, trips: plain(frame.trips), pools };
}

let last: { frame: Frame; root: Doc; path: Path; here: Frame } | null = null;

/** The frame for the open floor. Without subsystems, it is the frame itself. */
export function useLive(): Frame {
  const { frame, root, path } = useStudio();
  if (!root.model.subsystems) return frame;
  if (last?.frame !== frame || last.root !== root || last.path !== path) {
    last = { frame, root, path, here: onFloor(frame, root, path) };
  }
  return last.here;
}

/** The same for what moves. */
export function motionOnFloor(motion: Motion | null, path: Path) {
  const prefix = prefixOf(path);
  if (!motion || !prefix) return motion;
  const own = <T>(all: Record<string, T>) =>
    Object.fromEntries(
      Object.entries(all)
        .filter(([id]) => id.startsWith(prefix))
        .map(([id, it]) => [id.slice(prefix.length), it]),
    );
  // The place in the list counts, so others stay in it without a name.
  const short = (id: string) =>
    id.startsWith(prefix) ? id.slice(prefix.length) : "";
  return {
    ...motion,
    elements: motion.elements.map(short),
    ...{ inUse: own(motion.inUse), staff: own(motion.staff) },
    down: motion.down.map(short),
  };
}
