# Files, the watcher and persistence

## Delete follows the platform

- Electron sends notes to the OS Trash; **Recently Deleted is the recovery surface**: text
  and history kept 30 days, read-only; restored in place (folder remade, `-2` on a clash, same id). `recently-deleted.spec.ts`. A folder's directory goes
  once only OS cruft is left.
- **So does a note deleted outside**; the open one stays, read-only, Restore never over a newer
  file; pending edits go back. `outside-delete.spec.ts`.
- **The phone's bin**: one place through a crash; sync is told of a restore; a moment
  read once (`tidyBin`). `recentlyDeleted.test.ts`.
- **Phone notes in a picked folder**: saves journalled, the newest per path; a taken name
  fails; lost is `FolderLost`, never empty or app storage; chosen again, sync merges
  (`forgetSync`); outside changes found (`checkOutside`). **Kept hashes and text hold only at a
  stamp older than its listing** (`settled`); kept starts look thoroughly.
  `phoneVaultFolder.test.ts`. **App storage moves to an empty one at a start**, copied
  first. `moveToFolder.test.ts`.
- **Phone storage locations**: the first in place, others in `locations/`, opened by
  restart, read ahead (`readAhead`); no shared folder. `locations.test.ts`.
- **Phone sync is optional, the binding its connection**: nothing kept or done till accounts
  match. **Dropbox with none of the synced files asks first** (`heldForAnswer`).
  `engine.test.ts`.
- Desktop confirms only several files; one goes, with Undo.

## The watcher drops only an event it can trace to the app's own operation

**One watch for the vault** (`treeWatcher.ts`), never a file open per note.
`watcher-scale.spec.ts`.

- **`write-note` claims the bytes it wrote**: a later event whose file holds exactly those bytes
  is the echo, however late; the claim ends at other bytes or no file.
