# Studio features

Every feature the project owner has asked for in the studio, from the design sessions of 27 and 28 December 2026. Use it to check that nothing agreed gets lost.

- **What this file is for:** which features, which part of the screen, which milestone. How each one behaves is in [UX.md](UX.md); the parts are described in [COMPONENTS.md](design/COMPONENTS.md).
- **Different from [FEATURES.md](FEATURES.md)**, which covers the whole product, including the engine and later phases.
- All of these are in the prototype, except where the row says otherwise. Rows with several milestones are ticked when the last one is done. Tick a feature when it works in the studio, in the same commit.
- A new feature gets a row here when it is agreed, before it is built.

## Floor and objects

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | Things on the floor are called objects, not blocks | all | 1.4 |
| [x] | Objects can be moved and placed freely | `FloorView` | 1.4 |
| [x] | Objects are compact | `ObjectModel`, `NamePlate` | 1.4 |
| [x] | Objects can be resized, by dragging a corner or typing the size in Details | `ResizeHandles`, `SettingsSection` | 1.4 |
| [x] | Every object shows its incoming, working and outgoing queue in its own style | `ObjectModel` | 1.5 |
| [ ] | Every object type has a default 2D and 3D model: a simple shape with a symbol that says what it does | `ObjectModel` | 1.4, 2.1, 3.5 |
| [x] | Default models lie flat on the floor in 3D | `ObjectModel` | 1.5 |
| [x] | An object can be replaced by the user's own 2D picture or 3D model | `LookFields` | 3.2 |
| [x] | Double-clicking empty floor offers the 3 last used objects | `QuickAdd` | 1.4 |

## Links and nodes

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | A link is an object with its own settings, such as distance | `Link`, `DetailsPanel` | 1.4 |
| [x] | A link is a thin, straight line by default | `Link` | 1.4 |
| [x] | Line type can be chosen per link: straight, right angles or curved | `Link`, `SettingsSection` | 1.4 |
| [x] | IN and OUT nodes mark where orders enter and leave; links always connect to them | `Node` | 1.4 |
| [x] | A node can be moved separately from its object, on the floor or in Details | `Node`, `NodeFields` | 1.4 |
| [x] | A link can bend at turning points | `TurningPoint`, `TurningPointList` | 1.4 |
| [x] | Paths can be drawn on the floor, one way or both ways, and a link can take the shortest way over them | `FloorTools`, `DrawnDetails` | 3.1 |
| [x] | Areas with a name, and measurements | `FloorTools`, `DrawnLabels`, `DrawnGrips` | 3.1 |
| [x] | A picture of the building below the model, put to scale with one known length | `PlanSection` | 3.1 |
| [x] | Vehicles or people of a Fleet carry the orders of a link, and are seen driving, loading and charging | `Vehicles`, `DetailsPanel` | 3.3 |
| [x] | A link can get a new Fleet from its own form, in one step | `DetailsPanel` | 3.3 |
| [x] | Vehicles can keep apart: lanes, narrow aisles, a light on those that are held up, and a mark on those that are stuck | `Vehicles`, `DrawnDetails`, `DetailsPanel` | 3.6 |
| [x] | An experiment that fails says in which scenario and run | `ExperimentWindow` | 3.6 |
| [x] | A link can be a conveyor, with room for each order, and shows how many are on it and how many fit | `Conveyor`, `DetailsPanel`, `LinkTag` | 3.4 |
| [x] | Racks of a Storage show each stored order in its place, and the machines that move them | `Racks` | 3.5 |
| [x] | The first Storage of a model is set at every Store and Retrieve that has none | `ObjectsPanel` | 3.5 |
| [x] | Heatmaps of waiting, busy and trips, with a legend | `HeatPanel` | 3.2 |

## Object library

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | The library holds the full list of process objects | `ObjectsPanel` | 1.4, 2.1, 3.5, 3.9 |
| [x] | Three objects in a row, with small icons | `ObjectTile` | 1.4 |
| [x] | Groups collapse and expand, one by one or all at once | `ObjectGroup` | 1.4 |

