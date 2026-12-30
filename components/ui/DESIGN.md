# Ilios visual identity

A silver workshop's ledger: calm, exact, quick to read. Oxidised-silver neutrals, near-black ink,
and the gold of the Ilios sun. The jewellery photographs and the numbers are the decoration.

## Voice
- Friendly, never corporate: warm neutrals, soft corners, display headings, and sentences a person would say aloud.
- «Πουλήσαμε», «Μας έμειναν», «Από κάθε 100 € μένουν» in place of «Πραγματοποιημένα έσοδα», «Μικτό κέρδος», «Περιθώριο». «Άργησε», not «Εκπρόθεσμο».
- `StoryCard`: one plain sentence that answers the page, at most one per page, with `StoryFigures` below it. `Tip` explains what may surprise.
- Never raise an alarm the data cannot support: until receipts are recorded, nobody is called late.

## Colour
- **Neutrals**: `slate-*` (already re-tinted for the screen in index.css). Canvas is the page background; content sits on white.
- **Laurel** (`laurel-*`): the accent. Solid `laurel-600` with white text for the main action, one per screen or dialog; a light tint for what is selected; `laurel-600` ring for focus.
- **Gold** (`gold-*`): the sun of the logo and gold as data (metal, plating). Never a button, never a status.
- **Ink** (`bg-ink`): toasts, tooltips and labels over photographs only.
- **Status**, the same everywhere: emerald = done / positive, amber = needs attention, red = late / error / destructive,
  sky = in progress / information, violet = outside the workshop (at the customer, imported, partner).
- Exceptions that carry meaning and stay: production stage colours, SKU colouring (`SkuColorizedText`), plating/metal and stone colours, chart series.
- No gradients, glows, blurred blobs, dot grids or coloured shadows. No pastel box per statistic.

## Type
- Page and dialog titles: `font-display` (DesktopPageHeader and DialogHeader do it). Everything else Inter.
- Weights: `font-semibold` for titles, values and buttons; `font-medium` for emphasis; normal for text. Avoid `font-black`.
- Sentence case. No `uppercase`, no `tracking-wide(r|st)`, except codes that are uppercase by nature.
- Nothing under 11px; secondary text is `text-xs`/`text-sm text-slate-500`. Codes (SKU, order numbers) are `font-mono`.
- Amounts and counts: `tabular-nums`, right-aligned in columns.

## Structure
- One level of frame. A white panel holds dividers and headings, never more cards. If a wrapper has a border and its child has a border, drop one.
- Page order: title + main action → tabs (`PageTabs`) → one toolbar line (search, filters, view) → content.
- `MetricStrip` only where the numbers are the page (dashboard, finance, stock). On a directory the totals go in the subtitle, and a count that can be opened is a `FilterChip`. Never show the same count twice, and leave out a chip whose count is 0.
- Show the work early: on a 1200×900 window the first records must be visible without scrolling.
- Many comparable records → rows with aligned columns. Things recognised by photo → image cards. Work moving through steps → board. Time → calendar.
- An empty value in a table is «—», not `0` or `0,00 €`. An empty screen offers the first step, once, and what can be done meanwhile.
- Store and seller home: look a code up in place (price and stock per variant), then what waits for us (seller: open orders, customers to call). No list of links that repeats the navigation.
- Contacts in the store open to read and call first; editing is one step further.
- Settings: an index at the side, one subject at a time. Saved entries come first, the form for a new one opens on request.
- Consignments (who holds what, for how long, for how much) and repairs (a bench, one piece at a time) are different work: separate folders, hooks and layouts. Only `records` parts are shared.
- Row actions: quiet icon buttons with labels, in a fixed place.
- Spacing `gap-2/3` inside a group, `gap-5` between sections.

## Behaviour
- Motion: `transition-colors`, 200 ms entrances. No hover lifting, scaling or pulsing (pulse only for something live right now).
- Curves and durations live in `components/ui/motion.ts` and as `ease-settle` / `ease-glide` / `ease-leave`: arriving, travelling, leaving. Do not write a new `cubic-bezier`. Leaving is quicker than arriving.
- `LiveNumber` / `LiveCurrency` / `<Money live>`: only for the few totals that change while someone looks at them. Table rows stay plain text.
- Motion (`m` from `motion/react-m`) for what CSS cannot do: something that leaves, or a mark that travels (`SegmentedControl`, `PageTabs`, notices). Never `motion.*`: it would pull the engine into the first load.
- Dragging is dnd-kit: mouse after 6px, finger after a long press, and always a button that does the same.
- Windows: `OVERLAY` + `DIALOG`/`DRAWER`/`SHEET` with `DialogHeader` and `DialogFooter`; all close with Escape (`hooks/useEscapeToClose`).
- Phone: touch targets ≥ 44px, inputs 16px text, main action within thumb reach, no horizontal page scroll.

## Navigation (`components/navigation`)
- Wide screens: `NavRail`, one stop per area of the business, on a tinted strip with no dark slab. Pages open beside it; the column can be pinned.
- Phones: `PhoneDock`, four stops and one round button, floating. All other pages are in `PhoneMenuSheet`. Never add a fifth stop.
- `CommandSearch` (Ctrl+K) reaches pages, records and new records. A page answers it with `useOpenRequest`; it never replaces unsaved work.
- New pages go in `surfaces/navConfig.tsx`, with a `short` name of at most 13 letters and the words people search by.

