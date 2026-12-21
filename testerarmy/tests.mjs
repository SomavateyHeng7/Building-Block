// The browser tests, as TesterArmy runs them: plain-language steps an AI agent follows in a real browser, with
// `javascript` steps where it can't see or do something itself (native file pickers, downloads, CSS classes,
// browser storage). `pnpm testerarmy:sync` creates or updates them in TesterArmy; see docs/15-testing-and-qa.md.
const act = (title) => ({ type: "act", title });
const assert = (title) => ({ type: "assert", title });
const js = (title, code) => ({ type: "javascript", title, code });

const consent = act(
  "Open the /diagrams page. If a 'Before you start' privacy dialog appears, tick its checkbox and click 'Accept and continue'.",
);
const openTemplate = (name) => [
  consent,
  act(`On the 'Start a diagram' page, click the '${name}' template.`),
  assert("The editor opens (URL ends in /editor) and the diagram's components are shown on the canvas."),
];
const ok = "return { success: true };";
const fail = (reason) => `return { success: false, reason: ${reason} };`;

// Save and export end in a download the agent can't inspect, so record them instead of downloading.
const captureDownloads = js(
  "Hide the native file pickers and record downloads",
  `for (const name of ["showSaveFilePicker", "showOpenFilePicker"]) Object.defineProperty(window, name, { value: undefined, configurable: true });
window.__downloads = [];
const click = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function () {
  if (this.download && this.href.startsWith("blob:")) { window.__downloads.push({ name: this.download, href: this.href }); return; }
  return click.call(this);
};
${ok}`,
);
const expectDownload = (title, check, extra = "") =>
  js(
    title,
    `return (async () => {
  const last = (window.__downloads || []).at(-1);
  if (!last) ${fail('"nothing was downloaded"')}
  if (!(${check})) ${fail('"downloaded " + last.name')}
  ${extra}
  ${ok}
})();`,
  );
const pngIsAPicture = `const size = (await (await fetch(last.href)).blob()).size;
  if (size <= 10000) ${fail('"the PNG is only " + size + " bytes"')}`;
// The native open picker can't be driven, so hand the app a file through a stand-in picker.
const stubOpenPicker = (title, text, name) =>
  js(
    title,
    `const file = new File([${text}], ${JSON.stringify(name)}, { type: "application/json" });
const handle = { kind: "file", name: file.name, getFile: async () => file };
Object.defineProperty(window, "showOpenFilePicker", { value: async () => [handle], configurable: true });
Object.defineProperty(window, "showSaveFilePicker", { value: async () => { throw new DOMException("cancelled", "AbortError"); }, configurable: true });
${ok}`,
  );
// A file input can't be driven through the native picker, so the file is handed to it directly.
const putFile = (title, selector, parts, name, type) =>
  js(
    title,
    `const input = document.querySelector(${JSON.stringify(selector)});
if (!input) ${fail('"the file input isn\'t on the page"')}
const data = new DataTransfer();
data.items.add(new File([${parts}], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} }));
input.files = data.files;
input.dispatchEvent(new Event("change", { bubbles: true }));
${ok}`,
  );
// A small Visio drawing (made by tests/lib/diagram/import/importVisio.test.ts's builder): a "Checkout" page with a
// "Back office" container holding Billing (Shape Data: Cost 120, on the Finance layer) and Ledger DB, a Paid?
// decision, an Internet cloud, and two connectors.
const SAMPLE_VSDX = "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";
const exportPngOnly = [
  act("Click 'Export'."),
  act(
    "In the Export dialog, tick 'PNG image' and untick every other format (SVG image, PDF, Component list, Connection list, Diagram file).",
  ),
  act("Click the 'Download' button in the Export dialog."),
];
const countOf = (selector) => `document.querySelectorAll(${JSON.stringify(selector)}).length`;
const remember = (key, selector) =>
  js(`Remember how many ${key} there are`, `sessionStorage.setItem("ta:${key}", String(${countOf(selector)}));\n${ok}`);
const expectCount = (key, selector, delta) =>
  js(
    `There are ${delta === 0 ? "as many" : delta > 0 ? `${delta} more` : `${-delta} fewer`} ${key} than remembered`,
    `const want = Number(sessionStorage.getItem("ta:${key}")) + ${delta};
const have = ${countOf(selector)};
if (have !== want) ${fail("`expected ${want} " + key + ", found ${have}`")}
${ok}`,
  );
const noSidewaysScroll = js(
  "The page doesn't scroll sideways",
  `const { scrollWidth, clientWidth } = document.documentElement;
if (scrollWidth > clientWidth) ${fail("`page is ${scrollWidth}px wide on a ${clientWidth}px screen`")}
${ok}`,
);
const recoveryCopy = (want) =>
  js(
    want ? "A recovery copy is kept in the browser" : "No recovery copy is kept in the browser",
    `const has = !!localStorage.getItem("bb:recovery:copy");
if (has !== ${want}) ${fail(`"recovery copy ${want ? "missing" : "still there"}"`)}
${ok}`,
  );
const startBlankWithContainer = [
  act("Click 'New blank diagram'."),
  act("If an 'Edit' button is shown in the toolbar, click it to switch to editing."),
  act("On the empty canvas, click the 'Container' button."),
  assert("The canvas shows exactly one container."),
];

const desktop = { viewport: "desktop" };
const tablet = { viewport: "tablet" };
const mobile = { viewport: "mobile" };

const DRAWIO = `<mxfile><diagram name="Platform"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="lane" value="Core Systems" style="swimlane;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="320" height="200" as="geometry"/></mxCell><mxCell id="a" value="Orders" style="fillColor=#dae8fc;" vertex="1" parent="lane"><mxGeometry x="20" y="40" width="120" height="60" as="geometry"/></mxCell><mxCell id="b" value="Payments" style="fillColor=#d5e8d4;" vertex="1" parent="1"><mxGeometry x="500" y="80" width="120" height="60" as="geometry"/></mxCell><mxCell id="e" value="Charge" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`;
const RESPONSIVE_PAGES = ["/", "/diagrams", "/templates", "/privacy", "/contact", "/this-page-does-not-exist"];

// Templates hidden from the start page (src/templates/index.ts): tests that open one are held back from the sync
// (and so left as they are in TesterArmy) until it's shown again.
const HIDDEN_TEMPLATES = ["Current vs target state"];
const opensHiddenTemplate = (test) =>
  test.steps.some((step) => HIDDEN_TEMPLATES.some((name) => step.title.includes(`'${name}' template`)));

