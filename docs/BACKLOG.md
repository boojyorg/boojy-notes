# Boojy Notes — Backlog

Direction, what is left to do and what is known to be broken. Shipped work goes in
`CHANGELOG.md`, never here. The philosophy: daily-drive Boojy Notes, and let observed friction
decide what deserves to exist next. Nothing is added because it sounds
plausible.

**Stages.** Early access ran from v0.7.0 to v0.14.0. **Beta (now, since v0.15.0 on
2026-10-07)** is the desktop app complete enough for Tyr's and a few friends' daily use; its
release requirements (daily use reliable, the Windows smoke test, a tag that publishes itself)
were met. **Public Beta (next)** is when anyone can install it: desktop on macOS, Windows
(signed) and Linux, Android through Google Play, and a demo on boojy.org/notes. **1.0** adds
the iOS app, a web app that keeps notes, and a second sync route besides Dropbox.

**The bar for Public Beta, and again for 1.0 on its platforms: fully usable without depending
on future features.** Versions stay 0.x until 1.0. Problems bad enough to fix before anything
else sit in Fix now.

The tiers, kept apart. **Requirements** are what a stage waits for. **Candidates** are
optional; each is judged on its own and may be declined. **Future** is everything after 1.0,
recorded so a preference and its open question are not lost. Last reviewed: 2027-01-01 (what
is wanted before 1.0 was revised on 2026-11-13, Tyr's polish priorities of 2026-12-20 added on
2026-12-25); the 1.0 scope pass was 2026-10-24 (a
read-only audit of v0.18.0, an independent review and a Codex review). Items marked
*review §n* come from the whole-app review of 2026-09-07.

## Direction

Boojy Notes sits between Apple Notes, Obsidian and Notion: approachable writing, ordinary
Markdown files, lightweight organisation and easy movement between apps. All three audiences
inform the defaults; Notion's editing convenience is the reference and its clutter the thing to
avoid. Bring existing notes in, create and edit without ceremony, find them again, keep the
files. Migration quality, editing comfort and access across devices are expected to matter
more than any feature nobody else has. That is a product hypothesis, not validated demand.

- **Through v0.27, focus on daily use by Tyr and his mum.** Tyr already uses Dropbox on
  Mac and Pixel, including offline writing. The next test is whether Mum can rely on her
  Windows laptop and Pixel without routine help. The Android app is still in testing.
  Public Beta remains the next stage. Defer wider rollout work until after this trial.
  Personal tools only. Collaboration is excluded. Weigh Boojy Cloud once the limits of
  third-party sync are known.
