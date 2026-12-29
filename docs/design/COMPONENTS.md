# Components

The names to use for the parts of the studio, in code, documents, issues and requests to an agent. The rules behind them are in [UX.md](../UX.md); where the two differ, `UX.md` wins.

The eight parts that are always on screen, and what they hold:

```text
AppHeader
MenuBar            Menu
ObjectsPanel       ObjectGroup > ObjectTile, LinkTool, FloorTools
FloorView          ObjectModel, Link, Conveyor, Racks, Node, TurningPoint, NamePlate, LinkTag, ResizeHandles,
                   AddButton, QuickAdd, PathBar, MessageBar, ShownNote, ViewControls, RenameField, EmptyFloor, StickyNote,
                   DrawnLabels, DrawnGrips, HeatPanel
LessonPanel
BottomPanel        ResultsTab, OutputTab > OutputPages, RunsTab
DetailsPanel       LiveFacts, SettingsSection > SettingRow > FieldTip, FunctionField, TimesField, CopySettings,
                   VariationField > VariationPicker, OwnValues,
                   NodeFields, TurningPointList, VisualizationSection > LookFields, LogicSection,
                   StopSection, StopList, FunctionList, DrawnDetails, PlanSection, or OrderPanel in place of all
TimelineBar        RunControls, ClockField, RunPeriod > PeriodCalendar, SpeedControl
StatusBar
On top             AboutWindow, LimitsWindow, TimingWindow, ContextMenu, LogicEditor > ProcessDiagram or ScriptView, StepDetails, CheckList
                   StatesEditor > StateForm, ArrowForm
                   ExperimentWindow > ScenarioTable, ScenarioPictures, ExperimentTests, ScenarioDetails, RangeForm, ExperimentControls
```

![The workspace with its eight parts named](component-map.jpg)

- Use these names for React components in `apps/studio`. Parts marked `packages/renderer` are drawn in the scene and have no React component.
- Create a component when its milestone needs it. A new or changed part is designed in Claude Design and described here first ([README.md](README.md), "Changing the design").
- *Object* and *link* are the words on screen; the file format says `Block` and `connection` (`UX.md`, "Workspace").
- To see a part on its own, open the "Components" page of the design. Its source is `prototype/Parts*.dc.html`, cut out of the same code as the workspace.

## Frame and object library

The top of the window and the panel on the left.

### AppHeader

Says which app and which model is open. Code: `apps/studio`.

- **On screen:** Jamlong, model name.
- **Contains:** The Jamlong name from the brand guideline, 22 px high, and the model name.
- **States:** Still; once after opening, the dot travels along the J.
- **Behaviour:** Nothing to click yet. Saving state will show here. The dot stays still when the system asks for less motion.
- **Data:** Model name.

### MenuBar

Holds every command of the app, so nothing is reachable only by a shortcut. Code: `apps/studio`.

- **On screen:** File, Edit, View, Insert, Run, Help.
- **Contains:** Six Menus, Undo, Redo.
- **States:** Closed; one menu open; Undo or Redo greyed when there is nothing to undo.
- **Behaviour:** Click opens a menu. While one is open, moving to a neighbour switches to it. Arrow keys move, Escape closes.
- **Data:** The command list shared with ContextMenu and the shortcuts.

### Menu

One drop-down list of commands. Code: `apps/studio`.

- **On screen:** The open list.
- **Contains:** Items with a tick, a name and a shortcut, in groups set apart by a gap.
- **States:** Item normal, greyed (cannot run now), ticked (a setting that is on).
- **Behaviour:** Running an item closes the menu. A greyed item stays visible, so people learn that it exists.
- **Data:** Name, shortcut, enabled, ticked, action.

### ObjectsPanel

The library of everything that can be placed on the floor. Code: `apps/studio`.

- **On screen:** Objects.
- **Contains:** Search, expand or collapse all, seven ObjectGroups, one more for each pack, LinkTool, collapse to a strip.
- **States:** Open (184 px wide), collapsed strip, searching, nothing found.
- **Behaviour:** Search looks at names, descriptions and other words people use (wait, worker, split) and opens every group with a match.
- **Data:** All BlockSpecs, grouped, the subsystems of the model, and the parts of the packs from `packages/domain-packs`. A part of a pack is not listed again under Subsystems until somebody changes it. Way in and Way out show only inside a subsystem.

### ObjectGroup

One family of object types, with its own colour and tile shape. Code: `apps/studio`.

- **On screen:** Flow, Routing, Grouping, Resources, Timing and limits, Storage, Subsystems, Warehousing, Manufacturing. Subsystems changed its colour in 3.5, because the agreed one for Storage was nearly the same.
- **Contains:** Header with colour, name, count and arrow; three ObjectTiles in a row, or two where the names are longer, for subsystems and packs.
- **States:** Open or collapsed, remembered per person. Search opens it.
- **Behaviour:** Click the header to collapse or expand.
- **Data:** Group name, colour, list of BlockSpecs.

### ObjectTile

One object type, small enough for three in a row. Code: `apps/studio`.

- **On screen:** Source, Sink, Queue…
- **Contains:** Picture of the default model (50 x 30 px) and the name, on two lines at most.
- **States:** Normal, pointed at (shows what it does), being dragged.
- **Behaviour:** Drag to the floor to place it there. Click to place it in the nearest free spot of the view.
- **Data:** BlockSpec: name, one-line description, default model.

### LookFields

Chooses what an object looks like. Code: `apps/studio`; the models are in `packages/renderer`.

- **On screen:** Looks like, Use a picture or 3D model, Turn it, Triangles, Detail.
- **States:** Standard tile, supplied model, own file. Triangles and Detail show only for an own model.
- **Behaviour:** MessageBar says how many triangles a file had and has now, or why it cannot be read.
- **Data:** `look` in `layout.json`, and the files in `assets/`.

