# UI chrome, theme and icons

## Theme and colour

`src/constants/themes.js` is the only colour authority.

- Product terms Light / Dark / System; stored keys stay `day` / `night` / `auto`. The
  system's own surfaces take it (`nativeTheme`). `settings-dialog.spec.ts`.
- Neutral palettes; teal is the identity.
- **Use surfaces by role**: `BG.editor` sheet, `BG.elevated` menus/modals, `BG.standard`
  sidebar, `BG.surface` content hover, `BG.hover` row, menu and icon-button hover *and* selected, `BG.divider` borders. Text is `primary` / `secondary` / `muted`.
- **The accent is two tokens.** `ACCENT.primary` is the mark (fills, bars, markers);
  `ACCENT.text` is accent as readable ink; `onAccent` is for shapes only. The tag
  pill alone has its own ink (`tagText`).
- **Accent is never a desktop surface**: identity, focus rings, thin markers, links, caret.
  **One button, bordered and neutral**: the asked-for action is bold, Delete red ink.
  The only tints: the tag pill, a mode that is on (the lit `</>`),
  a note's selection (`bandFill`, below the ==highlight==), a search hit's words.
- **A menu is `Menu`** (`components/Menu.tsx`): portalled, placed via `cssZoom`, keys on its own
  element (over a selection, never focused: keys in capture), rows as pills, the highlight state
  alone. A choice is ticked in the row's ink, never accent; a surface it cannot be uses `menuSurface`. `Menu.test.tsx`.
- **Every ink reads on every ground it can sit on**,
  hover included. `themeContrast.test.js`, `e2e/accessibility.spec.ts`.
- **The focus ring is `--boojy-focus-ring` (`ACCENT.text`)**, never the mark;
  tree rows draw it inset. Keyboard focus only, and a lone modifier is not keyboard
  (`focusRing.ts`); never `outline: none` on a control.

## Toasts

A quiet surface; **one coloured glyph carries the meaning**. `done` fades (a click
dismisses); `notice`, `warning`, `error`
wait for their ×. **Notices about one condition share
a key, the newer replacing the older, and end when it stops being true** (`writeRecovered`).
`toasts.spec.ts`.

## Scrollbars

- **Never set `scrollbar-width` / `scrollbar-color` on a bare selector**: Chromium then ignores
  every `::-webkit-scrollbar-*` rule. They live only in `@supports not
  selector(::-webkit-scrollbar)`.
- State rules set `background-color`, never `background` (it resets the clip).
- The editor keeps `scrollbar-gutter: stable`; its track
  starts below the chrome row.
- `.editor-scroll` stays a class: components query it.
- **The phone styles no scrollbar**: Android's own is drawn over the content.

## Icons: Lucide only

`Icons.jsx` wraps `lucide-react`, always `currentColor`; no hand-rolled SVG
(but `FindBar`, `CodeBlock`, the task tick). Two sizes (list, navigation) and two
strokes (`ICON_STROKE_NAV` for chrome; the selection toolbar alone is bolder). Hit boxes are
`CHROME_BTN`. A row's icon action (`RowAction`) darkens, never a box.

## Window chrome

- The window is shown on `ready-to-show` (else an empty canvas). `first-paint.spec.ts`.
- **No title bar** (`hiddenInset`); the traffic lights sit in the sidebar header. In full screen
  they hide: ask `trafficLightsShown(fullScreen)`, never `isElectronMac` alone. At any scale they keep to the row (`trafficLightsAt`). **Full
  screen's strip has no window title but a centred label of its own** (`fullScreenTitle.ts`,
  through undocumented AppKit: check it after each macOS update).
- **Windows and Linux: `WindowStrip` above the Mac's row** (`hasWindowStrip`): File, Edit,
  Format, View open the real menus (`popup-menu`); one open, the pointer on another name opens
  it. Window and Help are the Mac's. The system's buttons are the overlay. Fixed chrome stands
  `WINDOW_STRIP_H` lower.
