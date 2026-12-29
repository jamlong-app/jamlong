---
title: Definitions and Database
description: Everything that a model is made with, apart from the objects on its floor.
---

The studio has three tabs at the top. **Workspace** (key 1) is the floor. **Definitions** (2) has everything that the objects share, and **Database** (3) has tables of data. The run goes on while you look at another tab.

In each list, click a line to see all of it in Details. **In a formula** shows how to write it, and **Used by** leads to what uses it. Something in use cannot be removed. When you rename it, formulas, logic and scripts follow.

## The lists in Definitions

| List | What it holds |
| :-- | :-- |
| **Settings** | Every setting of the model and of its objects in one table. Find *Workers*, and change the workers of all objects one below the other |
| **Inputs** | Values that several objects share, such as a walking time. They stay the same during a run, and an experiment can vary them |
| **Order types** | The kinds of orders, each with a colour and values of its own. A type can have [states](../states/) |
| **Attributes** | What is known about each order. See below |
| **Variables** | Values of the whole model that logic changes during a run, such as a stock |
| **Functions** | [Logic with a name](../logic/#functions-of-your-own) that every object can use |
| **Schedules** | How many people work, or whether something is open, through the week |
| **Arrival rates** | How many orders come in an hour, through the week |
| **Object groups** | Objects that you choose or measure as one |
| **Statistics** | What a run measures besides the usual results |
| **Costs** | What workers, orders and space cost, the reports on it, and currencies. See [Costs](../costs/) |

## Attributes and variables

An attribute belongs to one order, and a variable to the whole model. Both have a kind:

| Kind | Such as | In logic |
| :-- | :-- | :-- |
| **Number** | `3` | `order.lines > 5` |
| **Time** | `4 h` | `order.due < hours(2)` |
| **Yes or no** | Yes | `if order.fragile then` |
| **Text** | `Chair` | `order.product == "Chair"` |
| **Choice** | one of the choices that you list | `order.size == "Large"` |

**Default** is the value of an order when neither its type nor a table sets one. **Starts at** is what a variable is at the start of each run.

A variable is written as it is: `cartons = cartons - 1`. Its name has letters, digits and `_`. The settings of objects can use attributes, variables and tables too, such as `pack_time * order.lines`.

## Schedules and arrival rates

A list of times, with a number for each. The number holds until the next time, also past midnight.

- **The buttons Mo to Su** choose the days. **Other hours for some days** adds a second set, such as shorter hours on Saturday.
- **Single days** are for holidays and other exceptions. They go before their weekday.
- **From CSV** takes times and numbers from a spreadsheet.

The picture below the list shows the week as the run sees it.

| Who follows it | What the number means |
| :-- | :-- |
| [Source](../objects/source/), with an arrival rate | Orders in an hour |
| [Service](../objects/service/), with a schedule | Its workers |
| [Resource pool](../objects/resourcepool/), with a schedule | How many there are |
| [Gate](../objects/gate/), with a schedule | Open above 0 |

When fewer workers are left, those who work on an order finish it first. **At the end**, at the Service, can also stop the work.

## Object groups

Choose the objects in Details. A setting offers a group when all of its objects fit there:

- **Where** of a statistic measures all of them together. An order that goes from one to the other is always in the group.
- **Stops** of a [Downtime](../objects/downtime/) stops them at the same moment, such as one printer that several tables need.
- **To** of an [Exit](../objects/exit/) sends each order to the Enter with the fewest orders.

## Statistics

| Measures | What it means |
| :-- | :-- |
| **Time in the model** | From the moment an order was created until it left |
| **Time between two places** | From the first time that an order comes to **From** until it comes to **To**. Once for each order |
| **Time waiting** | How long an order waited there, each time |
| **Time at work** | How long the work on an order took there, each time |
| **Orders there** | How many orders were there, on average over time |
| **Workers busy** | The share of the time that workers had an order in their hands |
| **Cost** | What an object, a group or the whole model costs. See [Costs](../costs/) |
| **Cost of an order** | What was paid for each order on its way, without idle time |
| **A formula** | Calculates with others, such as `average("Time to finish") / 2` |

**Orders** measures only one type. With a **Target**, such as 4 h or 12 EUR, you see how many orders stay within it.

The table shows the numbers up to now while a run goes on. **95% below** is the time that 95 of 100 orders stay below. Details also has the smallest, the largest, and what half and 90% stay below.

A formula asks for other statistics by their names:

| Function | What it gives |
| :-- | :-- |
| `average("Time to finish")` | The average, or the result of another formula |
| `smallest("…")`, `largest("…")` | The smallest and the largest |
| `orders("…")` | How many orders were measured |
| `within("…")` | The share within the target, from 0 to 1 |
| `total("…")` | What it costs, for a statistic that measures a **Cost** |

Below your own statistics are the names that logic counts or records. Every statistic is also in the Results tab, in the CSV files, in experiments and tests, and in the [command line](../command-line/).

Statistics measure objects on the floor of the model. Those inside a [subsystem](../objects/subsystem/) cannot be chosen yet.

## Tables

A table is part of the model file. In the Database tab, **New table** makes an empty one, and **From CSV** reads a file. The first line of the file has the names of the columns, and the studio finds out what kind of values they have.

| Part of a column | What it means |
| :-- | :-- |
| **Data type** | Text, whole number, number, time, date and time, time of day, or yes or no |
| **Key** | Each row has its own value, so a formula can look a row up by it. One column can be the key |
| **Required** | No row may leave it empty |
| **Default** | The value of a new row |
| **Fills** | What it gives an order when a Source takes its orders from this table |

**A formula looks up a row by its key:** `products[order.product].pack_time` is the packing time of the product of this order. A number of a row that does not exist stops the run, and the message says which one.

**A Source takes its orders from a table** when you choose the table under **From a table**. Each row is one order. One column fills the **Arrival time**, and others can fill the **Order type** and attributes. A time of day before the start means the next day, and rows outside of the run do not arrive.

A table can have 100,000 rows. The studio shows the first 200, and **Find a row** finds the others.
