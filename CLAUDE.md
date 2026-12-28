# Jamlong

From Thai *จำลอง*, "to simulate". Write the name as "Jamlong" in text and `jamlong` in commands, packages and URLs. Website: jamlong.app.

Open-source multimethod simulation platform (discrete-event, agent-based, system dynamics, and hybrids of the three) with 2D/3D animation. One codebase ships as an offline web app, a desktop app and a CLI. Licence: AGPL-3.0-only; the file format (`sim-schema`, `schema-types`), templates, examples and domain packs are MIT OR Apache-2.0 (ADR 0006).

First target user: a logistics or manufacturing analyst who can build a warehouse model without writing code.

## Read before you work

| When you are about to... | Read |
| :-- | :-- |
| Start any session, or pick the next task | `docs/ROADMAP.md`: work only on the current milestone |
| Touch a crate, the schema, workers, rendering or results | `docs/ARCHITECTURE.md`: the matching section |
| Add or change anything the user sees | `docs/STUDIO_FEATURES.md`, `docs/UX.md`, the agreed design in `docs/design/`, and the part's entry and name in `docs/design/COMPONENTS.md` |
| Install tools, or fix a missing-tool or PATH problem | `docs/SETUP.md` |
| Finish any user-visible feature, or write a lesson, guide or reference page | `docs/DOCUMENTATION.md` |
| Decide whether a feature is in scope, or where it lands | `docs/FEATURES.md` |

If code and docs disagree, stop and say so. Change a numbered decision (D1, D2...) only with the user's agreement, and edit `docs/ARCHITECTURE.md` in the same commit.

## Where code goes

```text
crates/
  sim-schema/       Model document types, JSON Schema, migrations
  sim-compiler/     Document -> validated, flattened runtime model + diagnostics
  sim-core/         Clock, event queue, RNG, entities, block and motion kernels
  sim-script/       Luau host (through `mlua`): expressions and hooks, limits, API surface
  sim-stats/        KPIs, warm-up, confidence intervals, comparisons
  sim-experiments/  Replications, sweeps, optimisation (scheduler-agnostic)
  sim-wasm/         wasm-bindgen bridge; thin
  sim-cli/          Headless runner; thin
apps/
  studio/           React app (also the PWA)
  desktop/          Tauri v2 shell; thin
  docs/             Astro Starlight documentation with live models
  landing/          The front page of jamlong.app, static; nothing else in it
packages/
  document/         A model and its layout in TypeScript: reading, defaults, units
  engine-host/      EngineHost interface: Worker and Tauri implementations
  renderer/         Three.js scene for both 2D and 3D; no React
  schema-types/     GENERATED from sim-schema
  learn/            Lesson runner and interactive documentation components
  domain-packs/     Composite blocks as data: warehousing, manufacturing...
examples/           Runnable models; every one is a regression test
vendor/             Luau with our patch; see its README before changing it
spikes/             Throwaway experiments from Phase 0; nothing may depend on them
```

Crates keep the short `sim-` prefix inside the workspace. npm packages use the `@jamlong/` scope. The CLI binary is `jamlong`.

Dependencies point one way. `sim-core` uses `sim-script` and `sim-stats`, and never sees the document format. `sim-compiler` uses `sim-schema` and `sim-core`. `sim-experiments` uses `sim-compiler` and `sim-core`. Hosts (`sim-wasm`, `sim-cli`, `desktop`) sit on top. Create a crate or package when its milestone needs it, not before.

## Invariants

1. **Engine purity.** `sim-core`, `sim-compiler`, `sim-script`, `sim-stats` and `sim-schema` build for native and `wasm32-unknown-unknown` with no browser, Tauri, filesystem, thread or clock dependency. Luau is the only C++ dependency and stays inside `sim-script`; no `mlua` type appears in another crate.
2. **Same model + same seed = same trace hash** on every platform. This means:
   - Transcendental maths goes through `sim_core::math` (wraps the pinned `libm` crate). `f64::ln`, `exp`, `sin`, `powf` and friends are blocked by clippy `disallowed-methods`.
   - Random numbers come from a named stream (D5). Samplers are our own code.
   - Anything iterated in simulation code has a defined order: `Vec`, `slotmap`, `IndexMap` or `BTreeMap`.
   - Compare exact values, not only event times: rounding to nanoseconds hides most differences.
   - Random integers and hashes use explicit `u32`/`u64`, since `usize` is 32-bit in WASM.
