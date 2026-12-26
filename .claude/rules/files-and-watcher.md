# Files, the watcher and persistence

## Delete follows the platform

- Notes go to the OS Trash; **Recently Deleted is the recovery surface**: text
  and history kept 30 days, read-only; restored in place (`-2` on a clash, same id). `recently-deleted.spec.ts`. A folder goes with its last real file.
- **So does a note deleted outside**; the open one stays, read-only, Restore never over a newer
  file; pending edits go back. `outside-delete.spec.ts`.
- **And one deleted while closed** (`awayNotes.ts`): judged once the first read settles, by the
  text last seen; a move, an offloaded note, an absent or empty folder is not. `awayNotes.test.ts`.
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
  match. **A side with none of the synced notes asks first** (`heldForAnswer`).
  `engine.test.ts`.
- Desktop confirms several files; one goes, with Undo.

## The watcher drops only events traced to the app's own operation

**One watch for the vault** (`treeWatcher.ts`), no file open per note.
`watcher-scale.spec.ts`.

- **`write-note` claims the bytes it wrote**: a later event over those bytes is the echo, however late; other bytes or no file end the claim.
- **An unlink the app causes** (Trash, a rename's old path) is claimed once. A
  Trash move's end forgets the file and looks again (`unlinkDone`). An unclaimed one is real.
- A folder rename, removal or copy is the one timed suppression (`claimTree`).
  `watcher-ownership.spec.ts`.
- **A sync folder**: a version renamed over a note is an outside edit, a conflicted copy its
  own note, `Icon\r` clutter, a hidden temp file `.~name.tmp`. `cloud-sync.spec.ts`.
- **An offloaded note is never read unasked**: greyed by
  name, downloaded on open; a save fetches its text first. `offloaded-notes.spec.ts`.
- **A file that can't be edited as text is listed, never hidden or written** (`unreadable`):
  greyed, a view in its place; a rename moves the file. `unreadable-notes.spec.ts`.

## An outside rename or move is the same note

Identity is the inode, read exact (`fileIdentity`), asked by `relocateNote` for an unclaimed
unlink or a save finding its file gone. Found elsewhere, the note follows (`file-moved` →
`adoptNoteData`), pending edits flushed there; a save carrying an old name before the window's
`outside-move-taken` is no rename back. No match is a delete; bytes never decide. `external-rename.spec.ts`.

## An outside edit is never silently overwritten

- Everything from disk goes through `applyExternalNote`; the writer judges "same"
  (`persistedEquals`).
- **A note from disk keeps its block ids** (`keepBlockIds`): only what changed remounts, the
  caret is painted back (a removed block's, to its successor). `outside-edit-view.spec.ts`.
- **Pending edits: keep both.** The local one goes first to `Title (conflicted copy
  YYYY-MM-DD)`, then the disk's is adopted.
- **Only the window says which version it holds** (`versionsTaken`, once in state): a read
  acknowledges nothing, or a save covers an edit nobody saw. `write-note` refuses (`stale`)
  over any other, looked at again before its rename, into `takeOutsideVersion`.
  `seen-before-taken.spec.ts`.
- **Once conflicted, the local one never goes over the outside path**: each flush
  retries the copy (`copyInFlight`). No merging. `external-edit.spec.ts`.

## A dirty mark is cleared only by a write of the version the note holds now

`flush` checks the object written is still what state or the ref holds, or an edit landing
mid-write is lost. `write-in-flight.spec.ts`.

## Folders are directories

- Every directory shows, even empty, but dot ones and `attachments`.
- **The main process alone names folders** (`folders.ts`): sanitises and de-duplicates
  a new last segment, keeps a moved folder's disk name, never escapes the vault
  (`resolveVaultDir`), answers with the final path.
- Rename and move are one `renameSync`, after flushing edits under it, not undoable; delete waits for the Trash flush.
- **A missing chosen vault is never recreated**; writes refuse.
- **Storage locations** (`vaults.ts`): `open-vault` takes only a listed, present path.
  Remove never touches the folder; **Rename is a label (`vaultLabels`), never the folder's
  name**.
- **A note opened from outside** (`openRequests.ts`) goes by real path: in another location it
  switches there; in none it is edited in place (`outsideNotes.ts`), never indexed, kept in
  history or listed (`vaultNotes()`). `open-with.spec.ts`, `outside-notes.spec.ts`.
- **Files that are not notes** (`read-other-files`) are listed, not watched: re-read with the folders and on focus. `trash-file` refuses a note.
  `vault-switcher.spec.ts`.
- **Pinned notes: `.boojy/pinned.json`, paths in order**, each change applied to the file as
  it is (`pinned.ts`). **The one hidden file synced: merged (`mergePins`), never deleted, no note to `heldForAnswer`.** `pinned.spec.ts`, `engine.test.ts`.
- **First run** (`settleSetupState`): a config or `Documents/Boojy/Notes` means an existing
  user; else the default folder waits for `complete-setup`. `vault-root.spec.ts`,
  `first-run.spec.ts`.

## A note's title is its filename

- **`write-note` is the only place that knows the final name**
  and answers every write; `useResolvedTitle` adopts it. **Don't add a sanitiser to an input.**
- A name the app makes is sanitised, link syntax (`# ^ [ ]`) too; a name the disk holds is kept (`Why?.md`).
  `disk-names.spec.ts`.
- A note's own file is never its own collision (`ensureUniqueFilePath`). **The name field is the user's while focused**: answers are adopted on blur (`settleTitle`).
  `title-is-filename.spec.ts`.
- A save keeps the mode, on macOS xattrs and birthtime; a symlink is written
  through. `file-mode.spec.ts`.
- **A rename moves the file first**, then the index, then the text: one file at every instant,
  its id kept through a crash. **Unchanged text is not rewritten**: a sync client takes the
  swapped-in file for a new one. A leftover temp file goes if superseded, else is a
  `(recovered <date>)` note. `atomicWrites.test.js`, `leftoverTemps.test.ts`.

## Attachments

**Found as Obsidian finds it** (`pickAttachment`): the path as written,
the note's folder, then by name, shortest path, ties A–Z. Actions take the path the block found; a paste, a name no file has.
`attachment-resolution.spec.ts`. Loaded as `boojy-att://vault/<path>`, encoded in the **path,
never the host** (Chromium refuses spaces). `attachment-names.spec.ts`.

## Version history keeps what the file held

- **A version is the file's text, taken where it is written or read** (`history.ts`), never the editor's; kept outside the vault.
- **What makes one**: a session's end, the text before a first edit, a large
  delete, an outside change, Replace All, a restore or moving footnotes; `⌘S` a save point; never unchanged.
- **Save points stay for good; Autosaves over a month thin to a day's last.**
- **The list is the ··· menu in place** (`VersionHistoryList`), a chosen version read-only. A restore keeps the text first (`Before restore`), one commit ⌘Z undoes. `version-history.spec.ts`.
- **A note renamed while closed keeps its id** if it holds the text last seen. `version-store.spec.ts`.
