---
title: States
description: What states and arrows can do, in which order, and what they cannot.
---

A type of orders can have states. Each of its orders is in one of them from the moment it is created until it leaves the model, wherever it is on the floor. In simulation books, a drawing of states is called a *statechart*.

You find them in Details while nothing is selected, under **Types of orders**. How to begin is in [Let orders change while they wait](../../guides/orders-that-change/).

## When orders take an arrow

| When | What it means |
| :-- | :-- |
| **After a time** | This long after the order came into the state. The time can vary, or come from an attribute of the order |
| **By chance** | At any moment, this many times per hour on average. It can be a formula, such as `2 * order.lines`, and follows when the order changes |
| **When a condition is true** | As soon as it is. The condition is looked at when the order comes into the state, and whenever logic changes something of the order |
| **When a message comes** | When the step **Send a message** sends this text to the order, or `message("text")` in a script |

Each of them can have a condition as well, with **Only if a condition is true**. If it is false when the time is over, the time starts again. If it is false when a message comes, the message is lost.

A condition that has to hold by itself cannot ask for the age of the order, for the time of day or for chance, because these change without anything that happens. Use a time in place of it.

## What happens on the way

1. The steps under **Leaving** of the state that it leaves, and then those of the groups that it leaves.
2. The steps **On the way** of the arrow.
3. The steps under **Coming in** of the groups that it comes into, and then those of the state.

These steps take no time, and the order stays where it is on the floor. **Wait**, **Take workers** and **Send to an exit** are not possible. What they count or record is in Results with the name of the state.

If something of the order changes while it waits, such as its rush or an attribute, it gets its new place in the line at once.

## Which arrow goes first

- Arrows from the state itself come before those from the groups around it.
- In the same state, the one that is higher in the list goes first. **Move up** and **Move down** change that.
- Several messages at the same moment come one after the other.

An order can take many arrows at the same moment. After 1,000 of them, the run stops with an error, since they lead round in a circle.

## Groups

A state with others inside is a group. An order in one of them is in the group too.

- One of the states inside is where orders begin when an arrow leads to the group.
- With **Go on where it was last**, an arrow to a group leads to the state inside in which the order was before.
- An arrow that begins at a group holds for all states inside.
- An arrow from a group to a state inside it leaves the group and comes into it again, so its steps run and its times start again.

## Asking for a state

| Where | How |
| :-- | :-- |
| [Select](../objects/select/) | **Choose by**, **State**. A group counts for all states inside |
| Decision in a diagram | **State** for the state itself, **In …** for a group |
| Formula or script | `order.state == "Warm"`, or `is_in("Good")` for a state and all inside it |

When you rename a state, your logic follows.

## Results

Each state has a line: how long orders stay in it on average, and which share of the orders was in it when they left. The CSV file also has how many came in, and how many were in it, on average and at most. The same numbers can be measures of an [experiment](../../guides/compare-two-ideas/) or a [test](../../guides/keep-a-model-right/).

## Copies and loads

A copy from a Split is in the same state as the first order, with the same time left. Orders inside a load keep their states, and go on changing. The load itself has no type, and so no states.
