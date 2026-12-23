# 4. Data model and file format

All types are in `src/lib/diagram/types.ts`. The saved `.json` file is exactly a `Diagram` serialised with
`JSON.stringify(diagram, null, 2)`, so this page is also the file-format specification.

## The types

```mermaid
classDiagram
  class Diagram {
    schemaVersion: 1
    id: string
    name: string
    legend: LegendEntry[]
    sections: DiagramSection[]
    activeSectionId: string
    activeDetailId?: string
    showTechnology?: boolean
    branding?: { logo?: string; color?: string }
    comments?: ReviewComment[]
    checkpoints?: Checkpoint[]
    createdAt: ISO string
    updatedAt: ISO string
  }
  class LegendEntry { key; label; color "#rrggbb" }
  class DiagramSection { id; name; kind?; nodes: DiagramNode[]; edges?: DiagramEdge[]; sequence? }
  class DiagramNode { id; type "container"|"block"|"text"; position; size; parentId?; zIndex?; data }
  class ContainerNodeData { kind "container"; label; colorKey?; details; header/outline style }
  class BlockNodeData { kind "block"; label; colorKey?; containerId; details; icon?; shape?; detail?: ComponentDetail }
  class TextNodeData { kind "text"; label; fontSize?; align?; bold?; legend? }
  class ComponentDetail { nodes: DiagramNode[]; edges?: DiagramEdge[] }
  class DiagramEdge { id; source; target; sourceSide?; targetSide?; autoSides?; label?; protocol?; description?; direction?; style? }
  Diagram "1" *-- "many" LegendEntry
  Diagram "1" *-- "1..*" DiagramSection
  DiagramSection "1" *-- "many" DiagramNode
  DiagramSection "1" *-- "many" DiagramEdge
  DiagramNode <|-- ContainerNodeData : data
  DiagramNode <|-- BlockNodeData : data
  DiagramNode <|-- TextNodeData : data
  BlockNodeData "1" *-- "0..1" ComponentDetail : L2
  ComponentDetail *-- DiagramNode
  ComponentDetail *-- DiagramEdge
```

### `Diagram`

