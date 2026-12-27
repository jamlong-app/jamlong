# 0002: Luau in the browser

Date: 27 December 2026. Milestone: 0.2. Status: waiting for the first CI run on all systems.

## Question

Can Luau, which is C++, run inside the same WASM module as the Rust engine, with errors and limits that never stop the engine?

## Findings so far

- `mlua` 0.12.3, WASI SDK 34 and `wasm-bindgen` 0.2.131 link into one module. Its start function must run the C++ constructors once. Otherwise the linker wraps every export to run them on each call.
- All eight system calls that the C library imports are answered in Rust. JavaScript provides none.
- Three problems needed a fix, each covered by a test:
  - After a script reached the memory limit, later scripts failed too, because Luau does not collect garbage at the limit.
  - Deeply nested source text overflowed the stack of a Chrome worker and stopped the engine. Node.js has a larger stack and did not show it.
  - The sandbox let one script leave a global variable for the next.
- The nesting limit is an internal Luau number without a public setter, so `sim-script` writes it through its linker name. A Luau update that renames it breaks the build, not the behaviour.
- Luau needs the final WebAssembly exception instructions: Chrome and Edge 137, Firefox 131, Safari 18.4 (https://webassembly.org/features/). Older browsers get a message.

## Notes for milestone 0.3

- `tostring` of a table or function shows a memory address, which can differ between platforms.
- Weak tables depend on when garbage is collected, which can differ too.
