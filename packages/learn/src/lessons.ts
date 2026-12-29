import { DAY_SHIFT } from "@jamlong/document";
import type { Logic, LogicStep, Quantity } from "@jamlong/schema-types";
import type { Lesson } from "./lesson";

const _minutes = (value: number): Quantity => ({ value, unit: "min" });
const varies = (mean: number) => `exponential(${mean} min)`;
const steady = (value: number) => `${value} min`;

/** The day of the packers, with so many at 12:00. */
const lunchWith = (level: number) =>
  DAY_SHIFT.map((it) => (it.from === "12:00" ? { ...it, level } : it));

const ifRush = (step: LogicStep): LogicStep[] => [
  { do: "if", test: "entity.high_priority", yes: [step], no: [] },
];
const timeRush: Logic = {
  steps: {
    on_arrive: ifRush({
      ...{ do: "record", name: "Rush orders", value: "entity.age" },
    }),
  },
};
const helpRush: Logic = {
  steps: {
    on_start: ifRush({
      ...{ do: "set", what: "entity.work_time" },
      to: "entity.work_time * 0.5",
    }),
  },
};
/** What the studio makes of `helpRush`. */
const helpRushScript: Logic = {
  script: `-- When an entity arrives
function on_arrive(entity)
end

-- Before processing starts
function on_start(entity)
  if entity.high_priority then
    entity.work_time = entity.work_time * 0.5
  end
end

-- After processing ends
function on_finish(entity)
end
`,
};

