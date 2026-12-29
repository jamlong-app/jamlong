---
title: Costs
description: What can cost money, how it is added up, and what each report shows.
---

Costs are typed in the section **Costs** in Details of each object and link, or in **Definitions** under **Costs**. They never change what happens in a run. A mistake in an amount is a warning, and the model still runs.

How to use them: [See what an order costs](../../guides/what-an-order-costs/).

## Amounts

| Amount | Who has it | When it is paid |
| :-- | :-- | :-- |
| **Cost per hour** | A [Service](../objects/service/), an [Assemble](../objects/assemble/) and a [Resource pool](../objects/resourcepool/). A [Fleet](../objects/fleet/) has it for each vehicle | For each unit of capacity, by the hour |
| **Cost per entity** | Every object that entities pass, and every link | Once for each entity. At a Service, when its processing starts |
| **Cost per use**, **Cost per trip** | A Resource pool, a Fleet | Each time an entity takes one, or a vehicle fetches an entity |
| **Cost per stop** | A [Downtime](../objects/downtime/) | Each time it stops something |
| **Holding cost** | Every object where entities can be, and every link | For each entity, as long as it is there |

An amount is a number, or a formula with [parameters](../definitions/#the-lists-in-definitions). **Cost per entity** and **Holding cost** can also use the entity, such as `entity.lines * 0.2`. An amount cannot vary by chance.

**Paid for** says which hours count:

| Paid for | What it means |
| :-- | :-- |
| **All hours** | Also while there is nothing to do. With a [schedule](../definitions/#schedules-and-arrival-rates), the hours on it, and the time after a shift in which work is finished |
| **Only while busy** | Only while they process an entity |

Units of a Resource pool are paid at the pool, not at the Service that uses them.

## Kinds of cost

| Kind | What is in it |
| :-- | :-- |
| **Busy** | Resources, machines and vehicles while they are busy |
| **Idle** | The same ones while they are paid and not busy. Being blocked counts as idle |
| **Entities** | Everything that is paid once: for each entity, use, trip or stop |
| **Holding** | What it costs to hold entities somewhere |

**Cost per completed entity** is the whole cost, divided by the entities that left through a [Sink](../objects/sink/). It includes idle time, and entities that are not finished yet.

The statistic **Cost per entity** is different. It is what was paid for that one entity on its way, without idle time. What a batch costs is shared by the entities in it.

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
| **Cost to serve** | What one completed entity of each type costs at every step. Idle time is shared by all completed entities | Activity-based costing |
| **Capacity** | How many of the paid hours are used, and what the idle ones cost | |
| **Over time** | How the cost grows, for each hour. In a run of more than two days, for each day | S-curve |
| **Budget** | What was planned for an object in the whole run, and what it became | Variance analysis |
| **Compare runs** | What each object adds or saves from one run to another | Cost bridge, waterfall |

One run is one possible day. To compare two plans, use an [experiment](../../guides/compare-two-ideas/).

## Costs in statistics, experiments and tests

A [statistic](../definitions/#statistics) can measure the **Cost** of an object, a group or the whole model, or the **Cost per entity**. The second one can have a target, such as 12.

Experiments and [tests](../../guides/keep-a-model-right/) can use the total cost, the cost per completed entity, what is paid while idle, the cost at each object, and your statistics. The [command line](../command-line/) prints them too.
