---
title: Results
description: What each number in the Results tab means.
---

All numbers are about one run, from its start time to its stop time or the moment you stopped it.

| Name | What it means |
| :-- | :-- |
| **Average time to finish** | From the moment an order was created until it left through a Sink. Orders that were still inside at the end do not count |
| **Longest line** | The most orders that waited before one object at the same time |
| **Workers busy** | The share of the time that workers had an order in their hands, over all workers. Time in which they are blocked is not work. With a schedule, only the hours on it count, and overtime |
| **Orders finished** | How many left through a Sink |
| **Became a part** | How many went into another order at a Combine or an Assemble. Only shown if there are any |
| **Gave up** | How many left the model because they waited too long. Only shown if there are any. Those that went on at an Enter are not in it |
| The name of a **Downtime** | How often it stopped its object, and for which share of the time |
| The name of a **Fleet** | How many trips it made, how long orders waited until a vehicle came, and how the vehicles spent their time. **Held up** is the share in which they waited for others on their way, if they keep apart |
| The name of a **Storage** | How many places were in use, on average and at most, and how long orders stayed in them. The CSV file also says how long they waited for a machine, and how the machines spent their time |
| The name of a **conveyor** | How many orders were on it, on average and at most, and for which share of the time the first one had to wait at its end |
| The name of a **statistic** | Its average, what 95% stay below, and how many are in the target. See [Statistics](../definitions/#statistics) |
| A name of your own | What the logic of an object counted, and the average if it recorded a value. See [Logic](../logic/) |

If orders have types, each type has a line of its own: how many finished, and their average time. If a type has [states](../states/), each state has a line below: how long orders stayed in it on average, and which share of them left the model in it.

## Costs

As soon as something in the model costs money, the Results tab can switch between **Orders** and **Costs**. Costs has a bar for each object, the most expensive first.

| Name | What it means |
| :-- | :-- |
| **Total cost** | Everything that was paid in the run |
| **Cost per finished order** | The total, divided by the orders that left through a Sink |
| **Paid while idle** | What workers, machines and vehicles cost while they were paid and did not work |

The colours are the [kinds of cost](../costs/#kinds-of-cost). **Reports…** opens the [reports](../costs/#reports).

## The chart

The chart shows how many orders were in the model at each moment, in 240 even steps: being worked on, waiting, and done but not gone yet. Select an object to see it alone.

## In Details

While a run goes on, Details shows the selected object up to this moment.

| Name | What it means |
| :-- | :-- |
| **Busy** | Share of the time that its workers worked |
| **Blocked** | Share of the time that its workers were done but could not let go, because there was no space |
| **Wait in** | Average time from coming in to the start of the work |
| **Passed** | How many orders have left it |
| **Gave up** | How many stopped waiting here |
| **Average time** | Only at a Stop timer: the average time since the Start timer |
| **Wait** | At a Fleet: the average time from the call until a vehicle came. At a Storage: until a machine came |
| **In use** | At a Fleet, a Resource pool or a Storage: how many are in use now, of how many |
| **Taken out** | Only at a Storage: how many orders have left it |
| **Average** | Only at a Resource pool or a Zone start: how full it was, on average |