export const lessons: Lesson[] = [
  {
    id: "first-queue",
    title: "Your first queue",
    minutes: 5,
    goal: "Build a packing table, watch orders pass through it, and shorten the wait.",
    steps: [
      {
        title: "Orders come in",
        say: [
          "You will build a small packing table. Whatever moves through a model is called an entity. Here the entities are orders, so start with a Source: the place where they enter your model.",
          "In the Objects panel on the left, drag Source onto the floor. Clicking it works too.",
        ],
        point: "source",
        checks: [{ check: "object", kind: "source" }],
        hint: "The Objects panel is on the left. If it is folded away, open it with the arrow at the top, or from the View menu.",
        solve: [{ do: "add", kind: "source" }],
        why: ["This Source creates an order about every 5 minutes."],
      },
      {
        title: "Someone packs them",
        say: [
          "Now add a Service: a place where someone works on each order.",
          "The yellow + on your Source offers what can come next. Choose Service there, and the link between the two is made for you.",
        ],
        point: "add-next",
        checks: [
          { check: "object", kind: "service" },
          { check: "link", from: "source", to: "service" },
        ],
        hint: "Click the Source to see its +. If you already have a Service, drag from the green node on the Source to the blue node on the Service.",
        solve: [
          { do: "add", kind: "service", after: "source" },
          { do: "link", from: "source", to: "service" },
        ],
        why: [
          "A Service has three parts, from left to right: orders that wait, the worker, and orders that are done.",
        ],
      },
      {
        title: "And they leave",
        say: [
          "Orders need somewhere to go. Add a Sink after the Service: that is where they leave your model.",
        ],
        point: "add-next",
        checks: [
          { check: "object", kind: "sink" },
          { check: "link", from: "service", to: "sink" },
        ],
        hint: "Click the Service, then its yellow +, and choose Sink.",
        solve: [
          { do: "add", kind: "sink", after: "service" },
          { do: "link", from: "service", to: "sink" },
        ],
        why: ["Source, Service, Sink: that is a complete model."],
      },
      {
        title: "Watch it work",
        say: [
          "Press the yellow play button at the bottom, or the space bar. The clock beside it starts at 08:00, and each second shows a minute of the working day.",
          "The first order can take a few minutes to arrive. Speed, at the bottom right, makes the day go faster.",
        ],
        point: "run",
        checks: [{ check: "started" }],
        hint: "Run is the yellow button at the bottom left.",
        solve: [{ do: "run" }],
        why: [
          "The ring on the floor shows how far the worker is with an order. The light turns green while there is work.",
        ],
      },
      {
        title: "See the whole day",
        say: [
          "You don't have to wait for the evening. Fast-forward computes the rest of the day at once.",
        ],
        point: "fast-forward",
        checks: [{ check: "finished" }],
        hint: "Fast-forward is at the bottom, beside Stop.",
        solve: [{ do: "fastForward" }],
        why: [
          "The chart shows how many orders were at the table through the day. Beside it is the average time in system: how long an order took from start to finish.",
          "Packing takes 4 minutes on average, but orders take longer than that. The rest is waiting.",
        ],
      },
      {
        title: "Add a second packer",
        say: [
          "What if two people packed? Select the Service and set Capacity to 2 in the Details panel on the right. Then press Fast-forward again.",
        ],
        point: "workers",
        checks: [
          { check: "setting", kind: "service", key: "workers", min: 2 },
          { check: "finished" },
        ],
        hint: "Click the Service on the floor first. Capacity is in its Details, under Processing.",
        solve: [
          { do: "set", kind: "service", key: "workers", value: 2 },
          { do: "fastForward" },
        ],
        why: [
          "Open the Runs tab. It lists both days, what you changed between them, and how the average time changed.",
        ],
      },
    ],
    learned: [
      "A model is a set of objects, joined by links.",
      "Orders wait when they arrive while the worker is busy, even if the worker has enough time on average.",
      "One simulated day is one possible day, not a forecast. A later lesson shows how to compare many of them.",
    ],
  },
  {
    id: "near-full-load",
    title: "Why queues explode near full load",
    minutes: 8,
    goal: "Find out why a table with enough time for every order still has a long line.",
    start: "single-server",
    steps: [
      {
        title: "A calm day",
        say: [
          "This table gets an order about every 5 minutes, and packing takes 4. The packer is needed for 4 of every 5 minutes: a load of 80%.",
          "Press Fast-forward, and look at the average time.",
        ],
        point: "fast-forward",
        checks: [{ check: "finished" }],
        hint: "Fast-forward is at the bottom. Results opens above it.",
        solve: [{ do: "fastForward" }],
        why: [
          "Remember the average time. You will compare it with a busier day.",
        ],
      },
      {
        title: "Make a guess",
        say: [
          "Business grows a little: now an order comes every 4.2 minutes. That is still slower than packing, so the packer can keep up. The load rises from 80% to 95%.",
        ],
        checks: [{ check: "answered" }],
        solve: [{ do: "answer" }],
        question: {
          ask: "What happens to the average time that an order takes?",
          options: [
            {
              text: "It hardly changes, the packer keeps up",
              why: "The packer keeps up on average. But orders don't arrive on average: some come close together, and near full load there is no free time to catch up.",
            },
            {
              text: "It grows by about a fifth, like the number of orders",
              why: "That would be so if time grew in step with the load. Near full load it grows much faster, because the packer has no free time left to catch up.",
            },
            {
              text: "It grows by half or more",
              right: true,
              why: "Right. Near full load there is no free time left to catch up after a busy moment, so the line stays.",
            },
          ],
        },
      },
      {
        title: "Try it",
        say: [
          "Select Orders arrive, and set Mean to 4.2 min. Then press Fast-forward.",
        ],
        point: "every",
        checks: [
          { check: "setting", kind: "source", key: "every", max: 252 },
          {
            check: "variation",
            kind: "source",
            key: "every",
            from: "exponential",
          },
          { check: "finished" },
        ],
        hint: "Click Orders arrive on the floor. Mean is in its Details on the right, below Interarrival time. Type 4.2 min, and the function above it follows.",
        solve: [
          { do: "set", kind: "source", key: "every", value: varies(4.2) },
          { do: "fastForward" },
        ],
        why: [
          "In the chart, the line builds up, and takes hours to go away.",
          "This is one day. Over 30 days, the average time rises from about 15 minutes to about 23.",
        ],
      },
      {
        title: "Take away the chance",
        say: [
          "Is the load to blame? Keep it the same, but let nothing vary: an order exactly every 4.2 minutes, packed in exactly 4.",
          "Set Distribution to Constant for Orders arrive, and also for Packing. Then press Fast-forward.",
        ],
        point: "every-variation",
        checks: [
          {
            check: "variation",
            kind: "source",
            key: "every",
            from: "constant",
          },
          { check: "setting", kind: "source", key: "every", max: 252 },
          {
            check: "variation",
            kind: "service",
            key: "time",
            from: "constant",
          },
          { check: "finished" },
        ],
        hint: "Distribution is just below Interarrival time, and below Processing time. Change both objects.",
        solve: [
          { do: "set", kind: "source", key: "every", value: steady(4.2) },
          { do: "set", kind: "service", key: "time", value: steady(4) },
          { do: "fastForward" },
        ],
        why: [
          "Nobody waits, at the same load of 95%. So it takes both to make a long line: a high load, and times that vary.",
          "This is why a calculation with averages alone misses the line completely.",
        ],
      },
      {
        title: "Give it some room",
        say: [
          "Real days do vary. Set Distribution back to Exponential for both, and set the Capacity of Packing to 2. Then press Fast-forward.",
        ],
        point: "workers",
        checks: [
          {
            check: "variation",
            kind: "source",
            key: "every",
            from: "exponential",
          },
          {
            check: "variation",
            kind: "service",
            key: "time",
            from: "exponential",
          },
          { check: "setting", kind: "service", key: "workers", min: 2 },
          { check: "finished" },
        ],
        hint: "Press Distribution in both objects, and choose Exponential. Capacity is in the Details of Packing.",
        solve: [
          { do: "set", kind: "source", key: "every", value: varies(4.2) },
          { do: "set", kind: "service", key: "time", value: varies(4) },
          { do: "set", kind: "service", key: "workers", value: 2 },
          { do: "fastForward" },
        ],
        why: [
          "The line is almost gone. Each packer now works about half of the time, and that free time is what keeps the line short.",
        ],
      },
    ],
    learned: [
      "Waiting grows slowly at first, then very fast as the load comes near 100%.",
      "Variability makes queues. Without it, a table can be almost fully loaded and nobody waits.",
      "Workers who are free some of the time are not a waste: they keep the line short.",
    ],
  },
  {
    id: "staff-and-shifts",
    title: "Staff and shifts",
    minutes: 10,
    goal: "Give two packers their working hours and a lunch break, and see what a machine that breaks down does to the wait.",
    start: "single-server-two",
    steps: [
      {
        title: "Two packers, all day",
        say: [
          "Here, two packers work from 08:00 to 16:00 without a break. Orders come about every 4.2 minutes.",
          "Press Fast-forward, and remember the average time.",
        ],
        point: "fast-forward",
        checks: [{ check: "finished" }],
        hint: "Fast-forward is at the bottom. Results opens above it.",
        solve: [{ do: "fastForward" }],
        why: [
          "Over 30 days, an order takes about 5 minutes here. Most of that is packing.",
        ],
      },
      {
        title: "Write down the shift",
        say: [
          "People take breaks. Working hours are written down once, in the Definitions tab. Open it, choose Schedules, and press Add a schedule.",
          "A schedule is a list of times, and a number from each time on. This one begins with 2 at 08:00, 1 at 12:00 and 2 at 13:00: the packers have lunch one after the other. The picture below the table shows the day.",
        ],
        point: "definitions",
        checks: [{ check: "defined", kind: "schedule" }],
        hint: "Definitions is at the top, beside Workspace. The key 2 opens it as well.",
        solve: [{ do: "schedule" }],
        why: [
          "A schedule does nothing until an object follows it. Several objects can follow the same one.",
        ],
      },
      {
        title: "Let Packing follow it",
        say: [
          "Go back to the Workspace and select Packing. In its Details, under Processing, choose your schedule at the setting Schedule. Then press Fast-forward.",
        ],
        point: "schedule",
        checks: [
          { check: "names", kind: "service", key: "schedule", of: "schedule" },
          { check: "level", at: "12:30", min: 1, max: 1 },
          { check: "finished" },
        ],
        hint: "Click Packing on the floor, and look for Schedule in Details. The list names every schedule of the model.",
        solve: [
          { do: "name", kind: "service", key: "schedule", of: "schedule" },
          { do: "fastForward" },
        ],
        why: [
          "In the chart, a small line may build up after 12:00. Over 30 days, an order now takes about 6 minutes instead of 5.",
        ],
      },
      {
        title: "Make a guess",
        say: [
          "The packers would like to have lunch together. From 12:00 to 13:00 nobody packs, but orders keep coming.",
        ],
        checks: [{ check: "answered" }],
        solve: [{ do: "answer" }],
        question: {
          ask: "What happens to the average time of all orders of the day?",
          options: [
            {
              text: "Hardly anything, it is only one hour of eight",
              why: "About 14 orders come in that hour, and each waits until 13:00 or longer. Those who come after them wait behind that line.",
            },
            {
              text: "It doubles",
              right: true,
              why: "Right. The orders of that hour wait long, and so do those who come after them, until the line is gone.",
            },
            {
              text: "It becomes ten times as long",
              why: "It is not that bad: two packers have enough free time in the afternoon to work the line away.",
            },
          ],
        },
      },
      {
        title: "Lunch together",
        say: [
          "Open Definitions again, and change the number at 12:00 to 0. Then press Fast-forward.",
        ],
        point: "hours",
        checks: [
          { check: "level", at: "12:30", max: 0 },
          { check: "names", kind: "service", key: "schedule", of: "schedule" },
          { check: "finished" },
        ],
        hint: "The times are in Details, under Hours. The second line is 12:00.",
        solve: [{ do: "schedule", times: lunchWith(0) }, { do: "fastForward" }],
        why: [
          "The chart shows the line of the lunch hour, and how long it takes to go away. Over 30 days, an order takes about 12 minutes: twice as long, with nearly the same hours of work.",
          "Whoever is packing at 12:00 finishes that order first. The setting At the end, at Packing, can change that.",
        ],
      },
      {
        title: "The label printer breaks",
        say: [
          "Put the number at 12:00 back to 1, and go back to the Workspace. Now the printer: about every 2 hours it breaks down, and then nobody can pack for about 20 minutes.",
          "Add a Downtime. For Applies to choose Packing, for Uptime 120 min, and for Time to repair 20 min, both with Distribution at Exponential. Then press Fast-forward.",
        ],
        point: "downtime",
        checks: [
          { check: "level", at: "12:30", min: 1, max: 1 },
          { check: "names", kind: "downtime", key: "stops", of: "service" },
          {
            check: "setting",
            kind: "downtime",
            key: "every",
            min: 7200,
            max: 7200,
          },
          {
            check: "setting",
            kind: "downtime",
            key: "lasts",
            min: 1200,
            max: 1200,
          },
          { check: "finished" },
        ],
        hint: "Downtime is in the Objects panel, under Resources. It has no links.",
        solve: [
          { do: "schedule", times: lunchWith(1) },
          { do: "add", kind: "downtime" },
          { do: "name", kind: "downtime", key: "stops", of: "service" },
          { do: "set", kind: "downtime", key: "every", value: varies(120) },
          { do: "set", kind: "downtime", key: "lasts", value: varies(20) },
          { do: "set", kind: "downtime", key: "work", value: "goOn" },
          { do: "fastForward" },
        ],
        why: [
          "Results now counts the stops, and their share of the time. Over 30 days, an order takes about 15 minutes, although the printer works most of the time.",
          "Days differ a lot: on a lucky day nothing breaks. One run says little here.",
        ],
      },
    ],
    learned: [
      "A schedule holds the working hours, and objects follow it.",
      "One hour without workers costs far more than its share of the day, because the line has to be worked away afterwards.",
      "Rare, long stops hurt more than their share of the time suggests.",
    ],
  },
  {
    id: "rush-orders",
    title: "Rush orders",
    minutes: 12,
    goal: "Get rush orders out sooner: with a setting, with a flowchart, and with the same flowchart as a script.",
    start: "rush-line",
    steps: [
      {
        title: "One line for all",
        say: [
          "One person packs an order in about 4 minutes, and one comes about every 5 minutes. 20% of them are rush orders: they have a high priority, and another colour.",
          "Press Fast-forward, and look at the average time.",
        ],
        point: "fast-forward",
        checks: [{ check: "finished" }],
        hint: "Fast-forward is at the bottom. Results opens above it.",
        solve: [{ do: "fastForward" }],
        why: [
          "Over 30 days, an order takes about 15 minutes. But how long do the rush orders take? The results do not say.",
        ],
      },
      {
        title: "Ask for a number of your own",
        say: [
          "Select Shipped. At the bottom of Details, under Advanced logic, press Edit logic. You see what a Sink does with an order. Each + is a place for a step of yours.",
          "Click the first +, and choose Decision. It asks “High priority?” by itself. Click the + on its Yes side, and choose Record a value: that keeps the average Age.",
          "Give the record the name Rush orders. Press Apply, and then Fast-forward.",
        ],
        point: "logic",
        checks: [
          {
            check: "logic",
            kind: "sink",
            uses: ["entity.high_priority", "entity.age"],
          },
          { check: "finished" },
        ],
        hint: "The name is on the right, after you added the step. It must be on the Yes side, or it counts all orders.",
        solve: [
          { do: "logic", kind: "sink", logic: timeRush },
          { do: "fastForward" },
        ],
        why: [
          "Results has a new line: how many rush orders there were, and how old they were on average. Over 30 days, that is about 14 minutes. They wait like everybody else.",
        ],
      },
      {
        title: "Make a guess",
        say: [
          "You could let rush orders go first in the line. The packer works as fast as before.",
        ],
        checks: [{ check: "answered" }],
        solve: [{ do: "answer" }],
        question: {
          ask: "What happens to the average of all orders?",
          options: [
            {
              text: "It falls, because rush orders are faster",
              why: "Rush orders are, but somebody else waits in their place.",
            },
            {
              text: "It stays about the same",
              right: true,
              why: "Right. The line is as long as before. Only the places in it change.",
            },
            {
              text: "It doubles",
              why: "Others wait a little longer, but there are four of them for each rush order.",
            },
          ],
        },
      },
      {
        title: "First a setting",
        say: [
          "Look for a setting before you build logic. Select Packing, and change Ranking rule to High priority first. Then press Fast-forward.",
        ],
        point: "order",
        checks: [
          { check: "choice", kind: "service", key: "order", is: "rushFirst" },
          { check: "finished" },
        ],
        hint: "Ranking rule is in Details, under Input queue.",
        solve: [
          { do: "set", kind: "service", key: "order", value: "rushFirst" },
          { do: "fastForward" },
        ],
        why: [
          "Over 30 days, rush orders now take about 7 minutes, and all orders together still about 15.",
        ],
      },
      {
        title: "Then a flowchart",
        say: [
          "A colleague helps with each rush order, so it takes half the time. No setting does that. Select Packing, and press Edit logic.",
          "Click the + just below “Wait for free capacity”, and add a Decision. On its Yes side, choose Set a value: change Processing time, multiply by 0.5.",
          "Press Validate to try it on one day. Then press Apply, and Fast-forward.",
        ],
        point: "logic",
        checks: [
          {
            check: "logic",
            kind: "service",
            uses: ["entity.high_priority", "entity.work_time * 0.5"],
          },
          { check: "finished" },
        ],
        hint: "Steps below “Wait for free capacity” run before the processing starts. Only there can you change the processing time.",
        solve: [
          { do: "logic", kind: "service", logic: helpRush },
          { do: "fastForward" },
        ],
        why: [
          "Over 30 days, rush orders take about 5 minutes, and all orders about 11: less work makes the line shorter for everybody.",
          "Open the logic again, and the diagram shows how many orders took each side.",
        ],
      },
      {
        title: "The same as a script",
        say: [
          "Some people prefer to write. Open the logic of Packing once more, and click Lua script at the top: your diagram becomes a few lines of text. Press Apply, and then Fast-forward.",
        ],
        point: "logic",
        checks: [
          {
            check: "logic",
            kind: "service",
            uses: ["entity.high_priority", "entity.work_time * 0.5"],
            as: "script",
          },
          { check: "finished" },
        ],
        hint: "Process diagram and Lua script are the two buttons at the top of the window.",
        solve: [
          { do: "logic", kind: "service", logic: helpRushScript },
          { do: "fastForward" },
        ],
        why: [
          "Every number is the same as before, because it is the same logic. Click Process diagram to go back.",
        ],
      },
    ],
    learned: [
      "Look for a setting first. Most rules are one.",
      "A flowchart adds steps of your own at the moments of an object. Nobody needs to write code for that.",
      "A script is the same logic as text. What you can draw, you can also read as a script.",
      "The ranking rule changes who waits, not how much waiting there is. Less work does.",
    ],
  },
  {
    id: "better-or-luck",
    title: "Is it really better?",
    minutes: 12,
    goal: "Compare an idea with today, and find out whether the difference is real or luck.",
    start: "single-server",
    steps: [
      {
        title: "One day",
        say: [
          "One person packs an order in 4 minutes on average, some much faster and some much slower. An order comes about every 5 minutes.",
          "Press Fast-forward, and look at the average time.",
        ],
        point: "fast-forward",
        checks: [{ check: "finished" }],
        hint: "Fast-forward is at the bottom. Results opens above it.",
        solve: [{ do: "fastForward" }],
        why: ["An order took 6.6 minutes on this day. Remember that number."],
      },
      {
        title: "An idea",
        say: [
          "A machine could pack every order in exactly 4.2 minutes. That is slower on average, but always the same. Would orders get out sooner?",
          "Open the Run menu and choose Experiment. Press Add a scenario. Under Change a setting, choose Packing and then Processing time. Type 4.2 min, so that it is always the same.",
          "Set Replications to 1, and press Run experiment. The model on the floor stays as it is.",
        ],
        point: "run-experiment",
        checks: [
          {
            ...{ check: "scenario", kind: "service", key: "time" },
            ...{ from: "constant", min: 252, max: 252 },
          },
          { check: "compared", min: 1, max: 1 },
        ],
        hint: "Processing time holds exponential(4 min). Type 4.2 min in its place. Replications is at the bottom.",
        solve: [
          {
            ...{ do: "scenario", name: "Steady machine" },
            ...{ kind: "service", key: "time" },
            value: "4.2 min",
          },
          { do: "experiment", runs: 1 },
        ],
        why: [
          "Both scenarios got the same orders at the same times. With the machine an order took 8.2 minutes, and without it 6.6.",
        ],
      },
      {
        title: "Decide",
        say: ["So on this day, the machine was slower."],
        checks: [{ check: "answered" }],
        solve: [{ do: "answer" }],
        question: {
          ask: "Should you forget about the machine?",
          options: [
            {
              text: "Yes, it was 1.6 minutes slower",
              why: "On this day, yes. On another day it can be the other way round.",
            },
            {
              text: "I cannot tell from one day",
              right: true,
              why: "Right. Days differ a lot by chance, and this is only one of them.",
            },
            {
              text: "No, a machine is always better",
              why: "It is slower on average, so that is not certain at all.",
            },
          ],
        },
      },
      {
        title: "Ten days",
        say: ["Set Replications to 10, and run the others."],
        point: "run-experiment",
        checks: [{ check: "compared", min: 10, max: 99 }],
        hint: "Runs that are done are kept. Only the missing ones are made.",
        solve: [{ do: "experiment", runs: 10 }],
        why: [
          "Now the machine looks a little better: 12.7 minutes instead of 13.6. But the difference is −51 seconds ± 4.5 minutes, so it could just as well be worse.",
          "The table says so, and also about how many runs would tell: 209.",
        ],
      },
      {
        title: "As many as it takes",
        say: ["Set Replications to 200, and run the others."],
        point: "run-experiment",
        checks: [{ check: "compared", min: 200 }],
        solve: [{ do: "experiment", runs: 200 }],
        why: [
          "The machine saves 2.6 minutes, ± 1 minute. It is not by chance. The first day told you the opposite!",
          "Although it is slower, it never takes very long for one order, and that is what makes lines long. Click the two scenarios, and compare how the runs came out.",
        ],
      },
      {
        title: "Leave out the start?",
        say: [
          "The other picture shows how many orders are in the model over time. Every day begins with an empty line, so the first hour is quieter than the rest.",
          "For work that never stops, such as a factory that runs day and night, an empty start is not real. For that, you can leave out the first hours. It is called a warm-up.",
        ],
        checks: [{ check: "answered" }],
        solve: [{ do: "answer" }],
        question: {
          ask: "Our packing table opens at 8:00 and closes at 16:00. Should you leave out the first hour?",
          options: [
            {
              text: "Yes, it makes the average look too good",
              why: "But the quiet first hour is real here. It happens every morning.",
            },
            {
              text: "No, each day really begins empty",
              right: true,
              why: "Right. Leave out only what never happens in real life.",
            },
          ],
        },
      },
    ],
    learned: [
      "One run is one day. A single day can say the opposite of the truth.",
      "± says how sure the average is. If the difference can be on both sides of zero, it could be chance.",
      "Four times as many runs make ± about half as wide.",
      "Leave out a warm-up only for work that never starts empty.",
    ],
  },
  {
    id: "reusable-blocks",
    title: "Reusable blocks",
    minutes: 10,
    goal: "Turn a packing table into one block, put a second one beside it, and change both at once.",
    start: "table",
    steps: [
      {
        title: "One table is not enough",
        say: [
          "An order comes about every 3 minutes. One person packs it in about 4 minutes, and another one weighs it.",
          "Press Fast-forward, and look at the chart.",
        ],
        point: "fast-forward",
        checks: [{ check: "finished" }],
        hint: "Fast-forward is at the bottom. Results opens above it.",
        solve: [{ do: "fastForward" }],
        why: [
          "The line only grows, because orders come faster than one person can pack. You need a second table, with the same two jobs.",
        ],
      },
      {
        title: "Make one block of it",
        say: [
          "You could draw everything twice. Instead, make a block of your own.",
          "Click Packing, then hold Shift and click Weighing, so both are selected. Right-click one of them, and choose Group into subsystem.",
        ],
        checks: [{ check: "grouped", kind: "service" }],
        hint: "With both selected, you can also press Ctrl+G, or Cmd+G on a Mac.",
        solve: [{ do: "group", kind: "service" }],
        why: [
          "The two are now inside one Subsystem. Orders go in on its left side and come out on its right, and nothing else changed.",
        ],
      },
      {
        title: "Look inside",
        say: [
          "Double-click the Subsystem. It opens a floor of its own, with a Way in and a Way out where the links were.",
          "Not every table has as many packers. Select Packing. In Details, press the button beside Capacity: now each table can set its own number.",
        ],
        point: "workers",
        checks: [{ check: "shown", kind: "service", key: "workers" }],
        hint: "The button has an arrow that points out of a box. It is to the right of the field.",
        solve: [{ do: "show", kind: "service", key: "workers" }],
        why: [
          "Everything else stays the same in all tables. Above the floor you see where you are. Click the name of the model there to go back.",
        ],
      },
      {
        title: "A second table",
        say: [
          "Back on the main floor, select the Subsystem and press Ctrl+D to duplicate it.",
          "Link the new one like the first: from Orders arrive, and to Shipped. Then press Fast-forward.",
        ],
        checks: [{ check: "copies", min: 2 }, { check: "finished" }],
        hint: "Drag from the + at Orders arrive to the second table, and from the + at that table to Shipped.",
        solve: [{ do: "copy" }, { do: "fastForward" }],
        why: [
          "Each order goes to the table with the shorter line. Over 30 days, an order now takes about 8 minutes.",
        ],
      },
      {
        title: "One table gets help",
        say: [
          "A second packer comes to the new table. Select it, and in Details change Packing, capacity to 2. Then press Fast-forward.",
        ],
        checks: [
          { check: "own", key: "workers", min: 2 },
          { check: "finished" },
        ],
        hint: "Click the second table once. Its settings are in Details, under Settings.",
        solve: [{ do: "own", key: "workers", value: 2 }, { do: "fastForward" }],
        why: [
          "Only this table changed. Over 30 days, an order takes about 6 minutes.",
        ],
      },
      {
        title: "Make a guess",
        say: [
          "Better tape makes packing faster: 3 minutes instead of 4. You open the first table, and change the time of Packing there.",
        ],
        checks: [{ check: "answered" }],
        solve: [{ do: "answer" }],
        question: {
          ask: "What happens at the second table?",
          options: [
            {
              text: "Nothing, it still takes 4 minutes",
              why: "It would, if you had drawn it twice. But both are copies of the same block.",
            },
            {
              text: "It takes 3 minutes there too",
              right: true,
              why: "Right. The inside belongs to all copies. Only what a table sets for itself stays its own.",
            },
            {
              text: "It loses its second packer",
              why: "No, what a copy sets for itself stays as it is.",
            },
          ],
        },
      },
      {
        title: "Change both at once",
        say: [
          "Try it: double-click one of the tables, select Packing, and change Processing time to 3 min. Then press Fast-forward.",
        ],
        point: "time",
        checks: [
          {
            check: "setting",
            kind: "service",
            key: "time",
            min: 180,
            max: 180,
          },
          { check: "copies", min: 2 },
          { check: "finished" },
        ],
        hint: "Processing time is in the Details of Packing, under Processing.",
        solve: [
          { do: "set", kind: "service", key: "time", value: varies(3) },
          { do: "fastForward" },
        ],
        why: [
          "One change, two faster tables: over 30 days, an order takes about 4 minutes.",
          "Your block is now in the Objects panel, under Subsystems. A third table is one click away.",
        ],
      },
    ],
    learned: [
      "Group what belongs together into a Subsystem, and use it as often as you need.",
      "The inside is the same in every copy. What you show outside, each copy sets for itself.",
      "Fewer things on the floor make a model easier to read, and a change is made once.",
    ],
  },
  {
    id: "build-a-warehouse",
    title: "Build a warehouse",
    minutes: 15,
    goal: "Fetch pallets from racks, let forklifts carry them, and find out how many forklifts you need.",
    start: "small-warehouse",
    steps: [
      {
        title: "Racks that fill up",
        say: [
          "A pallet arrives about every 3 minutes, and a crane puts it into the racks. Orders leave with the Truck, but nobody brings them a pallet yet.",
          "Press Fast-forward, and look at the racks.",
        ],
        point: "fast-forward",
        checks: [{ check: "finished" }],
        hint: "Fast-forward is at the bottom. The name plate of Racks says how many places are in use.",
        solve: [{ do: "fastForward" }],
        why: [
          "There are 80 places: 2 racks, 10 next to each other, 4 above each other. They are full around noon, and after that pallets wait at Put away.",
        ],
      },
      {
        title: "Take pallets out",
        say: [
          "Right-click the link from Orders to the Truck, and choose Insert an object…. Take Retrieve: it fetches a pallet for each order.",
          "An order in the morning needs a pallet too, so select Racks, and set In stock to 40. Then press Fast-forward.",
        ],
        point: "stock",
        checks: [
          { check: "names", kind: "retrieve", key: "storage", of: "storage" },
          { check: "link", from: "source", to: "retrieve" },
          { check: "link", from: "retrieve", to: "sink" },
          { check: "setting", kind: "storage", key: "stock", min: 20 },
          { check: "finished" },
        ],
        hint: "You can also type in the menu that opens, such as retr. In stock is in the Details of Racks.",
        solve: [
          {
            ...{ do: "add", kind: "retrieve", at: { x: 24, y: 15.5 } },
            into: ["source", "sink"],
          },
          { do: "set", kind: "storage", key: "stock", value: 40 },
          { do: "fastForward" },
        ],
        why: [
          "The Retrieve has found the racks by itself, because there is only one Storage. An order now takes about 1 minute, half of it at the racks.",
          "But pallets do not move over a floor by themselves.",
        ],
      },
      {
        title: "Forklifts carry them",
        say: [
          "Select the link from the Dock to Put away. In Details, under Moved by, choose A new Fleet…: two forklifts.",
          "Select the link from the Retrieve to the Truck, and choose the same Fleet there. Then press Fast-forward.",
        ],
        checks: [
          { check: "carried", from: "queue", to: "store" },
          { check: "carried", from: "retrieve", to: "sink" },
          { check: "finished" },
        ],
        hint: "Click the line itself, or the metres on it. Moved by is in Details, under Settings.",
        solve: [
          { do: "add", kind: "fleet", at: { x: 13, y: 7 } },
          { do: "carry", from: "queue", to: "store" },
          { do: "carry", from: "retrieve", to: "sink" },
          { do: "fastForward" },
        ],
        why: [
          "An order now takes nearly 2 minutes, because it waits for a forklift, and loading takes time too.",
        ],
      },
      {
        title: "Draw a path",
        say: [
          "Forklifts drive straight across the floor, through racks and all. Draw the way that they really take.",
          "Choose Path at the bottom of the Objects panel. Click beside the Dock, and again beside the Truck, so the path runs between Put away and the Retrieve. Escape ends it.",
          "Then select each of the two links with forklifts, and choose Along the paths as its Line.",
        ],
        checks: [{ check: "onPaths", min: 2 }],
        hint: "The path should be about 45 m long, from left to right. Line is in the Details of a link.",
        solve: [
          {
            do: "path",
            points: [
              { x: 4, y: 10 },
              { x: 48, y: 10 },
            ],
          },
        ],
        why: [
          "The metres on the links have changed: they are measured along the path now, and the forklifts need that long.",
        ],
      },
      {
        title: "Look at it",
        say: [
          "Press 3D above the floor, on the right. Then press the yellow play button, and watch for a while.",
        ],
        point: "run",
        checks: [{ check: "in3d" }, { check: "started" }],
        hint: "Drag with the right mouse button to turn and tilt the floor, or drag the compass. Use the wheel to come closer.",
        solve: [{ do: "look" }, { do: "run" }],
        why: [
          "The crane drives and lifts at the same time, and always takes the free place that is fastest to reach. So the racks fill from the front.",
        ],
      },
      {
        title: "How many forklifts?",
        say: [
          "Would a third forklift help? Open the Run menu and choose Experiment. Press Add a scenario. Under Change a setting, choose Fleet and then How many, and set it to 3.",
          "Set Replications to 50, and press Run experiment.",
        ],
        point: "run-experiment",
        checks: [
          { check: "scenario", kind: "fleet", key: "size", min: 3 },
          { check: "compared", min: 50 },
        ],
        hint: "The scenario As it is has the two forklifts that you have now.",
        solve: [
          {
            ...{ do: "scenario", name: "3 forklifts" },
            ...{ kind: "fleet", key: "size", value: 3 },
          },
          { do: "experiment", runs: 50 },
        ],
        why: [
          "With two forklifts, an order takes about 121 seconds on average. A third one saves about 7 of them.",
        ],
      },
      {
        title: "Decide",
        say: [
          "The difference is clear: it is not by chance. But a forklift costs money every day.",
        ],
        checks: [{ check: "answered" }],
        solve: [{ do: "answer" }],
        question: {
          ask: "Should you get the third one?",
          options: [
            {
              text: "Yes, the difference is clear",
              why: "Clear only means that it is real. It does not say that it is large enough to pay for.",
            },
            {
              text: "It depends on what the time is worth",
              right: true,
              why: "Right. The model says what you get for it. Whether that is worth a forklift is your decision.",
            },
            {
              text: "No, two are always enough",
              why: "Today they are. With more pallets each hour, the answer can change. Try it.",
            },
          ],
        },
      },
    ],
    learned: [
      "A Storage has the places, a Store fills them, and a Retrieve empties them.",
      "A Fleet makes orders wait for somebody who carries them.",
      "Paths decide how far vehicles drive, so draw them as they are.",
      "Compare fleets with an experiment. Clear does not mean worth it.",
      "For a large one to start from, open the template Warehouse in the File menu.",
    ],
  },
  {
    id: "find-the-bottleneck",
    title: "Find the bottleneck",
    minutes: 10,
    goal: "Find the one machine that holds up all the others, and see why it is not where the line is.",
    start: "bottleneck",
    steps: [
      {
        title: "Half an hour for ten minutes of work",
        say: [
          "Parts are cut, welded and painted. Each machine needs 3 to 4 minutes, so a part has about 10 minutes of work.",
          "Press Fast-forward, and look at the average time in system.",
        ],
        point: "fast-forward",
        checks: [{ check: "finished" }],
        solve: [{ do: "fastForward" }],
        why: [
          "Over 30 days, a part takes about 30 minutes. Most of that is waiting. But where, and for what?",
        ],
      },
      {
        title: "Where do parts wait?",
        say: [
          "Press Heatmap, at the top right of the floor. The darker the colour, the more parts wait there on average.",
        ],
        point: "heatmap",
        checks: [{ check: "answered" }],
        solve: [{ do: "answer" }],
        question: {
          ask: "The longest line is at Cut. What happens if you buy a second cutter?",
          options: [
            {
              text: "Parts are finished much sooner",
              why: "It looks that way, because the longest line is there. Try it in the next step.",
            },
            {
              text: "Almost nothing changes",
              right: true,
              why: "Right, and the next step shows it.",
            },
            {
              text: "Parts take longer",
              why: "No, more machines do not slow anybody down here. Try it in the next step.",
            },
          ],
        },
      },
      {
        title: "Try the second cutter",
        say: [
          "Select Cut, and set Capacity to 2. Then press Fast-forward again.",
        ],
        point: "workers",
        checks: [
          {
            check: "setting",
            kind: "service",
            key: "workers",
            id: "cut",
            min: 2,
          },
          { check: "finished" },
        ],
        solve: [
          { do: "set", kind: "service", key: "workers", id: "cut", value: 2 },
          { do: "fastForward" },
        ],
        why: [
          "Still about 30 minutes. A machine was bought, and nobody gets a part sooner.",
        ],
      },
      {
        title: "Who has no time to spare?",
        say: [
          "In the heatmap, choose Utilisation. Now the colour shows how much of the day each machine works.",
          "Then open Output, and look for lines that say Cut is blocked.",
        ],
        point: "heatmap",
        checks: [{ check: "answered" }],
        solve: [{ do: "answer" }],
        question: {
          ask: "Why was there a line at Cut, although Cut had time to spare?",
          options: [
            {
              text: "Weld was full, so Cut could not hand over its parts",
              right: true,
              why: "Right. Weld works more than 90% of the time and has room for 4 parts. When that is full, Cut has to stop, and the line grows there.",
            },
            {
              text: "Cut is the slowest machine",
              why: "No, Cut needs 3 minutes and Weld almost 4. Look at who is busiest.",
            },
            {
              text: "Paint takes the parts too late",
              why: "No, almost nothing waits at Paint. Look at the machine between the two.",
            },
          ],
        },
      },
      {
        title: "Help the right machine",
        say: [
          "Set the Capacity of Cut back to 1, and that of Weld to 2. Then press Fast-forward.",
        ],
        point: "workers",
        checks: [
          {
            check: "setting",
            kind: "service",
            key: "workers",
            id: "cut",
            max: 1,
          },
          {
            check: "setting",
            kind: "service",
            key: "workers",
            id: "weld",
            min: 2,
          },
          { check: "finished" },
        ],
        solve: [
          { do: "set", kind: "service", key: "workers", id: "cut", value: 1 },
          { do: "set", kind: "service", key: "workers", id: "weld", value: 2 },
          { do: "fastForward" },
        ],
        why: [
          "About 16 minutes instead of 30, with the same number of machines as in your first try.",
          "The line at Cut is much shorter too, although you changed nothing there.",
        ],
      },
    ],
    learned: [
      "The bottleneck is the machine with the least time to spare, not the one with the longest line.",
      "When a place is full, the one before it stops. So a line can be far from its cause.",
      "Help anywhere else changes almost nothing.",
    ],
  },
];
