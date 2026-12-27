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

Licensed under either of [Apache License 2.0](LICENSE-APACHE) or [MIT](LICENSE-MIT), at your option.
