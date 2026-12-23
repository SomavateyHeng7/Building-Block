# 18. File reference

Every file in the repository and what it is for. Details are in the linked pages.

## Root

| File | Purpose |
| --- | --- |
| `README.md` | User-facing overview: features, where diagrams live, devices, development commands, form settings |
| `AGENTS.md` / `CLAUDE.md` | Notes for AI coding assistants. `AGENTS.md` is written by `next dev`: Next.js 16 differs from older docs; read `node_modules/next/dist/docs/` first |
| `package.json` | Scripts (`dev`, `build`, `start`, `lint`, `test`, `perf`, `testerarmy:sync`, `test:browser`), dependencies, and pnpm overrides and peer rules; pnpm 9 |
| `pnpm-lock.yaml` | Locked dependency versions |
| `next.config.ts` | Security headers, `poweredByHeader: false` ([security](14-security.md#http-headers)) |
| `tsconfig.json` | Strict TypeScript; `@/*` → `src/*` |
| `eslint.config.mjs` | Next.js core-web-vitals + TypeScript lint rules |
| `postcss.config.mjs` | Tailwind 4 via PostCSS |
| `vitest.config.mts` | `@` alias; tests in `tests/**/*.test.ts`; Node environment |
| `vitest.perf.config.mts` | `pnpm perf`: the performance baselines in `tests/perf/`, one file at a time |
| `.gitignore` | Ignores builds, `node_modules`, `.env*`, `*.tsbuildinfo` |
| `.github/workflows/ci.yml` | On every push to main and pull request: lint, type check, unit tests |
| `.github/workflows/testerarmy.yml` | Browser tests in TesterArmy against each successful deployment, once set up ([testing](15-testing-and-qa.md#browser-tests-testerarmy)) |
| `docs/` | This documentation |

## `src/app/` — routes ([routing](03-routing.md))

| File | Purpose |
| --- | --- |
| `layout.tsx` | Root layout: fonts, metadata, viewport (safe areas, theme colour), `ThemeProvider`, `ToastViewport`, `ConsentGate` |
| `globals.css` | Tailwind import, theme variables, dark variant, safe-area utilities, touch sizing, connection-handle styles, notes tooltip and toast animations, reduced motion |
| `page.tsx` | Landing page ([public pages](13-public-pages.md#landing-page--srcapppagetsx)) |
| `diagrams/page.tsx` | Start page: new, open, drop, templates, legacy leftovers |
| `templates/page.tsx` | All templates with previews |
| `editor/page.tsx` | Renders `EditorApp` |
| `editor/error.tsx` | Editor crash page: download JSON, undo and retry |
| `error.tsx` | Crash page for other routes |
| `global-error.tsx` | Crash page when the root layout fails: own `<html>`, download JSON, retry |
| `not-found.tsx` | 404 page |
| `privacy/page.tsx` | Privacy notice and acceptance box |
| `privacy/WithdrawConsent.tsx` | Shows when consent was given; withdraw button |
| `terms/page.tsx` | Terms of use; `TERMS_UPDATED` is the date shown |
| `contact/page.tsx` | Contact page: self-help cards, the address to email; with `?plan=` from Contact sales, a Contact sales page for that plan |
| `pricing/page.tsx` | Plans page: Free, Contact sales for Pro and Team (to `/contact?plan=`), Notify me for coming-soon plans, Subscribe once a plan is self-serve |
| `maintenance/page.tsx` | Maintenance page (dynamic) |
| `maintenance/MaintenanceStatus.tsx` | Expected end time, Try again, 30-second check |
| `favicon.ico`, `icon.svg`, `apple-icon.png` | Site icons (Next.js file conventions) |

## `src/proxy.ts`

Maintenance mode for every page request ([routing](03-routing.md#4-the-proxy-maintenance-mode--srcproxyts)), and each
page's Content-Security-Policy with a fresh nonce ([security](14-security.md#content-security-policy)).

## `src/components/`

| File | Purpose |
| --- | --- |
| `app/ConsentGate.tsx` | Privacy-notice acceptance dialog on app pages ([consent](11-privacy-consent-and-forms.md#the-consent-gate)) |
| `app/Analytics.tsx` | Cloudflare Web Analytics beacon, with a token, in production, unless the browser opts out ([operations](16-operations.md#monitoring-visits)) |
| `app/ToastViewport.tsx` | Renders toasts; per-toast timers that pause ([notifications](12-notifications.md)) |
| `app/BackLink.tsx` | The "← Home" / "← Start" button at the top of a page |
| `app/ErrorDetails.tsx` | Under every crash page: Copy error details, and Email them to us when a contact address is set ([routing](03-routing.md#error-boundaries)) |
| `app/CopyText.tsx` | A Copy button that says "Copied" in place (the contact address, for people without a mail app) |
| `templates/TemplatePreview.tsx` | SVG preview of a template's first tab |
| `app/Logo.tsx` | The brand mark (`LogoMark`) |
| `app/theme-provider.tsx` | Client wrapper around `next-themes`' provider (server layouts can't import it directly) |
| `app/theme-toggle.tsx` | Light/Dark toggle; `useMounted()` |
| `landing/HeroDiagram.tsx` | Static example diagram on the landing page |
| `landing/Footer.tsx` | Site footer |
| `landing/CurrentYear.tsx` | The year, rendered in the browser |
| `landing/WaitlistForm.tsx` | Waitlist form with consent |

## `src/components/editor/` ([editor UI](07-editor-ui.md))

| File | Purpose |
| --- | --- |
| `EditorApp.tsx` | Editor shell: redirect, shortcuts, autosave, leave warning, layout, drawers, collapsed panels |
| `Toolbar.tsx` | Back, name, save status, File menu, undo/redo, theme, Save, Export (and running exports) |
| `SectionTabs.tsx` | Tabs: switch, rename, duplicate, delete, add, keyboard navigation, Compare tabs button |
| `dialogs/CompareDialog.tsx` | Compare two tabs: added, removed, changed; jump to an item; change list CSV |
| `panels/DetailBar.tsx` | "Back to tab / component · L2" bar |
| `dialogs/CompareBar.tsx` | Shown while a comparison is marked on the canvas: colours, the two tabs, Stop showing |
| `shared/compareView.ts` | Which two tabs are compared on the canvas (screen state, not saved) |
| `dialogs/SearchDialog.tsx` | Find (Ctrl/⌘+F) across tabs and internal designs |
| `canvas/canvasFocus.ts` | `goTo`: open a view, select an item and ask the canvas to zoom to it |
| `shared/exportRendering.ts` | `useRenderEverything`: mounts off-screen nodes while an export pictures the canvas |
| `canvas/edges/ConnectionEdge.tsx` | A connection line: right-angled, curved or straight, routed around components, with hops; grabbed anywhere to move its runs, with the bars that move them (or the dot that bends it), the end handles that move its ends, a draggable caption and the on-line caption editor |
| `canvas/edges/glueTargets.ts` | `glueBoxes` (what a line end can glue to, from React Flow's nodes) and `gluedLine` (the line as it will be once let go) |
| `canvas/edges/componentBoxes.ts` | Components' boxes in canvas coordinates: those near a line (through a grid), and the outline the grab strips' holes are cut from |
| `canvas/edges/GrabHoles.tsx` | The one clip path that gives every line's grab strips a hole wherever a component is |
| `canvas/edges/handlePlacement.ts` | Where a run's handle goes: its middle, or clear of the caption |
| `canvas/edges/EdgeMenu.tsx` | The menu a line opens on right-click: caption, route, reverse, reset, delete |
| `canvas/CanvasMenu.tsx` | The menu a box (or the selection) and the empty canvas open on right-click: rename, clipboard, front/back, group, add here |
| `canvas/ZoomControls.tsx` | The zoom bar (−, percentage with its menu of levels and fits, +, fit), the zoom shortcuts, and the zoom actions they share |
| `canvas/nodes/renameRequest.ts` | Asks a box to open its name for typing (the menu's Rename, F2) |
| `shared/presentation.ts` | Presentation mode's state: start (full screen), stop, move between tabs |
| `PresentBar.tsx` | The bar at the bottom of a presentation: tab, back, next, Exit |
| `shared/ContextMenu.tsx` | The shell every right-click menu uses: placing, focus, ↑ ↓ Home End, closing |
| `canvas/edges/drawnLines.ts` | Every line as drawn (corners, or points along a curve), shared so lines can hop where they cross |
| `canvas/edges/groupDrag.ts` | A drag of one of several selected lines, shared so the others move with it |
| `canvas/edges/ConnectionPreview.tsx` | The line drawn while dragging out a new connection, shaped like the one it becomes |
| `canvas/edges/splice.ts` | Dropping a component on a line: which line it would go in, while dragging |
| `canvas/edges/edgeEditing.ts` | Which connection's caption is being typed on the canvas |
| `canvas/Canvas.tsx` | React Flow canvas: changes → store, drops, connections, snapping drags and resizes to other boxes, 1 px nudges, the draw.io grid, empty state |
| `canvas/PixelGuides.tsx` | Alignment guides, px gaps and the position/size readout while dragging or resizing; Alt + hover measuring (`useGuides`) |
| `canvas/flowchartView.ts` | `useIsFlowchart`: whether the view on screen has flowchart shapes (so its shapes show quick-add arrows) |
| `Sidebar.tsx` | Palette: drag or tap to add containers, text boxes, components and flowchart shapes (a tapped one goes to a free spot); `ShapeIcon` |
| `dialogs/CommandPalette.tsx` | Ctrl/⌘+K: run any command, or go to a tab or component by name |
| `dialogs/RulesSection.tsx` | The team's architecture rules, under Check before you share |
| `shared/importAsTabs.ts` | Adds an import to the open diagram as tabs (toolbar Import, and a file dropped on the editor) |
| `shared/commands.ts` | The command registry (`useRegisterCommands`) and the palette's matching |
| `shared/thoroughLayout.ts` | Runs the ELK layout from the panel, menu or palette, one at a time |
| `canvas/Rulers.tsx` | Top and left rulers, and the guides dragged out of them (moved, removed by dropping on a ruler or double-clicking) |
| `shared/canvasPrefs.ts` | Grid look and size, snap to grid and rulers, kept per device |
| `panels/panelParts.tsx` | Shared panel styles and `SwitchRow` |
| `panels/ShapeSettings.tsx` | Lock switch, layer picker, alt text and fields for the selected shapes |
| `panels/DiagramSettings.tsx` | Grid and rulers, layers, the diagram's fields (CSV in and out) and the tab's alt text |
| `panels/PropertiesPanel.tsx` | Details for the selection (component, container, text box, connection, several, diagram, internal design): X/Y/W/H, shape, look |
| `panels/LegendPanel.tsx` | Legend categories: colour, name, usage, add, remove |
| `panels/ColorPicker.tsx` | Named palette popover with custom colours |
| `dialogs/ExportDialog.tsx` | Export choices and summary ([export](10-export.md#the-export-dialog--exportdialogtsx)) |
| `dialogs/UnsavedChangesDialog.tsx` | Save / Don't save / Cancel, and the "Saved — Open…" step |
| `shared/useUnsavedGuard.tsx` | Hook that runs an action now or after the dialog |
| `dialogs/ShortcutsHelp.tsx` | Keyboard shortcuts dialog |
| `dialogs/DeleteContainerDialog.tsx` / `shared/deletePrompt.ts` | Asks whether to keep a deleted container's components; `requestDelete` is the one way the UI deletes nodes; `ungroup` says when connections to a container were removed |
| `shared/detailsPanel.ts` | `showDetails`: asks EditorApp to show the details panel (drawer or collapsed) and focus a field in it |
| `panels/PanelToggle.tsx` | Collapse/expand button for side panels |
| `shared/Icon.tsx` | Editor icon set |
| `sequence/SequenceCanvas.tsx` | A sequence tab: toolbar, SVG drawing with frames and activation bars, editing in place, zoom, drag between lifelines to add a message (`.bb-sequence-sheet` is what exports picture) |
| `sequence/SequenceCode.tsx` | The left panel on a sequence tab: its Mermaid code, live both ways, highlighted, Copy, `.mmd` download |
| `sequence/SequencePanel.tsx` | The right panel on a sequence tab: details for a participant, message (with activation), note, frame or divider |
| `sequence/sequenceSelection.ts` | What's selected on a sequence tab |
| `dialogs/ImportDialog.tsx` | Import from a file or pasted text; used by the start page and File menu |
| `canvas/nodes/BlockNode.tsx` | A component on the canvas: colour, flowchart shape, handles, rename, notes marker, L2 badge, quick-add arrows (click to add, drag to connect) |
| `canvas/nodes/TextNode.tsx` | A text box: writing in place, font size, alignment, grows to fit its text |
| `canvas/nodes/FreeLineNode.tsx` | A free line: drawn corner to corner, end dots to drag, caption, its own line-end markers |
| `shared/shiftKey.ts` | Whether Shift is held (for proportional resizing and Shift-drag selection) |
| `canvas/nodes/ContainerNode.tsx` | A container: header placement, outline, resize limits, Fit/Tidy toolbar |

## `src/lib/`

| File | Purpose |
| --- | --- |
| `diagram/types.ts` | The data model ([data model](04-data-model-and-file-format.md)) |
| `diagram/store.ts` | Diagram store, active view, undo, clipboard ([store](05-diagram-store-and-undo.md)) |
| `diagram/persistence/file.ts` | File store, open/save/autosave support, dirty tracking, downloads, file names ([files](06-files-saving-and-unsaved-changes.md)) |
| `diagram/validate.ts` | Parsing and repairing files |
| `diagram/factory.ts` | Ids, blank diagrams and tabs, default labels |
| `diagram/features/rules.ts` | Architecture rules: matching components, checking a canvas, saying a rule in words |
| `diagram/features/linkedViews.ts` | One component in many views: where each is shown, keeping copies the same, unlinking |
| `diagram/features/layers.ts` | Layers and locks: what's locked, what's hidden (by layer or a hidden container), counts |
| `diagram/features/fields.ts` | The diagram's own fields; reading a CSV and filling details and fields from it by name |
| `diagram/features/altText.ts` | Alt text suggested for a tab or a shape from what it holds and connects to |
| `diagram/features/customIcons.ts` | The diagram's own icons: reading them from a file, turning an upload into a small PNG, and naming any icon |
| `diagram/features/defaultLegend.ts` | The default legend |
| `diagram/palette.ts` | Named colours, colour names, next colour, parsing colour codes, readable text colour |
| `diagram/layout/labelPlace.ts` | Where a component's name goes: the 13 places in and beside the shape, and the nearest one to a dragged name |
| `diagram/shapes.ts` | The flowchart and basic shapes: meaning, usual size, default name, SVG outline, label inset; `isFlowchart`, `isBasicShape` |
| `diagram/lineEnds.ts` | Line-end marks (arrows, UML, crow's foot): the list, what each end shows, folding plain arrows back into `direction`, and each mark's SVG |
| `diagram/freeLine.ts` | Free lines: a box from two ends and back, and keeping a line level, upright or at 45° |
| `diagram/features/replace.ts` | Find and replace across tabs, internal designs and sequence steps |
| `diagram/features/formatPainter.ts` | Copying a box's or line's look and pasting it onto others |
| `diagram/layout/elkLayout.ts` | The thorough layout: ELK's layered algorithm across containers, loaded on first use |
| `diagram/layout/guides.ts` | Pixel guides: snapping moves and resizes to other boxes (including same width/height), to ruler guides and the grid, alignment lines, gaps to neighbours, distances between two boxes; `freeSpot` |
| `diagram/features/levelTools.ts` | L0 landscape summary, L1 connection suggestions, protocol chips, last protocol and async protocols, L2 neighbours and "Connected at L1" context |
| `diagram/layout/layout.ts` | Nesting, insets, minimum sizes, arrange, tidy, fit, nudge, re-parenting ([layout](08-layout-and-containers.md)) |
| `diagram/layout/avoid.ts` | Routing a line around the components in its way (grid search), and testing a path against boxes |
| `diagram/layout/hops.ts` | Line hops: where a sideways run crosses another line's upright run, and the path with a half circle there |
| `diagram/layout/runs.ts` | The straight runs of a right-angled line: reading its corners, which runs can move, moving them (first and last too, off a stub), snapping a dragged run |
| `diagram/layout/flowAdapter.ts` | Our nodes/edges ↔ React Flow's; undo keys; connection captions; line geometry (`connectionPath`); change marks |
| `diagram/features/search.ts` | Finding components, containers, connections and sequence steps across the diagram; highlighting matches |
| `diagram/export/export.ts` | Rendering pictures, PDF, SVG, CSV rows, export titles ([export](10-export.md)) |
| `diagram/export/exportPlan.ts` | Which files an export produces |
| `diagram/features/componentIcons.ts` | The built-in component icons (key, label, SVG path); keys are stored in files |
| `diagram/features/compare.ts` | Comparing two tabs by name; change counts and the change-list CSV rows |
| `diagram/legacy.ts` | Finds, downloads and removes diagrams left by earlier versions |
| `diagram/sequence/sequence.ts` | Sequence diagrams: editing helpers (pure), frames (`frameOf`, `balanceSteps`, `wrapSteps`), `splitCaption`, and `layoutSequence` (frames and activation bars included) |
| `diagram/import/importFile.ts` | Import entry point: picks Visio, draw.io, Terraform, CSV or Mermaid, checks the result with `parseDiagram` |
| `diagram/import/importVisio.ts` | Visio `.vsdx` pages to tabs: masters and styles, containers, groups, glued (or touching) connectors and their line ends, Shape Data, layers, locks |
| `diagram/import/visioTheme.ts` | A Visio theme read for themed fills: colour scheme, variants, fill styles, tints and shades |
| `diagram/import/importGraph.ts` | Boxes and links (from importers with no drawing) to a tidied tab |
| `diagram/import/importMermaidFlowchart.ts` | Mermaid `flowchart` / `graph` to boxes, links and subgraphs |
| `diagram/import/importTerraform.ts` | Terraform resources, modules and references to components and connections |
| `diagram/import/importCsv.ts` | Component and connection lists (CSV) to tabs |
| `diagram/import/zip.ts` | Reading a zip in the browser (stored or deflated entries, with a size limit) |
| `diagram/import/mergeImport.ts` | Merging an import's layers and fields into the open diagram by name |
| `diagram/features/hints.ts` | "Check before you share": unconnected components, connections without a protocol, components without an owner (flowcharts: only unconnected steps) |
| `diagram/import/importDrawio.ts` | draw.io (.drawio/.xml, compressed or not) → architecture tabs |
| `diagram/import/importMermaid.ts` | Mermaid `sequenceDiagram` → a sequence (frames, activations); `tokenizeMermaidLine` for highlighting; `ImportError` |
| `diagram/export/exportVisio.ts` | `buildVsdx`: the diagram as a Visio drawing (.vsdx); `shapeGeometry`, `xmlText` |
| `diagram/export/exportMermaid.ts` | A sequence → Mermaid code, and code applied back keeping colours, descriptions and links; `mermaidLineOf` / `mermaidIdAtLine` |
| `diagram/import/xml.ts` | Small XML reader used by the draw.io import |
| `editor/zip.ts` | Minimal ZIP writer |
| `editor/toast.ts` | Toast store and API |
| `editor/staleApp.ts` | `reportIfStaleApp`: the "Building Block has been updated" toast with Reload, for a tab older than the release |
| `site/errorReport.ts` | `errorDetails` (the copyable crash report) and `staleApp` (a failed load of a newer release's file) |
| `site/hsts.ts` | `hstsHeader`: Strict-Transport-Security from `HSTS_MAX_AGE` / `HSTS_INCLUDE_SUBDOMAINS`, off by default |
| `diagram/layout/glue.ts` | `findGlue`: Visio's point, edge and shape glue for a dragged or new line end; `pointOnSide` |
| `site/consent.ts` | Privacy-notice acceptance, versioned |
| `editor/recentTemplates.ts` | The last three template ids started (a small preference); `useRecentTemplates`; `recentFirst` orders the start page cards; `pruneRecentTemplates` forgets ids that are no longer templates |
| `editor/startTemplate.ts` | `startFromTemplate`: builds and opens a template, records it as recent, and marks the tabs in its `compare` pair |
| `site/csp.ts` | The pages' Content-Security-Policy for a nonce; `NONCE_HEADER` ([security](14-security.md#content-security-policy)) |
| `editor/levels.ts` | Roadmap levels computed from store actions |
| `site/maintenance.ts` | Reads maintenance settings; `Retry-After`; upcoming end |
| `site/contact.ts` | The Contact sales email: `SALES_QUESTIONS`, `salesEmail`, `salesMailto` |
| `site/plans.ts` | The plans on `/pricing`; `formatPrice`, `canSubscribe`, `isContactSales`, `contactSalesPlan`; plan limits (`checkSequenceCodeLines`, not enforced while `LIMITS_ENFORCED` is false) |

## `src/templates/`

| File | Purpose |
| --- | --- |
| `types.ts` | `TemplateDefinition` (category, keywords, `orientable`, `hidden`, `build(options)`), `TEMPLATE_CATEGORIES` |
| `index.ts` | `allTemplates`, `templates` (without the hidden ones), `getTemplate(id)`; re-exports `filterTemplates` |
| `filter.ts` | `filterTemplates`: search words and category for the templates page |
| `library/blank.ts` | Blank canvas |
| `summary.ts` | `describeTemplate`: "1 tab · 14 components", or for several tabs "3 tabs: Current, Transition, Target · 3 to 6 components each", shown on template cards (participants for a sequence) |
| `build.ts` | Lays out templates written as data (`CanvasSpec`), vertically or as horizontal lanes (steps placed by their place in the flow), and builds diagrams with fresh ids |
| `library/l0-architecture.ts` | Four-layer L0 example with connections |
| `library/three-tier.ts` | Three-tier web application, with an internal design (L2) |
| `library/event-driven.ts` | Event-driven microservices, with an internal design (L2) |
| `library/cross-functional.ts` | Swimlane process: one lane per team, hand-offs between lanes; vertical or horizontal |
| `library/c4-context.ts` | System context: people, our system, external systems |
| `library/data-pipeline.ts` | Sources, ingestion, lake and warehouse, consumption |
| `library/cloud-landing-zone.ts` | Public, private and data subnets with shared services, with an internal design (L2) |
| `library/migration-roadmap.ts` | Current, Transition and Target tabs |
| `library/serverless.ts` | Serverless API on managed services, with an internal design (L2) |
| `library/data-platform.ts` | Data and analytics platform |
| `library/flowchart.ts` | Process flowchart: pills, steps, decision diamonds, a database and a title text box, placed by hand |
| `library/current-vs-target.ts` | Two tabs, current and target, for Compare tabs (hidden for now) |
| `sequence-build.ts` | Builds a one-tab sequence diagram from Mermaid code (`sequenceFromMermaid`) or from participants and steps written as data |
| `library/sequence.ts` | A checkout flow as a sequence tab |
| `library/org-chart.ts` | Reporting lines: leadership, directors, managers, teams |
| `library/sequence-login.ts` | OAuth sign-in (authorisation code with PKCE) as a sequence tab |
| `library/incident-escalation.ts` | Swimlane process for escalating a customer problem to an incident; vertical or horizontal |
| `library/ci-cd-pipeline.ts` | Commit to production: build, tests, security scan, environments, monitoring |
| `library/security-zones.ts` | Internet, DMZ, application and data zones with security operations |
| `library/er-data-model.ts` | Entities by domain with key fields and relationship cardinality |

## `src/types/`

| File | Purpose |
| --- | --- |
| `file-system-access.d.ts` | Types for `showOpenFilePicker`, `showSaveFilePicker` and `getAsFileSystemHandle`, missing from TypeScript's DOM library |

## `tests/`

Unit tests mirroring `src/` ([testing](15-testing-and-qa.md#layout-of-the-test-suite)).

## `testerarmy/`

Browser tests run by TesterArmy ([testing](15-testing-and-qa.md#browser-tests-testerarmy)).

| File | Purpose |
| --- | --- |
| `tests.mjs` | The tests: plain-language steps, with `javascript` steps where the agent can't see or act |
| `sync.mjs` | `pnpm testerarmy:sync`: creates or updates them in a TesterArmy group, matched by title |
