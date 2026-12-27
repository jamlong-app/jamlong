# Studio features

Every feature the project owner has asked for in the studio, from the design sessions of 27 and 28 December 2026. Use it to check that nothing agreed gets lost.

- **What this file is for:** which features, which part of the screen, which milestone. How each one behaves is in [UX.md](UX.md); the parts are described in [COMPONENTS.md](design/COMPONENTS.md).
- **Different from [FEATURES.md](FEATURES.md)**, which covers the whole product, including the engine and later phases.
- All of these are in the prototype, except where the row says otherwise. **None is in the studio yet.** Tick a feature when it works in the studio, in the same commit.
- A new feature gets a row here when it is agreed, before it is built.

## Floor and objects

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | Things on the floor are called objects, not blocks | all | 1.4 |
| [ ] | Objects can be moved and placed freely | `FloorView` | 1.4 |
| [ ] | Objects are compact | `ObjectModel`, `NamePlate` | 1.4 |
| [ ] | Objects can be resized, by dragging a corner or typing the size in Details | `ResizeHandles`, `SettingsSection` | 1.4 |
| [ ] | Every object shows its incoming, working and outgoing queue in its own style | `ObjectModel` | 1.5 |
| [ ] | Every object type has a default 2D and 3D model: a simple shape with a symbol that says what it does | `ObjectModel` | 1.4, 2.1, 3.5 |
| [ ] | Default models lie flat on the floor in 3D | `ObjectModel` | 1.5 |
| [ ] | An object can be replaced by the user's own 2D picture or 3D model | `VisualizationSection` | 3.2 |
| [ ] | Double-clicking empty floor offers the 3 last used objects | `QuickAdd` | 1.4 |

## Links and nodes

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | A link is an object with its own settings, such as distance | `Link`, `DetailsPanel` | 1.4 |
| [ ] | A link is a thin, straight line by default | `Link` | 1.4 |
| [ ] | Line type can be chosen per link: straight, right angles or curved | `Link`, `SettingsSection` | 1.4 |
| [ ] | IN and OUT nodes mark where orders enter and leave; links always connect to them | `Node` | 1.4 |
| [ ] | A node can be moved separately from its object, on the floor or in Details | `Node`, `NodeFields` | 1.4 |
| [ ] | A link can bend at turning points | `TurningPoint`, `TurningPointList` | 1.4 |

## Object library

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | The library holds the full list of process objects | `ObjectsPanel` | 1.4, 2.1, 3.5 |
| [ ] | Three objects in a row, with small icons | `ObjectTile` | 1.4 |
| [ ] | Groups collapse and expand, one by one or all at once | `ObjectGroup` | 1.4 |

## Details panel

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | Compact, with help in tooltips instead of text in the panel | `SettingRow`, `FieldTip` | 1.4 |
| [ ] | Many settings per object | `SettingsSection` | 1.4, 2.1 |
| [ ] | Property section: name, notes, width, length, height | `SettingsSection` | 1.4 |
| [ ] | Visualization section: colour and notes | `VisualizationSection` | 1.4 |
| [ ] | Visualization section: how many waiting orders to draw in each queue | `VisualizationSection` | 1.5 |
| [ ] | Visualization section: import a 2D picture or 3D model | `VisualizationSection` | 3.2 |
| [ ] | Advanced logic section, with a button that opens the logic pop-up | `LogicSection` | 2.4 |

## Logic pop-up

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | The process diagram of an object can be customised | `ProcessDiagram`, `StepDetails` | 2.4 |
| [ ] | Switch between process diagram (default) and Lua script, both editable | `LogicEditor`, `ScriptView` | 2.4 |
| [ ] | A button validates the logic | `CheckList` | 2.4 |

## Menus, panels and shortcuts

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | Menu bar with the usual menus | `MenuBar`, `Menu` | 1.4 |
| [ ] | Every panel can be collapsed | all panels | 1.4 |
| [ ] | Right-click menu on objects, with shortcuts | `ContextMenu` | 1.4 |
| [ ] | Delete (Del), Rename (F2), Property (/) | `ContextMenu`, `RenameField` | 1.4 |
| [ ] | Other common commands: cut, copy, paste, duplicate, link from here, zoom to it, lock position, turn off, reset nodes | `ContextMenu` | 1.4 |
| [ ] | Edit logic (L) | `ContextMenu` | 2.4 |
| [ ] | Show its output (O) | `ContextMenu` | 1.5 |

## Running and time

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | Run, Pause, Stop, and Fast-forward to the end as fast as the computer can | `RunControls` | 1.4 |
| [ ] | Start time and stop time can be set | `RunPeriod` | 1.4 |
| [ ] | Timeline that can be dragged | `RunPeriod` | 1.5 |
| [ ] | Speed x0.1, x0.25, x0.5, x1, x1.5, x2, x5 or typed; x1 is real time | `SpeedControl` | 1.5 |
| [ ] | Clock to the millisecond; typing a time jumps to it | `ClockField` | 1.5 |

## Results, output and runs

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | Output tab above the timeline: logic, calculations, output and errors, for finding problems | `OutputTab` | 1.5 |
| [ ] | Results show the most recent run only | `ResultsTab` | 1.5 |
| [ ] | Runs tab beside Output: every run with its real start time, a random ID like a git commit hash, and its scenario name | `RunsTab` | 1.5 |
| [ ] | Scenarios can be renamed | `RunsTab` | 1.5 |
| [ ] | An earlier run can be selected and replayed with the same model and settings | `RunsTab` | 1.5 |
| [ ] | Status bar, left: the open model, and the scenario name and ID being run | `StatusBar` | 1.5 |
| [ ] | Status bar, right: ready, or the number of errors and warnings | `StatusBar` | 1.4 |

## Brand

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | App icon, for the browser tab and program shortcut | [brand files](design/brand/README.md) | 1.4 |
| [ ] | The drawn Jamlong name at the top of the program | `AppHeader` | 1.4 |
| [ ] | Logo motion: the dot rides the line like a parcel on a conveyor belt, drops into the hole, shrinks and pops, then a new one appears | `AppHeader`, `AboutWindow` | 1.4 |
| [ ] | The studio follows the brand guideline | all | 1.4 |

## Added while designing

Not asked for by name. They came with the design and were in the versions the owner reviewed.

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | 3D and Plan view, turn, zoom and fit | `ViewControls` | 1.4, 1.5 |
| [ ] | **+** on the selected object adds and links the next one | `AddButton` | 1.4 |
| [ ] | One problem at a time above the floor, with a button that fixes it | `MessageBar` | 1.4 |
| [ ] | Search in the object library, also by everyday words | `ObjectsPanel` | 1.4 |
| [ ] | Undo and redo | `MenuBar` | 1.4 |
| [ ] | Light and dark theme | all | 1.4 |
| [ ] | Live numbers of the selected object | `LiveFacts` | 1.5 |
| [ ] | Step to the next event | `RunControls` | 1.4 |
| [ ] | What changed since the run before | `RunsTab` | 1.5 |
| [ ] | About window | `AboutWindow` | 1.4 |