## Details panel

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | Compact, with help in tooltips instead of text in the panel | `SettingRow`, `FieldTip` | 1.4 |
| [x] | Many settings per object | `SettingsSection` | 1.4, 2.1 |
| [x] | Types of orders with a colour and attributes, which decide times, order and exits | `OrderTypes`, `OrderAttributes` | 2.1 |
| [x] | Orders that wait too long give up, and leave or go elsewhere | `SettingsSection` | 2.1 |
| [x] | Working hours that several objects can follow, as a list of times | `TimesField` | 2.2 |
| [x] | Breakdowns, maintenance, setup between types and urgent work that interrupts | `SettingsSection` | 2.2 |
| [x] | Property section: name, notes, width, length, height | `SettingsSection` | 1.4 |
| [x] | Visualization section: colour and notes | `VisualizationSection` | 1.4 |
| [x] | Visualization section: how many waiting orders to draw in each queue | `VisualizationSection` | 1.5 |
| [x] | Visualization section: import a 2D picture or 3D model | `LookFields` | 3.2 |
| [x] | Advanced logic section, with a button that opens the logic pop-up | `LogicSection` | 2.4 |

## Logic pop-up

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | The process diagram of an object can be customised | `ProcessDiagram`, `StepDetails` | 2.4 |
| [x] | Switch between process diagram (default) and Lua script, both editable | `LogicEditor`, `ScriptView` | 2.4 |
| [x] | A button validates the logic | `CheckList` | 2.4 |
| [x] | Functions: logic with a name and inputs, used by many objects and changed in one place | `FunctionList`, `LogicEditor` | 4.1 |
| [x] | How much of a run the logic of each object takes | `TimingWindow` | 4.1 |

## States

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | A type of orders can have states, drawn as a diagram: drag from a state to make an arrow or the next state | `StatesEditor` | 4.2 |
| [x] | Arrows after a time, by chance, on a condition or on a message, each with a condition | `StatesEditor` | 4.2 |
| [x] | States inside a group, by dragging or in the form | `StatesEditor` | 4.2 |
| [x] | Steps on coming in, on leaving and on the way, as a diagram or a script | `LogicEditor` | 4.2 |
| [x] | During a run: orders in each state, how often each arrow was taken, and the state of the followed order | `StatesEditor`, `OrderPanel` | 4.2 |
| [x] | Orders have the colour of their state on the floor | `FloorView` | 4.2 |
| [x] | Stop the run when an order comes into a state | `StatesEditor`, `StopList` | 4.2 |

## Menus, panels and shortcuts

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | Menu bar with the usual menus | `MenuBar`, `Menu` | 1.4 |
| [x] | Every panel can be collapsed | all panels | 1.4 |
| [x] | Right-click menu on objects, with shortcuts | `ContextMenu` | 1.4 |
| [x] | Delete (Del), Rename (F2), Property (/) | `ContextMenu`, `RenameField` | 1.4 |
| [x] | Other common commands: cut, copy, paste, duplicate, link from here, zoom to it, lock position, turn off, reset nodes | `ContextMenu` | 1.4 |
| [x] | Edit logic (L) | `ContextMenu` | 2.4 |
| [x] | Show its output (O) | `ContextMenu` | 1.5 |

## Running and time

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | Run and pause with one button, Stop, Restart, and Fast-forward to the end as fast as the computer can | `RunControls` | 1.4 |
| [x] | Start time and stop time can be set | `RunPeriod` | 1.4 |
| [x] | Timeline that can be dragged | `RunPeriod` | 1.5 |
| [x] | Speed x0.1, x0.25, x0.5, x1, x1.5, x2, x5 or typed; x1 is real time | `SpeedControl` | 1.5 |
| [x] | Clock to the millisecond; typing a time jumps to it | `ClockField` | 1.5 |