- **A drag rectangle must never lie under a control earlier in the DOM**: Chromium applies
  regions in DOM order. Regions stand down while a popup is open; a surface that floats into the row (the
  selection toolbar) is `no-drag`. `chrome-row.spec.ts`.
- Leave the `resolveInitialActiveNote()` migration read path.
- **The header ··· is the active note's menu** (a row's ··· is its first group and Delete).
  Both end with words and when edited (`editedLabel`), one line.
  While the Markdown view is on, a lit `</>` stands left of the ···; the path band reserves its
  room.
- **The menu bar is every command with its shortcut** (`electron/appMenu.ts`). **An item does
  nothing itself**: it sends its id (`menu-command`) and `useAppKeyboard` runs what the key runs,
  under the key's ownership rules. It rebuilds only when the window's
  `menu-state` changes. A held format or kind is checked. Undo is not the `undo` role (it
  bypasses the app's history); no zoom roles (they steal the UI scale's keys); Reload is dev
  only. `app-menu.spec.ts`.
- **Every chrome control names itself with one chip, never a native `title`** (`Tooltip.tsx`):
  portalled above every surface, placed via `cssZoom`. A shortcut shown must match `useAppKeyboard`. `chrome-tooltips.spec.ts`.
- **Shell keys live in `useAppKeyboard`.** `⌘[`/`⌘]` (Alt+←/→ elsewhere) walk the notes and files opened
  (`useNoteHistory`, memory only), as do the desktop's ← → before the path. `⌘K` is link,
  not Search. `⇧⌘L`/`E`/`R` align a table column, claimed only in a cell.
- **`⌘0`–`9` apply a block kind, never toggle** (`KIND_KEYS`); Actual Size is `⇧⌘0`.
  `block-kind-keys.spec.ts`.
- **The collapsed header carries the sidebar's three controls**, never both sets at once. Only the hidden sidebar's chrome row and action
  block are `inert`. `header-controls.spec.ts`.

## Settings, setup and UI scale

- Settings is one pane on the palette's surface.
- **Spelling: a Mac's system chooses the language**, so that row opens Keyboard settings, never a
  dead control; elsewhere, languages are ticked in a menu. `SpellingSection.test.tsx`.
- **Interface size is one segmented control; every press applies at once**. The figure is a
  field committed on Enter/blur; an outside change cancels it. `stepScale` is the one rule shared with `⌘±`.
- **Settings keeps the scale it opened with**, so the pane holds still. Centred by a wrapper,
  never a transform (it would contain the `fixed` children). A menu inside it passes
  `overSettings` (else it stacks under the pane) and owns Escape; the scale keys are the one
  shortcut over Settings. `interface-size.spec.ts`, `settings-dialog.spec.ts`.
- **`vw`/`vh` ignore the UI scale**: divide by it (`atScale`); `scale-fit` never eases.
- **One zoom system**: the app's UI scale, a size up on the phone (`drawnScale`); `main.js`
  resets Chromium's on `dom-ready`. A scale key answers with `UiScaleChip`.
- **First-run setup** (`SetupDialog`): every way out saves the choice and never shows again;
  nothing is written until the first keystroke. `first-run.spec.ts`.

## Motion is two clocks

`tokens/motion.js`: the panel's clock moves the sidebar (`.panel-motion`); the small one
(`MOTION_*`) moves popovers, dialogs, toasts, ticks and presses; never a spring.

- **A surface leaves by unmounting at once and leaving a copy** (`useExitGhost`: inert,
  timer-removed), never by staying mounted (it would keep its focus trap and keys). Its root
  is `position: fixed`. A menu is measured at its resting `scale` (`useMenuPosition`).
- **A press shades the button and dips an icon-only one's glyph, never scales it**. `.press`
  opts in. **On the phone a press is the row grey, fading out; no tap flash.**
  `phone-press.spec.ts`. **A desktop tree row never fades** (it would trail the
  pointer). `motion.spec.ts`.