### HeatPanel

Chooses what the colours on the floor mean. Code: `apps/studio`.

- **On screen:** Waiting, Busy, Trips; the scale of colours.
- **States:** Off, on without numbers yet, on.
- **Data:** Averages and counts of the run so far, from the engine.

### FloorTools

Draws on the floor itself. Code: `apps/studio`.

- **On screen:** Path, Area, Measure, Plan.
- **States:** Each tool off or on; one at a time, also with LinkTool.
- **Behaviour:** MessageBar says what to do next and ends the tool. Keys P, A and M; Enter draws in the middle of the view. Plan asks for a picture.
- **Data:** `floor` in `layout.json`.

### DrawnLabels and DrawnGrips

Names of areas, lengths of measurements, and the handles of the selected one. Code: `apps/studio`; the drawing is in `packages/renderer`.

- **On screen:** Area 1; 12.5 m.
- **Behaviour:** A drag on a name moves it, a drag on a handle changes its size. Below the names of objects.
- **Data:** `floor` in `layout.json`.

### DrawnDetails and PlanSection

Fields for a path, a path point, an area or a measurement; and for the picture of the building, while nothing is selected. Code: `apps/studio`.

- **On screen:** Direction, Turn around, Vehicles that meet, Width; Set the scale, Strength, Remove the picture.
- **States:** Picture or none; wrong value.
- **Data:** `floor` in `layout.json`, and the files in `assets/`.

### LinkTool

Joins two objects by clicking them one after the other. Code: `apps/studio`.

- **On screen:** Link.
- **Contains:** A small picture of a link with its two nodes, and the name.
- **States:** Off, on (waiting for the first object), on (waiting for the second).
- **Behaviour:** MessageBar says what to click next. Escape leaves the tool. AddButton is the faster way.
- **Data:** None.

## Floor

Everything on the floor. The renderer draws objects, links and orders; the studio draws labels, buttons and boxes on top.

### FloorView

The place where the model is built and where it runs, in 3D or plan. Code: `packages/renderer`.

- **On screen:** The floor.
- **Contains:** Grid in metres, ObjectModels, Links, Nodes, moving orders, and the labels and buttons on top.
- **States:** 3D, plan, empty, running, dragging, linking.
- **Behaviour:** Drag empty floor to pan, zoom with ViewControls, double-click to add an object, right-click for ContextMenu. Shift+click adds an object to the selection, Shift+drag selects a rectangle, and all of them move together. Double-click a subsystem to open its floor. Dropping an object from ObjectsPanel places it. Positions snap to 0.5 m.
- **Data:** Positions and looks from the model; motion straight from the engine, never through React.

### ObjectModel

Shows an object, and how full and how busy it is. Code: `packages/renderer`.

- **On screen:** The tile, picture or 3D model.
- **Contains:** Default tile (shape shows the group, symbol shows the job), a supplied model, a picture or a .glb model; places for waiting, being worked on and leaving.
- **States:** Normal, selected, turned off, blocked, locked.
- **Behaviour:** Drag to move. Orders wait on the left, are worked on in the middle and leave on the right. Beyond the display limit, a number shows the rest.
- **Data:** BlockSpec zones, size, colour, model, display limits, live counts.

### Vehicles

The vehicles or people of a Fleet. Code: `packages/renderer`. Built in 3.3 without a design first; it still needs one.

- **On screen:** One model for each vehicle, with its load, a green light while it charges, a grey one while it waits for a charger, an amber one while others hold it up, and a red light and a red mark on the floor when it is stuck. A dashed line in the middle of paths with two lanes, if a Fleet keeps apart.
- **States:** Parked beside its Fleet, on the way, loading, carrying, unloading, waiting where it is, charging, held up, stuck.
- **Behaviour:** Drives over the paths, and turns into its way. Vehicles that keep apart drive on the right of a path for both directions. Vehicles at the same place stand side by side. Vehicles that do not fit beside the Fleet are not drawn.
- **Data:** Motion straight from the engine, never through React; the look of the Fleet.

### Racks

The places of a Storage and its machines. Code: `packages/renderer`. Built in 3.5 without a design first; it still needs one, together with the forms of Storage, Store and Retrieve. Their tiles and symbols are from the design.

- **On screen:** A row of open frames on one or both sides of an aisle, with orders in their places, and for each machine a mast with forks.
- **States:** Empty, filled, a machine on its way, picking up, carrying, putting down, waiting where it is. Uprights have the colour of the object.
- **Behaviour:** Fits its places into the object. Orders are drawn smaller if a place is smaller than they are. Above the display limit an even part of the stored orders shows.
- **Data:** Sides, places along, levels and sizes from the settings; motion straight from the engine, never through React.

### Conveyor

A link that is a conveyor. Code: `packages/renderer`. Built in 3.4 without a design first; it still needs one, together with its fields in Details.

- **On screen:** Rails, rollers and legs along the link, with round corners at turning points, and white arrowheads that show where it goes.
- **States:** Normal, selected (yellow edge), coloured rails.
- **Behaviour:** Orders lie on it behind each other, as large as their room allows. They move up to where they have to stand, or stop together.
- **Data:** Points, width and colour of the link; its room; motion straight from the engine, never through React.

### Link

The path orders travel from one object to the next. Its length sets the travel time. Code: `packages/renderer`.

- **On screen:** The line between two objects.
- **Contains:** A thin line with arrowheads, from an OUT node to an IN node. With a lane width it is painted as a lane.
- **States:** Normal, selected (yellow edge, yellow LinkTag), coloured, painted lane.
- **Behaviour:** Click to select. Runs straight, at right angles or curved, always through its turning points.
- **Data:** from, to, line type, turning points, distance (drawn or typed), speed, limit, lane width, colour.

