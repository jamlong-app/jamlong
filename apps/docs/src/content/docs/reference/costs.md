---
title: Costs
description: What can cost money, how it is added up, and what each report shows.
---

Costs are typed in the section **Costs** in Details of each object and link, or in **Definitions** under **Costs**. They never change what happens in a run. A mistake in an amount is a warning, and the model still runs.

How to use them: [See what an order costs](../../guides/what-an-order-costs/).

## Amounts

| Amount | Who has it | When it is paid |
| :-- | :-- | :-- |
| **Worker hour** | A [Service](../objects/service/), an [Assemble](../objects/assemble/) and a [Resource pool](../objects/resourcepool/). A [Fleet](../objects/fleet/) has a **Vehicle hour** | For each worker, machine or vehicle, by the hour |
| **Each order** | Every object that orders pass, and every link | Once for each order. At a Service, when the work on it starts |
| **Each use**, **Each trip** | A Resource pool, a Fleet | Each time an order takes one, or a vehicle fetches an order |
| **Each stop** | A [Downtime](../objects/downtime/) | Each time it stops something |
| **Order hour** | Every object where orders can be, and every link | For each order, as long as it is there |

An amount is a number, or a formula with [inputs](../definitions/#the-lists-in-definitions). **Each order** and **Order hour** can also use the order, such as `order.lines * 0.2`. An amount cannot vary by chance.

**Paid for** says which hours of the workers count:

| Paid for | What it means |
| :-- | :-- |
| **All hours** | Also while there is nothing to do. With a [schedule](../definitions/#schedules-and-arrival-rates), the hours on it, and the time after a shift in which work is finished |
| **Only at work** | Only while they work on an order |

Workers of a Resource pool are paid at the pool, not at the Service that uses them.

## Kinds of cost

| Kind | What is in it |
| :-- | :-- |
| **At work** | Workers, machines and vehicles while they work |
| **Idle** | The same ones while they are paid and do not work. Being blocked counts as idle |
| **Orders** | Everything that is paid once: for each order, use, trip or stop |
| **Keeping** | What it costs to have orders somewhere |

**Cost per finished order** is the whole cost, divided by the orders that left through a [Sink](../objects/sink/). It includes idle time, and orders that are not finished yet.

The statistic **Cost of an order** is different. It is what was paid for that one order on its way, without idle time. What a load costs is shared by the orders in it.

## Currencies

A model has one currency of its own, and can have others. Each other currency has a rate: what one of it is worth in the currency of the model.

- **An amount** follows the currency of the model until you choose another one, or type one with it: `$6` or `6 USD`.
- **Show amounts in** converts everything on screen and changes nothing in the model.
- **Another currency for the model** turns all rates round. No cost changes.
- Rates are typed, and never looked up. A model gives the same result every time, and works without a network.

Without any currency, amounts are plain numbers.

## Reports

Each report has a sentence with what it found, a chart and a table. **Save as CSV** saves the table. During a run, reports show the cost up to the time of the clock.

| Report | What it shows | Also known as |
| :-- | :-- | :-- |
| **Breakdown** | What each object costs, by kind | |
| **Pareto** | The few objects that make up 80% of the cost | 80/20, ABC analysis |
| **Cost to serve** | What one finished order of each type costs at every step. Idle time is shared by all finished orders | Activity-based costing |
| **Capacity** | How many of the paid hours are used, and what the idle ones cost | |
| **Over time** | How the cost grows, for each hour. In a run of more than two days, for each day | S-curve |
| **Budget** | What was planned for an object in the whole run, and what it became | Variance analysis |
| **Compare runs** | What each object adds or saves from one run to another | Cost bridge, waterfall |

One run is one possible day. To compare two plans, use an [experiment](../../guides/compare-two-ideas/).

## Costs in statistics, experiments and tests

A [statistic](../definitions/#statistics) can measure the **Cost** of an object, a group or the whole model, or the **Cost of an order**. The second one can have a target, such as 12.

Experiments and [tests](../../guides/keep-a-model-right/) can use the total cost, the cost per finished order, what is paid while idle, the cost at each object, and your statistics. The [command line](../command-line/) prints them too.
