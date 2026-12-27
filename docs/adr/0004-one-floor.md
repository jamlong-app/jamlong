# 0004: One floor instead of a flowchart and a layout

Date: 27 December 2026. Status: accepted by the project owner (D15).

## Question

Should a user build a process as a flowchart and draw the layout separately, or do both in one place?

## Decision

One place. Objects stand on a floor drawn to scale, links have a real length, and the same scene is used to build, run and present the model. The design was worked out in a clickable prototype, kept in `docs/design/`.

## Why

- A flowchart and a layout describe the same process twice. Someone has to keep them in step.
- Distance affects results. In a separate layout it is added late or forgotten.
- A new user sees queues, workers and blocking where they happen, with no symbols to learn first.

## What it costs

| Cost | How we handle it |
| :-- | :-- |
| The studio depends on our own renderer from the start | Milestone 0.4 tests a floor with tiles, lanes and labels before the studio is built |
| Selecting, dragging and linking are ours to write; `@xyflow/react` gave them for free | Kept in `packages/renderer` and the studio, and tested in Playwright |
| A canvas is not reachable by keyboard or screen reader | The outline can do everything the floor can (`UX.md`, "Accessibility") |
| Moving an object changes results | The label shows the length, undo covers it, and a typed distance does not change |
| Models with no physical place, such as a call centre, still get a floor | A link can have a typed distance of 0 |

## Alternatives

- **Flowchart plus a linked layout** (the earlier plan): familiar to users of other tools, but has the double work above.
- **Flowchart first, floor in Phase 3:** quicker to start, but the studio's main screen would be built twice.

`@xyflow/react` stays for statecharts and stock-and-flow diagrams. Logic flows were on this list until milestone 2.4: the app places their steps itself, so plain HTML and SVG is enough.