### Node

Marks where orders enter and leave an object. Links always end here. Code: `packages/renderer`.

- **On screen:** Blue IN dot, green OUT dot.
- **Contains:** IN (blue) at the left edge and OUT (green) at the right edge. A Source and an Enter have only OUT, a Sink and an Exit only IN. A subsystem has one for each Way in and Way out, evenly below each other; those cannot be moved. Objects that work from where they stand have none.
- **States:** Standard place, moved (a dotted line shows its object), object selected (filled).
- **Behaviour:** Drag it to move it alone; it keeps its place when the object moves or is resized. Double-click puts it back. Moving it changes the length of its links.
- **Data:** Offset in metres from the back left corner of the object. Empty means standard.

### TurningPoint

A place on the floor that a link has to pass. Code: `packages/renderer`.

- **On screen:** Dark dot on a selected link.
- **Contains:** A dot. Between dots, a small ring to pull out a new one.
- **States:** Shown small, link selected (large, with rings).
- **Behaviour:** Drag a selected link anywhere, or by a ring, to bend it there. Drag a dot to move it, double-click it to remove it. Also in ContextMenu and TurningPointList.
- **Data:** Position in metres on the floor, in order from start to end.

### NamePlate

Names an object and shows its live counts. Code: `apps/studio`.

- **On screen:** Name with three numbers.
- **Contains:** Name, problem word (Full, Starved…), orders waiting, being worked on and leaving.
- **States:** Normal, selected (yellow), problem.
- **Behaviour:** Click selects, drag moves the object, double-click opens Property. A name that would cover another one is left out until there is room: what is selected comes first, then large objects. Pointing at an object shows its name.
- **Data:** Name, live counts.

### LinkTag

Shows the length of a link and, with a limit, how many orders are on it. Code: `apps/studio`.

- **On screen:** 7.4 m.
- **Contains:** Exit or input number where the order matters, distance, orders / limit.
- **States:** Normal, selected (yellow).
- **Behaviour:** Click selects the link. It moves along the line to stay clear of objects. Where names have no room, those of links go first.
- **Data:** Distance, limit, live count.

### ResizeHandles

Changes width and length on the floor. Code: `apps/studio`.

- **On screen:** Four corners of the selected object.
- **Contains:** One grip per corner.
- **States:** Hidden when nothing is selected or the object is locked.
- **Behaviour:** The opposite corner stays in place. Snaps to 0.5 m and stops at the smallest size that fits the places inside. Height is set in Details.
- **Data:** width, length.

### AddButton

Adds the next object, already linked. The fastest way to build a model. Code: `apps/studio`.

- **On screen:** Yellow +.
- **Contains:** A round button beside the OUT node of the selected object, and a short list.
- **States:** Shown for the selected object, and for one with no way out.
- **Behaviour:** Click opens the list (Service, Queue, Select, Sink). Drag to another object to link the two; drop on empty floor to choose what to add there.
- **Data:** Selected object.

### QuickAdd

Adds an object without leaving the floor. Code: `apps/studio`.

- **On screen:** Last used.
- **Contains:** Search, the three object types used last, a way to the full library.
- **States:** Last used, matching a search, nothing found.
- **Behaviour:** Double-click empty floor to open it. Type to search all types, Enter adds the first one. Opened from a link, it puts the object into that link.
- **Data:** Last three types (kept per person), all BlockSpecs.

### PathBar

Says which subsystem is open, and leads back out. Code: `apps/studio`.

- **On screen:** Model › Table 1, at the top left of the floor.
- **Contains:** The name of the model and of each open copy, and how many copies a change here changes.
- **States:** Hidden on the main floor. MessageBar moves below it.
- **Behaviour:** Click a name to go to that floor; U goes one out. The copy that was open is then selected.
- **Data:** The copies that were opened, from outside to inside.

### MessageBar

Says what stops the model from running, one problem at a time, or what to do next. Code: `apps/studio`.

- **On screen:** Strip at the top left of the floor.
- **Contains:** Text, a button that fixes it, a button that shows where.
- **States:** Problem (red), advice, instruction, hidden.
- **Behaviour:** Never blocks work. The first problem shows with a count of the rest. The full list is in OutputTab. It also says why a run paused at a limit, and offers to stop an engine that has not answered for 2 seconds.
- **Data:** Problems from the compiler, each with the ID of its object.

### ShownNote

Says so when the floor does not show everything. Code: `apps/studio`.

- **On screen:** Showing 20,000 of 64,000 moving orders. With a Storage: moving and stored orders.
- **Contains:** How many orders show, and why if the computer is slow. Zoom in to see all names.
- **States:** Hidden, fewer orders, fewer names, both.
- **Behaviour:** At the bottom left of the floor. It lets clicks through.
- **Data:** Counts from the engine, LimitsWindow, and how quickly this computer draws.

### ViewControls

Changes how the floor is seen. Code: `apps/studio`.

- **On screen:** 3D, Plan, Heatmap, turn, zoom, fit.
- **Contains:** 3D or Plan switch and Heatmap (top right); turn left, turn right, zoom out, zoom in, fit (bottom right).
- **States:** 3D; plan (no turn buttons).
- **Behaviour:** Switching keeps the selection and fits the model.
- **Data:** Camera. Saved with the layout, not with the model.

### RenameField

Renames an object or link where it stands. Code: `apps/studio`.

- **On screen:** New name.
- **Contains:** One text field over the name.
- **States:** Editing.
- **Behaviour:** F2 opens it. Enter or clicking elsewhere keeps the name, Escape drops it, empty changes nothing.
- **Data:** name.

### EmptyFloor

Helps someone who opens a new model. Code: `apps/studio`.

