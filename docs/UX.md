# User experience

Goal: a first-time user opens the app, runs a template, changes one number and sees a different result within five minutes, without an account, an install or any code.

## Principles

1. **Always runnable.** A new model starts from a working template. Broken parts are marked while the rest stays usable.
2. **Visual by default, script by choice.** No task requires code, and nobody who prefers code is slowed down.
3. **Show the cause.** Every error and warning selects the element, says what is wrong and offers a fix where one exists.
4. **Units are visible.** Every quantity shows its unit and can be typed in any compatible one (`90 s`, `1.5 min`).
5. **One floor.** The model is built, run and dressed in one place. There is no separate flowchart to keep in step with a layout.

## Words

The studio is for any process, so it uses the words of simulation textbooks, not those of one trade.

- What moves is an **entity**, of an entity type. Other words that everybody in simulation knows: ranking rule, FIFO, routing rule, capacity, seize, release, preemption, reneging, processing time, mean, percentile, utilisation, replication, warm-up period.
- The tooltip explains the word in plain English, so a beginner needs no book. The whole list is in `docs/design/prototype/Terms.dc.html`.
- Names inside a model belong to its author. Examples, lessons and guides tell a story, and there an entity can be an order, a call or a part.
- A location is always one field, `(x, y)`, in metres. It also takes `4, 24` and `4 24`.

## Building logic

Structure comes from drag and drop; values come from forms. Common policies (ranking rule, routing rule, dispatching rule) are **presets** in the ordinary settings and need nothing else.

For anything beyond that, every object that entities pass through has an **Advanced logic** section in Details with one button, "Edit logic". It opens a pop-up with two views of the same logic:

| View | User does | Good for |
| :-- | :-- | :-- |
| Process diagram (default) | Adds steps to a flowchart | Custom logic, simple or complex, that others can read |
| Lua script | Writes code, at any complexity | People who prefer code; unusual algorithms |

### Process diagram

The diagram starts with what the object already does, so nobody faces an empty page. Built-in steps have no colour and cannot be removed; selecting one says which setting changes it. A **+** marks each place where the user's own steps can go.

```text
        ( Entity arrives )
                +
       < High priority? > -- no -+
                | yes            |     own steps, coloured
        [ Priority = 10 ]        |
                +----------------+
      [ Wait in IN ]                   built in
      [ Seize one unit ]               built in
                +
      [ Processing, 5 min ]            built in
                +
      [ Wait in OUT ] ...
```

| Step group | Steps |
| :-- | :-- |
| Decide | Decision (if/else), Switch, Probability (percentages) |
| Data | Set value, Calculate, Look up in table |
| Find | Find best / find all (shortest, nearest, highest priority, matching a condition) |
| Repeat | For each, While |
| Time and resources | Delay, Wait until, Seize, Release |
| Act | Send to an exit, Create, Remove, Send message, Raise event, Record statistic |
| Reuse | Use a function, Give a value back |

- Conditions and values are filled in with dropdowns that list only what exists at that point. Typing a formula is possible in the same field.
- Steps are of two kinds. **Instant** steps decide, set values and record. **Timed** steps (the "Time and resources" group) let simulated time pass. Places where time cannot pass, such as choosing an exit, hide the timed steps.
- During a run, each branch counts the entities that took it, and lights up when one just did. Users can stop the run at a step.
- The editor arranges the steps itself.
- Switching view converts the logic, in both directions. A script that does more than the steps can show stays a script, and the app says why. It warns before a switch would drop comments. A diagram with timed steps has no script view, because scripts cannot wait.
- **Validate** checks the logic, then tries it on one simulated day and shows how many entities took each branch. Problems name the step or line. **Apply** does the same check first, and is one undo step.
- Diagrams and scripts can be named, given arguments and reused across objects: a **function**. It is listed in Details while nothing is selected, and opens in the same pop-up. Inside a function there are no timed steps.

### States