| Field | Meaning | Why it's like this |
| --- | --- | --- |
| `schemaVersion: 1` | File format version. | Lets a future version migrate old files, and lets this version refuse files from a newer one instead of misreading them. |
| `id` | Random id (`diagram_xxxxxxxx`). | Identifies the diagram; not used for storage (there is none). |
| `name` | Shown in the toolbar; used for file names and export titles. | Never empty in practice: the toolbar resets a blank name to "Untitled Diagram". |
| `legend` | The categories, in display order. | Per diagram, because different practices use different categories. |
| `sections` | The tabs. Always at least one. | |
| `activeSectionId` | Which tab is open. | Saved, so a file reopens on the tab it was saved on. **Navigation, not content:** ignored by dirty tracking. |
| `activeDetailId` | The component in the active tab whose internal design (L2) is open. | Same as above: reopening a file returns to where you were, but opening a design isn't an edit. |
| (node) `data.link` | An http(s) address for a ticket, decision record or document. Anything else (`javascript:`, `data:`, relative) is dropped on open. | Only plain web addresses are ever made into links. |
| `showTechnology` | Show `[technology]` under component names. Absent means `true`. | Optional so older files keep their default. |
| `comments` | `{ id, targetId, author, text, createdAt, resolved? }`. `targetId` is a node or connection id on any tab or internal design. At most 5,000. | Optional, no version bump. Review notes travel with the file; there is no server, so `author` is just the name typed. Comments that are empty, repeated or about something no longer there are dropped on open, with a note. |
| `checkpoints` | `{ id, name, createdAt, snapshot }`, oldest first, at most 20. `snapshot` is `{ name, legend, sections, branding? }`, read with the same checks as an opened file. | Optional, no version bump. Version history without a server. Each one is a full copy, so files grow; the history dialog shows how much each adds. Restoring replaces name, legend, tabs and branding; comments and other checkpoints stay. |
| `icons` | `[{ key, label, image }]`, at most 60: icons added for this diagram. `key` is `custom-…`; `image` is a **PNG** data address (at most 60,000 characters; the editor draws every upload, PNG, JPEG, WebP or SVG, into a 48 px PNG). A component's `icon` may name one. | Optional, no version bump. Kept in the file like the logo, and PNG only for the same reason: an uploaded SVG is drawn onto a canvas and never stored, so a file can't carry script. Invalid icons are dropped with a note, and so is a component's `icon` naming one that isn't there. |
| `branding` | `logo`: a PNG, JPEG or WebP **data address** (at most 400,000 characters; the editor scales logos down to about 96 px tall); `color`: `#rrggbb`. Added to the title bar of exported pictures, PDF pages and the viewer. | Optional, so no `schemaVersion` bump. Kept in the diagram file because the app stores nothing itself. SVG logos and web addresses are refused so a file can't smuggle script or make the export fetch anything. An invalid value is dropped with a note. |
| `layers` | `[{ id, name, hidden?, locked? }]`, at most 20, names at most 40 characters: the diagram's layers, shared by every tab and internal design. A shape names one with `layer`. A hidden layer's shapes (and the lines to them) aren't drawn or exported as pictures; a locked layer's shapes can't be moved, resized or deleted. | Optional, no version bump. A layer named twice, or with no name, is dropped; so is a shape's `layer` naming one that isn't there. |
| `fields` | Names of the diagram's own fields (Cost, Version…), at most 30, each at most 40 characters, in the order the details panel shows them. A component's `data.fields` holds the values. | Optional. Values for a field the diagram doesn't list are dropped on open. |
| `rules` | The team's architecture rules, at most 50, checked by Check before you share: `{ id, name?, kind, … }` where `kind` is `forbid-connection` (`from`, `to`), `require-detail` (`match`, `detail`: `owner`, `technology`, `description`, `link` or `field:Name`), `allowed-protocols` (`match`, `protocols`, at most 20) or `max-connections` (`match`, `max`, 0–999). A match is `{ by: "any" | "category" | "container" | "layer" | "technology", value? }`. | Optional, no version bump. Rules that can't be read are left out with a note. Kept in the file so a team checks against the same rules. |
| `createdAt`, `updatedAt` | ISO timestamps. `updatedAt` changes on every edit (`touch()` in the store). | Informational. |

### `LegendEntry`

`key` is an opaque id (`legend_xxxxxxxx` for new entries; the default legend uses readable keys like
`"microservice"`). Nodes refer to entries by `key`, never by colour or label, so renaming or recolouring a category
updates every component at once. `color` is always `#rrggbb` because the native colour input only accepts that
form.

### `DiagramSection` (a tab)

`nodes` holds containers and components in one array; `edges` holds connections. `edges` is optional because
files from before connections existed don't have it.

`guides` is `{ x?: number[], y?: number[] }`: the ruler guides drawn on the tab (at most 50 each way, whole
pixels), which boxes snap to. `alt` is the tab's alt text, used in picture, PDF, web page and document exports. An
internal design (`ComponentDetail`) can have its own `guides`, but not `alt`.

`kind` says what the tab holds: absent (or `"architecture"`) for boxes and connections, or `"sequence"` for a
sequence diagram. A sequence tab keeps `nodes: []` and its content in `sequence`, so code that walks nodes needs
no special case; files from before sequence tabs have no `kind` and open unchanged.

### `SequenceDiagram` (a sequence tab)

```json
{
  "participants": [
    { "id": "participant_a1", "label": "Customer", "shape": "actor" },
    { "id": "participant_b2", "label": "Orders Service", "colorKey": "microservice", "description": "Owns orders" }
  ],
  "steps": [
    { "id": "message_c3", "type": "message", "from": "participant_a1", "to": "participant_b2", "label": "Place order", "protocol": "REST" },
    { "id": "message_d4", "type": "message", "from": "participant_b2", "to": "participant_a1", "label": "Order number", "kind": "reply" },
    { "id": "note_e5", "type": "note", "over": ["participant_b2"], "text": "Retries twice" },
    { "id": "block_f6", "type": "block", "kind": "alt", "label": "Paid" },
    { "id": "message_g7", "type": "message", "from": "participant_a1", "to": "participant_b2", "label": "Track", "activate": true },
    { "id": "else_h8", "type": "else", "label": "Not paid" },
    { "id": "end_i9", "type": "end" }
  ],
  "numbered": false
}
```

