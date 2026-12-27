# 0002: Luau in the browser

Date: 27 December 2026. Milestone: 0.2. Status: waiting for Safari and Tauri on macOS.

## Question

Can Luau, which is C++, run inside the same WASM module as the Rust engine, with errors and limits that never stop the engine?

## Findings so far

- `mlua` 0.12.3, WASI SDK 34 and `wasm-bindgen` 0.2.131 link into one module. Its start function must run the C++ constructors once. Otherwise the linker wraps every export to run them on each call.
- All eight system calls that the C library imports are answered in Rust. JavaScript provides none.
- Three problems needed a fix, each covered by a test:
  - After a script reached the memory limit, later scripts failed too, because Luau does not collect garbage at the limit.
  - Deeply nested source text overflowed the stack of a Chrome worker and stopped the engine. Node.js has a larger stack and did not show it.
  - Nested calls through built-in functions (`pcall`, `table.sort`, `tostring`) did the same in Safari and Tauri on macOS, whose workers have a 512 KB stack. The new limit is a compiler setting in `.cargo/config.toml`, the same on every platform.
  - The sandbox let one script leave a global variable for the next.
- The nesting limit is an internal Luau number without a public setter, so `sim-script` writes it through its linker name. A Luau update that renames it breaks the build, not the behaviour.
- Luau needs the final WebAssembly exception instructions: Chrome and Edge 137, Firefox 131, Safari 18.4 (https://webassembly.org/features/). Older browsers get a message.

- To test Safari's limits without a Mac, run the module in WebKit's `jsc` shell (Ubuntu package `libjavascriptcoregtk-bin`) with `--maxPerThreadStackUsage=524288`. The worst scripts found still pass at 288 KB.

## Results

Release build, GitHub runners, 27 December 2026. Runners differ in speed, so compare within a row's system only. Module size: 1.6 MB, 0.5 MB compressed.

| System | Host | Formula, calls/s | 200-step loop, calls/s | Text from JavaScript, calls/s |
| :-- | :-- | --: | --: | --: |
| Linux | Chrome 159 | 3.6 M | 141,000 | 256,000 |
| Linux | Firefox 162 | 2.3 M | 120,000 | 246,000 |
| Linux | Tauri, WebKitGTK 2.52 | 3.0 M | 145,000 | 281,000 |
| Windows | Chrome 159 | 6.3 M | 222,000 | 385,000 |
| Windows | Firefox 162 | 4.9 M | 238,000 | 392,000 |
| Windows | Tauri, WebView2 158 | 6.0 M | 221,000 | 387,000 |
| macOS | Chrome 159 | 4.0 M | 116,000 | 262,000 |
| macOS | Safari 27.2 | pending | pending | pending |
| macOS | Tauri, WKWebView | pending | pending | pending |

In each host with figures, a million calls gave no wrong result, and memory stayed at 17.6 MB.

## Notes for milestone 0.3

- `tostring` of a table or function shows a memory address, which can differ between platforms.
- Weak tables depend on when garbage is collected, which can differ too.
