---
title: Find out why something happened
description: Follow one order through the day, and stop the run where it matters.
---

A result such as "20 minutes on average" does not say why. Three tools lead you to the moment where it happens.

## Follow one order

1. Run the model, and press the yellow button again to pause.
2. Click an order on the floor. It gets a yellow mark, and Details shows what it is: its type, its attributes, how long it has been in the model and where it is now.
3. Read **What happened to it**. Click a line to go back to that moment.

Details keeps up while the run goes on. An order that has left still shows its whole journey.

## Stop the run at an event

Select an object, and tick an event under **Stop the run when**, such as *an order cannot go on*. The run stops right after it happens, also in a fast-forward. **Continue** goes on to the next time.

- For one order, tick **Stop the run at its next event** while you follow it.
- For a step of your own logic, open **Advanced logic**, choose the step, and tick **Stop the run at this step**.

With nothing selected, Details lists all places where the run stops, and × takes one away. They are for you alone: they never change a result, and they are not saved with the model.

## Search in the output

The **Output** tab lists everything that happened, to the millisecond.

1. Select an object, and press **O**. The list now shows only that object.
2. Search for an order, for example `order 7`.
3. Click a line. The clock goes to that moment, and you see the floor as it was.

During a quick run the lines wait until it pauses or ends. Then all of them are there, page by page.

A line such as *Order 7 cannot go on yet* means that there is no space after it, so a worker or a [conveyor](../conveyors/) is blocked. Look at the next object, not at this one.
