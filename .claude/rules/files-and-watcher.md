# Files, the watcher and persistence

## Delete follows the platform

- Notes go to the OS Trash; **Recently Deleted is the recovery surface**: text
  and history kept 30 days, read-only; restored in place (`-2` on a clash, same id). `recently-deleted.spec.ts`. A folder goes with its last real file.
- **So does a note deleted outside**; the open one stays, read-only, Restore never over a newer
  file; pending edits go back. `outside-delete.spec.ts`.
- **And one deleted while closed** (`awayNotes.ts`): judged by the text last seen; not a move, offloaded note, absent or empty folder. `awayNotes.test.ts`.
- **The phone's bin**: one place through a crash; sync is told of a restore (`tidyBin`). `recentlyDeleted.test.ts`.
- **Phone notes in a picked folder**: saves journalled, newest per path, **copied in
  by Android** (`largeWrites.test.ts`); one cut short reads as its save (`cutShort.test.ts`), **finished only in its own folder**, else
  a copy (`strayJournal.test.ts`); a taken name fails; lost is `FolderLost`, never empty or app storage; re-chosen, sync merges;
  **calls bounded by bytes, a failed read no deletion** (`folderReads.test.ts`). **Kept hashes and text hold only at a stamp older than its listing** (`settled`).
  `phoneVaultFolder.test.ts`. **Typing whose save fails is kept in app storage**
  (`unsaved.ts`), put back at the next start, never over other text; no restart till then. `phone-folder-lost.spec.ts`. **App storage moves to an empty one**.
  `moveToFolder.test.ts`.
- Phone: Recents' edit times by hash; locations open by restart, none share.
- **Phone sync** needs a confirmed binding (`ConfirmConnect`)
  and matching account ids. `phone-dropbox.spec.ts`. Ask before bulk deletes
  (`heldForAnswer`), no folder removed meanwhile. Skip known refusals (`heldBack`); full
  stops uploads alone. **The app tells sync its renames** (`moved`): by text alone, one
  typed in too is a delete. `engine.test.ts`.
- **Desktop sync** (`electron/sync/`): **a download is an outside edit, never claimed**, compared and written in one step (`vaultStore`).
  Refused in a folder Dropbox's app syncs (so its picker starts in Documents); Remove forgets it. `dropbox-sync.spec.ts`.
- Desktop confirms several, folders' notes in; one, Undo.

## The watcher drops only events traced to the app's own operation

**One watch per vault** (`treeWatcher.ts`).

- **`write-note` echoes match bytes, however late**. A changed or gone file ends it.
- **An unlink the app causes** is claimed once; a Trash move's end looks again.
- A folder rename, removal or copy is the one timed suppression (`claimTree`).
  `watcher-ownership.spec.ts`.
- **A sync folder**: a version renamed over a note is an outside edit, a conflicted copy its
  own note, `Icon\r` clutter, a temp file `.~name.tmp`. `cloud-sync.spec.ts`.
- **An offloaded note is never read unasked**: greyed by
  name, downloaded on open; a save fetches its text first. `offloaded-notes.spec.ts`.
- **A file that can't be edited as text is listed, never hidden or written** (`unreadable`):
  greyed, a view in its place; a rename moves the file. `unreadable-notes.spec.ts`.

## An outside rename or move is the same note