- **On screen:** First steps on an empty floor.
- **Contains:** A sentence on how to begin and buttons to start, one of them the first lesson.
- **States:** Shown only while the model has no objects.
- **Behaviour:** Disappears with the first object.
- **Data:** Number of objects.

### StickyNote

Shows the notes of an object or link on the floor. Code: `apps/studio`.

- **On screen:** Yellow note above an object.
- **Contains:** The text, at most three lines.
- **States:** Off (standard), on.
- **Behaviour:** Turned on in the Visualization section. Never changes results.
- **Data:** notes, show on floor.

## Lesson panel

Between the objects and the floor, only while a lesson is open.

### LessonPanel

Teaches by building: says what to do, checks it, and helps. Code: `apps/studio`; the lessons are data in `packages/learn`.

- **On screen:** The lesson's name, "Step 2 of 5", the step.
- **Contains:** Text, a question with an explanation for every answer, "Give me a hint", "Do it for me", Next.
- **States:** To do, hint shown, done with the reason why it works, last page with what was learned.
- **Behaviour:** Opens from Help, EmptyFloor or a link on the website. A yellow ring marks what the step is about. It checks the model and its results, not clicks, so any way of getting there counts. Closing keeps the place in the lesson. While ExperimentWindow is open, the lesson is inside it. The learner's own model is one Undo away.
- **Data:** Lesson, step, answer; kept in this browser.

## Details panel

The panel on the right. It is generated from the BlockSpec of the selected object, so a new object type needs no new screen.

### DetailsPanel

Shows and changes everything about the selected object or link. Code: `apps/studio`.

- **On screen:** Details, or the name of the selection.
- **Contains:** Header (name, type, duplicate, delete, collapse), LiveFacts, SettingsSections, LogicSection.
- **States:** Object, link, nothing selected (the model: its name, OrderTypes, OrderAttributes and FunctionList), collapsed strip.
- **Behaviour:** An edit takes effect at once and is one undo step. During a run, the same day is replayed with the new setting.
- **Data:** BlockSpec, settings of the selection, live values.

### OrderTypes

The kinds of orders in the model. Code: `apps/studio`.

- **On screen:** Types of orders, in Details while nothing is selected.
- **Contains:** For each type a name, a colour, a field for each attribute, a button for its states, and one that removes it; below them, Add a type.
- **States:** Empty (a sentence says what a type is for), with types.
- **Behaviour:** A value can vary like any other. Removing a type also takes it away from the objects that use it, in one undo step. The button for states opens StatesEditor.
- **Data:** Name, colour, a value for each attribute.

### OrderAttributes

What is known about each order. Code: `apps/studio`.

- **On screen:** Attributes, below OrderTypes.
- **Contains:** For each attribute a name, whether it is a number or a time, and a button that removes it; below them, Add an attribute.
- **States:** Empty (a sentence says what an attribute is), with attributes.
- **Behaviour:** Changing between number and time starts its values anew. Settings that follow from it change with it.
- **Data:** Name, number or time.

### FunctionList

Logic with a name that every object can use. Code: `apps/studio`.

- **On screen:** Functions, below OrderAttributes.
- **Contains:** For each function how to use it, such as `pack_time(lines)`, how many objects and functions do, and a button that removes it; below them, Add a function.
- **States:** Empty (a sentence says what a function is), with functions.
- **Behaviour:** A click opens it in LogicEditor. A function that something uses cannot be removed. A new one is in the model after Apply.
- **Data:** Name, inputs, notes, logic.

### LiveFacts

The numbers of the selection at this moment. Code: `apps/studio`.

- **On screen:** Busy, Wait in, Blocked…
- **Contains:** Two columns of name and value.
- **States:** Hidden when there is no run.
- **Behaviour:** Follows the clock.
- **Data:** Live values from sim-stats.

### SettingsSection

One group of settings that can be folded away. Code: `apps/studio`.

- **On screen:** Property, Incoming, Work, Outgoing, Nodes…
- **Contains:** Header with colour, name, summary and arrow; SettingRows.
- **States:** Open, closed (the summary shows the main values).
- **Behaviour:** A link whose object tells its links apart has an Exit or Entrance section with its number. Property comes first, then what the object does, then Nodes, Visualization and Advanced logic. Open or closed is remembered.
- **Data:** One group of a BlockSpec.

### TimesField

The times of a Schedule. Code: `apps/studio`.

- **On screen:** Details of a Schedule, Every day.
- **Contains:** For each time a line with the time of day, the number from then on, and a button that removes it; below them, Add a time.
- **States:** Normal, invalid (a sentence below says what to enter).
- **Behaviour:** Lines keep the order in which they were typed; a time earlier in the day may stand below. A new line is an hour after the last one, with the same number.
- **Data:** A list of times and numbers.

### CopySettings

What one copy of a subsystem sets for itself. Code: `apps/studio`.

- **On screen:** Details of a subsystem, Settings.
- **Contains:** Which subsystem it is, and a field for each setting that is shown. Inside a subsystem, a button beside each setting shows it on every copy, or hides it again.
- **States:** No settings shown (a sentence says how to choose some), standard value, changed.
- **Behaviour:** A value that equals the one inside is not kept, so the copy follows the inside. With nothing selected inside, Details lists the shown settings to rename or hide them. On the main floor it lists all subsystems; one without copies can be removed.
- **Data:** Shown settings of the subsystem, values of the copy.

### SettingRow

One setting. Code: `apps/studio`.

- **On screen:** Label and field.
- **Contains:** Label, field that fits the type (text with unit, choice, tick, colour, object picker), help on the label, message below.
- **States:** Standard value, changed (blue dot), wrong (red edge and a message that says what to enter), greyed.
- **Behaviour:** Accepts 5 min, 90 s, 1.5 m or 10%. A number without a unit is refused with an example. Empty means standard.
- **Data:** Name, type, unit, standard, limits, help text.

