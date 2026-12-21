# 17. Decision log

Each entry: the situation, what we decided, what else we considered, and what follows from it. Newest concerns are
not necessarily last; entries are grouped by area. Add an entry when you make a decision someone might later
want to reverse.

---

## Product and data

### No server; the user's file is the only copy

- **Context:** architects draw internal systems; uploading them needs security approval.
- **Decision:** no backend, no accounts, no diagrams in browser storage. Open/Save a `.json` file like draw.io's
  device storage.
- **Alternatives:** cloud storage with accounts (blocked by security reviews, needs a backend); keeping diagrams in
  `localStorage` (what earlier versions did: invisible copies on shared machines, lost when storage is cleared, and
  "is my work saved?" was unclear).
- **Consequences:** reloads lose unsaved work, so every exit path warns (principle 3); autosave only where the File
  System Access API can write in place; the legacy page migrates old browser copies out.

### Visio parity without a server (December 2026)

- **Context:** the goal is everything Visio Plan 2 offers ([parity](20-visio-parity.md)). Some of it (co-authoring,
  share links, live data, Teams, Power BI) is built on Microsoft's cloud.
- **Decision:** **store nothing, anywhere.** No backend, no accounts, no database, no relay that sees diagrams. Those
  features are matched only in ways that keep the diagram in the user's file, browser and hands: a share link that
  carries the diagram in the address's `#` part (browsers never send it to the server), merging a reviewer's copy
  (built), re-importing a spreadsheet instead of a live link, and open file formats instead of Office integrations.
- **Alternatives:** a Team plan with cloud storage and real-time co-authoring (needs a server holding diagrams);
  peer-to-peer co-authoring over WebRTC (still needs a signalling server, and corporate networks often block it).
  Both are rejected for now, not for ever: revisit only with a new entry here, a new privacy notice and a security
  review.
- **Consequences:** phase 4 of the parity plan becomes these no-storage versions; any feature that would send a
  diagram anywhere is out of scope. Reviews should reject code that uploads, stores or relays diagram content.

### Repair files instead of rejecting them

- **Decision:** `parseDiagram` fixes what it can and reports each fix; it only throws for input that isn't a
  diagram at all.
- **Why:** a file with one bad connection is still the user's work. Rejecting it would leave them stuck.

### Ids are short random strings, unique per diagram

- `prefix_8chars` is readable in files and diffs. Global uniqueness isn't needed; copies always get new ids.

---

## State and undo

### Zustand, readable outside React

- **Alternatives:** React context (re-renders everything, not readable from plain functions), Redux (more code).
- **Why:** keyboard handlers, exports, the file module and the editor error page all need `getState()` outside
  React, and the editor error page must still reach the diagram after React has crashed.

### Undo stores whole immutable diagrams

- **Alternatives:** command pattern with inverse operations, or patches.
- **Why:** diagrams are small; snapshots make undo exact with no inverse logic to get wrong, and the same identity
  makes dirty tracking an `!==` check.

### Coalesce bursts into one undo step

- Drags, typing and colour-picker drags fire dozens of updates; a coalesce key plus an 800 ms window turns each
  burst into one step. **Sorted ids** in `historyKey` so the drag and its re-parent share a key.

### Undo restores the exact earlier object

- **Before:** undo made a copy with a new `updatedAt`, so undoing back to the saved state still showed "Unsaved
  changes".
- **Decision:** `restore()` puts back the same object. Undo-to-saved is clean.

### Navigation is not an edit

- **Before:** switching tabs created a new diagram object, so it showed "Unsaved changes" and triggered autosave.
- **Decision:** dirty tracking compares every top-level field except `activeSectionId` and `activeDetailId` by
  identity; tab switches and opening an internal design aren't undo steps.
- **Alternative:** keeping navigation outside the diagram. Rejected because files should reopen where they were
  saved, and undo should return to the tab where a change happened.

### No-op edits aren't recorded

- Renaming to the same name (or clicking into a label and away) used to add an undo step. `updateNodeLabel` and
  `renameSection` now return the state unchanged.

---

## Canvas and layout

### React Flow, controlled by the store

- **Why React Flow:** pan/zoom, drag, resize, selection, handles and minimap would be months of work.
- **Why controlled:** one source of truth makes undo, autosave and dirty tracking cover every change.

### Keep React Flow's node objects, and mount only what's on screen