- **An unlink the app causes** (Trash, a rename's old path) is claimed once and consumed. A
  Trash move's end forgets the file and looks again (`unlinkDone`). An unclaimed one is real.
- A folder rename, removal or copy is the one timed suppression (`claimTree`).
  `watcher-ownership.spec.ts`.
- **A sync folder**: a version renamed over a note is an outside edit, a conflicted copy its
  own note, `Icon\r` clutter, the temp file `.~name.tmp` (never synced). `cloud-sync.spec.ts`.
- **An offloaded note is never read unasked**: greyed by
  name, downloaded on open; a save fetches its text first. `offloaded-notes.spec.ts`.
- **A file that can't be edited as text is listed, never hidden or written** (`unreadable`):
  greyed, a view in its place; a rename moves the file. `unreadable-notes.spec.ts`.

## An outside rename or move is the same note

Identity is the inode, read exact (`fileIdentity`), asked by `relocateNote` for an unclaimed
unlink or a save finding its file gone. Found elsewhere, the note follows (`file-moved` →
`adoptNoteData`), pending edits flushed there; a save carrying an old name before the window's
`outside-move-taken` is no rename back. No match is a delete. Never compare bytes to decide
identity. `external-rename.spec.ts`.

## An outside edit is never silently overwritten

- Everything from disk goes through `applyExternalNote`; "same" is judged by the writer
  (`persistedEquals`). No pending edits: take it at once.
- **A note from disk keeps its block ids** (`keepBlockIds`): only what changed remounts, the
  caret is painted back (a removed block's to the one in its place); a formula's source in a
  changed block closes. `outside-edit-view.spec.ts`.
- **Pending edits: keep both.** The local version is written first as `Title (conflicted copy
  YYYY-MM-DD)`; the disk version is adopted only once that succeeds.
- **`write-note` refuses a stale save** (bytes not the last seen);
  refusal and watcher both land in `takeOutsideVersion`.
- **Once conflicted, the local version never goes over the outside path**: every flush writes
  the copy until one succeeds (`copyInFlight`). No merging. `external-edit.spec.ts`.

## A dirty mark is cleared only by a write of the version the note holds now

`flush` checks the object written is still what state or the ref holds, or an edit landing
mid-write is lost. `write-in-flight.spec.ts`.

## Folders are directories

- Every subdirectory shows, empty or not, but dot-directories and `attachments`.
- **The main process alone names folders** (`electron/folders.ts`): sanitises and de-duplicates
  a new last segment, keeps a moved folder's disk name, never escapes the vault
  (`resolveVaultDir`), answers with the final path. No input sanitises a folder name.
- Rename and move are one `renameSync`, after flushing edits under it; not undoable. Delete waits for the Trash flush.
- **A missing chosen vault is never recreated**; writes refuse.
- **Storage locations** (`electron/vaults.ts`): `open-vault` takes only a listed, present path.
  Remove never touches the folder; **Rename is a label (`vaultLabels`), never the folder's
  name**: other apps may point at it.
- **A note opened from outside** (`openRequests.ts`) goes by real path: in another location it
  switches there; in none it is edited in place (`outsideNotes.ts`), never indexed, kept in
  history or listed (`vaultNotes()`). `open-with.spec.ts`, `outside-notes.spec.ts`.
- **Files that are not notes** (`read-other-files`) are listed, never watched: re-read with the
  folders and on window focus. `trash-file` refuses a note.
  `vault-switcher.spec.ts`.
- **Pinned notes: `.boojy/pinned.json`, paths in order**; a change is applied to the file as
  it is (`electron/pinned.ts`). `pinned.spec.ts`.
- **First run** (`settleSetupState`): a config or `Documents/Boojy/Notes` means an existing
  user; else the default folder waits for `complete-setup`. `vault-root.spec.ts`,
  `first-run.spec.ts`.

## A note's title is its filename

- **`write-note` is the only place that knows the final name**
  and answers every write; `useResolvedTitle` adopts it. **Don't add a sanitiser to an input.**
- A name the app makes is sanitised, link syntax (`# ^ [ ]`) too; a name the disk holds is kept (`Why?.md` stays).
  `disk-names.spec.ts`.
- A note's own file is never its own collision (`ensureUniqueFilePath`).
- **The name field is the user's while focused**: answers are adopted on blur (`settleTitle`).
  `title-is-filename.spec.ts`.
- A save keeps the mode, on macOS xattrs and birthtime; a symlink is written
  through. `file-mode.spec.ts`.
- **A rename moves the file first**, then the index, then the text: one file at every instant,
  its id kept through a crash. **Unchanged text is not rewritten**: a sync client takes the
  swapped-in file for a new one. A leftover `.~Name.md.tmp` goes if superseded, else becomes a
  `(recovered <date>)` note. `atomicWrites.test.js`, `leftoverTemps.test.ts`.

## Attachments

**Found as Obsidian finds it** (`pickAttachment`): the path as written,
the note's folder, then by name, shortest path first, ties A–Z. Every action takes the path the block found; a paste takes a name no file has.
`attachment-resolution.spec.ts`. Loaded as `boojy-att://vault/<path>`, encoded in the **path,
never the host** (Chromium refuses spaces there). `attachment-names.spec.ts`.

## Version history keeps what the file held

- **A version is the file's text, taken where it is written or read** (`history.ts`), never the editor's state. Kept outside the vault.
- **What makes one**: a session's end, a note's text before its first edit, and before a large
  delete, an outside change, Replace All, a restore or moving footnotes; `⌘S` a save point. Nothing
  unchanged is kept twice.
- **Save points are kept for good; Autosaves over a month thin to a day's last.**
- **The list is the ··· menu in place** (`VersionHistoryList`); a chosen version shows
  read-only. A restore keeps the note's text first (`Before restore`) and is one commit, so ⌘Z
  takes it back. `version-history.spec.ts`.
- **A note renamed while the app was closed keeps its id** if it holds the text its history
  last kept. `version-store.spec.ts`, `history.test.ts`.