## Results, output and runs

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | Output tab above the timeline: events, calculations, warnings and errors, for finding problems | `OutputTab` | 1.5 |
| [x] | Logic and written lines in the Output tab | `OutputTab` | 2.4 |
| [x] | Results show the most recent run only | `ResultsTab` | 1.5 |
| [x] | Runs tab beside Output: every run with its real start time, a random ID like a git commit hash, and its scenario name | `RunsTab` | 1.5 |
| [x] | Scenarios can be renamed | `RunsTab` | 1.5 |
| [x] | An earlier run can be selected and replayed with the same model and settings | `RunsTab` | 1.5 |
| [x] | Status bar, left: the open model, and the scenario name and ID being run | `StatusBar` | 1.5 |
| [x] | Status bar, right: ready, or the number of errors and warnings | `StatusBar` | 1.4 |

## Real input data

Agreed on 28 December 2026, after a comparison with AnyLogic and Simio. The first three rows are agreed and built. Parts without a name are not designed yet.

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | A time or number can be a function or a formula, typed in its own field, with a picture of its values in a tooltip right below. "One every" of a Source is now called "Interarrival time" | `FunctionField` | 3.8 |
| [x] | More kinds of random values, each with a picture and an everyday name. Choosing one writes the function | `VariationField`, `VariationPicker` | 3.8 |
| [x] | The user's own list of values, typed or from CSV | `OwnValues` | 3.8 |
| [ ] | Values that vary as measured in a table of the model, which many objects can share | `VariationPicker` (grey until then) | 5.3 |
| [x] | Runs over several days, chosen in a calendar, with the date in the clock, the timeline, the charts and the output | `PeriodCalendar`, `RunPeriod`, `ClockField` | 3.8 |
| [x] | Three tabs: Workspace, Definitions and Database. Each opens as it was left | `PageTabs` | 3.8 |
| [x] | Definitions, below five headings: Settings; Inputs; Order types and Attributes; Variables and Functions; Schedules, Arrival rates and Object groups; Statistics. Each is a table, moved out of Details and off the floor | `DefinitionsList`, `DefinitionsTable` | 3.8 |
| [x] | Settings: every setting of the model and of its objects in one list that can be searched and typed in | `SettingsTable` | 3.8 |
| [x] | Inputs: values that several objects share, which stay the same during a run and which an experiment can vary | `DefinitionsTable` | 3.8 |
| [x] | Variables: values that logic changes during a run. New in the engine | `DefinitionsTable` | 3.8 |
| [x] | Attributes that are a choice, a text, or yes or no, besides numbers and times. New in the engine | `ChoiceItems` | 3.8 |
| [x] | Arrival rates: orders an hour through the day and the week, which a Source follows | `DayHours`, `WeekPicture` | 3.8 |
| [x] | Object groups: measure several objects together, stop them together, or send orders to the one with the fewest | `GroupMembers` | 3.8 |
| [x] | Statistics: time between two places, workers busy, one type of orders, a target, what 95% stay below, a formula over other statistics, and the names that logic counts | `StatisticsTable` | 3.8 |
| [x] | Each definition says what uses it, leads there, and cannot be removed while it is in use | `UsedBy`, `FormulaText` | 3.8 |
| [x] | Working hours for a week, and exceptions for single days, with a picture of the week. A Schedule is a definition, no longer an object on the floor | `DayHours`, `SingleDays`, `DaysCalendar`, `WeekPicture` | 3.8 |
| [x] | Tables inside the model, with columns and data types, filled by hand or from CSV | `DatabaseTree`, `ColumnsTable`, `RowsTable` | 3.8 |
| [x] | Orders that arrive from a table, with their type and attributes | `ColumnsTable`, `SettingsSection` | 3.8 |
| [x] | Tables copied from SQLite and CSV files, all rows or those that fit a condition, and copied again on request | `ConnectWindow`, `DatabaseTree`, `CopyOfTable` | 3.8b |
| [ ] | Tables copied from PostgreSQL, MySQL and SQL Server, in the desktop app | `ConnectWindow` | 3.8b, with 5.1 |
| [ ] | Tables copied from Excel files | `ConnectWindow` | 5.3 |
| [x] | Costs of every object and link, typed in its Details or in one table: an hour of a worker or machine, each order, and an hour of keeping an order. The table adds them up while the model runs | `SettingsSection`, `CostsTable` | 3.8 |
| [x] | A currency for each amount, converted with rates that are typed in the model. Totals can be shown in any of them | `CurrencyPicker`, `CurrencyTable` | 3.8 |
| [x] | Built-in cost reports: breakdown, Pareto, cost to serve, capacity, over time, budget, and a comparison of two runs, each with a chart, a table and CSV | `CostReports` | 3.8 |
| [x] | Results show where the money goes, with the cost of a finished order and what is paid for idle time. Runs compares the cost per order | `CostsView`, `RunsTab` | 3.8 |
| [x] | Costs as statistics: of an object, a group or the model, and of each order with a target. As measures in experiments and tests, and in CSV and the report | `StatisticsTable` | 3.8 |

