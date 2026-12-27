---
title: Chance, and repeating it
description: How a model can vary and still give the same result twice.
sidebar:
  order: 3
---

Each arrival and each piece of work in a model takes a random time. Jamlong draws these times from a list of random numbers that begins at a fixed point, called the **seed**.

So the same model with the same seed gives exactly the same day, on every computer. This has two uses:

- You can replay a day and look closer.
- When you change the number of workers, the same orders still arrive at the same times. The difference you see comes from your change, and not from other customers.

It also means that you look at one possible day. Another seed gives another day, and it can be much better or worse. A result that you want to rely on is an average over many days, with a range that says how sure it is. An [experiment](../../guides/compare-two-ideas/) does this for you.