### FunctionField

A time or a number that can vary. The field holds the function that the simulation uses, and shows a picture of its values while it is in use. Code: `apps/studio`.

- **On screen:** Time each, Interarrival time, At a time.
- **Contains:** Label, field, and a tooltip right below the field: the picture with the average as a dotted line, the average, and the values below which half and 95% stay.
- **States:** At rest (long text ends in …), pointed at or in use (the tooltip is open), a plain time (no tooltip), a function, a longer formula (the average is an estimate), wrong (red edge and a message, no picture), values below 0 (a line says how many).
- **Behaviour:** As wide as any other field; while typing, the text moves along with the cursor. The tooltip never takes a click. Enter and Escape leave the field. Takes a time, a function such as lognormal(5 min, 2 min), or a formula with + - * / and math.max. The names are those of Edit logic. Choosing a variation writes the function here, and typing here changes the variation.
- **Data:** The text of the function, stored as typed. The picture and its numbers come from sim-stats.

### VariationField

The kind of variation, and one row for each value inside its function. Code: `apps/studio`.

- **On screen:** Variation.
- **Contains:** A button with a small picture and the name of the kind; a row for each value, such as Average and Spread.
- **States:** None (the button only), a kind, Formula (the button only, for a formula that is not one single kind), wrong value.
- **Behaviour:** Changing a row rewrites the function in the field above, and the other way round. Another kind keeps the average.
- **Data:** Read from the text of the function. Nothing is stored twice.

### VariationPicker

Shows every kind of variation as a picture, so nobody has to know its mathematical name. Code: `apps/studio`.

- **On screen:** The open list of kinds.
- **Contains:** A tile for each kind with its picture, an everyday name and the name used in statistics; a sentence on when to use it.
- **States:** For times: often used and special cases. For numbers of orders: None, Between two, By chance, Own values. From a table is grey until it is built.
- **Behaviour:** Pointing at a tile or moving to it with Tab explains it. A click chooses it and closes the list, as one undo step. Escape or a click elsewhere closes it.
- **Data:** The text of the function, which it reads and writes. The engine describes each kind and draws its curve.

### OwnValues

The list of values that can come up, and how often each does. Code: `apps/studio`.

- **On screen:** Own values.
- **Contains:** For each value a line with the value, its share, the percentage that this makes, and a button that removes it; Add a value; From CSV.
- **States:** Normal, empty, wrong value or share.
- **Behaviour:** Shares are compared with each other, so they need not add up to 100. From CSV takes one value on each line, with its share after it if there is one, and counts the same values together. A long list scrolls.
- **Data:** Read from values(...) in the function above, which holds each value and its share.

### FieldTip

Explains a setting without filling the panel with text. Code: `apps/studio`.

- **On screen:** Dark box beside a field.
- **Contains:** One or two sentences, and the standard value when it was changed.
- **States:** Shown while the label is pointed at or the field is in use.
- **Behaviour:** Appears to the left of the panel, so it never covers the fields.
- **Data:** Help text of the setting.

### NodeFields

Places the IN and OUT nodes by typing. Code: `apps/studio`.

- **On screen:** Nodes.
- **Contains:** Across and down for each node, in metres from the back left corner of the object.
- **States:** Standard (grey numbers), moved.
- **Behaviour:** Same values as dragging the dots. Empty puts the node back.
- **Data:** Node offsets.

### TurningPointList

Lists the turning points of a link, from start to end. Code: `apps/studio`.

- **On screen:** Turning points.
- **Contains:** x and y of each point, remove, Add a turning point.
- **States:** None, some, wrong number.
- **Behaviour:** Add puts a point in the middle of the longest part. Drag it on the floor from there.
- **Data:** Turning points of the link.

### VisualizationSection

Changes how something looks. Nothing here changes a result. Code: `apps/studio`.

- **On screen:** Visualization.
- **Contains:** Colour swatches and own colour, model picker (standard, supplied, own picture, own .glb), display limits per queue, show notes on floor.
- **States:** Standard, changed.
- **Behaviour:** Import keeps the file inside the model, so it works offline.
- **Data:** Kept in the layout, apart from the model settings.

### LogicSection

The way into LogicEditor. Code: `apps/studio`.

- **On screen:** Advanced logic.
- **Contains:** What is in use now (Standard, added steps, Script), Edit logic, and a way to TimingWindow if there is logic.
- **States:** Standard, changed.
- **Behaviour:** Opens the pop-up. Objects without orders, such as a Resource pool, do not have it.
- **Data:** Hooks of the object.

## Run and results

The bottom of the window: what happened, and when.

### BottomPanel

Holds the results, the output and the list of runs, above the timeline. Code: `apps/studio`.

- **On screen:** Results, Output, Runs.
- **Contains:** Three tabs, the controls of the open tab, collapse.
- **States:** Results, Output, Runs, collapsed. A red number on Output counts errors.
- **Behaviour:** Clicking a tab opens the panel. The floor gives up the space and refits.
- **Data:** None of its own.

### ResultsTab

Shows how the most recent run went. Code: `apps/studio`.

- **On screen:** Results.
- **Contains:** Chart of orders waiting, being worked on and leaving; the four totals, under the scenario name and the ID of the run.
- **States:** No run yet, running (the chart grows, no totals yet), finished.
- **Behaviour:** Follows the selection: nothing selected shows the whole model. One run only; earlier runs are in RunsTab.
- **Data:** KPIs and time series from sim-stats.

### OutputTab

Lists everything the engine did up to the current time. For finding out why. Code: `apps/studio`.

