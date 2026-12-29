---
title: Logic
description: Moments, steps, values and functions for diagrams and scripts.
---

What you can use in **Edit logic**. Diagrams and scripts share the same formulas and give the same results.

## Moments

An object offers only the moments that it has.

| In a diagram | In a script | Where |
| :-- | :-- | :-- |
| After the order is created | `on_create` | Source |
| When the order arrives | `on_arrive` | All others |
| Before work starts | `on_start` | Service, Assemble, Delay |
| After work is done | `on_finish` | Service, Assemble, Delay |
| Before the order leaves | `on_leave` | All others with work of their own, such as Select or Batch |

[States](../states/) of a type of orders have moments too: **Coming in**, **Leaving**, and **On the way** at an arrow. Each has a diagram or a script of its own.

## Steps

| Step | What it does | In a script |
| :-- | :-- | :-- |
| **Decision** | Goes on with Yes or No | `if … then … else … end` |
| **Set a value** | Changes something of the order, or keeps a value of your own for later steps at this moment | `order.rush = true` |
| **Send to an exit** | Chooses the link. The last one before the order leaves counts | `send_to("shortest")` |
| **Count** | Counts how often this happens, for Results | `count("Checked")` |
| **Record a value** | Keeps the average, for Results | `record("Age", order.age)` |
| **Write a line** | Writes text or a value to Output | `print("Hello")` |
| **Use a function** | Does what a [function of your own](#functions-of-your-own) says | `walk_time(5)` |
| **Send a message** | Tells the order something, for the [arrows between its states](../states/) that wait for it | `message("cooled")` |
| **Give a value back** | Ends a function with a value. Only inside functions | `return 5` |
| **Wait** | Lets time pass | Only in diagrams |
| **Take workers** | Takes them from a Resource pool, and waits until enough are free | Only in diagrams |
| **Give workers back** | Gives them back | Only in diagrams |

Steps that let time pass are only possible when the order arrives, at objects with a waiting line. If workers are not given back, the order keeps them, and a [Release](../objects/release/) can free them later.

## The order

| Value | What it is | Can change |
| :-- | :-- | :-- |
| `order.rush` | Whether it is a rush order | Yes |
| `order.age` | Seconds since it was created | No |
| `order.number` | The first order is 1 | No |
| `order.type` | The name of its type, or `""` | No |
| `order.state` | The name of the [state](../states/) that it is in, or `""` | No |
| `order.work_time` | Seconds that the work takes, without setup. Only before work starts | Yes |
| `order.lines` | Your attribute *Lines* | Yes |

An attribute holds a number, a time, yes or no, a text or one of its choices. An attribute with spaces has underscores: *Number of lines* is `order.number_of_lines`. Other names stand in brackets: `order["น้ำหนัก"]`. When you rename an attribute, a type or a state, your logic follows.

## The model

| Value | What it is | Can change |
| :-- | :-- | :-- |
| `cartons` | Your [variable](../definitions/#attributes-and-variables) *cartons*. All objects see the same one | Yes |
| `walk_time` | Your input *Walk time* | No |
| `products["Chair"].pack_time` | A value of your [table](../definitions/#tables) *products*, in the row with this key | No |

A run stops when a table has no row with the key, and the message says which key it was.

## Functions

Times are in seconds, and distances in metres. In a field you can also type `5 min`.

The settings of objects take the same functions, such as `lognormal(5 min, 2 min)` for **Time each**. There a time always has its unit, and the spread is the standard deviation. [Use your own times and numbers](../../guides/values-that-vary/) shows which one to choose.

| Function | What it gives |
| :-- | :-- |
| `waiting_at(n)` | How many orders wait behind exit *n* |
| `distance_to(n)` | How far it is to the object behind exit *n* |
| `is_in("Good")` | Whether the order is in this state, or in one inside it |
| `time_of_day()` | Seconds since midnight |
| `seconds(n)`, `minutes(n)`, `hours(n)` | That time in seconds |
| `math.random()` | A number from 0 to 1. `math.random(6)` gives a whole number from 1 to 6 |
| `exponential(mean)` | A random time, often short |
| `uniform(least, most)` | Any value between two |
| `triangular(least, usual, most)` | A random value, mostly near the usual one |
| `normal(mean, spread)` | As often above the average as below it |
| `lognormal(mean, spread)` | Near the average, and now and then far longer |
| `gamma(mean, spread)` | From often short to around the average, by its spread |
| `erlang(mean, steps)` | A whole number of short steps after each other |
| `weibull(mean, ageing)` | Time until something fails. With *ageing* above 1, old ones fail more often |
| `poisson(mean)` | A whole number around the average |
| `values(a, 30, b, 70)` | One of your own values. After each value comes its share |
| `math.min`, `math.max` | The least or the most of several |
| `math.floor`, `math.ceil`, `math.round` | Rounds down, up, or to the nearest |
| `math.abs`, `math.sqrt` | Without its sign, and the square root |

Formulas use `+ - * / // %`, compare with `== ~= < <= > >=`, and join conditions with `and`, `or` and `not`.

Random functions follow the seed of the run, so the same seed gives the same day.

A number divided by 0 stops the run. A diagram stops at the step that did it. A script stops when it ends, and only if the result is still in the order by then.

## Functions of your own

A function is logic with a name that every object of the model can use. You find them in the **Definitions** tab.

| Part | Rules |
| :-- | :-- |
| Name | Letters, digits and `_`, and no digit at the start, such as `walk_time`. No name that is taken, such as `count` |
| Inputs | Numbers that it is given each time, with names like that of the function |
| Steps | All that take no time |
| Order | `order` is the one at the object that uses the function |
| Value | **Give a value back**, or `return` in a script. Every way through the function must end with it, or none |

What a function counts, records or writes belongs to the object that uses it. A random draw comes from the random numbers of that object.

A diagram can use a function that is a script, and the other way round. Both forms give the same results. Functions can use each other. Only a script can use itself.

## Limits of scripts

Scripts are [Luau](https://luau.org/), a kind of Lua. A model can come from anybody, so scripts cannot open files, use the network or run without end. One script that runs for too long stops the run, and the message names its line. To keep a value from one order to the next, use a [variable](../definitions/#attributes-and-variables).
