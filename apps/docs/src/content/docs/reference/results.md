---
title: Results
description: What each number in the Results tab means.
---

All numbers are about one run, from its start time to its stop time or the moment you stopped it.

| Name | What it means |
| :-- | :-- |
| **Average time in system** | From the moment an entity was created until it left through a Sink. Entities that were still inside at the end do not count |
| **Maximum queue length** | The most entities that waited before one object at the same time |
| **Utilisation** | The share of the capacity that was processing an entity. Time in which it is blocked does not count. With a schedule, only the hours on it count, and overtime |
| **Entities completed** | How many left through a Sink |
| **Became a part** | How many went into another entity at a Combine or an Assemble. Only shown if there are any |
| **Reneged** | How many left the model because they waited too long. Only shown if there are any. Those that went on at an Enter are not in it |
| The name of a **Downtime** | How often it stopped its object, and for which share of the time |
| The name of a **Fleet** | How many trips it made, how long entities waited until a vehicle came, and how the vehicles spent their time. **Held up** is the share in which they waited for others on their way, if they keep apart |
| The name of a **Storage** | How many places were in use, on average and at most, and how long entities stayed in them. The CSV file also says how long they waited for a machine, and how the machines spent their time |
| The name of a **conveyor** | How many entities were on it, on average and at most, and for which share of the time the first one had to wait at its end |
| The name of a **statistic** | Its mean, its 95th percentile, and how many are in the target. See [Statistics](../definitions/#statistics) |
| A name of your own | What the logic of an object counted, and the average if it recorded a value. See [Logic](../logic/) |

If entities have types, each type has a line of its own: how many were completed, and their average time. If a type has [states](../states/), each state has a line below: how long entities stayed in it on average, and which share of them left the model in it.

## Costs

As soon as something in the model costs money, the Results tab can switch between **Entities** and **Costs**. Costs has a bar for each object, the most expensive first.

| Name | What it means |
| :-- | :-- |
| **Total cost** | Everything that was paid in the run |
| **Cost per completed entity** | The total, divided by the entities that left through a Sink |
| **Paid while idle** | What resources, machines and vehicles cost while they were paid and idle |

The colours are the [kinds of cost](../costs/#kinds-of-cost). **Reports…** opens the [reports](../costs/#reports).

## The chart

The chart shows how many entities were in the model at each moment, in 240 even steps: in the input queue, in processing, and in the output. Select an object to see it alone.

## In Details

While a run goes on, Details shows the selected object up to this moment.

| Name | What it means |
| :-- | :-- |
| **Utilisation** | Share of its capacity that was processing |
| **Blocked** | Share of its capacity that was done but could not let go, because there was no space |
| **Mean wait in** | Mean time from coming in to the start of the processing |
| **Passed** | How many entities have left it |
| **Reneged** | How many stopped waiting here |
| **Mean time** | Only at a Stop timer: the mean time since the Start timer |
| **Mean wait** | At a Fleet: the mean time from the call until a vehicle came. At a Storage: until a machine came |
| **In use** | At a Fleet, a Resource pool or a Storage: how many are in use now, of how many |
| **Taken out** | Only at a Storage: how many entities have left it |
| **On average** | Only at a Resource pool or a Zone start: how full it was, on average |