Identity is the exact inode (`fileIdentity`; a save's, from its open temp file), asked by
`relocateNote` for an unclaimed unlink or a save finding its file gone. Found, the note follows
(`file-moved` → `adoptNoteData`), edits too; a save with an old name before
`outside-move-taken` is no rename back. No match is a delete; bytes never decide. `external-rename.spec.ts`.

## An outside edit is never silently overwritten

- Everything from disk goes through `applyExternalNote`; the writer judges "same"
  (`persistedEquals`).
- **A note from disk keeps its block ids** (`keepBlockIds`): only what changed remounts, the
  caret is painted back. `outside-edit-view.spec.ts`.
- **Pending edits: keep both.** The local one goes first to `Title (Mac version)`
  (`deviceName`), then the disk's is adopted.
- **Only the window says which version it holds** (`versionsTaken`, once in state): a read
  acknowledges nothing. `write-note` refuses (`stale`)
  over any other, looked at again before its rename, into `takeOutsideVersion`.
  `seen-before-taken.spec.ts`.
- **Once conflicted, the local one never goes over the outside path**: each flush
  retries the copy (`copyInFlight`). `external-edit.spec.ts`.

## A dirty mark is cleared only by a write of the version the note holds now

`flush` checks the object written is still what state or the ref holds, or an edit landing
mid-write is lost. `write-in-flight.spec.ts`.

## Folders are directories

- Every directory shows but dot ones and `attachments`.
- **The main process alone names folders**: sanitises and de-duplicates
  a new last segment, keeps a moved one's, answers the path.
- Rename, move: one `renameSync` after a flush, no undo; delete waits.
- **A missing vault is never recreated**; writes refuse.
- **Storage locations**: `open-vault` takes only a present path, listed or
  Boojy's own in Dropbox's folder. **One added opens once edits are saved.**
  Remove never touches the folder; **Rename is a label (`vaultLabels`)**.
- **A note opened from outside** (`openRequests.ts`) goes by real path: in another location it
  switches there; in none, edited in place (`outsideNotes.ts`), never indexed, kept in
  history or listed (`vaultNotes()`). `open-with.spec.ts`, `outside-notes.spec.ts`.
- **Files not notes** are re-read on focus. `trash-file` refuses a note.
  `vault-switcher.spec.ts`.
- **Pins (`.boojy/pinned.json`, in order) and folder styles (`.boojy/folders.json`)
  are kept by path**, each change applied to the file as is; the app's own carry over. **The only hidden files synced (`VAULT_FILES`): merged, never deleted, no
  note to `heldForAnswer`.** `pinned.spec.ts`, `folder-styles.spec.ts`, `engine.test.ts`.
- **First run** (`settleSetupState`): a config or `Documents/Boojy/Notes` means an existing
  user; else the default waits for `complete-setup`. `vault-root.spec.ts`,
  `first-run.spec.ts`.

## A note's title is its filename

- **`write-note` is the only place that knows the final name**
  and answers every write; `useResolvedTitle` adopts it. **Don't add a sanitiser to an input.**
- A name the app makes is sanitised, `# ^ [ ]` too; a disk's is kept (`Why?.md`),
  respelt at most (`realBasename`). `disk-names.spec.ts`.
- **An unnamed desktop note is `New note`, `New note 2`, … per folder**, till the user names it (`autoName`). `note-name.spec.ts`.
- **The focused name field is the user's**: answers adopted on blur (`settleTitle`), an
  outside rename at once. `title-is-filename.spec.ts`, `external-rename.spec.ts`.
- A save keeps the mode, on macOS xattrs and birthtime; a symlink is written
  through. `file-mode.spec.ts`.
- **A rename moves the file first**, then index, then text: always one file,
  its id kept through a crash. **Unchanged text is not rewritten**: sync takes it for a new
  file. A leftover temp goes, or is a `(recovered <date>)` note. `atomicWrites.test.js`, `leftoverTemps.test.ts`.

## Attachments

**Found as Obsidian finds it** (`pickAttachment`): the path as written,
the note's folder, then by name, shortest, ties A–Z. Actions take the path found; a paste, a free name.
`attachment-resolution.spec.ts`. Loaded as `boojy-att://vault/<path>`, encoded in the **path,
never the host**. `attachment-names.spec.ts`.

## Version history keeps what the file held

- **A version is the file's text, taken as it is written or read** (`history.ts`), kept outside the vault.
- **What makes one**: a session's end, the text before a first edit, a large
  delete, an outside change, Replace All, a restore, moving footnotes; `⌘S` a save point.
- **Save points stay; Autosaves over a month thin to a day's last.**
- A restore keeps the text first, one commit ⌘Z undoes. `version-history.spec.ts`.
- **Save point, restore and list refuse until the note is saved** (`saveNote`).
  `history-unsaved.spec.ts`.
- **A note renamed while closed keeps its id** if it holds the text last seen. `version-store.spec.ts`.