Definitions gets more sections later. Each one is hidden until it works.

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [ ] | Setup times: a table with the time to change from one type of orders to another | to design | to decide |
| [ ] | Events and messages | to design | 4.3 |
| [ ] | Agent types | to design | 4.3 |
| [ ] | Curves: a number that depends on another one, drawn or typed | to design | 4.4 |
| [ ] | Distributions that several objects share | to design | 5.3 |
| [ ] | Materials and recipes | to design | 5.5 |

## Brand

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | App icon, for the browser tab and program shortcut | [brand files](design/brand/README.md) | 1.4 |
| [x] | The drawn Jamlong name at the top of the program | `AppHeader` | 1.4 |
| [x] | Logo motion: the dot rides the line like a parcel on a conveyor belt, drops into the hole, shrinks and pops, then a new one appears | `AppHeader`, `AboutWindow` | 1.4 |
| [x] | The studio follows the brand guideline | all | 1.4 |

## Added while designing

Not asked for by name. They came with the design and were in the versions the owner reviewed.

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | 3D and Plan view, turn, zoom and fit | `ViewControls` | 1.4, 1.5 |
| [x] | **+** on the selected object adds and links the next one | `AddButton` | 1.4 |
| [x] | Several objects can be selected, with Shift+click or a rectangle, and moved, deleted or grouped together | `FloorView` | 2.3 |
| [x] | Objects can be grouped into a subsystem, which opens as a floor of its own and can be taken apart again | `PathBar` | 2.3 |
| [x] | A subsystem can be used many times, each copy with its own values for the settings that it shows | `CopySettings` | 2.3 |
| [x] | Subsystems of the model are in the object library, and go to another model by copy and paste | `ObjectsPanel` | 2.3 |
| [x] | Ready-made parts for warehouses and factories are in the object library, and belong to the model once they are added | `ObjectsPanel` | 3.7 |
| [x] | Names that would cover each other are left out until there is room; pointing at an object shows its name | `NamePlate`, `LinkTag` | 3.7 |
| [x] | A new scenario offers the settings that others change, with one click | `ScenarioDetails` | 3.7 |
| [x] | Experiment (E): scenarios change settings of the model, each compared with the model as it is, over many runs on all cores | `ExperimentWindow`, `ScenarioTable` | 2.5 |
| [x] | A difference is explained in words: real, or chance and about how many runs would tell | `ScenarioTable` | 2.5 |
| [x] | A range of numbers becomes one scenario for each step | `RangeForm` | 2.5 |
| [x] | How the runs came out, and orders over time with a suggested warm-up | `ScenarioPictures` | 2.5 |
| [x] | An experiment can be cancelled and goes on later with the missing runs only | `ExperimentControls` | 2.5 |
| [x] | What came out of an experiment can be kept as a test, with a range to change | `ExperimentTests` | 2.6 |
| [x] | Click an order on the floor to follow it: what it is, where it is, and what happened to it | `OrderPanel` | 2.6 |
| [x] | The run stops at an event of an object, at the next event of one order, or at a step of logic | `StopSection`, `OrderPanel`, `StepDetails` | 2.6 |
| [x] | Tables as CSV from Results, Output, Runs and Experiment, and the times of a schedule from CSV | `CsvButton`, `DayHours` | 2.6 |
| [x] | A report as one page with the floor, results, comparison, tests and settings | File menu | 2.6 |
| [x] | Templates for a call centre and a production line | `EmptyFloor`, `MenuBar` | 2.6 |
| [x] | Templates of three business cases with schedules, tables, statistics and costs: online shop, furniture workshop, support centre | `EmptyFloor`, `MenuBar` | 3.8 |
| [x] | Limits keep the studio quick, each with a standard and a hard cap, and can be changed | `LimitsWindow`, `ShownNote` | 3.2 |
| [x] | A run pauses when a model grows too large, and says where; it can go on | `MessageBar` | 3.2 |
| [x] | An engine that crashes or gets stuck starts again, and the model stays | `MessageBar` | 3.2 |
| [x] | Every line of a run can be read, searched and saved, however long it was | `OutputPages`, `CsvButton` | 3.2 |
| [x] | One problem at a time above the floor, with a button that fixes it | `MessageBar` | 1.4 |
| [x] | Search in the object library, also by everyday words | `ObjectsPanel` | 1.4 |
| [x] | Undo and redo | `MenuBar` | 1.4 |
| [x] | Light and dark theme | all | 1.4 |
| [x] | Live numbers of the selected object | `LiveFacts` | 1.5 |
| [x] | Step to the next event | `RunControls` | 1.4 |
| [x] | What changed since the run before | `RunsTab` | 1.5 |
| [x] | About window | `AboutWindow` | 1.4 |
| [x] | Lessons beside the model, with checks, hints and "Do it for me" | `LessonPanel` | 1.6 |
| [x] | Open a model from a link on the website | `FloorView` | 1.6 |