- **On screen:** Output.
- **Contains:** Time, kind, object, text. Filters for events, calculations, warnings and errors, Only selected, search. Logic has a filter of its own, for decisions and written lines.
- **States:** No run, lines, nothing matches, too fast to read.
- **Behaviour:** Newest at the bottom. During a run that is too fast to read it waits, and says so. Click a line to jump to that time and select the object. Problems found before the run come first.
- **Data:** Trace of the run, compiler problems, print from scripts.

### OutputPages

Leads to every line of a run, however long it was. Code: `apps/studio`.

- **On screen:** Lines 1 to 150 of 503,838. Oldest, Older, Newer, Newest.
- **States:** Number of lines during a run, one page, reading older lines with a percentage and Cancel.
- **Behaviour:** Above the lines of OutputTab. Older lines are computed again, which takes a moment in a long run. Oldest and Newer start at the top of the page, the others at the bottom. A new filter goes back to the newest.
- **Data:** The log of the engine, and a second run of the same model for what the engine has dropped.

### CsvButton

Saves the table of the open tab. Code: `apps/studio`.

- **On screen:** CSV.
- **States:** Ready, nothing to save yet.
- **Behaviour:** Saves what the filters let through, not only the lines on screen. For OutputTab that is every line of the run.
- **Data:** That of the tab, with times in seconds and shares from 0 to 1.

### OrderPanel

Follows one order, in the place of DetailsPanel. Code: `apps/studio`; the mark on the floor is in `packages/renderer`.

- **On screen:** Order 12, or Load 12.
- **Contains:** Type, state, rush, when it was created, its age, where it is, its attributes; Stop the run at its next event; Show in the output; What happened to it.
- **States:** In the model, inside a load, left, not there yet.
- **Behaviour:** Opens with a click on an order. Follows the clock, also backwards. A line leads to its moment. Selecting an object closes it.
- **Data:** `EngineHost.about`, and the lines of the output with its number.

### StopSection

Events at which the run stops by itself. Code: `apps/studio`.

- **On screen:** Stop the run when.
- **Contains:** A tick for each event that can happen at the object. StopList has all stops of the model, while nothing is selected.
- **States:** Off, on.
- **Behaviour:** The run pauses right after the event, a message says where and why, and the object is selected. Not saved with the model.
- **Data:** `EngineHost.stopAt`, `Frame.hit`.

### RunsTab

Lists every run, so an earlier one can be replayed. Code: `apps/studio`.

- **On screen:** Runs.
- **Contains:** One row per run, newest first: when it started (real date and time), ID, scenario, what changed since the run before, orders finished, average time, status. Rename and Replay act on the chosen row.
- **States:** No run yet, rows, renaming. A run joins the list when it finishes or stops. A row reads Finished, Stopped at a time, or Replaying.
- **Behaviour:** Click chooses a row; double-click or Rename changes the name of its scenario, in every run of it. Replay brings back the model and settings of that run and plays it from the start: same results, same ID, no new row. Undo returns to the model that was open.
- **Data:** Per run: ID (seven random hex digits), start time, a copy of the model with its settings and seed, results.

### TimelineBar

Runs the model and moves through time. Code: `apps/studio`.

- **On screen:** The bottom bar.
- **Contains:** RunControls, ClockField, RunPeriod and SpeedControl, in a bar of two rows.
- **States:** Ready, running, paused, stopped, finished, blocked (the model has a problem).
- **Behaviour:** Always visible, at the same place.
- **Data:** Simulation clock, start and stop time, speed.

### RunControls

Starts and ends a run. Code: `apps/studio`.

- **On screen:** A play button, Stop, Restart, Fast-forward, Step.
- **Contains:** A large play button with only a symbol. Beside it Stop above Restart, and Fast-forward above Step, each with a symbol and a word.
- **States:** The play button shows two bars while the model runs. Stop works only after a run has begun, Restart once there is a run.
- **Behaviour:** The play button plays at the chosen speed, holds the run and goes on; edits stay possible. The tooltip says which: Run, Pause or Continue. Stop ends the run where it is, and the next run begins at the start time. Restart does both at once: it gives up the run and plays a new one from the start time. Fast-forward computes to the stop time as fast as the computer can, without animation; the status bar says how long that took. Step goes to the next event. Space runs and pauses.
- **Data:** Run state.

### ClockField

Shows the date and time of the simulation to the millisecond, and jumps to a typed time. Code: `apps/studio`.

- **On screen:** 06/01/2026 17:20:00.000.
- **Contains:** One field, dd/mm/yyyy hh:mm:ss.mmm.
- **States:** Showing, typing, wrong (outside the run).
- **Behaviour:** Click, type 9:15, 9:15:30.250 or 06/01/2026 9:15 and press Enter. A time alone stays on the day that shows. 6/1 9:15 and Wed 9:15 work too. Escape drops it. The state at that time is computed exactly; it is not an animation frame.
- **Data:** Simulation clock (whole nanoseconds in the engine, milliseconds on screen) and the date of the first day.

### RunPeriod

Sets when the simulated period begins and ends, and moves within it. Code: `apps/studio`.

- **On screen:** The timeline, Start at, Stop at.
- **Contains:** A line with a yellow dot at the current time; beside it Start at above Stop at, each with its date and time. In a run of several days, the line has a mark at every midnight, day names below it and lighter weekends.
- **States:** One day, several days, long (a date each week), narrow (no names), pointed at (a tooltip with the day and time); a wrong time is refused with a message.
- **Behaviour:** Drag the slider to any time, also during a run. Clicking a date and time opens PeriodCalendar; typing works too: 09/01/2026 16:00, or 16:00 for the same day. A new start date moves the stop along. A stop time earlier than the start is on the next day. Changing either clears the run and is one undo step.
- **Data:** Start and stop time, number of days and first date, saved with the model because they change the results. A model without a date begins on Monday 05/01/2026.

### PeriodCalendar

