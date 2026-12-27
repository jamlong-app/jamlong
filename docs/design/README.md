# Agreed design

The look and behaviour the studio is built towards, agreed on 27 December 2026. The rules are in [UX.md](../UX.md); where the two differ, `UX.md` wins.

Every part of the screen has a name, a purpose and a list of states in [COMPONENTS.md](COMPONENTS.md). Use those names.

| 3D: a bent link, Output and the speed list | Plan, with Results |
| :-- | :-- |
| ![Workspace in 3D](workspace-3d.jpg) | ![Workspace in plan view](workspace-plan.jpg) |

![Logic pop-up, after Validate](logic-editor.jpg)

![Default model of every object, in 3D and plan](default-models.jpg)

## Brand

The logo, its files and the brand guideline are in [brand/](brand/README.md).

## Prototype

`prototype/` holds the source of the clickable prototype. It is a reference, not a starting point: nothing may import it.

| File | Look here for |
| :-- | :-- |
| `Main.dc.html` | Workspace: panel sizes, colours for both themes, tile shapes and symbols, camera angle, settings and help text of each object, menus and shortcuts, logic pop-up, Output |
| `Library.dc.html` | The sheet of default models |
| `Parts.dc.html` | The workspace with its parts named |
| `PartsFrame`, `PartsFloor`, `PartsDetails`, `PartsRun`, `PartsPopups` | Every component on its own, with its description. The text is the same as in `COMPONENTS.md` |

The files run only in Claude's design viewer, so opening them directly shows a blank or broken page.

Do not copy these parts:

- **The simulation and the script checker.** They are small JavaScript stand-ins for the engine and Luau. The numbers mean nothing, and scripts support only a part of the language.
- **The logic steps on offer.** The prototype has five instant steps. `UX.md` has the full list, including timed steps.
- **Send, Attach, Detach, Prepare and Wrap up.** They only pass orders through. Their behaviour is still to be designed.
- **The font.** It loads Barlow from Google; see the open decision in [ROADMAP.md](../ROADMAP.md).
- **The drawing code.** It paints a 2D canvas. The studio uses Three.js (D9).

When the design changes, update `UX.md`, `COMPONENTS.md`, the pictures and the prototype together.
