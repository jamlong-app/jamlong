---
title: Set up a computer
description: Build Jamlong from its source code.
sidebar:
  order: 1
---

You need Git, Rust, Node.js 26 and pnpm. [SETUP.md](https://github.com/jamlong-app/jamlong/blob/main/docs/SETUP.md) says how to install them on Windows, macOS and Linux.

```bash
git clone https://github.com/jamlong-app/jamlong
cd jamlong
pnpm install
pnpm bootstrap
pnpm dev
```

| Command | What it does |
| :-- | :-- |
| `pnpm dev` | The studio, which reloads when you change it |
| `pnpm docs:dev` | This website |
| `pnpm check` and `pnpm test` | What must pass before every change |
| `cargo run --release -p sim-cli -- run examples/packing/model.json` | The command line |
