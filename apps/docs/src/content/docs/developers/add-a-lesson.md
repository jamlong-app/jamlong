---
title: Add a lesson, an object or a part
description: Where to begin when you want to contribute.
sidebar:
  order: 3
---

## A lesson

A lesson is data, in `packages/learn/src/lessons.ts`. Each step says what to do, what must be true afterwards, a hint, and how to do it for someone who is stuck.

Checks look at the model and its results, never at clicks, so that every way of getting there counts. Two tests run by themselves for each lesson: no step may be done before its actions, and a browser must be able to finish the whole lesson.

Then add a page in `apps/docs/src/content/docs/lessons/` with the text of the lesson.

## A part of a pack

A pack is an ordinary model in `packages/domain-packs`, so you need no code for a part.

1. Build the part in the studio: group objects into a subsystem. Give it a name, a sentence in its notes, and the settings that people will want to change.
2. Save the model. A `.jamlong` file is a zip archive, and in it are a `model.json` and a `layout.json` like those of the pack. Copy the subsystem from both files to the pack. Its ID begins with the name of the pack.
3. Use it once on the main floor of the pack, so that the pack runs through it.
4. Run `node scripts/golden.mjs --update`, and add a test with a result worked out by hand to `crates/sim-experiments/tests/packs.rs`.

The page of the pack in the reference is written from these files. A part must not need a script.

## An object

1. Describe it in `crates/sim-schema`: its settings, their help texts, and its size on the floor.
2. Teach the engine what it does, in `crates/sim-core`, with a test against a known answer.
3. Run `pnpm gen`.
4. Write `apps/docs/src/blocks/<kind>.mdx`: when to use it, with a live model. The website does not build without it.
