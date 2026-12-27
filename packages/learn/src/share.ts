// A model inside a link, so the website can open a copy of it in the studio.
import type { LayoutDocument, ModelDocument } from "@jamlong/schema-types";

const KEY = "open=";
interface Shared {
  model: ModelDocument;
  layout: LayoutDocument;
}

/** It goes after the #, which browsers never send to a server. */
export function toHash({ model, layout }: Shared): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ model, layout }));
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
    const { model, layout } = JSON.parse(new TextDecoder().decode(bytes));
    return model && layout ? { model, layout } : null;
  } catch {
    return null;
  }
}