- An entity type can have **states**, for what changes with time: fresh, warm, spoiled. They open from Entity types, in a window of their own, because a state has no place on the floor.
- The user arranges the diagram. Dragging from a state makes an arrow, and dragging to an empty place makes the next state with its arrow.
- Changes count at once, as on the floor, so there is no Apply. The window stays open while a run goes on, and shows how many entities are in each state.
- When entities take an arrow is a choice in the form: after a time, by probability, when a condition is true, when a message comes. No case needs a script.
- Steps in a state open in the logic pop-up and use the same steps, without those that take time.

### Scripts

- Line numbers, completion, inline errors and a list of the values and functions available in this object.
- One function per place where steps can go: `on_create`, `on_arrive`, `on_start`, `on_finish`, `on_leave`. An object offers only those that apply to it.
- Scripts are instant: they cannot wait. For timed behaviour, use a diagram with Script steps in it.
- The section shows whether the object has no logic of its own, a number of added steps, or a script. A script is never presented as a warning.

## Workspace

The agreed design is in `docs/design/`: pictures, the name and purpose of every part (`COMPONENTS.md`), and the prototype source for exact sizes, colours and symbols. Follow it unless this file says otherwise. Why it looks this way: `docs/adr/0004-one-floor.md`.

**Words.** Users see *object*, *link* and *Details*. Code and file format say `Block`, `connection` and `BlockSpec`.

```text
+-------------------------------------------------------------------+
| Jamlong   | Model A * x | Model B x | +                           |
| File Edit View Insert Run Help | Undo Redo | Workspace Definitions  |
+----------+-------------------------------------------+------------+
| Objects  |  Floor                        [3D | Plan] | Details    |
|  search  |   problem strip, one at a time            |  model,    |
|  groups  |   objects, links, orders, labels          |  live facts,|
|          |                          turn, zoom, fit  |  settings  |
|  Link    +-------------------------------------------+            |
|          | Results | Output | Runs                   |            |
+----------+-------------------------------------------+------------+
| |>  Stop     Fast-forward  05/01/2026  ==o--   Start at 05/01 08:00  x1 |
|     Restart  Step          11:34:00             Stop at  05/01 16:00     |
| Model  Scenario  run ID                                    status |
+-------------------------------------------------------------------+
```

- **A tab for each open model** ([ and ] switch). Nothing that is opened replaces a model with work in it. Each keeps its own selection, view, undo steps, runs and results. A run or an experiment waits while another model is in front, and the user continues it. A dot marks changes that are in no file, and closing such a model asks first.
- **Three parts of each model**, beside the menus. Workspace (key 1) is the floor. Definitions (2) has what the objects share, and Database (3) has tables. The run goes on behind all of them, and Details stays at the right.
- **One screen for building and running.** Editing stays possible during a run.
- **Every panel collapses** to a thin strip, resizes and remembers its state. The floor takes the space and refits.
- **Experiment** (E) opens over the workspace from the Run menu. Its table has the model as it is on top and one scenario in each row, so the plan and its results are in one place. Verdicts are in words first ("Could be chance"), numbers second. It goes on when the window is closed, and the status bar shows how far it is. A lesson that needs it moves into it. Below the pictures are the **tests**: what people expect of the averages.
- **Following an order**: a click on an order on the floor turns Details into its page. It stays until another object is selected or it is closed. Orders lie on objects, so a drag there still moves the object.
- The full **Results** explorer (charts, SQL) opens as its own screen when it arrives.
- **Menus** hold every command, with its shortcut. The outline and other secondary panels open from View.

Smallest supported window: 1280 x 720. Tablets get running and results only; phones get read-only results.

### Floor

