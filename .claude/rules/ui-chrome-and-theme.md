# UI chrome, theme and icons

## Theme and colour

`themes.js` is the only colour authority.

- Product terms Light / Dark / System; stored keys stay `day` / `night` / `auto`. System surfaces take it (`nativeTheme`). `settings-dialog.spec.ts`.
- **Neutral surfaces, by role**: `BG.editor` sheet, `BG.elevated` menus/modals, `BG.standard`
  sidebar, `BG.surface` content hover, `BG.hover` row, menu and icon-button hover *and* selected, `BG.divider` borders; code takes a ground, no border. Text is `primary` / `secondary` / `muted`.
- **The accent is two tokens.** `ACCENT.primary` is the mark (fills, bars, markers);
  `ACCENT.text` is readable ink; `onAccent` is for shapes only. The tag
  pill alone has its own ink (`tagText`).
- **Accent is never a desktop surface**: identity, focus rings, thin markers, links, caret.
  **One button, bordered and neutral**: the asked-for action is bold, Delete red ink.
  The only tints: the tag pill, a mode that is on (the lit `</>`),
  a note's selection (`bandFill`, below the ==highlight==), a search hit's words, a folder's glyph.
- **A menu is `Menu`** (`Menu.tsx`): portalled, placed via `cssZoom`, keys on its own
  element (over a selection, never focused: keys in capture), rows as pills, the highlight state
  alone. A choice is ticked in the row's ink, never accent; a surface it cannot be uses `menuSurface`. `Menu.test.tsx`.
- **Every ink reads on every ground it can sit on**,
  hover included. `themeContrast.test.js`, `accessibility.spec.ts`.
- **The focus ring is `--boojy-focus-ring` (`ACCENT.text`)**, never the mark;
  tree rows draw it inset. Keyboard focus only, and a lone modifier is not keyboard
  (`focusRing.ts`); never `outline: none` on a control.

## Toasts

**One coloured glyph carries the meaning.** `done` fades (a click
dismisses); `notice`, `warning`, `error`
wait for their ×. **Notices about one condition share
a key, the newer replacing the older, and end when it stops being true** (`writeRecovered`).
`toasts.spec.ts`.

## Scrollbars

- **Never set `scrollbar-width` / `scrollbar-color` on a bare selector**: Chromium then ignores
  every `::-webkit-scrollbar-*` rule. They live only in `@supports not
  selector(::-webkit-scrollbar)`.
- State rules set `background-color`, never `background` (it resets the clip).
- The editor keeps `scrollbar-gutter: stable`; its track starts below the chrome row.
- **The phone styles no scrollbar**: Android draws its own.

## Icons: Lucide only

`Icons.jsx` wraps `lucide-react`, always `currentColor`; no hand-rolled SVG
(but `FindBar`, the tick; Dropbox's glyph is an image). Two sizes (list, navigation) and two
strokes (`ICON_STROKE_NAV` for chrome; the selection toolbar and folder picker are bolder). Hit boxes are
`CHROME_BTN`. A row's icon action (`RowAction`) darkens, never a box.

## Window chrome

- The window is shown on `ready-to-show`. `first-paint.spec.ts`.
- **No title bar** (`hiddenInset`); the traffic lights sit in the sidebar header. In full screen they hide: ask `trafficLightsShown(fullScreen)`, not `isElectronMac`. At any scale they keep to the row (`trafficLightsAt`). **Full
  screen's strip has no window title but a centred label of its own** (`fullScreenTitle.ts`,
  undocumented AppKit: check after updates).
- **Windows and Linux: `WindowStrip` above the Mac's row** (`hasWindowStrip`): File, Edit, Format, View open the real menus (`popup-menu`). Fixed chrome stands
  `WINDOW_STRIP_H` lower.
- **A drag rectangle must never lie under a control earlier in the DOM**: Chromium applies
  regions in DOM order. Regions stand down while a popup is open; a surface that floats into the row (the
  selection toolbar) is `no-drag`. `chrome-row.spec.ts`.
