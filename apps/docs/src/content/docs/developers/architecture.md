---
title: How it is built
description: The parts of Jamlong and the rules between them.
sidebar:
  order: 2
---

The engine is written in Rust. It runs natively and, as WebAssembly, in a browser. The studio is a React app that draws the floor with Three.js and never waits for the engine, which works in the background.

A few rules hold everywhere:

- The same model with the same seed gives the same result on every system, to the last digit. Tests compare 10 million events.
- An object is described once, in Rust. The Objects panel, the Details form, the checks and the [reference pages](../../reference/objects/source/) all follow from it.
- Statistics are computed in one place, so the studio and the command line can't disagree.

[ARCHITECTURE.md](https://github.com/jamlong-app/jamlong/blob/main/docs/ARCHITECTURE.md) has the details, and the [decision records](https://github.com/jamlong-app/jamlong/tree/main/docs/adr) say why.