- The floor is to scale, in metres. Objects sit on it, and a link is a thin line with arrowheads between two objects. A lane width in Details paints it as a lane; the width never changes a result.
- A link's length is the travel distance. A user can type a distance instead, and set speed and how many can be on the link at once.
- **Nodes.** A link starts at the **OUT** node (green dot) of one object and ends at the **IN** node (blue dot) of the next. They mark where entities leave and enter. By default they sit in the middle of the right and left edge. A user can drag a node anywhere, or type its place in Details as (x, y), without moving the object. A node keeps its place relative to its object, so it moves along with it. Double-clicking a node puts it back.
- A Source and an Enter have only an OUT node, a Sink and an Exit only an IN node. Objects that work from where they stand, such as a Resource pool, have none.
- **Turning points.** Dragging a selected link bends it there. A link can have any number of turning points; each can be dragged, typed in Details, or removed with a double-click.
- Between its nodes and turning points a link runs **straight** by default. The user can choose **right angles**, **curved** or **along the paths** for each link. Nodes, turning points and line type all change the length, so they also change travel time.
- **Drawing on the floor.** Path, Area and Measure are tools below the object library, like Link. A path grows with each click; clicking on another path makes a crossing. A message says what to do next, Escape ends the tool, and Enter uses it in the middle of the view. Areas are selected by their edge or name, so the floor inside can still be dragged.
- **Vehicles.** A link says under Moved by who carries its entities. A Fleet is a tile with room to park beside it; its vehicles leave from there, and drive over the paths. Whether they keep apart is a choice at the Fleet, and whether two fit past each other is a choice at each path, because it is the aisle that is narrow. Amber means held up, red means stuck for good, and the message names the vehicles.
- **Conveyors.** A conveyor is a choice under Moved by too, because it is a way between two objects. Entities wait on it, and not in front of the next object, until that one can use them.
- **Racks.** A Storage shows its racks beside its tile, with each stored entity in its own place, and the machines in the aisle. The size on the floor only changes the drawing. In Plan, the highest entity of each stack shows.
- **Heatmap.** A switch beside 3D and Plan colours the floor by queue length, utilisation or traffic, with a legend that says what the darkest colour stands for. One hue, from light to dark, so it also works without seeing colours.
- **Plan picture.** A picture of the building lies below everything. The user drags along something whose length they know, types that length, and the picture has its scale.
- Dragging a corner of a selected object resizes it. The size covers the waiting areas too. People and entities keep their real size, so a bigger object holds more of them on show. Size does not change capacity.
- An object that holds entities shows them in taped zones: **IN** (blue) for waiting, **OUT** (green) for finished but not yet collected. Workers stand at the object with a ring showing progress. A solid outline with marked spaces means a limit; a dashed outline means none.
- A light on each staffed object is green when working, off when idle and red when blocked. The label says "Blocked" too.
- Labels show the name and live counts. They can be turned off.
- 3D and Plan are two cameras on the same scene. 3D turns all the way round and tilts from straight above to just above the floor, by dragging with the right or middle button. Plan looks straight down and can turn too. A **compass** at the lower right shows where x and y point; dragging it turns the view, and clicking it goes back to the standard view. A right click without a drag still opens the menu.
- A selected object has a **+** button: click it for "What happens next?", or drag it to link.
- Double-clicking empty floor opens a small panel with a search box and the 3 last used objects. Double-clicking an object opens its properties.

### Right-click menu and shortcuts

Right-clicking selects what is under the pointer and shows its commands. Every command is also in a menu or panel, and the shortcuts work without opening the menu.

| Object | Key | | Object | Key |
| :-- | :-- | :-- | :-- | :-- |
| Rename (in place) | F2 | | Cut | Ctrl+X |
| Properties | / | | Copy | Ctrl+C |
| Edit logic | L | | Duplicate | Ctrl+D |
| Link from here | K | | Lock position | Ctrl+L |
| Path, Area, Measure (tools) | P, A, M | | | |
| Zoom to it | F | | Turn off | T |
| Show its output | O | | Delete | Del |

- **Object,** without a shortcut: Reset nodes.
- **Link:** Rename, Properties, the three line types, Add or Remove this turning point, Remove all turning points, Insert an object, Reverse direction, Show its entities, Delete.
- **Empty floor:** Add an object, Paste (Ctrl+V), Zoom to fit, Show labels.
- **Turn off** keeps the object and its settings but lets entities pass straight through, for a quick "what if this step were gone?".
- **Space** runs and pauses, from anywhere except a field or button.
- On macOS, Cmd replaces Ctrl.

