import { canRunEngine, oldBrowserMessage } from "./browser-support";
import init, { selfCheckHash } from "./generated/wasm/sim_wasm.js";

export type EngineReply =
  { ok: true; hash: string } | { ok: false; error: string };

const reply = (message: EngineReply) => self.postMessage(message);

if (canRunEngine()) {
  init().then(
    () => reply({ ok: true, hash: selfCheckHash() }),
    (error: unknown) =>
      reply({ ok: false, error: `The engine failed to load: ${error}` }),
  );
} else {
  reply({ ok: false, error: oldBrowserMessage });
}
