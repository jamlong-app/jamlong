---
title: Glossary
description: The words of the studio and of simulation.
---

**Arrival rate.** How many orders come in an hour, through the day and the week.

**Attribute.** Something known about each order, such as its number of lines.

**Blocked.** A worker is done, but cannot put the order down because there is no space after them.

**Changeover.** Setup that is only needed when the next order is of another type.

**Conveyor.** A link on which orders travel behind each other and need room. *Accumulating* means that they move up when the first one has to wait.

**Entity.** In simulation books, anything that moves through a model. The studio says *order*.

**Experiment.** Many runs of the model as it is and of its scenarios, to compare them.

**Exponential.** The pattern behind **Often short**: many short times, and now and then a long one. Usual for customers who don't know of each other.

**Link.** The way between two objects. Its length and speed say how long the trip takes.

**Load.** Several orders that move as one, made by a Batch. Also the share of their time that workers are needed. Also called utilisation.

**Confidence interval.** The range behind ±. The true average is in it, 95% sure.

**Cost to serve.** What one finished order of a type costs at every step. Books call the method *activity-based costing*.

**Deadlock.** Some wait for each other in a ring, so none of them can ever go on. Vehicles that keep apart can get into one.

**Distribution.** How often each value of something that varies comes up, such as exponential or lognormal. The studio calls it *variation*, and shows it as a picture.

**Downtime.** Time in which a machine or a place cannot work, such as a breakdown or maintenance.

**Fleet.** Vehicles or people that carry orders over links. Which one goes where is called *dispatching* in simulation books.

**Function.** Logic with a name, which every object of the model can use.

**Logic.** Steps of your own in what an object does, as a flowchart or as a script.

**Message.** A word that logic sends to an order, for the arrows between its states that wait for it.

**Object.** A thing on the floor that does something with orders: a Source, a Service and so on.

**Input.** A value with a name that several objects share. In other programs, *parameter*.

**Idle.** Paid, but not working on an order. Being blocked counts as idle.

**Key.** The column of a table that tells its rows apart, such as the name of the product.

**Object group.** Objects that are chosen or measured as one.

**Heatmap.** Colours on the floor that show how much goes on at each place.

**Pack.** Ready-made parts for one kind of business, such as warehousing. Each part is a subsystem that you can open and change.

**Path.** A way on the floor that links can follow, such as an aisle. It can be one way, or too narrow for two vehicles that meet.

**Preemption.** Urgent work that interrupts other work. The studio says *interrupt*.

**Replication.** One of many independent runs of the same model, each with other random numbers.

**Reneging.** Leaving a line because the wait is too long. The studio says *give up*.

**Resource.** Someone or something that is needed for work and can be busy elsewhere, such as a forklift.

**Run.** One simulated period, from the start time to the stop time, on one day or several.

**Scenario.** A model with its settings. Two runs of the same model belong to one scenario. In an experiment, a scenario is the model with some settings changed.

**Schedule.** A number that changes during the day and the week, such as the people on a shift.

**Script.** Logic as text, in the language Luau.

**Seed.** The number that decides which random numbers a run gets. The same seed gives the same day.

**Pareto.** The few that make up most of the whole, such as 3 of 20 objects with 80% of the cost. Also called *80/20* or *ABC analysis*.

**Statistic.** Something that a run measures under a name of your own. Other programs say *tally* for times and *state statistic* for levels.

**Storage.** Racks with places for orders, and the machines that serve them. A crane that runs by itself in one aisle is also called an *AS/RS*, for automated storage and retrieval system.

**State.** What an order can be in, such as fresh or spoiled. A drawing of states and the arrows between them is called a *statechart*.

**Stop.** A place where a run pauses by itself, to look at what happens there. Programmers say *breakpoint*.

**Subsystem.** A part of a model that is one block on the floor and has a floor of its own. All copies share the inside.

**Test.** A result that you expect of a model, as a range. It shows after a change whether the model still does what it should.

**Table.** Rows of data in the model, such as products or orders.

**Target.** The time within which orders should be done.

**Type.** A kind of order, with its own colour and attributes. In simulation books, *entity type*.

**Variable.** A value of the whole model that logic changes during a run, such as a stock.

**Zone.** The marked space at an object where orders wait or stand when they are done.

**Warm-up.** The start of a run that is left out of the results, because the floor is still filling up.