const allTests = [
  // consent.spec.ts
  {
    title: "Privacy notice comes first; Not now goes home",
    settings: desktop,
    steps: [
      act("Open the /diagrams page."),
      assert("A 'Before you start' dialog is shown and its 'Accept and continue' button is disabled."),
      act("Click 'Not now'."),
      assert("The home page is shown (the URL path is /)."),
    ],
  },
  {
    title: "Accepting the privacy notice lets people in and is remembered",
    settings: desktop,
    steps: [
      act("Open the /diagrams page."),
      act("In the 'Before you start' dialog, tick the checkbox and click 'Accept and continue'."),
      assert("The dialog is gone and the 'Start a diagram' heading is shown."),
      act("Reload the page."),
      assert("The 'Start a diagram' heading is shown and the 'Before you start' dialog doesn't come back."),
    ],
  },
  // compare.spec.ts
  {
    title: "Compare tabs lists what changed and jumps to it",
    settings: desktop,
    steps: [
      ...openTemplate("Current vs target state"),
      captureDownloads,
      act("Click 'Compare tabs' in the toolbar."),
      assert("The Compare tabs dialog compares From 'Current' To 'Target', and its list mentions 'added'."),
      assert("The list has a Removed entry for 'Legacy CRM'."),
      assert(
        "The Changed entry for 'Customer Website' says 'Category: Product Components → Enhancement Components'.",
      ),
      act("Click 'Download change list'."),
      expectDownload(
        "The change list downloads as current-vs-target-state-current-vs-target.csv",
        'last.name === "current-vs-target-state-current-vs-target.csv"',
      ),
      act("Click the Added entry for 'Mobile App'."),
      assert("The dialog closes, the 'Target' tab is selected, and the 'Mobile App' component is selected on the canvas."),
    ],
  },
  {
    title: "Cross-functional template opens as swimlanes with hand-offs",
    settings: desktop,
    steps: [
      ...openTemplate("Cross-functional process"),
      assert("Lanes named Requester, Manager, Finance, Procurement and Supplier are shown side by side."),
      assert("The 'Draft Request' component sits in the Requester lane, 'Issue Purchase Order' in Procurement and 'Deliver Goods' in the Supplier lane."),
      assert("Connections link the lanes, including dashed ones labelled 'Rejected, revise' and 'Over budget'."),
    ],
  },
  {
    title: "Templates can be searched and filtered by category",
    settings: desktop,
    steps: [
      consent,
      act("Open the /templates page."),
      act("Type 'roadmap' into the 'Search templates' box."),
      assert("Only 'Migration roadmap' is listed, and the count reads '1 of' the total number of templates."),
      act("Clear the search box, then click the 'Process' category button."),
      assert("Only 'Cross-functional process', 'Incident escalation' and 'Flowchart' are listed and the 'Process' button is shown as selected."),
      act("Type 'kubernetes' into the search box."),
      assert("The page says 'No template matches that search.' and offers 'Clear search and filters'."),
      act("Click 'Clear search and filters'."),
      assert("All the templates are listed again and the 'All' button is selected."),
    ],
  },
  {
    title: "Cross-functional lanes can run vertically or horizontally",
    settings: desktop,
    steps: [
      consent,
      act("Open the /templates page."),
      assert("The 'Cross-functional process' card has 'Vertical lanes' and 'Horizontal lanes' buttons, with 'Vertical lanes' selected."),
      act("Click 'Horizontal lanes' on the 'Cross-functional process' card, then click the card."),
      assert("The editor opens (URL ends in /editor) and the Requester lane is shown above the Manager lane, as rows."),
      act("Go back to the /templates page."),
      assert("The 'Recently used' row lists 'Cross-functional process'."),
    ],
  },
  {
    title: "Recently used templates are offered on the start page",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Go back to the /diagrams page."),
      assert("A 'Recently used:' row shows 'Three-tier web application', and the page offers 'All 18 templates'."),
      assert("The start page shows six template cards, not all eighteen, and 'Three-tier web application' is the first card, marked 'Recently used'."),
    ],
  },
  {
    title: "The start page links to the templates page by category",
    settings: desktop,
    steps: [
      consent,
      act("Open the /diagrams page."),
      assert("A 'Browse by category' row shows 'Architecture', 'Process', 'Planning' and 'Sequence', each with a count in brackets."),
      act("Click the 'Process' category."),
      assert("The /templates page opens (URL contains category=Process) with the 'Process' button selected, listing only 'Cross-functional process', 'Incident escalation' and 'Flowchart'."),
    ],
  },
  {
    title: "Migration roadmap opens with Current and Target compared",
    settings: desktop,
    steps: [
      consent,
      act("Open the /templates page and click the 'Migration roadmap' card."),
      assert("The editor opens (URL ends in /editor) on the 'Current' tab."),
      assert("A bar reading 'Changes:' with 'Current' and 'Target' is shown, with a legend of Added, Changed and Removed."),
      assert("On the Current tab the 'Monolith' component is marked 'Removed'."),
      act("Click 'Stop showing' in the bar."),
      assert("The bar and the 'Removed' marks are gone."),
    ],
  },
  {
    title: "Templates page lists every template",
    settings: desktop,
    steps: [
      consent,
      act("Open the /templates page."),
      assert(
        "These templates are all listed: Blank canvas, L0 Architecture, Three-tier web application, Event-driven microservices, Cross-functional process, System context (C4), Data pipeline, Cloud landing zone, Migration roadmap, Serverless API, Data and analytics platform, Flowchart, Sequence diagram, Incident escalation, CI/CD pipeline, Network security zones, Data model (ER), Sign-in sequence (OAuth), Org chart; 'Current vs target state' is not. The count reads '19 templates'.",
      ),
    ],
  },
  {
    title: "Compare marks changes on the canvas, on both tabs, until stopped",
    settings: desktop,
    steps: [
      ...openTemplate("Current vs target state"),
      act("Click 'Compare tabs', then 'Show on canvas' in the dialog."),
      assert("The 'Target' tab is selected."),
      js(
        "Mobile App is marked added and Customer Website changed",
        `const text = (cls) => [...document.querySelectorAll(".react-flow__node." + cls)].map((node) => node.textContent);
if (!text("bb-change-added").some((t) => t.includes("Mobile App"))) ${fail('"Mobile App not marked added"')}
if (text("bb-change-changed").filter((t) => t.includes("Customer Website")).length !== 1) ${fail('"Customer Website not marked changed"')}
${ok}`,
      ),
      act("Click the 'Current' tab."),
      js(
        "Legacy CRM is marked removed",
        `const removed = [...document.querySelectorAll(".react-flow__node.bb-change-removed")].filter((node) => node.textContent.includes("Legacy CRM"));
if (removed.length !== 1) ${fail('"Legacy CRM not marked removed"')}
${ok}`,
      ),
      act("Click 'Stop showing'."),
      js(
        "Nothing is marked any more",
        `if (${countOf(".react-flow__node.bb-change")}) ${fail('"changes still marked"')}\n${ok}`,
      ),
    ],
  },
  // connections.spec.ts
  {
    title: "A connection's route can be changed, its line dragged clear, then put back",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      act(
        "Click components on the canvas one at a time until the side panel lists a connection, then click that connection in the panel.",
      ),
      assert("The side panel shows the 'Connection' heading."),
      act("In the panel, choose the 'Curved' route."),
      assert("'Curved' is the selected route."),
      act("On the canvas, drag the 'Move the line' dot on the selected connection about 80 pixels down."),
      assert("A 'Reset line' button appears in the panel."),
      act("Click 'Reset line'."),
      assert("The 'Reset line' button is gone."),
    ],
  },
  {
    title: "A line is dragged by its parts like Visio's, snaps back into place, and undoes in one step",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Hover the line from 'Admin Console' to 'Load Balancer', on the part that leaves 'Admin Console'."),
      assert("That part of the line shows a light blue band and the line turns blue."),
      act("Press on that part of the line and drag it about 80 pixels down, pausing for two seconds halfway, then let go."),
      assert("The line now leaves 'Admin Console' with a short piece, then turns down, so it stays made of right angles."),
      assert("The line is selected: the side panel shows the 'Connection' heading and a 'Reset line' button."),
      assert("Small white dots with a blue ring show near both ends of the selected line."),
      act("Press Ctrl+Z (Cmd+Z on a Mac) once."),
      assert("The line is back where it was before the drag, and 'Reset line' is gone."),
      act("Drag the same part of the line about 40 pixels down, then back up to about 2 pixels from where it started, and let go."),
      assert("The line snapped back exactly to its first place: no small kink, and no 'Reset line' button."),
    ],
  },
  {
    title: "A line's end is moved by its dot, its caption is dragged, and its menu changes its route",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click the line from 'Admin Console' to 'Load Balancer' to select it."),
      assert("Small white dots with a blue ring show at both ends of the selected line."),
      act("Drag the dot at the 'Load Balancer' end onto the middle of the 'Cache' component, and let go."),
      assert("The line now goes from 'Admin Console' to 'Cache', and the side panel says 'Admin Console → Cache'."),
      act("Press Ctrl+Z (Cmd+Z on a Mac) once."),
      assert("The line goes to 'Load Balancer' again."),
      act("Drag the line's caption 'Admin requests · HTTPS' about 40 pixels down, and let go."),
      assert("The caption now sits below the line, and a 'Reset line' button shows in the side panel."),
      act("Right-click the line."),
      assert("A menu shows 'Type caption', 'Right angles', 'Curved', 'Straight', 'Reverse direction', 'Reset line' and 'Delete'."),
      act("Click 'Straight' in the menu."),
      assert("The menu closes, and the line is now a single straight line; 'Straight' is the selected route in the side panel."),
    ],
  },
  {
    title: "A component connects to a container, the arrow's end moves, and the arrow is deleted",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      remember("connections", ".react-flow__edge"),
      act(
        "Hover the first component on the canvas, then drag from its bottom connection dot to the top connection dot of the last container.",
      ),
      expectCount("connections", ".react-flow__edge", 1),
      assert("The side panel shows a 'Connection' from that component to that container ('<component> → <container>')."),
      act("Drag the selected arrow's head (its end at the container) onto the top connection dot of a different component."),
      assert("The panel now shows the connection going to that other component."),
      expectCount("connections", ".react-flow__edge", 1),
      act("Press the Delete key."),
      expectCount("connections", ".react-flow__edge", 0),
      assert("The panel no longer shows a 'Connection' heading."),
    ],
  },
  // details-panel.spec.ts
  {
    title: "A component connects to a container from the panel's picker",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      remember("connections", ".react-flow__edge"),
      act("Click the first component on the canvas."),
      act("In the side panel's 'Connect to another component or container' dropdown, choose the name of the last container on the canvas."),
      expectCount("connections", ".react-flow__edge", 1),
    ],
  },
  {
    title: "With the details panel in a drawer, Esc in a field keeps it open and the note badge reopens it",
    settings: tablet,
    steps: [
      ...openTemplate("L0 Architecture"),
      act("If an 'Edit' button is shown in the toolbar, click it to switch to editing."),
      act("Click the first component on the canvas, then click the 'Details' button."),
      assert("The details drawer is open."),
      act("Type 'Risk: vendor lock-in' in the drawer's Notes field, then press Escape while still in the field."),
      assert("The details drawer is still open."),
      act("Click 'Close panel'."),
      assert("The details drawer is closed."),
      act("Click the first 'Edit notes' badge on the canvas."),
      assert("The details drawer is open again with the cursor in the Notes field."),
    ],
  },
  // files.spec.ts
  {
    title: "Draw, save as a file, and open it again",
    settings: desktop,
    steps: [
      consent,
      captureDownloads,
      ...startBlankWithContainer,
      act("Press Ctrl+S."),
      expectDownload(
        "The diagram saves as untitled-diagram.json",
        'last.name === "untitled-diagram.json"',
        `sessionStorage.setItem("ta:saved", await (await fetch(last.href)).text());`,
      ),
      act("Open the /diagrams page."),
      stubOpenPicker("Offer the saved file to the open picker", 'sessionStorage.getItem("ta:saved")', "saved.json"),
      act("Click 'Open a diagram file'."),
      assert("The editor opens (URL ends in /editor) with exactly one container on the canvas."),
    ],
  },
  {
    title: "A broken diagram file is refused with a message",
    settings: desktop,
    steps: [
      consent,
      stubOpenPicker("Offer a broken file to the open picker", '"not json"', "notes.json"),
      act("Click 'Open a diagram file'."),
      assert("An alert says 'Couldn't open \"notes.json\"', and the page stays on /diagrams."),
    ],
  },
  {
    title: "Export a PNG of the template",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      captureDownloads,
      ...exportPngOnly,
      expectDownload("A real PNG picture downloads", "last.name.endsWith('.png')", pngIsAPicture),
    ],
  },
  // grouping.spec.ts
  {
    title: "Deleting a container asks about its components, and they can be grouped again",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      remember("containers", ".react-flow__node-container"),
      remember("components", ".react-flow__node-block"),
      act("Click the header of the first container on the canvas, then press Delete."),
      assert("A confirmation says the container holds some components."),
      act("Click 'Keep components'."),
      expectCount("containers", ".react-flow__node-container", -1),
      expectCount("components", ".react-flow__node-block", 0),
      act("Click the first component on the canvas, then press Ctrl+G."),
      expectCount("containers", ".react-flow__node-container", 0),
      assert("The side panel shows the 'Container' heading."),
      act("Press Delete, then click 'Delete everything' in the confirmation."),
      expectCount("containers", ".react-flow__node-container", -1),
      expectCount("components", ".react-flow__node-block", -1),
    ],
  },
  // import.spec.ts
  {
    title: "A pasted Mermaid sequence diagram opens as a new diagram",
    settings: desktop,
    steps: [
      consent,
      act("Click 'Import from Visio, draw.io or Mermaid'."),
      act(
        "Paste this text into the dialog's text box, keeping the line breaks, then click 'Open':\nsequenceDiagram\n  title Login\n  actor User\n  User->>App: Sign in\n  App-->>User: Welcome",
      ),
      assert("The editor opens with a message saying 'Imported \"Login\"'."),
      assert("The sequence sheet shows a 'User' participant drawn as a person."),
    ],
  },
  {
    title: "A draw.io diagram is added as a tab, with its shapes, container, colours and arrow",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      remember("tabs", "[role=tab]"),
      act("Open the 'File' menu and choose 'Import Visio, draw.io or Mermaid…'."),
      js(
        "Paste the draw.io diagram into the import box",
        `const box = document.querySelector("[role=dialog] textarea");
if (!box) ${fail('"no import text box"')}
Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(box, ${JSON.stringify(DRAWIO)});
box.dispatchEvent(new Event("input", { bubbles: true }));
${ok}`,
      ),
      act("Click 'Add as new tabs' in the import dialog."),
      expectCount("tabs", "[role=tab]", 1),
      assert("A new 'Platform' tab is selected."),
      js(
        "The tab has one container, two components and one arrow",
        `const found = [${countOf(".react-flow__node-container")}, ${countOf(".react-flow__node-block")}, ${countOf(".react-flow__edge")}];
if (found.join() !== "1,2,1") ${fail("`containers, components, arrows: ${found}`")}
${ok}`,
      ),
      assert("The legend has an entry named 'Imported #dae8fc'."),
      act("Press Ctrl+Z."),
      expectCount("tabs", "[role=tab]", 0),
    ],
  },
  {
    title: "A Mermaid flowchart gets a clear message pointing to draw.io",
    settings: desktop,
    steps: [
      consent,
      act("Click 'Import from Visio, draw.io or Mermaid'."),
      act("Paste this text into the dialog's text box, keeping the line break, then click 'Open':\nflowchart LR\n  A --> B"),
      assert("The dialog shows an error telling you to import a draw.io file instead."),
    ],
  },
  // legend-order.spec.ts
  {
    title: "Legend entries reorder by dragging or arrow keys, and a removed one's items move to another",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      act("Note the order of the entries in the Legend panel."),
      act("Drag the first legend entry's move handle down below the third entry."),
      assert("The legend order is now: the old 2nd, the old 3rd, the old 1st, then the rest unchanged."),
      act("With the moved entry's handle focused, press the Up arrow key twice."),
      assert("The legend is back in its original order, and the handle still has keyboard focus."),
      act(
        "Hover a legend entry that is in use (shows 'Used by'), click its Remove button, choose a different entry to move its items to, and click 'Move and remove'.",
      ),
      assert("That entry is gone from the legend and the other entries keep their order."),
      js(
        "No component is left without a legend entry (dashed)",
        `if (${countOf(".react-flow__node-block[style*='dashed']")}) ${fail('"some components are dashed"')}\n${ok}`,
      ),
    ],
  },
  // legend.spec.ts
  {
    title: "A legend entry is renamed by double-clicking its name, and Esc cancels",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      act("Click the first entry name in the Legend panel once."),
      assert("No rename text box opens."),
      act("Double-click that entry name, type 'Retiring' in the 'Legend entry name' box, and press Escape."),
      assert("The entry keeps its original name."),
      act("Double-click that entry name again, type 'Retiring', and press Enter."),
      assert("The rename box closes and the legend shows an entry named 'Retiring'."),
      act("Click the Legend panel's 'Add' button."),
      assert("A new entry appears with the cursor in its name box, ready to type."),
    ],
  },
  // recovery.spec.ts
  {
    title: "Recovery copy is off by default: nothing is kept",
    settings: desktop,
    steps: [
      consent,
      assert("The 'Keep a recovery copy' checkbox is not ticked."),
      captureDownloads,
      ...startBlankWithContainer,
      act("Wait about one second."),
      recoveryCopy(false),
      act("Open the /diagrams page, leaving without saving if the browser asks."),
      assert("No 'Unsaved changes' card is shown."),
    ],
  },
  {
    title: "With recovery on, unsaved changes survive leaving, and saving removes the copy",
    settings: desktop,
    steps: [
      consent,
      act("Tick 'Keep a recovery copy'."),
      ...startBlankWithContainer,
      act("Wait about two seconds."),
      recoveryCopy(true),
      act("Open the /diagrams page, leaving without saving if the browser asks."),
      assert("An 'Unsaved changes' card shows 'Untitled Diagram'."),
      act("Click 'Recover' on that card."),
      assert("The editor opens with exactly one container on the canvas."),
      captureDownloads,
      act("Press Ctrl+S, then wait about one second."),
      recoveryCopy(false),
    ],
  },
  {
    title: "Discarding a recovery copy on the start page deletes it",
    settings: desktop,
    steps: [
      consent,
      act("Tick 'Keep a recovery copy'."),
      ...startBlankWithContainer,
      act("Wait about two seconds."),
      recoveryCopy(true),
      act("Open the /diagrams page, leaving without saving if the browser asks."),
      act("On the 'Unsaved changes' card, click 'Discard', then confirm with 'Delete the changes?'."),
      assert("The 'Unsaved changes' card is gone."),
      recoveryCopy(false),
    ],
  },
  {
    title: "Turning recovery off from the File menu deletes the copy",
    settings: desktop,
    steps: [
      consent,
      act("Tick 'Keep a recovery copy'."),
      ...startBlankWithContainer,
      act("Wait about two seconds."),
      recoveryCopy(true),
      act("Open the 'File' menu and click 'Keep a recovery copy' to turn it off, then wait about one second."),
      recoveryCopy(false),
    ],
  },
  // responsive.spec.ts: every page, on each screen size the specs ran on.
  ...Object.entries({ desktop, tablet, mobile }).flatMap(([name, settings]) => [
    {
      title: `Every page fits a ${name} screen`,
      settings,
      steps: [consent, ...RESPONSIVE_PAGES.flatMap((path) => [act(`Open the ${path} page.`), noSidewaysScroll])],
    },
    {
      title: `The editor and its File menu fit a ${name} screen`,
      settings,
      steps: [
        ...openTemplate("L0 Architecture"),
        noSidewaysScroll,
        js(
          "Tabs stay in their 36px row",
          `const tab = document.querySelector("[role=tab]");
if (!tab) ${fail('"no tab"')}
const height = tab.getBoundingClientRect().height;
if (height > 36) ${fail("`tab is ${height}px tall`")}
${ok}`,
        ),
        act("Click the 'File' button."),
        js(
          "The File menu is inside the screen",
          `const menu = document.querySelector("[role=menu]");
if (!menu) ${fail('"File menu not open"')}
const { left, right } = menu.getBoundingClientRect();
if (left < 0 || right > window.innerWidth) ${fail("`menu spans ${left}–${right} on a ${window.innerWidth}px screen`")}
${ok}`,
        ),
        noSidewaysScroll,
      ],
    },
  ]),
  // search.spec.ts
  {
    title: "Search finds a component on another tab and goes to it",
    settings: desktop,
    steps: [
      ...openTemplate("Current vs target state"),
      assert("The 'Current' tab is selected."),
      act("Click 'Find in diagram', type 'mobile' in the search box."),
      assert("The first result is 'Mobile App'."),
      act("Press Enter."),
      assert("The search dialog closes, the 'Target' tab is selected, and 'Mobile App' is selected on the canvas."),
    ],
  },
  {
    title: "Ctrl+F opens search and says when nothing matches",
    settings: desktop,
    steps: [
      ...openTemplate("Current vs target state"),
      act("Click an empty part of the canvas, then press Ctrl+F."),
      act("Type 'zzzz' in the 'Find in diagram' search box."),
      assert("The dialog says 'Nothing matches'."),
      act("Press Escape."),
      assert("The search dialog is closed."),
    ],
  },
  // sequence.spec.ts
  {
    title: "The sequence template draws its flow, and a message is drawn between lifelines",
    settings: desktop,
    steps: [
      ...openTemplate("Sequence diagram"),
      assert("The sequence sheet shows a 'Customer' participant drawn as a person, and message 1 'Place order'."),
      remember("messages", ".bb-sequence-sheet [data-step]"),
      act(
        "Drag horizontally from the second participant's lifeline (just below its header, above the first message) to the fourth participant's lifeline.",
      ),
      expectCount("messages", ".bb-sequence-sheet [data-step]", 1),
      assert("A text field has opened on the sheet, over the new message, for typing its name."),
      act("Type 'Refund' and press Enter."),
      assert("The sheet shows a 'Refund' message as the first message, and the Mermaid code on the left has a line ending in ': Refund'."),
      act("Click the 'Refund' message on the sheet, then press the Down arrow key."),
      assert("'Refund' is now the second message."),
      act("Press Delete."),
      expectCount("messages", ".bb-sequence-sheet [data-step]", 0),
      act("Press Ctrl+Z."),
      expectCount("messages", ".bb-sequence-sheet [data-step]", 1),
    ],
  },
  {
    title: "A sequence tab is added beside an architecture tab and filled from the code",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      act("Click 'Add a sequence tab'."),
      assert("A selected tab named 'Sequence 2' (sequence diagram) asks 'Who takes part in this flow?'."),
      act("Click 'Write Mermaid code'."),
      act("Replace all the code in the left panel with: sequenceDiagram (then a new line) actor Architect (then a new line) participant Microservices. There's no button to press: wait a moment."),
      assert("The sheet shows an 'Architect' participant drawn as a person and a 'Microservices' participant."),
      act("Drag horizontally from the Architect's lifeline (just below its header) to the Microservices lifeline."),
      assert("The sheet has exactly one message."),
      act("Press Escape, then press the 'c' key."),
      act("Click the first tab."),
      assert("The architecture canvas with its components is shown again."),
    ],
  },
  {
    title: "A sequence tab exports as a picture",
    settings: desktop,
    steps: [
      ...openTemplate("Sequence diagram"),
      captureDownloads,
      ...exportPngOnly,
      expectDownload("checkout-flow.png downloads and is a real picture", 'last.name === "checkout-flow.png"', pngIsAPicture),
    ],
  },
  // view-mode.spec.ts
  {
    title: "Phone screens open diagrams in view mode: tap for details, nothing moves",
    settings: mobile,
    steps: [
      ...openTemplate("L0 Architecture"),
      assert("An 'Edit' button is shown, and there are no 'Add' or 'Undo' buttons."),
      js(
        "Remember where Customer Portal sits next to Mobile App",
        `const box = (name) => [...document.querySelectorAll(".react-flow__node-block")].find((node) => node.textContent.includes(name))?.getBoundingClientRect();
const [a, b] = [box("Customer Portal"), box("Mobile App")];
if (!a || !b) ${fail('"components not found"')}
sessionStorage.setItem("ta:offset", JSON.stringify([Math.round(a.x - b.x), Math.round(a.y - b.y)]));
${ok}`,
      ),
      act("Drag the 'Customer Portal' component about 80 pixels down and to the right."),
      js(
        "Customer Portal kept its place next to Mobile App (the view panned instead)",
        `const box = (name) => [...document.querySelectorAll(".react-flow__node-block")].find((node) => node.textContent.includes(name)).getBoundingClientRect();
const [a, b] = [box("Customer Portal"), box("Mobile App")];
const now = JSON.stringify([Math.round(a.x - b.x), Math.round(a.y - b.y)]);
if (now !== sessionStorage.getItem("ta:offset")) ${fail('"the component moved"')}
${ok}`,
      ),
      act("Tap the 'Customer Portal' component."),
      assert("A Details sheet shows the 'Customer Portal' heading and a Connections section."),
      act("Tap 'Close details'."),
      assert("The Details sheet is closed."),
      act("Tap the 'Legend' button."),
      assert("The Details sheet shows the 'Legend' heading."),
      act("Tap 'Edit'."),
      assert("The 'Add' and 'Undo' buttons are shown."),
    ],
  },
  {
    title: "Screens 768px and wider open diagrams in edit mode",
    settings: tablet,
    steps: [
      ...openTemplate("L0 Architecture"),
      assert("An 'Undo' button is shown and there is no 'Edit' button."),
    ],
  },
  // offline.spec.ts
  {
    title: "The app can be installed: manifest with icons and diagram file handling",
    settings: desktop,
    steps: [
      act("Open the home page."),
      js(
        "The web app manifest is complete and its icons load",
        `return (async () => {
  const response = await fetch("/manifest.webmanifest");
  if (!response.ok) ${fail('"manifest: " + response.status')}
  const manifest = await response.json();
  if (manifest.start_url !== "/diagrams") ${fail('"start_url is " + manifest.start_url')}
  if (manifest.display !== "standalone") ${fail('"display is " + manifest.display')}
  const sizes = manifest.icons.map((icon) => icon.sizes);
  if (!sizes.includes("192x192") || !sizes.includes("512x512")) ${fail('"icon sizes: " + sizes')}
  if (!manifest.file_handlers?.[0]?.accept?.["application/json"]?.includes(".json")) ${fail('"no .json file handler"')}
  for (const icon of manifest.icons) if (!(await fetch(icon.src)).ok) ${fail('"icon missing: " + icon.src')}
  ${ok}
})();`,
      ),
    ],
  },
  {
    title: "After one visit, the app's pages are cached for offline use",
    settings: desktop,
    steps: [
      act("Open the home page and wait about five seconds."),
      js(
        "The service worker controls the page and has cached the start page, the editor and the other pages",
        `return (async () => {
  await navigator.serviceWorker.ready;
  for (let i = 0; i < 20 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 500));
  if (!navigator.serviceWorker.controller) ${fail('"no service worker controls the page"')}
  for (const path of ["/diagrams", "/editor", "/contact"]) if (!(await caches.match(path))) ${fail('"not cached: " + path')}
  ${ok}
})();`,
      ),
    ],
  },
  // Added with multi-word search, the tab actions group, linked participants and the contrast fix.
  {
    title: "Search with several words finds what has them all, and highlights them",
    settings: desktop,
    steps: [
      ...openTemplate("Current vs target state"),
      act("Click 'Find in diagram' and type 'app mobile' (the words in the other order)."),
      assert("The first result is 'Mobile App', with the words 'Mobile' and 'App' highlighted."),
      js(
        "The matched words are marked in the results",
        `const marks = [...document.querySelectorAll("[role=dialog] [role=option] mark")].map((mark) => mark.textContent.toLowerCase());
if (!marks.includes("mobile") || !marks.includes("app")) ${fail('"marked: " + marks.join(", ")')}
${ok}`,
      ),
      act("Replace the search text with 'zzzz qqqq'."),
      assert("The dialog says nothing matches."),
    ],
  },
  {
    title: "The open tab is renamed, duplicated and deleted from the tab actions",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      remember("tabs", "[role=tab]"),
      act("Click the 'Rename tab' button next to the tabs, type 'Platform' as the tab name and press Enter."),
      assert("The open tab is now called 'Platform'."),
      act("Click the 'Duplicate tab' button."),
      expectCount("tabs", "[role=tab]", 1),
      assert("A selected tab named 'Platform copy' is open."),
      act("Click the 'Delete tab' button, then click 'Delete?' to confirm."),
      expectCount("tabs", "[role=tab]", 0),
      js(
        "The tab list holds only tabs; the actions are in a group after it",
        `const list = document.querySelector("[role=tablist]");
const strays = [...list.querySelectorAll("button, input")].filter((element) => element.getAttribute("role") !== "tab");
if (strays.length) ${fail('"tab list also holds: " + strays.map((element) => element.getAttribute("aria-label") || element.textContent).join(", ")')}
if (!document.querySelector("[role=group][aria-label='Tab actions']")) ${fail('"no Tab actions group"')}
${ok}`,
      ),
    ],
  },
  {
    title: "Text on every component colour has enough contrast",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      js(
        "Every component's text is at least 4.5:1 against its colour (WCAG AA)",
        `const rgb = (value) => value.match(/[\\d.]+/g).slice(0, 3).map(Number);
const lum = ([r, g, b]) => {
  const [R, G, B] = [r, g, b].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
};
const low = [];
for (const node of document.querySelectorAll(".react-flow__node-block")) {
  const box = [node, ...node.querySelectorAll("*")].find((el) => getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)");
  const text = [...node.querySelectorAll("span")].find((el) => el.textContent.trim());
  if (!box || !text) continue;
  const [a, b] = [lum(rgb(getComputedStyle(box).backgroundColor)), lum(rgb(getComputedStyle(text).color))].sort((x, y) => y - x);
  const ratio = (a + 0.05) / (b + 0.05);
  if (ratio < 4.5) low.push(text.textContent.trim() + " " + ratio.toFixed(2));
}
if (low.length) ${fail('"low contrast: " + low.join("; ")')}
${ok}`,
      ),
    ],
  },
  {
    title: "The pricing page shows Free, and Pro and Team through Contact sales",
    settings: desktop,
    steps: [
      act("Open the home page and click 'Pricing' in the header."),
      assert("The Pricing page shows three plans: Free, Pro and Team."),
      assert("Free has a 'Start drawing' button; Pro and Team are marked 'For companies', show 'Custom pricing' and a 'Contact sales' button with 'By email to Somatech · same-day reply' under it."),
      assert("A 'Pro or Team?' section has 'Choose Pro if…' and 'Choose Team if…', and 'How Contact sales works' says Somatech replies within the same working day, 9:00–17:00."),
      assert("The page says everything Building Block does today is free and stays free."),
      act("Click 'Contact sales' on the Team plan."),
      assert("A 'Contact sales' page opens (the URL ends in /contact?plan=team) with an 'Email Somatech about Team' section that says Contact sales means sending an email to Somatech, the reply time (same working day, 9:00–17:00), and what to tell us (Company, how many people, what you need it for, when you'd start)."),
      assert("Team is marked 'Asking about this'; Pro offers 'Ask about Pro instead'."),
      act("Click 'Ask about Pro instead'."),
      assert("The section now says 'Email Somatech about Pro' (the URL ends in /contact?plan=pro)."),
      assert("The back link at the top says 'Pricing', and the 'Lost work' and privacy help cards are not shown."),
      act("Click the back link 'Pricing'."),
      act("Click 'Start drawing' on the Free plan."),
      assert("The start page opens (the URL ends in /diagrams)."),
    ],
  },
  {
    title: "A sequence tab is edited as Mermaid code",
    settings: desktop,
    steps: [
      ...openTemplate("Sequence diagram"),
      assert("The left panel is a Mermaid code box starting with 'sequenceDiagram' and listing the participants."),
      assert("Under the code it says 'Live: the sheet follows as you type'. There is no 'Apply' button."),
      act("At the end of the code, add a new line: Customer->>Customer: Celebrate, then wait a moment without clicking anything."),
      assert("The sheet now ends with a 'Celebrate' message from Customer to itself."),
      act("At the end of the code, add another new line: this line is nonsense, then wait a moment."),
      assert("That line is shown in red with a wavy underline, its line number is red, and the sheet still shows the 'Celebrate' message."),
      act("Replace all the code with: flowchart LR (then a new line) A --> B, and wait a moment."),
      assert("An error under the code says it's a flowchart, and the sheet still shows the checkout flow."),
      act("Click 'Back to what the sheet shows'."),
      assert("The code starts with 'sequenceDiagram' again and the error is gone."),
    ],
  },

  // Added with text boxes, pixel-exact layout, flowcharts and the live sequence editor.
  {
    title: "A text box is written in place, grows to fit, and moves with its container",
    settings: desktop,
    steps: [
      consent,
      ...startBlankWithContainer,
      act("Click the container to select it, then press the 't' key."),
      assert("A text box saying 'Text' appears inside the container."),
      act("Double-click the text box. Type 'Payments domain', press Enter, type 'Owned by Team A', then press Ctrl+Enter."),
      assert("The text box shows both lines, 'Payments domain' and 'Owned by Team A', neither cut off."),
      js(
        "The text box is inside the container",
        `const text = document.querySelector(".react-flow__node-text");
const box = document.querySelector(".react-flow__node-container");
if (!text || !box) ${fail('"text box or container missing"')}
const t = text.getBoundingClientRect(), c = box.getBoundingClientRect();
if (t.left < c.left || t.right > c.right || t.top < c.top || t.bottom > c.bottom) ${fail('"the text box isn\'t inside the container"')}
sessionStorage.setItem("ta:textLeft", String(t.left - c.left));
${ok}`,
      ),
      act("Drag the container by its header about 200 pixels to the right."),
      js(
        "The text box moved with the container",
        `const t = document.querySelector(".react-flow__node-text").getBoundingClientRect();
const c = document.querySelector(".react-flow__node-container").getBoundingClientRect();
const before = Number(sessionStorage.getItem("ta:textLeft"));
if (Math.abs(t.left - c.left - before) > 2) ${fail('"the text box stayed behind"')}
${ok}`,
      ),
    ],
  },
  {
    title: "Boxes move by the pixel and their exact position and size can be typed",
    settings: desktop,
    steps: [
      consent,
      act("Click 'New blank diagram'."),
      act("If an 'Edit' button is shown in the toolbar, click it to switch to editing."),
      act("On the empty canvas, click the 'Component' button."),
      assert("The details panel on the right shows 'Position & size' with X, Y, W and H fields."),
      js(
        "Remember the component's X",
        `const x = document.querySelector('[title="Distance from the left"] input');
if (!x) ${fail('"no X field"')}
sessionStorage.setItem("ta:x", x.value);
${ok}`,
      ),
      act("Click the component on the canvas, then press the Right arrow key once, then Shift+Right arrow once."),
      js(
        "X went up by 11 (1, then 10)",
        `const x = Number(document.querySelector('[title="Distance from the left"] input').value);
const before = Number(sessionStorage.getItem("ta:x"));
if (x !== before + 11) ${fail("`X went from ${before} to ${x}`")}
${ok}`,
      ),
      act("Select everything in the W field, type 173 and press Enter."),
      js(
        "The component is 173 px wide",
        `const node = document.querySelector(".react-flow__node-block");
const width = parseFloat(node.style.width);
if (width !== 173) ${fail('"width is " + node.style.width')}
${ok}`,
      ),
    ],
  },
  {
    title: "Dragging a box near another shows alignment guides and the gap in pixels",
    settings: desktop,
    steps: [
      ...openTemplate("Flowchart"),
      act("Press the mouse down on the 'Take payment' box, move slowly about 40 pixels to the right, and keep the button held."),
      assert("While dragging, pink guide lines and/or orange measuring lines with a number of pixels are shown, and a small blue label under the box shows 'x … · y …'."),
      act("Let go of the mouse button."),
      assert("The guide lines and the blue label are gone."),
    ],
  },
  {
    title: "Resizing a box snaps to another's width, and resize handles look unlike connection dots",
    settings: desktop,
    steps: [
      ...openTemplate("Flowchart"),
      act("Click the blue 'Stock levels' cylinder on the left to select it."),
      js(
        "Corners are white squares, edges have a wide grab strip, and dots draw connections",
        `const node = [...document.querySelectorAll(".react-flow__node-block")].find((el) => el.innerText.includes("Stock levels"));
if (!node) ${fail('"no Stock levels box"')}
const corner = node.querySelector(".react-flow__resize-control.handle");
const strip = node.querySelector(".react-flow__resize-control.line.right");
const dot = node.querySelector(".react-flow__handle.bb-handle");
if (!corner || !strip || !dot) ${fail('"resize controls or connection dots missing"')}
const white = getComputedStyle(corner).backgroundColor.replace(/\\s/g, "");
if (white !== "rgb(255,255,255)") ${fail('"corner handle is " + white')}
if (strip.getBoundingClientRect().width < 6) ${fail('"edge strip is only " + strip.getBoundingClientRect().width + " px wide"')}
if (getComputedStyle(dot).cursor !== "crosshair") ${fail('"connection dot cursor is " + getComputedStyle(dot).cursor')}
${ok}`,
      ),
      js(
        "Drag its right edge until it is 3 px short of 200 wide, and keep holding",
        `const node = [...document.querySelectorAll(".react-flow__node-block")].find((el) => el.innerText.includes("Stock levels"));
const strip = node.querySelector(".react-flow__resize-control.line.right");
const zoom = new DOMMatrix(getComputedStyle(document.querySelector(".react-flow__viewport")).transform).a;
const r = strip.getBoundingClientRect();
const x = r.x + r.width / 2;
const y = r.y + r.height * 0.8;
const distance = (197 - node.offsetWidth) * zoom;
const fire = (target, type, clientX) =>
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0, buttons: type === "mouseup" ? 0 : 1, clientX, clientY: y }));
fire(strip, "mousedown", x);
for (let i = 1; i <= 20; i++) fire(window, "mousemove", x + (distance * i) / 20);
window.__resizeEnd = x + distance;
${ok}`,
      ),
      assert("While still resizing: pink '200' size labels are shown above 'Stock levels' and above other boxes of the same width, a blue label under it reads '200 × 80', and no round connection dots or blue quick-add arrows are shown on it."),
      js(
        "Let go: the box is exactly 200 px wide and the guides are gone",
        `window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, view: window, button: 0, clientX: window.__resizeEnd }));
return new Promise((resolve) => setTimeout(() => {
  const node = [...document.querySelectorAll(".react-flow__node-block")].find((el) => el.innerText.includes("Stock levels"));
  if (node.offsetWidth !== 200) return resolve({ success: false, reason: "width is " + node.offsetWidth + ", expected it to snap to 200" });
  if (document.querySelector(".react-flow__viewport-portal text")) return resolve({ success: false, reason: "guides still shown" });
  if (document.querySelector(".react-flow.bb-resizing")) return resolve({ success: false, reason: "canvas still marked as resizing" });
  resolve({ success: true });
}, 300));`,
      ),
      act("Press Ctrl+Z (Cmd+Z on a Mac)."),
      js(
        "Undo puts it back to 120 px wide",
        `const node = [...document.querySelectorAll(".react-flow__node-block")].find((el) => el.innerText.includes("Stock levels"));
if (node.offsetWidth !== 120) ${fail('"width is " + node.offsetWidth')}
${ok}`,
      ),
    ],
  },
  {
    title: "A flowchart grows from a shape's blue arrows, and Check has nothing to flag",
    settings: desktop,
    steps: [
      ...openTemplate("Flowchart"),
      assert("The canvas shows a flowchart with rounded start and end shapes, yellow diamond decisions and 'Yes' / 'No' labels on lines."),
      act("Click 'Check' near the tabs."),
      assert("The 'Check before you share' dialog says 'Nothing to flag.'"),
      act("Close the dialog."),
      remember("boxes", ".react-flow__node-block"),
      act("Hover over the 'Pack and ship' box, then click the small blue arrow on its right."),
      expectCount("boxes", ".react-flow__node-block", 1),
      assert("A new box has appeared to the right of 'Pack and ship', joined to it by an arrow, and it is selected."),
      act("Press Ctrl+Z."),
      expectCount("boxes", ".react-flow__node-block", 0),
    ],
  },
  {
    title: "Flowchart shapes are added from the left panel, and architecture tabs have blue quick-add arrows too",
    settings: desktop,
    steps: [
      ...openTemplate("Flowchart"),
      assert("The left panel has a 'Flowchart' section with Process, Decision, Start / end, Data, Document, Database and Subprocess shapes."),
      act("Click the 'Database' shape in the Flowchart section."),
      assert("A cylinder-shaped 'Database' box appears on the canvas and the details panel shows its Shape as the database cylinder."),
      ...openTemplate("L0 Architecture"),
      act("If asked about unsaved changes, click 'Don't save'."),
      act("Hover over any component."),
      js(
        "Quick-add arrows on an architecture tab too (as Visio's AutoConnect)",
        `const node = [...document.querySelectorAll(".react-flow__node-block")].find((el) => el.matches(":hover")) || document.querySelector(".react-flow__node-block");
const arrows = node ? node.querySelectorAll(".bb-quick-add").length : 0;
if (arrows !== 4) ${fail("arrows + ' quick-add arrows on the hovered component'")}
${ok}`,
      ),
    ],
  },
  {
    title: "A sequence diagram has frames and activation bars, and is built from the toolbar",
    settings: desktop,
    steps: [
      ...openTemplate("Sequence diagram"),
      assert("The sheet shows an 'alt' frame labelled '[Payment approved]' with a dashed line before '[Payment declined]', and narrow bars on some lifelines."),
      assert("The toolbar says 'Not saved to a file', so a reload would warn first."),
      act("Click the 'Place order' message on the sheet."),
      assert("Its line in the Mermaid code on the left is highlighted."),
      act("Click 'Frame' in the bar above the sheet, then choose 'loop'."),
      assert("A text field opens on the sheet for the frame's condition."),
      act("Type 'For each item' and press Enter."),
      assert("A 'loop' frame labelled '[For each item]' is drawn round 'Place order', and the code has a 'loop For each item' line followed by the message and 'end'."),
      act("Double-click the 'Customer' participant at the top, type 'Shopper' and press Enter."),
      assert("The participant is now called 'Shopper' on the sheet and in the code."),
    ],
  },
  {
    title: "Leaving with unsaved changes is explained on the start page",
    settings: desktop,
    steps: [
      consent,
      js(
        "Pretend the last page was left with unsaved changes",
        `localStorage.removeItem("bb:recovery:enabled");
localStorage.removeItem("bb:recovery:copy");
sessionStorage.setItem("bb:lost-unsaved", "1");
${ok}`,
      ),
      act("Reload the page."),
      assert("An amber notice says 'Your last diagram wasn't saved, so it couldn't be brought back', with a 'Turn on recovery copies' button."),
      act("Click 'Turn on recovery copies'."),
      assert("The notice says recovery copies are on now, and the 'Keep a recovery copy in this browser' box further down is ticked."),
      act("Reload the page."),
      assert("The amber notice is gone: it's only shown once."),
      js("Turn recovery copies off again", `localStorage.removeItem("bb:recovery:enabled");\n${ok}`),
    ],
  },
  {
    title: "The start page uses the width of a wide screen and shows each template's real picture",
    settings: desktop,
    steps: [
      consent,
      js(
        "New, Open and Import sit in one row, and templates three or more to a row",
        `const top = (el) => Math.round(el.getBoundingClientRect().top);
const actions = [...document.querySelectorAll("main button")].filter((b) => /New blank diagram|Open a diagram file|Import from draw.io/.test(b.textContent));
if (actions.length !== 3) ${fail('"found " + actions.length + " action cards"')}
if (window.innerWidth >= 1024 && new Set(actions.map(top)).size !== 1) ${fail('"the three actions are not in one row"')}
const previews = [...document.querySelectorAll('main [role="img"][aria-label$=" preview"]')];
if (previews.length < 6) ${fail('"only " + previews.length + " template previews"')}
if (window.innerWidth >= 1024 && previews.slice(0, 3).map(top).some((t, i, all) => t !== all[0])) ${fail('"fewer than three templates in the first row"')}
const labels = new Set(previews.map((p) => p.getAttribute("aria-label")));
if (labels.size !== previews.length) ${fail('"two previews are the same"')}
${ok}`,
      ),
      assert("The Flowchart card's picture shows a top-to-bottom flowchart with diamonds, and the Sequence diagram card's picture shows participants with lifelines, unlike the other cards."),
    ],
  },
  {
    title: "L0: the details panel counts the canvas by category, and a category selects and zooms to its items",
    settings: desktop,
    steps: [
      ...openTemplate("Event-driven microservices"),
      assert("With nothing selected, the right panel shows 'On this canvas' with '6 containers · 9 components · 8 connections' and a row per category with a count."),
      act("In 'On this canvas', click the 'Microservices' row."),
      js(
        "The three Microservices components are selected",
        `const selected = [...document.querySelectorAll(".react-flow__node.selected")].map((el) => el.innerText);
if (selected.length !== 3) ${fail('selected.length + " selected: " + selected.join(", ")')}
if (!selected.every((text) => text.includes("Microservices"))) ${fail('"selected " + selected.join(", ")')}
${ok}`,
      ),
      assert("The canvas has zoomed in on the three selected components, and the right panel says '3 items selected'."),
    ],
  },
  {
    title: "L1: type a connection's caption on the line, pick a protocol chip, and new lines start with the last protocol",
    settings: desktop,
    steps: [
      ...openTemplate("Event-driven microservices"),
      act("Double-click the 'Payments · REST' label on the line from Payment Service to Payment Provider."),
      assert("A small editor opens on the line with two fields, 'What flows' (showing 'Payments', selected) and 'Protocol' (showing 'REST'), and a blue ✓ button."),
      act("Type 'Card payments', press Tab, select all the text in the Protocol field, type 'gRPC' and press Enter."),
      assert("The editor closes and the line's label reads 'Card payments · gRPC'."),
      act("Press Ctrl+Z (⌘+Z on a Mac) once."),
      assert("The label is back to 'Payments · REST': both fields were undone in one step."),
      act("Click the 'Payments · REST' label once to select the line, then in the right panel click the 'Kafka' chip under 'Protocol or technology'."),
      assert("The Protocol field shows 'Kafka', and under it the panel says Kafka is usually asynchronous with a 'Use a dashed line' link."),
      act("Click 'Use a dashed line'."),
      assert("The line turns dashed and 'Dashed' is chosen under Line."),
      act("Press Esc, click the 'Web Shop' component, and in the right panel's 'Connect to…' list choose 'Payment Provider'."),
      assert("A new connection is selected, and its Protocol field already shows 'Kafka'."),
    ],
  },
  {
    title: "L2: Ctrl/⌘+Enter opens an internal design, it starts from the L1 neighbours, and a neighbour leads back",
    settings: desktop,
    steps: [
      ...openTemplate("Event-driven microservices"),
      act("Click the 'Payment Service' component, then press Ctrl+Enter (⌘+Enter on a Mac)."),
      assert("A blue bar says 'Back to Overview / Payment Service · L2 · Internal design', and the empty canvas shows a blue 'Start from its 2 L1 neighbours' button."),
      act("Click 'Start from its 2 L1 neighbours'."),
      assert("A dashed 'Connected at L1' container appears holding 'Order Service' and 'Payment Provider', the view zooms to it, and a toast says 'Added 2 L1 neighbours' with an Undo button."),
      act("Press Esc to clear the selection."),
      assert("In the right panel, 'Its connections at L1' lists Order Service and Payment Provider, each with a ✓."),
      act("In that list, click 'Payment Provider'."),
      js(
        "Back on the tab, with Payment Provider selected",
        `if (document.querySelector(".bb-detail-bar")) ${fail('"still inside the internal design"')}
const selected = [...document.querySelectorAll(".react-flow__node.selected")].map((el) => el.innerText);
if (selected.length !== 1 || !selected[0].includes("Payment Provider")) ${fail('"selected: " + selected.join(", ")')}
${ok}`,
      ),
      act("Click 'Payment Service', press Ctrl+Enter (⌘+Enter on a Mac), then press Esc once."),
      js(
        "Esc returns to the tab with Payment Service selected",
        `if (document.querySelector(".bb-detail-bar")) ${fail('"still inside the internal design"')}
const selected = [...document.querySelectorAll(".react-flow__node.selected")].map((el) => el.innerText);
if (selected.length !== 1 || !selected[0].includes("Payment Service")) ${fail('"selected: " + selected.join(", ")')}
${ok}`,
      ),
    ],
  },
  {
    title: "Right-clicking a box or the empty canvas opens a menu that shows each shortcut and acts where you clicked",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Right-click the 'Load Balancer' component."),
      assert(
        "A menu opens beside it with 'Open internal design', 'Rename', 'Details', 'Cut', 'Copy', 'Paste here', 'Duplicate', 'Bring to front', 'Send to back', 'Group in container', 'Zoom to this' and 'Delete', most with a shortcut on the right; 'Paste here' is greyed out.",
      ),
      act("Press Esc."),
      assert("The menu closes and 'Load Balancer' is still selected."),
      remember("boxes", ".react-flow__node"),
      act("Right-click an empty part of the canvas, well away from every box."),
      assert("A menu opens with 'Paste here', 'Add component here', 'Add container here', 'Add text here', 'Add legend box here', 'Select all' and 'Fit everything'."),
      act("Click 'Add component here'."),
      assert("A new component appears centred where you right-clicked, and it is selected."),
      expectCount("boxes", ".react-flow__node", 1),
      act("Press Ctrl+Z (Cmd+Z on a Mac) once."),
      expectCount("boxes", ".react-flow__node", 0),
      act("Click the 'Cache' component, press Ctrl+C (Cmd+C on a Mac), then right-click an empty part of the canvas and click 'Paste here'."),
      assert("A copy of 'Cache' appears with its top-left corner where you right-clicked."),
    ],
  },
  {
    title: "The zoom bar shows the zoom, its menu sets a level, and the zoom keys zoom the canvas, not the page",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      assert("At the bottom left of the canvas, a zoom bar shows −, a percentage, + and a fit button."),
      act("Click the percentage in the zoom bar."),
      assert("A menu opens above it listing 50%, 75%, 100%, 150%, 200%, 'Fit everything' and 'Fit selection' (greyed out, as nothing is selected)."),
      act("Click '100%'."),
      assert("The menu closes and the zoom bar shows 100%."),
      js("Remember the page's pixel ratio", `window.__dpr = window.devicePixelRatio;\n${ok}`),
      act("Click an empty part of the canvas, then press Ctrl and = together (Cmd and = on a Mac)."),
      assert("The canvas zooms in and the zoom bar shows more than 100%; the page's own text (toolbar, panels) stays the same size."),
      js(
        "The browser didn't zoom the page",
        `if (Math.abs(window.devicePixelRatio - window.__dpr) > 0.01) ${fail('"the page zoomed"')}
if (window.visualViewport && Math.abs(window.visualViewport.scale - 1) > 0.01) ${fail('"the page is zoomed " + window.visualViewport.scale')}
${ok}`,
      ),
      act("Press Shift+1."),
      assert("The whole diagram fits on screen."),
    ],
  },
  {
    title: "Presenting shows one tab at a time, full screen and read-only, and Esc brings the editor back unchanged",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click '+ Add tab' next to the tabs, then click the 'Overview' tab."),
      act("Click the component 'Cache' to select it, then press F5."),
      assert("The toolbar, tabs, side panels, zoom bar and minimap are gone; the whole diagram fills the screen and nothing is selected."),
      assert("A faint bar at the bottom shows 'Overview', '1 / 2', back and next arrows, and 'Exit'."),
      act("Press the right arrow key."),
      assert("The second tab is shown, and the bar says '2 / 2'."),
      act("Press Esc."),
      assert("The toolbar, tabs and panels are back, and the save status doesn't say 'Unsaved changes' because of presenting."),
    ],
  },
  {
    title: "Presenting a sequence tab fits the whole sheet on the screen",
    settings: desktop,
    steps: [
      ...openTemplate("Sequence diagram"),
      act("Press F5."),
      assert("The sheet is shown alone, without the code or toolbar, and the zoom buttons are hidden."),
      js(
        "The whole sheet fits on the screen",
        `const sheet = document.querySelector(".bb-sequence-sheet");
if (!sheet) ${fail('"no sheet"')}
const box = sheet.getBoundingClientRect();
if (box.bottom > window.innerHeight + 1 || box.right > window.innerWidth + 1) ${fail('`sheet runs to ${Math.round(box.right)}×${Math.round(box.bottom)} on a ${window.innerWidth}×${window.innerHeight} screen`')}
${ok}`,
      ),
      act("Press Esc."),
      assert("The code and toolbar are back, and the zoom shows its earlier value (100%)."),
    ],
  },
  {
    title: "A caption crossed by another line is drawn above it and double-clicking it edits its own line",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Press Shift+1, then look at the caption 'Requests · HTTPS' between 'Web Front End' and 'Load Balancer'."),
      assert("The caption's text is whole: no other line is drawn across it."),
      js(
        "The caption is the top thing where it's drawn",
        `const text = [...document.querySelectorAll("text")].find((el) => el.textContent === "Requests · HTTPS");
if (!text) ${fail('"no caption"')}
const box = text.getBoundingClientRect();
for (const fx of [0.2, 0.5, 0.8]) {
  const top = document.elementFromPoint(box.x + box.width * fx, box.y + box.height / 2);
  if (!top?.closest(".react-flow__edge-textwrapper")) ${fail('"something else is on top: " + (top?.getAttribute("class") || top?.tagName)')}
}
${ok}`,
      ),
      act("Double-click the right half of the caption 'Requests · HTTPS'."),
      assert("The side panel shows the connection 'Web Front End → Load Balancer' (not Admin Console), and its caption is ready to type."),
    ],
  },
  {
    title: "Shift-click selects several components, and their technology, owner and icon are set together",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click the 'Cache' component, then hold Shift and click the 'File Storage' component."),
      assert("Both components are selected, and the side panel says '2 items selected'."),
      act("In the side panel, type 'Platform team' in the Owner field and press Tab."),
      act("Click an empty part of the canvas, then click 'Cache'."),
      assert("Its Owner field shows 'Platform team'."),
      act("Click 'File Storage'."),
      assert("Its Owner field shows 'Platform team' too."),
      act("Hold Shift and click 'File Storage' again."),
      assert("'File Storage' is no longer selected."),
    ],
  },
  {
    title: "A connection gets a colour, a thickness and open arrowheads, and several lines are restyled at once",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click the line from 'Background Worker' to 'File Storage' (captioned 'Reports · HTTPS')."),
      assert("The side panel shows the connection, with a colour and thickness setting (Thin, Normal, Thick, Heavy) and arrowheads (filled or open)."),
      act("Choose 'Heavy' thickness and 'Open' arrowheads."),
      assert("The line is drawn thicker and its arrowhead is an open V rather than a filled triangle."),
      act("Hold Shift and click the line from 'Application Server' to 'Cache' (captioned 'Sessions · Redis')."),
      assert("Both lines are selected, and the panel says the settings change both."),
      act("Choose 'Thin' thickness."),
      assert("Both lines are now drawn thin."),
      act("Press Ctrl+Z (Cmd+Z on a Mac) once."),
      assert("Both lines go back to how they were before 'Thin' was chosen, in one step."),
    ],
  },
  {
    title: "A legend box on the canvas lists the categories used, and follows a renamed category",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("In the Legend panel at the bottom right, click 'Show on canvas'."),
      assert("A box titled 'Legend' appears on the canvas with a swatch and name for each colour used, such as 'Product Components' and '3rd Party Systems'."),
      act("In the Legend panel, rename 'Product Components' to 'Core services'."),
      assert("The legend box on the canvas now says 'Core services' in place of 'Product Components'."),
      act("Click the legend box and press Delete."),
      assert("The legend box is gone; the components keep their colours."),
    ],
  },
  {
    title: "Your own icon is added from an SVG, shows on the component, and a bad file is explained",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click the 'Load Balancer' component."),
      js(
        "Add an SVG icon (with a script inside, which must not run) and a broken PNG",
        `window.__iconScriptRan = false;
const input = [...document.querySelectorAll('input[type="file"]')].find((el) => (el.accept || "").includes("image/svg+xml"));
if (!input) ${fail('"no icon file input"')}
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><script>window.__iconScriptRan = true</script><circle cx="32" cy="32" r="30" fill="orange"/></svg>';
const files = new DataTransfer();
files.items.add(new File([svg], "aws-lambda_64.svg", { type: "image/svg+xml" }));
files.items.add(new File(["not a picture"], "broken.png", { type: "image/png" }));
input.files = files.files;
input.dispatchEvent(new Event("change", { bubbles: true }));
${ok}`,
      ),
      assert("Under Icon, a new orange-circle icon named 'aws lambda 64' is chosen, and a message says 'broken.png: That picture couldn't be read.'"),
      js(
        "The component shows the icon as a PNG, and the SVG's script didn't run",
        `return (async () => {
  await new Promise((resolve) => setTimeout(resolve, 500));
  if (window.__iconScriptRan) ${fail('"the SVG script ran"')}
  const node = [...document.querySelectorAll(".react-flow__node")].find((el) => el.innerText.includes("Load Balancer"));
  const src = node?.querySelector("img")?.getAttribute("src") || "";
  if (!src.startsWith("data:image/png;base64,")) ${fail('"icon is " + src.slice(0, 30)')}
  ${ok}
})();`,
      ),
      act("Click the 'Cache' component."),
      assert("The 'broken.png' message is no longer shown in the side panel."),
    ],
  },
  {
    title: "A PDF can be printed on A4, A3, Letter or Legal paper",
    settings: desktop,
    steps: [
      ...openTemplate("L0 Architecture"),
      captureDownloads,
      act("Click 'Export'."),
      act("In the Export dialog, tick 'PDF' and untick every other format."),
      assert("Under Picture options, 'PDF paper' offers 'Fit to diagram', 'A4', 'A3', 'Letter' and 'Legal'."),
      act("Choose 'A4', and choose landscape if an orientation is offered."),
      act("Click the 'Download' button in the Export dialog."),
      expectDownload(
        "A PDF on A4 paper was downloaded",
        `last.name.endsWith(".pdf")`,
        `const text = await (await fetch(last.href)).text();
  const box = text.match(/MediaBox\\s*\\[\\s*0 0 ([\\d.]+) ([\\d.]+)/);
  if (!box) ${fail('"no page size in the PDF"')}
  const [w, h] = [Number(box[1]), Number(box[2])].sort((a, b) => a - b);
  if (Math.abs(w - 595.28) > 2 || Math.abs(h - 841.89) > 2) ${fail('"page is " + box[1] + "×" + box[2] + " pt, not A4"')}`,
      ),
    ],
  },
  {
    title: "Ctrl/⌘+drag leaves a copy, and Shift keeps a drag straight",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      remember("boxes", ".react-flow__node"),
      act("Hold Ctrl (Cmd on a Mac), drag the 'Identity Provider' component about 120 pixels down, let go, then release Ctrl."),
      assert("'Identity Provider' is still where it was, and a second 'Identity Provider' sits where you let go, selected."),
      expectCount("boxes", ".react-flow__node", 1),
      act("Press Ctrl+Z (Cmd+Z on a Mac) once."),
      expectCount("boxes", ".react-flow__node", 0),
      js("Remember where Cache is", `const el = [...document.querySelectorAll(".react-flow__node")].find((n) => n.innerText.includes("Cache"));
sessionStorage.setItem("ta:cacheTop", String(Math.round(el.getBoundingClientRect().top)));
${ok}`),
      act("Start dragging the 'Cache' component to the right, then hold Shift and keep dragging right and a little down before letting go."),
      js(
        "Cache moved across only",
        `const el = [...document.querySelectorAll(".react-flow__node")].find((n) => n.innerText.includes("Cache"));
const moved = Math.abs(Math.round(el.getBoundingClientRect().top) - Number(sessionStorage.getItem("ta:cacheTop")));
if (moved > 1) ${fail('"it moved " + moved + " px up or down"')}
${ok}`,
      ),
    ],
  },
  {
    title: "A component's name can take two lines, and Ctrl+H replaces words everywhere",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Double-click the 'Cache' component, select its name, type 'Session', press Shift+Enter, type 'Cache' and press Enter."),
      assert("The component now shows 'Session' and 'Cache' on two lines, and the side panel's Label shows both lines."),
      act("Click an empty part of the canvas, then press Ctrl+H."),
      assert("The Find dialog opens with a 'Replace with' field, 'Match case', 'Whole words' and 'This tab only' boxes, and a 'Replace all' button."),
      act("Type 'HTTPS' in the find field and 'TLS' in 'Replace with'."),
      assert("The dialog says '3 matches to replace'."),
      act("Click 'Replace all'."),
      assert("A message says 'Replaced 3 matches' with an Undo button, and the captions now read 'Requests · TLS', 'Admin requests · TLS' and 'Reports · TLS'."),
      act("Press Ctrl+Z (Cmd+Z on a Mac) once."),
      assert("The captions say HTTPS again."),
    ],
  },
  {
    title: "Copy style and paste style give boxes and lines another's look (Format Painter)",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click the yellow 'Admin Console' component and press Ctrl+Shift+C (Cmd+Shift+C on a Mac)."),
      assert("A message says 'Style copied'."),
      act("Click 'Load Balancer', then Shift-click 'Cache', and press Ctrl+Shift+V (Cmd+Shift+V on a Mac)."),
      assert("'Load Balancer' and 'Cache' are now yellow like 'Admin Console', and keep their own names."),
      act("Press Ctrl+Z (Cmd+Z on a Mac) once."),
      assert("Both go back to their colours, in one step."),
      act("Right-click the dashed line captioned 'Reports · HTTPS' and click 'Copy style'."),
      act("Right-click the line captioned 'Sessions · Redis' and click 'Paste style'."),
      assert("The 'Sessions · Redis' line is now dashed, and keeps its caption."),
    ],
  },
  {
    title: "Shift+resize keeps a box's proportions",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click the 'Cache' component to select it."),
      js("Remember its proportions", `const el = document.querySelector(".react-flow__node.selected");
const r = el.getBoundingClientRect();
sessionStorage.setItem("ta:ratio", String(r.width / r.height));
${ok}`),
      act("Hold Shift and drag the selected component's bottom-right corner handle about 60 pixels to the right, then let go and release Shift."),
      js(
        "Same proportions, bigger box",
        `const el = document.querySelector(".react-flow__node.selected");
const r = el.getBoundingClientRect();
const before = Number(sessionStorage.getItem("ta:ratio"));
if (Math.abs(r.width / r.height - before) > 0.08) ${fail('"proportions went from " + before.toFixed(2) + " to " + (r.width / r.height).toFixed(2)')}
${ok}`,
      ),
    ],
  },
  {
    title: "A line can end in crow's foot marks, and its end can join anywhere along a side",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click the line captioned 'Requests · HTTPS' to select it."),
      act("In the details panel, under 'Line ends', set Start to 'One and only one' and End to 'Zero or many'."),
      js(
        "The ends are drawn as crow's foot marks",
        `const path = document.querySelector(".react-flow__edge.selected path.react-flow__edge-path");
if (!path) ${fail('"no selected line"')}
const start = path.getAttribute("marker-start") || "";
const end = path.getAttribute("marker-end") || "";
if (!start.includes("bb-end-") || !end.includes("bb-end-")) ${fail('"markers: " + start + " / " + end')}
const marker = document.querySelector(end.slice(4, -1));
if (!marker || marker.querySelectorAll("path").length < 2) ${fail('"the end marker has no foot and circle"')}
${ok}`,
      ),
      assert("Near 'Web Front End' the line ends in two short bars across it; near 'Load Balancer' in a small circle and a three-pronged crow's foot."),
      act("Under 'Arrows', click 'One way'."),
      assert("The line has a plain arrowhead at 'Load Balancer' again, and nothing at the other end."),
      act("Drag the blue dot at the 'Load Balancer' end of the line onto the top edge of 'Load Balancer', about a quarter of the way in from its left corner, and let go."),
      assert("The line now meets the top edge of 'Load Balancer' about a quarter of the way along, not at the middle."),
    ],
  },
  {
    title: "Free lines, basic shapes and rotation",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Right-click an empty part of the canvas below the diagram and click 'Add line here'."),
      assert("A short arrow pointing right appears, selected, with a blue dot at each end; the details panel is titled 'Line'."),
      act("Drag the blue dot at its right-hand end down and to the right by about 100 pixels each way, and let go."),
      assert("The arrow now slants down to where the dot was let go."),
      act("Double-click the line, type 'Sync', and press Enter."),
      assert("'Sync' is written in the middle of the line."),
      act("Click 'Block arrow' under 'Basic shapes' in the left panel."),
      js(
        "Remember the block arrow's size",
        `const el = document.querySelector(".react-flow__node.selected");
if (!el) ${fail('"nothing selected"')}
const r = el.getBoundingClientRect();
sessionStorage.setItem("ta:arrow", r.width + "x" + r.height);
${ok}`,
      ),
      act("In the details panel, under 'Rotate', click '↻ Right'."),
      js(
        "It turned a quarter: its width and height swapped",
        `const el = document.querySelector(".react-flow__node.selected");
const r = el.getBoundingClientRect();
const [w, h] = sessionStorage.getItem("ta:arrow").split("x").map(Number);
if (Math.abs(r.width - h) > 2 || Math.abs(r.height - w) > 2) ${fail('"was " + w + "x" + h + ", now " + r.width + "x" + r.height')}
if (!el.querySelector("svg g[transform*='rotate(90']")) ${fail('"the arrow shape isn\'t turned"')}
${ok}`,
      ),
      assert("The block arrow now points down, and its name is still written upright."),
    ],
  },
  {
    title: "A component's text and outline can be styled",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click the 'Cache' component to select it."),
      act("In the details panel, under 'Text', set the size to 18 and click 'B' (bold)."),
      js(
        "Its name is bigger and bold",
        `const el = document.querySelector(".react-flow__node.selected > div");
const style = getComputedStyle(el);
if (style.fontSize !== "18px" || Number(style.fontWeight) < 700) ${fail('"font " + style.fontSize + " " + style.fontWeight')}
${ok}`,
      ),
      act("Under 'Outline', click the dashed option."),
      assert("'Cache' has a dashed outline and its name is larger and bold."),
      act("Press Ctrl+Z (Cmd+Z on a Mac) three times."),
      assert("'Cache' looks as it did at the start: a solid outline and its usual text."),
    ],
  },
  {
    title: "Locked shapes stay put, and layers hide and show shapes together",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click the 'Load Balancer' component to select it."),
      act("In the details panel on the right, turn on the 'Lock' switch."),
      assert("A small lock badge shows at the top right corner of 'Load Balancer', and it has no resize handles."),
      act("Drag 'Load Balancer' about 150 pixels to the right and let go."),
      assert("'Load Balancer' is still where it was: a locked component can't be moved."),
      act("With 'Load Balancer' still selected, press the Delete key."),
      assert("'Load Balancer' is still on the canvas, and a message says a locked item was not deleted."),
      act("In the details panel, open the 'Layer' list and choose 'New layer…'."),
      act("Click an empty part of the canvas so nothing is selected, then scroll the details panel down to 'Layers'."),
      assert("The 'Layers' list has 'Layer 1' with a count of 1."),
      act("Click the eye button next to 'Layer 1' to hide it."),
      assert("'Load Balancer' and the connections to it are no longer shown on the canvas; everything else still is."),
      act("Click the eye button next to 'Layer 1' again."),
      assert("'Load Balancer' and its connections are shown again."),
    ],
  },
  {
    title: "Rulers and guides: boxes snap to a guide dragged out of a ruler",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click an empty part of the canvas so nothing is selected, then in the details panel scroll down to 'Grid and rulers' and turn on 'Rulers'."),
      assert("Rulers with numbers run along the top and left edges of the canvas."),
      act("Press the mouse on the left ruler, about level with the middle of the canvas, drag right onto the canvas to a point just left of the 'Load Balancer' component, and let go."),
      assert("A thin vertical guide line runs from top to bottom of the canvas where you let go."),
      js(
        "There is one vertical guide",
        `const guides = document.querySelectorAll('[role="separator"][aria-orientation="vertical"]');
if (guides.length !== 1) ${fail('"found " + guides.length + " vertical guides"')}
${ok}`,
      ),
      act("In the details panel, under 'Grid and rulers', click 'Lines'."),
      assert("The canvas background shows a grid of fine lines instead of dots."),
      act("Double-click the vertical guide line."),
      assert("The guide line is gone."),
    ],
  },
  {
    title: "Fields filled from a spreadsheet, and alt text written for you",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click an empty part of the canvas so nothing is selected, then scroll the details panel down to 'Fields'."),
      putFile("Read a CSV of owners and costs", 'input[type=file][accept=".csv,text/csv"]', JSON.stringify("Name,Owner,Cost\nLoad Balancer,Platform team,30\nNot here,x,1\n"), "fields.csv", "text/csv"),
      assert("A message says 1 item was filled in, the field 'Cost' was added, and 1 row matched no component ('Not here')."),
      act("Click the 'Load Balancer' component to select it."),
      assert("In the details panel, Owner is 'Platform team' and under 'Fields' Cost is 30."),
      act("In the details panel, next to 'Alt text', click 'Write it for me'."),
      assert("The Alt text box now describes Load Balancer: it's in Application Tier and receives requests from Web Front End and Admin Console."),
    ],
  },
  {
    title: "A Visio drawing (.vsdx) is imported as a new tab",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click 'File', then 'Import Visio, draw.io or Mermaid…'."),
      assert("An 'Import from Visio, draw.io or Mermaid' dialog is open."),
      putFile("Choose a Visio drawing", 'input[aria-label="Choose a file to import"]', "Uint8Array.from(atob(" + JSON.stringify(SAMPLE_VSDX) + "), (c) => c.charCodeAt(0))", "Checkout.vsdx", "application/vnd.ms-visio.drawing"),
      assert("The dialog closes, a new tab 'Checkout' is open, and a message says it was imported with 4 components and 2 connections."),
      assert("The canvas shows a 'Back office' container holding 'Billing' and 'Ledger DB' joined by a 'Writes' line, plus 'Paid?' (a diamond) and 'Internet' (a cloud) joined by a dashed 'Checks' line."),
      act("Click 'Billing'."),
      assert("In the details panel, under 'Fields', Cost is 120, and its Layer is 'Finance'."),
    ],
  },
  {
    title: "Ctrl/⌘+K opens a command palette that runs commands and goes to components",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click an empty part of the canvas, then press Ctrl+K (Cmd+K on a Mac)."),
      assert("A box opens near the top of the screen asking you to type a command, or a tab or component to go to, with a list of commands under it."),
      act("Type 'rulers' and press Enter."),
      assert("The palette closes and rulers with numbers appear along the top and left edges of the canvas."),
      act("Press Ctrl+K (Cmd+K on a Mac) again, type 'cache' and press Enter."),
      assert("The 'Cache' component is selected and the details panel shows it."),
    ],
  },
  {
    title: "Your own architecture rules are checked in Check before you share",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click 'Check' at the right end of the tab bar."),
      act("At the bottom of the 'Check before you share' dialog, under 'Your rules', choose 'Allowed protocols' in the 'Add a rule' list."),
      act("In the 'Allowed protocols' box that appears, replace the text with: HTTPS, SQL"),
      assert("A group headed 'Breaks: Connections of any component use HTTPS, SQL' lists the connections using other protocols (such as HTTP, AMQP, Redis and OIDC), and the rule says it is broken in several places."),
      act("Click 'Remove' next to the rule."),
      assert("The rule and its group of broken places are gone."),
    ],
  },
  {
    title: "Terraform, CSV and Mermaid flowcharts are drawn for you on import",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click 'File', then 'Import Visio, draw.io or Mermaid…'."),
      putFile(
        "Choose a Terraform file",
        'input[aria-label="Choose a file to import"]',
        JSON.stringify('resource "aws_lambda_function" "orders" {\n  function_name = "orders-api"\n  environment { variables = { Q = aws_sqs_queue.jobs.url } }\n}\nresource "aws_sqs_queue" "jobs" { name = "jobs" }\nresource "aws_iam_role" "r" { name = "r" }\n'),
        "main.tf",
        "text/plain",
      ),
      assert("A new tab 'main' shows two components, 'orders-api' (AWS Lambda) and 'jobs' (Amazon SQS), joined by a line from orders-api to jobs; a message says a resource that configures others was left out."),
      act("Click 'File', then 'Import Visio, draw.io or Mermaid…' again."),
      act("In the 'Or paste' box, paste this text (keeping the line breaks):\nflowchart TD\n  A([Start]) --> B{Paid?}\n  B -->|Yes| C[Ship]\n  B -->|No| D[Remind]\n  C --> E([End])"),
      act("Click 'Add as new tabs'."),
      assert("A new tab shows a flowchart from top to bottom: a 'Start' pill, a 'Paid?' diamond, 'Ship' and 'Remind' boxes with lines labelled Yes and No, and an 'End' pill, with nothing overlapping."),
    ],
  },
  {
    title: "Presenting flow by flow highlights one connection at a time",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click the Present button (the play triangle) in the toolbar."),
      act("In the small bar at the bottom of the screen, click 'Flow by flow'."),
      assert("The bar says how many steps the tab has, e.g. '8 steps: → to start'."),
      act("Press the right arrow key once."),
      assert("One connection and the two components it joins stand out in blue; the connections still to come and the components they reach are faded. The bar reads 'Step 1 of 8' and names the two components."),
      act("Press the right arrow key twice more, then the left arrow key once."),
      assert("The bar reads 'Step 2 of 8', with that step's connection highlighted."),
      act("Press Escape."),
      assert("The presentation ends and the editor is back, with nothing faded."),
    ],
  },
  {
    title: "One component shown on two tabs stays the same on both",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Click '+ Add tab' in the tab bar, then click the 'Overview' tab to go back."),
      act("Click the 'Load Balancer' component, then in the details panel choose the new tab in the 'Show on another tab' list."),
      assert("A message says it's shown on the new tab, and 'Load Balancer' now has a small purple badge with a link symbol and '2' at its bottom-left corner. The details panel says it's also shown in 1 other view."),
      act("Click the new tab, click 'Load Balancer' there, and change its Label in the details panel to 'Edge Balancer'."),
      act("Click the 'Overview' tab."),
      assert("On Overview the component is now called 'Edge Balancer' too, in its original place."),
    ],
  },
  {
    title: "Thorough layout lays the whole diagram out without overlaps",
    settings: desktop,
    steps: [
      ...openTemplate("Three-tier web application"),
      act("Right-click an empty part of the canvas and choose 'Thorough layout'."),
      assert("After a moment the diagram is laid out again from left to right and fits the screen: every component is inside its container, no boxes overlap, and the connections still join the same components."),
      act("Press Ctrl+Z (Cmd+Z on a Mac)."),
      assert("Everything is back where it was before."),
    ],
  },
];

export const tests = allTests.filter((test) => !opensHiddenTemplate(test));

// TesterArmy takes 1 to 30 steps a test.
for (const test of tests) if (test.steps.length > 30) throw new Error(`${test.title} has ${test.steps.length} steps`);
