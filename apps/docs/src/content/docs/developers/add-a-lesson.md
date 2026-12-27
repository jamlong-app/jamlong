---
title: Add a lesson or an object
description: Where to begin when you want to contribute.
sidebar:
  order: 3
---

## A lesson

A lesson is data, in `packages/learn/src/lessons.ts`. Each step says what to do, what must be true afterwards, a hint, and how to do it for someone who is stuck.

Checks look at the model and its results, never at clicks, so that every way of getting there counts. Two tests run by themselves for each lesson: no step may be done before its actions, and a browser must be able to finish the whole lesson.

Then add a page in `apps/docs/src/content/docs/lessons/` with the text of the lesson.

## An object

1. Describe it in `crates/sim-schema`: its settings, their help texts, and its size on the floor.
2. Teach the engine what it does, in `crates/sim-core`, with a test against a known answer.
3. Run `pnpm gen`.
4. Write `apps/docs/src/blocks/<kind>.mdx`: when to use it, with a live model. The website does not build without it.