- **Problem:** dragging on big diagrams ran at 3–7 fps (1,000–2,000 components a tab). Every frame handed React Flow a
  new object for every node without `measured`, so it forgot where every node's connection dots were: every
  connection on the tab unmounted and remounted (about 5,000 SVG elements a frame), measuring its label each time.
  Each container also scanned every node to find how far its contents reach.
- **Decision:** `toFlowNodes` reuses a node's flow object while it's unchanged and gives its size as `measured`;
  `fromFlowNodes` keeps unchanged diagram nodes (so undo history shares them); `contentExtents` works out every
  container's contents in one pass per nodes array; the canvas sets `onlyRenderVisibleElements`.
- **Consequence:** off-screen nodes aren't in the DOM, so export turns full rendering on while it pictures the canvas
  (`useRenderEverything`) and waits for the nodes and connections to be on the page, not for React Flow's
  measurements (sizes are known up front now).

### Containers nest in containers

- **Before:** one level only (L0 groups systems into domains; deeper structure was left to L2).
- **Decision:** containers can sit in containers, any depth. People group by more than one thing at once (a region
  holding accounts holding VPCs; a domain holding sub-domains), and L2 is about what one component is made of, not
  how the landscape is grouped.
- **How:** positions stay relative to the direct parent; `absolutePosition` adds up the chain. Every function that
  could make a box poke out grows its container and then each one around it. A drop never puts a box into
  anything moving with the drag, so a container can't end up inside its own contents; the validator breaks any
  loop a file has. React Flow needs parents listed first, so `toFlowNodes` orders containers with `parentsFirst`.

### Components can leave containers

- **Before:** nested nodes had React Flow's `extent: "parent"`, which clamps them inside their parent while dragging,
  so a component could never be dragged out, and cut/paste put it back in the same container.
- **Decision:** no `extent`; when a drag ends, `dropIntoContainers` puts each component in the top-most container
  under its **centre**, or none, clamped clear of the header, growing the container.
- **Why the centre:** "any overlap" made leaving impossible (it still overlaps while you drag it out) and made
  components jump into neighbours they barely touched.
- **Consequence:** while dragging, a component can be drawn outside its container; it settles on drop. Resizing a
  component past its container's edge now grows the container (the clamp used to prevent that).

### Arranging respects containers

- **Before:** aligning a container with its own component moved the component twice; aligning a nested component
  with an outside one put it outside its container while still "inside" it.
- **Decision:** selected containers carry their children; results settle with `dropIntoContainers`, the same rule
  as dragging.

### Paste and duplicate grow containers

- Same principle: containers never clip their components.

### Shortcuts aren't blocked by focused buttons

- **Before:** the shortcut handler ignored keys while a `<button>` had focus, so Ctrl+Z did nothing right after
  clicking Undo.
- **Decision:** only text inputs, `contenteditable`, dialogs and menus suppress shortcuts.

---

## Files and saving

### Guard the start pages, not just the editor

- **Context:** the App Router can't intercept the browser's Back button, and `beforeunload` doesn't fire for
  client-side navigation. After Back, the diagram is still in memory.
- **Decision:** `/diagrams` and `/templates` run the same Save / Don't save / Cancel guard (`useUnsavedGuard`)
  before replacing the diagram.

### Two-step "Saved — Open…"

- **Context:** browsers only show file pickers right after a click, and Chrome consumes that permission when a
  picker opens. "Save as (picker) then Open (picker)" from one click failed.
- **Decision:** when saving needed its own picker, the dialog asks for one more click to open.

### Revoke download URLs after 60 seconds

- Safari can still be starting a download after `click()` returns; revoking immediately could break it.

### Sanitise file names

- Remove characters Windows/macOS forbid, avoid Windows reserved names, keep accented letters, cap length.

---

## Levels

### The roadmap is computed from the code

- `levels.ts` lists the store actions each level needs; shipping them flips the landing page. No hand-edited
  status to forget.

### L2 lives inside the component, one level deep

- **Alternatives:** separate linked diagram files (break on rename/move; browsers can't open a linked file without
  a picker), or unlimited nesting (rarely needed, complicates navigation).
- **Decision:** `BlockNodeData.detail = { nodes, edges }`, one level, absent until used.
- **Consequence:** files with large internal designs grow; copying a component copies its design.

### Sequence diagrams are a kind of tab, offered as a template

