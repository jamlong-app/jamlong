<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/readme/banner-dark.svg">
    <img alt="Jamlong. Yellow orders ride along a letter J painted on a warehouse floor." src="docs/design/brand/readme/banner-light.svg" width="100%">
  </picture>
</p>

<h3 align="center">See where orders wait, before you build the warehouse.</h3>

<p align="center">
  Open-source simulation for processes, agents and system dynamics, on one floor, in 2D and 3D.
</p>

<p align="center">
  <a href="#what-it-will-do"><b>Features</b></a> ·
  <a href="docs/ROADMAP.md"><b>Roadmap</b></a> ·
  <a href="docs/ARCHITECTURE.md"><b>Architecture</b></a> ·
  <a href="docs/design/README.md"><b>Design</b></a> ·
  <a href="#build-from-source"><b>Build</b></a> ·
  <a href="#maintainer-and-contact"><b>Contact</b></a>
</p>

<p align="center">
  <a href="https://github.com/jamlong-app/jamlong/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/jamlong-app/jamlong/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="#licence"><img alt="Licence: AGPL-3.0" src="docs/design/brand/readme/badge-licence.svg"></a>
  <a href="docs/ROADMAP.md"><img alt="Status: early development" src="docs/design/brand/readme/badge-status.svg"></a>
  <img alt="Engine: Rust and WebAssembly" src="docs/design/brand/readme/badge-engine.svg">
</p>

> [!IMPORTANT]
> **Jamlong™ is in early development, and there is nothing to use yet.** The pictures show the agreed design, from a clickable prototype. The engine and the app are being built towards it, in the order of the [roadmap](docs/ROADMAP.md).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/design/workspace-dark.jpg">
    <img alt="Design of the Jamlong workspace: a warehouse model on a floor in 3D, with orders waiting at each step, a chart of the queue and the run controls" src="docs/design/workspace-light.jpg">
  </picture>
</p>

Jamlong is for people who plan warehouses, factories and other places where things wait in line. Put objects on a floor, link them, press Run and watch where the orders pile up. Then change one thing and run the day again.

## What it will do

<table>
  <tr>
    <td width="33%" valign="top">
      <img alt="" src="docs/design/brand/readme/floor.svg" width="84"><br>
      <b>One floor</b><br>
      Build, run and present the model in one place, drawn to scale. Links have a real length, so moving an object changes the result.
    </td>
    <td width="33%" valign="top">
      <img alt="" src="docs/design/brand/readme/logic.svg" width="84"><br>
      <b>No code needed</b><br>
      Drag, drop and fill in forms. Draw your own rules as a flowchart, or write the same rules in Lua.
    </td>
    <td width="33%" valign="top">
      <img alt="" src="docs/design/brand/readme/methods.svg" width="84"><br>
      <b>Three methods in one model</b><br>
      Discrete-event, agent-based and system dynamics, on their own or combined.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <img alt="" src="docs/design/brand/readme/same.svg" width="84"><br>
      <b>Same model, same result</b><br>
      The same model and seed give exactly the same run, on every system.
    </td>
    <td width="33%" valign="top">
      <img alt="" src="docs/design/brand/readme/runs.svg" width="84"><br>
      <b>Every run is kept</b><br>
      Each run has an ID, a scenario name and a list of what changed. Replay any of them.
    </td>
    <td width="33%" valign="top">
      <img alt="" src="docs/design/brand/readme/offline.svg" width="84"><br>
      <b>Yours, offline</b><br>
      A web app that works without a network, a desktop app and a command line. No account and no server.
    </td>
  </tr>
</table>

The full lists: [studio features](docs/STUDIO_FEATURES.md) and [everything else](docs/FEATURES.md), each with its milestone or phase.

<details>
<summary><b>More pictures of the design</b></summary>
<br>

**Plan view, with the list of runs**

![Plan view of the same model, with the Runs tab open](docs/design/workspace-plan.jpg)

**Rules as a flowchart**

![The logic pop-up: a flowchart that gives rush orders a higher priority](docs/design/logic-editor.jpg)

**The object library.** Shape shows the group, the symbol shows the job.

![Default model of every object, in 3D and plan](docs/design/default-models.jpg)

</details>

## How it fits together

