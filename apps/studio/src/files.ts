// Projects as files (.jamlong is a zip with model.json, layout.json
// and experiments.json) and in
// the browser, so closing the tab never loses work.

import {
  changeableOf,
  type Doc,
  emptyDoc,
  experimentsOf,
  toDoc,
  toFloorData,
  viewOf,
} from "@jamlong/document";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { showValue } from "./runs";
import { get, useStudio } from "./store";
import { text } from "./strings";

const KEY = "jamlong.autosave";
const MAX_BYTES = 32 * 1024 * 1024;
const NAMES = ["model.json", "layout.json", "experiments.json"];

const pretty = (value: unknown) =>
  `${JSON.stringify(sorted(value), null, 2)}\n`;

/** Sorts IDs and keys, so a small change is a small difference between files. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== "object") return value;
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return Object.fromEntries(entries.map(([key, v]) => [key, sorted(v)]));
}

export const pack = ({ model, layout, experiments }: Doc) =>
  zipSync({
    "model.json": strToU8(pretty(model)),
    "layout.json": strToU8(pretty(layout)),
    ...(experiments && { "experiments.json": strToU8(pretty(experiments)) }),
  });

/** Throws a message for the user when the file is not a model. */
export function unpack(bytes: Uint8Array): Doc {
  let files: Record<string, Uint8Array>;
  try {
    // Anything else in the archive is never unpacked.
    files = unzipSync(bytes, {
      filter: ({ name, originalSize }) =>
        NAMES.includes(name) && originalSize <= MAX_BYTES,
    });
  } catch {
    throw new Error(text.files.notAModel);
  }
  const read = (name: string) => {
    const file = files[name];
    try {
      return file && JSON.parse(strFromU8(file));
    } catch {
      throw new Error(text.files.notAModel);
    }
  };
  return check(
    read("model.json"),
    read("layout.json"),
    read("experiments.json"),
  );
}

/**
 * Refuses what the floor cannot draw. The engine checks everything else, and
 * its problems show like those of any model.
 */
function check(
  model: Doc["model"] | undefined,
  layout?: Doc["layout"],
  experiments?: Doc["experiments"],
): Doc {
  if (typeof model?.name !== "string") throw new Error(text.files.notAModel);
  if (model.schemaVersion !== emptyDoc().model.schemaVersion) {
    throw new Error(text.files.otherVersion);
  }
  try {
    const doc = toDoc(model, layout, experiments);
    const ids = Object.keys(model.subsystems ?? {});
    const floors = [doc, ...ids.map((of) => viewOf(doc, [{ copy: "", of }]))];
    const drawn = floors.map((it) => toFloorData(it, null, false, null));
    const [blocks, links] = [
      drawn.flatMap((it) => it.blocks),
      drawn.flatMap((it) => it.links),
    ];
    const numbers = [
      ...blocks.flatMap(({ place: p }) => [p.x, p.y, p.width, p.length]),
      ...links.flatMap(({ points }) => points.flatMap((p) => [p.x, p.y])),
    ];
    const { scenarios, factors } = experimentsOf(doc);
    for (const { values } of scenarios) {
      for (const factor of factors) {
        const found = changeableOf(doc, factor);
        if (found) showValue(values[factor.id], found.spec, doc);
      }
    }
    const names = [
      ...scenarios,
      ...floors.flatMap((it) => Object.values(it.model.blocks)),
      ...Object.values(model.subsystems ?? {}),
      doc.model,
    ].map((it) => it.name);
    if (
      numbers.every(Number.isFinite) &&
      names.every((it) => typeof it === "string")
    ) {
      return doc;
    }
  } catch {
    // Something that a drawing needs is missing.
  }
  throw new Error(text.files.notAModel);
}

export function download() {
  const { root: doc } = get();
  const blob = new Blob([pack(doc)], { type: "application/zip" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${doc.model.name.replace(/[^\p{L}\p{N} _-]/gu, "") || "model"}.jamlong`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export async function pickFile(): Promise<Doc | null> {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".jamlong,.zip";
  const file = await new Promise<File | undefined>((resolve) => {
    input.onchange = () => resolve(input.files?.[0]);
    input.oncancel = () => resolve(undefined);
    input.click();
  });
  if (!file) return null;
  if (file.size > MAX_BYTES) throw new Error(text.files.tooLarge);
  return unpack(new Uint8Array(await file.arrayBuffer()));
}

export function loadAutosave(): Doc | null {
  try {
    const { model, layout, experiments } = JSON.parse(
      localStorage.getItem(KEY) ?? "",
    );
    return check(model, layout, experiments);
  } catch {
    return null;
  }
}

/** Saves shortly after each change, and at once when the page is hidden. */
export function startAutosave() {
  let timer = 0;
  let saved = get().root;
  const save = () => {
    clearTimeout(timer);
    const { root: doc } = get();
    if (doc === saved) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(doc));
      saved = doc;
    } catch {
      useStudio.setState({ notice: text.files.notSaved });
    }
  };
  const stop = useStudio.subscribe(({ root: doc }) => {
    if (doc === saved) return;
    clearTimeout(timer);
    timer = window.setTimeout(save, 300);
  });
  const onHide = () => document.visibilityState === "hidden" && save();
  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", onHide);
  return () => {
    save();
    stop();
    window.removeEventListener("pagehide", save);
    document.removeEventListener("visibilitychange", onHide);
  };
}
