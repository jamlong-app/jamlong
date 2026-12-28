/** What the worker gets: a .glb file, and how many triangles it may have. */
export interface ImportRequest {
  file: ArrayBuffer;
  most: number;
}

export type ImportAnswer =
  | { file: Uint8Array; triangles: number; before: number }
  /** `packed`: in a way that cannot be read here. */
  | { error: "wrong" | "packed" | "large" };

/** Rewrites a .glb file with at most about so many triangles. */
export function importModel(request: ImportRequest): Promise<ImportAnswer> {
  const worker = new Worker(new URL("./importer.worker.ts", import.meta.url), {
    type: "module",
  });
  return new Promise<ImportAnswer>((resolve) => {
    worker.onmessage = ({ data }: MessageEvent<ImportAnswer>) => resolve(data);
    worker.onerror = () => resolve({ error: "wrong" });
    worker.postMessage(request);
  }).finally(() => worker.terminate());
}