- **The header ··· is the active note's menu** (a row's ··· is its first group and Delete).
  Both end with words and when edited (`editedLabel`).
  In the Markdown view a lit `</>` stands left of the ···, its room kept.
- **A deleted note's preview has no open note behind it** (`commandNote`): no ···, key, menu item, Undo or drop reaches one; `DeletedNoteButton` is its menu, on the phone with a Restore bar. `phone-deleted-preview.spec.ts`.
- **The menu bar is every command with its shortcut** (`appMenu.ts`). **An item does
  nothing itself**: it sends its id (`menu-command`); `useAppKeyboard` runs the key's path,
  by its rules. It rebuilds only on `menu-state`. Undo is not the `undo` role (it bypasses the app's history); no zoom roles (they steal the scale's keys); Reload is dev only. `app-menu.spec.ts`.
- **Every chrome control names itself with one chip, never a native `title`** (`Tooltip.tsx`), portalled, placed via `cssZoom`. A shortcut shown matches `useAppKeyboard`. `chrome-tooltips.spec.ts`.
- **Shell keys live in `useAppKeyboard`.** `⌘[`/`⌘]` (Alt+←/→ elsewhere) walk the notes and files opened
  (`useNoteHistory`, memory only), as do the desktop's ← → before the path. `⌘K` is link,
  not Search. `⇧⌘L`/`E`/`R` align a table column, claimed only in a cell.
- **`⌘0`–`9` apply a block kind, never toggle** (`KIND_KEYS`); Actual Size is `⇧⌘0`.
  `block-kind-keys.spec.ts`.
- **The collapsed header carries the sidebar's three controls**, never both sets at once. Only the hidden sidebar's chrome row and action
  block are `inert`. `header-controls.spec.ts`.

## Settings, setup and UI scale

- **Spelling: a Mac's system chooses the language**, so that row opens its settings; elsewhere, a menu. `SpellingRows.test.tsx`.
- **Settings is one set of rows, desktop and phone** (`rows.tsx`): right, else under. Locations is a page inside (Escape is Back), Updates the footer's menu.
- **Settings keeps the scale it opened with**, and never takes a transform. A menu inside passes `overSettings` and owns Escape; only scale keys work over it. `interface-size.spec.ts`, `settings-dialog.spec.ts`.
- **`vw`/`vh` ignore the UI scale**: divide by it (`atScale`); `scale-fit` never eases.
- **One zoom system**: the app's UI scale, a size up on the phone (`drawnScale`); `main.js`
  resets Chromium's.
- **First-run setup** (`SetupDialog`, `PhoneSetup`): one welcome, here or Dropbox; nothing
  written until a keystroke. Desktop: the picker chooses (`DropboxFolders`). The phone: folder,
  then one connect (`takeConnect`) over Home (`FirstConnect`), never by Settings; app storage only after a refusal. An added location's ends on Home; left, on Locations. `first-run.spec.ts`, `phone-dropbox.spec.ts`.

## Motion is two clocks

`motion.js`: the panel's clock moves the sidebar (`.panel-motion`); the small one
(`MOTION_*`) moves popovers, dialogs, toasts, ticks and presses; never a spring.

- **A surface leaves by unmounting at once and leaving a copy** (`useExitGhost`, inert); mounted, it would keep its focus trap and keys. Its root
  is `position: fixed`.
- **A press shades the button and dips an icon-only one's glyph, never scales it**. `.press`
  opts in. **On the phone a press is the row grey, fading out; no tap flash.**
  `phone-press.spec.ts`. **A desktop tree row never fades**.
- Reduced motion plays no keyframe, makes no copy; the suites run with it, `motion.spec.ts`
  without.
- The sidebar is its full `sidebarWidth`, never `flex: 1`, sliding under the window edge;
  no transform at rest. `sidebar-motion.spec.ts`.

## The note's path is centred in the chrome row