3. **The schema is defined once, in Rust.** Run `pnpm gen` after changing `sim-schema`; CI fails if `packages/schema-types` is stale.
4. **A block is defined once.** Its `BlockSpec` in Rust drives the Objects panel, Details form, validation and reference docs. Adding a block needs no hand-written React.
5. **Entity motion never enters React.** Motion buffers go from `engine-host` to `renderer`.
6. **The UI thread stays free.** Simulation, compilation, imports and SQL run in workers (web) or dedicated threads (desktop).
7. **Statistics are computed in `sim-stats` only.** Web, desktop and CLI print the same numbers.
8. **The app works offline.** Every runtime asset is bundled or self-hosted.
9. **No cross-origin isolation.** The app runs without COOP/COEP headers, `SharedArrayBuffer` or nightly Rust. Parallelism is one engine per Web Worker, or Rayon on native.
10. **Permissive dependencies only:** MIT, Apache-2.0, BSD, ISC, Zlib, Unicode. The app itself is AGPL-3.0, but a GPL or AGPL dependency would end the owner's option to sell other licences (ADR 0006). CI enforces this; ask before adding an exception. Agreed exceptions are in `docs/adr/0001-repository.md`.
11. **Visual by default, script by choice.** Every feature is fully usable by drag and drop, forms and logic flows (flowcharts). Every logic slot also accepts a script, for users who prefer code. A feature that requires a script for its common case is unfinished. See `docs/UX.md`, "Building logic".
12. **Clean-room.** Build from published simulation literature and our own design. Do not copy AnyLogic's names for branded libraries, icons, documentation text or example models.

## Working rules

- Work in vertical slices: a feature is finished when it runs from the UI, has engine tests, appears in an example model and is documented.
- **Design the UI before building it.** Every new or changed part of the UI is designed in Claude Design first and agreed with the user; only then is it implemented. In the same change, update the component breakdown (the "Components" page of the design and `docs/design/COMPONENTS.md`) and `docs/STUDIO_FEATURES.md`. How: `docs/design/README.md`, "Changing the design".
- Every sampler, block and kernel gets (a) a fixed-seed golden test and (b) a check against a known result: a closed-form answer, a conservation law, or a hand-worked trace.
- When a golden hash changes, explain why in the commit message. Never regenerate goldens just to make CI pass.
- Performance claims need a benchmark run. Budgets are in `docs/ARCHITECTURE.md` section 10.
- Pin exact versions in lockfiles. Check current docs before using a Three.js TSL, xyflow, Tauri or DuckDB-WASM API; these move quickly.
- Simulation errors carry the element's ID, so the UI can select the offending block.

## Commands

Keep these working:

```text
pnpm bootstrap    installs pinned tools into .tools/ (once per clone)
pnpm dev          studio with hot reload (builds sim-wasm first)
pnpm gen          schema -> JSON Schema -> TypeScript
pnpm check        fmt, clippy, tsc, lint, licences, stale generated files
pnpm test         cargo test + vitest
pnpm test:golden  trace hashes, native and WASM
pnpm test:e2e     Playwright, on the studio and the website
pnpm build:site   website: landing page, docs, studio under /studio/, in apps/docs/dist
pnpm landing:dev  landing page alone, with hot reload
pnpm docs:dev     docs website with live models
pnpm docs:check   coverage, example results, lessons, links
pnpm vendor:luau  recreates vendor/luau0-src from the crate and our patch
pnpm bench        engine and renderer budgets
```

Before you say a task is done, run `pnpm check && pnpm test`, plus `test:golden` if you touched an engine crate.
