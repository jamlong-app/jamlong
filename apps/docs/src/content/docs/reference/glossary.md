---
title: Glossary
description: The words of the studio and of simulation.
---

**Arrival rate.** Entities per hour, through the day and the week.

**Attribute.** Something known about each entity, such as its number of lines.

**Batch.** Several entities that move as one.

**Blocked.** The processing is done, but the entity cannot leave because there is no space after it.

**Buffer capacity.** How many finished entities have room at an object until they can go on.

**Capacity.** How many entities an object can process at the same time, or how many units a resource has.

**Changeover.** Setup that is only needed when the next entity is of another type.

**Conveyor.** A link on which entities travel behind each other and need room. *Accumulating* means that they move up when the first one has to wait.

**Entity.** Anything that moves through a model: an order, a patient, a part or a call.

**Entity type.** A kind of entity, with its own colour and attributes.

**Experiment.** Many runs of the model as it is and of its scenarios, to compare them.

**Exponential.** A distribution with many short times, and now and then a long one. Usual for customers who don't know of each other.

**Link.** The way between two objects. Its length and speed say how long the trip takes.

**Load.** The share of its time that a resource is needed. Above 100%, the queue grows without end. What a run measures of it is the *utilisation*.

**Confidence interval.** The range behind ±. The true average is in it, 95% sure.

**Cost to serve.** What one finished order of a type costs at every step. Books call the method *activity-based costing*.

**Deadlock.** Some wait for each other in a ring, so none of them can ever go on. Vehicles that keep apart can get into one.

**Distribution.** How often each value of something that varies comes up, such as exponential or lognormal. The studio shows each one as a picture.

**Downtime.** Time in which a machine or a place cannot work, such as a breakdown or maintenance.

**Dispatching rule.** Which job a free vehicle or machine takes next.

**Fleet.** Vehicles or people that carry entities over links.

**FIFO and LIFO.** First in, first out, and last in, first out. Two ranking rules.

**Function.** Logic with a name, which every object of the model can use.

**Logic.** Steps of your own in what an object does, as a flowchart or as a script.

**Message.** A word that logic sends to an entity, for the arrows between its states that wait for it.

**Object.** A thing on the floor that does something with entities: a Source, a Service and so on.

**Holding cost.** What it costs to hold one entity somewhere for an hour.

**Idle.** Paid, but not busy. Being blocked counts as idle.

**Key.** The column of a table that tells its rows apart, such as the name of the product.

**Object group.** Objects that are chosen or measured as one.

**Heatmap.** Colours on the floor that show how much goes on at each place.

**Pack.** Ready-made parts for one kind of business, such as warehousing. Each part is a subsystem that you can open and change.

**Parameter.** A value with a name that several objects share. An experiment can vary it.

**Percentile.** The 95th percentile is the value that 95 of 100 stay below. The 50th is the *median*.

**Path.** A way on the floor that links can follow, such as an aisle. It can be one way, or too narrow for two vehicles that meet.

**Preemption.** Urgent work that interrupts other work. That goes on later, or begins again.

**Ranking rule.** Which of the waiting entities is served next, such as FIFO or high priority first.

**Replication.** One of many independent runs of the same model, each with other random numbers.

**Reneging.** Leaving a queue because the wait is too long.

**Resource.** Someone or something that is needed for work and can be busy elsewhere, such as a forklift. Taking one is to *seize* it, and giving it back is to *release* it.

**Routing rule.** How an entity gets its exit when an object has several links, such as the shortest queue or round robin.

**Run.** One simulated period, from the start time to the stop time, on one day or several.

**Scenario.** A model with its settings. Two runs of the same model belong to one scenario. In an experiment, a scenario is the model with some settings changed.

**Schedule.** A number that changes during the day and the week, such as the capacity of a shift.

**Script.** Logic as text, in the language Luau.

**Seed.** The number that decides which random numbers a run gets. The same seed gives the same day.

**Pareto.** The few that make up most of the whole, such as 3 of 20 objects with 80% of the cost. Also called *80/20* or *ABC analysis*.

**Statistic.** Something that a run measures under a name of your own. Other programs say *tally* for times and *state statistic* for levels.

**Storage.** Racks with places for entities, and the machines that serve them. A crane that runs by itself in one aisle is also called an *AS/RS*, for automated storage and retrieval system.

**State.** What an entity can be in, such as fresh or spoiled. A drawing of states and the arrows between them is called a *statechart*.

**Stop.** A place where a run pauses by itself, to look at what happens there. Programmers say *breakpoint*.

**Subsystem.** A part of a model that is one block on the floor and has a floor of its own. All copies share the inside.

**Test.** A result that you expect of a model, as a range. It shows after a change whether the model still does what it should.

**Table.** Rows of data in the model, such as products or orders.

**Target.** The time within which entities should be done.

**Uptime.** How long something works between two failures.

**Utilisation.** The share of the capacity that is busy.

**Variable.** A value of the whole model that logic changes during a run, such as a stock.

**Zone.** The marked space at an object where entities wait or stand when they are done.

**Warm-up.** The start of a run that is left out of the results, because the floor is still filling up.