- Reduced motion plays no keyframe, makes no copy; the suites run with it, `motion.spec.ts`
  without.
- The sidebar is its full `sidebarWidth`, never `flex: 1`, sliding under the window edge;
  no transform at rest. `sidebar-motion.spec.ts`.

## The note's path is centred in the chrome row

- `NotePath`: folders (secondary, clickable) / name (primary, editable). A root note shows its
  name alone.
- **The empty name's placeholder is CSS on the DOM**, never debounced state; its width holds
  while editing, on `BG.hover` under the caret.
- **Where it sits is CSS; what it shows is JavaScript.** Sticky band with `chromePathInset()`
  and `CHROME_PATH_RIGHT_INSET`; two flex spacers centre it on the pane when it fits, never
  over a control. What fits is measured by an invisible twin (`utils/pathCrumbs.ts`).
- **The note's first line shares the New note row's middle, for every block type**, so its
  grip holds still. The column padding is one number (`columnTop`); a first block grows about it
  (`firstBlockLift`) rather than pushing the line down. A note opens scrolled to the
  top, but Back/Forward return to the visit's place (`notePlace.ts`, per visit: top block, the caret only if on screen; a Markdown-view note opens at the top). `note-path.spec.ts`, `editor-scroll.spec.ts`, `note-history.spec.ts`.

## A folder crumb opens the sidebar's tree under itself

- `PathTreeMenu` shows the crumb's parent's contents with the path to the open note expanded
  (`crumbScope`); `…` shows the root. A root note's path carries a folder glyph to
  click, never hover.
- Tree keys on a document listener; **a press outside closes and is not swallowed** (no backdrop).
- **The same surface is the Move to… picker** (`pick`): folders only, root first, current
  folder ticked. Choosing (row body) and expanding (chevron) are separate. A folder being moved
  and its subtree are disabled in place. `breadcrumb-tree.spec.ts`, `move-to.spec.ts`.
- **Every move ends in `moveNotesTo` / `moveFolderTo`**: notes via `bulkMoveNotes`
  (`adoptNoteData`). **The destination is shown, never announced**: revealed and
  pill-marked in a showing sidebar, no toast; a sidebar drag skips the reveal.

## Sidebar

- Above the scroller: the window row (wordmark, Search, toggle), the `New note` pill (the
  one labelled action). In it: Pinned, the **sticky** vault row (New folder, Sort, on hover;
  never more than three glyphs), the tree; one `data-drop-zone`.
- **Pinned is a second route, never a move** (`usePinned`): shown only with a pin; its name
  folds it; the open note is lit in both; namesakes show their folder. `pinned.spec.ts`.
- **The row shows the storage location's name** (its folder's, or a label; code: vault). It
  and ⌘O open `VaultMenu`, a switcher; Settings manages. **Both A–Z (`vaultEntries`).** A
  Settings row's menu leaves out what cannot work. `vault-switcher.spec.ts`.
- **A file that is not a note** follows its folder's notes, type tagged right; menu Open in
  Default App, Show in Finder, Delete; never renamed or dragged. The attachment store is the root's last row.
- The wordmark opens Settings; per theme (`dev/wordmarks.sh`), never the master PNG; hovered,
  its N alone lights (`litMark`). `chrome-tooltips.spec.ts`.
- **Alignment**: `SPINE` and `TEXT_COL` in `layout.js`, shared with the popup; a note's title
  starts on its depth's glyph column; the wordmark on the spine, or past the lights.
- **A level steps less than a name's offset (`treeIndent`, further on the phone), so the
  folder's guide says whose a row is** (`GuidedGroup`): on its left, behind the rows.
  `Sidebar.test.jsx`.
- The active note is never bold or accent. Only structure and actions get a glyph. An unnamed
  note reads `Untitled` muted.
- Row controls (note ···, folder New note + ···) are zero-width at rest and `span
  role="button" tabIndex={-1}` (axe: no nested button). A row's ··· passes its rectangle
  (`rowMenuAnchor`) so a flipped menu clears the row.