### Default models

Every new object starts with a default model, so a model is readable before anyone chooses a picture. It is a thick tile that lies **flat on the floor in both 3D and Plan**, with a raised white symbol. The shape shows the group and the symbol shows the job; colour is an extra cue.

| Group | Shape | Objects |
| :-- | :-- | :-- |
| Flow | Rectangle | Source, Sink, Queue, Service, Delay |
| Routing | Diamond | Select, Hold, Gate, Exit, Enter |
| Grouping | Hexagon | Batch, Unbatch, Split, Combine, Match, Assemble, Pick up, Drop off |
| Resources | Circle | Resource pool, Fleet, Seize, Release, Send, Attach, Detach, Prepare, Wrap up, Downtime |
| Timing and limits | Tag | Start timer, Stop timer, Zone start, Zone end |
| Storage | House | Storage, Store, Retrieve |
| Subsystems | Plate | Subsystem, Way in, Way out |

- A user can swap the tile for a starter model, a picture or their own 3D model (`.glb`) in Details. View > Show standard tiles turns every object back into its tile.
- Symbols are our own. Do not copy another product's icons.
- The Objects panel shows the same tiles, three in a row (two for subsystems and the parts of packs, whose names are longer), in groups that collapse one by one or all at once, with search that also matches everyday words ("wait", "worker"). The search in Definitions looks through the tooltips too.

### Details

Sections, in this order:

| Section | Content |
| :-- | :-- |
| General | Name, notes, width, length, height, location. For a link: name, notes, line type |
| Turning points | Only for a link: a list with the place of each, add, remove |
| The object's own settings | Input queue, Processing, Output and so on, from its `BlockSpec`. For a link: Travel |
| Costs | The cost per hour, the cost per entity and the holding cost here, each with its currency. Closed, it says what is typed |
| Nodes | Only for an object: where the IN and OUT nodes are, from its back left corner |
| Visualization | Model, imported picture or 3D model, colour, how many waiting entities to draw in each area, show the notes on the floor. For a link: colour, lane width, notes |
| Advanced logic | "Edit logic" button, and what the object has now |

Nothing in Visualization changes a result.

- One line per setting: label on the left, value on the right. Sections collapse, show a short summary when closed, and behave the same for every object.
- Help is a tooltip on the label, also shown when the field has focus. No help text sits in the panel.
- A dot marks a value changed from its default; the tooltip gives the default.
- **Values that vary.** The field holds the function that the simulation uses, such as `lognormal(5 min, 2.5 min)`, and that text is all that is stored. It also takes a plain time, or a formula such as `1 min + exponential(4 min)`, with the same names as in Edit logic. The field is as wide as any other: at rest a long text ends in …, and while typing it moves along with the cursor. Pointing at the field or typing in it opens a tooltip right below, with a picture of the values that come out, the mean, the median and the 95th percentile. **Distribution** chooses a kind by picture, name in statistics (Lognormal) and everyday description (Long tail), and writes the function; the rows below it, such as Mean and Standard deviation, change the values inside it. So nobody has to type a function, and everybody can. Another kind keeps the mean. A time is never below 0: such values are drawn again, or count as 0 in a longer formula, and the tooltip says how many.
- Settings that point at another object ("Resource pool: Crew") are chosen from what exists, and filled in when there is only one choice.

### Definitions and Database

- Everything that is not an object on the floor lives here, so that Details stays short: Settings, Parameters, Entity types, Attributes, Variables, Functions, Schedules, Arrival rates, Object groups, Statistics and Costs. A list at the left says how many there are of each.
- Each is a table, in which cells are typed directly. The selected line has all of its settings in Details, with a formula that uses it and what uses it.
- Something in use cannot be removed, and the message says who uses it. A new name is followed by formulas, logic and scripts.
- A list that does not work yet is hidden, never shown as empty.
- **Data from outside is copied, never linked.** Runs use the copy, so a model gives the same result without the database. Copy again is a choice of the person, and one undo step. Jamlong only reads, and opens nothing by itself: after a model was opened, its databases say "closed" until somebody chooses the file.

