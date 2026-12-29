// Projects as files (.jamlong is a zip with model.json, layout.json,
// experiments.json and tests.json) and in the browser, so closing the tab never
// loses work.

import {
  changeableOf,
  type Doc,
  experimentsOf,
  parseCsv,
  toDoc,
  toFloorData,
  upgrade,
  VERSION,
  viewOf,
} from "@jamlong/document";
import type { Floor } from "@jamlong/renderer";
import type { DatabaseSystem } from "@jamlong/schema-types";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { loadAssets, saveAssets } from "./assets";
import { dropUnused } from "./drawing";
import { sayValue } from "./experiment";
import { allOf, kinds } from "./parts";
import { get, set, useStudio } from "./store";
import { text } from "./strings";

const KEY = "jamlong.autosave";
const MAX_BYTES = 32 * 1024 * 1024;
const ASSETS = "assets/";
/** Pictures that every browser reads. SVG can hold scripts, so it is not here. */
const PICTURES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};
/** Everything that can be in `assets/`. */
const FILES: Record<string, string> = {
  ...PICTURES,
  glb: "model/gltf-binary",
};
const endingOf = (name: string) => name.split(".").at(-1) ?? "";
const NAMES = ["model.json", "layout.json", "experiments.json", "tests.json"];

const pretty = (value: unknown) =>
  `${JSON.stringify(sorted(value), null, 2)}\n`;

