// The website with live models, on this computer. The studio is not part of it:
// `pnpm build:site` builds both.
import { must } from "./lib.mjs";

await must(process.execPath, ["scripts/build-wasm.mjs"]);
await must("pnpm", ["--filter", "@jamlong/docs", "dev"]);
