# 9. Connections (L1) and internal designs (L2)

Building Block follows architecture *levels*. Each level adds detail and stays linked to the one above.

| Level | What it shows | Stored in | Status source |
| --- | --- | --- | --- |
| **L0** — landscape | Containers and components, coloured by the legend | `section.nodes` | needs store actions `addContainer`, `addBlock`, `addLegendEntry` |
| **L1** — interactions | Connections between components | `section.edges` | needs `addConnection`, `updateConnection`, `deleteConnections` |
| **L2** — internal design | What one component is made of | `component.data.detail` | needs `openDetail`, `closeDetail` |

The landing page's roadmap is computed from this table (`src/lib/editor/levels.ts`): a level shows **"Available now"**
when every store action it needs exists, otherwise the first missing level is **"Coming next"** and the rest
**"Planned"**. **Why:** the roadmap can't drift out of date; shipping the feature flips it. `tests/lib/editor/levels.test.ts`
is the reminder to update the expectations when a level ships.

## L1 — connections

A connection (`DiagramEdge`) joins two **components** (or containers) in the same canvas. Text boxes can't be
connected: they're notes on the canvas, not things that talk to each other, so they have no dots, and the store,
the canvas and the file reader all refuse a line to one.

**Creating one:**

- Drag from one of a component's four dots (handles) to another component. `ConnectionMode.Loose` means any dot can
  start or end a connection. The sides are stored (`sourceSide`, `targetSide`); see **Sides** below for when they
  change. While dragging, the line follows the pointer exactly and glues the way Visio does (`findGlue` in
  `layout/glue.ts`, reaches in screen pixels so they feel the same at any zoom): a **dot** only within 12 px
  (`connectionRadius`), a **point of an edge** within 8 px of it, or the **whole component** (dynamic glue) when the
  pointer is anywhere inside it; never a leap from further off. It's drawn as the connection it will become
  (`edges/ConnectionPreview.tsx`: right angles, same arrowhead; dashed while loose, solid once caught, red where it
  isn't allowed), with what it caught outlined (solid for the whole box, dashed with a square for a dot or point) and,
  for the whole box, both ends already on the sides that face each other, so nothing changes when it's let go.
- Let go away from any dot, it works like the quick-add arrows (`handleConnectEnd` in `Canvas.tsx`): on a component
  it connects to it on the facing sides (the component is outlined while the line is over it); on a container or
  empty canvas a new connected component is put there (`addConnectedBlock`).
- Or select a component and use **Connect to…** in the details panel, which picks facing sides
  (`suggestConnectionSides`).
- Click one of a component's blue quick-add arrows to add a new one that way, already connected; drag the arrow
  onto another component to connect the two, or onto empty canvas (or into a container) to add the new one there
  (`addConnectedBlock`, see [quick add](07-editor-ui.md#flowcharts)).

**Sides (Visio's dynamic glue):** a connection with `autoSides` follows its components: whenever either end moves,
`commit` runs `withAutoSides` (`layout/autoSides.ts`), which sets both sides to the ones facing each other
(`facingSides`), in canvas coordinates, on every tab and inside internal designs. Unchanged canvases and connections
keep their objects, so it costs nothing on most edits. A connection gets `autoSides` when it's drawn, or an end is
moved, onto the facing sides (or without sides, as Connect to… and quick add do); drawn onto any other sides on
purpose (a line round the back, a loop), it keeps them. The details panel's **Sides** switch (*Follow components* /
*Stay put*) changes it either way. Files from before keep their sides as they were.

**Steady near the diagonal:** `facingSides` is given the sides the line is on now, and keeps it across (or up and
down) until the other way is clearly further: 25% more (`SIDE_HYSTERESIS`). Without that, two boxes near 45° from
each other flipped the line between the pairs of sides with every pixel of a drag. A new line has no sides to keep,
so it takes the facing ones outright (quick add dropped somewhere is drawn without sides for this reason).

- **Why decided by the sides drawn, not always on:** most lines join facing sides, and those should follow; a line
  drawn to other sides was drawn that way on purpose, and turning it the moment it's let go would undo the choice.
- **Why stored, not worked out while drawing:** exports, previews, the code exports and parallel-line spacing all
  read `sourceSide`/`targetSide`, so the saved file says what's on screen.

`addConnection` refuses self-connections, text boxes, and an *exact* duplicate (same ends **and** sides). Two
connections between the same components on different sides are allowed (e.g. a request and a separate event
stream).

**Editing:** select the line (24 px hit area) to edit *What flows*, *Protocol or technology*, *Description*, arrows
(one way, both ways, none), and line style (dashed for asynchronous calls). Reverse swaps the ends. The canvas
caption is "What flows · Protocol" (`connectionCaption`).

**Routing:** *Route* picks right angles (`step`), curved or straight. New connections are right-angled (no `shape`
stored), as in Visio, so their runs can be dragged; connections saved without a shape are right-angled too.

- **Why not curved by default any more:** a curved line has no runs to grab, only a dot to bend its middle, so most
  new lines couldn't be moved the way Visio users expect. Curved stays one click away.

**Moving runs (as in Visio):** press on any straight run of a line and drag it; no need to select the line first.
Every run has an invisible 16 px grab strip (`bb-line-grab`) with a resize cursor; pointing at one shows it as a
soft blue band and turns the line blue, so it's clear what a drag will take. A line without runs (curved, straight)
can be grabbed anywhere and moves its middle (the dot's `bend`, below). The drag starts after 3 screen px, so a
click still just selects the line and a double-click still types its caption; the line is selected once it moves. A
selected line drawn in runs (right-angled, or routed around components) also shows a blue bar on every run
(`edges/ConnectionEdge.tsx`, geometry in `layout/runs.ts`, tested). Dragging a run moves it across itself (a
sideways run up and down). Inner runs store `runs`, the offset of each from where it's drawn by default; the first
and last store `endRuns`: a 16 px stub (`END_STUB`, at most half the run) stays square to the box's side and the
run moves off it, joined by a new piece (`applyEndRuns`), so an L-shaped line can be pulled into a Z and a straight
one stepped aside. Offsets are whole pixels, and a drag is one undo step however long it pauses (see
[undo](05-diagram-store-and-undo.md)). The corner two moved runs share moves both ways, so the line stays
right-angled. A right-angled line's corners are read from React Flow's own path (`stepCorners`), so a line looks
the same the moment its first run is moved. Each move also stores the shape of line the offsets were made for
(`runsShape`: its runs in order, across `h` or up and down `v`, from `lineShapeKey`). When the line's shape changes
(a box moved so the sides turned, or it now goes around something) the offsets no longer fit and aren't applied
(`runsFit`), so the line is drawn as usual rather than with an offset on the wrong run; back in that shape, they
apply again. Older files without `runsShape` apply them when their count fits. Offsets are relative, so moved runs stay moved when components move;
when the line changes shape (an end turns to another side) offsets past its runs are ignored. Reversing a line
reverses its runs and swaps its end runs; moving an end or putting a component in it drops them.

**Snapping:** a dragged run snaps (`snapRun`, within 6 screen px) to the line's other runs and ends, its own
starting place and the centres of its two components and of components within 160 px of the line (`SNAP_NEAR`), so a kink can be taken out or a line lined up with a box without
hunting for the pixel. Hold **Alt** to place it freely. Targets are taken when the drag starts, so the run doesn't
snap to itself.

- **Why only nearby components:** on a big canvas, every box's centre is a target somewhere, and a run would catch
  on boxes nobody was lining up with.

**Caption:** moving the first or last run keeps the caption where it was on its own run (`followRun`), moving with
that run if it sits on it, rather than working out a new middle and jumping to another run.

**Keyboard:** a selected line's bars are buttons, reached with Tab; the arrow keys across a bar's run move it 1 px
(Shift: 10), like nudging a box, and double-click (or **Reset line**) puts the line back.

Lines without a run to move (curved, straight, a single corner) keep a blue dot just above the label instead:
dragging it stores `bend`, the offset of the line's middle, and `connectionPath` in `flowAdapter.ts` moves a
right-angled line's middle segment there, and curved and straight lines pass through it. An older right-angled line
with a `bend` (files, templates) is drawn as before; its first run moved turns the bend into `runs`
(`runsBetween`), so nothing jumps. Double-clicking a bar or the dot, or **Reset line**, removes all of them (`bend`, `runs`, `endRuns`).

- **Why an offset, not a fixed waypoint:** a waypoint in canvas coordinates is left behind when a component moves;
  an offset from the default middle moves with the line.
- **Going around components** (`layout/avoid.ts`, tested): a line is drawn as above unless that path would cross
  another component; only then is it routed, in right angles through the gaps between boxes (an A* search over a
  grid made of the boxes' outlines, kept 12 px clear, and the middles of the gaps), with as few turns as it can and
  square to its sides. A curved line follows the route with soft corners. Straight lines are never routed. Whether a
  line is routed is decided on its path without the bend, so dragging the dot of a routed line moves the route's
  middle run across (`moveMiddleRun`), rather than switching back to the path through the box. Containers and text
  boxes aren't gone around: lines go into containers to reach what's inside. Nothing is saved; exports draw what's
  on screen. A line already going around keeps doing so until its usual path clears every component by 12 px
  (`pathBlocked`, `ROUTE_KEEP`; which lines are routed is noted per line id), so a box dragged along a line doesn't
  flip it between the two routes pixel by pixel.
  - **Why only lines that would cross something:** lines the architect didn't touch keep the look they had; only
    the ones that were already wrong change. Earlier, avoidance was left out for this reason; deciding per line
    keeps that promise.
- The dot is only drawn on a selected line, and exports clear the selection, so it never appears in pictures.

**Moving an end:** a selected line shows a white dot with a blue ring at each end, 10 screen px out from the box so
it isn't under the box's own dot (`bb-line-end`, in `ConnectionEdge.tsx`). Drag it, with mouse, pen or finger: the
end follows the pointer and the line it will become is drawn dashed from the end that stays, solid once it has
caught something, with the same Visio glue as drawing a line (`findGlue`, applied by `catchEnd` and previewed with
`gluedLine`): on a dot to join that side, on an edge to join that point of it, or inside a box to join it on the sides
that face each other (`suggestConnectionSides`, shown before letting go); anywhere else the end goes back. Either way it's `reconnectConnection`, one
undo step. React Flow's own end dragging is off (`edgesReconnectable={false}`). From the keyboard, a focused end dot's
arrow keys move that end to that side of its component (↑ top, → right, ↓ bottom, ← left); with Alt, to the nearest
component that way (`nextComponent` in `edges/componentBoxes.ts`: those within 45° first, never the line's other
end), joined on the sides that face each other.

**Several lines:** Shift-, Cmd- or Ctrl-clicking a line adds it to the selected ones or takes it out
(`toggleSelectedEdge`; the store keeps `selectedEdgeIds` beside `selectedEdgeId`, the last one picked, which the panel
shows; read every selected line with `selectedEdgeIdsOf`, so code that sets only `selectedEdgeId` leaves one line
selected). Dragging any of them moves the others too (`edges/groupDrag.ts`): each moves its run nearest where the
drag started that runs the same way, by as far as the dragged run moved after snapping, or its middle when it has no
runs. Every edit of the drag is recorded under one key, so it undoes in one step. Delete, and Delete in the menu of
one of them, remove them all; right-clicking one keeps them selected. The panel's settings are the picked line's.

- **Why our own handles, not React Flow's:** its grab spots only answer a mouse (not touch), shrink with zoom, and
  sit where the line would end before lines side by side are spread apart. Its drop on empty canvas also ran the
  "add a connected component" code for new lines.
- **Handles stay the same size on screen** at any zoom (scaled by 1/zoom): the bars, the dot and the end dots. They
  sit above lines and boxes (`HANDLE_Z`), as a selected line's own grab strips would otherwise cover them.

**Where the caption is drawn:** not in the line's own layer (React Flow gives every line its own `<svg>`, so a line
drawn later would cross an earlier one's caption and take the clicks meant for it) but in React Flow's label layer,
at the line's level (`layer`: the line's `zIndex` plus its components' when they're in containers, as React Flow
works it out), so it's above every line at that level and below boxes above them, as before. React passes events up
through the portal, so clicking, double-clicking and right-clicking a caption act on its own line; the layer is
`nodrag nopan`, so dragging it doesn't pan the canvas. It's in exports as before.

**Moving the caption:** drag a line's caption off the middle of the line, selected or not (as in Visio's text
block); it's stored as `labelOffset`, relative to the line's middle, so it moves with the line. Within 6 screen px of
the middle it snaps back (Alt: freely). A selected line's bars keep out of the caption's box so it can still be
grabbed. **Reset line**, or double-clicking a bar, puts it back too. Putting a component in the line drops it.

**Line menu:** right-click a line (or press the context-menu key, or Shift+F10, with it focused) for *Type caption*,
the route (*Right angles*, *Curved*, *Straight*), *Reverse direction*, *Reset line* and *Delete*
(`edges/EdgeMenu.tsx`). It's a menu for the keyboard too: focus starts on the first item, the arrow keys, Home and
End move, Esc closes and gives focus back to the line. It closes on a press elsewhere, scrolling or zooming. Not in
View mode.

**Line hops (Visio's line jumps):** where two lines cross, one hops over the other in a half circle 5 px across each
way (`layout/hops.ts`, tested). Of the two crossing pieces the more sideways one hops (so a right-angled line's
sideways run hops over an upright run, and a slanted straight line over a steeper one), the line with the lower id
when they slope the same. Curves are hopped over but never hop: a half circle on a curve looks like a kink, so a line
crossing a curve hops whichever way it runs (an upright one bulges to the left). Each line shares how it's drawn
(`edges/drawnLines.ts`: corners, or for a curve points along it) and works out its own hops from the others, so it
only redraws when its own hops change: changes are gathered and shared once per moment (a microtask), and every
line's pieces are indexed in a 200 px grid once per change, so a moved component's lines don't each make every line
work its hops out again. Hops keep clear of corners and of where a line ends, and two too close together become one. Hops are drawn in exports, as on screen; `samplePath` reads them
as straight, so a hopped line is still found under a dropped component.

**Grab strips and boxes:** a line's grab strips have a hole wherever a component is, so a line passing over a box
never takes a press meant for the box. One clip path serves every line (`edges/GrabHoles.tsx`), worked out once per
change of the components.

**Big diagrams:** each line watches only the components near it (`boxesNear` in `edges/componentBoxes.ts`: within
`NEAR_LINE`, 440 px, of the box between its ends, found through a 400 px grid and kept per nodes array), as a string.
So when a component moves, only the lines near it redraw and are tested and routed around boxes again; before, every
line was, against every component. Measured on a production build with a 1,000-component tab, 40 moves of a
component took 2.1 s, against 3.7 s before these changes.

**Putting a component in a line (Visio's connector splitting):** drop a component on a line, dragged from the
panel or moved on the canvas, and it goes in the middle: A→B becomes A→it→B (`spliceConnection`). The first half
keeps the connection (caption, protocol, step); the second has its look (arrows, line style, shape); both follow
their components. A moved component splits a line only when it's the only thing dragged and has no connections yet,
since one already wired in is being rearranged. While such a component is dragged, lines don't go around it, and
the line it's over (through the middle half of the box) is highlighted (`edges/splice.ts`). The move and the split
undo together.

**Deleting a component deletes its connections** (`withoutDanglingEdges`), in the same undo step.

**Typing on the line:** double-click a connection (or select it and press **Enter**) to type *What flows* and
*Protocol* in a small editor on the line (`edges/edgeEditing.ts`, `CaptionEditor` in `ConnectionEdge.tsx`). Enter,
✓ or clicking away keeps both as **one** undo step; Esc leaves it as it was. It stays screen-sized at any zoom, and
ends when the connection is no longer selected. Not in View mode.

**Protocol chips:** under the Protocol field, up to six one-tap protocols (`protocolChips`): the diagram's most used,
then common ones, without the one already set. **Why chips as well as the suggestion list:** the browser's list is
easy to miss and awkward on touch screens; chips look the same everywhere.

**New connections start with the newest protocol** on the canvas (`lastProtocol`, applied in `addConnection`),
because connections come in runs (REST between services, Kafka off the broker). Flowchart canvases (`isFlowchart`)
are left alone: their lines have no protocols.

**Suggestions:** *What flows* and *Protocol* offer, as you type, the values already used anywhere in the diagram
(tabs and internal designs, most used first, case-insensitive) and then common protocols not used yet
(`connectionSuggestions` in `levelTools.ts`). **Why:** the connection CSV is only useful if "Kafka" isn't also
"kafka" and "Apache Kafka". A protocol that is asynchronous by nature (`isAsyncProtocol`: Kafka, AMQP, SQS, events,
queues, SFTP…) on a solid line shows **Use a dashed line**; it is a suggestion, never applied by itself.

**Copying:** connections are copied when *both* ends are copied (copy/paste, duplicate, duplicate tab).

**Export:** drawn in images; listed in the connection CSV (Section, Part of, From, To, Direction, Line, What
flows, Protocol, Description).

## L2 — internal designs

Any component on a tab can have an **internal design**: its own canvas with containers, components and
connections, using the same tools as a tab.

### Using it

- **Open:** select a component and click **Design its internals** (or **Open internal design** once it has
  content) in the details panel, click the blue **L2** badge on the component, or press **Ctrl/⌘+Enter** with it
  selected (works in View too: it's navigation).
- **Changing level is animated:** going in, the canvas grows into place (`bb-view-in`); coming out, it settles from
  slightly larger (`bb-view-out`). 200 ms, only when the level changes (not between tabs), and skipped for
  `prefers-reduced-motion`. Worked out in `Canvas.tsx` from the view shown before.
- An **empty** internal design whose component has L1 connections offers **Start from its *n* L1 neighbours** on
  the canvas.
- A blue bar above the canvas shows **← Back to *tab* / *component* · L2 · Internal design**.
- With nothing selected, the details panel shows **Internal design**: the component you're inside, its technology
  and description, and **its connections at L1**. This is the "linked to the level above".
- **Its connections at L1** are links: clicking one closes the design and selects that neighbour on the tab. Each
  row shows ✓ when the design already draws a box with the neighbour's name.
- **Add *n* L1 neighbours as context** (`addL1Context`, one undo step) draws the neighbours not shown yet as components
  in a dashed **Connected at L1** container to the right of the design, keeping their name, category, technology,
  icon and shape. Run again after new L1 connections and it adds to the same container. **Why copies, not links:**
  internal designs are one level deep and self-contained; a copy is an ordinary component every tool already
  handles, and matching by name is what ✓ checks, so renaming one side is visible straight away.
- Adding them (`addL1ContextAndShow` in `canvasFocus.ts`) zooms to the new boxes and shows a toast with **Undo**, so
  nothing appears off-screen without a word. Going to a neighbour and selecting a category in **On this canvas**
  zoom to what they select the same way (`focusNodes`).
- **Back:** the bar's button, **Esc** with nothing selected, or clicking the tab. You return with the component
  selected.

### How it is stored, and why

```jsonc
// a component on a tab
{ "id": "block_orders", "type": "block", "data": {
    "kind": "block", "label": "Orders",
    "detail": { "nodes": [ /* its own containers and components */ ], "edges": [ /* … */ ] } } }
```

- **Inside the component, in the same file.** It travels with the component: copy, duplicate, duplicate tab and
  delete/undo all work without extra code, and there is still one file per diagram (principle 1). The
  alternative, linking out to separate diagram files, would break as soon as a file was renamed or moved, and
  browsers can't open a linked file without the user picking it.
- **One level deep.** Components inside an internal design can't have their own. The store strips any `detail`
  from nodes that land in an internal design (paste, duplicate…), `openDetail` refuses to open one from inside
  one, and the file parser removes nested ones with a repair note. **Why:** L2 is "what a component is made of";
  going deeper is rarely useful in solution documents, and one level keeps navigation (and the code) simple.
  The data shape could support more later.
- **Absent until used, removed when emptied.** Opening an internal design doesn't create anything; the first
  thing drawn creates `detail`, and deleting the last thing removes it. So "has an internal design" is simply
  "`detail` exists", and empty designs never clutter files or exports.
- **Which one is open is saved** (`diagram.activeDetailId`) but, like the active tab, is **navigation, not an
  edit**: opening and closing are not undo steps and don't mark the diagram unsaved.

### How the editor works on it

The store's `getActiveSection(diagram)` returns the internal design, shaped like a section, when one is open, and
`mapActiveSectionFull` writes changes back into `component.data.detail`. So every existing action works at L2
without changes. Details in [the store](05-diagram-store-and-undo.md#the-active-view--getactivesectiondiagram).

The canvas remounts (its React Flow `key` is the view id `"<tab>/<component>"`), so each internal design has its own
zoom and position.

### Everywhere else L2 shows up

| Feature | Behaviour |
| --- | --- |
| Legend usage counts | Include components inside internal designs (`everyNode`). |
| Removing a legend entry | Unassigns it inside internal designs too. |
| Exports | Each internal design can be pictured; its title is "Diagram — Tab — Component (internal design)"; the CSVs have a **Part of** column naming the component. See [Export](10-export.md). |
| File validation | Internal designs are validated with the same rules as tabs. |
| Undo | Edits inside an internal design are normal undo steps. Undoing far enough back can return you to the tab, because earlier diagrams record where you were. |

Tests: `tests/lib/diagram/detail.test.ts`.