/** Sorts IDs and keys, so a small change is a small difference between files. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== "object") return value;
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return Object.fromEntries(entries.map(([key, v]) => [key, sorted(v)]));
}

export const pack = ({ model, layout, experiments, tests, assets }: Doc) =>
  zipSync({
    "model.json": strToU8(pretty(model)),
    "layout.json": strToU8(pretty(layout)),
    ...(experiments && { "experiments.json": strToU8(pretty(experiments)) }),
    ...(tests && { "tests.json": strToU8(pretty(tests)) }),
    ...Object.fromEntries(
      Object.entries(assets ?? {}).map(([name, url]) => [
        ASSETS + name,
        // Pictures are packed already.
        [bytesOf(url), { level: 0 }] as const,
      ]),
    ),
  });

export const bytesOf = (url: string) =>
  Uint8Array.from(atob(url.split(",")[1] ?? ""), (it) => it.charCodeAt(0));

export function urlOf(name: string, bytes: Uint8Array) {
  let letters = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    letters += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${FILES[endingOf(name)]};base64,${btoa(letters)}`;
}

/** Throws a message for the user when the file is not a model. */
export function unpack(bytes: Uint8Array): Doc {
  let files: Record<string, Uint8Array>;
  try {
    // Anything else in the archive is never unpacked.
    files = unzipSync(bytes, {
      filter: ({ name, originalSize }) =>
        (NAMES.includes(name) || isAsset(name)) && originalSize <= MAX_BYTES,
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
    read("tests.json"),
    Object.fromEntries(
      Object.entries(files)
        .filter(([name]) => isAsset(name))
        .map(([name, bytes]) => [
          name.slice(ASSETS.length),
          urlOf(name, bytes),
        ]),
    ),
  );
}

const isAsset = (name: string) =>
  name.startsWith(ASSETS) && Object.hasOwn(FILES, endingOf(name));

/**
 * Refuses what the floor cannot draw. The engine checks everything else, and
 * its problems show like those of any model.
 */
function check(
  found: Doc["model"] | undefined,
  itsLayout?: Doc["layout"],
  itsExperiments?: Doc["experiments"],
  itsTests?: Doc["tests"],
  assets?: Doc["assets"],
): Doc {
  if (typeof found?.name !== "string") throw new Error(text.files.notAModel);
  const all = {
    ...{ model: found, layout: itsLayout },
    ...{ experiments: itsExperiments, tests: itsTests },
  };
  // Files of an older version open as they are now.
  const { model, layout, experiments, tests } = upgrade(all) as typeof all;
  if (model.schemaVersion !== VERSION) {
    throw new Error(text.files.otherVersion);
  }
  try {
    const all = Object.entries(assets ?? {});
    const isData = ([, url]: [string, string]) =>
      /^data:(image\/(png|jpeg|webp)|model\/gltf-binary);base64,/.test(url);
    const doc = toDoc(
      ...([model, layout, experiments, tests] as const),
      all.length > 0 && all.every(isData) ? assets : null,
    );
    if (!(doc.tests?.tests ?? []).every(({ measure }) => measure?.what)) {
      throw new Error(text.files.notAModel);
    }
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
      ...drawn.flatMap(numbersOn),
    ];
    const { scenarios, factors } = experimentsOf(doc);
    for (const { values } of scenarios) {
      for (const factor of factors) {
        const found = changeableOf(doc, factor);
        if (found) sayValue(found, values[factor.id] ?? found.now, doc);
      }
    }
    const names = [
      ...scenarios,
      ...floors.flatMap((it) => Object.values(it.model.blocks)),
      ...Object.values(model.subsystems ?? {}),
      ...kinds.flatMap((kind) => Object.values(allOf(doc, kind))),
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

/** Every number of what is drawn on a floor. */
const numbersOn = ({ points, paths, areas, measures, picture }: Floor) => [
  ...points.flatMap(({ at }) => [at.x, at.y]),
  ...paths.map((it) => it.width),
  ...[...areas, ...(picture ? [picture] : [])].flatMap((it) => [
    ...[it.x, it.y, it.width, it.length],
  ]),
  ...measures.flatMap(({ from, to }) => [from.x, from.y, to.x, to.y]),
];

const TYPES = {
  jamlong: "application/zip",
  csv: "text/csv;charset=utf-8",
  html: "text/html;charset=utf-8",
};

/** Hands a new file to the person, under a name that every system accepts. */
export function saveAs(
  name: string,
  ending: keyof typeof TYPES,
  parts: BlobPart[],
) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(parts, { type: TYPES[ending] }));
  link.download = `${name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "model"}.${ending}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function download() {
  const { root: doc } = get();
  saveAs(doc.model.name, "jamlong", [pack(doc)]);
}

function pickAll(accept: string, multiple: boolean): Promise<File[]> {
  const input = document.createElement("input");
  Object.assign(input, { type: "file", accept, multiple });
  return new Promise((resolve) => {
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

/** Asks for a file. Null if the person changes their mind. */
async function pick(accept: string): Promise<File | null> {
  const [file] = await pickAll(accept, false);
  if (file && file.size > MAX_BYTES) throw new Error(text.files.tooLarge);
  return file ?? null;
}

export async function pickTable(): Promise<{
  name: string;
  rows: string[][];
} | null> {
  const file = await pick(".csv,.txt,.tsv");
  return file && { name: file.name, rows: parseCsv(await file.text()) };
}

export interface Chosen {
  files: File[];
  /** Reads them as they are now. Only some browsers can. */
  again: (() => Promise<File[]>) | null;
}

type Picker = (options: {
  multiple: boolean;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<{ getFile: () => Promise<File> }[]>;

const DATA = {
  sqlite: [".db", ".sqlite", ".sqlite3", ".db3"],
  csv: [".csv", ".txt", ".tsv"],
} satisfies Record<DatabaseSystem, string[]>;

/** The file of a database, or several files with a table each. */
export async function chooseFiles(
  system: DatabaseSystem,
): Promise<Chosen | null> {
  const multiple = system === "csv";
  const picker = (window as { showOpenFilePicker?: Picker }).showOpenFilePicker;
  if (picker) {
    const accept = {
      [multiple ? "text/csv" : "application/vnd.sqlite3"]: DATA[system],
    };
    const types = [{ description: text.outside.systems[system], accept }];
    try {
      const found = await picker({ multiple, types });
      const again = () => Promise.all(found.map((it) => it.getFile()));
      return { files: await again(), again };
    } catch (error) {
      // The person changed their mind.
      if (error instanceof DOMException && error.name === "AbortError") {
        return null;
      }
      throw error;
    }
  }
  const files = await pickAll(multiple ? DATA.csv.join(",") : "", multiple);
  return files.length > 0 ? { files, again: null } : null;
}

/** More would only fill the storage of the browser. */
const MOST_PIXELS = 2048;

/** A picture as small as it can be, without anything else that was in the file. */
export async function pickPicture() {
  const file = await pick(Object.values(PICTURES).join(","));
  return file && readPicture(file);
}

/** A picture, or a model that still has to be read. */
export async function pickLook() {
  const file = await pick(`${Object.values(PICTURES).join(",")},.glb`);
  if (!file) return null;
  return file.name.toLowerCase().endsWith(".glb")
    ? { model: await file.arrayBuffer() }
    : readPicture(file);
}

async function readPicture(file: File) {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(text.drawing.wrongPicture);
  }
  const { width, height } = bitmap;
  const size = Math.min(1, MOST_PIXELS / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * size));
  canvas.height = Math.max(1, Math.round(height * size));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  // A browser that cannot write WebP gives a PNG.
  const url = canvas.toDataURL("image/webp", 0.85);
  const ending = url.startsWith("data:image/webp") ? "webp" : "png";
  return { url, ending, ratio: height / width };
}

export async function pickFile(): Promise<Doc | null> {
  const file = await pick(".jamlong,.zip");
  return file && unpack(new Uint8Array(await file.arrayBuffer()));
}

export function loadAutosave(): Doc | null {
  try {
    const { model, layout, experiments, tests } = JSON.parse(
      localStorage.getItem(KEY) ?? "",
    );
    return check(model, layout, experiments, tests);
  } catch {
    return null;
  }
}

/** Puts pictures and models back into the project that `loadAutosave` found. */
export async function restoreAssets() {
  const { opened } = get();
  const found = await loadAssets().catch(() => null);
  const now = get();
  if (!found || now.opened !== opened || Object.keys(found).length === 0)
    return;
  const assets = { ...found, ...now.root.assets };
  set({
    root: { ...now.root, assets },
    doc: { ...now.doc, assets },
    past: now.past.map((it) => ({ ...it, assets })),
  });
  // Those that were taken away since.
  dropUnused();
}

/** Saves shortly after each change, and at once when the page is hidden. */
export function startAutosave() {
  let timer = 0;
  let saved = get().root;
  let kept = saved.assets;
  const fail = () => set({ notice: text.files.notSaved });
  const save = () => {
    clearTimeout(timer);
    const { root: doc } = get();
    if (doc === saved) return;
    try {
      const { assets, ...rest } = doc;
      localStorage.setItem(KEY, JSON.stringify(rest));
      saved = doc;
      if (assets === kept) return;
      kept = assets;
      saveAssets(assets ?? {}).catch(fail);
    } catch {
      fail();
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