Chooses the date and time at which the run starts or stops. Code: `apps/studio`.

- **On screen:** The calendar at Start at and Stop at.
- **Contains:** The month with an arrow to the one before and after; the days, from Monday; a field for the time; how long the run is.
- **States:** For the start or for the stop. The chosen day is yellow and the days of the run are darker. Days on which the run cannot stop are pale. A line says that nights count, until the model has a Schedule.
- **Behaviour:** Opens above the field that was clicked, and leaves both fields free to type in. A click on a day chooses it and leaves the calendar open. Each choice is one undo step and clears the run. Enter or a click elsewhere closes it; Escape drops what was typed.
- **Data:** As RunPeriod. 1 to 366 days.

### SpeedControl

Sets how fast a run plays. Code: `apps/studio`.

- **On screen:** Speed x1.
- **Contains:** Button with the speed; list of x0.1, x0.25, x0.5, x1, x1.5, x2, x5, x60, x600 and x3600; field for any other speed.
- **States:** Closed, open, wrong number.
- **Behaviour:** x1 is real time: one simulated second each second. x60 plays a minute each second, x3600 an hour, for runs of several days. Can be changed during a run and never changes the results.
- **Data:** Kept per person, not in the model.

### StatusBar

Says what is open, what is being run, and whether the model can run. Code: `apps/studio`.

- **On screen:** The line under the timeline.
- **Contains:** Left: model name; scenario name and run ID. Right: how long Fast-forward took, and the status with a symbol.
- **States:** Ready, Running, Paused, Stopped, Finished, No objects yet; or the number of errors and warnings, which comes first.
- **Behaviour:** Clicking the scenario opens RunsTab; clicking the status opens OutputTab, where the problems are listed. A changed model that has not run yet reads "not run yet" in place of an ID.
- **Data:** Model name, current run, problems from the compiler and errors from scripts.

## Menus and logic editor

What opens on top of the workspace.

### LimitsWindow

How much the studio takes on, and how far that can go. Code: `apps/studio`.

- **On screen:** Limits, from the View menu.
- **Contains:** One row for each limit: its name, what happens above it, the value now, the standard, and the hard cap. Back to standard.
- **States:** All standard, changed, a number that is too high or too low.
- **Behaviour:** A good number counts at once. A wrong one is explained below the name, and the old one stays. The values belong to the person, not the model, and never change a result.
- **Data:** Preferences in the browser. The numbers and reasons are in [`LIMITS.md`](../LIMITS.md).

### TimingWindow

How much of a run goes into the logic of each object. Code: `apps/studio`.

- **On screen:** Time of the logic, from the Run menu.
- **Contains:** The time of one run and the share of all logic; a row for each object and moment: how often, how long each time, share of the run. Measure again.
- **States:** Running, measured, no logic in the model, a model that cannot run.
- **Behaviour:** Runs the model apart from the run on the floor. A click on an object opens its logic.
- **Data:** `timeLogic` of the engine.

### AboutWindow

Says what the app is and under which licence it is shared. Code: `apps/studio`.

- **On screen:** About Jamlong.
- **Contains:** The moving J, name, where the name comes from, licence, website, source code, licences of the libraries.
- **States:** Open. The dot travels once, then rests.
- **Behaviour:** Opens from Help. Escape, Close or a click outside closes it.
- **Data:** App version, once there is one.

### ContextMenu

The commands that fit what was clicked. Code: `apps/studio`.

- **On screen:** Right-click menu.
- **Contains:** Items as in Menu. Three versions: object, link, floor.
- **States:** Object, link, floor.
- **Behaviour:** Selects what was clicked, stays inside the window. Object: rename, property, logic, link, reset nodes, copy, lock, turn off, delete. Link: line type, turning points, insert an object, reverse. Floor: add, paste, fit, labels.
- **Data:** Command list, selection.

### LogicEditor

Changes what an object does at certain moments, or what a function does, as a diagram or as a script. Code: `apps/studio`.

- **On screen:** Logic of Picking, or Function pack_time.
- **Contains:** Title, Process diagram or Lua script switch, ProcessDiagram or ScriptView, StepDetails, CheckList, Validate, Cancel, Apply.
- **States:** Diagram, script, checked (good or with problems).
- **Behaviour:** Nothing changes until Apply, which is one undo step. Apply is refused while there are errors. Switching converts one into the other; a script that has no diagram stays a script and says why.
- **Data:** Hooks: on create, arrive, start, finish, leave. For a function its name, inputs and notes, which are on the right while no step is selected.

### ProcessDiagram

The logic as a flowchart, from top to bottom. Code: `apps/studio`.

- **On screen:** Process diagram.
- **Contains:** Built-in steps (no colour), added steps (coloured by kind), decisions with a Yes and a No side, + between steps, order counts from the run or from Validate.
- **States:** Step normal, selected, wrong. A branch that an order just took lights up.
- **Behaviour:** Click + to choose a step for that place, click a step to change it. Steps that take time are only offered below "Order arrives".
- **Data:** Steps of each hook.

### StepDetails

The settings of the selected step. Code: `apps/studio`.

- **On screen:** Panel on the right of the diagram.
- **Contains:** Name of the step, when it runs, its fields, move up, move down, delete. In script view: the words that can be used.
- **States:** Nothing selected, a + (the list of steps), built-in step (explained, not editable), own step.
- **Behaviour:** Changes show in the diagram at once.
- **Data:** Settings of one step.

### ScriptView

The same logic as text. Code: `apps/studio`.

- **On screen:** Lua script.
- **Contains:** Line numbers, code field with completion, marks on lines with a problem.
- **States:** Good, with problems.
- **Behaviour:** One function per moment. The tools and limits of the language are in the UX and architecture documents.
- **Data:** Luau source of the object.

