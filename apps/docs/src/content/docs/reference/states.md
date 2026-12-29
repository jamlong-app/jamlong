---
title: States
description: What states and arrows can do, in which order, and what they cannot.
---

An entity type can have states. Each of its entities is in one of them from the moment it is created until it leaves the model, wherever it is on the floor. In simulation books, a drawing of states is called a *statechart*.

You find them in the **Definitions** tab, under **Entity types**. How to begin is in [Let orders change while they wait](../../guides/orders-that-change/).

## When entities take an arrow

| When | What it means |
| :-- | :-- |
| **After a time** | This long after the entity came into the state. The time can vary, or come from an attribute of the entity |
| **By probability** | At any moment, this many times per hour on average. It can be a formula, such as `2 * entity.lines`, and follows when the entity changes |
| **When a condition is true** | As soon as it is. The condition is looked at when the entity comes into the state, and whenever logic changes something of the entity |
| **When a message comes** | When the step **Send a message** sends this text to the entity, or `message("text")` in a script |

Each of them can have a condition as well, with **Only if a condition is true**. If it is false when the time is over, the time starts again. If it is false when a message comes, the message is lost.

A condition that has to hold by itself cannot ask for the age of the entity, for the time of day or for chance, because these change without anything that happens. Use a time in place of it.

## What happens on the way

1. The steps under **Leaving** of the state that it leaves, and then those of the groups that it leaves.
2. The steps **On the way** of the arrow.
3. The steps under **Coming in** of the groups that it comes into, and then those of the state.

These steps take no time, and the entity stays where it is on the floor. **Delay**, **Seize** and **Send to an exit** are not possible. What they count or record is in Results with the name of the state.

If something of the entity changes while it waits, such as its priority or an attribute, it gets its new place in the queue at once.

## Which arrow goes first

- Arrows from the state itself come before those from the groups around it.
- In the same state, the one that is higher in the list goes first. **Move up** and **Move down** change that.
- Several messages at the same moment come one after the other.

An entity can take many arrows at the same moment. After 1,000 of them, the run stops with an error, since they lead round in a circle.

## Groups

A state with others inside is a group. An entity in one of them is in the group too.

- One of the states inside is where entities begin when an arrow leads to the group.
- With **Go on where it was last**, an arrow to a group leads to the state inside in which the entity was before.
- An arrow that begins at a group holds for all states inside.
- An arrow from a group to a state inside it leaves the group and comes into it again, so its steps run and its times start again.

## Asking for a state

| Where | How |
| :-- | :-- |
| [Select](../objects/select/) | **Routing rule**, **State**. A group counts for all states inside |
| Decision in a diagram | **State** for the state itself, **In …** for a group |
| Formula or script | `entity.state == "Warm"`, or `is_in("Good")` for a state and all inside it |

When you rename a state, your logic follows.

## Results

Each state has a line: how long entities stay in it on average, and which share of the entities was in it when they left. The CSV file also has how many came in, and how many were in it, on average and at most. The same numbers can be measures of an [experiment](../../guides/compare-two-ideas/) or a [test](../../guides/keep-a-model-right/).

## Copies and batches

A copy from a Split is in the same state as the first entity, with the same time left. Entities inside a batch keep their states, and go on changing. The batch itself has no type, and so no states.