One engine, written once in Rust, runs everywhere. That is why the web app, the desktop app and the command line will print the same numbers.

```mermaid
flowchart LR
    M["Model file"] --> C["Compiler<br>checks and explains problems"]
    C --> E["Engine<br>Rust, with Lua for scripts"]
    E --> W["Web app<br>WebAssembly, offline"]
    E --> D["Desktop app<br>Tauri"]
    E --> T["Command line"]
```

[Architecture](docs/ARCHITECTURE.md) explains each part, and the [decision records](docs/adr) say why it is built this way.

## Roadmap

| Phase | Goal |
| :-- | :-- |
| 0. Prove the risky parts | Scripts in the browser, identical results everywhere, fast drawing |
| 1. One queue, end to end | Build, run and watch a first model. **Release 0.1 alpha** |
| 2. A trustworthy process simulator | All process objects, own logic, experiments |
| **3. Layout, 3D and material flow** (now) | Vehicles, conveyors, storage. **Release 0.5 beta** |
| 4. Agents and system dynamics | And hybrids of all three |
| 5. Version 1.0 | Desktop app, optimisation, results explorer |
| 6 and 7. After 1.0 | Specialist libraries, then the ecosystem around them |

Milestones and their "done when" tests are in the [roadmap](docs/ROADMAP.md).

## Build from source

You need Rust (through [rustup](https://rustup.rs)), Node.js 26, pnpm 12 and a C compiler. [Setup](docs/SETUP.md) has the full steps.

```bash
git clone https://github.com/jamlong-app/jamlong.git
cd jamlong
pnpm install
pnpm bootstrap
pnpm check && pnpm test
pnpm dev
```

`pnpm bootstrap` builds two pinned tools into `.tools/`. It takes a few minutes the first time.

## The name and the logo

<img align="right" alt="Jamlong icon" src="docs/design/brand/icon.svg" width="96">

Jamlong comes from Thai _จำลอง_, "to simulate". The logo is one stroke with three readings: the Thai letter จ, the Latin letter J, and a link in the app that carries an order to its place.

Logo files, colours and rules are in the [brand guideline](docs/design/brand/README.md). Who may use them, and how, is in the [trademark policy](TRADEMARK.md).

## Maintainer and contact

<table>
  <tr>
    <td align="center" width="160">
      <a href="https://github.com/playerB"><img alt="Profile picture of @playerB" src="https://github.com/playerB.png?size=200" width="100"></a>
    </td>
    <td>
      <b>Supawish Kanokpongsakorn</b><br>
      Core maintainer and contact point<br>
      <a href="https://github.com/playerB">@playerB</a>
    </td>
  </tr>
</table>

Questions, ideas and bug reports are welcome: [open an issue](https://github.com/jamlong-app/jamlong/issues/new) and mention `@playerB`.

## Licence

Jamlong is open source under the [GNU Affero General Public License, version 3](LICENSE). You may use, change, host and sell it. If you offer a changed version to others, also over a network, you must offer them its source.

The models you build are yours. The file format ([Rust](crates/sim-schema), [TypeScript](packages/schema-types)), templates and examples are under [MIT](crates/sim-schema/LICENSE-MIT) or [Apache-2.0](crates/sim-schema/LICENSE-APACHE), at your option, so any tool can read and write them.

Jamlong™ and the Jamlong logo are trademarks of Supawish Kanokpongsakorn, and are not covered by these licences (AGPL-3.0, section 7(e)). You may use them to refer to Jamlong and to pass on unmodified copies. A changed version that you give to others needs its own name and logo: see the [trademark policy](TRADEMARK.md) and the [logo licence](docs/design/brand/LICENSE).

[Why these licences](docs/adr/0006-licence.md) · [Contributing](CONTRIBUTING.md) · For other licence terms, contact the maintainer.

## No warranty and responsible use

Jamlong comes as it is, without warranty. As far as the law allows, its authors are not liable for damage that comes from using it: see sections 15 and 16 of the [licence](LICENSE).

A simulation is a simplified picture of the real world, and its results can be wrong. Check your model and its results before you base a decision on them, above all where safety or a lot of money is at stake.

You are responsible for how you use Jamlong, and for following the law. The project does not support or endorse using it to harm people. This is a statement of our position, and adds no condition to the licence.