### CheckList

The outcome of Validate. Code: `apps/studio`.

- **On screen:** Lines above Validate.
- **Contains:** One line per problem with its place; a sentence when all is good; the three buttons.
- **States:** Not checked, trying, good, problems, refused (such as a switch that would drop comments).
- **Behaviour:** Click a line to go to the step or the line of code.
- **Data:** Compiler problems of this logic, plus a trial run.

### StatesEditor

What an order of one type can be in, such as fresh or spoiled, and when it goes from one to the next. Code: `apps/studio`. Built before a design in Claude Design.

- **On screen:** States of Fish.
- **Contains:** Title, Run or Pause, Fast-forward, the clock; the diagram with states, groups and arrows, each arrow with words that say when orders take it; on the right StateForm, ArrowForm, or the list of states; below, the problems, Add a state, Show all, Done.
- **States:** Empty (a sentence and Add the first state), drawn, wrong (an exclamation mark or a red arrow, and a line below), during a run (how many orders are in each state, how often each arrow was taken, a blue edge around the state of the followed order).
- **Behaviour:** Every change is in the model at once and is one undo step. Drag from the green dot of a state to another one for an arrow, or to an empty place for a new state with its arrow. A double click on an empty place adds a state. Dragging a state into a group or out of it changes where it belongs. Delete removes what is chosen. The window stays open when a run stops at a state.
- **Data:** States of an entity type, their places in the layout, live counts from the engine.

### StateForm

One state. Code: `apps/studio`.

- **On screen:** State, or Group of states.
- **Contains:** Name, colour, Inside, whether orders begin here, steps on Coming in and Leaving, its arrows, Stop the run when an order comes here, notes, Put a group around it, Delete state.
- **States:** First or not, in a group or not.
- **Behaviour:** Steps open in LogicEditor, which comes back here. Two states of a type cannot have the same name.
- **Data:** One state.

### ArrowForm

When orders go from one state to another. Code: `apps/studio`.

- **On screen:** Arrow.
- **Contains:** Leads to, When, then its time, times per hour, condition or message; Only if a condition is true; Go on where it was last, if it leads to a group; steps On the way; Move up and Move down; Delete arrow.
- **States:** One for each kind of When.
- **Behaviour:** The words on the arrow follow at once.
- **Data:** One arrow.

### ExperimentWindow

Compares variants of the model with the model as it is. Code: `apps/studio`.

- **On screen:** Experiment.
- **Contains:** ScenarioTable, ScenarioPictures, ScenarioDetails (or RangeForm, for the model as it is), ExperimentControls.
- **States:** No scenarios, not run, running, partly done, done, failed.
- **Behaviour:** Opens with E or from the Run menu. The floor never changes. Every change is one undo step, and Undo works in the window. Closing does not stop the runs. A change that makes runs useless ends them; the others are kept.
- **Data:** `experiments.json`, and the evaluation from `sim-experiments`.

### ScenarioTable

One row for each scenario, with what it changes and how it came out. Code: `apps/studio`.

- **On screen:** Scenario, the changed settings, a measure, Difference from as it is.
- **Contains:** Name; value of each changed setting (grey where it is as in the model); average ± interval; a bar on one scale for all rows; the difference with a verdict in words.
- **States:** Row normal, chosen, not run yet.
- **Behaviour:** The list in the heading chooses what to compare. A click chooses a scenario.
- **Data:** Scenarios and evaluation.

### ScenarioPictures

What an average hides, for the chosen scenario. Code: `apps/studio`.

- **On screen:** How the runs came out; Orders in the model over time.
- **Contains:** A histogram on the same scale for all scenarios; a line with the suggested warm-up (dashed) and the time that is left out (shaded), with a button to use the suggestion.
- **States:** Fewer than five runs, settles, does not settle.
- **Behaviour:** Pointing at a bar or at the line says its numbers below.
- **Data:** Evaluation.

### ExperimentTests

What people expect of the averages, and whether it holds. Code: `apps/studio`.

- **On screen:** Tests.
- **Contains:** One row for each test: result, scenario, what, from, to, average now, ×. Keep as a test, for the chosen scenario and measure. Below it, Save as CSV, Save every run as CSV and Save a report.
- **States:** No tests, not run, as expected, not as expected, wrong value.
- **Behaviour:** A new test takes the average with its interval, and at least 5% to each side. An empty end is open. Deleting a scenario deletes its tests.
- **Data:** `tests.json`, and the evaluation from `sim-experiments`.

### ScenarioDetails

Changes the chosen scenario. Code: `apps/studio`.

- **On screen:** Name, one part for each changed setting, Change a setting.
- **Contains:** The same field as in DetailsPanel for each setting, and its value in the model; Add one like this; Delete scenario.
- **States:** Normal, wrong value.
- **Behaviour:** Choose an object and then a setting to add it. Settings that other scenarios change have a button of their own. × leaves the setting as it is.
- **Data:** `BlockSpec` of the object.

### RangeForm

Makes a scenario for each step of a range. Code: `apps/studio`.

- **On screen:** Try a range.
- **Contains:** Object, setting, from, to, number of scenarios.
- **States:** Empty, ready, wrong number.
- **Behaviour:** Offers only settings that are a number. A time that varies keeps the way it varies.
- **Data:** `BlockSpec` of the object.

### ExperimentControls

Runs an experiment and shows how far it is. Code: `apps/studio`.

- **On screen:** Runs of each, Leave out first, Random seed, Run experiment.
- **Contains:** The three fields, a progress bar with words, Run experiment, Run the others or Cancel, and what is wrong if a scenario cannot run.
- **States:** Ready, running, partly done, done, cannot run.
- **Behaviour:** Runs that are done are kept after a cancel and when there are to be more.
- **Data:** Progress of the workers.
