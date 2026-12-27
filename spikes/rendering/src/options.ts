// Options come from the address, or from SPIKE_QUERY in the Tauri app.
declare global {
  interface Window {
    __TAURI__?: {
      core: { invoke<T>(command: string, args?: object): Promise<T> };
    };
  }
}

const text = window.__TAURI__
  ? await window.__TAURI__.core.invoke<string>("query")
  : location.search;
const query = new URLSearchParams(text);

/**
 * A short run for machines without a GPU: one load on a small canvas, to show
 * that everything draws. Its frame times mean nothing.
 */
export const smoke = query.has("smoke");
export const seconds = Number(query.get("seconds") ?? (smoke ? 0.3 : 1.5));
export const only = query.get("only")?.split(",");
/** Counts from 1. A page that lost its graphics loads again, see main.ts. */
export const attempt = Number(query.get("attempt") ?? 1);
export const width = smoke ? 960 : 1920;
export const height = smoke ? 540 : 1080;
