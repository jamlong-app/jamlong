# 0002: Luau in the browser

Date: 27 December 2026. Milestone: 0.2. Status: accepted. Luau stays (D14).

## Question

Can Luau, which is C++, run inside the same WASM module as the Rust engine, with errors and limits that never stop the engine?

## Findings

- `mlua` 0.12.3, WASI SDK 34 and `wasm-bindgen` 0.2.131 link into one module. Its start function must run the C++ constructors once. Otherwise the linker wraps every export to run them on each call.
- All eight system calls that the C library imports are answered in Rust. JavaScript provides none.
- Three problems needed a fix, each covered by a test:
  - After a script reached the memory limit, later scripts failed too, because Luau does not collect garbage at the limit.
  - Deeply nested source text overflowed the stack of a Chrome worker and stopped the engine. Node.js has a larger stack and did not show it.
  - Nested calls through built-in functions (`pcall`, `table.sort`, `tostring`) did the same in Safari and Tauri on macOS, whose workers have a 512 KB stack. The limit is now lower, and the same on every platform.
  - The sandbox let one script leave a global variable for the next.
- Both nesting limits are set in our patched copy of Luau (record 0003).
- Luau needs the final WebAssembly exception instructions: Chrome and Edge 137, Firefox 131, Safari 18.4 (https://webassembly.org/features/). Older browsers get a message. These minimums come from published data; only current versions were tested.

- To test Safari's limits without a Mac, run the module in WebKit's `jsc` shell (Ubuntu package `libjavascriptcoregtk-bin`) with `--maxPerThreadStackUsage=524288`. The worst scripts found still pass at 220 KB, of which 148 KB is what any script needs. Safari on ARM needs about three times as much per level: a limit of 100 brackets, which needs 280 KB in `jsc`, overflowed there on some runs. The browser tests therefore run with a quarter of the stack already in use.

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
| macOS | Safari 27.2 | 1.2 M | 132,000 | 278,000 |
| macOS | Tauri, WKWebView | 1.9 M | 92,000 | 251,000 |

In every host, a million calls gave no wrong result, and memory stayed at 17.6 MB.