- **Alternatives:** a separate kind of file (can't sit beside the L0 it explains), or a sequence behind each
  connection (limited to the two ends).
- **Decision:** `DiagramSection.kind = "sequence"` with the content in `sequence`, `nodes` left empty. Offered as
  the "Sequence diagram" template and as "Sequence" next to "Add tab". Participants are free-standing but take
  legend colours, so they read like the components they stand for.
- **Layout is computed, not stored:** messages are ordered steps, so positions would only drift out of order.

### Import draw.io for architecture, Mermaid for sequences

- **Why split by type:** draw.io files carry positions, containers and colours, so architecture keeps its layout;
  Mermaid flowcharts have no positions and would need an auto-layout step. Mermaid's `sequenceDiagram` is how most
  people already write sequences, and maps directly onto steps.
- **Lossy on purpose, and says so:** nested containers are lifted (draw.io import still keeps one level), groups dissolved, free text and
  loose arrows left out, Mermaid's colour boxes (`rect`, `box`) dropped (their `loop`/`alt`/`opt` frames are kept,
  since [sequence frames](#sequence-tabs-live-like-mermaid-with-frames-and-editable-without-code)). Each import
  lists what it changed in its toast.
- **Fill colours become "Imported #…" categories** rather than matching default categories by colour, which would
  give shapes a meaning nobody chose. A later import reuses them.
- **Our own XML reader** (`xml.ts`), not DOMParser: imports then run the same in the browser and in unit tests.
- **Everything goes through `parseDiagram`** afterwards, so an import can never break an invariant.

### Sequence tabs as Mermaid code too

- People who write sequences in Mermaid can edit a tab as code beside the sheet, and copy or download it. The code
  is the left panel on sequence tabs (replacing the participant palette), and the sheet is drawn in Mermaid's look,
  so a sequence tab reads as Mermaid rather than as another architecture canvas. It's one
  model with two views: the code is generated from the sequence and applied back to it (one undo step), not stored.
- **Applying keeps what Mermaid can't say** (colours, descriptions, links to components) by matching participants by
  name. **Protocol** has no Mermaid syntax, so it's written in brackets after the message, as the sheet shows it;
  only the code view reads brackets back as a protocol (imports from elsewhere keep them in the text).

### Sequence tabs: live like Mermaid, with frames, and editable without code

- **Context:** the sheet looked like Mermaid but didn't work like it. Code waited for Apply, `loop`/`alt`/`opt`/`par`
  blocks were flattened on the way in and activations dropped, and without code there was no way to add a second
  participant, rename anything, or see a step's details: the right panel had been taken away in favour of the code.
- **Decision:** the code is **live** (the sheet redraws as you type, a burst is one undo step) and highlighted with the
  reader's own patterns. **Frames are kept** as `block`/`else`/`end` markers in the step list, the way Mermaid writes
  them, rather than as nested steps: order, moving, undo and the code stay one flat list, and `balanceSteps` repairs
  markers that don't pair up. **Activations** are `activate`/`deactivate` flags on messages (Mermaid's `+`/`-`).
  The **details panel is back** on the right, beside a toolbar and editing in place on the sheet, so the code is one
  way to edit a sequence, not the only one. This replaces the earlier choice of the code as the only editor.
- **Alternatives:** nested steps for frames (cleaner tree, but every helper, the move keys and the code mapping would
  need to walk it); keeping Apply (safer against half-typed lines, but unlike Mermaid; half-typed lines are just
  skipped and shown in red, and unreadable text is never thrown away).
- **Consequences:** a half-typed name can briefly add a participant that goes again when the line is finished, and a
  participant renamed in the code still loses its colour and link (matching is by name). Colour boxes (`rect`, `box`)
  aren't kept.

### "The active section" means the active view

- Making `getActiveSection` return an internal design when one is open made every existing action work at L2
  without touching them. View objects are cached so selectors stay stable.

---

## Export

### A dialog instead of a menu

- **Context:** people wanted "one file or many, as they like", across formats and views.
- **Decision:** a dialog with formats (multi-select), views, style and one-file/separate, plus a summary of exactly
  what will download. Choices are remembered.

### Pictures from the live page

- **Alternative:** re-implementing the diagram in canvas or SVG drawing code (two renderers to keep identical).
- **Decision:** `html-to-image` on the real React Flow DOM, at zoom 1, stepping through views and switching the theme
  while rendering.
- **Consequence:** exports briefly change what's on screen; colours that come from CSS variables don't survive, so
  edge colours are explicit.

### Cap canvas size for iOS

- iOS Safari silently produces blank canvases above ~16.7 MP; `exportPixelRatio` keeps under it.

### ZIP without a dependency

- **Alternatives:** JSZip or fflate.
- **Decision:** a ~100-line store-only writer. PNG/PDF don't compress further; no dependency to audit or update.
  Tested against `unzip` and Python's `zipfile`.

### Protect CSVs against formula injection

- Shared files mean exported labels come from other people; prefix risky cells with `'`.

---

## Privacy and UI

### Consent gate on app pages, versioned, stored locally

- **Decision:** accept once on `/diagrams`, `/templates`, `/editor`; stored with the notice version; withdrawable;
  public pages stay open. Forms ask separately and record what was agreed.
- **Why local:** there's no server to record it on, and nothing personal is collected by the app itself.

### Forms through configurable providers

- No backend, so the waitlist form POSTs to a URL set at build time. Unset means fully offline.
- The contact page gives an email address instead of a form (October 2026): people write from their own email, so
  no form provider holds their details, and there's nothing to set up beyond the address.

### Visit counts from Cloudflare Web Analytics, not an admin page in the app

- **Need:** see how many people use the site. **Constraint:** no server-side storage, and the host wasn't chosen
  yet. **Decision:** Cloudflare Web Analytics: free, cookieless, no personal data kept, works on any host; the
  dashboard is the admin view. Loaded only with a token, only in production, and not for GPC or Do Not Track.
- **Alternatives:** our own counts and `/admin` page (needs a server and a database); a third-party script with its
  own login (Plausible, Umami, GoatCounter). The privacy notice and consent text no longer say "no analytics".

### A plans page before anything is for sale

- **Update, November 2026:** Pro and Team are now sold to companies and enterprises directly (`status:
  "contact-sales"`): no public price, *Contact sales* opens `/contact?plan=<id>`. **Why:** the buyers are
  organisations whose needs (team size, live sharing, branding) set the price, and talking to them first avoids
  building payments, accounts and invoicing before there are customers. Self-serve checkout is still one config change.

- `/pricing` shows Free today and planned paid tiers as *Coming soon*, from `src/lib/site/plans.ts`, with *Notify me* on
  the waitlist. Launching a plan is a price, a status and a payment link in that file; no payments code until then.
- **Real-time editing together is a Team feature.** It needs a server to relay changes between people, which
  principle 1 (no server) rules out for everyone else. **Decision:** list it on the paid Team plan as an opt-in that
  only applies to diagrams a team chooses to share live; Free and Pro keep working with files on the device only.
  Building it means updating the privacy notice (and `PRIVACY_VERSION`) for the diagrams that go through the server.

### One toast system with writing rules

- Errors stay until dismissed, repeats replace, timers pause on hover/focus, success names the file.

### A named colour palette

- Native colour inputs gave no guidance; categories ended up with near-identical colours. A curated, named palette
  marks colours already used, with custom colours still available.

### Collapsible panels with rails

- Collapse buttons sit on each panel's first title line; a collapsed panel leaves a 40 px rail with the expand
  button, so there is always a way back.

### Text colour on a colour by WCAG contrast

- A brightness cut-off put light text on mid tones (goldenrod, rose) at about 3:1. `readableTextOn` now picks
  whichever of dark or light text has more contrast, so every default legend colour reads at 4.5:1 or better
  (tested), and the start page and template previews use it too. The technology line isn't faded any more: at 75%
  it fell below 4.5:1; its smaller size sets it apart.

### The tab list holds only tabs

- Screen readers expect a tab list to contain tabs. Rename, duplicate and delete for the open tab, and adding or
  comparing tabs, sit in a "Tab actions" group just after the tabs, rather than inside the open tab.

---

## Operations and security

### Maintenance via the proxy: rewrite with 503

- Rewrite keeps the requested URL so the page can reload into it; 503 on every page (including `/maintenance`) is
  what the page polls for; the bypass token becomes an HttpOnly cookie and leaves the URL.

### A nonce-based Content-Security-Policy, with pages rendered per request

- **Context:** clickjacking, sniffing, referrer and permissions headers were set; scripts weren't restricted, so any
  HTML-injection bug (say, in a future import path) would run code. Next.js and `next-themes` write inline scripts.
- **Decision:** the proxy sets `script-src 'self' 'nonce-…' 'strict-dynamic'` with a fresh nonce per request, and
  every page renders per request so Next.js can put that nonce on its scripts (see
  [Security](14-security.md#content-security-policy)).
- **Alternatives:** `'unsafe-inline'` scripts (keeps pages static, but an injected script runs, which is what the
  policy is for); Next.js's experimental SRI (covers bundled scripts only, so the inline ones would still be
  blocked); hashing each page's inline scripts after the build (fragile, custom tooling).
- **Consequences:** pages are no longer pre-rendered; a few ms of server rendering per page view. Styles keep
  `'unsafe-inline'` (React's `style` attributes). Each new external origin must be added in `src/lib/site/csp.ts`.
  HSTS (host-dependent, hard to undo) is still left for later.

### Reusing your own work without storing anything

- **Need:** reuse a legend, a layout and a logo across diagrams (the Pro ideas on `/pricing`). **Constraint:** the app
  keeps nothing in the browser ([principle 1](01-product-and-principles.md)). **Decision:** everything reusable is a
  file the person owns: a legend file, a diagram file opened **as a copy** from `/templates`, and branding stored in
  the diagram file itself.
- **Alternatives:** a template library in `localStorage` (what earlier versions did, and removed); a separate branding
  file (one more file to carry around). Version history is not built: it needs a file-format decision of its own.

### Comments and history live in the file

- **Need:** review comments and version history (the Team and Pro ideas on `/pricing`). **Constraint:** no server, no
  copy in the browser. **Decision:** both are optional fields in the diagram file (no `schemaVersion` bump). Comments
  are merged from a reviewer's copy by id, additively. Checkpoints are full copies, limited to 20.
- **Alternatives:** a shared service (needs accounts and a server); storing deltas for history (smaller files, but a
  harder format to repair and to read in git diffs). **Known trade-off:** deleting a component leaves its comments in
  memory until the file is next opened, when they are dropped with a note.

### Tests in `tests/`, mirroring `src/`

- Keeps shipped code and tests apart; imports use `@/`.

### Text boxes are a node type of their own

- **Context:** there was no way to write a heading, caption or note on the canvas; people misused components.
- **Decision:** `DiagramNode.type = "text"` with `TextNodeData` (text in `label`, font size, alignment, bold). Not
  a component: no category, details, connections or internal design, and left out of the component list. It can sit
  in a container (first it couldn't, so captions were left behind when a container moved).
- **Alternatives:** a component with a "text" variant (would have shown up as a component in the CSV, the document
  and the checks, and could be connected); comments (attached to things, not placed on the canvas).
- **Consequences:** every place that branches on node type had to decide what a text box means (exports, search,
  describe, compare, validation). Keeping the text in `label` meant search and compare needed no special case.

### Pixel-exact moves with snapping to other boxes, instead of a grid

- **Context:** the 8 px grid and 8 px nudges made it impossible to line boxes up exactly or see how far apart they were.
- **Decision:** no grid snap. Positions and sizes are whole pixels; drags snap to other boxes' edges and middles
  (within 6 screen px) and show the guides, the gaps in px and the position; arrow keys move 1 px (Shift 10); the
  details panel has X/Y/W/H fields; Alt + hover measures between two boxes. Alt while dragging turns snapping off.
- **Alternatives:** keep the grid and add guides (two snapping systems fight each other); a 1 px grid with no guides
  (exact, but nothing to line up against).
- **Consequences:** older diagrams on the 8 px grid stay where they are. Box-to-box snapping is relative, so it
  works at any zoom.

### Resizes snap to other boxes too, and resize controls look unlike connection dots

- **Context:** user testing (November 2026): resizing a block gave no sense of its size next to other blocks, and
  people grabbing an edge to resize often caught the connection dot in its middle and drew an arrow instead (React
  Flow's edge control is 1 px wide; the dot is 10 px).
- **Decision:** resizes snap as drags do: moving edges to other boxes' edges and middles, and to the same width or
  height as another box, with pink size markers on the matching boxes (Alt turns it off). Corners are white squares;
  each edge has a 9 px grab strip; the round blue dot keeps the middle of the side and a crosshair cursor. Connection
  dots and quick-add arrows hide during a resize, and resize controls hide while a connection is drawn.
- **Alternatives:** move connection dots off the edge (would break where existing lines attach); resize only from
  the corners (edges are what people reach for); a "match size" button (exists as Same width/height, but isn't
  where the hand is).

### Flowcharts in the app's own look

- **Context:** a draw.io look was built for flowcharts (outlined shapes, square boxes, black lines, a line grid, a
  per-tab **Look** switch in the Diagram panel), then judged unwanted: the app should look like itself everywhere.
- **Decision:** one look. The Flowchart template uses the app's palette (Mint, Sky, Butter, Rose); draw.io stays the
  inspiration for editing (shapes and quick add), not for drawing. The look switch, `DiagramSection.look`, draw.io's
  palette row and its outline colours were removed; a `look` in a file from that version is ignored.
- **Consequences:** quick add needed a new trigger: it shows on tabs with flowchart shapes (`isFlowchart`).

### Quick add and following sides on every tab, as in Visio

- **Context:** asked for after comparing with Visio: architecture tabs had no one-step way to add a connected
  component, and a connection's sides were fixed when drawn, so moving a component left lines looping round it.
- **Decision:** the quick-add arrows show on every tab, and can be dragged onto a component to connect it or onto
  the canvas to place the new one. Connections drawn onto the facing sides follow their components (`autoSides`);
  ones drawn to other sides keep them. This replaces the earlier "quick add only on flowchart tabs", whose reason
  (changing how L0 is edited without being asked) no longer holds.
- **Consequences:** files from before keep fixed sides; the details panel's *Sides* switch turns following on.

### Flowchart editing modelled on draw.io

- **Context:** a draw.io-styled flowchart still had to be built box by box and line by line.
- **Decision:** components have an optional `shape` from draw.io's Flowchart palette (process, decision, start/end,
  data, document, database, subprocess), offered in a palette section and the details panel; on a tab with flowchart
  shapes, a shape shows draw.io's blue quick-add arrows, which add a connected shape that way in one step. Shapes are data in
  `shapes.ts` (an SVG outline each), so canvas, palette, picker and previews draw the same thing.
- **Alternatives:** separate node types per shape (every branch on node type would multiply); quick add on every
  tab (changes how L0 architecture is edited without being asked); a per-tab flowchart switch (one more setting,
  when the shapes already say it's a flowchart).
- **Consequences:** a shape is how a component is drawn, not what it is, so flowchart steps are still components and
  appear in the component list. The checks treat a canvas with flowchart shapes as a process: they don't ask its
  steps for owners or its lines for protocols (which flagged every step of the Flowchart template).

### A sequence diagram counts as something to lose

- **Context:** reloading a new sequence diagram lost it with no warning. `hasContent` counted nodes, and sequence tabs
  keep `nodes` empty, so a sequence-only diagram looked empty: no warning, no unsaved status, no recovery copy.
- **Decision:** `hasContent` counts sequence participants and steps too. When someone leaves with unsaved changes,
  the recovery copy (if on) is written that moment, otherwise a session flag (no diagram content) lets the start page
  say what happened and offer recovery copies.
- **Alternatives:** recovery copies on by default (keeps a diagram in the browser without asking, against principle 1).
- **Consequences:** principle 3 (never lose work silently) holds for every kind of tab. Any future content stored
  outside `nodes` must be counted in `hasContent` too (noted in the how-to).

### One page width for the public pages

- **Context:** the start and templates pages were 770–850 px wide and the landing page 1,150 px, leaving most of a
  wide screen empty and edges that didn't line up between pages.
- **Decision:** `max-w-7xl` (1,280 px) for the landing, start and templates pages, their headers and the footer;
  grids that add columns as the screen widens; reading pages stay narrow.
- **Alternatives:** full-width (lines and cards get too wide to scan); per-page widths (the old drift).
- **Consequences:** template cards share a 16:10 preview frame so rows line up.

### Lines go around components, curve by default, and take a component dropped on them

- **Context:** drawing and arranging lines felt less smooth than Visio: the line drawn while dragging jumped into a
  different shape when let go, lines had to be dropped on a 10 px dot, lines ran through boxes in the way, and
  putting a step between two connected components meant deleting the line and drawing two.
- **Decision:** the line drawn while dragging is the connection it becomes; letting go on a component connects to it
  and on empty canvas adds a connected one; new connections are curved (right angles on flowcharts); a line that
  would cross another component is routed around it (`layout/avoid.ts`); a component dropped on a line goes in the
  middle of it. See [connections](09-connections-and-internal-designs.md#l1--connections).
- **Alternatives:** a routing library (libavoid and the like: a large dependency for what a small grid search does);
  routing every line (changes lines nobody touched); splitting a line under any moved component (surprises while
  rearranging wired-in components).
- **Superseded in part:** new connections are right-angled again, not curved (see the next entry).
- **Consequences:** replaces the earlier "no automatic obstacle avoidance" call: only lines that already cross a
  component change. Connections saved before keep right angles. Routes aren't saved, so a file's look still depends
  only on components, sides, shapes and bends.

### Lines move like Visio's: grab any run, right angles by default, one undo per drag

- **Context:** after routing and curved lines, moving a line still felt less smooth than Visio: a line only moved
  from small handles after it was selected, most new lines were curved and had no runs to grab, the first and last
  runs (and so every L-shaped line) couldn't move, a run couldn't be lined up without hunting for the pixel, nothing
  showed what a drag would take, the ends' grab spots were invisible, and pausing mid-drag split it into two undo
  steps.
- **Decision:** press on any run of a line and drag it, selected or not (3 px before it moves, so clicks still
  select); the first and last runs move too, off a stub kept square to the box (`endRuns`); a dragged run snaps to
  the line's other runs and ends, its starting place and nearby components' centres (Alt: freely); pointing at a run
  highlights it; a selected line shows a dot at each end; a focused handle moves with the arrow keys; new
  connections are right-angled; undo groups a drag by the pointer press. See
  [connections](09-connections-and-internal-designs.md#l1--connections) and [undo](05-diagram-store-and-undo.md).
- **Alternatives:** keeping curved as the default and giving curves their own control points (a second way of
  moving lines to learn, and no right angles to line up); moving the first and last runs without a stub (the line
  would leave the box at an angle, or the end would slide along the side); a longer undo time window (still splits a
  slow drag, and merges two quick ones).
- **Then:** the ends are moved with the editor's own handles instead of React Flow's (which only answer a mouse,
  shrink with zoom and sit off lines drawn side by side); all handles keep their size on screen; captions can be
  dragged (`labelOffset`); a line menu opens on right-click; right-angled lines hop where they cross. **Why hops
  only on right angles:** crossings of right-angled runs are exact and cheap to find; curves rarely cross squarely,
  and a hop on a slant reads as a kink.
- **Consequences:** replaces "new connections are curved" in the entry above; curved stays one click away under
  Route, and lines saved as curved stay curved. Files gain an optional `endRuns`. Any pointer press now starts a new
  undo step, so two quick drags of the same thing are two steps.

### Captions are drawn above the lines, in React Flow's label layer

- **Context:** QA found a caption crossed by a line drawn later was covered by it, and clicking or double-clicking the
  caption acted on the other line: React Flow puts every line in its own `<svg>`, in order, so a later line's stroke
  and grab strip sit over an earlier line's caption.
- **Decision:** draw each caption through `EdgeLabelRenderer` at its line's level (the `zIndex` React Flow gives the
  line), marked `nodrag nopan`. Events still reach the line through React's portal, so the line's click, double-click,
  right-click and caption drag work as before.
- **Alternatives:** cutting caption-shaped holes in every line's stroke and grab strip with a shared clip path (the
  caption's size is only estimated, so gaps would show); raising the line under the pointer (lines would jump in
  front and behind as the pointer moved).
- **Consequences:** a caption is above every line at its level, and below boxes above them, as before. Exports still
  include it, since the label layer is inside the viewport that is pictured.

### Visio's gestures: Ctrl+drag copies, Shift keeps straight, Ctrl+H replaces, Format Painter

- **Context:** a gap review against Visio found gestures Visio users try first that did nothing here: Ctrl+drag to
  copy, Shift to keep a drag straight or a resize in proportion, two-line shape names, find and replace, and copying a
  look from one shape to others.
- **Decision:** add them with Visio's keys where they don't clash: Ctrl/⌘+drag (`dragCopy`), Shift during a drag or
  resize, Shift+Enter for a new line in a name (Enter still finishes, as every name field here does), Ctrl+H for
  Replace (Ctrl on a Mac too, since ⌘+H hides the browser), and Office's Ctrl/⌘+Shift+C / V for style. Shift stops
  being React Flow's selection key; Shift-dragging the canvas still draws a selection box (`selectionOnDrag` while
  Shift is held).
- **Alternatives:** Alt+drag to copy, as Figma does (Alt already means "move freely" here); Enter for a new line in a
  name, as Visio does (every other name field finishes on Enter); a Format Painter button that stays armed (a mode
  to get stuck in; the keys and menu items do the same).
- **Consequences:** a Ctrl/⌘+drag can't add boxes to the selection mid-drag (Ctrl/⌘-click still does). Code
  exports and sequence participants put a two-line name on one line.

### Line ends as marks per end; free lines as a kind of text box

- **Context:** Visio draws data models and UML with its line ends (crow's foot, diamonds, hollow triangles), lines
  joined to nothing, and lines glued anywhere along a side. Lines here had one arrow look for both ends and always
  joined boxes at a side's middle.
- **Decision:** a connection keeps `direction` and `arrowhead` and gains `startMark` / `endMark`, used only when they
  say something those can't (`withLineEnd` folds plain arrows back), so files and lines from before read and look the
  same, and React Flow still draws plain arrows. Glued points are `sourceAt` / `targetAt`, a fraction of the side, so
  they survive resizing. A free line is a text box with `line` set (as a legend box is one with `legend`): it's an
  annotation, so it already can't be connected, isn't a component in exports, and goes in containers.
- **Alternatives:** connections with a loose end (a point instead of a component): every consumer of `source` and
  `target` (exports, checks, compare, sequence links, routing) would need to allow nothing there. A fourth node type
  for lines: the same annotation rules again. Connection points stored on shapes, as Visio does: more to keep in step
  than a fraction per end.
- **Consequences:** a free line can't be glued to a box (draw a connection for that). Rotation is quarter turns only,
  of the shape inside its box, so lines still join sides by name; no shortcut, since Ctrl+L / Ctrl+R are the browser's.

### Layers, locks, guides and fields, as in Visio but kept simple

- **Context:** Visio organises big drawings with layers (show, hide, lock a set of shapes), locks single shapes,
  lines shapes up to ruler guides and a grid, and keeps Shape Data that it fills from spreadsheets. Teams moving
  from Visio expect these, and bring `.vsdx` files.
- **Decision:** layers belong to the diagram, not a tab, and a shape is on one layer at most (Visio allows several:
  the rare case isn't worth the harder menu). A lock is a flag on the shape; a locked layer locks its shapes too.
  Locked shapes are kept out of moving, resizing, nudging, tidying and deleting in the store, not only on the
  canvas, so every way in obeys it. Grid, snap and ruler settings are per device (`localStorage`, as the theme is);
  guides are per tab, in the file, because they're part of how a drawing is laid out. Fields are named once on the
  diagram (so a CSV column and an export column mean the same thing everywhere) and valued per component; CSV
  rows are matched to components by name. Visio import reads the `.vsdx` zip in the browser
  (`DecompressionStream`), with no library and nothing uploaded.
- **Alternatives:** a Visio library (large, and most read files on a server); layers per tab (the same layer would
  be made again on every tab).
- **Consequences:** hidden layers are left out of pictures only; component lists, Mermaid and the document still
  list everything, since a hidden shape is still part of the design. Snap to grid applies to moving and dropping,
  not resizing. Visio's line ends come in as the nearest of the marks here (its 46 ends, by draw.io's table), its
  themed fills as the colour Visio paints (theme, quick style, fill style and variant) turned into legend categories,
  and shapes it doesn't recognise as plain boxes. Themed line colours and gradients are simplified, not read.

### Phase 4: commands registered by their owners, rules as data, linked copies, ELK on demand

- **Command palette:** commands are registered by the component that owns the button (`useRegisterCommands`), read
  when the palette opens, instead of one central list. A command then runs exactly what its button runs, and can't
  be offered when its button isn't on screen (the shapes panel hidden, a sequence tab). Store-only commands live in
  the palette itself.
- **Rules:** four kinds, each a small piece of data with plain matches (category, container name, layer, technology
  words), not a query language: anyone on the team can read and set them, and they're kept in the file so every
  copy is checked the same way. They report through Check, as hints never block saving or exporting.
- **One component, many views:** copies share a `ref` and are kept the same after every edit (`syncLinkedComponents`
  in `commit`), rather than one model object with views pointing at it. Every existing feature (exports, search,
  compare, rules, sequence links) keeps working on plain nodes, and a file stays readable without the link. The cost
  is a scan of the diagram's components per edit, measured with the performance tests. Plain copies (paste, duplicate,
  a duplicated tab) are never linked: a Target tab made from Current must change on its own. The internal design
  stays with the copy it was drawn in.
- **ELK:** the thorough layout uses `elkjs` (EPL-2.0 or GPL-3.0, used unmodified as a library), loaded only when asked
  for, so the editor's first load doesn't grow by its 1.4 MB. Tidy stays the default: it's instant and predictable.
- **Importers without drawings** (Mermaid flowcharts, Terraform, CSV) describe boxes and links and share one builder
  that lays them out with Tidy, so they all look like a diagram drawn here. Terraform is read as text only: nothing is
  planned or run, and no provider is contacted.
- **Presenting flow by flow** is screen state (`usePresentation`), like presenting itself; it changes nothing in the
  file. Its order reuses the step numbers, so a typed order is presented as written.
