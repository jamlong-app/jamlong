// A model inside a link, so the website can open a copy of it in the studio.
import { upgrade } from "@jamlong/document";
import type {
  ExperimentsDocument,
  LayoutDocument,
  ModelDocument,
  TestsDocument,
} from "@jamlong/schema-types";

const KEY = "open=";
interface Shared {
  model: ModelDocument;
  layout: LayoutDocument;
  experiments?: ExperimentsDocument;
  tests?: TestsDocument;
}

/** It goes after the #, which browsers never send to a server. */
export function toHash({ model, layout, experiments, tests }: Shared): string {
  const bytes = new TextEncoder().encode(
    JSON.stringify({ model, layout, experiments, tests }),
  );
  const text = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  const safe = btoa(text).replaceAll("+", "-").replaceAll("/", "_");
  return `#${KEY}${safe.replace(/=+$/, "")}`;
}

/** Null if the address holds no model, or one that cannot be read. */
export function fromHash(hash: string): Shared | null {
  if (!hash.startsWith(`#${KEY}`)) return null;
  const safe = hash.slice(KEY.length + 1);
  try {
    const text = atob(safe.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(text, (letter) => letter.charCodeAt(0));
    const { model, layout, experiments, tests } = JSON.parse(
      new TextDecoder().decode(bytes),
    );
    if (!model || !layout) return null;
    // Old links stay good.
    return upgrade({ model, layout, experiments, tests }) as unknown as Shared;
  } catch {
    return null;
  }
}
