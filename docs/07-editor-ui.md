# 7. Editor UI — `src/components/editor/`

## Component tree

```mermaid
flowchart TB
  EditorApp --> RFP[ReactFlowProvider]
  RFP --> Toolbar
  RFP --> SectionTabs
  RFP --> DetailBar
  RFP --> Body[canvas row]
  Body --> Sidebar["Sidebar (palette), or SequenceCode on a sequence tab"]
  Body --> Canvas["Canvas, or SequenceCanvas on a sequence tab"]
  Body --> Aside["aside: PropertiesPanel (SequencePanel on a sequence tab) + LegendPanel"]
  Canvas --> ContainerNode & BlockNode & TextNode
  Canvas --> PixelGuides
  Toolbar --> FileMenu & SaveStatus & ExportDialog & UnsavedChangesDialog
  Aside --> ColorPicker
  RFP --> ShortcutsHelp
```

Everything sits inside `ReactFlowProvider` because the Toolbar (exports: `getNodes`, `getNodesBounds`) and
Sidebar (adding at the canvas centre: `screenToFlowPosition`) need React Flow's API, not just the Canvas.

## `EditorApp.tsx` — the shell

Responsibilities, top to bottom:

1. **Redirect when nothing is open** (`router.replace("/diagrams")`, see [routing](03-routing.md#1-editor-with-no-open-diagram--diagrams)).
   Until then it renders a small "Go to the start page" link instead of an empty editor.
2. **Keyboard shortcuts** (a `window` keydown listener; list below).
3. **Autosave** (see [files](06-files-saving-and-unsaved-changes.md#autosave--in-editorapptsx)).
4. **`beforeunload` warning** while dirty. `event.preventDefault()` plus `returnValue = ""` is what browsers need to
   show their own "Leave site?" prompt (custom text isn't allowed any more). If the person leaves anyway,
   `pagehide` writes the recovery copy (when on) or marks the changes as lost for the start page to mention (see
   [files](06-files-saving-and-unsaved-changes.md#warnings-before-losing-work)).
5. **Layout:** toolbar, tabs, the L2 bar, then the row of palette / canvas / details. See [responsive layout](#responsive-layout).
6. **Collapsed panels** on wide screens, remembered in `localStorage["bb:panels"]` (`{ palette, properties }`).

### Keyboard shortcuts

| Keys | Action | Where handled |
| --- | --- | --- |
| Ctrl/⌘+S | Save (works even while typing in a field) | EditorApp |
| Ctrl/⌘+Shift+S | Save as | EditorApp |
| Ctrl/⌘+K | Command palette (`CommandPalette`); works in text fields and view mode, not in other dialogs | EditorApp |
| Ctrl/⌘+F | Find (`SearchDialog`); works in view mode too | EditorApp |
| B | Add a component (inside the selected container, or the selected component's container) | EditorApp |
| C | Add a container | EditorApp |
| Arrow keys / Shift+arrows | Nudge selection 1 px / 10 px (`nudgeNodes`); on a focused box Canvas's `onKeyDownCapture` does it instead of React Flow's 5 px move | EditorApp, Canvas |
| T | Add a text box (Enter on a selected one starts writing) | EditorApp |
| Alt + hover | With one box selected, measure the px distances to the hovered box (`PixelGuides`) | PixelGuides |
| Delete / Backspace | Delete selected nodes or connection; a container holding components asks first (`requestDelete`) | React Flow (`deleteKeyCode`) |
| Esc | Close a drawer (not while typing in a field or in a dialog); clear the selection; with nothing selected, leave an internal design | EditorApp |
| Ctrl/⌘+A | Select everything in the view | EditorApp |
| Ctrl/⌘+C / X / V | Copy / cut / paste (cut takes a container's components with it, as the copy does) | EditorApp |
| Ctrl/⌘+D | Duplicate | EditorApp |
| Ctrl/⌘+G | Group the selected components in a new container (`groupNodes`) | EditorApp |
| Ctrl/⌘+Shift+G | Ungroup: remove the selected containers, or the ones holding selected components, keeping the components (`ungroup` in `deletePrompt.ts`, which says when connections to a container went with it) | EditorApp |
| Ctrl/⌘+Z, Ctrl/⌘+Shift+Z or Ctrl/⌘+Y | Undo, redo | EditorApp |
| Ctrl/⌘+Shift+] / [ | Bring the selection to the front / send it to the back (`restackSelection`); read by `event.code`, since Shift changes the character | EditorApp |
| F2 | Rename the selected box (edit a text box), or type a selected line's caption (Visio's Edit text) | EditorApp |
| Ctrl+H | Find and replace (`SearchDialog`, `features/replace.ts`): Ctrl on every system, since ⌘+H hides the browser on a Mac; not in View | EditorApp |
| Ctrl/⌘+Shift+C / V | Copy a box's or line's style, then paste it onto every selected box and line (`copyStyle` / `pasteStyle`, `features/formatPainter.ts`) | EditorApp |
| Ctrl/⌘ + drag a box | Leaves a copy where it's dropped and the original where it was (`dragCopy`, one undo step with the drag; the clipboard is left alone) | Canvas |
| Shift during a drag | Keeps the move straight, along the axis it has gone further (`straightAxis`/`lockAxis` in Canvas, applied before and after snapping) | Canvas |
| Shift + resize | Keeps the proportions (React Flow's `keepAspectRatio`, fed by `shared/shiftKey.ts`); snapping to other boxes is off meanwhile | Canvas, nodes |
| Shift+Enter while renaming a component | A new line in its name (`whitespace-pre-line` on the box; Enter finishes; `tidyName` drops blank lines) | BlockNode, PropertiesPanel |
| Ctrl/⌘ + / −, Ctrl/⌘+0 | Zoom in, out, to 100% (instead of the browser zooming the page) | `ZoomKeys` in Canvas |
| Shift+1 / Shift+2 | Fit everything / fit the selection | `ZoomKeys` in Canvas |
| F5 | Present (see [presentation mode](#presentation-mode--sharedpresentationts-presentbartsx)); in a presentation, the arrow keys, Page Up/Down, Space and Enter move on (a step at a time when presenting flow by flow, F to switch), Home and End go to the first and last tab, and Esc or F5 stop | EditorApp |
| ? | Show/hide the shortcuts list | EditorApp |
| ←/→, Home/End on a focused tab | Move between tabs | SectionTabs |

**When shortcuts are ignored:** if the event was already handled (`defaultPrevented`), Alt is held, or focus is in
an `input`, `textarea`, `select`, `contenteditable`, or inside a `role="dialog"`, `alertdialog` or `menu`. Text fields
keep their native undo, copy/paste and select-all; dialogs and menus don't add containers behind themselves.

**Why buttons are *not* excluded:** clicking a button focuses it in Chrome and Firefox. Excluding buttons used to
mean Ctrl+Z did nothing right after clicking the Undo button, and arrow keys did nothing after clicking Align.

## `Toolbar.tsx`

Left to right: **back** (logo; guarded, then closes the diagram and goes to `/diagrams`), **diagram name** input
(max 80 characters, auto-sized; a blank name becomes "Untitled Diagram" on blur, since it is used for file names),
**SaveStatus**, **File** menu, then undo/redo, the shortcuts button (only with a fine pointer, i.e. a mouse), the
theme toggle (hidden on phones), **Save**, **Export**.

- **File menu:** New diagram, Open…, Save (shows ⌘S or Ctrl+S depending on the platform), Save as… /
  *Download a copy* (without the File System Access API), plus an explanation when the browser can't save in place.
  The menu closes when focus leaves it or on Escape.
- **Export** opens the [export dialog](10-export.md). The toolbar owns the export *process* because it needs
  React Flow's API and the theme.

## `SectionTabs.tsx` — tabs

A `role="tablist"`. Each tab is a button with `role="tab"`, `aria-selected`, and **roving tabindex** (only the open
tab is in the Tab order; arrows move between tabs and open them). The open tab shows Rename (also on
double-click), Duplicate and Delete (only with more than one tab; asks "Delete?" first, cancelled by moving away).
Rename commits on Enter or blur; **Escape cancels**, using a ref so the blur some browsers fire as the field closes
doesn't save what was typed. "Add tab" is at the end.

Clicking the open tab again leaves an internal design (it calls `setActiveSection`, which clears `activeDetailId`).

### Compare tabs — `CompareDialog.tsx`

With two or more tabs, **Compare tabs** at the right of the tab bar opens a dialog (portalled to `<body>`, since a
dialog doesn't belong inside a `tablist`). It works in view mode too: comparing changes nothing.

- **From / To** default to the tab before the open one and the open one (or, on the first tab, the first and
  the second), because tabs usually run from "current" to "target". A swap button reverses them.
- The list comes from `compareSections` in `src/lib/diagram/features/compare.ts` (pure, tested in
  `tests/lib/diagram/features/compare.test.ts`): **added**, **removed** and **changed** components and containers, then
  connections, with each changed field as "before → after".
- **Matched by name, not id** (trimmed, case-insensitive). Duplicating a tab gives everything fresh ids, and to an
  architect "Billing" on both tabs is the same system. Connections match by their two ends and what flows; a
  connection between the same ends with a different label is a change, not a removal and an addition. Two-way
  and arrowless connections match whichever end they were drawn from.
- **Position and size are ignored**: moving a box isn't an architecture change. A component's category,
  container, icon, technology, owner, description, notes and internal design (compared by content, not ids) are.
- Picking an item opens its tab (the "from" tab for removed items) with it selected and zooms to it (`goTo` in
  `canvasFocus.ts`), and closes the dialog.
- **Show on canvas** stores the pair in `useCompareView` (`compareView.ts`): screen state, not part of the diagram,
  so it isn't saved, undone or counted as a change, and it carries the diagram's id so opening another diagram
  drops it. `changeMarksForView` (in `compare.ts`) gives the view on screen its marks: added and changed items on
  the "to" tab, removed ones on the "from" tab (where they still are), nothing in internal designs. Nodes get a
  `bb-change-*` class (outline and tag drawn in `globals.css` with literal colours, so exports include them);
  connections are drawn in the change's colour. `CompareBar.tsx` explains the colours, switches between the two
  tabs and stops it. Exports taken meanwhile add the marks' legend lines (see [export](10-export.md)).
- **Download change list (CSV)** writes `comparisonRows`: one row per added or removed item, one per changed field,
  through the same `toCsv` as the other exports (formula-injection safe).

### Find — `SearchDialog.tsx`

Ctrl/⌘+F or the magnifier in the toolbar. `searchDiagram` (`src/lib/diagram/features/search.ts`, tested) looks through every
tab and internal design: names starting with the query first, then names containing it, then technology, owner,
category, icon, description, notes, and connections by what flows, protocol and description, each saying which field
matched. Sequence tabs are searched too: participants by name, messages by what's sent and protocol, notes by their
text. Several words find what has every word somewhere, in any order ("orders kafka"); case and accents don't matter.
Matched words are highlighted, and past 50 results the list says to add a word. A combobox with a listbox: arrows
move, Enter or a click calls `goTo`, which opens the tab and internal design, selects the item and asks the canvas to
zoom to it.

**Speed:** the first search of a diagram builds an index of its normalised text (`prepareSearch`, run as the dialog
opens), kept in a `WeakMap` keyed by the diagram object; every edit makes a new object, so the index is never stale.
Each keystroke then only compares strings (about 1.6 ms at 2,000 components a tab), and the list follows the typing
through `useDeferredValue`.

**Zooming after a view change:** going to another view remounts the canvas, so `goTo` leaves a request in
`useCanvasFocus`. The canvas waits until those nodes are measured (and a frame more, after its own fit-to-everything),
then calls `fitView` on them and clears the request.

## `DetailBar.tsx` — the L2 bar

Only rendered inside an internal design: "← Back to *tab* / *component* · L2 · Internal design". Back (or Esc with
nothing selected) calls `closeDetail()`.

## `Canvas.tsx` — React Flow

The canvas is a **controlled** React Flow: `nodes` and `edges` come from the store via `toFlowNodes`/`toFlowEdges`,
and every change React Flow reports is turned into a store action.

| Prop / handler | What and why |
| --- | --- |
| `key={section.id}` | Remounts React Flow when the view changes (tab or internal design), so each view gets its own viewport and `fitView`. |
| `onNodesChange` | Selection changes update the store selection. Moves, resizes, adds and removes update nodes, with an undo key from `historyOptionsFor` (moves and resizes are coalesced; pure measurements are ignored, so React Flow measuring nodes doesn't create undo steps). When a component inside a container is resized past its edge, the container grows. |
| `onNodeDragStop` | `dropIntoContainers(nodes, dragged)`: decides which container each dragged component is now in (into, out of, or across), with the same undo key as the drag. See [layout](08-layout-and-containers.md#drag-and-drop-re-parenting--dropintocontainers). |
| `onConnect` | `addConnection` with the handles' sides. |
| `isValidConnection` | Rejects connecting a component to itself while dragging. |
| `connectionMode={Loose}` | Every handle can start and end a connection, so there are 4 handles per component instead of 8. |
| `onEdgesChange` | Delete key → `deleteConnections`; clicking a connection → `setSelectedEdge`. |
| `onBeforeDelete` | When nodes are deleted, React Flow also reports their connections as deleted. The store already removes those, so they're filtered out here to keep it **one** undo step. Goes through `requestDelete` (`deletePrompt.ts`): when a container that holds components is among the nodes, `DeleteContainerDialog` asks **Keep components** (the default) or **Delete everything** first. Nodes and selected connections are deleted in one undo step (`deleteNodes` with `edgeIds`). A box selection or Select all picks up a container's components with it, so deleting them silently was easy to do by accident. |
| `onPaneClick` | Clears the selection. |
| `onNodeContextMenu`, `onSelectionContextMenu`, `onPaneContextMenu` | Open `CanvasMenu` (below). Right-clicking a box that isn't selected selects it alone; on a selected one the selection stays. From the keyboard (context-menu key, Shift+F10) the menu opens by the box. Not in view mode. |
| `elevateNodesOnSelect={false}` | A selected box keeps its place in front or behind, as in Visio. React Flow's default lifts a selected box above everything, which made Send to back look like it did nothing until the selection was cleared. |
| `multiSelectionKeyCode={["Shift", "Meta", "Control"]}` | Shift-click adds a box to the selection or takes it out, as it does a line, besides React Flow's Cmd (Mac) / Ctrl. React Flow's default left Shift out, though the details panel told people to Shift-click. Shift-dragging on the empty canvas still draws a selection box (`selectionKeyCode`). |
| `ZoomBar` instead of `<Controls />` | −, the zoom as a percentage (a menu of 50–200%, Fit everything, Fit selection), +, fit. React Flow's controls didn't show the zoom. |
| `onDragOver` / `onDrop` | Palette drag-and-drop: drops a container centred on the cursor, or a component into the top-most container under the cursor (`findContainerAtPoint`), kept clear of its header. |
| No grid snap | Drags move to whole pixels and snap to other boxes' edges and middles within 6 screen px (`snapDrag` + `guides.ts`), drawing pink alignment guides, orange px gaps and an x/y readout; Alt moves freely. Resizes snap the same way (`snapResizeChanges` + `snapResize`) and show W × H. |
| `minZoom 0.2`, `maxZoom 2`, `fitView` | Sensible zoom range; open fitted to content. |
| `selectionMode={Partial}` | Box selection includes nodes it only partly covers (easier on dense diagrams). |
| `colorMode` | Follows the app theme once mounted (avoids a hydration flash). |
| `<MiniMap>` | Only at ≥768px wide (`useIsWide` via `matchMedia`): on a phone it would cover the canvas. |

### Shift, selection boxes and the canvas

React Flow's `selectionKeyCode` (Shift) starts a selection box from a press *anywhere*, boxes and handles included,
so a Shift-first drag or resize never reached them. Instead, while Shift is held (`useShiftHeld`), the canvas uses
`selectionOnDrag` without `panOnDrag`: dragging the empty canvas draws a selection box (as before), and presses on boxes
and handles work, so Shift can keep a drag straight or a resize in proportion. A selection box also selects the lines
between the boxes in it; `handleEdgesChange` ignores those while the box is drawn, since picking a line clears the
selected boxes (box-selecting connected components used to leave nothing selected). The click that ends a resize is
stopped before React Flow sees it, so Shift held through a resize doesn't Shift-click the box out of the selection.
At drop, positions are read from the diagram, not React Flow's own drag positions, which leave out snapping and the
straight line.

### Right-click menus — `CanvasMenu.tsx`, `EdgeMenu.tsx`, `shared/ContextMenu.tsx`

As in Visio, right-clicking is the quickest way to what you do to a shape, and every item shows its shortcut so the
menu teaches them. All three menus share `ContextMenu` (kept inside the window, focus on the first item, ↑ ↓ Home End,
Esc gives focus back, closed by pressing elsewhere, the wheel, resizing or leaving the window).

- **A box or the selection:** Open internal design (a component on a tab), Rename / Edit text (one box; F2), Details
  (shows the details panel), Cut, Copy, Paste here, Duplicate, Copy style, Paste style, Bring to front, Send to back,
  Rotate right / left (components: `rotateNodes`), Group in container,
  Ungroup, Fit to contents and Tidy layout (a container), Zoom to this, Delete (through `requestDelete`, so a container's
  components are asked about).
- **The empty canvas:** Paste here, Add component / container / text / line / legend box here (centred on the
  pointer; a line starts there), Select all, Fit everything.
- **Paste here** is `paste(at)`: the top-left of what was copied goes at the point, and boxes not copied with their
  container are dropped into whatever container is under them (`dropIntoContainers`), in one undo step.
- **Front and back** (`restackNodes` in `layout.ts`, tested): *front* sets `zIndex` above every box on the canvas, so a
  component in a container also comes in front of other containers' contents; *back* puts boxes behind the others
  beside them (same container, or the canvas): a box can't go behind its own container, since React Flow always draws
  children above their parent. Nothing changing makes no undo step.

### Pixel precision — `guides.ts` and `PixelGuides.tsx`

- **Whole pixels:** every drag, nudge, resize, drop and X/Y/W/H entry is rounded, so positions stay comparable.
- **Snapping while dragging** (`snapDrag` in `Canvas.tsx`): the dragged boxes (together, by their bounding box) snap
  so an edge or middle meets another box's edge or middle within 6 screen pixels (`snapToBoxes`). Children of a
  dragged container are left out. Alt held: no snapping, but the guides still show exact matches.
- **Snapping while resizing** (`snapResizeChanges` in `Canvas.tsx`, `snapResize` in `guides.ts`): the edges the
  handle moves (worked out against where the box started) snap within 6 screen pixels to another box's edge or
  middle, **or to the same width or height as another box**. Pink markers then show the size on the resized box and
  on up to three of the nearest boxes that match it; guides and px gaps show as for a drag. Snaps never go below the
  minimum size, a container is never snapped smaller than its contents, and when a container's left or top edge
  snaps, its children are shifted back so they stay put. The node's own containers and contents aren't snap targets.
  Alt held: no snapping. User testing found resizing gave no sense of size relative to other blocks.
- **What's drawn** (`PixelGuides`, in a `ViewportPortal` so it's in canvas coordinates, with line widths divided by
  the zoom): pink lines through every edge or middle shared to the pixel (`alignmentLines`), orange measures with the
  gap in px to the nearest box on each side that faces it (`nearestGaps`), and a readout under the box: `x · y`
  while moving, `W × H` while resizing. Guide state is a small zustand store (`useGuides`), not the diagram.
- **Alt + hover:** with one box selected, pointing at another shows the space between them, or each edge's inset when
  one is inside the other (`distancesBetween`).
- **Arrow keys** move 1 px (Shift: 10). React Flow moves a focused node 5 px by itself, so the canvas's
  `onKeyDownCapture` stops that and nudges instead (stopping a React event also stops it reaching the window, so the
  editor's own handler wouldn't run).

**Empty state:** an empty view shows a card with **Container** and **Component** buttons (adding at the centre of
what's on screen), a hint about C/B/? on devices with a mouse, and, inside an internal design, "What is *X* made of?".

### Lock, layers, grid, rulers and guides

- **Lock** (details panel, or the box menu's Lock / Unlock): a locked shape shows a lock badge on hover, has no
  resize handles, and can't be dragged, nudged, resized, rotated, tidied or deleted; pressing Delete says so. A
  shape on a locked layer is locked the same way. `isLocked` / `lockedIds` in `features/layers.ts`.
- **Layers** are the diagram's, for every tab. Hiding one hides its shapes and the lines to them on the canvas and
  in pictures; they can't be selected or snapped to while hidden.
- **Grid** (Dots, Lines or Off, 8–48 px) and **Snap to grid**: a moved or dropped box's top-left goes to the grid
  where no box or guide is close enough. Alt moves freely. Kept per device (`shared/canvasPrefs.ts`).
- **Rulers** (`canvas/Rulers.tsx`) along the top and left, in canvas pixels. Drag from the top ruler for a
  horizontal guide, from the left one for a vertical guide. A guide can be dragged, and is removed by dropping it
  on its ruler or double-clicking it. Boxes snap to a guide before a farther box. Guides are saved with the tab.
- **Tidy**: the canvas menu's Tidy left to right / top to bottom lays out the whole tab; with several boxes
  selected, the box menu and the details panel tidy only those, keeping them where they were.
- A tapped palette item goes to the middle of the view, or the nearest free spot (`freeSpot` in `guides.ts`).

### Command palette — `dialogs/CommandPalette.tsx`, `shared/commands.ts`

**Ctrl/⌘+K** anywhere in the editor but another dialog (a text field too). Type part of a command, its group or a
word it's known by ("download" finds Export), or the start of each word ("tid lef"), or initials ("tlr"); a tab's or
component's name goes to it (Find's search, `searchDiagram`). ↑ ↓ move (wrapping), Enter runs, Esc closes. With
nothing typed, commands are grouped (File, Edit, Insert, Arrange, View, Present, Help). In view mode and while
presenting, commands that change the diagram aren't offered.

Commands come from the parts of the editor that own them, registered while they're on screen
(`useRegisterCommands(source, commands)`): the toolbar (file, export, import, history, theme), the tab bar (Check,
Compare), the palette (add each shape), the zoom bar (zoom, fit), the shell (find, replace, present, shortcuts,
panels). The palette adds the store's own (undo, tidy, thorough layout, number in flow order, grid, rulers,
technology, and for a selection: duplicate, delete, lock, group, tidy it, show it on another tab). So a command runs
the button's own code, and isn't offered when its button isn't there.

### One component, many views — `features/linkedViews.ts`

A component's **Show on another tab** (details panel, also for several, and in the command palette) puts a linked
copy on another architecture tab, beside what's there, with the connections between the copied components. From an
internal design, the same tab counts as another view. A copy the tab already shows isn't added twice. Linked copies
share their name, category, icon and details everywhere (`ref`, see [data model](04-data-model-and-file-format.md));
each keeps its own place, size, look, layer and lock. A purple badge with a link and the number of views marks them
(left out of pictures), and the details panel lists the other views (click to go) with **Unlink this copy**.

### Architecture rules — `features/rules.ts`, `dialogs/RulesSection.tsx`

Under **Check before you share**, **Your rules**: add a rule by kind (Mustn't connect, Must have a detail, Allowed
protocols, At most N connections), say which components it's about (any, a category, a container by name at any
depth, a layer, or technology words), and optionally give it a name. Each shows "Broken in N places" or "Kept
everywhere"; breaks are listed by rule at the top of Check, and click through to the line or component. Rules count
towards the Check badge, which turns amber while one is broken. A two-way or arrowless connection counts both ways
for Mustn't connect. A connection with no protocol is Check's own hint, not an Allowed protocols break.

### Thorough layout — `layout/elkLayout.ts`, `shared/thoroughLayout.ts`

The Diagram panel's **Thorough layout**, the canvas menu and the command palette (left to right or top to bottom)
lay the whole view out with ELK's layered algorithm: every box at once, across containers, keeping the order people
had where the flow doesn't decide; dashed connections don't decide the order. Components keep their sizes;
containers wrap their contents; connections are re-attached facing each other. ELK (`elkjs`, about 1.4 MB) loads the
first time it's used. It runs asynchronously; if the view changes meanwhile nothing moves and a message says so. One
undo step; locked shapes stay put. Tidy stays the quick, predictable choice.

### Fields, CSV and alt text

- **Fields** are the diagram's own details (Cost, Version, SLA…): add one on a component or a selection, then
  rename or remove it in the Diagram panel. They're searched by Find and added as columns to the component CSV
  and the solution document.
- **Fill from CSV…** reads a spreadsheet (comma or semicolon) with a Name column (or Component, Label, Title), and
  optional Section and Part of columns to tell repeated names apart. Technology, Owner, Description, Notes, Link and
  Alt text columns fill those details; any other column becomes a field. Empty cells change nothing. A toast says
  how many were filled and which names matched nothing. The Download CSV file comes back in unchanged.
- **Alt text** for a shape is read by screen readers on the canvas and listed in the solution document; for a tab
  it goes into the SVG (`<title>`/`<desc>`), PDF (subject), web page and document exports. Write it for me drafts it
  from the tab's or shape's contents and connections (`features/altText.ts`).

### `flowAdapter.ts`

- `toFlowNodes` lists **containers first**: React Flow requires parents before their children.
- Components inside containers have **no `extent: "parent"`**: React Flow would otherwise clamp them inside their
  container while dragging, and they could never be dragged out. Re-parenting happens on drop instead.
- `fromFlowNodes` converts back (React Flow's `width`/`height` or measured size → `size`).
- `toFlowNodes` adds a `bb-change-*` class to nodes marked by a comparison shown on the canvas.
- `toFlowEdges` uses the custom `connection` line (`edges/ConnectionEdge.tsx`, with `shape` and `bend` in `data`), a wide (24 px) invisible hit area, the caption "What flows · Protocol",
  arrowheads by `direction`, dashes by `style`, and **explicit colours instead of React Flow's CSS variables**,
  because image export renders the DOM outside the canvas, where those variables are undefined.
- `historyKey(kind, ids)`: see [undo](05-diagram-store-and-undo.md#committing-changes-and-undo).

## Flowcharts

Flowcharts are drawn in the app's own look, like every architecture tab; draw.io is the inspiration for how they're
**edited**, not for how they look.

- **Quick add**, as in Visio (AutoConnect) and draw.io: on **every tab**, a hovered or selected component shows a
  blue arrow off each side (`QuickAdd` in `BlockNode.tsx`). Clicking one adds the same kind of shape that way, 60 px
  below or 80 px beside it, stepping past anything in the way, connected from that side (`addConnectedBlock`), as one
  undo step. **Dragging** an arrow (more than 6 px) draws a dashed line to the pointer: let go over another component
  to connect the two (`addConnection`), or over empty canvas or a container to add the new component centred there,
  inside the innermost container under it (`containerAt`). The new connection follows its components (`autoSides`).
  On a **flowchart tab** (one with at least one flowchart shape on it: `isFlowchart` in `shapes.ts`; `useIsFlowchart`
  in `flowchartView.ts` reads it for the view on screen), Shift-click adds a decision, ways out of a decision are
  labelled "Yes", then "No", a pill after a pill is called "End", and new shapes are named "Step"; elsewhere they're
  "New Block".

### Flowchart shapes

The left panel's **Flowchart** section is draw.io's Flowchart palette: process, decision, start/end (pill), data
(parallelogram), document, database (cylinder) and subprocess (`shapes.ts`: each shape's meaning, usual size and
outline as an SVG path). Drag one in or click it. It comes in at its usual size, coloured by the legend category named
for it ("Decision", "Start / end"…), else the one for steps, else the first. **Shape** in the details panel switches
any component between them. Mermaid code exports draw them as Mermaid's nearest shapes.

### Basic shapes, rotation, text and outline

**Basic shapes** under it are Visio's: ellipse, triangle, hexagon, star, block arrow, callout, cloud and note
(`BASIC_SHAPES`), drawn the same way, so they take colours, names, icons and connections like any component. They're
for pictures (a cloud for the internet), so they don't make a tab a flowchart (no quick-add decision). **Rotate** in
the details panel or the right-click menu turns components a quarter about their middles (`rotateNodes`): the box
swaps width and height and a drawn shape turns inside it, with its name upright, so a block arrow can point any way.
The panel's **Text** (colour, size, bold, italic) and **Outline** (colour, solid or dashed) set a component's look
(`updateBlockStyle`, one undo step for many components); the format painter carries them. Rotation has no shortcut:
Visio's Ctrl+L and Ctrl+R are the browser's address bar and reload.

**Moving a component's name** (Visio's text block): a selected component has a yellow handle by its name
(`LabelHandle` in `BlockNode.tsx`). Dragging it moves the name anywhere in the shape or out beside it; dragging the
name itself still moves the component. It settles on a place when within 6 px (Alt: no snapping), and double-clicking
the handle puts it back in the middle. **Text position** in the panel picks one of the 13 places on a small map of the
shape, for keyboard use and for several components at once. A name outside takes the canvas's text colour, not the
fill's; the quick-add arrow on that side is left out, as it would cover the name. Locked components have no handle.
Picture exports grow to fit names outside (`boundsWithLabels`), and Visio files keep the place both ways.

### Line ends — `lineEnds.ts`

A line's **Line ends** (panel) pick the mark at each end from Visio's set: arrows (filled, open, a circle), UML's
hollow triangle and diamonds, and the crow's foot marks for data models (one, only one, zero or one, many, one or
many, zero or many). Filled and open arrows stay React Flow's markers, so existing lines look as they did; the rest
are SVG markers of the line's own (`LineEndMarkers` in `ConnectionEdge.tsx`), in its colour, with hollow marks filled
with the canvas colour. Choosing **Arrows** (one way, both, none) or **Arrowheads** puts both ends back to plain
arrows. draw.io's arrows, ER ends and diamonds come in as these marks.

### Gluing an end to a point on a side

Drop a dragged (or newly drawn) line end within 8 screen px of a box's edge, away from its middle dot, and it joins
exactly there (Visio's glue to shape geometry), settling on an eighth of the side only within 5 px of one so lines
can be lined up without the end jumping (`findGlue` in `layout/glue.ts` → `sourceAt` / `targetAt`). The point stays the same
fraction of the side as the box moves or resizes; such a line no longer follows the facing sides round. Dropped on
the middle dot, or on the box itself, it goes back to the middle.

### Free lines — `nodes/FreeLineNode.tsx`, `freeLine.ts`

**Line** in the palette (also on the canvas menu) adds a line joined to nothing, for pointing at things, dividers and
callouts: a text box with `line` set, drawn corner to corner across its box. Selected, a blue dot at each end drags
that end anywhere (`placeFreeLine`, one undo step per drag; Shift keeps it level, upright or at 45°). Drag the line to
move it; double-click (or F2) to write a caption on it. Only the line takes clicks (`.bb-free-line`): the rest of a
slanting line's box lets clicks through to what's under it. Its panel has the caption, line ends, solid or dashed,
colour and thickness.

## `SequenceCanvas.tsx` — sequence tabs

Shown instead of `Canvas` when the open tab has `kind: "sequence"`. An SVG at 1:1, laid out by `layoutSequence`:
drawn in Mermaid's own look (its default theme, or its dark theme): lavender participant boxes (or a stick figure for
an actor) across the top and repeated at the bottom, solid lifelines, then one row per step; numbers sit in a dot
where each arrow starts, notes are yellow. A participant with a legend colour is filled with it.

- **Frames** (`loop`, `alt`/`else`, `opt`, `par`/`and`, `critical`/`option`, `break`) are boxes round their steps
  with Mermaid's name tab and the condition in brackets; each further part starts at a dashed line. A frame spans
  the participants its steps touch; nested frames sit inside. Tabs and conditions are drawn over arrows and bars.
- **Activation bars** (Mermaid's `+`/`-`) are narrow bars on a lifeline; a bar inside a bar sits half a bar to the
  right, and arrows start and end at a bar's edge. A bar never ended runs to the bottom.
- **Toolbar** above the sheet: **Participant**, **Actor** (after the selected one), **Message** (from the selected
  participant, or on from the selected message, to the next participant), **Note**, **Frame** (a menu with what each
  kind is for: wraps the selected message or note, or adds an empty frame after the selection), **Number**, and zoom
  (50–200%; the zoom is on wrappers, so exports still picture the sheet at 1:1). Whatever is added is selected and its
  name field opens on the sheet.
- **Adding a message by dragging:** press on a lifeline and drag to another (or back onto the same one for a call to
  itself); a dashed preview follows the pointer. It goes in between the rows around where you pressed (inside a frame
  if you let go inside one) and opens its label for typing.
- **Editing in place:** double-click (or F2 on) a participant, message, note, frame tab or divider to write its name,
  caption ("Place order (REST)" sets the protocol too), text or condition in a field over it. Enter keeps it
  (Ctrl/⌘+Enter in a note), Esc doesn't. A participant linked to a component is renamed on the component.
- **Selecting:** click a participant, message, note, frame tab or divider (selection is `sequenceSelection.ts`,
  separate from the canvas selection); its line in the code is highlighted. ←/→ move a selected participant, ↑/↓ a
  selected step (a frame's start can't pass its end); Delete removes it (a participant with its messages; a frame
  with its dividers and end, keeping what was inside); Esc clears.
- **Colours are SVG attributes**, chosen from the theme, not Tailwind classes: the picture export copies
  `.bb-sequence-sheet`, and classes on SVG elements don't survive the copy.
- The left panel is the Mermaid code (below) instead of the palette. The right panel is the details panel
  (`SequencePanel.tsx`: a participant, message with its activation marks, note, frame or divider) and the legend, as
  on architecture tabs, for people who'd rather not write Mermaid; View hides it. Box shortcuts (B, C, paste,
  duplicate) do nothing on a sequence tab.
- "Sequence" beside "Add tab" adds one; sequence tabs have a small icon and aren't offered in Compare tabs.
- The sheet is an SVG with `role="group"` (not `img`: it holds controls), and a note's lines are `tspan`s of one
  `text`, so it's read, and named, as one sentence.

### Mermaid code — `SequenceCode.tsx`

On a sequence tab the left panel (where the palette is on architecture tabs) is the tab as Mermaid
`sequenceDiagram` code. It collapses and expands like the palette, and its right edge drags to resize it (arrow keys
on the focused edge too; double-click resets; the width is remembered in `localStorage["bb:sequence-code-width"]`); on narrow screens **Code** opens it as a drawer,
in view mode too. *Write Mermaid code* on an empty tab shows it and puts the cursor in it.

- **Live, like Mermaid's editor:** 300 ms after typing pauses the sheet redraws from the code (Ctrl/⌘+Enter does it at
  once); a burst of typing is one undo step (coalesce key `code:<tab>`). Code that can't be read (not a sequence
  diagram, over the line limit) leaves the sheet as it was, says why, and offers *Back to what the sheet shows*.
  Leaving the field puts the code back to following the sheet, except that **lines it couldn't read stay** (red,
  wavy, their number in red) until fixed; if the sheet changes meanwhile, the code follows it and those lines are
  kept at the end, so typing later can't undo the sheet's changes. Tab indents two spaces.
- **Highlighted** as Mermaid's editor does (`tokenizeMermaidLine` in `importMermaid.ts`, the same patterns the reader
  uses): keywords, participant names, arrows with their `+`/`-`, the protocol, comments, and unreadable lines. The
  colours are a `pre` under a see-through field. The cursor's line selects what's written there on the sheet
  (`mermaidIdAtLine`), and the sheet's selection highlights its line.
- **What the code says** (`exportMermaid.ts`): `actor`/`participant` with an `as` alias when the name isn't a
  Mermaid id; `->>` call, `-)` async, `-->>` reply; the protocol in brackets after the text ("Place order (REST)");
  `Note over A,B:` with `<br>` for line breaks; frames indented with their `else`/`and`/`option` and `end`; `+`/`-`
  after the arrow for activations (a message with both writes a `deactivate` line after it); `autonumber` when
  messages are numbered; `;` and `#` written as `#59;`/`#35;`. Reading it back gives the same sequence (tested).
  Reading also takes `activate X`/`deactivate X` lines (as marks on the message before), closes a frame with no
  `end`, and leaves out `rect`/`box` colour boxes, keeping what's inside.
- **What Mermaid can't say is kept:** a participant whose name is unchanged keeps its id, colour, description and
  link to a component (`applySequenceCode`). A renamed one is a new participant, so a linked one loses its link.
- What was skipped or fixed (unreadable lines, an unclosed frame, undeclared names) is listed under the code.
- **Names:** writing a participant's display name ("Web Shop" for `participant WebShop as Web Shop`) means that
  participant, not a new one. In code that declares its participants, one that's only mentioned (usually a typo) is
  still added, as Mermaid does, and named under the code.
- **Line numbers** in a gutter beside the code. Adding a participant or message on the sheet, or double-clicking
  one, puts the cursor at the end of its line (`mermaidLineOf`), so a new message can be named straight away.
- **Mermaid cheat sheet** under the code: the lines a sequence needs, open at first on a tab with no steps yet.
- **Copy**, and **.mmd** downloads the code with the tab's name as `title` (the import reads it back).
- In view mode the code is read-only.

## Import — `ImportDialog.tsx`

From **Import from Visio, draw.io or Mermaid** on the start page (opens a new diagram; dropping a `.vsdx`, `.vsdm`,
`.vstx`, `.drawio`, `.xml`, `.mmd`, `.md`, `.tf` or `.csv` file there does the same) or **File › Import Visio, draw.io or Mermaid…** in the
editor (adds tabs to the open diagram, one undo step). Dropping such a file anywhere on the editor does the same as the
editor's Import (`importAsTabs.ts`); a file the importer doesn't read gets a note, a drop while a dialog is open or
while viewing does nothing, and no drop ever makes the browser open the file in place of the editor. Choose a file or
paste text. A toast says what came in and lists anything simplified. An import bigger than a diagram may be (pages,
shapes or connections) is refused with the limits; Visio's older `.vsd`/`.vdx` files and stencils (`.vssx`) are
refused with what to do instead.
**Visio** (`importVisio.ts`): each foreground page becomes a tab, read in the browser from the `.vsdx` zip. Shapes
take their master's cells, text and Shape Data, and what neither sets from the document's styles (a "None" style
makes a text box). A fill Visio marks "Themed" is worked out from the page's theme (`visioTheme.ts`, after draw.io's
Visio import): the shape's quick style colour (dark, light, accent 1–6, or the page variant's colour), painted with
the theme's fill style for its quick style (tints and shades applied; a gradient as its first colour). A page naming
no theme the file has, or a drawing with none, is white, as Visio shows it. Themed line colours aren't worked out:
they get the app's default. Visio's colour numbers 0–23 are read. Line ends (`BeginArrow`/`EndArrow`, 0–45) become
the matching marks (filled or open arrow, hollow triangle, circle, filled or hollow diamond, crow's feet; sizes and
notches as the nearest), plain arrows staying `direction`/`arrowhead`. Text fields (dates, Shape Data shown in text) keep their value.
Shape Data never filled in (`F="No Formula"`) and hidden rows (`Invisible`, a stencil's own bookkeeping) are left out;
Booleans read TRUE/FALSE. A shape with no text is named after its master when that says what it is ("Server",
"Firewall"), not when it's only a geometric or flowchart shape; containers (by master or Visio's container mark) take the shapes
inside them; a group of named shapes is opened up, otherwise it comes in as one shape; text-only shapes become text
boxes; glued connectors become connections (arrows, dashes, colour, weight and straight/curved/right-angle routing
kept), including ones glued to a container's heading or frame. An end glued to nothing that lies on (or within 8 px
of) a shape joins the smallest such shape, as tools that don't glue (Lucidchart, older drawings) leave them; other
lines are free lines. Pictures and embedded objects are left out unless named, holding Shape Data or glued to (then a
"Picture" box keeps the links). Fill colours become "Imported #…" legend categories; Shape Data becomes Technology,
Owner, Description, Notes and Link where the name says so, and fields otherwise; Visio's layers and move locks are
kept (its own "Connector" layer isn't). The import notes list what was simplified.
**Mermaid flowcharts** (`importMermaidFlowchart.ts`): `flowchart`/`graph` with a direction, node shapes (box,
rounded, stadium, database, subroutine, hexagon, parallelogram, diamond, circle, and Mermaid 11's `A@{ shape: … }`),
links (`-->`, `---`, `-.->`, `==>`, `<-->`, `-->|text|`, `-- text -->`, chains and `&`), and subgraphs as containers
(a node named inside a subgraph goes in it). Styling lines are skipped with a note. With decisions, start/end, data,
document or subroutine shapes it's a flowchart (plain boxes become process steps); otherwise plain components, a
database becoming a component with the database icon.

**Terraform** (`importTerraform.ts`, `.tf` or pasted): resources and modules become components, named by their `name`
(or `function_name`, `bucket`…) where plain, with the service as technology and icon (Lambda, SQS, RDS, Cloud Run,
Cosmos DB…) and the provider as category; a resource referring to another (`aws_sqs_queue.jobs.arn`, in
interpolations and heredocs too, not in plain text or comments) is connected to it; VPCs and virtual networks are
containers holding what's placed in them through a subnet or security group. Configuring resources (IAM, policies,
attachments, rules, routes, subnets…) are left out, but one joining two components (an event source mapping) becomes
a connection between them. Data sources are left out. Nothing is run.

**CSV** (`importCsv.ts`): a component list (a Name column; Type, Container, Category, Icon, the details and any other
columns as fields) or a connection list (From and To; Direction, Line, What flows, Protocol, Description). The
Component list and Connection list exports come back as they went out. A Section (or Tab) column makes tabs; rows of
internal designs ("Part of") are left out.

These three have no positions, so they're drawn by `sectionFromGraph` (`importGraph.ts`) and laid out by Tidy.

After a draw.io import, containers whose components overlap are re-arranged in a grid (`tidyOverlappingContainers` in
`layout.ts`) and the import notes say how many; containers that are already tidy keep draw.io's positions.
See the [decision log](17-decision-log.md#import-drawio-for-architecture-mermaid-for-sequences).

## Screen readers and keyboard focus on the canvas

- **Live region** (`Announcer.tsx`, sentences in `src/lib/diagram/features/describe.ts`): out of sight, `role="status"`, polite. It says
  what a selection is ("Orders, component in Back office. Category: New. Technology: Java. 2 connections. 1 open
  comment."), what a connection joins and carries, what was added or removed with the new count, and which tab or
  internal design you arrived on. Moving a box and typing say nothing. Changes within 250 ms are said once.
- **Names:** React Flow gives each box and connection `aria-label` (`flowAdapter.ts`): "Orders, component",
  "Connection from Web to Orders: Place order (REST)". A component also holds a hidden "Category: New" so colour isn't the only
  signal.
- **Landmarks:** the editor row is a `<main aria-label="Diagram editor">`.
- **Focus** is outlined on boxes and connections (`globals.css`), so Tab through the canvas is visible.
- **Dialogs:** every modal dialog uses `useDialogFocus` (see below).
- **Still to check by hand:** moving a box with the arrow keys is announced as nothing; drawing a connection is done in
  the details panel (**Connect to…**), which a screen-reader user should try on a real reader. Not yet tested with
  VoiceOver, NVDA or JAWS.

## Keyboard and focus in dialogs and menus

- Modal dialogs that use `useDialogFocus` (all of them: Check, Export, History, Compare, Import, Find, Shortcuts, Unsaved changes, Delete container) keep Tab and Shift+Tab inside, and return focus to the button
  that opened them when they close. New dialogs should use it too.
- The legend's **Reuse** menu is a real menu: it takes focus when opened, ↑ ↓ Home End move between items, Escape closes
  it and returns focus to its button, and a click elsewhere or Tab closes it.

## Comments, history and links

- **Comments** (details panel, for a component, container or connection): add, resolve or reopen, delete. Saved in the
  diagram (`comments`). **File → Merge comments from a file…** (`mergeCommentsFromDevice`) takes only the comments from
  another copy: new ones are added, ones resolved there become resolved, nothing is deleted or reopened, and
  comments about things not in this diagram are skipped and counted. Open comments are listed in **Check**.
- **Comment badges** (`nodes/CommentMarker.tsx`): a blue badge with the open-comment count at a component or container's
  top-left, and beside the middle of a connection. Clicking selects it and puts the cursor in the new-comment field. The
  badges carry the class `bb-comment-marker`, which `keepInPicture` leaves out of exported pictures.
- **File → Version history…** (`HistoryDialog`): save a named checkpoint, **Restore…** (asks, undoable), **Open as tabs to
  compare** (adds the checkpoint's architecture tabs as new tabs for **Compare tabs**), **What changed since** (the same comparison dialog, checkpoint tab on the left and the current tab on the right, with nothing added to the diagram; removed items are listed but can't be jumped to), or delete. Limit 20.
- **Link** field: shown with an *Open the link* anchor only if it is a plain http(s) address (`safeWebAddress`).

## Check before you share, and legend presets

- **Check** (tab bar, with a count): `HintsDialog` lists, from `diagramHints` (`src/lib/diagram/features/hints.ts`), components
  nothing connects to (only on a canvas that has connections at all), connections with no protocol, and L0 components
  with no owner, across every tab and internal design. A **flowchart** canvas (one with flowchart shapes,
  `isFlowchart` in `shapes.ts`) is a process, not a system, so it's only checked for steps nothing connects to and
  open comments: no owners, and no protocols on its Yes/No lines. The Flowchart template has nothing to flag. Picking one opens it. Hints never block saving or exporting.
- **Legend → Reuse:** adds the categories of **C4** or **ArchiMate** (`LEGEND_PRESETS` in `defaultLegend.ts`), or of a
  legend file (**Add from a file…**), that the legend doesn't already have by name, as one undo step
  (`addLegendEntries`). **Save this legend to a file** downloads names and colours only (`legendFile.ts`); a whole
  diagram file works as a legend file too.
- **Templates → Start from a file…:** opens a diagram file as a *copy* (`openDiagramFromDevice({ asCopy: true })`): new
  id, no file handle, so Save asks where to put it and the original is never written over. This is how people reuse
  their own layout and legend without the app keeping templates in the browser.
- **Export → Branding:** a logo (scaled to a small PNG) and an accent colour, saved in the diagram (`branding`) and
  drawn in the title bar of PNG, SVG, PDF and the viewer.

## Node components — `nodes/`

### `BlockNode.tsx` (a component)

- Filled with its category colour; **dashed border and white when unassigned** (tooltip says so); text colour
  chosen for contrast (`readableTextOn`).
- `NodeResizer` when selected (minimum 80×32). Resize controls are styled in `globals.css` to look nothing like
  connection dots: white squares at the corners and a 9 px grab strip (drawn as a 1 px line) along each edge, under
  the round blue connection dot in the middle of the side (`z-index`, crosshair cursor, "Drag to draw a connection").
  React Flow's default 1 px edge line meant users grabbed the dot and drew an arrow when they meant to resize.
  While resizing (`bb-resizing` on the canvas), connection dots and quick-add arrows hide; while drawing a
  connection, resize controls hide.
- **Shape** (`data.shape`): a box or pill in CSS; the other flowchart shapes are an SVG outline from `shapes.ts`
  behind the label, stretched to the box, with the label kept inside by the shape's `inset` (a diamond's corners are
  where its connection dots are).
- The quick-add arrows (`QuickAdd`), on every tab: see [flowcharts](#flowcharts).
- Four `Handle`s (`bb-handle` class), hidden until hover, selection, or while a connection is being dragged (CSS in
  `globals.css`); always visible on touch screens.
- Double-click to rename inline. Enter or blur saves (blank → "Untitled"); Escape cancels.
- Its built-in icon, if it has one, left of the name in the text colour (so it reads on any category colour).
  Inline SVG paths from `componentIcons.ts`: no icon font or CDN, so offline use and exports work.
- `[technology]` under the name when "Show technology" is on.
- **Notes marker:** an amber note badge (a button). Hovering or focusing it shows the notes in a card **portalled to
  `document.body`** so it isn't clipped by the canvas or scaled by zoom; near the top of the screen the card opens
  below. Lines starting `Assumption:`, `Risk:`, `Open question:` or `Decision:` show as tags. Clicking the badge
  selects the node, shows the details panel (opening its drawer or expanding it, via `showDetails` in
  `detailsPanel.ts`) and focuses its Notes field; in view mode it pins the card open instead.
- **L2 badge:** a blue "L2" pill when the component has an internal design; clicking it opens it. It stops click and
  double-click from reaching the node (which would select or rename it).

### `ContainerNode.tsx`

- Border colour: the outline colour, else the category colour, else grey; solid or dashed.
- The header can sit on any side: the box is a flex row/column (reversed for bottom/right), side headers are a
  28 px strip with vertical text (reading bottom-to-top on the left), and alignment maps to `justify-content`.
- `NodeResizer` is always active but only drawn on hover or selection, with minimum sizes computed from the
  components inside, so **resizing can never clip them**.
- When selected and not empty: a floating `NodeToolbar` with **Fit to contents** and **Tidy layout**.
- Double-click the header to rename; Escape cancels.

### `TextNode.tsx` (a text box)

- Text as written, line breaks kept, in its font size, alignment and weight; no fill or border (a dashed outline on
  hover, blue when selected). An empty one says "Double-click to write" (nothing in view mode).
- Double-click, or Enter when selected, opens a textarea: Enter adds a line, Ctrl/⌘+Enter, Esc (cancels) or
  clicking away finishes. Keys typed there don't reach the canvas shortcuts.
- **Grows to fit:** when the text needs more height than the box has (typing, a bigger font, an edit in the panel),
  the box grows (`setNodeGeometry`); it never shrinks by itself.
- No handles: a text box can't be connected (the store and `isValidConnection` refuse it too).
- **In a container:** dropped on a container (or added with T, or from the palette, while a container or one of its
  components is selected) it goes inside and moves with it; dragged off, it leaves (`dropIntoContainers`). Its X/Y
  are then relative to the container.

## `Sidebar.tsx` — the palette

Sections: **Containers**, **Text** (a text box, T; a legend box; a free line), **Components** (one per legend
entry), **Flowchart** (the shapes from `shapes.ts`, drawn by `ShapeIcon`, see [flowchart shapes](#flowchart-shapes))
and **Basic shapes**. Each item is draggable (`dataTransfer` type
`application/building-block-node`, JSON payload) **and** clickable/Enter/Space to add. **Why both:** touch screens
can't drag from a list into React Flow reliably, so a tap adds at the centre of what's on screen (or into the
selected container, below its lowest component via `nextSlotInContainer`). On small screens adding closes the
drawer so you see the result.

The collapse button sits on the "Containers" line (wide screens only).

## `PropertiesPanel.tsx` — details

Shows one of five panels depending on the selection. The collapse button is on the first title line of whichever
panel is showing (`PanelTitle`'s `action`).

| Selection | Panel | Contents |
| --- | --- | --- |
| A connection | **Connection** | From → To (click to select either end), What flows, Protocol, Description, Arrows (one way / both / none), Line (solid / dashed), **Colour and thickness** (colour picker, Thin / Normal / Thick / Heavy), **Arrowheads** (filled / open), **Line ends** (start and end marks, see [line ends](#line-ends--lineendsts)), Reverse, Delete. With several lines selected, arrows, route, sides, line, colour, thickness and arrowheads change them all (`updateConnections`, one undo step); the text fields are the line clicked. |
| Several nodes | **N items selected** | Align (6), Distribute & size (4), Color all, then with two or more components **Technology, Owner, Shape and Icon for all of them** (`updateComponents`: a field shows the shared value, or says "Mixed"; what's set goes to every selected component, other boxes untouched), Text, Outline and Rotate for all the components, Grouping (Group in container; Ungroup when a container is involved), **Fields**, **Layer** and **Lock all** for every selected shape, **Layout** (Tidy left to right / top to bottom: lays the selected boxes out again where they are, as long as they share a container), Duplicate, Delete all |
| Nothing (on a tab) | **Diagram** | Show technology and Show step numbers switches, **Flow** (Number in flow order, Tidy left to right, Tidy top to bottom; tidy is one undo step and refits the view), **On this canvas** (counts, and categories that select their items), Fit all containers (if any are nested), **Alt text for this tab** (with Write it for me), **Grid and rulers** (Dots / Lines / Off, size, Snap to grid, Rulers, Clear guides), **Layers** (add; per layer rename, count, hide, lock, remove), **Fields** (rename, remove, Fill from CSV…, Download CSV), a how-to hint |
| A free line | **Line** | Caption, Line ends (start, end), Line (solid / dashed), Colour and thickness, Comments, Delete |
| A text box | **Text box** (or **Legend box**) | Text (a legend box's Title), Shows (legend box: categories used here, or every one), Size (10–48 px), Bold, Align, Position & size, Comments, Delete |
| Nothing (in an internal design) | **Internal design** | The component it belongs to, its technology and description, **its connections at L1** (click to go to the neighbour; ✓ when drawn here), Add L1 neighbours as context, Back, then the same as on a tab |
| One node | **Component** / **Container** | "In *container*" link, Label (blank → default on blur), **Position & size** (X, Y, W, H in whole px, relative to the container for a component in one; arrow keys step 1, Shift 10; `setNodeGeometry` grows the container to keep it inside), Color (legend swatches), **Shape** (components: the seven flowchart shapes and eight basic shapes), **Text**, **Text position**, **Outline** and **Rotate** (components), Icon (components only: None plus the built-in set), Technology (components only), Owner, Description, Notes (grows with the text; + Assumption / Risk / Open question / Decision starters), then: Connections (list + "Connect to…" picker, with Components and Containers groups; containers have it too) and **Internal design (L2)** for components on a tab; Header, Outline and Layout (Tidy, Fit, Ungroup) for containers; Group in container (components not in one); **Fields**, **Alt text** (Write it for me), **Layer** and **Lock**; Delete. Free lines and text boxes have Layer and Lock too. |

**Why "Connect to…" exists as well as dragging:** dragging between small handles is hard on touch screens and for
keyboard users. The picker suggests sensible sides with `suggestConnectionSides` (the sides facing each other).

### Your own icons — `features/customIcons.ts`

The Icon picker ends with the diagram's own icons and **Add your own…** (several files at once). Each picture (PNG,
JPEG, WebP or SVG: cloud providers ship SVG) is drawn centred into a 48 px PNG (`iconFromFile`) and kept in
`diagram.icons`, named from its file; the same picture twice is the icon already there. Picking a component's own
icon shows **Remove "…" from the diagram**, which takes it off every component too, in one undo step. Search, Compare,
the component CSV and the solution document name them like built-in icons (`iconLabel`). Code exports leave icons out,
as before. Copying a component to another diagram doesn't bring its own icon along.

## Legend boxes

A **legend box** is a text box with `legend` set (`TextNode.tsx` draws it): its text is the title, then a swatch and
name per category. "Used here" lists what boxes on this canvas are coloured with, in the legend's order; "Every
category" lists them all; renaming, recolouring or reordering in the Legend panel shows straight away. Being a text box,
it moves, resizes, copies, goes into containers and undoes like one, is in every picture export, and stays out of
component lists, comparisons and code exports. Added from the palette (**Legend box**, also by dragging), the
canvas's right-click menu, or **Show on canvas** in the Legend panel (to the right of what's there, then shown).

## Presentation mode — `shared/presentation.ts`, `PresentBar.tsx`

As Visio's: **F5** (instead of reloading the page, which would lose unsaved work) or the toolbar's ▶ button. The
browser goes full screen where it allows; the toolbar, tabs, panels, zoom bar and minimap go, the view is read-only,
an internal design closes to its tab, the selection is cleared (after closing the design, which selects its component),
and every tab is fitted whole, again when the screen size changes: a canvas by its view (`InitialView` in `Canvas.tsx`),
a sequence sheet by its zoom, up to 2× (`SequenceCanvas.tsx`; the zoom chosen before comes back afterwards). ← → ↑ ↓, Page Up / Down, Space, Home and End move between tabs (navigation, not edits); a faint bar at the
bottom (a little stronger, with an outline, in dark mode) shows the tab and its number, back, next and Exit. Esc, F5 again, Exit or leaving full screen stops it.
Ctrl/⌘+S still saves. Screen state only: nothing in the file changes.

**Flow by flow** (the bar's button, or F): each tab starts whole, then → (Space, Enter, Page Down) shows the next
connection in the flow's order, highlighted in blue with the two components it joins; connections still to come, and
components the flow hasn't reached, fade. ← goes back a step. After the last step the next key goes to the next tab;
coming back into a tab shows its flow complete. The order is the connections' step numbers if every one has one
(Number in flow order, or typed), otherwise the order the flow reaches them (`flowSteps` in `presentation.ts`, using
`numberInFlowOrder`). The bar names the step: "Step 2 of 8: Web → API: Orders (REST)".

## `LegendPanel.tsx` — categories

Each entry: a drag handle, a [ColorPicker](#colorpickertsx), a name renamed by double-clicking it (or Enter/F2 when
focused; Enter or clicking away saves, Esc cancels, blank → "Untitled category"), a usage count (across every tab and
internal design, via `everyNode`), and remove. "Add" creates an entry with the next unused palette colour and opens
its name for editing.

- **Order** is the order the palette and exports show. Drag an entry by its handle (pointer events with pointer
  capture, so mouse and touch both work; a blue line marks where it will land), or focus the handle and press ↑/↓.
  Either is one undo step (`moveLegendEntry`). **Why not HTML drag-and-drop:** it doesn't work with touch.
- **Removing an entry that's in use** opens a box under it: how many items use it, and "Move them to" another
  category or "No category (unassigned)". `removeLegendEntry(key, replacement)` recolours every item, in every tab
  and internal design, in the same undo step. Esc or Cancel closes the box. Unused entries are removed at once.

## `ColorPicker.tsx`

A swatch button that opens a popover (`role="dialog"`):

- An 18-colour **named palette** (`src/lib/diagram/palette.ts`), a radiogroup with a check on the current colour.
  Picking applies and closes.
- A **dot on colours another category already uses**, with "also used by …" in the tooltip and accessible name, so
  people avoid giving two categories the same colour.
- **Custom colour:** the native picker (applies live) and a code field accepting `#abc`, `abc` or `#aabbcc`, with an
  inline error for anything else.
- Keyboard: focus starts on the current colour; arrows/Home/End move in the grid; Esc closes and returns focus.
- **Portalled and `position: fixed`**, because the side panels scroll and would clip an absolutely positioned
  popover. It flips above the trigger near the bottom of the screen, and **closes on scroll or resize** (it is
  positioned against the trigger, so it would otherwise be left behind).

Used by the legend (with "already used" hints) and container outlines.

## Dialogs

| Component | Role | Notes |
| --- | --- | --- |
| `UnsavedChangesDialog.tsx` | `alertdialog` | Save / Don't save / Cancel; second "Saved — Open…" step (see [files](06-files-saving-and-unsaved-changes.md#the-unsaved-changes-guard)). Esc and clicking outside cancel. |
| `ExportDialog.tsx` | `dialog` | See [Export](10-export.md#the-export-dialog--exportdialogtsx). |
| `ShortcutsHelp.tsx` | `dialog` | The shortcut list. Esc or clicking outside closes. |
| `DeleteContainerDialog.tsx` | `alertdialog` | Keep components / Delete everything / Cancel before deleting a container that holds components. Esc and clicking outside cancel. |
| `ConsentGate.tsx` (in `src/components/`) | `dialog` | See [consent](11-privacy-consent-and-forms.md#the-consent-gate). |

## Other pieces

- **`PanelToggle.tsx`:** the collapse/expand button for side panels (hidden below `lg`). When a panel is collapsed,
  `EditorApp` renders a 40 px **rail** at that edge holding the expand button.
- **`Icon.tsx`:** the editor's stroke icons as SVG path strings on a 24×24 grid. One source so icons look consistent.
- **`useUnsavedGuard.tsx`:** see [files](06-files-saving-and-unsaved-changes.md#the-unsaved-changes-guard).

## Responsive layout

| Width | Palette and details | Minimap | Other |
| --- | --- | --- | --- |
| ≥1024px (`lg`) | Fixed side panels (240px / 288px), each collapsible to a rail | Shown | |
| 768–1023px | **Drawers** over the canvas, opened with **Add** and **Details & legend** buttons; a dimmed backdrop closes them | Shown | |
| <768px | Drawers | Hidden | Toolbar wraps; labels shorten ("Unsaved"); theme toggle hidden |

`globals.css` adds the touch rules: on coarse pointers, inputs are 16px (iOS zooms into smaller inputs), buttons
and tabs are at least 40px tall, React Flow controls and handles are bigger, connection handles are always
visible, `touch-action: manipulation` removes the double-tap-zoom delay, and safe-area padding utilities
(`pt-safe`, `pb-safe`, `px-safe`, …) keep content clear of notches. `prefers-reduced-motion` turns animations off.
