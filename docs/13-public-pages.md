# 13. Public pages

## Landing page — `src/app/page.tsx`

A server component, pre-rendered. Sections: sticky header (logo, in-page links, Templates, Pricing, Contact us, Start, theme toggle),
hero with **Start drawing** and **Browse templates**, the `HeroDiagram`, three problem statements, six feature
cards, three "how it works" steps, the **roadmap**, the team waitlist, a final call to action, and the footer.

- **Roadmap:** `getLevels()` and `roadmapHeading()` from `src/lib/editor/levels.ts` (computed from the store's actions;
  see [levels](09-connections-and-internal-designs.md)). It is computed at build time, which is fine because it only
  changes when the code changes.
- **`HeroDiagram.tsx`:** a static, non-interactive picture of an editor, drawn with HTML and the default legend
  colours (so it is sharp, themed, and needs no image). `role="img"` with a description for screen readers.
- **Anchors** (`#features`, `#how-it-works`, `#roadmap`) use `scroll-mt-20` so the sticky header doesn't cover the
  heading. The footer links use `/#…` so they work from other pages.

**Page width:** the landing page, start page, templates page, their headers and the footer share one width,
`max-w-7xl` (1,280 px), so their edges line up from page to page and wide screens aren't left mostly empty. Pages
that are mostly reading (privacy, what's new, contact) stay narrow (`max-w-2xl`) for comfortable line lengths;
pricing is `max-w-5xl`.

## Footer — `src/components/landing/Footer.tsx`

Product links (including **Pricing**), Get started links, © year, **Privacy**, **Terms**, **Contact**, and "Your diagrams are your files".
`CurrentYear.tsx` renders the year in the browser: the page is pre-rendered at build time, so a server-rendered
year would be stale until the next deploy.

## Pricing — `src/app/pricing/page.tsx` and `src/lib/site/plans.ts`

A server component, pre-rendered, not behind the consent gate. One card per plan in `PLANS`: today **Free** (the whole
app) and **Pro** and **Team**, which are sold to companies and enterprises directly (`status: "contact-sales"`):
marked *For companies*, priced "Custom pricing", with no public price. The intro says what's free stays free and that
Pro and Team are arranged with us.

- **Buttons:** Free → *Start drawing* (`/diagrams`). A contact-sales plan → *Contact sales*, which opens
  `/contact?plan=<id>`. **Contact sales means emailing Somatech** (`COMPANY` in `src/lib/site/contact.ts`), and both
  pages say so: under the button ("By email to Somatech · same-day reply"), in the intro, and in "How
  Contact sales works". A **"Pro or Team?"** section (`#choose`, linked from the intro) puts each plan's `bestFor`
  (in `plans.ts`) side by side (the deciding question: do people work on the same diagrams at the same time?).
- **Reply time:** the same working day, Monday to Friday 9:00–17:00 GMT+7 (`SALES_HOURS`, worded by
  `salesReplyTime()`); change the hours or time zone there only. The general contact email still says two working days.
- **Contact sales page** (`/contact?plan=<id>`; `contactSalesPlan` ignores unknown or free ids, so those get the normal
  page): title and back link point to Pricing; "Email Somatech about <Plan>" says what Contact sales is, lets you
  switch between Pro and Team, shows the reply time, lists what to tell us (`SALES_QUESTIONS`), and the email
  pre-filled with them (`salesMailto`), "To:" the address, plus **Copy address** (`CopyText`) because a mailto link
  does nothing without a mail app. Help cards, social links and the general email are hidden, with a link to the
  normal contact page. The normal page's email tips link to Contact sales. A `coming-soon` plan → *Notify me*, which
  jumps to a waitlist form at the bottom (`WaitlistForm` with `source: "pricing"`); without a waitlist URL, *Ask about
  …* emails the contact address; with neither, no button. The waitlist form only shows while a plan is coming soon.
- **Self-serve checkout instead:** in `plans.ts`, give a plan a `price`, `status: "available"` and a `checkoutUrl` (e.g. a
  Stripe Payment Link). The card then shows the price and **Subscribe** (`canSubscribe` checks all three, and that the
  link is https). Before taking money: terms of sale, the privacy notice (the payment provider becomes a processor;
  bump `PRIVACY_VERSION`), and tax and invoicing for where you sell.
- **Limits (built, not enforced):** a plan's `limits` say what it allows; Free has `sequenceCodeLines:
  FREE_SEQUENCE_CODE_LINES` (100 non-blank lines of Mermaid code per sequence tab). `checkSequenceCodeLines` works
  out `used`, `limit`, `over` and `blocked`; the code panel refuses to draw the code only when `blocked`, which needs
  `LIMITS_ENFORCED = true`. Everyone is on `currentPlan()` (Free) until there are accounts. Turning limits on also
  means saying so on the Free card, which still says "Unlimited".
- **Why no payments yet:** nothing is for sale. A config of plans keeps the page honest now and makes launch a
  small change, without a server or webhooks to maintain in the meantime.

## What's new — `src/app/changelog/page.tsx` and `src/lib/site/changelog.ts`

A public page (no consent needed) listing `CHANGELOG`, newest first, linked from the footer. Entries are written for
the people who use the app: what they can now do, one sentence each. **Add an entry with any release people will
notice.** `tests/lib/site/changelog.test.ts` checks the order and that each entry says something.

**Plan limits:** while `LIMITS_ENFORCED` is off, the sequence code panel still shows how many lines are used once it
passes 80 % of the Free limit (`limitNotice` in `plans.ts`), and says plainly that nothing is blocked yet. Turning
enforcement on changes that wording to "allows", and `/pricing` must say so too.

## Start page — `src/app/diagrams/page.tsx`

- **New blank diagram** (default legend), **Open a diagram file** (the picker), or **drop a `.json` anywhere** on
  the page (a full-page overlay appears while a file is dragged over; leaving it means the drag left the window).
- The three ways in (**New**, **Open**, **Import from Visio, draw.io or Mermaid**) sit in one row on wide screens.
- **Start from a template:** cards with the template's real `TemplatePreview` (the same picture as on the templates
  page), 2, 3 or 4 to a row as the screen widens. Recently used templates come first; each card says what is in it
  ("3 tabs: … · 3 to 6 components each"). A **Browse by category** row links to `/templates?category=Process` etc.
  (the templates page reads `category` with `useSearchParams`, inside a `Suspense` boundary, and ignores unknown names).
- **Changes lost on the way here:** after leaving a diagram with unsaved changes that no recovery copy kept, an
  amber notice says so once and offers **Turn on recovery copies** (`takeLostUnsaved`, see
  [files](06-files-saving-and-unsaved-changes.md#warnings-before-losing-work)). A kept copy shows the
  **Unsaved changes** box with Recover and Discard instead.
- **"Your diagrams are your files"** box, explaining whether this browser can save in place (only shown after
  mounting, because which browser it is is only known in the browser).
- **Leftovers from earlier versions:** see [files](06-files-saving-and-unsaved-changes.md#leftovers-from-earlier-versions).
  Read once per page load with `useSyncExternalStore` and a cached snapshot (a new array each call would loop).
- **Every way of starting** goes through `useUnsavedGuard`, because after the browser's Back button the previous
  diagram may still be open with unsaved changes.

## Templates — `src/app/templates/page.tsx` and `src/templates/`

`allTemplates` in `src/templates/index.ts` lists every `TemplateDefinition` (`id`, `name`, `description`, `build()`,
`hidden?`); `templates` is the ones offered on the start page and here, without the `hidden` ones. A hidden template
still builds, is tested, and is found by `getTemplate`; removing `hidden` brings it back.

**Search and category in the address:** the page reads `?category=` and `?q=` when it opens and keeps them up to date
as people filter (`templatesSearch` in `src/templates/filter.ts`, written with `history.replaceState`). **Why:** a
refresh, Back from the editor, or a shared link opens the same filtered list; `replaceState` doesn't fetch the page
again or add a history entry per letter typed.

| Template | `build()` |
| --- | --- |
| `blank` | `createBlankDiagram("Untitled Diagram")` |
| `l0-architecture` | Four containers (channels, core systems, integration, infrastructure) of components laid out in columns with the default legend, plus three example connections (one dashed "Order events · Kafka"). The column gap leaves room for connection labels. |
| `three-tier` | Presentation, application and data tiers plus an external identity provider, with technologies and connections, and an **internal design (L2)** for the Application Server. |
| `event-driven` | Clients → API gateway → order services → event broker → downstream services, a payment provider, and an **internal design (L2)** for the Order Service. |
| `serverless` | Clients → CDN and API gateway → functions → a table, a queue that triggers a worker, and a bucket, with an **internal design (L2)** for the Bookings Function. |
| `data-platform` | Sources → ingestion (CDC, batch connectors, an event stream) → a lake and a warehouse → ML, dashboards and reverse ETL, with an **internal design (L2)** for the Data Warehouse. |
| `flowchart` | In the app's palette (Mint, Sky, Butter, Rose): an order-fulfilment process top to bottom: start/end pills, steps, two decision diamonds with Yes/No connections to exception paths, a "Stock levels" database feeding a step, and a title text box. Laid out by hand (to the pixel) with its own four-entry legend, not built from columns. |
| `current-vs-target` | **Hidden for now.** Two tabs, **Current** and **Target**, that differ in added, removed and recategorised components, made to show **Compare tabs**. Browser tests that open it are held back from the TesterArmy sync until it's shown again. |
| `cloud-landing-zone` | Internet, public, private and data subnets with shared services, and an **internal design (L2)** for the App Servers. |
| `incident-escalation` | A swimlane process (Customer, Support, Incident Manager, Engineering), orientable like `cross-functional`, with a "reopen" loop-back. |
| `ci-cd-pipeline` | Developers → repository → CI runner and registry → tests and security scan → staging → production → monitoring. |
| `security-zones` | Untrusted internet → DMZ (WAF, API gateway) → application zone → data zone, plus a security-operations zone for audit logs. |
| `er-data-model` | Entities of an ordering system as components (key fields on the technology line, so they show under the name), grouped by domain, with "1 to many" style relationship labels. |
| `org-chart` | Leadership → directors → managers → teams, one level per column, with "Manages" / "Leads" connections. |
| `sequence-login` | OAuth 2.0 authorisation code with PKCE as a sequence tab (Mermaid): sign-in, token exchange, an API call, a failure path and a token refresh. |
| `sequence` | A checkout flow as a sequence tab, **written as Mermaid code**: calls, a self-call, replies, async events, a note, an `alt`/`else` frame, an `opt` frame with a `loop` inside, and activation bars. |

Sequence templates are written as Mermaid code and built by `sequenceFromMermaid` in
`src/templates/sequence-build.ts` (participant colours by name alongside); `buildSequenceDiagram` there builds one
from participants and steps written as data. Every architecture template is written as data (columns of containers holding components, and connections by
component name) and laid out by `buildDiagram` / `buildCanvas` in `src/templates/build.ts`: fixed column widths and
gaps, containers stacked within a column, and connection sides facing each other (right → left across columns,
bottom → top within one). `tests/templates/templates.test.ts` checks every template opens without repairs, mints
fresh ids, connects only components that exist, and fits every component inside its container.

`build()` creates fresh ids every time, so two diagrams from the same template never share ids.

`src/components/templates/TemplatePreview.tsx` draws a scaled-down SVG of a template's first tab from the same data the
editor loads (containers, components with their colours and flowchart shapes, text boxes, and connections leaving
the sides they're attached to; a sequence tab as its participants, lifelines, messages and frames), so previews
can't drift from what opens. Every preview sits in the same 16:10 frame, the picture fitted inside, so cards in a
row line up however tall the template is; labels shrink to fit their boxes. It calls `build()` once per card (`useState(build)`), because each call mints new
ids.

## Maintenance page — `src/app/maintenance/`

Shown by the proxy during maintenance (see [routing](03-routing.md#4-the-proxy-maintenance-mode--srcproxyts)).

- `page.tsx` (dynamic): the logo with an amber pulse, the message (`MAINTENANCE_MESSAGE` or a default), "Your
  diagrams are safe" (they're files, so an update can't touch them), and `noindex`.
- `MaintenanceStatus.tsx` (client): "Expected back by …" in the visitor's time zone (only if
  `MAINTENANCE_UNTIL` is in the future: a passed time would only worry people), **Try again**, and an automatic
  check every 30 seconds. The check is a `HEAD` request to the page's own URL with `no-store`; anything other than
  503 means the site is back, and the page reloads.

## Search engines and link previews

- **`robots.txt`** (`src/app/robots.ts`) allows everything but `/editor` (empty until a file is opened) and
  `/maintenance`, and names the sitemap.
- **`sitemap.xml`** (`src/app/sitemap.ts`) lists `PUBLIC_PAGES` from `src/lib/site/site.ts`. Add a new public page there.
- **Link preview image** (`src/app/opengraph-image.tsx`): 1200×630, drawn at build time with the brand mark, the
  tagline and a small landscape. Every page uses it unless it has its own `opengraph-image`.
- All three need the site's address: `SITE_URL`, else Vercel's production domain (see [operations](16-operations.md)).
  The root layout sets it as `metadataBase`.

## Terms of use — `src/app/terms/page.tsx`

Plain-language terms: diagrams belong to the user and stay on their device (so backups are theirs to keep), acceptable
use, what may be done with templates and icons, a note that import/export format names belong to their owners,
paid plans governed by the agreement made with the buyer, no warranty and a liability cap. Linked from the footer,
the pricing page, the contact page's help cards and the sitemap. Using the site is the agreement, so nothing is
recorded, unlike the privacy notice. **When they change:** update `TERMS_UPDATED` and add a changelog line. **Before
self-serve checkout:** add terms of sale (payment, renewal, cancellation, refunds) and a governing-law clause, and
have the page reviewed by someone qualified in the law that applies to Somatech.

## Error pages

See [routing](03-routing.md#error-boundaries).

## Theme

`ThemeToggle` (`src/components/app/theme-toggle.tsx`) offers Light and Dark (a System option is written but commented
out). `useMounted()` in the same file is the shared "are we in the browser yet?" hook: `false` during server
rendering and hydration, `true` after. **Why it matters:** the active theme is only known in the browser, so the
toggle doesn't show a pressed button until then.
