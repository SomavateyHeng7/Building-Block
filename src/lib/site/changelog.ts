/**
 * What's new, newest first, for /changelog. Written for the people who use the app, not for developers: say what
 * they can now do, in a sentence. Add an entry when a release adds or changes something people will notice.
 */
export interface ChangelogEntry {
  /** ISO date, YYYY-MM-DD. */
  date: string;
  title: string;
  changes: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: "2026-12-21",
    title: "Save as Visio",
    changes: [
      "Export any diagram as a Visio drawing (.vsdx): every tab and internal design is a page, shapes keep their look, and connectors stay glued when you move things in Visio.",
      "Categories, details and your own fields go across as Shape Data, with layers and locks.",
      "Visio drawings made by Building Block open again with their shapes, categories, protocols and descriptions intact.",
    ],
  },
  {
    date: "2026-12-21",
    title: "Terms of use, and kinder error pages",
    changes: [
      "Read the terms of use, linked at the bottom of every page: your diagrams are yours, and stay on your device.",
      "If something goes wrong, copy the error details (never your diagram) and send them to us in one click.",
      "If Building Block is updated while you have it open, it says so and offers to reload, instead of failing to export.",
    ],
  },
  {
    date: "2026-12-16",
    title: "Command palette, architecture rules, linked views and more imports",
    changes: [
      "Press Ctrl+K (⌘K on a Mac) to run any command, or jump to a tab or component, by typing a few letters.",
      "Set your team's architecture rules, such as which tiers mustn't connect or which protocols are allowed, and Check shows where they're broken.",
      "Show one component on several tabs: rename it or change its details in one place and every view follows.",
      "Present flow by flow: each connection lights up in turn, in the order the flow goes.",
      "Thorough layout arranges a busy diagram in one go, across containers, with fewer crossing lines.",
      "Import Terraform, Mermaid flowcharts and CSV component or connection lists: they're drawn and laid out for you.",
    ],
  },
  {
    date: "2026-12-16",
    title: "Organise big diagrams: locks, layers, rulers, fields and Visio import",
    changes: [
      "Lock a shape so it can't be moved, resized or deleted by accident.",
      "Put shapes on layers, then hide or lock a whole layer at once.",
      "Show a dotted or lined grid, snap to it, and drag guides out of the rulers to line boxes up.",
      "Tidy just the boxes you've selected, or the whole tab, from the right-click menu.",
      "Add your own fields, such as Cost or Version, and fill them for every component from a spreadsheet.",
      "Write alt text for shapes and tabs, or let the app draft it; it goes into your exports.",
      "Import Visio drawings (.vsdx): pages, containers, connectors, Shape Data and layers come in as tabs.",
      "Shapes tapped in the palette go to a free spot instead of on top of each other.",
    ],
  },
  {
    date: "2026-12-16",
    title: "Drawing tools: line ends, free lines, basic shapes and more",
    changes: [
      "Choose the mark at each end of a line: arrows, UML's hollow triangle and diamonds, a circle, or crow's foot ends for data models.",
      "Drop a line's end anywhere along a component's side, not just in the middle; it stays there as the component moves.",
      "Add free lines from the palette or the right-click menu: drag their ends anywhere, hold Shift for straight or 45° lines, and give them a caption.",
      "Eight basic shapes: ellipse, triangle, hexagon, star, block arrow, callout, cloud and note.",
      "Rotate components a quarter turn, from the details panel or the right-click menu.",
      "Set a component's text colour, size, bold and italic, and its outline colour and style.",
      "Importing from draw.io keeps its ER and UML line ends, basic shapes and turned shapes.",
    ],
  },
  {
    date: "2026-12-16",
    title: "Moves your hands already know from Visio",
    changes: [
      "Hold Ctrl (⌘ on a Mac) while dragging a component to leave a copy where you drop it.",
      "Hold Shift while dragging to keep a move straight, or while resizing to keep a box's proportions.",
      "Give a component a name on two lines: press Shift+Enter while renaming it.",
      "Press Ctrl+H to find and replace words on every tab at once, or just this one. One undo puts them all back.",
      "Copy a box's or a line's style with Ctrl/⌘+Shift+C and paste it onto others with Ctrl/⌘+Shift+V, or from the right-click menu.",
      "Shift-dragging across the canvas selects connected components properly; before, it could leave nothing selected.",
    ],
  },
  {
    date: "2026-12-16",
    title: "Fixes to captions, presenting and selecting",
    changes: [
      "A connection's caption is drawn above any line that crosses it, and clicking or double-clicking it always picks its own connection.",
      "Presenting a sequence diagram fits the whole sheet on the screen, and the zoom buttons stay out of the way while you present.",
      "Shift-click adds a component, container or text box to the selection, as it already did for connections.",
      "Presenting from inside an internal design no longer leaves its component highlighted, and the presentation bar is easier to see in dark mode.",
    ],
  },
  {
    date: "2026-12-15",
    title: "Styled lines, your own icons, legend boxes and presenting",
    changes: [
      "Give a connection a colour, a thickness from thin to heavy, and open or filled arrowheads, to tell flows apart. Select several lines and set them all at once. Colours and thicknesses come in from draw.io too.",
      "Select several components to set their technology, owner, shape or icon together.",
      "Add your own icons, such as your cloud provider's, from PNG, JPEG, WebP or SVG files. They're kept small inside the diagram file, so they travel with it.",
      "Put a legend box on the canvas from the palette, a right-click, or Show on canvas in the Legend panel. It lists the categories used there and keeps up as you change them.",
      "Press F5, or the play button, to present: full screen, a tab at a time, with the arrow keys or Space to move on.",
      "Print PDFs on A4, A3, Letter or Legal paper, landscape or portrait. The diagram is scaled to fit the page.",
    ],
  },
  {
    date: "2026-12-15",
    title: "Right-click menus, front and back, and a zoom bar",
    changes: [
      "Right-click a component, container or text box for what you do most: rename, cut, copy, paste, duplicate, group, open its internal design or delete. Each item shows its shortcut, so you can learn them as you go.",
      "Right-click empty canvas to paste, or to add a component, container or text box right where you clicked.",
      "Bring to front and Send to back, from the menu or with Ctrl/⌘+Shift+] and [, put overlapping boxes in the order you want. A selected box now stays where it is in the order, as in Visio.",
      "A zoom bar at the bottom left shows how far you're zoomed in. Click the percentage for 50% to 200%, Fit everything or Fit selection. Ctrl/⌘ plus and minus zoom the canvas instead of the page, Ctrl/⌘ 0 goes to 100%, and Shift+1 and Shift+2 fit everything or the selection.",
      "F2 renames the selected box or edits a text box, as in Visio.",
    ],
  },
  {
    date: "2026-12-14",
    title: "Lines that move like Visio's",
    changes: [
      "Grab any straight part of a connection and drag it, without selecting it first. The part under the pointer lights up, so you can see what you're about to move.",
      "The parts of a line that leave and enter a component move too, so an L-shaped line can be pulled into a Z. A dragged part snaps into line with the line's ends and nearby components; hold Alt to place it freely.",
      "A selected connection shows a dot at each end: drag one, with a mouse or a finger, onto another component or one of its dots to move that end. Handles stay the same size at any zoom, and also move with the arrow keys.",
      "Drag a connection's caption to wherever it reads best, and right-click a connection for its caption, route, direction, reset and delete.",
      "Where two lines cross, one hops over the other, so a crossing doesn't look like a junction: right-angled and straight lines hop, and curves are hopped over.",
      "Shift-click lines to select several: drag one and the others move with it, or delete them together.",
      "From the keyboard, Alt and the arrow keys move a selected line's end to the next component that way.",
      "Connections now go round components in their way, and a component dropped on a line goes in the middle of it.",
      "New connections are drawn with right angles, so every part can be moved; Curved is still one click away under Route.",
      "Undo takes back a whole drag in one step, however long you paused in the middle of it.",
    ],
  },
  {
    date: "2026-11-18",
    title: "Lines that follow your components, and one-click connected components",
    changes: [
      "Connections now turn to the sides that face each other as you move components around, so lines no longer loop round the back. A line you drew to other sides on purpose stays where you put it, and the Sides switch in the details panel changes either way.",
      "Hover any component for blue arrows off each side: click one to add a connected component that way, or drag it onto another component to connect the two, or onto empty space to put the new one there.",
    ],
  },
  {
    date: "2026-11-18",
    title: "Containers inside containers",
    changes: [
      "Drag a container onto another one to put it inside, as you would a component: a region holding accounts holding VPCs, or a domain split into sub-domains. Drop a new container from the palette onto one to start it inside.",
      "Group (Ctrl/\u2318 + G) now works on containers too, and grouping boxes that share a container puts the new one inside it.",
      "Deleting or ungrouping a nested container keeps what was in it in the container around it. Mermaid and PlantUML exports keep the nesting.",
    ],
  },
  {
    date: "2026-11-06",
    title: "Quicker landscapes, consistent connections and internal designs that start from L1",
    changes: [
      "With nothing selected, the details panel counts what's on the canvas by category. Click a category to select everything in it.",
      "Typing what flows or the protocol on a connection now suggests what the diagram already uses, plus common protocols, so the same thing is spelled the same way everywhere.",
      "Give a connection an asynchronous protocol such as Kafka or SQS and the details panel offers to make its line dashed.",
      "Inside an internal design, click one of the component's L1 connections to go to that neighbour on the tab. A tick shows which neighbours the design already draws.",
      "Add the component's L1 neighbours to its internal design in one click: they appear in a dashed \u201cConnected at L1\u201d container, ready to connect to.",
      "The canvas now follows you: it zooms to the category you pick, the neighbours you add, and the component you go to.",
      "Double-click a connection, or select it and press Enter, to type what flows and its protocol right on the line.",
      "Pick a protocol with one tap from the chips under the field, and a new connection starts with the protocol you used last on that canvas.",
      "Press Ctrl/\u2318 + Enter to open the selected component's internal design, and Esc to come back. Going in and out now zooms smoothly instead of jumping.",
    ],
  },
  {
    date: "2026-11-04",
    title: "Resizing that lines up with the rest of your diagram",
    changes: [
      "Resizing a box now snaps to the edges of the boxes around it and to the same width or height as another box, with pink markers showing which boxes match. Hold Alt to resize freely.",
      "Resize handles are easier to tell apart from connection dots: drag a white corner square or anywhere along an edge to resize, and the round blue dot to draw a connection.",
    ],
  },
  {
    date: "2026-11-03",
    title: "Flowcharts like draw.io, sequence diagrams like Mermaid, and pixel-exact layout",
    changes: [
      "New Flowchart template: a process with steps, Yes/No decisions and exception paths. Check no longer asks flowchart steps for owners or their lines for protocols.",
      "Add draw.io's flowchart shapes from the left panel: process, decision, start/end, data, document, database and subprocess. Change any component's shape in its details.",
      "On a flowchart, hover a shape and click one of its blue arrows to add a connected shape in that direction, as in draw.io.",
      "Write on the canvas with text boxes: drag one in or press T, then double-click to type. Drop one on a container and it moves with the container.",
      "Line things up to the pixel: boxes snap to each other's edges and middles while you drag, with guides and the gaps shown in px. Arrow keys move 1 px (Shift 10), the details panel has exact X, Y, width and height, and holding Alt while pointing at another box measures the distance.",
      "Sequence diagrams now have loop, alt, opt, par, critical and break frames and activation bars, read from and written to Mermaid.",
      "The Mermaid code updates the sequence as you type, with colours and the lines it can't read marked in red. Click a line to select that step.",
      "Build a sequence without code: a toolbar adds participants, messages, notes and frames, you can double-click anything to rename it, and the details panel is back.",
      "A new sequence diagram now warns you before a reload loses it. If you leave anyway, the start page tells you and offers to keep recovery copies.",
      "The start, templates and home pages use more of a wide screen, and every template card shows a real preview.",
    ],
  },
  {
    date: "2026-10-30",
    title: "Review comments, version history and diagram code",
    changes: [
      "Add review comments to components and connections. Send the file to a reviewer, then merge their comments back with File → Merge comments from a file.",
      "Save named checkpoints in File → Version history, restore one, or open it as tabs and compare it with the current diagram.",
      "Export a tab as a Mermaid flowchart or as C4-PlantUML, for documentation kept in git.",
      "Add a link to a ticket, decision record or document on any component.",
      "Version history can now show what changed since a checkpoint, tab by tab, without adding tabs.",
      "Screen readers now hear what is selected (its category, technology, connections and open comments), what was added or removed, and which tab you are on. Keyboard focus is clearly visible on boxes and connections, and every dialog keeps Tab inside it.",
      "Components and connections with open comments now show a blue badge with the count; click it to read and reply.",
      "New solution document export: Markdown with each tab's components and connections, internal designs, the legend, open comments and version history. Choose PNG too to link the pictures.",
    ],
  },
  {
    date: "2026-10-29",
    title: "Reuse your work, and share it with reviewers",
    changes: [
      "Save a legend to a file and add it to any other diagram (Legend → Reuse).",
      "Start a new diagram from your own file on the Templates page: you get a copy, and the file is never changed.",
      "Add a logo and an accent colour to exports. They are saved in the diagram file and used by PNG, SVG, PDF and the viewer.",
      "New interactive viewer export: one HTML file with a tab per view, pan and zoom, that opens offline.",
      "Add the colours of C4 or ArchiMate to a legend with one click.",
    ],
  },
  {
    date: "2026-10-28",
    title: "Check before you share, and clearer saving",
    changes: [
      "The new Check button lists components nothing connects to, connections without a protocol and components without an owner, and takes you to each.",
      "Importing from draw.io now lays out components that were piled on top of each other.",
      "In browsers that can't save over a file (Safari and Firefox), Building Block now confirms each download, shows when you last downloaded, and reminds you every 5 minutes while changes are unsaved.",
    ],
  },
];