- `NotePath`: folders (secondary, clickable) / name (primary, editable); a root note, its name alone.
- **The empty name's placeholder is CSS on the DOM**, never debounced state; its width holds
  while editing, on `BG.hover` under the caret.
- Sticky band with `chromePathInset()`
  and `CHROME_PATH_RIGHT_INSET`; two flex spacers centre it on the pane when it fits, never
  over a control. What fits is measured by an invisible twin (`pathCrumbs.ts`).
- **The note's first line shares the New note row's middle, for every block type**, so its
  grip holds still. The column padding is one number (`columnTop`); a first block grows about it
  (`firstBlockLift`), not pushing the line down. A note opens at the top; Back/Forward return to the visit's place (`notePlace.ts`: top block, the caret only if on screen; a Markdown-view note at the top). `note-path.spec.ts`, `editor-scroll.spec.ts`, `note-history.spec.ts`.

## A folder crumb opens the sidebar's tree under itself

- `PathTreeMenu` shows the crumb's parent's contents with the path to the open note expanded
  (`crumbScope`); `…` shows the root. A root note's path has a folder glyph to click.
- **A press outside closes and is not swallowed** (no backdrop).
- **The same surface is the Move to… picker** (`pick`): folders only, root first, current
  folder ticked. Row chooses, chevron expands. Moved folders are disabled in place. `breadcrumb-tree.spec.ts`, `move-to.spec.ts`.
- **Every move ends in `moveItems`, notes before folders** (a folder's rename flushes them;
  after it, they are taken as the disk's). **Shown, never announced**: revealed and marked, no
  toast; a sidebar drag skips the reveal.

## Sidebar

- Above the scroller: the window row, the `New note` pill (the one labelled
  action). In it: Pinned, the **sticky** vault row (New folder, Sort, on hover; three
  glyphs), the tree; one `data-drop-zone`.
- **Pinned is a second route, never a move** (`usePinned`): shown only with a pin; its name folds it; the open note is lit in both; namesakes show a folder. **Only it is ordered** (`pinDrop.ts`): a pin slides, a tree note lands at a teal line, ⌘⇧↑/↓ moves; one Tab stop. A selection pins as one, or unpins if all are (`setPins`). `pinned*.spec.ts`.
- **The row shows the storage location's name** (its folder's, or a label). It
  and ⌘O open `VaultMenu`, a switcher; Settings manages. **Both A–Z (`vaultEntries`).** A
  Settings row's menu leaves out what cannot work. `vault-switcher.spec.ts`.
- **A file that is not a note** follows its folder's notes, type tagged right, a short menu; never renamed or dragged. The attachment store is the root's last row.
- **Settings is the foot's last row**. The wordmark, no control: per theme (`wordmarks.sh`).
- **Alignment**: `SPINE` and `TEXT_COL` in `layout.js`, shared with the popup; a note's title
  starts on its depth's glyph column; the wordmark on the spine, or past the lights.
- **A level steps less than a name's offset (`treeIndent`, further on the phone), so the
  folder's guide says whose a row is** (`GuidedGroup`): on its left, behind the rows.
  `Sidebar.test.jsx`.
- The active note is never bold; only structure and actions get a glyph.
- **A folder's icon and colour change its glyph alone** (`FolderGlyph`):
  `folderColours`, 3:1 on every ground. `FolderStylePicker` (a sheet on the phone) applies
  at once; the chosen tile is `BG.chosen`. `folder-styles.spec.ts`, `phone-folder-styles.spec.ts`.
- **A row stays lit while its menu or folder picker is open.**
- **Notes and folders are selected together** (`useMultiSelect`; ⌘-click; ⇧-click, from the
  last click, else the open note). Lit is counted, a folder and a note in it
  as two; an action takes `topLevel`. The open note, no pill. **Two or more share one menu**, by key too; one outside, its own. `sidebar-selection.spec.ts`.
- Row controls (note ···, folder New note + ···) are zero-width at rest and `span
  role="button" tabIndex={-1}` (axe: no nested button). A flipped menu clears its row
  (`rowMenuAnchor`).
