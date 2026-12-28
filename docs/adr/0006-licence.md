# 0006: Licence

Date: 28 December 2026. Status: accepted by the project owner. The wording of `CLA.md`, `TRADEMARK.md` and the logo licence still needs a lawyer.

## Question

Which licence keeps Jamlong open source, respects the libraries it uses, and leaves room for a paid service that runs simulations in the cloud?

## Decision

| Part | Licence |
| :-- | :-- |
| App, engine, renderer, command line, docs | AGPL-3.0-only |
| File format (`sim-schema`, `schema-types`), templates, examples, domain packs | MIT OR Apache-2.0 |
| `vendor/luau0-src` and our patch to it | MIT, as the original |
| Name and logo | Not covered by any of these licences: [TRADEMARK.md](../../TRADEMARK.md) and the [logo licence](../design/brand/LICENSE) |

- Outside contributions need the agreement in `CLA.md`. It lets the owner also offer Jamlong under other terms; the contribution stays available under the open licence too.
- Dependencies stay permissive (`CLAUDE.md`, invariant 10). One GPL or AGPL library would end the option to sell other licences.
- Accounts, billing and the scheduling of paid cloud runs live outside this repository.

## Why

- **AGPL-3.0 is open source.** Anyone may use, change, host and sell Jamlong.
- **Changes stay shared.** Whoever offers a changed version over a network must offer its source to the users of that service. Under MIT or Apache they could keep it private.
- **It fits what we use.** MIT, BSD, ISC, Zlib and Apache-2.0 code may be part of an AGPL-3.0 program.
- **A model belongs to its author.** A model file is the user's own data, and tools that read or write the format carry no AGPL duties.

## What it does not do

- It does not stop a competitor from hosting Jamlong unchanged. Only the name, the service and the pace of work set ours apart.
- Versions published before this change stay available under MIT OR Apache-2.0.

## What it costs

| Cost | How we handle it |
| :-- | :-- |
| Some companies do not allow AGPL software | The owner can sell them another licence |
| A contributor agreement puts some people off | It is one page, and asks for a licence, not for ownership |
| A shared model player (5.4) contains the engine, so it is AGPL too | The player links to its source; the model inside it stays the user's |

## Alternatives

- **MIT OR Apache-2.0**, as before: widest use, but a competitor can sell a closed, improved version.
- **MPL-2.0:** shares changes to our files only. New files, and so most of a hosted service, can stay private.
- **BSL or FSL:** forbid competing services for some years, and are not open source.

## Still to do

- Licence texts of the libraries inside the app must travel with it (milestone 1.5).
- Tauri brings in five MPL-2.0 packages. That is compatible, but needs an agreed exception (milestone 5.1).
