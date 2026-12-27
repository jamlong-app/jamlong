# Jamlong

From Thai _จำลอง_, "to simulate". An open-source multimethod simulation platform: discrete-event, agent-based, system dynamics, and hybrids of the three, with 2D and 3D animation.

**Status: early development.** There is nothing to use yet. See the [roadmap](docs/ROADMAP.md).

## Build from source

You need Rust (through [rustup](https://rustup.rs)), Node.js 26, pnpm 12 and a C compiler. [Setup](docs/SETUP.md) has the full steps.

```bash
pnpm install
pnpm bootstrap
pnpm check && pnpm test
pnpm dev
```

`pnpm bootstrap` builds two pinned tools into `.tools/`. It takes a few minutes the first time.

## Learn more

- [Architecture](docs/ARCHITECTURE.md)
- [Features](docs/FEATURES.md)
- [Decision records](docs/adr/0001-repository.md)

## Licence

Jamlong is open source under the [GNU Affero General Public License, version 3](LICENSE). You may use, change, host and sell it. If you offer a changed version to others, also over a network, you must offer them its source.

The models you build are yours. The file format ([Rust](crates/sim-schema), [TypeScript](packages/schema-types)), templates and examples are under [MIT](crates/sim-schema/LICENSE-MIT) or [Apache-2.0](crates/sim-schema/LICENSE-APACHE), at your option, so any tool can read and write them.

The name and the logo are not covered by these licences. [Why these licences](docs/adr/0006-licence.md) · [Contributing](CONTRIBUTING.md) · For other licence terms, contact the maintainer.