## Smoother, more general (design of 29 December 2026)

Agreed by the owner on 29 December 2026, and built. The full list of words and times is `prototype/Terms.dc.html`.

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | Small animations: buttons, menus, tabs, sections, windows and the view; none when the system asks for less motion | all | 3.8c |
| [x] | The 3D view turns all the way round and tilts, by dragging with the right or middle button | `FloorView`, `Compass` | 3.8c |
| [x] | A compass shows where x and y point, turns the view and resets it | `Compass` | 3.8c |
| [x] | Every location is one field, (x, y) | `PointField`, `NodeFields`, `TurningPointList` | 3.8c |
| [x] | Settings and results use the words of simulation, for any process: entity, ranking rule, capacity, utilisation | all | 3.8c |

## Several models open (design of 31 December 2026)

Agreed by the owner on 31 December 2026, and built.

| Done | Feature | Part | Milestone |
| :-: | :-- | :-- | :-: |
| [x] | Open models are tabs at the top. Workspace, Definitions and Database stand beside the menus, because they belong to the model in front | `ModelTabs`, `PageTabs` | 3.8d |
| [x] | New model, templates, Open and lessons open a tab and never replace another model. Open takes several files at once | `ModelTabs`, `MenuBar` | 3.8d |
| [x] | Each model keeps its own selection, view, undo steps, runs and results. A run holds while another model is in front | `ModelTabs` | 3.8d |
| [x] | A dot marks unsaved changes, and closing such a model asks first: save and close, close without saving, or cancel | `ModelTabs`, `CloseQuestion` | 3.8d |
| [x] | Every open model is there again after the browser was closed | `ModelTabs` | 3.8d |