## Catalogue (`components/catalog`, seller and store alike)

- Sections go from broad to narrow: who it is for (Γυναικεία, Ανδρικά, Unisex), then the kind of jewellery that exists for that choice, then filters. The word is always «Unisex».
- A tap on the photograph opens the product; its own button zooms. The card starts on the variant that the search or filter names.
- Search understands words: kind, metal, stone, «έως 50», «διαθέσιμα» (`features/catalog/catalogSearch.ts`).
- Filters sit beside the photographs on a desktop and in a bottom sheet on a phone (`FilterSheet`, `FilterToggle`).
- Zoom has a light background: the photograph grows out of its card and returns to it.

## Finding codes, looking at photographs (everywhere)

- A box that finds codes also reads a finish and a stone: `X`, `LR`, `XLR`, «επίχρυσο λαμπραδορίτης» (`utils/skuTraits.ts`). Never match them with `includes`: half the bracelets have an X.
- Say how it was read: `SkuSearchHint` under a main search, `skuAware` on a small `SearchField`. Boxes that also find people use `skuAware="names"` and `{ names: true }`.
- Every product photograph on screen is a `ProductPhoto`: pressing it opens the one viewer, and the row around it keeps its own action. A tile that is all photograph gets `corner`. Collages, logos and printed pages stay plain images.

## Warehouse (`components/inventory`)

- It answers three questions, in this order: do we have it (search over the whole catalogue), what is where (one shelf of photographs per place), what moved (latest movements).
- `PlaceRail` carries the counts; a shelf heading does not repeat them. Empty places stay out of it. Pieces at customers are a shelf of their own, violet, never editable here.
- Movements are told as people remember them (`movementStories.ts`): per day, one story for the same act and the same way, with the photographs of what moved. Ledger details open under the story.
- Zero balances are not downloaded (`getAvailability`): a code without a row has nothing.

## Finance (`components/finance`)

- Writing something new is a `StepWindow`: one question per step, at most three, with a `Recap` sentence before saving. Changing something that exists is one plain form.
- Every window opens through `FinanceWindows`, so desktop and phone share the same ones. A screen asks for a window; it never keeps its own copy.
- «Τι μένει να κάνετε» comes right after the story of the period. Each line has one button that finishes it, and the window it opens shows the same amount.
- Customer balances are always «προς έλεγχο». A missing receipt is not proof of a debt.
- Τ/Χ is asked as «με παραστατικό» or «χωρίς». The period and Τ/Χ controls appear only where they change something.

## Restart notice (`AppUpdateNotice`)

- White like the rest of the app, in the corner, never over the work. «Αργότερα» folds it into a pill; it does not go away.
- It names what is still unsaved or running. The ring around the sun closes when nothing is pending.
- The restart carries the sun to the opening screen (`RestartVeil`, same markup as index.html), so the reload shows no cut.
- `ilios-press` (a button that gives under the finger) belongs to moments like this one, not to every button.

## Settings

- `components/settings` holds the parts, `useSettingsDraft` the one draft, checks and save, for desktop and phone alike. A new setting goes there once.
- The phone has four sections, all visible at once. Long groups of numbers are a `FoldSection`: closed, it shows the values.
- The save bar appears only when something changed. A value that needs a correction opens its section.
- `StationsPanel` acts at once and is not part of the draft.

## Notices and label printing

- `showToast` for a finished act; `notify` when the same notice moves on (progress, then the result) or offers one button. Time stops while the pointer is on it.
- Never `window.alert` or `window.confirm`. A question goes to `confirm`; a failed label print to `LabelPrintCenter`.
- A print window says first whether anything came out, then what to check, then «Προσπάθεια ξανά». Closing it folds it into a notice; the labels are not lost.
- Screens do not announce that labels were sent. Only `labelPrinter` knows, so only it speaks.

## Issuing documents

- The page never waits for the catalogue. `useLegalCatalog().ensure` waits at the moment a line takes its price, on the button that was pressed.

## Logo, waiting, scanning

- `BrandMark` is the only app mark: splash, sign-in, menu, phone home header. Printed documents keep their own logo.
- `IliosLoader` draws the shape of the page to come; `Spinner` is for a button or a small area.
- The scanner reads a code only after the camera has rested on it (`SCAN_LOCK_TIMING`).

## Kit (`components/ui/kit.tsx`)
`Button`, `IconButton`, `PageTabs`, `SegmentedControl`, `FilterChip`, `SearchField`, `Field`, `INPUT`, `StatusPill`,
`MetricStrip`, `Panel`, `ProgressBar`, `TABLE_*`, `OVERLAY`/`DIALOG`/`DRAWER`/`SHEET`, `DialogHeader`, `DialogFooter`; plus
`EmptyState`, `PageErrorState`, `IliosLoader`, `HoverTooltip`, `DesktopPageHeader` + `HeaderPrimaryButton`.
Printed documents (`*Print*`, `BarcodeView`, `*InvoiceView`, `legalPrintShared`) are outside this identity: do not restyle them.