### Costs

- **Costs never change what happens.** So a new amount, rate or budget counts the last run again at once, with the same run ID. A mistake in an amount is a warning and never stops a run.
- Amounts are typed in Details of the object, or for all objects in one table under Definitions. Nothing about money shows in Results and Runs until something costs money.
- **Currencies.** An amount keeps the currency that it was typed in. Rates are typed too, never fetched, so a model gives the same result every time and works offline. Showing totals in another currency changes nothing in the model.
- **Reports** begin with one sentence that says what was found, then a chart, then a table with the same numbers. Their names are the everyday ones, and the line below gives the name from textbooks (80/20, activity-based costing, variance analysis).
- Four colours stand for the four kinds of cost, the same everywhere: busy, idle, entities, holding. Amber is what might be saved.

### Running

- The bottom bar has two rows: the run controls, the clock, the timeline, Start at above Stop at, and the speed.

| Control | What it does |
| :-- | :-- |
| Play button, only a symbol | Plays at the chosen speed. While the model runs it shows two bars and holds the run; everything can still be edited. The tooltip says Run, Pause or Continue, and Space does the same |
| Stop | Ends the run where it is. The floor stays readable, and the next run begins at the start time |
| Restart, under Stop | Gives up the run, which stays in the list, and plays a new one from the start time |
| Fast-forward | Computes to the stop time as fast as the computer can, without animation, and says how long that took |
| Step, under Fast-forward | Goes to the next event |

- **Clock.** Shows the date and time of the simulation as `dd/mm/yyyy hh:mm:ss.mmm`. Typing a time (`9:15`, `9:15:30.250`) and pressing Enter jumps to it on the same day; a date can stand before it: `06/01/2026 9:15`, `6/1 9:15`, `Wed 9:15`. A time outside the run is refused with the allowed range.
- **Dates.** Every run has them. A model without a date begins on Monday 05/01/2026. Clicking Start at or Stop at opens a calendar with the time below it and the length of the run, at most 366 days; typing works too. A new start date moves the stop along. In a run of several days, or one that passes midnight, the date stands before every time: the output, the list of runs and messages. In a run of one day, lists and charts show only the time. The timeline and the charts have a line at every midnight, and a name for each day, or a date for each week in a long run. Nights are part of the run; a Schedule comes back every day and can close them.
- **Start and stop time** are part of the model, because they change the results. A stop time at or before the start is on the next day. Changing one clears the current run and is one undo step.
- **Speed.** x0.1, x0.25, x0.5, x1, x1.5, x2, x5, x60, x600, x3600, or any typed value. **x1 is real time**: one simulated second each second, so an 8-hour day takes 8 hours. The speed list says that x60 shows a minute each second and x3600 an hour. Speed belongs to the person, not the model, and never changes a result.
- Changing a setting during a run shows its effect without a manual reset. How: see the open decision in `ROADMAP.md`.
- **Output**, a tab beside Results just above the timeline, lists what the model did up to the current time, newest at the bottom: events, calculations (a drawn work time, a chosen exit), logic, text written by logic, warnings and errors. Each kind can be hidden, and the list can be searched or limited to the selected object. Clicking a line goes to that moment and selects the object. Problems that stop the model from running are listed first, and the tab shows how many errors there are. When a run is too fast to read, the lines wait until it pauses or ends; then all of them are there, page by page.
- **Results** shows the most recent run only. A single run is always labelled as one simulated run, not a forecast.
- **Runs**, a tab beside Output, lists every run, newest first: when it started (real date and time), its ID, its scenario, what changed since the run before, the main totals and how it ended. The ID is seven random hex digits, like a short git commit hash.
- **A scenario is a model with its settings.** Runs of the same model share one scenario name; a changed model gets a new one. Renaming a scenario renames it in every run.
- **Replay** brings back the model, settings and seed of a chosen run and plays it from the start. The results and the ID are the same, and no new run is listed. Undo returns to the model that was open.
- **Status bar**, a thin line under the bottom bar. Left: the model, and the scenario and ID of the current run. Right: whether the model can run, as "Ready" or the number of errors and warnings, or what the run is doing. Clicking the status opens Output, where the problems are listed. An entity that has to wait is normal behaviour and is not counted as a warning.

