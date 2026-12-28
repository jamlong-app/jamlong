// Models and pictures for objects: those that come with Jamlong, and files.
import {
  type ImportAnswer,
  importModel,
  readGlb,
  trianglesOf,
} from "@jamlong/renderer";
import type { Look } from "@jamlong/schema-types";
import { changeLayout, newId } from "./commands";
import { dropUnused } from "./drawing";
import { bytesOf, pickLook, urlOf } from "./files";
import { edit, get, set } from "./store";
import { text } from "./strings";

/** The most triangles, from simple to fine. */
export const details = [1_500, 5_000, 20_000, 200_000] as const;
/** Fine enough for an object that is seen from above. */
const USUAL = 5_000;

/** Files as they came, for this session, to choose another detail. */
const originals = new Map<string, { file: ArrayBuffer; triangles: number }>();

export const originalOf = (file: string) => originals.get(file)?.triangles;

/** How many triangles a saved model has. */
export function countIn(url: string) {
  const shape = readGlb(bytesOf(url));
  return shape && trianglesOf(shape);
}

export function chooseLook(id: string, look: Look | null) {
  changeLayout(id, (it) => {
    if (look) it.look = look;
    else delete it.look;
  });
  dropUnused();
}

export const turnLook = (id: string) =>
  changeLayout(id, ({ look }) => {
    if (!look) return;
    const turn = ((look.turn ?? 0) + 90) % 360;
    if (turn === 0) delete look.turn;
    else look.turn = turn;
  });

function put(id: string, file: string, url: string) {
  edit((doc) => {
    const place = doc.layout.blocks[id];
    if (!place) return;
    doc.assets = { ...doc.assets, [file]: url };
    const { turn } = place.look ?? {};
    place.look = { from: "file", file, ...(turn && { turn }) };
  });
  dropUnused();
}

const nameOf = (ending: string) => `look-${newId()}.${ending}`;

export async function pickOwnLook(id: string) {
  try {
    const found = await pickLook();
    if (!found) return;
    if ("url" in found) {
      const isFleet = get().doc.model.blocks[id]?.settings.kind === "fleet";
      if (isFleet) return set({ notice: text.look.needsModel });
      return put(id, nameOf(found.ending), found.url);
    }
    await bringIn(id, found.model, USUAL);
  } catch (error) {
    set({ notice: (error as Error).message });
  }
}

/** Makes the model of an object simpler, or finer if its file is still here. */
export async function changeDetail(id: string, file: string, most: number) {
  const saved = get().root.assets?.[file];
  const original = originals.get(file)?.file;
  const from = original ?? (saved && bytesOf(saved).slice().buffer);
  if (from) await bringIn(id, from, most);
}

async function bringIn(id: string, model: ArrayBuffer, most: number) {
  set({ notice: text.look.reading });
  const answer: ImportAnswer = await importModel({ file: model, most });
  // Somebody may have opened another model in the meantime.
  if (!get().doc.layout.blocks[id]) return set({ notice: "" });
  if ("error" in answer) return set({ notice: text.look[answer.error] });
  const file = nameOf("glb");
  originals.set(file, { file: model, triangles: answer.before });
  put(id, file, urlOf(file, answer.file));
  const { triangles, before } = answer;
  set({
    notice: triangles < before ? text.look.report(triangles, before) : "",
  });
}
