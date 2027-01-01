---
title: Definitions and Database
description: Everything that a model is made with, apart from the objects on its floor.
---

Each model has three parts, beside the menus. **Workspace** (key 1) is the floor. **Definitions** (2) has everything that the objects share, and **Database** (3) has tables of data. The run goes on while you look at another part.

In each list, click a line to see all of it in Details. **In a formula** shows how to write it, and **Used by** leads to what uses it. Something in use cannot be removed. When you rename it, formulas, logic and scripts follow.

## The lists in Definitions

| List | What it holds |
| :-- | :-- |
| **Settings** | Every setting of the model and of its objects in one table. Find *Capacity*, and change it for all objects, one below the other. The search looks through the explanations as well, so *how many* finds it too |
| **Parameters** | Values that several objects share, such as a walking time. They stay the same during a run, and an experiment can vary them |
| **Entity types** | The kinds of entities, each with a colour and values of its own. A type can have [states](../states/) |
| **Attributes** | What is known about each entity. See below |
| **Variables** | Values of the whole model that logic changes during a run, such as a stock |
| **Functions** | [Logic with a name](../logic/#functions-of-your-own) that every object can use |
| **Schedules** | The capacity, or whether something is open, through the week |
| **Arrival rates** | Entities per hour, through the week |
| **Object groups** | Objects that you choose or measure as one |
| **Statistics** | What a run measures besides the standard results |
| **Costs** | What resources, entities and space cost, the reports on it, and currencies. See [Costs](../costs/) |

## Attributes and variables

An attribute belongs to one entity, and a variable to the whole model. Both have a kind:

| Kind | Such as | In logic |
| :-- | :-- | :-- |
| **Number** | `3` | `entity.lines > 5` |
| **Time** | `4 h` | `entity.due < hours(2)` |
| **Yes or no** | Yes | `if entity.fragile then` |
| **Text** | `Chair` | `entity.product == "Chair"` |
| **Choice** | one of the choices that you list | `entity.size == "Large"` |

**Default** is the value of an entity when neither its type nor a table sets one. **Starts at** is what a variable is at the start of each run.

A variable is written as it is: `cartons = cartons - 1`. Its name has letters, digits and `_`. The settings of objects can use attributes, variables and tables too, such as `pack_time * entity.lines`.

## Schedules and arrival rates

A list of times, with a number for each. The number holds until the next time, also past midnight.

- **The buttons Mo to Su** choose the days. **Other hours for some days** adds a second set, such as shorter hours on Saturday.
- **Single days** are for holidays and other exceptions. They go before their weekday.
- **From CSV** takes times and numbers from a spreadsheet.

The picture below the list shows the week as the run sees it.

| Who follows it | What the number means |
| :-- | :-- |
| [Source](../objects/source/), with an arrival rate | Entities per hour |
| [Service](../objects/service/), with a schedule | Its capacity |
| [Resource pool](../objects/resourcepool/), with a schedule | Its capacity |
| [Gate](../objects/gate/), with a schedule | Open above 0 |

When the capacity falls, those who are busy finish their entity first. **At the end**, at the Service, can also stop them.

## Object groups

Choose the objects in Details. A setting offers a group when all of its objects fit there:

- **Where** of a statistic measures all of them together. An entity that goes from one to the other is always in the group.
- **Applies to** of a [Downtime](../objects/downtime/) stops them at the same moment, such as one printer that several tables need.
- **Destination** of an [Exit](../objects/exit/) sends each entity to the Enter with the fewest entities.

## Statistics

| Measures | What it means |
| :-- | :-- |
| **Time in system** | From the moment an entity was created until it left |
| **Time between two points** | From the first time that an entity comes to **From** until it comes to **To**. Once for each entity |
| **Waiting time** | How long an entity waited there, each time |
| **Processing time** | How long the processing of an entity took there, each time |
| **Number of entities** | How many entities were there, on average over time |
| **Utilisation** | The share of the capacity that was processing an entity |
| **Cost** | What an object, a group or the whole model costs. See [Costs](../costs/) |
| **Cost per entity** | What was paid for each entity on its way, without idle time |
| **A formula** | Calculates with others, such as `average("Time in system") / 2` |

**Entities** measures only one type. With a **Target**, such as 4 h or 12 EUR, you see how many entities stay within it.

The table shows the numbers up to now while a run goes on. **P95** is the 95th percentile: 95 of 100 entities stay below it. Details also has the minimum, the maximum, the median and the 90th percentile.

A formula asks for other statistics by their names:

| Function | What it gives |
| :-- | :-- |
| `average("Time in system")` | The average, or the result of another formula |
| `smallest("…")`, `largest("…")` | The minimum and the maximum |
| `entities("…")` | How many entities were measured |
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
| **Fills** | What it gives an entity when a Source takes its entities from this table |

**A formula looks up a row by its key:** `products[entity.product].pack_time` is the packing time of the product of this entity. A number of a row that does not exist stops the run, and the message says which one.

**A Source takes its entities from a table** when you choose the table under **From a table**. Each row is one entity. One column fills the **Arrival time**, and others can fill the **Entity type** and attributes. A time of day before the start means the next day, and rows outside of the run do not arrive.

A table can have 100,000 rows. The studio shows the first 200, and **Find a row** finds the others.

### Tables from a database

**Connect a database**, below the list of tables, opens a SQLite file, or CSV files with one table each. PostgreSQL, MySQL and SQL Server need the desktop app, which is still to come.

| Part | What it does |
| :-- | :-- |
| **Copy into the model** | Makes a table of the model from the rows. Runs use this copy, so they need no database |
| **Only rows** | A condition in SQL, such as `lines > 2` or `arrived < '2026-01-06'`. It counts when you copy |
| **Copy again** | Takes the rows anew, and keeps what the columns fill. It is one undo step |
| **Show the original** | Goes to the table in the database |

- Everything in a copy comes from the database, so only its name, its notes and what its columns fill can be changed.
- The studio only reads. The model keeps the name of the file, not the file or its folder, and never opens it without you.
- A column gets its data type from the database and from its values. A text such as `40 s` becomes a time, and numbers in a text column stay a text.
- Two columns that are the key together give a table without a key. Pictures and other binary data stay empty.
- The names of tables and columns get only letters, digits and `_`. In a CSV file, use these new names in the condition as well.
- In Firefox and Safari, **Copy again** asks for the file each time, because these browsers cannot look at it again.
