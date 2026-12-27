# User experience

Goal: a first-time user opens the app, runs a template, changes one number and sees a different result within five minutes, without an account, an install or any code.

## Principles

1. **Always runnable.** A new model starts from a working template. Broken parts are marked while the rest stays usable.
2. **Visual by default, script by choice.** No task requires code, and nobody who prefers code is slowed down.
3. **Show the cause.** Every error and warning selects the element, says what is wrong and offers a fix where one exists.
4. **Units are visible.** Every quantity shows its unit and can be typed in any compatible one (`90 s`, `1.5 min`).
5. **One model, linked views.** Selecting a rack in the layout highlights its block in the flow, and the reverse.

## Building logic

Structure comes from drag and drop; values come from forms. Where a block needs a decision or custom behaviour, its inspector shows a **logic slot** with three equal choices:

| Choice | User does | Good for |
| :-- | :-- | :-- |
| Preset (default) | Picks a named policy: nearest vehicle, shortest queue, FIFO, reorder point | Common dispatch, routing, picking and stock rules |
| Flow | Draws a flowchart | Custom logic, simple or complex, that others can read |
| Script | Writes code, at any complexity | People who prefer code; unusual algorithms |

### Logic flows

A flowchart on the same canvas technology as the process flow, with its own shapes and a tinted background so the two are never confused. It opens in place from the block ("Order arrives", "Vehicle becomes idle") and shows the trigger as its start step.

```text
( Order arrives )
        |
   < Rush order? > -- no --> [ Pick nearest dock ] -----+
        | yes                                           |
[ Pick dock with shortest queue ]                       |
        |                                               |
[ Set priority = high ] --------------------------> ( Send to dock )
```

| Step group | Steps |
| :-- | :-- |
| Decide | Decision (if/else), Switch, Chance (percentages) |
| Data | Set value, Calculate, Look up in table |
| Find | Find best / find all (shortest, nearest, highest priority, matching a condition) |
| Repeat | For each, While |
| Time and resources | Wait, Wait until, Seize, Release |
| Act | Send to, Create, Remove, Send message, Raise event, Record statistic |
| Reuse | Call another flow, Script step |

- Conditions and values are filled in with dropdowns that list only what exists at that point. Typing a formula is possible in the same field.
- Two kinds, chosen by the slot: a **decision flow** returns an answer instantly (which dock?); a **process flow** may take simulated time. The palette hides time steps in a decision flow.
- During a run, the active path lights up. Users can set a breakpoint on a step and see how often each branch was taken.
- The editor auto-arranges steps. Dropping a step on a connection inserts it.
- A decision flow can be converted to a script. This is one-way, and the UI says so first; the flow is kept as a disabled copy.
- Flows can be named, given inputs and reused across blocks.

### Scripts

- One click from any logic slot, with completion, inline errors and a live list of available variables.
- Scripts are instant: they cannot wait. For timed behaviour, use a process flow with Script steps in it.
- A small neutral badge shows whether a slot holds a flow or a script. Scripts are never presented as a warning or an "advanced" mode.

## Workspace

```text
+-------------------------------------------------------------------+
| File  Edit   [Build | Run | Experiment | Results]     Search  Cmd-K |
+----------+-------------------------------------------+------------+
| Palette  |  Canvas                                   | Inspector  |
|   or     |   Flow | Layout (2D/3D) | Split           |  (from     |
| Outline  |                                           |  BlockSpec)|
+----------+-------------------------------------------+------------+
| Problems | Console | Live charts                                   |
+-------------------------------------------------------------------+
| > Run  Pause  Step  Speed 1x..max  Time 08:42  Seed 42  Entities   |
+-------------------------------------------------------------------+
```

- **Build**: palette, canvas, inspector.
- **Run**: editing chrome recedes; animation, live charts and parameter sliders come forward. Clicking an entity shows its attributes, current block and history.
- **Experiment**: define factors, replications and objective; watch progress; cancel at any time.
- **Results**: KPI summary with confidence intervals, scenario comparison, charts, then SQL for those who want it.

Panels resize, collapse and remember their size. Smallest supported window: 1280 x 720. Tablets get Run and Results only; phones get read-only results.

## Interaction requirements

- Undo and redo cover every document change, including layout and imports. One drag is one undo step.
- Autosave to local storage. Closing the tab never loses work.
- Copy and paste works between models as JSON, and remaps IDs.
- Subsystems: select blocks, "Group into subsystem", expose ports and parameters. This is also how users make reusable blocks.
- Auto-layout, alignment guides and connection suggestions: dropping a wire on empty canvas offers compatible blocks.
- Command palette reaches every action. Common actions have shortcuts.
- Layout editor: metric grid, snapping, dimensions, trace over an imported plan image.
- Speed control has a "max" setting that drops visual detail before it slows the simulation.

## Visual direction

The canvas is the product, so chrome stays quiet and the model carries the colour.

- Neutral surfaces, one accent, light and dark themes of equal quality. All colour, spacing, radius and type values come from tokens in one file.
- Block categories are told apart by icon and shape as well as hue.
- State colours are the same everywhere (flow, layout, charts): idle, busy, blocked, starved, failed, in setup. They are checked for colour-blind safety and always paired with a label or pattern.
- Tabular numerals for clocks, counters and tables.
- Default 3D look: soft key light, ambient occlusion baked into assets, a subtle floor grid, clean low-poly models. It should look good with no user effort.
- Motion in the UI is 120-200 ms, only to explain a change of state, and off under `prefers-reduced-motion`.

Components: shadcn/ui on Tailwind, copied into the repo and themed through the tokens. Build custom components only for the canvas, timeline and unit-aware inputs.

## Accessibility

WCAG 2.2 AA for all panels. The flow graph has a keyboard-navigable outline that can do everything the canvas can. Charts have a table view.

## Learning

- Templates, in order: single-server queue, call centre, production line, warehouse picking, epidemic (ABM), stock-and-flow, hybrid supply chain.
- Interactive lessons, help panel and docs website: see `DOCUMENTATION.md`.
- Empty states say what to do next.
- All UI strings go through i18n from the first milestone. English ships first.
