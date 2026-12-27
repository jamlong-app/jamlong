import type { Quantity, ValueSource } from "@jamlong/schema-types";
import type { Lesson } from "./lesson";

const minutes = (value: number): Quantity => ({ value, unit: "min" });
const varies = (mean: number): ValueSource => ({
  from: "exponential",
  mean: minutes(mean),
});
const steady = (value: number): ValueSource => ({
  from: "constant",
  value: minutes(value),
});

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
          "You will build a small packing table. Everything starts with orders, so add a Source: the place where orders enter your model.",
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
          "Press Run, or the space bar. The clock at the bottom starts at 08:00, and each second shows a minute of the working day.",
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
          "The chart shows how many orders were at the table through the day. Beside it is the average time an order took from start to finish.",
          "Packing takes 4 minutes on average, but orders take longer than that. The rest is waiting.",
        ],
      },
      {
        title: "Add a second packer",
        say: [
          "What if two people packed? Select the Service and set Workers to 2 in the Details panel on the right. Then press Fast-forward again.",
        ],
        point: "workers",
        checks: [
          { check: "setting", kind: "service", key: "workers", min: 2 },
          { check: "finished" },
        ],
        hint: "Click the Service on the floor first. Workers is in its Details, under Work.",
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
          "Select Orders arrive, and set One every to 4.2 min. Then press Fast-forward.",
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
        hint: "Click Orders arrive on the floor. One every is in its Details on the right. Type 4.2 min.",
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
          "Set Variation to None for Orders arrive, and also for Packing. Then press Fast-forward.",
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
        hint: "Variation is just below One every, and below Time each. Change both objects.",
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
          "Real days do vary. Set Variation back to Often short for both, and give Packing 2 workers. Then press Fast-forward.",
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
        hint: "Often short is in the Variation list of both objects. Workers is in the Details of Packing.",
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
      "Variation makes queues. Without it, a table can be almost fully loaded and nobody waits.",
      "Workers who are free some of the time are not a waste: they keep the line short.",
    ],
  },
];
