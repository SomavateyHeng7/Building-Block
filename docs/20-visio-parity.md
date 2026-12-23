# 20. Visio Plan 2 parity

**Goal:** everything Microsoft Visio Plan 2 (the premium plan) offers, in Building Block. This page is the list we
check that against. Update it in the same change as the feature, and re-check Microsoft's own list each quarter:
[Compare Visio versions and features](https://support.microsoft.com/Visio/compare-visio-versions-and-features).

Features are matched, not copied: Building Block draws its own shapes and icons and has its own look. Microsoft's
stencils, templates and artwork are theirs and are never copied in. Where Visio's answer is a Microsoft 365
product (Word, PowerPoint, Excel, Power BI, Teams), the equivalent here is the open file format or an integration.

Status: **Have** · **Partial** (what's missing is said) · **Planned** (phase) · **No storage** (matched without storing anything;
see the decision at the end).

## Drawing and shapes

| Visio Plan 2 | Status | Here |
| --- | --- | --- |
| Basic shapes, flowchart shapes | Have | `shapes.ts`: process, decision, terminal, data, document, database, subprocess, ellipse, triangle, hexagon, star, arrow, callout, cloud, note |
| Containers and swimlanes, cross-functional flowcharts | Have | Containers with headers on any side; cross-functional template |
| Connectors: dynamic glue, right-angle/curved/straight, line jumps, line ends incl. crow's foot | Have | `ConnectionEdge`, `hops.ts`, `lineEnds.ts` |
| Layers (show, hide, lock) | Have | `features/layers.ts` |
| Rulers, guides, grid, snap, alignment, distribute, size and position fields | Have | `Rulers.tsx`, `guides.ts` |
| Moving a shape's text (text block, control handle) | Have | `labelPlace.ts`: in or beside the shape; the text can't be turned on its own |
| Rotation, grouping, locking (Protection) | Partial | Quarter turns only; free rotation planned (phase 2) |
| Format painter, themes | Partial | Format painter; diagram-wide colour themes planned (phase 2) |
| 250,000+ shapes and stencils | Partial | ~17 built-in icons + your own uploaded icons. Phase 1: AWS, Azure, Google Cloud and Kubernetes icon sets (each vendor publishes them for use in architecture diagrams); phase 2: searchable shape library and saving your own stencils |
| Network, rack, Active Directory diagrams | Planned | Phase 2 shape sets |
| UML: class, state, activity, use case, component | Partial | Sequence diagrams only; others phase 2 |
| BPMN 2.0 with validation | Planned | Phase 2: BPMN shapes + rules in Check |
| ER / database diagrams | Partial | ER template and crow's foot ends; table shapes with typed columns phase 2 |
| Org charts | Partial | Template; build from a spreadsheet phase 1 (Data Visualizer row) |
| Timelines, Gantt, calendars | Planned | Phase 3 |
| Floor plans, P&ID, electrical, engineering stencils | Planned | Phase 3 (lowest priority for architects) |
| Background pages, page tiling | Planned | Phase 2 |
| Ink and free-hand drawing | Planned | Phase 3 |

## Data

| Visio Plan 2 | Status | Here |
| --- | --- | --- |
| Shape Data | Have | Fields per diagram, filled by hand or from CSV (`features/fields.ts`) |
| Data Visualizer (Excel → flowchart / org chart) | Partial | CSV, Terraform and Mermaid import. Phase 1: `.xlsx` import and building flowcharts/org charts from rows |
| Data graphics (colour, icons, bars by data value) | Planned | Phase 1: rules that colour or badge shapes by a field's value |
| Link data to external sources, refresh | No storage | Phase 2: re-import the same spreadsheet to refresh fields and data graphics (matched by name). No live link to online sources |
| Reports on shape data | Have | Component and connection lists (CSV), solution document |
| Validation rules | Have | Architecture rules and Check (`features/rules.ts`, `hints.ts`) |

## Files, sharing and Office

| Visio Plan 2 | Status | Here |
| --- | --- | --- |
| Open .vsdx | Have | `import/importVisio.ts` |
| Save as .vsdx | **Have** | `export/exportVisio.ts`: pages, shapes with their geometry, containers, glued connectors, Shape Data, layers, locks, hyperlinks to internal designs. Sequence tabs are left out |
| PNG, SVG, PDF export | Have | Export dialog |
| Export to Word | Partial | Markdown solution document; `.docx` phase 1 |
| PowerPoint slide snippets | Partial | Present mode; `.pptx` export phase 1 |
| Print, multi-page tiling | Planned | Phase 1 |
| AutoCAD (.dwg/.dxf) import | Planned | Phase 3 (.dxf first) |
| Comments | Have | Review comments in the file, merged from copies |
| Version history | Have | Checkpoints in the file |
| Co-authoring in real time | No storage | Not offered: needs a server holding or relaying diagrams. Reviewers work on a copy and their comments are merged back (built) |
| Share by link, cloud storage | No storage | Phase 1: a read-only share link carrying the diagram in the address's `#` part, which browsers never send to the server (small diagrams; big ones share the file or the offline viewer). No cloud storage |
| Teams, Power BI integration | No storage | Not offered: they need Microsoft's cloud. The interactive viewer (`.html`), PNG and SVG can be posted in Teams or embedded anywhere |
| Accessibility checker | Partial | Alt text on shapes and tabs; a checker in Check phase 2 |
| Desktop app, offline | Have | Installable web app that works offline (service worker); a packaged desktop app phase 3 |
| Macros (VBA), ShapeSheet formulas | Planned | Phase 3: scripting with a safe, sandboxed API, not VBA |

## Phases

1. **Phase 1, files and data:** `.vsdx` export (done), cloud icon sets, data graphics, `.xlsx` import + Data
   Visualizer, `.docx` and `.pptx` export, printing, read-only share links (diagram in the `#` part).
2. **Phase 2, diagram types:** BPMN 2.0, UML (class, state, activity, use case), network and ER table shapes,
   shape library and own stencils, themes, free rotation, background pages, accessibility checker.
3. **Phase 3, specialist:** timelines/Gantt, engineering stencils, `.dxf` import, scripting, ink, desktop app.

Nothing is stored, in any phase: every feature works on the user's device and file (see the decision below).

## Decision: store nothing

Recorded in the [decision log](17-decision-log.md#visio-parity-without-a-server-december-2026): no backend,
accounts, database or relay that sees diagrams. Visio's cloud features are matched only in ways that store nothing
(share links in the `#` part, merged review copies, spreadsheet re-import, open formats); real-time co-authoring
and Teams/Power BI integration are not offered. Changing this needs a new decision entry, a new privacy notice and a
security review.

## Verifying a feature

- A round-trip test where there's a format (e.g. `tests/lib/diagram/export/exportVisio.test.ts` writes a `.vsdx`
  and reads it back with the Visio import).
- **Open it in the real product** before calling a format "Have": for `.vsdx`, open the export in Visio desktop and
  Visio for the web, move a shape (connectors should follow, container members move with it) and check Shape Data.
- A line in [What's new](13-public-pages.md) and in this table.