| Field | Meaning | Default |
| --- | --- | --- |
| `participants` | Left to right. `shape` is `participant` (a box) or `actor` (a person); `colorKey` uses the same legend as components. | `participant` |
| `steps` | Top to bottom. A **message** goes `from` → `to` (the same id for a call to itself), with `label` (what's sent), `protocol` and `kind`: `call` (solid line, filled arrow), `async` (open arrow) or `reply` (dashed). A **note** sits `over` one participant, or spans the first and last of two. A message's `activate` starts a bar on the receiver and `deactivate` ends the sender's (Mermaid's `+`/`-`). **Frames** are markers in the same list, as Mermaid writes them: `block` (with `kind` `loop`, `alt`, `opt`, `par`, `critical` or `break`, and an optional `label`), `else` for each further part, and `end`. Loading pairs markers up (`balanceSteps`): a stray `else`/`end` is dropped and an open frame is closed at the bottom. | `call` |
| `numbered` | Number the messages 1, 2, 3… | `true` |

**No positions are stored:** `layoutSequence` (`sequence.ts`) works the picture out from the order, so a sequence
always reads top to bottom and never needs tidying.

### `DiagramNode`

| Field | Meaning |
| --- | --- |
| `type` | `"container"`, `"block"` (a component) or `"text"` (a text box). |
| `position` | Top-left corner. **Relative to the parent container** when `parentId` is set, otherwise canvas coordinates. This is React Flow's convention, kept so no conversion is needed when rendering. Whole pixels: drags, nudges and the X/Y fields round to them. |
| `size` | Width and height in canvas pixels, whole pixels, at least `MIN_NODE_SIZE` for the type (`layout.ts`). |
| `parentId` | The container a component sits in. Only components have one, and only containers can be parents. |
| `zIndex` | Optional stacking order. |
| `locked` | `true` when the shape can't be moved, resized or deleted (its own lock; its layer can lock it too). |
| `layer` | The id of one of the diagram's `layers`, or absent for none. One layer a shape. |
| `data` | `ContainerNodeData`, `BlockNodeData` or `TextNodeData`, told apart by `data.kind`. |

**Why `data.kind` as well as `type`:** TypeScript narrows unions by a field *inside* the object; `node.data.kind`
lets code that only has `data` (e.g. React Flow node components) know which kind it has. They always agree.

### `NodeDetails` (shared by both kinds)

`technology`, `owner`, `description`, `notes`, `alt` (alt text, read by screen readers on the canvas and put in the
solution document), all optional strings. Blank values are stored as `undefined` (the store's `updateNodeDetails`
converts them), so they don't appear in saved files. `fields` maps the diagram's field names to values (at most 500
characters each); empty values aren't kept.

### `ContainerNodeData`

`label`, optional `colorKey`, the details above, and `ContainerStyle`: `headerPosition` (`top` default, `bottom`,
`left`, `right`), `headerAlign` (`start` default, `center`, `end`), `outlineColor` (defaults to the category
colour, or grey), `outlineStyle` (`solid` default, `dashed`). Every style field is optional so defaults can change
without rewriting files.

### `BlockNodeData`

`label`, optional `colorKey` (undefined means *unassigned*: drawn white with a dashed border), the details,
`containerId` (mirrors `parentId`; kept for older code paths and the CSV), optional `icon` (a key from
`COMPONENT_ICONS` in `componentIcons.ts`, e.g. `"database"`; absent means none), and optional `detail`: the
component's internal design (L2). Files store the icon's **key**, so keys must never be renamed; labels and
drawings can change.