- A note renames inline on double-click; a folder only from its menu, committing once. One `role="tree"`, the vault row a sibling (axe). Folders first, alphabetical.
- **The tree is one Tab stop** (roving: last focused row, else the open note).
  `visibleTreeRows` / `treeMove` (`treeNav.ts`) are the order and the arrows. Enter opens, F2 renames, ⌘⌫ deletes, Shift+F10 its
  menu, Escape back to the note; ⌃⌘S lands on the open
  row. Focus returns to the row after a rename, its neighbour after a delete.
  `tree-keyboard.spec.ts`.
- **Sort: Most recent is *modified*** (`recencyOf()`), never opened.
- **The divider is 1px; hovered or held, 2px centred**. `chrome-row.spec.ts`.
- **A tree drag means location; only a lit row is a destination** (`useSidebarDrag`; the
  popup too): a folder, or the location row (empty space under the rows lights it), only if the drop would move something. A rest opens a closed folder. A pin on a folder is its note; the location row takes none. `sidebar-drag.spec.ts`.

## Search is a palette, not a panel

- `SearchPalette.tsx` (Cmd+P, Search button, tag click): opens fresh; Escape closes at once.
  An excerpt only when the title doesn't explain the hit. Empty: **Recent**
  (`recentNotes.ts`).
- **A result is a note, a folder (own name) or a file (never the attachment
  store)**, in one order: `orderResults` (a note or file named as well as a folder stays
  first). `#` lists tags, nested (`nestTags`). A tag (exact set) or folder (subfolders in) is a
  chip; chips combine; Backspace returns the last as text.
  Nothing matched: a Create row (none under a tag chip).
- **Matching** (`search.ts`): every word or `"phrase"` in title or body, folded for case,
  accents, whitespace; **no fuzzy matching**. Enter acts on the query as typed
  (`flushSearch`). The sidebar never reads the query.
- Opening a hit tints its words (`searchHighlight.ts`: a CSS highlight, never the DOM).
  `search-palette.spec.ts`.

## A file in the note's place

- **A PDF, a picture, or a card for any other file stands where the note would** (`FileView`,
  `useFileView`); no note, even a draft, is open meanwhile. `file-view.spec.ts`.
- ⌘± stays the UI scale; zoom and page are per file. Its controls stand left of the ··· and the path ends before them (`chromePathRightInset`).
- **Link Page in Note** (⌥⌘L): the page's link at the left note's cursor, written as the picker's.

## Narrow desktop and the phone

- **No touch layout, no overlay sidebar**.
- **The phone is Home (the sidebar, full width) or the note, never both**; else the desktop's
  rules. A screen change moves a copy, timed apart (`switchScreen`). Back is Escape first. Controls are `TOUCH` tall; nothing waits for or keeps hover
  (`fromTouch`). The key bar sends menu commands; **a list item brings the list row**; in a field what can't act greys; **tap acts, hold explains** (no Markdown),
  a held slide following (`keyBar.ts`). A hold is felt once. **The top clears `STATUS_BAR_H`**.
- **Nothing is cut at any interface size**: Search is its word, at the last its glass; Reset
  never moves the stepper. `phone-interface-size.spec.ts`.
- **Home**: the N, Search, ··· (`HomeMenu`, Recently Deleted in it). No open row
  (`phone-press.spec.ts`), no foot but **New note, the one teal surface**; toasts clear it (`toastFoot`).
  **Cards: the last six edited, one swiped row** (`RecentCards.tsx`); Pinned under. **A held row lifts** (`useRowHold`): let go, its menu; moved, it drags over the finger; `Move to …` is the root. `phone-home-drag.spec.ts`. **`PhoneSettings`: locations, ticked at the press; paths in details**.
  **The launch screen stays till a screen is drawn** (`startShown.test.ts`).
- **The sidebar yields before the note** (`sidebarWidthFor()`, `EDITOR_FLOOR_W`). **A line is at
  most `rhythm.measure` ems**; margins go first, then gutters.
