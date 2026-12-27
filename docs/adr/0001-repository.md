# 0001: Repository tooling

Date: 27 December 2026. Milestone: 0.1.

## Decisions

| Choice | Why |
| :-- | :-- |
| Biome for linting and formatting TypeScript | typescript-eslint 8.77 supports TypeScript below 6.1; the project uses 7.1 |
| `pnpm docs:dev` for the docs website, not `pnpm docs` | pnpm has a built-in `docs` command that hides a script of the same name |
| `cargo-deny` and the `wasm-bindgen` CLI in `.tools/`, installed by `pnpm bootstrap` | Exact versions per checkout, with one command on all three systems |
| `libm` without its default `arch` feature | That feature selects CPU-specific code, which could break identical results |
| Scripts are Node.js files | They run on Windows without a Unix shell |

## Licence exceptions

Agreed with the project owner. Both are build tools and are not part of the shipped app.

| Package | Licence | Needed by |
| :-- | :-- | :-- |
| `lightningcss` and its platform packages | MPL-2.0 | Vite |
| `argparse` | PSF-2.0 | `json-schema-to-typescript` |

The npm list is in `scripts/licences.mjs`; the Rust list is in `deny.toml`, with no exceptions.

## Limits

- `pnpm check` reads the licences of npm packages installed on the current system. CI covers the packages specific to each system.
- Security advisories are not checked yet.
- The trace hash covers a fixed calculation, not a simulation. Milestone 0.3 replaces it with a real one.
