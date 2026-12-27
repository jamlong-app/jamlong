// Builds the engine for the browser: Rust and Luau's C++ in one WASM module.
// Installs the pinned tools first if they are missing, so it works from a clean clone.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { bootstrap } from "./bootstrap.mjs";
import { must, root } from "./lib.mjs";
import { toolPath, wasiSdkDir } from "./tools.mjs";

const target = "wasm32-unknown-unknown";
const outDir = join(root, "apps/studio/src/generated/wasm");

if (!existsSync(wasiSdkDir) || !hasTool("wasm-bindgen")) await bootstrap();

function hasTool(name) {
  try {
    return Boolean(toolPath(name));
  } catch {
    return false;
  }
}

// Settings from tests/wasm/setup.sh in the mlua repository, version 0.12.3.
const exe = process.platform === "win32" ? ".exe" : "";
const bin = (name) => join(wasiSdkDir, "bin", name + exe);
const lib = join(wasiSdkDir, "share/wasi-sysroot/lib/wasm32-wasip1");
const env = {
  CC_wasm32_unknown_unknown: bin("clang"),
  CXX_wasm32_unknown_unknown: bin("clang++"),
  AR_wasm32_unknown_unknown: bin("llvm-ar"),
  CXXSTDLIB_wasm32_unknown_unknown: "c++",
  CFLAGS_wasm32_unknown_unknown: "--target=wasm32-wasip1",
  LUAU_CXXFLAGS:
    "-DLUAI_MAXCCALLS=50 --target=wasm32-wasip1 -fexceptions -fwasm-exceptions -mllvm -wasm-use-legacy-eh=false",
  // The encoded form allows spaces in the path to this folder.
  CARGO_ENCODED_RUSTFLAGS: [
    `-Lnative=${join(lib, "eh")}`,
    `-Lnative=${lib}`,
    "-lstatic=c++abi",
    "-lstatic=unwind",
    "-lstatic=wasi-emulated-process-clocks",
    "-lstatic=c",
  ].join("\x1f"),
};

await must(
  "cargo",
  ["build", "--release", "--package", "sim-wasm", "--target", target],
  { env },
);
await must(toolPath("wasm-bindgen"), [
  "--target",
  "web",
  "--out-dir",
  outDir,
  join(root, `target/${target}/release/sim_wasm.wasm`),
]);

// A browser has no system calls, so none may be left for JavaScript to provide.
const wasm = readFileSync(join(outDir, "sim_wasm_bg.wasm"));
const missing = WebAssembly.Module.imports(new WebAssembly.Module(wasm))
  .filter(({ module }) => module.startsWith("wasi"))
  .map(({ name }) => name);
if (missing.length > 0) {
  throw new Error(
    `Add to system_calls in crates/sim-script/src/browser.rs: ${missing.join(", ")}`,
  );
}