Optional `shape` says how it's drawn, after draw.io's Flowchart palette: `process` (a box, the default and never
written), `terminal` (a pill for a start or end), `decision` (a diamond), `data` (a parallelogram), `document`,
`database` (a cylinder) or `subprocess` (a box with double sides); or one of Visio's Basic Shapes: `ellipse`,
`triangle`, `hexagon`, `star`, `arrow` (a block arrow pointing right), `callout`, `cloud` or `note` (`BASIC_SHAPES`;
these don't make a tab a flowchart). `shapes.ts` holds each shape's meaning, usual size and outline. An unknown shape
is read as a box.

Optional look, all absent by default (`BlockTextStyle`): `textColor` (`#rrggbb`; absent picks black or white for the
fill), `fontSize` (8–96 px; absent 12), `bold`, `italic`, `outlineColor` (`#rrggbb`), `outlineStyle` (`solid` or
`dashed`; absent is solid, or dashed for a component without a category). `rotation` (`90`, `180` or `270`) turns a
drawn shape clockwise inside its box; the name stays upright. Rotate Left/Right also swaps the box's width and height
about its middle, so `size` is the turned box. A box or pill keeps no rotation.
`labelPlace` says where the name goes, as Visio's text block: inside at `top`, `bottom`, `left`, `right`, `top-left`,
`top-right`, `bottom-left` or `bottom-right`, or beside the shape at `outside-top`, `outside-bottom`, `outside-left` or
`outside-right` (absent: the middle). `labelOffset` (`{x, y}`, whole px) is how far it's moved from there, so it keeps
its side or corner when the box is resized (`layout/labelPlace.ts`).

**`ref` (one component, many views):** a component shown on several tabs or internal designs has the same `ref`
(a short id, letters, digits, `_` and `-`) on every copy. Its name, category, icon, technology, owner, description,
notes, link and fields are kept the same on all of them: after every edit, `syncLinkedComponents` copies them from the
copy that changed to the rest. Place, size, shape, look, layer, lock and internal design belong to each copy. Pasted,
duplicated and Ctrl+dragged copies, a duplicated tab and a version restored as tabs get no `ref`: they're new
components.

### `TextNodeData` (a text box)

A heading, caption or note written on the canvas: not a component, so it has no category, details, connections
or internal design. Like a component it can sit in a container (`parentId`, position relative to it), so a caption
moves with the container it labels. `label` holds the text **as written, line breaks included** (so search and compare
read it like a name); `legend` (`used` or `all`) makes it a **legend box**: the text is its title, and under it are the
legend's categories, those used on its canvas or all of them, drawn from the legend as it is now; `fontSize` (8–96 px, default 14), `align` (`left` default, `center`, `right`) and `bold` are
optional. Text boxes are left out of the component list (CSV) and the document's component tables.

`line` makes it a **free line** (Visio's Line tool), joined to nothing: `{ start, startMark?, endMark?, color?,
weight?, style? }`. It's drawn from the `start` corner of the box (`top-left`, `top-right`, `bottom-left`,
`bottom-right`) to the opposite one, 8 px in from each (`freeLine.ts`), so a level line is a box 16 px high. The marks,
weight and style are a connection's (below); `label` is its caption (often empty). Only the line takes clicks, not the
rest of its box.

```json
{ "id": "text_l2", "type": "text", "position": { "x": 40, "y": 300 }, "size": { "width": 216, "height": 96 },
  "data": { "kind": "text", "label": "", "line": { "start": "bottom-left", "endMark": "arrow", "style": "dashed" } } }
```

```json
{ "id": "text_k1", "type": "text", "position": { "x": 200, "y": 0 }, "size": { "width": 520, "height": 32 },
  "data": { "kind": "text", "label": "Order fulfilment flow", "fontSize": 20, "bold": true } }
```

### `ComponentDetail` (L2)

`{ nodes, edges? }`: the same shapes as a tab, minus id and name. **One level deep:** nodes inside a detail
never have their own `detail`. Absent until something is drawn in it, and removed again when emptied.

### `DiagramEdge` (a connection)

| Field | Meaning | Default |
| --- | --- | --- |
| `source`, `target` | Component ids **in the same canvas** (tab or internal design). Never a container, never the same id. | |
| `sourceSide`, `targetSide` | `top`/`right`/`bottom`/`left`: which handle the line attaches to. | React Flow picks |
| `autoSides` | `true`: the sides are set again to the facing ones whenever an end moves (`withAutoSides`). | Sides stay put |
| `label` | What flows, e.g. "Orders". | |
| `protocol` | How, e.g. "REST", "Kafka". | |
| `description` | Free text. | |
| `direction` | `forward` (arrow at target), `both`, `none`. | `forward` |
| `style` | `solid` or `dashed` (dashed is the usual convention for asynchronous calls). | `solid` |
| `shape` | `step` (right angles), `curved` or `straight`. | `step` |
| `bend` | `{ x, y }`: how far the line's middle is moved from where it's drawn by default, in canvas pixels. **Relative**, so the bend survives moving either component. Absent or `0,0` means no bend. | absent |
| `runs` | Numbers: how far each movable run of a right-angled (or routed) line is moved across itself, in canvas pixels, in order along the line (first and last runs excluded). **Relative**, like `bend`, which it replaces on the line. | absent |
| `labelOffset` | `{ x, y }`: how far the caption is moved off the middle of the line, in canvas pixels. **Relative**, so it moves with the line. | absent |
| `color` | `#rrggbb`: the line's colour (a comparison shown on the canvas draws over it). | absent: the theme's grey |
| `weight` | `thin` (1 px), `thick` (3 px) or `heavy` (4.5 px); dashes and arrowheads scale with it. | absent: normal, 1.75 px |
| `arrowhead` | `open`: open arrowheads instead of filled ones. | absent: filled |
| `startMark`, `endMark` | The mark at each end, chosen one by one (Visio's line ends): `none`, `arrow`, `open`, `hollow` (UML inheritance), `diamond` (composition), `diamond-open` (aggregation), `circle`, and the crow's foot set `one`, `only-one`, `zero-one`, `many`, `one-many`, `zero-many` (`lineEnds.ts`). They win over `direction` and `arrowhead`; a choice those can say (an arrow at the end, at both ends, none) is written as them instead. **Reversing a line keeps them as start and end**, so they swap round as an arrow does. | absent: from `direction` and `arrowhead` |
| `sourceAt`, `targetAt` | 0–1: where along its side the end joins (0 left or top, 1 right or bottom), set by dropping an end on a side (exact, settling on an eighth within a few pixels of one). A glued end doesn't take part in spreading lines apart, and the line stops following the facing sides (`autoSides`). | absent: the middle |
| `runsShape` | The shape of line `runs` and `endRuns` were made for: its runs in order, `h` (across) or `v` (up and down), e.g. `hvh`. They're only applied while the line has that shape. | absent: applied when their count fits |
| `endRuns` | Two numbers: how far the first and last runs are moved across themselves, in canvas pixels; a 16 px stub stays square to the box's side (a line of one run uses the first). **Relative**, like `runs`. | absent |

## Example file

```json
{
  "schemaVersion": 1,
  "id": "diagram_k3j9x0a1",
  "name": "Payments platform",
  "legend": [
    { "key": "microservice", "label": "Microservices", "color": "#1f7a4d" },
    { "key": "third-party", "label": "3rd Party Systems", "color": "#e5e7eb" }
  ],
  "sections": [
    {
      "id": "section_a1b2c3d4",
      "name": "Current",
      "nodes": [
        {
          "id": "container_q1w2e3r4", "type": "container",
          "position": { "x": 80, "y": 80 }, "size": { "width": 320, "height": 220 },
          "data": { "kind": "container", "label": "Core Platform" }
        },
        {
          "id": "block_z9x8c7v6", "type": "block", "parentId": "container_q1w2e3r4",
          "position": { "x": 16, "y": 40 }, "size": { "width": 140, "height": 56 },
          "data": {
            "kind": "block", "label": "Orders", "colorKey": "microservice",
            "containerId": "container_q1w2e3r4", "technology": "Java",
            "detail": {
              "nodes": [
                { "id": "block_in000001", "type": "block", "position": { "x": 0, "y": 0 },
                  "size": { "width": 140, "height": 56 },
                  "data": { "kind": "block", "label": "Orders API", "containerId": null } }
              ]
            }
          }
        },
        {
          "id": "block_p0o9i8u7", "type": "block",
          "position": { "x": 520, "y": 120 }, "size": { "width": 140, "height": 56 },
          "data": { "kind": "block", "label": "Stripe", "colorKey": "third-party", "containerId": null }
        }
      ],
      "edges": [
        { "id": "edge_m1n2b3v4", "source": "block_z9x8c7v6", "target": "block_p0o9i8u7",
          "label": "Payments", "protocol": "REST" }
      ]
    }
  ],
  "activeSectionId": "section_a1b2c3d4",
  "createdAt": "2026-10-20T09:00:00.000Z",
  "updatedAt": "2026-10-20T09:30:00.000Z"
}
```

## Invariants

The store and the validator together keep these true. Code may rely on them.

1. A diagram has at least one section, and `activeSectionId` names one of them.
2. Node ids are unique within their canvas (a tab, or one internal design). Section ids are unique.
3. A `parentId` names a **container in the same canvas**. Components, text boxes and containers can all have one,
   so containers nest to any depth, but never (through others) inside themselves. A file is read with each
   container before what's inside it.
4. A component's `data.containerId` equals its `parentId` (or `null`).
5. Every edge joins two different components (or containers) that exist in the same canvas, never a text box. Deleting a component deletes its
   edges (`withoutDanglingEdges` in the store).
6. `colorKey`, when set, names an entry in `legend`. Removing a legend entry unassigns it everywhere, including
   inside internal designs.
7. Internal designs are one level deep and never empty (an emptied one is removed).
8. Colours are `#rrggbb`.
9. A sequence tab has `kind: "sequence"`, `nodes: []` and a `sequence`. Participant and step ids are unique within
   it; every message names participants that exist; every note is over one or two of them. Removing a participant
   removes its messages (`removeParticipant`). Removing a legend entry recolours participants too. Frame markers
   pair up: every `block` has one `end` after it, and an `else` is only inside an open frame (`balanceSteps`
   repairs files; removing any marker removes the whole frame, keeping what was inside).

## Ids — `createId()` in `src/lib/diagram/factory.ts`

`${prefix}_${8 random base-36 characters}`, e.g. `block_k3j9x0a1`. **Why not UUIDs:** shorter, readable in a
saved file, and ids only need to be unique within one diagram, not globally. Copies always get fresh ids
(paste, duplicate, duplicate tab, templates).

`factory.ts` also builds blank sections and diagrams (`createBlankDiagram` copies `DEFAULT_LEGEND` so editing one
diagram's legend never changes the defaults) and `defaultLabel(type)` ("Untitled" / "Untitled Container" / "Text"),
used whenever a name is left blank.

## How files are read — `validate.ts`

`parseDiagram(input)` turns anything (a parsed file, an old `localStorage` entry) into a diagram the editor can
render safely. It returns `{ diagram, fixes }`, where `fixes` are human-readable notes about every repair,
shown to the user in a warning toast.

**Why repair instead of reject:** a file that is mostly fine (one bad connection, a missing size) should open.
Rejecting it would leave the user with no way to recover their work. Only input that isn't a diagram at all
throws `DiagramFileError`, whose message is shown to the user.

### When a file is rejected

| Input | Message |
| --- | --- |
| Not an object | "That file isn't a Building Block diagram." |
| `schemaVersion` is a number greater than 1 | "That diagram was made by a newer version of Building Block." |
| `schemaVersion` isn't `1`, or `sections` isn't an array | "That file isn't a Building Block diagram." |
| Not valid JSON (in `parseDiagramFile`) | "That file isn't a valid JSON file." |

### What is repaired, and how

| Part | Rule | Fix note |
| --- | --- | --- |
| Legend missing | Use the default legend. | "The legend was missing…" |
| Legend entry without a key, with a duplicate key, or without a valid colour | Dropped. | "Skipped N invalid legend entries." |
| Colour `#abc` | Expanded to `#aabbcc` (valid CSS, so accepted silently). | — |
| Node without an id or with an unknown type | Dropped. | "skipped N items that couldn't be read" |
| Duplicate node id | Later one dropped. | "skipped N duplicate items" |
| Missing or non-numeric label, position or size | Defaults: label "Untitled"/"Untitled Container", position 0,0, size 160×56 (component) or 320×220 (container). | "filled in or corrected… for N items" |
| Size above 10,000 or position beyond ±100,000 | Capped. Larger values would stall rendering and export. | same note |
| Detail fields (`technology` etc.) | Kept if text (numbers converted), trimmed; blanks dropped. | — |
| `colorKey` not in the legend | Dropped (the node becomes unassigned). | — |
| `icon` not a built-in key or a well-formed `custom-…` key, or on a container | Dropped. | "removed N icons this version doesn't have" |
| `icon` naming one of the diagram's own icons that isn't in `icons` | Dropped. | "Removed N icons from components: the pictures weren't in the file." |
| Connection `color` not `#rgb`/`#rrggbb`, `weight` not thin/thick/heavy, `arrowhead` not `open`, a mark not in the list, `sourceAt`/`targetAt` outside 0–1 (or exactly 0.5) | Dropped (defaults apply). | — |
| Component `shape` not one of the flowchart or basic shapes; `textColor`/`outlineColor` not `#rrggbb`; `rotation` not 90/180/270 | Dropped (drawn as a box, or the usual look). `fontSize` is kept to 8–96. | — |
| Component `labelPlace` not in the list, or `labelOffset` without two numbers | Dropped (the name is in the middle, or exactly at its place). | — |
| Free line (`line`): `start` not a corner | Read as `top-left`; bad marks, colour, weight or style dropped. | — |
| Text box: text kept as written (line breaks too, up to 10,000 characters); `fontSize` rounded and kept to 8–96; `align` not `center`/`right`, or `bold` not `true` | Dropped (defaults apply). Size defaults to 160×32. A `parentId` that isn't a container is removed, as for a component. | — |
| Section `look` (written by one earlier version for a draw.io look) | Ignored. | — |
| Container style values not in the allowed lists | Dropped (defaults apply). | — |
| `parentId` naming something that isn't a container, or a container having a parent | Parent removed; position converted to canvas coordinates so the node stays where it was on screen. | "took N items out of a container…" |
| Connection not joining two different, existing components (a text box doesn't count); duplicate id; missing id | Dropped. | "skipped N connections that didn't join two components" |
| `edges` present but not an array | All dropped. | "skipped connections that couldn't be read" |
| Connection `shape` not in the list, or `bend` without two numbers | Dropped (defaults apply); a `bend` is capped at ±100,000. | — |
| Connection `runs` not a list, or all zero | Dropped. Values that aren't numbers become 0; each is rounded and capped at ±100,000; at most 32 are kept. | — |
| Connection `labelOffset` without two numbers, or `0,0` | Dropped. Each is rounded and capped at ±100,000. | — |
| Connection `runsShape` not 1–40 letters `h`/`v` | Dropped. | — |
| Connection `endRuns` not a list of two, or both zero | Dropped. Values that aren't numbers become 0; each is rounded and capped at ±100,000. | — |
| `detail` that isn't an object | Ignored. | "skipped the internal design of X, which couldn't be read" |
| `detail` nested inside a `detail` | Removed (one level deep). | "removed N internal designs nested inside an internal design" |
| Empty `detail` | Removed. | — |
| Duplicate section id | Given a new id. Tabs and undo key on section ids. | — |
| No sections | One blank section. | — |
| `activeSectionId` not found | First section. | — |
| `activeDetailId` not a component in the active section | Dropped (opens at L1). | — |
| Missing `id`, `name`, `createdAt`, `updatedAt` | New id; "Imported diagram"; now. | — |
| Sequence step of an unknown type, a frame with an unknown `kind`, or a message naming a missing participant | Dropped. `activate`/`deactivate` kept only when `true`. | "skipped N steps that couldn't be read…" |
| Sequence frame markers that don't pair up (an `end` or `else` with no frame open, a frame never closed) | Stray markers dropped; open frames closed at the bottom (`balanceSteps`). | "paired up the starts and ends of loop/alt/opt frames" |

**Trap — trusting the file's shape:** the parser never spreads raw objects into the diagram. Every field is read
explicitly and checked (`text()`, `finite()`, `oneOf()`, `hexColor()`), so unexpected keys (including
`__proto__`) can't sneak into the store, and a hostile file can't inject markup (React escapes text, and SVG
export escapes it again).

The rules are covered by `tests/lib/diagram/validate.test.ts`, `tests/lib/diagram/detail.test.ts`,
`tests/lib/diagram/textBox.test.ts`, `tests/lib/diagram/sequence/sequenceFrames.test.ts` and
`tests/templates/flowchart.test.ts` (shapes and flowchart tabs).
