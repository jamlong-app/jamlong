# Documentation

Documentation ships with each feature, in the same commit. It is interactive by default: a reader can run, change and break a real model on the page. All examples use the same engine and components as the app, so they cannot drift from it.

## Three places, one source

| Where | For | What it does |
| :-- | :-- | :-- |
| Lessons in the studio | New users | Teach by building. The app checks each step and offers hints |
| Landing page (`apps/landing`) | Visitors who do not know Jamlong yet | What it is, why to simulate, and the way into the studio and the docs |
| Docs website (`apps/docs`) | Everyone | Guides, reference and concepts, with live models in the page |
| Help panel in the studio | Someone mid-task | The reference page for the selected block, readable offline |

Built with Astro Starlight (MIT): MDX pages, React components inside pages, built-in search, translations. Lessons in the studio need no library: the lesson panel puts a ring around the part that a step is about.

## Interactive components (`packages/learn`)

| Component | Reader can |
| :-- | :-- |
| `<LiveModel>` | Run, pause, change speed, drag the exposed parameters, see the animation and one or two KPIs, then "Open in studio" with a copy |
| `<Compare>` | Run two versions side by side with the same random numbers and see the difference with its interval |
| `<Predict>` | Commit to a guess first ("What happens to the queue at 95% load?"), then run the model and see how close it was |
| `<FlowPlayer>` | Step through a logic flow and watch values change |
| `<ScriptPad>` | Edit a Luau snippet, run it, see the result or the error |
| `<Quiz>` | Answer one or two questions, with an explanation for every option |

Rules:

- Load the engine only when a component scrolls into view, and share one WASM module per page. At most two models run at once.
- Every component has a static fallback picture, a text description, keyboard control and a reduced-motion mode.
- Models live in `examples/`, or in a pack, never inline in a page. A page names the model and the parameters it exposes.

## Lessons in the studio

A lesson is data, so writing one needs no new code:

```text
lesson: id, title, minutes, goal, starting model
  step: instruction, element to highlight, completion check, hint, "do it for me"
```

- Completion checks look at the model or the results ("a Delay block follows the Queue", "average wait is under 2 minutes"), not at clicks, so any correct route passes.
- Progress is stored locally. Lessons can be left and resumed, and the learner's model is kept.
- Lessons work offline.

| # | Lesson | Teaches | Phase |
| :-: | :-- | :-- | :-: |
| 1 | Your first queue | Blocks, connections, running a model | 1 |
| 2 | Why queues explode near full load | Randomness, utilisation, reading charts | 1 |
| 3 | Staff and shifts | Resources, schedules, breakdowns | 2 |
| 4 | Rush orders | Presets, then a decision flow, then the same thing as a script | 2 |
| 5 | Is it really better? | Replications, warm-up, confidence intervals, comparing scenarios | 2 |
| 6 | Reusable blocks | Subsystems | 2 |
| 7 | Build a warehouse | Layout, paths, forklifts, racks, 3D | 3 |
| 8 | Find the bottleneck | Heatmaps, states, the trace viewer | 3 |
| 9 | Agents | Statecharts and populations | 4 |
| 10 | Stocks and flows | System dynamics, then a hybrid | 4 |
| 11 | Let the computer search | Optimisation and calibration | 5 |

## Website structure

1. **Start**: what this is, a live model on the first screen, a five-minute quick start.
2. **Lessons**: web versions of the lessons, linking into the studio.
3. **How-to guides**: one task each ("Import arrivals from a CSV").
4. **Concepts**: why simulate, random numbers, warm-up, validating a model, and when not to trust one.
5. **Reference**: blocks, flow steps, script API, KPIs, file format, CLI. Generated.
6. **Example gallery**: every model in `examples/`, runnable.
7. **For developers**: architecture, decision records, how to add a block, a pack or a lesson.

## Generated, never typed by hand

- Block, step and script API reference from `BlockSpec` and the Rust doc comments, plus a short hand-written "When to use it" and one `<LiveModel>` each.
- One page for each pack from its model: parts, notes, settings and what is inside.
- File format from the JSON Schema. CLI pages from `--help`.
- Screenshots by Playwright in light and dark themes. A UI change updates them in the same pull request.

## Checks in CI

- Every block, flow step and script function has a complete reference page.
- Every model used by a page or lesson compiles, runs, and gives the numbers stated in the text.
- Every lesson can be completed by an automated run that performs its steps.
- No broken links; pages pass automated accessibility checks.

## Writing style

- Use the words on screen: *object*, *link*, *Details* (`UX.md`, "Workspace"). *Block* is for developer pages.
- Address the reader as "you". Short sentences, one idea each. Define a term the first time it appears and link it to the glossary.
- Lead with what the reader can do, then explain why it works.
- Use realistic warehouse, factory and service examples with numbers.
- Say what a method cannot tell you. Never present one run as an answer.

## Hosting

GitHub Pages, one site at **jamlong.app**: `/` the landing page ([`apps/landing`](../apps/landing/README.md)), `/docs/` the start of the documentation, whose other pages are next to it, and `/studio/` the app. It is free for a public repository and needs no special headers (invariant 9). `.app` domains only work over HTTPS, which GitHub Pages provides.

- Keep every path relative or built from one base-URL setting, so previews and the default `github.io` address also work.
- Limit the service worker to `/studio/`, so an old cached app never hides new documentation.
- The published site must stay under 1 GB. If the project moves to Cloudflare Pages, note its limit of 25 MiB per file: the 36 MB DuckDB-WASM engine would need another home.
