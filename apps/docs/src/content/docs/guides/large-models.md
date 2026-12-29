---
title: When a model gets large
description: What Jamlong does so that a large model does not freeze your computer, and what you can change.
---

Jamlong runs on your own computer, and every computer has an end. Before it comes to that, Jamlong shows less or pauses, and always says so. It never changes a result to be faster.

## The floor shows only some orders

The note *Showing 20,000 of 64,000 moving orders* at the bottom of the floor means that an even part of them is drawn. Orders in a [Storage](../../reference/objects/storage/) count too, so its racks can look emptier than they are. All numbers still count every order.

On a computer without a graphics card, fewer show, so that the picture keeps moving. Close other programs that draw a lot, or use **Fast-forward**, which draws nothing on the way.

A name that would cover another one is left out, and so are all names if very many objects are in view. Zoom in, and they come back. Point at an object to see its name at once.

## The output waits

Above 500 events each second, nobody can read the lines as they come. They wait until the run pauses or ends. Then **Oldest**, **Older**, **Newer** and **Newest** lead through every line of the run, and search looks through all of them.

A long run has millions of lines, too many to keep. Jamlong runs the model again to get the older ones, with the same result each time. That can take some seconds, and you can cancel it. **CSV** saves every line that the filters let through. A spreadsheet such as Excel opens about a million rows, so set a filter first.

## A run pauses by itself

A run pauses at 1,000,000 orders in the model, or after 100,000,000 events. The message names the object where most orders are, and selects it.

Look at that object first. A line that grows without end nearly always means that more orders arrive than the workers can serve. Add workers, or let fewer orders arrive. See [Waiting and load](../../concepts/waiting-and-load/).

If the model is right, press the yellow button or **Fast-forward** to go on. At 5,000,000 orders the run ends with an error, because the memory of a browser ends soon after.

## The engine stops or does not answer

If something was too much after all, the engine starts again by itself. Your model stays, and a message says what happened. If the engine does not answer for some seconds, you can wait, or press **Stop the engine**.

## Change the limits

**View**, **Limits…** lists all of them, with the standard and the most that is possible. A strong computer can take more, and a weak one runs more smoothly with less. Limits belong to you and your browser, not to the model.

| Limit | Standard | At most |
| :-- | --: | --: |
| Orders that glide | 10,000 | 50,000 |
| Orders on the floor | 20,000 | 100,000 |
| Names on the floor | 300 | 1,000 |
| Objects in a model | 3,000 | 20,000 |
| Output during a run, events each second | 500 | 5,000 |
| Orders in the model at once | 1,000,000 | 5,000,000 |
| Events in a run | 100,000,000 | 5,000,000,000 |
| Memory for an experiment, MB | 2,048 | 4,096 |

Orders that lie still in a Storage don't count as orders that glide.

One **Source** can bring at most 100,000 orders at a time.
