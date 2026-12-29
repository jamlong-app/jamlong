# Agreed design

The look and behaviour the studio is built towards, agreed on 27 December 2026. The rules are in [UX.md](../UX.md); where the two differ, `UX.md` wins.

Every part of the screen has a name, a purpose and a list of states in [COMPONENTS.md](COMPONENTS.md). Use those names. The list of agreed features, with milestones, is in [STUDIO_FEATURES.md](../STUDIO_FEATURES.md).

| 3D: a bent link, Output and the speed list | Plan, with Runs |
| :-- | :-- |
| ![Workspace in 3D](workspace-3d.jpg) | ![Workspace in plan view](workspace-plan.jpg) |

`workspace-light.jpg` and `workspace-dark.jpg` are the main picture of the project's README.

![Logic pop-up, after Validate](logic-editor.jpg)

![Default model of every object, in 3D and plan](default-models.jpg)

## Brand

The logo, its files and the brand guideline are in [brand/](brand/README.md).

## Prototype

`prototype/` holds the source of the clickable prototype. It is a reference, not a starting point: nothing may import it.

| File | Look here for |
| :-- | :-- |
| `Main.dc.html` | The three tabs: panel sizes, colours for both themes, tile shapes and symbols, camera angle, settings and help text of each object, menus and shortcuts, logic pop-up, Output |
| `Library.dc.html` | The sheet of default models |
| `Terms.dc.html` | The words on screen, old and new, and how things move. Made by `source/terms.mjs` |
| `Parts.dc.html` | The workspace with its parts named |
| `source/` | What all of these are built from |
| `PartsFrame`, `PartsFloor`, `PartsDetails`, `PartsTabs`, `PartsRun`, `PartsPopups` | Every component on its own, with its description. The text is the same as in `COMPONENTS.md` |

The files run only in Claude's design viewer, so opening them directly shows a blank or broken page.

Do not copy these parts:

- **The simulation and the script checker.** They are small JavaScript stand-ins for the engine and Luau. The numbers mean nothing, and scripts support only a part of the language.
- **Values in logic.** The simulation in the prototype does not use inputs, variables or attributes yet, and logic cannot change a variable there. Statistics, arrival rates and object groups do work.
- **The databases.** The prototype opens no connection. It shows the same four example tables for every database.
- **The logic steps on offer.** The prototype has five instant steps. `UX.md` has the full list, including timed steps.
- **Send, Attach, Detach, Prepare and Wrap up.** They only pass orders through. Their behaviour is still to be designed.
- **The fonts.** It loads Barlow and IBM Plex Sans Thai Looped from Google; see the open decision in [ROADMAP.md](../ROADMAP.md).
- **The drawing code.** It paints a 2D canvas. The studio uses Three.js (D9).

## Changing the design

The UI is designed in Claude Design before it is built. This holds for new features and for changes to existing ones.

1. Add or change the row in `STUDIO_FEATURES.md`.
2. Change the prototype in `prototype/source/`, and describe every new or changed part in `parts.mjs`. The "Components" page and `COMPONENTS.md` are both made from that file.
3. Rebuild and check:

   ```bash
   node docs/design/prototype/source/build.mjs
   ```

   It also writes `COMPONENTS.md` again, without the parts and changes that milestones 1.5 to 4.2 added there by hand. Until those are in `parts.mjs`, restore the file and copy only the new sections into it.

   Then run the eight `test-*.cjs` files, and `look.mjs`, which reports missing values and text that does not fit. If it records a new page height, build once more.
4. Update the design in Claude Design with the new pages, and get the owner's agreement there. Keep the online `canvas.json` and change only page sizes in it, because it can hold artboards that are not in this folder.
5. Update `UX.md`, and the pictures with `pictures.mjs`. Commit all of it together.
6. Only then build it in the studio.

`prototype/source/components.mjs` cuts parts out of the workspace by line number in `b3.part` and `tabs.part`, whose first line counts as 1001. After adding or removing a line there, correct the `cut` values in `parts.mjs`.
