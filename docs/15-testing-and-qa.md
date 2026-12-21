# 15. Testing and QA

## Running the checks

```bash
pnpm test        # Vitest: every file in tests/
npx tsc --noEmit # type check
pnpm lint        # ESLint 10 (Next.js core-web-vitals + TypeScript rules)
pnpm build       # production build (also type-checks)
pnpm perf        # performance baselines on big diagrams (not part of pnpm test)
pnpm audit       # known vulnerabilities in dependencies
```

The first four run in CI (`.github/workflows/ci.yml`) and must pass before merging. Browser tests run separately,
in TesterArmy, against a deployed copy of the app (see [Browser tests](#browser-tests-testerarmy)).

**ESLint 10 and three plugins:** `eslint-plugin-react`, `-jsx-a11y` and `-import` (pulled in by
`eslint-config-next`) don't list ESLint 10 as supported yet. Their rules were checked to run on it, and
`pnpm.peerDependencyRules` in `package.json` allows it for those three only; drop the rule once they list it.

## Layout of the test suite

Tests live in **`tests/`**, in folders that mirror `src/`: `src/lib/diagram/store.ts` is tested in
`tests/lib/diagram/…`. They import the code with the `@/` alias (`import { parseDiagram } from
"@/lib/diagram/validate"`). Vitest only looks in `tests/` (`vitest.config.mts`), and runs in a **Node**
environment, so most tests cover the pure logic and the stores. Component tests live in `tests/components/…`, mirroring `src/components/` (`tests/components/editor/dialogs/ExportDialog.test.tsx`),
and opt in to a browser-like environment with `// @vitest-environment jsdom` on their first line (React Testing
Library and jsdom are dev dependencies).

**Why a separate folder:** keeps `src/` to shipped code only, and makes the suite easy to find and run as a whole.

| File | Tests | What it proves |
| --- | --- | --- |
| `tests/lib/diagram/validate.test.ts` | 24 | File parsing: rejects non-diagrams and newer versions; every repair rule; short colours; size caps |
| `tests/lib/diagram/persistence/file.test.ts` | 21 | Dirty tracking (incl. tab switches, undo-to-saved, and a never-saved sequence diagram counting as something to lose); save via picker, reuse of the handle, Save As, cancel, failure; `fileBaseName` cases |
| `tests/lib/diagram/connections.test.ts` | 41 | Connections: creating, refusing, editing, deleting with components, copying; paste/duplicate growing containers; no-op renames; `historyKey`; `defaultLabel`; moving runs and end runs, captions moved off the middle, reversing, splitting a line with a component, several lines selected, a drag as one undo step |
| `tests/lib/diagram/layout/layout.test.ts` | 22 | Container content extents (computed once per nodes array); align/distribute/size (incl. containers carrying children and leaving containers), grow/fit, next slot, nudging, `dropIntoContainers` |
| `tests/lib/diagram/detail.test.ts` | 15 | L2: drawing inside a component, back, navigation isn't an edit, undo, emptying, one level deep, copying, legend removal, stable view objects, file round-trip, nested-design repair, CSV "Part of", export titles |
| `tests/lib/diagram/features/levelTools.test.ts` | 14 | L0 landscape summary by category, L1 suggestions (used first, case-insensitive, inside designs), async protocols, protocol chips, newest protocol on new connections (not on flowcharts), L2 neighbours, "Connected at L1" context (one undo step, once only, reused container, fits, clean file) |
| `tests/lib/diagram/export/exportPlan.test.ts` | 8 | Views and file names; single file vs zip; PDF pages vs files; empty views skipped; name collisions; descriptions |
| `tests/lib/diagram/export/export.test.ts` | 6 | CSV quoting and formula injection; BOM and CRLF; pixel ratio within iOS canvas limits |
| `tests/lib/diagram/palette.test.ts` | 14 | WCAG contrast; every default legend colour has 4.5:1 text; palette has no duplicates; default legend colours are named; next colour; parsing typed colour codes; draw.io outlines for its fills, darkened outlines for others |
| `tests/lib/editor/zip.test.ts` | 3 | CRC-32 against the standard value; the zip passes `unzip -t` and Python's `zipfile` (UTF-8 names, contents); empty zip |
| `tests/lib/site/consent.test.ts` | 4 | Needed until accepted; version mismatch asks again; withdraw; blocked storage lasts for the session |
| `tests/lib/editor/toast.test.ts` | 4 | Durations by kind; repeats replace; at most three; empty details |
| `tests/lib/site/maintenance.test.ts` | 6 | Reading the environment; `Retry-After`; upcoming end time |
| `tests/proxy.test.ts` | 4 | 503 on every page during maintenance (incl. `/maintenance`); redirect home afterwards; a fresh CSP nonce per page, handed to the page, maintenance page included |
| `tests/lib/site/csp.test.ts` | 3 | The policy: nonce and `'strict-dynamic'` scripts; eval only in development; HTTPS upgrade; waitlist and analytics hosts, ignoring endpoints that aren't `https://` |
| `tests/lib/editor/levels.test.ts` | 2 | Roadmap statuses and heading wording |
| `tests/lib/diagram/features/compare.test.ts` | 13 | Compare tabs: matching by name across ids, added/removed/changed fields, container moves, ignoring layout, connection matching (incl. two-way), internal designs, change-list rows |
| `tests/templates/templates.test.ts` | 96 | Every template opens without repairs, mints fresh ids, connects real components (every component has a connection), fits its containers; the builder throws on an unknown component name; horizontal lanes (valid, fit, in flow order, one step per spot); the richer templates have connections, an L2 design and several tabs; L2 designs on the larger architecture templates (and only the roadmap's Target tab, so Compare tabs shows it); the incident escalation is orientable; the data model's relationships say how many; the sign-in sequence |
| `tests/templates/crossings.test.ts` | 22 | No template connection runs straight through a component that isn't one of its ends (vertical and horizontal builds; loop-backs that leave and return on the same side are routed around, so skipped) |
| `tests/components/editor/panels/PropertiesPanelFlow.test.tsx` | 2 | The nothing-selected panel offers Number in flow order, both Tidy buttons and the step-numbers switch, and they act on the diagram |
| `tests/templates/filter.test.ts` | 5 | Template search (any order, case and accents ignored, every word must match), category filter, every template has a known category |
| `tests/templates/summary.test.ts` | 6 | Card summaries (one tab, or tab names and a range of sizes; participants for a sequence; none for Blank); a template's `compare` tabs exist |
| `tests/lib/editor/startTemplate.test.ts` | 3 | Starting a template opens it and records it; the roadmap opens with Current and Target marked; no comparison carries over to the next diagram |
| `tests/lib/editor/recentTemplates.test.ts` | 8 | Newest first, no repeats, at most three; damaged values ignored; blocked storage lasts for the tab; recent ones first on the start page; ids that are no longer templates are forgotten |
| `tests/lib/diagram/features/search.test.ts` | 9 | Names first, then details; several words in any order; accents ignored; a changed diagram is searched afresh; highlighting; sequence participants, messages and notes |
| `tests/lib/diagram/sequence/sequence.test.ts` | 11 | Editing and laying out sequences; sequence tabs (undo, duplicate, save, picture); picking a component for a participant, tab-safe |
| `tests/lib/diagram/layout/flowAdapter.test.ts` | 6 | Line paths and bends; change marks; unchanged nodes keep their objects (undo history shares them) |
| `tests/lib/diagram/grouping.test.ts` | 11 | Grouping into a container and ungrouping, as one undo step; deleting a container asks about its components |
| `tests/lib/diagram/export/exportMermaid.test.ts` | 7 | Sequence → Mermaid (aliases, arrows, protocol, escapes, autonumber, indented frames, activation marks) and back to the same sequence; which line each item is on; applying keeps colours, descriptions and links; errors |
| `tests/lib/diagram/import/importGraphs.test.ts` | 8 | Mermaid flowcharts (shapes, links, chains, subgraphs, flowchart or components), Terraform (references, VPCs, glue left out or turned into connections, heredocs and comments), CSV lists (the exports back in, tabs, fields), drawing boxes and links |
| `tests/lib/diagram/features/rules.test.ts` | 6 | Each kind of rule, matches by container depth, category, layer and technology, wording, Check on tabs and internal designs, reading from a file, the store and renamed fields |
| `tests/lib/diagram/features/linkedViews.test.ts` | 5 | Showing on another tab, keeping copies the same (not place or size), internal designs, copies that stand on their own, unlinking, the file |
| `tests/lib/diagram/layout/elkLayout.test.ts` | 2 | ELK: no overlaps, inside containers, following the flow either way; put in place only if the view hasn't changed, one undo step |
| `tests/components/editor/dialogs/CommandPalette.test.tsx` | 7 | Matching, the registry, running by keyboard and click, going to tabs and components, view mode, arrow keys |
| `tests/lib/diagram/import/importVisio.test.ts` | 18 | Visio pages, masters and styles, theme colours (quick style, fill style, variant), containers and groups, glued and touching connectors and their line ends (arrows, UML, crow's feet), Shape Data to details and fields (hidden and empty rows left out), text fields, master names, pictures, part paths, layers and locks, background pages skipped, refusals (stencils, older formats) |
| `tests/lib/diagram/organising.test.ts` | 19 | Locks and layers in the store and on the canvas, fields and CSV filling, alt text suggestions, guides, grid and free spots, ruler steps, tidying a selection, merging an import's layers and fields |
| `tests/components/editor/canvas/snapDrag.test.ts` | 3 | A dragged box snapping to a ruler guide before a farther box, to the grid, not with Alt, not to hidden boxes |
| `tests/lib/diagram/import/import.test.ts` | 14 | XML reading (incl. very deep nesting); draw.io shapes, swimlanes, arrows and compressed pages; parents that loop or nest deep; Mermaid sequences with frames and activations; character codes past Unicode; refusals with reasons |
| `tests/lib/diagram/sequence/sequenceFrames.test.ts` | 13 | Frames: wrapping steps, finding a frame from any marker, removing it whole, pairing markers up, moving within bounds, nested layout; activation bars and arrow ends; Mermaid round trip with nested frames, unclosed frames, colour boxes, activate lines, saved files; the code tokenizer; caption splitting |
| `tests/lib/diagram/features/hints.test.ts` | 6 | Check before you share: quiet when complete; missing owners, protocols and unconnected components; no "unconnected" flood before any connections; internal designs without owners; flowcharts checked only for unconnected steps; the Flowchart template has nothing to flag |
| `tests/lib/diagram/textBox.test.ts` | 8 | Text boxes: adding, line breaks and style, a saved file, no connections, not in the component list; in containers (dropped in, carried, dragged out, added in, left alone by Tidy, kept in a file, released when the container goes); exact position and size, minimum size, container growth |
| `tests/lib/diagram/layout/guides.test.ts` | 15 | Pixel guides: snapping edges and middles within a threshold, resize snapping to edges and same width/height (with minimum sizes and Alt), guide lines, gaps to the nearest facing boxes, distances between and inside boxes, bounding boxes |
| `tests/templates/flowchart.test.ts` | 9 | The Flowchart template (pills, decisions with Yes/No, a title, Mermaid shapes, a saved file); shapes on blocks; the app's palette, quick add only on tabs with flowchart shapes, an old `look` ignored; dropping flowchart shapes in their categories; quick add (placement, stepping past boxes, one undo, Yes/No, "End") |
| `tests/lib/diagram/legend.test.ts` | 3 | Reordering entries; removing one moves its items to another, inside internal designs too |
| `tests/lib/diagram/persistence/recovery.test.ts` | 6 | Recovery copy: off by default, read back like a file, cleared, full or blocked storage reported |
| `tests/lib/diagram/layout/runs.test.ts` | 14 | A line's movable runs, applying run and end-run offsets (L into Z), snapping a run, the caption following its run, older bends turned into runs |
| `tests/lib/diagram/layout/avoid.test.ts` | 9 | Routing a line around components in its way (fewest turns, kept clear, square to its sides), lines that cross nothing left alone, curved routes |
| `tests/lib/diagram/layout/hops.test.ts` | 10 | Line hops: which of two crossing pieces hops, curves only hopped over, clear of corners and ends, close hops merged, hopped paths still found under a dropped component |
| `tests/lib/diagram/layout/restack.test.ts` | 5 | Bring to front / send to back: above every box, behind its neighbours but never its own container, no undo step when nothing changes |
| `tests/lib/diagram/canvasMenu.test.ts` | 4 | Paste at a point (relative places kept, dropped into the container underneath, one undo step) |
| `tests/lib/diagram/styling.test.ts` | 14 | Line colour, thickness and arrowheads (several lines in one step, saved, bad values dropped, from draw.io); editing several components at once; the diagram's own icons (added once, saved, removed everywhere, only valid PNGs kept); legend boxes; PDF paper sizes and orientation |
| `tests/components/editor/canvas/EdgeMenu.test.tsx` | 7 | A line's right-click menu: its items, route ticked, focus on the first; route, reverse, reset and delete as one undo step each; several selected lines deleted together |
| `tests/components/editor/canvas/edgeHelpers.test.ts` | 14 | Handle placement clear of the caption, nearby components for a line, the next component in a direction (Alt+arrows), group drags, splicing |
| `tests/components/editor/canvas/CanvasMenu.test.tsx` | 9 | The box and empty-canvas menus: items, Paste needing a copy, adding centred on the point (one undo step), legend box, several boxes counted and deleted, a container's Fit and Tidy, hidden on another view, gone with the selection |
| `tests/components/editor/canvas/ZoomBar.test.tsx` | 4 | The zoom bar: percentage, zoom levels with the current one ticked and focused, Fit selection needing a selection, Esc giving focus back |
| `tests/components/editor/shared/ContextMenu.test.tsx` | 6 | The menu shell: first usable item focused, arrows (round the ends, past disabled items), Home/End, canvas keys kept out, closing by Esc, Tab, a press elsewhere, wheel, resize or blur, kept inside the window |
| `tests/components/editor/PresentBar.test.tsx` | 4 | Presenting: clears the selection after closing an internal design, changes nothing in the file, moves between tabs within bounds; the bar's tab name and count, back, next and Exit |
| `tests/lib/diagram/features/replace.test.ts` | 6 | Find and replace: names, details and connections, case and whole words, literal text, internal designs and sequence tabs, one tab only, nothing matched, comments and links left alone |
| `tests/lib/diagram/features/formatPainter.test.ts` | 4 | Copy and paste style: a component's colour and shape (not its words, one undo step), only what a container can show, line looks (and back to the default), nothing to copy from or paste onto |
| `tests/lib/diagram/dragCopy.test.ts` | 4 | Ctrl/⌘+drag copies (originals kept, copies and their lines where dropped, one undo step, a container with its contents, dropped into a container); names on several lines tidied and kept on one line for sequence participants |
| `tests/lib/diagram/drawing.test.ts` | 10 | Line ends (from the arrows setting, folded back, every mark drawn, React Flow's arrows kept for plain ones, saved, bad ones dropped, reversing); gluing an end to a point on a side; basic shapes (not a flowchart); quarter turns about the middle; text and outline for many components in one step, saved, clamped and painted; free lines (box from two ends, Shift angles, one undo step per drag, styles, saved, never joined); draw.io's ER ends, diamonds, hollow arrows, circles, clouds and turned arrows |

`zip.test.ts` shells out to `unzip` and `python3`, which are present on macOS and most Linux CI images.

### Writing a test

- Put it under `tests/` in the folder matching the source file; name it `<module>.test.ts`.
- Store tests: reset with `useDiagramStore.getState().loadDiagram(createBlankDiagram())` in `beforeEach`.
- Code touching `window`: stub it (`vi.stubGlobal("window", {...})`); see `consent.test.ts` for a fake
  `localStorage`, and `file.test.ts` for fake file handles.
- Prefer testing the pure function (e.g. `planExport`, `componentRows`) over the component that uses it.

## Browser tests (TesterArmy)

The app is tested in a real browser by [TesterArmy](https://tester.army): an AI agent follows plain-language steps
in a cloud browser. The tests are defined in **`testerarmy/tests.mjs`** (84, one or more per area of the app, each on
a desktop, tablet or phone screen) and copied into TesterArmy with `pnpm testerarmy:sync`, so they're reviewed with
the code. Where the agent can't see or do something itself, a `javascript` step does it: hiding the native file
pickers and handing the app a file, recording downloads, reading CSS classes and browser storage, measuring contrast.

**It needs a public URL.** The cloud browser can't reach `localhost`, so tests run against a deployment (a Vercel
preview, say) or a tunnel to a local server.

### Setting it up (once)

1. Sign in: `pnpm exec ta auth`. Create a web project (or pick one: `pnpm exec ta projects list`) and a group:
   `echo '{"projectId":"<project>","name":"Regression"}' | pnpm exec ta groups create --json`.
2. Copy the tests in: `TESTERARMY_PROJECT_ID=<project> TESTERARMY_GROUP_ID=<group> pnpm testerarmy:sync`. Run it
   again after changing `tests.mjs`: it updates tests by title and lists any in the group that aren't in the file.
3. For CI, in the GitHub repository settings add the secret `TESTERARMY_API_KEY` (an API key from the TesterArmy
   dashboard) and the variables `TESTERARMY_PROJECT_ID` and `TESTERARMY_GROUP_ID`, and have the host report
   deployments to GitHub (Vercel's GitHub integration does).

`.github/workflows/testerarmy.yml` then runs the group against every successful deployment and fails if any test
fails; it can also be run by hand with a URL. Until the variables are set it's skipped.

### Running them by hand

```bash
TESTERARMY_URL=https://<preview-url> TESTERARMY_PROJECT_ID=<project> TESTERARMY_GROUP_ID=<group> pnpm test:browser
```

For a local build, start it (`pnpm build && pnpm start -p 3100`) and expose it with a tunnel, e.g.
`cloudflared tunnel --url http://localhost:3100`, then use the tunnel's URL. Keep the tunnel up only while testing:
it puts the local server on the internet.

### Writing a test

- One flow per test, 3–15 steps (TesterArmy allows 30): `act` for what to do, `assert` for what should be true.
  Name things as they appear on screen ("Click 'Compare tabs'"), not by selector.
- Accept the privacy notice first (the `consent` step) and open a template with `openTemplate(...)`.
- Use a `javascript` step only for what the agent can't see; return `{ success: false, reason }` to fail.
- Only what's on screen is in the DOM (the canvas uses `onlyRenderVisibleElements`): count nodes on templates
  that fit the screen, not on big diagrams.

## What automated tests don't cover

The unit tests run without a browser, and TesterArmy uses one Chromium browser. These are checked by hand, in
**Chrome or Edge** *and* **Safari or Firefox**, plus a real phone, before a release. Most need a real file system,
a real device or a deployment setting, which is why they're here:

### Manual checklist

**Starting and saving**
- [ ] First visit to `/diagrams` shows the privacy notice; Accept needs the box ticked; Not now goes home.
- [ ] Withdraw on `/privacy`, then `/diagrams` asks again.
- [ ] New diagram → add something → Save (Chrome: picker, then "Saved · name.json"; Safari/Firefox: a download).
- [ ] Chrome: edit → status shows "Unsaved changes" → about a second later it saves by itself.
- [ ] Open a file, drop a file on the start page; a broken file shows a warning with repairs.
- [ ] Unsaved work → browser Back → New blank diagram → asked to save.
- [ ] Never-saved diagram → File → Open → Save as… → choose a place → "Saved — Open…" → choose a file.
- [ ] Reload with unsaved changes → the browser's leave warning; for an architecture diagram **and a sequence diagram**.
- [ ] Leave anyway with recovery copies off → the start page says the diagram couldn't be brought back and offers to
      turn them on; with them on → reload → **Unsaved changes** offers to recover it.

**Editing**
- [ ] Drag components into, out of, and between containers; several at once; one Ctrl+Z undoes it.
- [ ] Click Undo, then press Ctrl+Z: it undoes again. Arrow keys nudge after clicking Align.
- [ ] Select a container and one of its components, Align: the component stays inside.
- [ ] Paste into a container several times: it grows.
- [ ] Switch tabs: status stays clean.
- [ ] Rename a tab, a component (double-click) and press Esc: name unchanged. Arrow keys move between tabs.
- [ ] Connections: drag from a dot; "Connect to…"; edit; delete a component deletes its lines.
- [ ] L2: Design its internals, draw, connect, Back, Esc; L2 badge opens it; reopen the saved file inside it.
- [ ] L2: **Ctrl+Enter (Windows) and ⌘+Enter (Mac)** on a clicked component open its design; Esc comes back with it
      selected. An empty design's "Start from its L1 neighbours" zooms to them and its toast's Undo removes them.
- [ ] L1: double-click a line's label, type both fields, Enter: one Ctrl+Z undoes it. On a phone (Edit mode) the
      editor stays on screen near the edges and the keyboard doesn't zoom the page.
- [ ] Legend: colour picker by mouse and keyboard; "used by" dots; custom code; remove an entry in use asks first.
- [ ] Collapse both side panels; reload: still collapsed.
- [ ] Drag a component near another: pink guides and an orange gap in px; it snaps; hold Alt to move freely. Arrow
      keys move 1 px (Shift 10) with the box focused or not. X/Y/W/H fields move and size it exactly.
- [ ] Resize a component by an edge strip (not the round dot) towards another's width: it snaps, pink size markers
      show on both, and the connection dots hide meanwhile; hold Alt to resize freely. Dragging the round dot still
      draws a connection.
- [ ] Select one box, hold Alt and point at another: the distances show.
- [ ] Drag a Text box in, double-click, write two lines: the box grows; Ctrl/⌘+Enter finishes.
- [ ] Flowchart template: hover a shape, click a blue arrow: a connected shape appears; drag Data/Database shapes
      from the palette. An L0 template shows the arrows too.
- [ ] Ctrl+drag (⌘+drag on a Mac) a component: a copy is left where you drop it. Hold Shift before or during a drag:
      it stays straight. Shift+resize keeps proportions. Shift-drag on the canvas, starting inside a container, selects
      the boxes it covers, connected ones included.
- [ ] Rename a component with Shift+Enter between two words: two lines on the box and in the panel; the CSV, Mermaid
      and PlantUML exports put it on one line.
- [ ] Select a line, set Line ends to One and only one / Zero or many: two bars at the start, a circle and crow's foot
      at the end, in the line's colour; One way puts plain arrows back. Drag an end to a quarter of a box's top side:
      it stays a quarter along as the box moves.
- [ ] Add a Line (palette or canvas menu), drag its end dots (Shift: 45°), double-click for a caption; clicking beside a
      slanting line selects what's under it. Add a Cloud and a Block arrow, Rotate right: the arrow points down.
- [ ] A component's Text (colour, size, bold) and Outline (colour, dashed), in light and dark mode and in a PNG export.
- [ ] Ctrl+H: replace a word on every tab and on one tab; one Ctrl/⌘+Z undoes it. Ctrl/⌘+Shift+C on a box, then
      Ctrl/⌘+Shift+V on others: same colour and shape, own names.

**Sequence tabs**
- [ ] Type in the code: the sheet follows; a bad line goes red and stays after clicking away; the sheet keeps the
      last good drawing.
- [ ] Toolbar: add a participant, message (named in place), note, a Frame around a message; double-click to rename.
- [ ] Click a line of code: that item is selected on the sheet; select on the sheet: its line is highlighted.
- [ ] Details panel: change a frame's kind, add an "else" part, tick activation; Delete a frame keeps its steps.

**Export**
- [ ] PNG of one view; "One file" with several formats → a `.zip` opens in Finder/Explorer.
- [ ] "Separate files" with several views (Chrome may ask to allow multiple downloads).
- [ ] PDF of every view as one file: one page per view, internal designs included.
- [ ] Dark style export while the app is light: the app switches back afterwards.
- [ ] CSVs open in Excel with accents intact; a label starting with `=` shows as text.
- [ ] iPhone/iPad: PNG of a large diagram isn't blank.

**Everything else**
- [ ] Present (F5) a diagram with several tabs and a sequence tab: each is fitted whole, nothing is selected, the zoom
      bar and minimap are hidden, the bar at the bottom is readable in dark mode; Esc puts everything back.
- [ ] Right-click a box, the empty canvas and a line: each menu opens by the pointer, inside the window, and Esc gives
      focus back. Paste here puts a copy where you clicked.
- [ ] A caption another line runs through: the caption is drawn on top; clicking, double-clicking, dragging and
      right-clicking it act on its own line, and dragging it doesn't pan the canvas.
- [ ] Toasts: hover pauses them; errors stay; on a phone they're full width.
- [ ] `/contact`: validation messages; sending (with an endpoint) or opening the email app (address only).
- [ ] Maintenance mode on a preview deployment (see [operations](16-operations.md#maintenance-mode-runbook)).
- [ ] Phone: drawers open and close; tapping the palette adds; handles are visible; no zoom when typing.

## QA history

**16 December 2026 (Phase 4):** the command palette, architecture rules, Mermaid flowchart, Terraform and CSV
imports, presenting flow by flow, the thorough (ELK) layout and one component in many views, with 28 unit tests and a
Playwright pass on the production build. ELK was also run over every template's tabs: no overlaps, every component
inside its container. It found and fixed: **the thorough layout from the canvas menu left the view where it was**,
so the new layout was mostly off screen (it now fits everything); and in the palette test script, the details panel's
selects counted as options. Six browser tests were added; their `javascript` steps were run locally first.

**16 December 2026 (organising):** QA of locking, layers, the grid, rulers and guides, tidying, fields filled from a
CSV, alt text and Visio (`.vsdx`) import, with unit tests (`organising.test.ts`, `importVisio.test.ts`,
`snapDrag.test.ts`) and a Playwright pass on the production build. It found and fixed: **dragging a locked box panned
the canvas** (it now has React Flow's `nopan` class); **Delete on a locked box did nothing you could see** (it now
says it was kept); **a box let go next to a ruler guide jumped back off it** (React Flow's last position report on
letting go left out the snapping, so the canvas keeps where the last move put it); **the alt text's 'Write it for
me' button sat in the field's label**, giving the field the button's name; and **pictures kept room for shapes on a
hidden layer**. Four browser tests were added (lock and layers, rulers and guides, fields from a CSV and alt text,
a Visio import with a small drawing built in), their `javascript` steps run locally first.

**16 December 2026:** QA of the Visio-style connections branch (moving runs, end handles, captions, hops, line menu)
and the UI round after it (right-click menus, zoom bar, presenting, line colours, own icons, legend boxes, PDF paper).
Type check, lint, build, unit and performance tests passed, and a Playwright pass on the production build (desktop,
dark mode, a phone) found and fixed: **a caption crossed by a later line was drawn under it, and clicking it picked the
other line** (React Flow draws each line in its own layer, so a later line covered an earlier one's caption): captions
are now drawn in the label layer at their line's level, marked `nodrag nopan` so dragging one doesn't pan the canvas;
**presenting a sequence tab didn't fit it** (only the canvas was fitted): the sheet now fits the screen while
presenting and the zoom chosen before comes back; **presenting from an internal design left its component
selected** (closing the design selected it after the selection was cleared); **Shift-click didn't add a box to the
selection**, though the panel said so and lines took it: Shift now works beside Cmd/Ctrl; the zoom bar stayed on
screen while presenting; the presentation bar was hard to see in dark mode; an icon upload's error stayed when
another component was selected. `pnpm audit` found DOMPurify (through jsPDF), cross-spawn and minimatch advisories,
cleared with overrides. Twelve test files were added to the table above (and `connections.test.ts` brought up to date) (four new: the menu shell, the canvas menu,
the zoom bar, presenting), and ten browser tests (box and canvas menus, the zoom bar, presenting a diagram and a
sequence tab, a crossed caption, Shift-click and editing several components, line styles, legend boxes, own icons,
PDF paper); their `javascript` checks were run locally with Playwright.

**6 November 2026:** QA of the L0/L1/L2 enhancements (landscape summary, connection suggestions, chips and typing on
the line, L1 context in internal designs, the camera following, level transitions). A 66-check Playwright pass on the
production build (desktop Chromium, dark mode, reduced motion, a phone in Chromium and WebKit) found and fixed:
**⌘+Enter didn't open an internal design on a Mac** (and Ctrl+Enter wouldn't on Windows): React Flow reads Enter on a
focused box as "select it" and, with its multi-select key held, unselected it first, so the shortcut is now handled on
the canvas before React Flow; **two quick edits typed on a line undid as one step**, so finished edits (the line
editor, protocol chips, "Use a dashed line") are now their own undo step (`updateConnection(…, { ownStep: true })`);
**the line editor ran off a phone screen** near the edge, so it is now kept inside the canvas; and, from before
these changes, **Esc out of an internal design didn't leave the component selected** as documented, because the same
key press then cleared the selection. Three browser tests were added (L0 summary, L1 typing/chips/last protocol, L2
shortcut/context/navigation) and walked locally, running their own `javascript` checks.

**4 November 2026:** after user testing found that resizing gave no sense of size against other blocks and that
grabbing an edge often drew an arrow instead, resizes now snap (edges, same width/height) and the resize controls
were restyled. A browser test was added ("Resizing a box snaps to another's width…"); its `javascript` steps fire
the resize with mouse events, so the snap is checked exactly. Walked locally with Playwright, with a regression pass:
connections from the dots, the edge strip next to a dot resizing rather than connecting, quick-add arrows, drag
guides, top-left corner resize and its undo, a component widened in a container, container handles on hover, text
box resize, dark mode and phone view mode. All passed.

**3 November 2026:** the browser tests caught up with text boxes, pixel-exact layout, flowcharts and the live
sequence editor. Three sequence tests still clicked the removed Apply and Undo edits buttons, or expected a new
message to be named in the code, and the templates list lacked the Flowchart; they were rewritten. Eight tests were
added (text boxes in containers, 1 px nudges and typed sizes, drag guides, quick add and a clean Check on the
Flowchart, the shape palette and no arrows on L0, frames and the sequence toolbar, the lost-changes notice, the start
page's width and real previews). Their steps were walked locally with Playwright, running each test's own
`javascript` checks, before syncing; TesterArmy itself needs a deployment to run against.

**October 2026:** a browser pass on Chrome, WebKit, a tablet and a phone (the former Playwright suite plus checks of
the newer features), an axe-core accessibility scan and a CPU profile of dragging on big diagrams found and fixed:
dragging at 3–7 fps on 1,000–2,000 components a tab (every connection remounted each frame), low-contrast text on
goldenrod and rose components, non-tab controls inside the tab list, an unnamed tab-rename field, a search row
below contrast, a button whose name didn't include its visible text, and the Next.js, DOMPurify, Vite and Zod
advisories. Undo history now shares unchanged nodes (13× fewer objects kept).


A full QA pass (code review, executable probes, a production-server HTTP check and a dependency audit) found and
fixed, among others: Back-button data loss, components stuck inside containers, Save-then-Open picker failures,
align/paste pushing components out of containers, shortcuts blocked after clicking buttons, tab switches marking
the diagram unsaved, CSV formula injection, the maintenance-page reload loop, blank iOS exports, and several
smaller issues. The reasoning behind each fix is in the [decision log](17-decision-log.md).