- **Sync is provider-neutral.** Dropbox is the first provider built and tested, not a
  permanent requirement: **local use on every supported platform works with no Dropbox and no
  account**. Two kinds of sync are kept apart: the app editing a folder another app syncs
  (Dropbox's or Google Drive's desktop app, iCloud, Syncthing, git), and the app connecting to a
  provider itself (the phone's engine, `src/sync/`). A folder that works on the desktop proves
  nothing about direct sync with that provider on a phone. **One sync mechanism per
  collection**: changing provider keeps the local notes and is an explicit, safe migration,
  never automatic. **Self-hosting means connecting to a server the user already runs** (such as
  Nextcloud), not a self-hostable Boojy Cloud backend.
- **Local-first; the cloud is opt-in.** Nothing leaves the machine unless you turn sync on,
  and a device that never signs in loses nothing. **Hosting must stay cheap to run**: a design
  that could cost $1,000 a month is the wrong design, so quotas, size caps and a budget alarm
  arrive with the first server code, not after.
- **When unsure, match Obsidian.** A syntax or behaviour question Obsidian has answered takes
  its answer, because vaults move between the two apps. The exception is anything that makes
  Boojy Notes another kind of app: it is a Markdown editor, not a drawing, recording or canvas
  app, and it has one way of showing a note.
- **Boojy Notes and every editing feature are free.** Local use never needs an account. The
  suite position on hosted storage lives in the suite root's `VISION.md` §7; nothing in this
  backlog assumes any particular Cloud outcome.
- **Obsidian compatibility and Notion-first import are complementary.** Existing Markdown
  folders, Obsidian vaults included, open as they are (the spec's support dimensions). Notion is
  the first migration priority for a whole collection, after 1.0; a Word document for a single
  file and Apple Notes follow.
- **Dependable everyday Markdown and interoperability come before more formatting features.**
  The read/render, edit/write and preservation contract lives in
  `docs/SPEC-markdown-source-of-truth.md`; broader syntax support need not expand the menus.
  **Everyday usability comes before obscure Markdown compatibility** (2026-12-20); the
  preservation promise is unchanged.
- **One visible note and one New Note workflow.** Opening a note replaces it; no tabs, no
  split view. Every entry point (the button, Cmd+N, a folder's menu, any later global shortcut
  or share action) runs the same creation; there is no separate quick-note type.
- A small interface can still carry power through search, context menus and shortcuts. The
  subtraction pass of 2026-09-05 (`CHANGELOG.md`, Removed) is the standard for what stays.
- **The feature filter is three questions.** Does it make everyday writing easier (the Apple
  Notes half)? Does it give more ownership of the files (the Obsidian half)? Does it make
  editing more fluid (the Notion half)? A feature that answers none of them does not belong,
  however plausible it sounds.

## Open decisions

Product calls for Tyr.

- **A spare empty row is two blank lines in the file.** One blank line between blocks is
  structure (the gap every Markdown reader needs), so Enter twice after a paragraph shows one
  empty row and writes two blank lines, as Obsidian needs it. Tyr is unsure it feels right
  (2026-09-24). The alternative, one blank line per spare row, would make a single blank mean
  either a gap or a row depending on context. Also open: whether the row's height (a line plus
  the paragraph gap) reads as a bigger hole than the Enter that made it.
- **Setext headings (`===` and hyphen underlines). Settle before Public Beta.** Recommended:
  recognise both, keeping their spelling; editing behaviour unresolved. Today `===` stays
  paragraph text, and `hello` / `---` (a heading to every other reader) shows as a paragraph and
  a rule, its first save writing the blank that makes it a divider everywhere (sanctioned in the
  spec). One `it.fails` in `tests/utils/markdownInterop.test.js`. An empty bullet tight under a
  paragraph (`hello` / `- `) is the same underline outside; its spelling is kept.
- **Which sync route besides Dropbox, for 1.0.** A supported route that works between desktop
  and mobile. Investigate Google Drive and WebDAV (Nextcloud) first and recommend one; building
  both is not committed. Judged on: permissions (Google Drive's full access needs
  restricted-scope verification; what narrower access allows is to check), safe writes (an
  atomic replace or a revision check), conflicts (how the provider reports a clash, and
  whether the engine's keep-both rule holds), offline behaviour, and the cost of maintaining
  it. The provider-neutral rules in Direction apply.

## Fix now

Problems Beta users can hit today. Each is small and comes before anything else.

None open.

## Beta priorities up to v0.27

The goal: Mum starts fresh on a Windows 11 laptop and a Pixel, with Tyr's help, in under 15
minutes. In this order (Tyr, 2026-12-31).

**1. Before v0.27 is released**

Feature scope is frozen. Fix release blockers and keep the Windows PC untouched until the
candidate is ready.

- [x] Real Dropbox on the Mac. An incoming edit appeared in the open note and typing continued
  at the caret. After the space fix, all five conflicts kept both versions, including four
  switches immediately after a space. All 11 files matched on both sides.
- [x] Real Dropbox on a Pixel 8a using disposable accounts. Removing 16 of 18 notes from the
  phone, online and offline, prompted before deleting in Dropbox. Both restores matched the
  originals. Local edits survived revoked access and a full Dropbox, then synced after
  signing back in or freeing space and pressing Try again. Email verification appeared without
  another sign-in. The wrong account was refused and stayed empty. All 20 files matched after
  reconnecting the original account.
- [x] Pixel at 200% interface size. The long sync warning scrolled, left the formatting bar
  usable above the keyboard and could be dismissed. TalkBack reached Home, a note and its
  editable text after restart. See Accessibility for the initial focus issue.
- [x] Unpublished installers built from the release branch, with nothing published. Testing on
  the PC found two rename bugs (a renamed note taken for a deleted one; a stale large name) and
  the phone showing Locations while it waited for Dropbox. All three are fixed (#629, #630).
- [x] Tyr's Windows 11 PC and the Pixel, with disposable notes. Creating, editing, renaming,
  moving, deleting and restoring reached the other device. Different edits made with the PC
  offline kept both versions. A line typed just before Alt+F4 was saved whole and synced. Notes
  and the Dropbox connection survived installing a newer build over the last.
- [x] On the same PC: 150% scaling and keyboard-only use. Narrator had a light check only. High
  Contrast is readable, with the gaps listed under Accessibility.
- [x] Fresh install and setup on Tyr's Windows 11 PC with the Pixel took about 8 minutes
  against a 15-minute target. No Windows warning on this run. Tyr rated setup 6/10 because
  there were too many screens and the steps were a little confusing.
- [x] Rehearsed the v0.26 → v0.27 upgrade on Mac with signed builds and an isolated profile.
  All three Markdown files, including two in a subfolder, stayed byte-identical. Dark mode and
  110% interface size carried over, setup stayed closed and a new edit survived restart.
  The Windows installer upgrade still needs checking with the published download below.
- [ ] boojy.org's privacy page covers Dropbox on a computer. Written; it goes live just before
  the release.

Seen once and not explained: a note renamed on the Pixel was reported on the PC as "deleted
outside Boojy Notes". Three renames in a row with the fixed builds did not repeat it.

Not checked by hand, automated tests only: Settings, Locations and setup on Linux.

**2. Release v0.27**

- [ ] Date the changelog on release day, merge the green release PR and tag the green merge
  commit. Verify the published Windows download and update from the previous release.

**3. A week of Tyr's own use, on the Mac and the Pixel**

- [ ] Use the released version daily and fix what gets in the way before Mum starts.
- [ ] Early in the week, check that Mum's account can install the app from Google Play.
- [ ] Check Smart App Control on Mum's laptop (Windows Security → App & browser control). It
  blocked the unsigned installer on Tyr's PC, with no way past it. If it is on, signing or the
  Microsoft Store comes before the trial; if it is off, signing can wait until after.

**4. Mum's trial**

- [ ] Watch where Mum hesitates or needs help during setup. Use that to decide which screens
  to combine or remove in v0.28 or later in Beta. Keep the folder and account clear before sync.
- [ ] Install and update on Mum's laptop and Pixel. Use a separate test folder in her own
  Dropbox account, and connect Boojy Notes to it on both, in whichever order.
- [ ] Create, edit, rename, move and delete disposable notes from each device. Check the
  other device after each change, then restart both and check again.
- [ ] Go offline on both devices, make different edits to the same note and reconnect.
  Verify both versions survive and Mum can tell when sync is pending, finished or needs
  attention. Check that she can still write while Dropbox is disconnected.
- [ ] Restore a note from an independent backup. Have Mum recover a deleted note herself.
- [ ] Spend two weeks using both setups daily, with disposable notes on Mum's devices.
  Prioritise lost edits, confusing steps, recurring requests for help and sync delays
  that interrupt either person's writing. Defer unrelated features.
- [ ] Move Mum to real notes only once the checks above pass and the trial shows no unexplained
  loss or overwrites. The goal is for her to switch devices and keep writing without routine
  help.

## Public Beta: requirements

What Public Beta waits for, by area (decided 2026-10-24 unless marked open). Each is proved by
the test its rule names when it is built.

**Files and safety**

- **A moved vault keeps its history.** The note index and version history are keyed by a hash
  of the folder's path (`vaultKey`, `electron/vaultFs.ts`), so any move, the one into
  Dropbox that sync setup asks for included, detaches history, Recently Deleted, Recents and
  PDF positions (moving it back restores them).
- **Recovery is demonstrated**: export and a tested restore on every platform; full storage,
  revoked folder access and a disconnected Dropbox stated and tested, local notes usable
  throughout. The crash screen promises a backup whose write can fail silently and that
  nothing reads back (`ErrorBoundary.jsx`): fix the path and the wording.

**Compatibility**

- **Link titles leave the address; indented code and the other divider forms draw as they
  mean**, each keeping its spelling (Markdown compatibility, below).
- **The Obsidian extensions, explicitly.** Drawn and edited: wikilinks and aliases,
  `[[Note#Heading]]` and `#^block-id` (drawn quietly), note embeds (drawn read-only, a heading's section or a block), embeds with a size (`#page=`: a file card that opens that page), callouts,
  `==highlight==`, `#tags`, frontmatter (as properties), maths, Mermaid, `%%comments%%` within a
  block (muted, literal), footnotes (numbered as Obsidian's Reading view numbers them, the file
  never renumbered).
  **Preserved only**, byte for byte and shown as text: comments across blocks, task states
  beyond `[ ]`/`[x]`,
  HTML, reference-style links, plugin syntax. The spec takes this list when the work lands.

**Connected notes** (one link index)

- **An outside rename is reported.** Links follow a rename or move made in the app (the spec's
  carve-out); one made outside it, on the phone or while closed leaves them, and should say how
  many links now name nothing. Links in frontmatter properties do not follow yet.
- **A quiet backlinks section** at the foot of the note.

**Organisation**

- **Conflicting pin orders.** When an offline Mac and phone both change pins, Dropbox
  can create a conflicted copy that the app ignores. Account for both changes.

**Phone (Android)**

- **The first Dropbox connect, tested on a phone that already has notes.**
- **Changing folders**: let someone choose a different folder for a location or switch to
  another location from the "can't reach your notes folder" screen.
- **Export and import**, **adding pictures** (off, `addsFiles` in `platform.js`), the Dropbox
  token in Android's Keystore (a plain file today), a deliberate backup setting (settings yes,
  token never).
- **Google Play, without the Mac**: build the signed AAB in CI and complete the data-safety form.

**Desktop**

- **Windows signed** through the SignPath Foundation (free for open source; names SignPath as
  publisher; a policy page; each release approved by hand). SmartScreen still warns until
  reputation builds, but Smart App Control blocks unsigned apps that have none. Try the first
  signed update over an unsigned install in the VM. Planned, not blocking: a Microsoft Store MSIX
  (a second build target; Microsoft re-signs MSIX, not our EXE; the Store updates it).
- **Export and print to PDF** from the main window with a print layout (no chrome, page breaks
  that never split a table row or a picture, maths and diagrams drawn); no second window.

**Help, quality, web and stores**

- A shortcuts sheet, **Help → Report a Problem** (an email to
  tyr@boojy.org with version and OS, shown before sending; no telemetry); help pages on sync
  and history not being a backup, and moving from Notion by hand.
- The Known issues a finished Public Beta cannot live with: New note writing its file at
  once on the desktop; Replace skipping cells, callouts and code, and Find's double count; the
  symlink check.
- A 10,000-note vault on the desktop; a first phone sync with large attachments; VoiceOver and
  TalkBack over the editor.
- **The editor in Safari's engine**, since the demo meets Safari visitors: a Playwright WebKit
  project (a signal, not Safari) and a check on a real iPad.
- **The demo inside boojy.org/notes**: the real editor and a sample note, saving nothing; the
  download keeps notes. `boojy-notes-web.pages.dev` says it is a test build.
- The privacy page names Dropbox; Dropbox production approval (500 users in development; the
  50th starts a two-week deadline).

**Build order**: the boundaries (platforms, storage, recovery); Fix now; pin conflicts;
Android storage and a moved vault's identity; one resolution for attachments and links;
renames, heading jumps, backlinks; PDF export; device, access and
performance acceptance. Signing and stores alongside. **Start early**, since they wait on
others: SignPath; the Microsoft Store account; Play's closed test (12 testers opted in for 14
days in a row before production can be applied for); the Dropbox application.

## 1.0: requirements

Public Beta, plus:

- **The iOS app** on the same editor (Capacitor), through TestFlight and the App Store; its
  folder shown in the Files app. It needs an iPhone or iPad in daily use, and Tyr's iPad is
  not one, so it waits on that.
- **The web app at notes.boojy.org** that keeps notes: real `.md` files in the browser's
  private file system (OPFS) through the phone's `FileOps` shape, persistent storage asked for
  and its state said plainly, export and import, the app loading offline with updates that
  never reload mid-typing, attachments, one writer across tabs, a full quota handled, notes in
  today's `localStorage` carried over. Folder access in Chromium desktop is an extra. Chrome,
  Edge and Safari supported; Firefox best effort. **Wanted sooner** (Tyr, 2026-12-20): first,
  opening a browser and writing at once; later, reaching synced notes from anywhere. Where it
  falls in the order is not decided.
- **A second supported sync route**, desktop to mobile (Open decisions). Sync on the web is
  separately scoped (Future), not part of 1.0.

**Wanted before 1.0** (Tyr, 2026-11-13; the test for each was "would I use it?"):

- **A second window, writeable.** A note open beside another, both edited, wanted for daily
  use. Still one note per window, never tabs. Two windows on different notes each save their
  own and hear of the other's renames, moves and new notes; the same note in both is where
  edits collide, so the question to settle first is whether a note is editable in one window
  at a time (read-only in the other, or moved to it). Needs its own plan: note state has one
  owner today, in one window.
- **Word export**, after PDF: the `docx` library handles headings, lists, tables and pictures,
  but "looks right in Word" is a long tail, so it is judged against a real document. Not
  wanted: export as a web page.
- **Quick capture and a `boojy-notes://` link.** Wanted (Tyr, 2026-09-24): a global shortcut
  from anywhere on the Mac makes an ordinary new note, the same creation as Cmd+N (no inbox, no
  quick-note type). A `boojy-notes://new?title=…&text=…` scheme is the one door for it, a
  bookmarklet, the Shortcuts app and Raycast, and later a web clipper (Future). Initial focus,
  location and the moment an empty note becomes a file are undecided for every entry point. Not
  accepted: deriving the title from the first line.
- **Rename a tag everywhere**: as links follow a rename, a version of each note first and one
  notice with the count. Narrower than replacing across every note, which stays declined.
- **Language support**: the interface in at least a few languages. The text is pulled out of
  the components early, since every feature adds to it; which languages is undecided.
- **A migrated folder is checked, quietly.** The first time a storage location is opened the
  app looks for what will not show as intended (links naming nothing or several notes,
  attachments nothing uses, Markdown drawn as text) and says nothing unless it finds some; then
  one notice with the details. No screen of its own.

## Candidates

Optional. Each is considered on its own, judged by daily-drive friction, and may be declined;
none blocks a stage.

### Everyday polish (Tyr, 2026-12-20)

Until Mum's trial is over, pick from these only when daily use reveals a problem they solve;
Android sharing from Chrome, quick capture, widgets and background sync wait for it too.
Keep the app fast, understated and recognisable. Avoid redesigns and refactors. Keep
customisation minimal and leave out gamification. The order reflects Tyr's preferences.

- **A linked note previewed on hover.** Try three sizes live before choosing one.
- **Search that forgives a typo**, in note titles and folder names only. Exact matches stay
  first. Any later filter is a control on screen, never syntax to learn. Building it changes the
  UI rule's "no fuzzy matching".
- **Lower:** `/date`, `/today` and `/time`; templates made from ordinary notes; moving a
  selection to an existing note. Also lower, and described elsewhere in this file: a paste from
  a spreadsheet, import and export.

### Other candidates

- **Selecting several notes on the phone**: paused (2026-12-31); revisit after Mum's trial if
  daily use asks for it.
- **Combine edits made on two devices** (Tyr, 2026-12-30: after Mum's trial, if clashes are
  common). Edits in different places become one note; the same words changed twice stay two. It
  needs the text both sides last shared (sync keeps only its revision and hash) and both
  originals recoverable. The danger is a wrong merge nobody notices.
- **Callout contents as real blocks.** Lists, fences and nested callouts inside a callout show
  as text today, kept byte for byte. Not now (2026-11-06): no note in Tyr's vaults nests a
  callout. Taken up when a real note wants one, with a one-day trial first: the preservation
  corpus byte for byte, no new note-state action, about five rules lines at most.
- **Tables that work better.** Wanted (Tyr, 2026-09-24): 101 of the 213 notes in his vault hold
  one. Grips, alignment, Duplicate and Clear contents shipped (`CHANGELOG.md`). Left, in the
  order daily use asks for them: a paste from a spreadsheet (tab-separated text) into a
  paragraph becoming a table, and dragging several rows at once (the keyboard path shipped
  2026-09-25). No colour, by decision: Markdown cannot hold it.
- **Whole-block deletion for code, callout and file blocks.** The arrows enter code and
  callouts; Backspace and Delete still step over them (Backspace merges text, so it lands only
  where text can go), and a file block is stepped over by both. That half is left to judge.
- **"Edited today at 11:37"** beside the ··· menu's word count, exact time on demand,
  following the sort's recency rule (rename and move count; opening never does).
- **Lecture files in the app, the rest.** PDFs and pictures open in the note's place
  (`CHANGELOG.md`). Left: `![[Slides.pdf#page=12]]` embedding a page in a note, audio and video
  playing inline (`![[clip.mp4]]`) or in the note's place (they get the card for now), the
  Mac's Quick Look for slides, searching PDF text (⌘F in a PDF), dragging a thumbnail into a
  note as a page link, Rename and Move to… for a viewed file (with backlinks, so its links
  follow), and the open file surviving a relaunch. Not planned: annotating PDFs, reading text
  from pictures.
- **The Markdown view's residue.** No Find in it yet (⌘F does nothing while it is on); list
  continuation and auto-pairing only if typing there proves common; a Tidy for the table under
  the caret if hand-aligning pipes becomes a chore. Decided, to revisit after use: no slash
  menu in it (`/` is typed there constantly) and no alignment as you type (it moves text under
  the caret).
- **Version History, later** (development paused 2026-12-20; what exists stays): comparing two
  versions, additions and removals marked, which would also serve a conflicted copy; a Settings
  switch for all notes; history through Boojy Cloud.
  Neither sync nor history replaces an independent backup.
- **Searchable `/link`.** Consider an entry point to the existing inline-link controls, not a
  new block type. Discoverability and interaction need live judgement; adding it may be declined.
- **Other files in the tree, the rest**: Rename and Move to… on the row (links follow a note's
  rename; a file's would need the same), and a drag into a note that writes a link. A Finder
  change reaches the tree on window focus; watching them only if that proves slow.

- **Custom shortcuts**, once the defaults are good (2026-09-30).
- **Find in note, as good as a code editor's.** Cmd+F finds and replaces (it opens as it was
  last left; Edit → Find ▸ since the menu bar); Tyr asked for it without knowing it was there
  (2026-09-24). Add match-case and whole-word toggles, and draw it in the app's grammar (Lucide
  glyphs, not the three hand-drawn SVGs and the `▶`/`▼` text). Its double count and Replace's
  reach are under Known issues.
- **The vault in your own sync and version control, verified.** It works by design, since the
  notes are a folder; the work is proving it and writing the help page. Run a real vault in
  iCloud Drive (files evicted to placeholders), Dropbox and Google Drive (their conflicted
  copies), and git (a checkout's burst of watcher events). Cheap, and useful before Boojy Cloud
  exists.
- **The public face, current.** The README's screenshots and feature list, the GitHub repo's
  description, topics and social preview, and boojy.org/notes (in `boojy-web`) describe the app
  as it is. boojy.org/notes may show a short Now / Public Beta / 1.0 table (three plain lists,
  no dates), updated in each release's docs pass. Short, friendly help pages; the aim is that
  nobody needs them.
- **Phone sync speed, the rest** (paused 2026-12-21, to be judged by daily use). On a Pixel 8a
  on Wi-Fi with 34 notes, a change waiting in Dropbox shows about 3 seconds after opening the
  app and Home is usable at about 1.3. What is left, none of it started:
  - **Removing many files is slow**: about 2 seconds a file, so a folder deleted on the
    desktop takes minutes to leave the phone. Cause not traced.
  - **Sync in the background**, so the phone is already up to date when opened (Android's
    WorkManager; what Dropbox and the battery allow is to investigate). The largest gain left.
  - **Starting sooner**: nothing of sync runs during the first second or so, while the app's
    shell loads.
  - **Keeping the Dropbox access token between starts** saves about 0.4 seconds, only within
    four hours of the last open. Acceptable only with its storage, expiry, account,
    disconnection and retry all handled.
  - Smaller: a second short pass follows every pass that downloaded something (cause not
    traced); coming back to the app re-reads every note.
  - **Decided: tokens stay in the Authorization header, never in a URL** (it would save a
    quarter of a second, the browser's permission request before each first call). Whether
    Capacitor's native networking avoids that request is open.

## Known issues

- [ ] **The editor renders once on every keystroke** (measured 2026-11-16): 36 keys, 36
  renders of `EditorArea`, though its memo comparator skips each one. The cause is inside the
  component and not yet found; ruled out: the comparator, the theme, layout, settings and
  editor contexts, the find bar and maths state. A cost in long notes, never a wrong paint.
- [ ] **Inline maths is not drawn on the first open of a note iCloud had offloaded** (found
  2026-11-07): `drawInlineMath` watches the editor element, which is a new one once the note
  downloads (or a past version closes) with the note unchanged; switching away and back draws
  it. Footnote numbering had the same fault and now watches the scroller (#495); the same fix
  applies.
- [ ] **Pasting whole blocks back into their note duplicates a footnote label or `^id`**
  (2026-11-08 review): ⌘C/⌘V of a footnote or a paragraph ending `^id` leaves two of each, and
  links reach the later one. Duplicate no longer does (`withoutOwnIds`); the paste of whole
  blocks (`materialise`) needs the same rule, and a choice for a label the note already uses.
- [ ] **Linking words selected across a line break does nothing** (found 2026-11-16): with a
  selection that runs over a soft break in one paragraph, ⌘K and a chosen note write no link,
  for any note. Seen in the Electron harness, not yet traced.
- [ ] **"Deleted outside Boojy Notes" stays after the note is restored** from Recently Deleted
  (found 2026-12-31), its Restore button included. A notice should end when it stops being true.
- [ ] **The welcome is skipped when an old notes folder exists without settings** (found
  2026-12-31): a reinstall that finds `Documents/Boojy/Notes` opens it at once. Show the welcome
  then, offering that folder (`settleSetupState`).
- [ ] **A refused folder on the phone is not explained** (found 2026-12-31): "Another storage
  location keeps its notes in that folder" also covers a folder inside a location. Suggested:
  "That folder is inside Phone, which already keeps its notes there. Choose a folder outside it."
- [ ] **Read actions inside an embed do nothing** (2026-11-08 review): Copy image, Show in
  Finder and a file card's Open are wired to no-ops in `ReadOnlyBlocks`. Pass the real handlers
  through `EmbedBlock` (nested embeds too), or hide them.

### From the November 2026 review, queued

Found by the whole-repo review of 2026-11-08 and not fixed since (judged by which files
changed, not each re-run).

- [ ] **Save point, Restore and Version History report success** when the pending edits could
  not be written first.
- [ ] **A phone note whose file ends `.MD`** is renamed `Name.MD.md` at its first save.

### From the September 2026 review

Still reproduce on master, in the review's order. Those named in Public Beta's requirements
block it; the rest do not.

- [ ] **New note writes `New note.md` at once, on the desktop** (the phone's is a draft since
  v0.23.0) — `createNote` makes a real note, so the sidebar's
  New note and Cmd+N reach disk within a second even if nothing is typed; only the empty-state
  draft waits for content (`useNoteCrud.js`). Cmd+N reuses an active draft where the button
  creates a real note: the one inconsistency in the New Note workflow, to be resolved with the
  focus and empty-file questions above. Prior art: at v0.2.0 an empty note reached disk only
  when something was typed.
- [ ] **Find counts a code block's matches twice** (the textarea and its highlight overlay,
  `FindBar.jsx`), and Replace leaves a match inside a table cell, a callout or a code block
  alone, since those blocks own their fields; replacing inside them is a decision to make once
  it has been felt.
- [ ] **Edits across a block boundary that the app refuses rather than makes** (the block-root
  rule in the editor rule): a selection reaching from a text block into a table, callout
  or code block, then Backspace or typing, changes nothing (deleting the run is not attempted);
  a text drag across blocks copies rather than moves; Cmd+B across blocks toggles each block on
  its own; an IME composition begun over a selection spanning blocks cannot be intercepted
  (`insertCompositionText` is not cancelable). None loses data; each is a decision to make
  once it has been felt.
- [ ] **The empty state is short of ink** (review §5): its line at half muted is 1.95:1; full
  `TEXT.muted` would still be quiet. Not re-verified. (The focus ring is `ACCENT.text` since
  the accessibility pass.)
- [ ] **⌘N then ··· → Rename at once leaves focus on the ··· button**, so the name typed goes
  nowhere; with the caret in the body first, Rename works on a draft as on a note (checked
  2026-09-24; the first half again 2026-11-16). Duplicate and Delete on an empty draft do
  nothing visible and write nothing.
- **Taste calls, judge live:** `\# bar` shown after a reopen (the soft-break escape of
  2026-09-09); opening `/` after a space mid-line as well as at the start of an empty block
  (Craft's compromise; review §7.6). Multi-line paste into a code block should be native since
  2026-09-08 (review §1.10); confirm once.
- **Judge live, not by reasoning:** Shift+Enter twice (`a\n\n` inside one block) reads back as
  `a` plus two empty rows: bytes identical, structure differs. Decide whether that matters only
  after it has been felt.

- **Cmd+B at a bare caret** (press, type, press, as Apple Notes and Notion do). Bold and italic
  work through Chromium's own typing style, a space at either edge kept outside (v0.16.0);
  strikethrough, highlight and code do nothing (their toggles return early on a collapsed
  selection, `useInlineFormatting`). Making them real means owning the typing style for those
  three.
- **Nested typed formatting** (`*x*` typed inside existing bold) is left literal until the next
  repaint, by the trigger's own guard; the renderer decides it then. Judge live.

### Markdown compatibility

Re-verified on 2026-10-24 (v0.18.0) with converter probes, and Code, Dividers and Embeds again
on 2026-11-16; the first four are Public Beta requirements (reference-style links aside,
which stay preserved only). Missing support is distinct from a correctness defect; each keeps
the file's bytes on load and save. **Two-way use with Obsidian is not yet a general guarantee**: the
bytes the app understands are safe and the rest is preserved, but a rename made outside the app
leaves dangling references (Public Beta).

- **Links.** A link title joins the address (`[a](b "t")` → `href="b "t""`); reference-style
  links show as text.
- **Code.** Indented code is a paragraph.
- **Dividers.** Only `---` is one: `***`, `___` and `-----` are text, and `* * *` reads as a
  bullet holding an empty emphasis.
- **Delimiters interleaved** (`**a==b**c==`, an escaped one beside live ones) pair differently
  than written; `tests/utils/knownRewrites.js` holds them, an entry deleted with each fix.
- **Embeds.** `![[x.png|alt|300]]` and an embed mid-line show as `!` and a link.
- **`=====`** (a setext underline) draws as a highlight.

### Found by the Windows and macOS CI (2026-10-05)

- **Spelling on Windows, the rest** (Chromium's line since 2026-10-05): it appears only once
  the note has focus, a moment after; a word taken out of the dictionary (Undo) is kept on
  Windows' exclusion list and reads as misspelled again only after its paragraph is edited.
- [ ] **Escape left a code block's right-click menu open on the macOS runner**
  (`editor-menus.spec.ts`, `fixme` there). A menu takes focus a frame after it opens
  (`useFocusTrap`), and a window that paints no frames (hidden, or covered on the runner)
  never gets there, so Escape went to the code block. Not seen by a person; reproduced on a
  hidden local window. Fix the runner's window, or focus without waiting for a frame.

- [ ] **The app once failed to quit on the Linux runner** (`app-menu.spec.ts`, "File →
  Duplicate, and Edit → Find…", master 858f118, 2026-10-06): `app.quit()` after File →
  Duplicate and the find bar did not close the app within 30 s, though the quit handshake caps
  the flush at 2 s; the retry passed. Once in about sixty runs; again on the macOS runner in
  `first-run.spec.ts` ("Escape, × and a click outside…", 2026-10-21; "an existing user who
  never chose a folder…", 2026-11-13). If it recurs, trace which quit step waits
  (`BOOJY_TRACE`).
- [ ] **Typing through an outside rename still splits the note about once in 160 Windows runs**
  (`repaint-spaces.spec.ts`, "typing through an outside rename loses no space", repeated in
  draft #432). #433 fixed the two traced races (a save
  beating the watcher to the rename; a save in flight carrying the old name). The third: a save
  half a second after the rename still wrote the old name without following the file; trace
  with #432's existence and inode lines to see whether the file looked present or the inode
  search missed.

### Data safety / reliability

**First-edit mutations.** The first edit of an affected note can rewrite third-party content.
The preservation suite's `KNOWN_FAILURES` is empty since 2026-10-05; what remains is in Fix
now and `tests/utils/knownRewrites.js`.

**Lost edits and filesystem.**

- [ ] **A folder renamed, and a note in it edited, before the next sync** (from the code,
  2026-12-31): #629 tells sync of a note's rename, not a folder's, so the edited note may still
  look deleted and bring up the question about missing notes.
- [ ] **Concurrent flushes are not serialised** — blur, quit and the write-debounce timer can
  each run `flush` at once (`useFileSystem.js`, `useQuitFlush.js`); a flush cancels the pending
  timer, so the residue is a redundant write when two overlap and a theoretical mid-write kill
  if the quit handshake completes while a blur write is in flight (the atomic rename keeps the
  last complete file).
- [ ] **A crashed renderer burns the quit handshake's 2 s cap** — the flush listener now removes
  itself and a destroyed window is checked, so nothing accumulates on rapid Cmd+W then Cmd+Q;
  what is left is that a renderer that has already died still holds the quit for the cap.
- [ ] **A symlinked folder inside the vault** (review §2.9): unchecked since the one recursive
  watch (`treeWatcher.ts`) replaced chokidar. Check whether its notes are listed and watched
  (Public Beta).

### Accessibility

axe runs over five surfaces in both themes (`e2e/accessibility.spec.ts`) and the palette's contrast
is a unit test (`themeContrast.test.js`); both fixed in the pass of 2026-09-25. Known gaps:

- [ ] **Windows High Contrast loses some marks** (found 2026-12-31): the open note is not lit in
  the sidebar, since the system removes the background that marks it; the wordmark and the
  window buttons keep the Light theme's colours. Text stays readable. Do the open note first.
- [ ] **TalkBack when enabled with Boojy Notes already open.** On the Pixel 8a, returning
  from TalkBack setup left Home without accessibility focus. Swipes made sounds but speech
  was intermittent. Restarting the app restored focus. Recheck with the tutorial dismissed
  and one-finger swipes before attributing this to the app.
- [ ] **The callout's type button is not a Tab stop** (a `div role="button"` inside the block);
  it is named and announces its list since 2026-09-25. With the Tab pass.
- [ ] **The crash screen loses its theme**: `GlobalStyles` renders inside the boundary.
- **Not every popover is `Menu` yet**: the suggestion menus, the link picker, the path tree
  and the version and deleted lists keep their own dismissal, and the callout picker
  positions itself by hand. They behave the same to the eye, so they wait for a reason.

### Technical debt

- **A change of record joins the quit/blur net** (`applyCommit` adds every changed note to
  `unflushedNotes`, `adoptNoteData` included). The two outside-news sites (a rename found
  outside, an offloaded mark) take it back out; guarding the add on `recordHistory` would close
  it at the seam, but every `adoptNoteData` caller needs checking first (2026-11-08 review).
- **An untested seam worth a case**: a pending title at quit. No layer covers it today.
- **No Content-Security-Policy on the renderer** (review §6). The escaping is sound (every
  path-taking IPC handler goes through the vault guard, `will-navigate` and the window-open
  handler deny everything, `open-external` is `http(s)`-only), but it is a hand-rolled regex
  pipeline across three files and three `dangerouslySetInnerHTML` sites; one `<meta>` CSP is the
  control that makes a future slip inert. It touches HMR, inline styles and `boojy-att:`, so it
  is a job on its own. `javascript:` hrefs survive into the DOM and only the main process
  filters them: inert on desktop, and the web build's `window.open` fallback is not product.
- **The hook-dependency warnings are most of the lint gate's noise** (207
  `useExhaustiveDependencies` and about 46 small ones, 2026-10-05). Most name a ref's `.current`
  or a function from the frozen `EditorContext` (AGENTS.md gotcha 3), so adding them blindly
  would change behaviour. One audit: teach the rule the stable hooks, suppress each deliberate
  site with its reason, fix the real ones. `noAssignInExpressions` and `noNonNullAssertion` are
  off by decision. Actions are pinned by tag, not SHA. No unit suite of
  their own for `SidebarContext` or `folderOps`; the Electron suite covers those journeys.
- **Chrome ink, one pass if it is seen** (review §5): fourteen popovers carry hardcoded black
  shadows at 0.4–0.5 where `theme.modalShadow` is 0.12/0.08 in Light; the code block's
  context-menu hover is white at 6% over a white surface, invisible in Light; the find
  highlight colours are hardcoded amber in `main.jsx`; `CalloutBlock` imports eleven icons
  straight from `lucide-react` at 15 and 17px, stroke 1.8, off both tiers;
  four mono stacks, no `tabular-nums` where counts change width.
- **Updater behaviour** — `autoDownload` is on and every launch checks. A failed check reaches
  Settings' Updates menu ("Couldn’t check for updates. Try again later."; the updater's `error`
  event in `settingsManager.js`, `UpdatesMenu.tsx`) and nowhere else; the promise's own
  `catch(() => {})` is harmless.
- **Editor hook copies, for a quiet window with the Electron suite green**: the "text before and
  after the caret" split helper exists six times and the block-update boilerplate about
  eighteen times across the editor hooks (~150 lines on hot paths). Mechanical, but not during
  Beta bug-fixing.
- **Two dependencies to try removing locally first**: `vite-plugin-electron-renderer`, whose job
  is Node shimming in a `nodeIntegration` renderer this app does not have, and the `accentColor`
  prop threaded through 16 files when it is always `theme.ACCENT.primary` (worth it only if a
  second accent ever appears).
- **Small residue, tidy when touching the file**: `z-index: 999`/`9999` literals in
  `GlobalStyles.jsx` beside the `Z` scale; the `index.html` viewport meta is PWA residue; the
  UI rule's known colour leaks (plain black alphas, per-theme callout and syntax colours),
  Dark's first-paint flash, and the
  consume-once `textOnlyEdit` flags in `useHistory`, which have no margin against a second
  reader (a spurious recompute costs a repaint, never a keystroke).

## Future, after 1.0

Recorded so a preference survives; nothing here is scheduled, and nothing here is an
instruction to start. Each line carries the direction taken and what is still open. The dated
research behind these (checked 2026-09-06, with links and cost tables) is the archived
discussion record in `docs/private/archive/` (gitignored; on Tyr's machine only).

### Migration and portability

- **Notion import**, the first migration priority. Notion exports Markdown and CSV in a ZIP.
  Proposed flow: pick the ZIP, preview, choose a destination, review a report counting notes
  and attachments and listing what was skipped or simplified. Must handle page hierarchy,
  duplicate titles, the 32-character ids in names, attachments (percent-encoded, page-relative)
  and internal links; databases need an explicit policy (simple tables, or folders of notes
  with an index, keeping the CSV). Sources stay untouched. No live databases, relations or
  Notion layouts, ever. Builds on Public Beta's attachment and `.md` link resolution. Next
  step: gather real exports now and prove the conversion as a script over them before any UI.
- **Word import**: a `.docx` arrives as a note that looks right. A converter to semantic HTML
  (mammoth is the candidate) feeding the rich paste reader (`utils/richPaste.ts`), pictures
  saved into `attachments/` (the reader drops `IMG`). Entry point unchosen. PowerPoint is not
  imported.
- **Apple Notes.** Wanted (2026-09-30), sized after Word and Notion: with no bulk export, an
  importer reads Apple's own database. The Mac exports Markdown per note (File → Export as → Markdown); dropped
  into the vault, that works today, and bulk export is the gap. A later Mac importer could
  follow the route Obsidian's Importer proves (images, scans, PDFs, note links; locked notes
  unlocked first): evidence of feasibility, not a decision to reuse it. Good formatted paste
  helps with a few notes. Attachments, dates and formatting need tested policies.
- **A web clipper**, "save to Boojy Notes" from a page, through the `boojy-notes://` link
  (Candidates). Meanwhile Obsidian's clipper can save into the same vault. What it keeps is undecided: the link and the selected text, or the whole
  article as Markdown with its pictures.
- **Copy as Markdown and as formatted text.** Selection behaviour shipped on 2026-09-16: a
  whole-block copy carries the blocks' Markdown as plain text and their structure as block
  HTML, an ordinary selection its visible text and inline formatting (editor rule, "Paste keeps
  the block you are in"); Copy Note (the whole file) shipped in v0.10.0. Still open: attachments
  (an image or file copies as its `![[…]]` reference, never the file), and whether a "Copy as"
  control earns a place at all.

### Editor and organisation

- **Footnotes, later**: numbering inline `^[…]` footnotes (a source panel, as inline maths); Insert footnote in a table cell or a callout's body (offered only in
  text blocks for now); a shortcut for it (⌥⌘F is AltGr+F on some Windows layouts); Move
  footnotes to bottom on the phone, where no menu offers it yet.
- **Someday (Tyr, 2026-09-30), each as Obsidian does it:** unlinked mentions
  under the backlinks; emoji by `:name:`; smart quotes and arrows (never in code); the Mac Share
  menu, through the `boojy-notes://` link.
- **Not before 1.0** (Tyr, 2026-11-13: not used, so not built yet): citations from a `.bib`
  file; a view of every unticked to-do; scheduled backups of the whole folder; restoring a
  folder to a date; mentions of a note's name that are not links; editing an embedded note in
  place; sync between devices with no cloud.
- **Block links, the rest** (`[[Note#^block]]` is followed, `![[Note#^id]]` drawn): the link
  picker offering a note's headings and blocks and writing an ID for one, as Obsidian's
  `[[Note#^` does; the same names offered while an embed's `![[…]]` is edited. A folder-path
  link to a missing note creates nothing.
- **Richer nested quotes and list contents.** Consider nested quote depth and Markdown elements
  inside quotes or list items. Basic list indentation is separate. Source preservation and
  editing across those structures need a design before broader support is selected.
- **Subscript and superscript**: not needed (2026-09-30). If ever, as Obsidian: `<sub>` and
  `<sup>` drawn, no syntax of our own.
- **Archive.** "Keep it, remove it from everyday browsing", with no expiry. A real Archive
  directory is preferred (visible to Finder and other editors, ordinary files) over status
  stored separately (stable paths, simple unarchive, invisible to other apps). Costs of the
  preferred route: moves affect links and attachments, and restoring to the original place
  needs remembered information. Open: search scope, hierarchy inside the archive, unarchive
  destination, links into archived notes. Opening an archived note never restores it. Normal,
  archived and deleted stay three distinct states; no archive or Trash surface is authorised
  by the preference alone.
- **Conflict handling.** Competing edits must be understandable and recoverable; keeping both
  versions is the fallback; automatic merging needs carefully defined limits. One person on two
  offline devices is enough to cause it.
- **Text colour and fonts**: not now; maybe later (2026-09-30), fonts at most three.
- **Private notes**: maybe near 1.0, maybe never (2026-09-30).

### Platforms, sync and accounts

- **Sync: Dropbox, the first provider** (decided 2026-10-15). The computer and the phone each
  sign in and sync with Boojy's engine (`src/sync`: local, Dropbox and the last-synced record
  compared; a clash keeps both, an edit beats a delete, the phone never
  deletes a folder), in either order, with or without
  Dropbox's own app (app-folder permission only). A folder Dropbox's app keeps
  (`Dropbox/Apps/Boojy Notes/<vault>/`) can be used as it is instead, and two syncs never share
  a folder. The computer syncs while the app is open. The phone in Tyr's daily use since
  2026-10-17; real Dropbox checked on Mac and Pixel (2026-12-31). A
  second provider is a 1.0 decision (Open decisions). Found live: Dropbox's Mac app can stop
  syncing while saying it is up to date, so Boojy may need to notice a synced vault gone quiet.
- **Sync on the web** (Dropbox or the second route through an https sign-in): separately
  scoped, not part of 1.0. The engine is browser-capable as written (plain `fetch`,
  `crypto.subtle`); what a device adds is a `SyncDevice` (`src/phone/phoneSync.ts` is Android's, `electron/sync/` the desktop's). Until the web app, the
  dev build's one `localStorage` blob (`useAppPersistence.js`) stays: it lets `pnpm dev:web`
  survive a reload.
- **The phone, the rest.** Mobile shell: Capacitor (#353), because the editor keeps the
  browser DOM. The layout is two screens, Home and the note, with a bar above the keyboard
  (`ui-chrome-and-theme.md`). Next, only once missed: a select mode (long-press → Select, then
  Move to… or Delete); `attachments` as a folder on Home; a long-press on a row selecting its
  text; Search's Recent (reported empty, unverified); Gboard's floating keyboard hiding the bar
  (the bar reads the window shrinking, `PhoneKeyBar.tsx`); PDFs and files in the note's place;
  version history. Test layout in a phone-sized Chromium and the keyboard on the real phone; an
  emulator's typed input skips the keyboard's composition. Tablets: no ink or sketching;
  handwriting comes from iPadOS Scribble (verify in the shell). The earlier mobile specs are
  archived in `docs/private/archive/` as reference, not plan.
- **Accounts: email-only** when accounts are needed (codes or links; session length open).
  Local desktop use never requires one.
- **Encryption: none in Dropbox, end-to-end in Boojy Cloud** (2026-10-15). In Dropbox, notes
  stay readable Markdown with no toggle, and the app says plainly that Dropbox can read them.
  Boojy Cloud encrypts contents and file names from its first version (suite `VISION.md` §7);
  local-first softens its worst cost, since a lost key loses the cloud copy, not the notes on
  the desktop. **Private or encrypted notes in a local
  vault: not now** (2026-09-24). An encrypted file is no longer an ordinary file anyone can open,
  search cannot read it, and Obsidian cannot either; FileVault already covers a lost laptop.
  Revisit with Boojy Cloud.
- **A private Boojy Cloud experiment**, for Tyr alone (an idea, 2026-12-20; no commitment). If
  it is ever offered: free storage, no paid plans before the full release, never upselling or
  charging for editing.
- **Free hosting.** When a quota is reached: local writing continues, nothing is deleted, the
  app distinguishes saved locally from synced. Still needed: account management, abuse
  controls, history accounting, a sustainable hosting budget. The September 2026 research
  (archived) found object storage cheap enough that a small free tier is plausible on stated
  assumptions; measure a prototype before setting any limit. Running cost well under $1,000 a
  month is a hard requirement (Direction); attachments and history are what grow, so they are
  what the quota counts.
- **Share a read-only link** (Someday, 2026-09-30; publishing a note as a web page is the same
  feature). A friend opens one note in a browser, without editing. Needs Boojy Cloud, and the
  page lives only as long as the service.
- **Deletion in the cloud.** A recoverable deleted state that needs no desktop Trash, plus a
  record of deletions so offline devices cannot resurrect notes.

## Not doing

No AI features or agents; no calendar, Inbox, daily or weekly notes; no tabs or split view; no
separate quick-note workflow; no command palette (the menu bar and shortcuts are the keyboard
path); no fuzzy matching of note text in Search. The spec excludes layouts and blocks that cannot round-trip to
readable Markdown.

Also declined: **graph view, permanently**; Canvas, slides, reading mode, focus mode;
**collaboration** (it would make the cloud the default and multiply running costs; a read-only
link is the part that survives); databases, properties views, bases, saved searches and smart
folders (folders, tags and search are the whole model); an outline or heading picker (until
notes run long); a vim mode; a git interface (a vault kept in git keeps git); more block types
for now; folding headings, toggle blocks and columns (no Markdown form); sketching, audio
recording, transcription and scanning (a Markdown editor, not a drawing or recording app); date
groups in the list; merging notes; replacing across every note (one wrong pattern damages them
all); link preview cards (a YouTube card may return); text search in pictures; custom CSS and plugins; per-note icons; text or background colour inside notes (no portable Markdown); Collapse all folders.
