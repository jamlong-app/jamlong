# 0003: Determinism

Date: 27 December 2026. Milestone: 0.3. Status: proposed, until CI has run on Windows and macOS.

## Question

Does the same model with the same seed give the same result on every platform, also when it runs scripts?

## Test

`pnpm test:golden` runs the model in `sim_core::determinism` for 10 million events, natively and as WASM, and compares a hash after every 10,000 events with a golden file. Half of its delays come from a script. When two runs differ, it prints the first event that does.

The hash covers the exact delays as well as the events. With event times alone, a planted fault in the maths showed only after 4.9 million events, because times are rounded to nanoseconds. With the delays it shows at event 6,834.

## Findings

Unpatched Luau broke the rule in four ways:

| Cause | Fix |
| :-- | :-- |
| `math.*` and `^` used the C library of each platform. Luau calls these directly, so replacing the functions in a script's environment has no effect | A header of our own, read before every Luau file, which redirects them to the pinned `libm` |
| Tables keyed by tables or functions were ordered by memory address, and `tostring` showed the address | Every object gets a number in order of creation, used in place of its address |
| Weak tables lose entries when garbage is collected, which happens at different moments | Weak tables act as normal ones |
| `math.random` started from a memory address | It draws from the random stream of the block that runs the script. `math.randomseed` is gone |

ARM compilers may also fuse a multiply and an add into one step with a different result. The build turns that off for Luau; Rust never does it by itself.

## Decision

Keep a patched copy of Luau in `vendor/` (3 MB), because the second and third fix need changes inside it. `pnpm vendor:luau` recreates it from the published crate and `vendor/luau0-src.patch`, which must be checked at each Luau update.

## Results

| System | 10 million events |
| :-- | :-- |
| Linux x86-64, native and WASM | Same hash |
| Windows x86-64, native and WASM | Not run yet |
| macOS ARM, native and WASM | Not run yet |