- A note renames inline on double-click; a folder only from its menu, committing once.
- One `role="tree"`, the vault row a sibling (axe). Folders first, alphabetical; the root is a
  folder.
- **The tree is one Tab stop** (roving tabindex: last focused row, else the open note).
  `visibleTreeRows` / `treeMove` (`utils/treeNav.ts`) are the order and the arrows; rows
  carry `aria-level`/`setsize`/`posinset`. Enter opens, F2 renames, ⌘⌫ deletes, Shift+F10 its
  menu, Escape back to the note (not under a menu or dialog); ⌃⌘S lands on the open
  row. Focus returns to the row after a rename, its neighbour after a delete.
  `tree-keyboard.spec.ts`.
- **Sort is a preference, not an arrangement**: Most recent is *modified* (`recencyOf()`),
  never opened.
- **The divider is 1px; hovered or held, 2px centred**, the layout unmoved; mid-drag nothing
  else takes the pointer. `chrome-row.spec.ts`.
- **Drag means location, not order; only a lit row is a destination** (`useSidebarDrag`; the
  popup too): a folder, or the location row (the popup's head row; empty space under the
  rows lights it), only if the drop would move something. A rest opens a closed folder, a
  cancel shuts it. `sidebar-drag.spec.ts`.

## Search is a palette, not a panel

- `SearchPalette.tsx` (Cmd+P, Search button, tag click): opens fresh; Escape closes at once.
  An excerpt only when the title doesn't explain the hit. Empty: **Recent**
  (`utils/recentNotes.ts`).
- **A result is a note, a folder (own name) or a file (never the attachment
  store)**, in one order: `orderResults` (a note or file named as well as a folder stays
  first). `#` lists tags, nested (`nestTags`). A tag (exact set) or folder (subfolders in) is a
  chip; chips combine; Backspace returns the last as text.
  Nothing matched: a Create row (none under a tag chip).
- **Matching** (`utils/search.ts`): every word or `"phrase"` in title or body, folded for case,
  accents, whitespace; **no fuzzy matching**. Enter acts on the query as typed
  (`flushSearch`). The sidebar never reads the query.
- Opening a hit tints its words (`utils/searchHighlight.ts`: a CSS highlight, never the DOM).
  `search-palette.spec.ts`.

## A file in the note's place

- **A PDF, a picture, or a card for any other file stands where the note would** (`FileView`,
  `useFileView`); no note, not even a draft, is open meanwhile. `file-view.spec.ts`.
- PDF.js draws it. ⌘± stays the UI scale; zoom and page are per file.
- Its controls stand left of the ··· and the path ends before them (`chromePathRightInset`).
- **Link Page in Note** (⌥⌘L): the page's link at the left note's cursor, written as the picker's.

## Narrow desktop and the phone

- **No touch layout, no overlay sidebar** at any desktop width.
- **The phone is Home (the sidebar, full width) or the note, never both**; else the desktop's
  rules. A screen change moves a copy, timed apart (`switchScreen`). Back is Escape first. Controls are `TOUCH` tall; nothing waits for or keeps hover
  (`fromTouch`). The key bar sends menu commands; **a list item brings the list row**; in a field what can't act greys; **tap acts, hold explains** (no Markdown),
  a held slide following (`keyBar.ts`). A block hold is felt once. **The top clears `STATUS_BAR_H`**.
- **Home**: the N, Search, ··· (`HomeMenu`). No open
  row (`phone-press.spec.ts`). **New note is the one teal surface.** **Cards: the notes edited last**
  (`recentCards.ts`), at any sort. **Settings: locations, ticked at the press** (`PhoneSettings`).
  **The launch screen stays till a first screen is drawn** (`startShown.test.ts`).
- **The sidebar yields before the note** (`sidebarWidthFor()`, `EDITOR_FLOOR_W`). **A line is at
  most `rhythm.measure` ems**, centred under the name; margins go first, then gutters.