- **Limits** keep the studio from freezing (View, Limits). A run that grows too large pauses and says where, a floor with too many entities shows an even part of them and says so, and nothing is ever cut without a word. Numbers and reasons: `LIMITS.md`.

## Interaction requirements

- Undo and redo cover every document change, including layout and imports. One drag is one undo step.
- Autosave in the browser. Closing the window never loses work: every open model is there again, with its mark for unsaved changes. A model counts as saved once Save was chosen, because a browser does not tell what became of a download.
- Copy and paste works between models as JSON, and remaps IDs.
- Subsystems: select objects, "Group into subsystem", choose which settings each copy has for itself. This is also how users make reusable objects: they are in the Objects panel, and copying one into another model brings its inside.
- Shift+click and Shift+drag select several objects, to move, delete or group them together.
- Auto-layout, alignment guides and connection suggestions: dropping a link on empty floor offers objects that fit.
- Command palette reaches every action. Common actions have shortcuts.
- Objects snap to a half-metre grid. Measurements snap to 5 cm, because walls do not stand on the grid.
- Deleting, duplicating and moving work from the keyboard. Arrow keys move the selected object.
- Speed control has a "max" setting that drops visual detail before it slows the simulation.

## Visual direction

The floor is the product, so panels stay quiet and the model carries the colour. The look comes from real warehouse floors: painted markings, taped zones, status lights.

- Neutral surfaces, one accent (safety yellow, used for Run, the next step and whatever is selected), light and dark themes of equal quality. All colour, spacing, radius and type values come from tokens in one file.
- Object groups are told apart by shape and symbol as well as hue.
- State colours are the same everywhere (floor, labels, charts): idle, busy, blocked, starved, failed, in setup. They are checked for colour-blind safety and always paired with a label or pattern.
- The logo, its colours and its type follow the guideline in `docs/design/brand/`. Text on screen is at least 13 px.
- Tabular numerals for clocks, counters and tables.
- Default 3D look: soft key light, ambient occlusion baked into assets, a subtle floor grid, clean low-poly models. It should look good with no user effort.
- Motion in the UI is short, only to explain a change of state, and off under `prefers-reduced-motion`. A press takes 50 ms down and 120 ms back. Menus, tooltips and pop-ups open in 140 ms and close in 90, and moving from one open menu to the next is instant. A section or the lower panel opens in 160 ms, a window in 200, and the highlight of tabs slides in 200. The code is `motion.tsx` and the end of `style.css`.
- Two exceptions. The view glides for 280 ms when it zooms to something or turns back, because a jump would lose the place. The dot of the logo travels once when the app or About opens, and repeats while something loads.
- Dragging, typing and the run itself never wait for a movement.

Components: our own, small and in plain HTML and CSS, as in the prototype. All values come from `apps/studio/src/tokens.css`.

## Accessibility

WCAG 2.2 AA for all panels. The model has a keyboard-navigable outline that can do everything the floor can. Charts have a table view.

## Learning

- Templates, in order: single-server queue, call centre, production line, warehouse picking, three business cases (online shop, furniture workshop, support centre), epidemic (ABM), stock-and-flow, hybrid supply chain.
- Interactive lessons, help panel and docs website: see `DOCUMENTATION.md`.
- Empty states say what to do next.
- All UI strings go through i18n from the first milestone. English ships first.
