import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { SETTLE_DRAFTS_EVENT } from "../utils/footnoteDraft";
import { isElectron, isNative, isPhone } from "../utils/platform";
import { getAPI } from "../services/apiProvider";
import { blocksToMarkdown } from "../utils/markdown";
import { withKeptBlockIds } from "../utils/blockIds";
import { genNoteId } from "../utils/storage";
import { conflictCopyTitle } from "../utils/conflictCopy";
import { trace } from "../utils/trace";
import { remapFolderPath, withinFolder, baseName } from "../utils/vaultPath";

const WRITE_DEBOUNCE_MS = 500;
const WRITE_RETRY_MS = 5000;
/** How often the edits may change under a restart's last save before it is put off. */
const SETTLE_TRIES = 3;

/**
 * Whether two versions of a note would be written as the same file: same
 * name, same folder, same line-ending style, same Markdown. The comparison
 * is the writer itself, so it covers every field that reaches disk and
 * nothing else. A hand-kept field list once missed indent, list markers,
 * numbering, table alignment and image widths, so an outside re-indent read
 * as "same" and the next keystroke wrote the old file back over it.
 */
export function persistedEquals(a, b) {
  if (!a || !b) return !a && !b;
  return (
    a.title === b.title &&
    (a.folder ?? null) === (b.folder ?? null) &&
    (a.content?.eol ?? "\n") === (b.content?.eol ?? "\n") &&
    (a.unreadable ?? null) === (b.unreadable ?? null) &&
    blocksToMarkdown(a.content?.blocks || []) === blocksToMarkdown(b.content?.blocks || [])
  );
}

/** Whether a changed note is new or holds other blocks: a name or folder alone is where it is, not what it says. */
const wordsChanged = (before, after) =>
  !before || before._draft || before.content?.blocks !== after.content?.blocks;

/** A note's save: its location's writer, or, for a note outside every location, its own. */
const writeOf = (api, note) => (note.outside ? api.writeOutsideNote(note) : api.writeNote(note));

/** A note as the window keeps it: without what the main process sent beside its text. The same object when there is nothing to leave out (a flush compares notes by identity). */
const bare = (sent) => {
  if (!("_version" in sent) && !("_filePath" in sent)) return sent;
  const { _filePath, _version, ...note } = sent;
  return note;
};

/**
 * Tells the main process that the window holds these versions from disk. Until
 * then a save is refused (`stale`), so an outside edit it has read and the
 * window has not taken is never written over. Said only once the text is in
 * note state, or is what is there already.
 */
const sayTaken = (notes) => {
  const versions = notes.filter((n) => n?._version).map((n) => [n.id, n._version]);
  if (versions.length > 0) getAPI()?.versionsTaken?.(versions);
};

/**
 * @param editorLinks `{ unflushedNotes, latestNoteDataRef, activeNoteRef,
 *   applyExternalNote, adoptNoteData, replaceNoteData, remapNoteFolders,
 *   onExternalConflict, onOpenNoteFromDisk, onOpenNoteDeleted, onNotesEdited,
 *   onTitleResolved }`. This hook never
 *   sets note state itself: every change of record from disk goes through
 *   useHistory, which keeps its keystroke ref and React state together.
 *   `applyExternalNote(note)` is the path for one note as the disk now holds
 *   it, `replaceNoteData(map)` for the whole vault (the initial load, a vault
 *   switch, the rebuild after an outside delete); a pending text commit can
 *   then neither republish a stale copy over them nor be lost under them.
 *   `activeNoteRef` says which note is being edited. An outside change to any
 *   other note, or to the open note with nothing pending, is taken at once.
 *   One to the open note while edits are pending (`unflushedNotes` or the
 *   dirty set) keeps both versions: the outside bytes stay under the note's
 *   own name, the local version is written as a conflict copy through the
 *   ordinary write path, and only once that write has succeeded is the copy
 *   adopted (via `adoptNoteData`, so the ordinary flush rewrites it with any
 *   keystrokes typed during the write) and `onExternalConflict({ noteId,
 *   title, copyId, copyTitle })` called, so the editor can continue in the
 *   copy. If the copy cannot be written, nothing is replaced: the local work
 *   stays in memory, the outside bytes stay on disk, the failure is shown once,
 *   and the note is remembered as conflicted so that every later flush (the
 *   debounce, the retry, blur, quit) writes it as the copy and never under its
 *   own name.
 *   `onOpenNoteDeleted({ id, title, folder, writtenBack })` is called when
 *   the open note's file was deleted outside the app: `writtenBack` when
 *   pending edits are being written back, else the note has left the notes
 *   (its last text waits in Recently Deleted).
 *   `onOpenNoteFromDisk(before, after)` is called just before the open note
 *   takes a version from disk, its blocks already keeping their ids, so the
 *   editor can move a caret whose block is gone.
 *   `onTitleResolved(id, written, title)` is called when the write landed the
 *   note under a basename other than the title it was written with: a
 *   namesake forced a suffix, characters a filename cannot hold were replaced,
 *   edges were trimmed. `written` is the note object that was written, so the
 *   receiver can tell whether the user has renamed it since. The filename is
 *   the title on disk and after a restart, so the receiver adopts it now.
 *   `onNotesEdited(ids)` is called with every note that just became dirty here —
 *   the one moment that means "modified in this app", whatever the edit was
 *   (typing after its commit, a checkbox, a rename, a move, a new note). It feeds
 *   the sidebar's "Most recent" order; external changes carry their own mtime
 *   and are skipped, so the watcher never double-stamps. On the phone a rename
 *   or a move alone is left out: Home shows the notes whose words changed.
 *   `unflushedNotes` is the quit/blur safety net: notes whose latest keystrokes
 *   may still be inside the text-commit debounce and so not yet in React state.
 *   A successful write here removes a note from it only when the object written
 *   is still the newest one in `latestNoteDataRef` — the ref is replaced on
 *   every keystroke, so identity means "nothing typed since". Without that
 *   check, a debounced write of the state's copy (up to 300ms behind the
 *   editor) would clear the net and an immediate quit would drop the tail.
 *   `remapNoteFolders(remap)` (useHistory) moves every note's `folder` field
 *   through `remap` in the live data after a directory rename; it returns
 *   whether anything changed.
 */
export function useFileSystem(noteData, setCustomFolders, syncGeneration, onError, editorLinks) {
  const [notesDir, setNotesDir] = useState(null);
  const [loading, setLoading] = useState(isNative);

  const prevNoteData = useRef(null);
  const dirtyNotes = useRef(new Set());
  const deletedNotes = useRef(new Set());
  // Notes leaving state whose files are already in the Trash (`forgetTrashed`), as they left.
  const alreadyTrashed = useRef(new Map());
  const writeTimer = useRef(null);
  const retryTimer = useRef(null);
  const reportedWriteFailures = useRef(new Set());
  /**
   * The key every "could not write" notice carries. Such a notice waits to be
   * dismissed rather than fading (a save failure on a timer is a save failure
   * nobody saw), so two failing notes must not stack two of them, and the
   * notice must end when it stops being true: the first write that succeeds
   * with nothing else failing replaces it with a receipt (`writeRecovered`).
   */
  const SAVE_KEY = "save";
  const isExternalUpdate = useRef(false);
  // Notes whose next state change came from disk: skipped by the dirty scan
  // one at a time, so a keystroke that shares a render with an outside change
  // to another note is still marked dirty. The boolean above is for whole-vault
  // replacements (initial load, vault change, the rebuild after a delete).
  const externalIds = useRef(new Set());
  const noteDataRef = useRef(noteData);
  noteDataRef.current = noteData;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  /**
   * A write for `noteId` went through. If that note had reported a failure and
   * nothing else is failing any more, the notice that said so is no longer
   * true: it is replaced, under the same key, by a receipt that fades. So the
   * user sees the problem end instead of being left with a stale warning to
   * dismiss by hand.
   */
  const writeRecovered = useCallback((noteId) => {
    if (!reportedWriteFailures.current.delete(noteId)) return;
    if (reportedWriteFailures.current.size > 0) return;
    onErrorRef.current?.("Saved — your edits reached the disk", "done", { key: SAVE_KEY });
  }, []);
  const notesDirRef = useRef(notesDir);
  notesDirRef.current = notesDir;
  const editorLinksRef = useRef(editorLinks);
  editorLinksRef.current = editorLinks;
  // The vault as the disk holds it replaces note state wholesale. The next
  // render's dirty scan is skipped, so nothing taken from disk is written
  // back; a caller that folds in local work (the delete rebuild) marks that
  // work dirty itself.
  // A note already here keeps its block ids (`withKeptBlockIds`), so the open
  // note's unchanged blocks are not remounted and its caret stays.
  // What is taken is told to the main process (`versionsTaken`); a note kept
  // over the disk's text carries no `_version`, so it stays refused a save.
  const takeFromDisk = useCallback((next) => {
    isExternalUpdate.current = true;
    const links = editorLinksRef.current;
    const here = links.latestNoteDataRef?.current ?? noteDataRef.current;
    const kept = {};
    for (const [id, n] of Object.entries(next)) kept[id] = withKeptBlockIds(here[id], bare(n));
    // A note opened from outside every location is in no location's read:
    // it stays through a reload, a switch and the rebuild after a delete.
    for (const [id, n] of Object.entries(here)) if (n?.outside && !(id in kept)) kept[id] = n;
    links.replaceNoteData(kept);
    sayTaken(Object.values(next));
  }, []);
  // Work to run once the next flush has finished: after pending writes and
  // Trash moves. Removing a folder's directory waits on this, so it can only
  // happen after the notes inside it have left.
  const afterFlushCallbacks = useRef([]);
  // Work to run once the render of a change taken from disk has been seen by
  // the dirty scan (a folder's rename: the links that follow it are edits).
  const afterExternalUpdate = useRef([]);
  const afterNextFlush = useCallback((fn) => {
    afterFlushCallbacks.current.push(fn);
  }, []);

  // ─── Folders are directories (desktop) ───
  // The folder list is the disk walk, not "where notes happen to be": an empty
  // directory shows, and a new one survives a restart. On web the list stays
  // in memory (useNoteCrud's fallback) and this is a no-op.
  // The files that are not notes (PDFs, the attachment store) are part of the
  // same walk: re-read whenever the folders are, and when the window comes
  // back to the front, since the watcher follows notes and directories only.
  const [otherFiles, setOtherFiles] = useState([]);
  const refreshFolders = useCallback(async () => {
    const api = getAPI();
    if (typeof api?.readFolders !== "function") return;
    const [folders, files] = await Promise.all([
      api.readFolders(),
      typeof api.readOtherFiles === "function" ? api.readOtherFiles() : [],
    ]);
    setCustomFolders((prev) =>
      prev.length === folders.length && prev.every((f, i) => f === folders[i]) ? prev : folders,
    );
    setOtherFiles((prev) =>
      prev.length === files.length &&
      prev.every((f, i) => f.path === files[i].path && f.attachment === files[i].attachment)
        ? prev
        : files,
    );
  }, [setCustomFolders]);

  // The vaults the app has opened (electron/vaults.ts), for the vault menu.
  const [vaults, setVaults] = useState([]);
  const refreshVaults = useCallback(async () => {
    const api = getAPI();
    if (typeof api?.listVaults !== "function") return;
    setVaults(await api.listVaults());
  }, []);

  // ─── Initial load from disk ───
  useEffect(() => {
    if (!isNative) return;
    const api = getAPI();

    let cancelled = false;
    (async () => {
      try {
        const dir = await api.getNotesDir();
        if (!cancelled) setNotesDir(dir);

        const diskNotes = await api.readAllNotes();
        if (cancelled) return;

        if (Object.keys(diskNotes).length > 0) {
          takeFromDisk(diskNotes);
          // The restored session renders its active note before this load
          // finishes; bump syncGeneration (like onFileChanged does) so the
          // title-sync layout effects re-run once the data is actually here
          if (syncGeneration) syncGeneration.current++;
        }
        await refreshFolders();
        await refreshVaults();
      } catch (err) {
        console.error("useFileSystem: initial load failed", err);
        onError?.("Failed to load notes from disk");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // Deps deliberately not exhaustive: onError is not stable; including it would re-run initial load
  }, [takeFromDisk, setCustomFolders, refreshFolders, refreshVaults]);

  // ─── Detect local changes and debounce writes ───
  useEffect(() => {
    if (!isNative) return;

    if (isExternalUpdate.current) {
      isExternalUpdate.current = false;
      externalIds.current.clear();
      prevNoteData.current = noteData;
      // Work that changes notes must wait for this render: in the same one,
      // its changes would be taken for the disk's and never written.
      for (const run of afterExternalUpdate.current.splice(0)) run();
      return;
    }

    const prev = prevNoteData.current;
    if (!prev) {
      prevNoteData.current = noteData;
      return;
    }

    const newlyDirty = [];
    for (const id of Object.keys(noteData)) {
      if (noteData[id]?._draft) continue; // Skip drafts
      if (!prev[id] || prev[id] !== noteData[id]) {
        if (externalIds.current.has(id)) {
          dirtyNotes.current.delete(id);
          continue;
        }
        dirtyNotes.current.add(id);
        newlyDirty.push(id);
      }
    }
    // The render that carries an outside change is always the next one after
    // it was marked, so nothing marked can outlive this scan.
    externalIds.current.clear();
    if (newlyDirty.length > 0) {
      trace("dirty", newlyDirty.join(","));
      const edited = isPhone
        ? newlyDirty.filter((id) => wordsChanged(prev[id], noteData[id]))
        : newlyDirty;
      if (edited.length > 0) editorLinksRef.current?.onNotesEdited?.(edited);
    }

    // A note opened from outside every location leaves state when its file
    // has gone; the app never trashes a file it does not keep.
    for (const id of Object.keys(prev)) {
      if (!noteData[id] && !prev[id]?._draft && !prev[id]?.outside) {
        // One already in the Trash is not sent again: its id may by then be a
        // file once more (a redo writes the note back under it).
        if (!alreadyTrashed.current.has(id)) deletedNotes.current.add(id);
        dirtyNotes.current.delete(id);
      }
    }

    for (const [id, note] of alreadyTrashed.current) {
      if (noteData[id] !== note) alreadyTrashed.current.delete(id);
    }

    prevNoteData.current = noteData;

    if (dirtyNotes.current.size > 0 || deletedNotes.current.size > 0) {
      clearTimeout(writeTimer.current);
      writeTimer.current = setTimeout(() => flushRef.current(), WRITE_DEBOUNCE_MS);
    }
  }, [noteData]);

  // ─── A conflict whose copy has not yet been written ───
  // From the moment the open note is found changed on disk while edits to it
  // are pending, the local version must never again be written under the
  // note's own name; that would put it over the outside edit. The note is
  // remembered here with the disk version it conflicts with, before the copy's
  // write begins and not only once it has failed, and every flush (the
  // debounce, the retry, blur, quit) writes it as the copy instead; a flush
  // that lands while the copy is being written waits for that write rather
  // than starting a second one (`copyInFlight`). The entry clears only when a
  // copy write succeeds, so a blur or quit inside the copy's write can never
  // put the local version over the outside edit.
  const conflicted = useRef(new Map());
  const copyInFlight = useRef(new Map());
  // How many copies each note's edits have gone to (`saveNote`).
  const copiesMade = useRef(new Map());

  const scheduleRetry = () => {
    if (retryTimer.current !== null) return;
    retryTimer.current = setTimeout(() => {
      retryTimer.current = null;
      flushRef.current();
    }, WRITE_RETRY_MS);
  };

  // ─── Notes whose saves fail, kept beside the app (the phone) ───
  // While a save fails the edits are only in this window, and the phone's can
  // go at any moment: Android closes the app, or a lost folder starts it
  // again. So every flush hands the vault what is failing, as it is now, and
  // the next start puts it back (`phone/unsaved.ts`). The desktop has no such
  // store: there the window ends only when the user closes it.
  const keptUnsaved = useRef(new Map());
  const latestOf = (id) =>
    editorLinksRef.current?.latestNoteDataRef?.current?.[id] ?? noteDataRef.current[id];
  const keepUnsaved = async () => {
    const api = getAPI();
    if (typeof api?.keepUnsaved !== "function") return;
    const failing = new Map();
    for (const id of dirtyNotes.current) {
      const note = latestOf(id);
      if (!reportedWriteFailures.current.has(id) || !note || note._draft || note.unreadable)
        continue;
      failing.set(id, { note, clash: conflicted.current.has(id) });
    }
    const was = keptUnsaved.current;
    const same = ([id, { note, clash }]) =>
      was.get(id)?.note === note && was.get(id).clash === clash;
    if (failing.size === was.size && [...failing].every(same)) return;
    try {
      await api.keepUnsaved([...failing.values()]);
      keptUnsaved.current = failing;
    } catch (err) {
      console.error("useFileSystem: unsaved notes could not be kept", err);
    }
  };

  // The note's folder must exist in the sidebar's list.
  const ensureFolder = useCallback(
    (folder) => {
      if (!folder) return;
      setCustomFolders((prev) => (prev.includes(folder) ? prev : [...prev, folder]));
    },
    [setCustomFolders],
  );

  // The open note changed on disk while edits to it are pending here. The
  // outside bytes keep the note's name; the local version, pending text
  // included, is written as a conflict copy first, and only once that write
  // has succeeded is anything in memory replaced. A failed copy replaces
  // nothing: the work stays here, the note is remembered as conflicted so no
  // flush can write it under its own name, the failure is shown once, and the
  // ordinary retry keeps trying the copy. Returns whether the copy was written.
  const keepBothVersions = useCallback(
    (external, local) => {
      const id = external.id;
      // Conflicted from now: the newest disk version is what the note adopts
      // once the copy is written, whether this call or one in flight writes it.
      conflicted.current.set(id, external);
      const inFlight = copyInFlight.current.get(id);
      if (inFlight) return inFlight;
      const run = (async () => {
        const api = getAPI();
        const copyId = genNoteId();
        const requestedTitle = conflictCopyTitle(local.title);
        const snapshot = (source, title) => ({
          ...source,
          id: copyId,
          title,
          content: { ...source.content, title, blocks: source.content?.blocks || [] },
          lastModified: Date.now(),
        });
        let written;
        try {
          written = await writeOf(api, snapshot(local, requestedTitle));
        } catch (err) {
          console.error("useFileSystem: conflict copy write failed", id, err);
          dirtyNotes.current.add(id);
          if (!reportedWriteFailures.current.has(id)) {
            reportedWriteFailures.current.add(id);
            onErrorRef.current?.(
              `"${external.title}" changed outside Boojy Notes and your edits could not be saved as a copy. They are still here, unsaved; Boojy Notes will keep trying.`,
              "error",
              { key: SAVE_KEY },
            );
          }
          scheduleRetry();
          return false;
        }
        trace("conflict copy written", id, "→", copyId, JSON.stringify(written?.title));
        const disk = conflicted.current.get(id) ?? external;
        conflicted.current.delete(id);
        copiesMade.current.set(id, (copiesMade.current.get(id) ?? 0) + 1);
        reportedWriteFailures.current.delete(id);
        // The links object is rebuilt on every render; read it after the await.
        const links = editorLinksRef.current;
        const copyTitle = typeof written?.title === "string" ? written.title : requestedTitle;
        // Keystrokes typed during the write are in the latest local version;
        // the copy adopts it and the ordinary flush writes the copy once more.
        const latest = links.latestNoteDataRef?.current?.[id] || local;
        const copy = snapshot(latest, copyTitle);
        dirtyNotes.current.delete(id);
        externalIds.current.add(id);
        links.applyExternalNote(bare(disk));
        sayTaken([disk]);
        links.adoptNoteData((prev) => ({ ...prev, [copyId]: copy }));
        // The editor repaints, and moves to the copy, only when the note is
        // the one on screen; a note the user has left keeps its copy as a row.
        const active = links.activeNoteRef?.current === id;
        if (syncGeneration && active) syncGeneration.current++;
        ensureFolder(disk.folder);
        links.onExternalConflict?.({ noteId: id, title: disk.title, copyId, copyTitle, active });
        return true;
      })();
      copyInFlight.current.set(id, run);
      return run.finally(() => copyInFlight.current.delete(id));
    },
    // Deps deliberately not exhaustive: refs and stable setters only
    [ensureFolder],
  );

  // Take the disk's version of a note. The editor repaints from state only
  // when it is the open note: a repaint while typing in another note would
  // paint that note's state, which lags the keystrokes still inside the
  // text-commit debounce, over the live DOM. Its blocks keep the ids they
  // had here, so only what changed is remounted and the caret is painted
  // back where it was; `onOpenNoteFromDisk` is told first, while the DOM
  // still holds the caret's block, in case that block is gone.
  const applyExternal = useCallback(
    (fromDisk) => {
      const links = editorLinksRef.current;
      const active = links.activeNoteRef.current === fromDisk.id;
      const here =
        links.latestNoteDataRef?.current?.[fromDisk.id] ?? noteDataRef.current[fromDisk.id];
      const external = withKeptBlockIds(here, bare(fromDisk));
      if (active) links.onOpenNoteFromDisk?.(here, external);
      dirtyNotes.current.delete(external.id);
      externalIds.current.add(external.id);
      links.applyExternalNote(external);
      sayTaken([fromDisk]);
      if (syncGeneration && active) syncGeneration.current++;
      ensureFolder(external.folder);
    },
    // Deps deliberately not exhaustive: syncGeneration is a stable ref
    [ensureFolder],
  );

  // One note as the disk holds it, from wherever the news arrives: the
  // watcher's `file-changed`, or a save refused because the file had changed
  // under it (`write-note` compares the bytes with the ones last seen). With
  // nothing pending here the disk version is taken at once. With edits
  // pending, on screen or not, both are kept: the outside bytes under the
  // note's name, the local version as a conflict copy, for every note, not
  // only the open one. Resolves once the copy is written
  // (or was not needed), so a flush can wait on it.
  const takeOutsideVersion = useCallback(
    (external) => {
      const links = editorLinksRef.current;
      // The latest local version, pending text included, is what the disk is
      // compared against and what a conflict copy must hold.
      const local =
        links?.latestNoteDataRef?.current?.[external.id] ?? noteDataRef.current[external.id];
      const same = !!local && persistedEquals(local, external);
      // A note whose file cannot be read as text holds no text of its own,
      // so there is nothing to keep both of: the disk's news is taken.
      const pending =
        !!local &&
        !local._draft &&
        !local.unreadable &&
        (conflicted.current.has(external.id) ||
          dirtyNotes.current.has(external.id) ||
          !!links?.unflushedNotes?.current?.has(external.id));
      // A note a sync client took off this Mac arrives by name only. A new
      // one is listed; one the app holds keeps its text (search still finds
      // it) and is only marked, so opening it downloads the current version.
      // Pending edits, or the note on screen, ignore it: a save compares the
      // downloaded bytes before it writes, like any save.
      if (external.offloaded) {
        trace("outside version", external.id, "offloaded", pending ? "pending (ignored)" : "");
        if (!local) applyExternal(external);
        else if (!pending && links?.activeNoteRef?.current !== external.id && !local.offloaded) {
          // The disk's news, not an edit: the scan must not write it back.
          externalIds.current.add(external.id);
          links.adoptNoteData((prev) =>
            prev[external.id]
              ? { ...prev, [external.id]: { ...prev[external.id], offloaded: true } }
              : prev,
          );
          // Nor the quit/blur net, which every change of record joins.
          links.unflushedNotes?.current.delete(external.id);
        }
        return Promise.resolve(false);
      }
      trace(
        "outside version",
        external.id,
        JSON.stringify(external.title),
        same ? "SAME (ignored)" : pending ? "CONFLICT → keep both" : "DIFFERS → apply",
        "memBlocks",
        local?.content?.blocks?.length ?? "none",
        "diskBlocks",
        external.content?.blocks?.length ?? 0,
      );
      if (same) {
        sayTaken([external]);
        return Promise.resolve(false);
      }
      if (pending && links?.applyExternalNote && links?.adoptNoteData) {
        // Dropped now, not after the copy is written: a debounced flush firing
        // during that write would otherwise put the local bytes over the
        // outside edit. A failed copy puts it back, conflicted, so every later
        // flush writes it as the copy and never under its own name.
        dirtyNotes.current.delete(external.id);
        return keepBothVersions(external, local);
      }
      applyExternal(external);
      return Promise.resolve(false);
    },
    [applyExternal, keepBothVersions],
  );

  // ─── Flush writes to disk ───
  // `latestData` overrides the state-synced ref for quit/blur flushes, where the
  // text-commit debounce means React state (and this hook's ref) lag the latest
  // edits held in useHistory's noteDataRef. `extraDirtyIds` covers the note whose
  // pending text commit hasn't reached state yet, so it was never marked dirty.
  const flush = useCallback(
    async (latestData, extraDirtyIds) => {
      if (!isNative) return true;
      const api = getAPI();

      // This flush supersedes the debounced one. Cancel it so it cannot fire
      // behind a quit or blur flush and write the same notes a second time.
      clearTimeout(writeTimer.current);
      writeTimer.current = null;

      if (extraDirtyIds) for (const id of extraDirtyIds) dirtyNotes.current.add(id);
      const dirty = [...dirtyNotes.current];
      for (const noteId of dirty) {
        // Read as this note's write begins, not once for the loop: state can
        // move on while an earlier note in the list is being written, and a
        // snapshot from before the loop would write the older version.
        const note = (latestData || noteDataRef.current)[noteId];
        if (!note || note._draft) {
          dirtyNotes.current.delete(noteId);
          continue;
        }
        // A note in conflict is written only as its copy, never under its own
        // name; a failure keeps it dirty and conflicted for the next attempt.
        if (conflicted.current.has(noteId)) {
          if (!(await keepBothVersions(conflicted.current.get(noteId), note))) continue;
          dirtyNotes.current.delete(noteId);
          continue;
        }
        if (note) {
          try {
            const t0 = performance.now();
            trace("write start", noteId, "blocks", note.content?.blocks?.length ?? 0);
            const written = await writeOf(api, note);
            if (written?.stale) {
              // The file changed under the note since the app last saw it, so
              // nothing was written. The disk version is the outside change
              // it is; the note stays dirty until its copy is written.
              trace("write refused", noteId, "file changed on disk");
              // An outside note's file that is no longer text stays as it is; the edits wait here.
              if (!written.note) continue;
              await takeOutsideVersion(written.note);
              continue;
            }
            trace(
              "write done",
              noteId,
              `${Math.round(performance.now() - t0)}ms`,
              written?.title !== note.title ? `TITLE-ADOPT "${written?.title}"` : "",
            );
            writeRecovered(noteId);
            // An offloaded note was downloaded to be written: it holds its text now.
            if (written?.downloaded) {
              applyExternal(written.downloaded);
            }
            if (typeof written?.title === "string" && written.title !== note.title)
              editorLinksRef.current?.onTitleResolved?.(noteId, note, written.title);
            // The note's first write, or one that renamed or moved its file:
            // the links that named it there follow once the name has settled
            // (useLinksFollow).
            if (written?.renamedFrom || written?.created)
              editorLinksRef.current?.onNoteWritten?.(
                noteId,
                { title: written.title, folder: note.folder ?? null },
                { from: written.renamedFrom, created: written.created },
              );
          } catch (err) {
            console.error("useFileSystem: write failed", noteId, err);
            if (!reportedWriteFailures.current.has(noteId)) {
              reportedWriteFailures.current.add(noteId);
              onError?.("Failed to save note to disk — Boojy Notes will keep retrying", "error", {
                key: SAVE_KEY,
              });
            }
            continue;
          }
        }
        // A dirty mark is cleared only by a write of the version the note
        // holds now, in state or in the keystroke ref. An edit that landed
        // while this write was in flight has already re-marked the note and
        // scheduled the next flush; clearing here would have that flush find
        // nothing to write, leaving the newer text on screen and the older on
        // disk until quit or blur. A failed write `continue`s above, so a note
        // that did not reach disk stays in both sets and is retried.
        const links = editorLinksRef.current;
        const stillCurrent =
          noteDataRef.current[noteId] === note ||
          links?.latestNoteDataRef?.current?.[noteId] === note;
        if (stillCurrent) dirtyNotes.current.delete(noteId);
        else trace("write superseded", noteId, "kept dirty");
        // The version written is now accounted for. When it was the keystroke
        // ref's (a blur, quit or vault-switch flush ahead of the text commit),
        // the commit that publishes the same object later is not a change
        // and must not mark the note dirty again: the rewrite it scheduled
        // could land after a vault switch, in the wrong vault.
        if (prevNoteData.current && prevNoteData.current[noteId] !== note)
          prevNoteData.current = { ...prevNoteData.current, [noteId]: note };
        // Persisted, and nothing typed since: the quit/blur net no longer needs it.
        if (links?.unflushedNotes && links.latestNoteDataRef.current[noteId] === note) {
          links.unflushedNotes.current.delete(noteId);
        }
      }

      // Whether every note's edits reached disk: a failed write stays dirty.
      const saved = dirtyNotes.current.size === 0;
      if (dirtyNotes.current.size > 0) {
        scheduleRetry();
      } else if (dirtyNotes.current.size === 0 && retryTimer.current !== null) {
        clearTimeout(retryTimer.current);
        retryTimer.current = null;
      }

      const deleted = [...deletedNotes.current];
      for (const noteId of deleted) {
        try {
          const result = await api.trashNote(noteId);
          // `missing` = the note never reached disk (deleted inside the write
          // debounce) or its file is already gone — nothing to trash, not a failure.
          if (!result?.trashed && !result?.missing)
            throw new Error("The note file could not be moved to the Trash");
        } catch (err) {
          console.error("useFileSystem: OS trash failed", noteId, err);
          onError?.("Failed to move note to the system Trash — the file was left on disk");
        }
        deletedNotes.current.delete(noteId);
      }

      const callbacks = afterFlushCallbacks.current;
      afterFlushCallbacks.current = [];
      for (const cb of callbacks) {
        try {
          await cb();
        } catch (err) {
          console.error("useFileSystem: after-flush work failed", err);
        }
      }
      await keepUnsaved();
      editorLinksRef.current?.onNamesWritten?.();
      return saved;
      // Deps deliberately not exhaustive: onError is not stable
    },
    [keepBothVersions, takeOutsideVersion, applyExternal],
  );

  const flushRef = useRef(flush);

  // Everything pending, as the keystroke ref holds it: the debounced flush
  // reads state, but a quit, a save point or a switch must not lose the last
  // 300 ms. `unflushedNotes` names the notes whose newest keystrokes may not
  // have reached state (and so were never marked dirty); more than one can be
  // edited inside a debounce. A note leaves the set only once a write of its
  // newest content succeeds, so a failed write keeps it.
  //
  // A draft a surface holds (a new footnote's panel) goes into the note first,
  // so a quit, a switch or a save point keeps it; a window blur passes
  // `drafts: false`, leaving the panel open for the user to come back to.
  const flushAll = useCallback(({ drafts = true } = {}) => {
    if (drafts) window.dispatchEvent(new Event(SETTLE_DRAFTS_EVENT));
    const links = editorLinksRef.current;
    return flushRef.current(
      links?.latestNoteDataRef?.current,
      links?.unflushedNotes ? [...links.unflushedNotes.current] : undefined,
    );
  }, []);

  // Writes everything, and answers for one note: whether what it held is in
  // its own file, so its history may be asked about it. Another note's failure
  // is not this one's; edits that went to a conflict copy are not in the file.
  const saveNote = useCallback(
    async (id) => {
      if (!isNative) return true;
      const copies = copiesMade.current.get(id);
      await flushAll();
      return (
        !reportedWriteFailures.current.has(id) &&
        !conflicted.current.has(id) &&
        copiesMade.current.get(id) === copies
      );
    },
    [flushAll],
  );

  // Before the app starts again: whether every edit is on disk, or kept for
  // the next start. Typed into meanwhile, it tries again.
  const settleForRestart = useCallback(async () => {
    const settled = () => {
      const links = editorLinksRef.current;
      const pending = [
        ...dirtyNotes.current,
        ...conflicted.current.keys(),
        ...(links?.unflushedNotes?.current ?? []),
      ];
      return pending.every((id) => {
        const note = latestOf(id);
        return (
          !note || note._draft || note.unreadable || keptUnsaved.current.get(id)?.note === note
        );
      });
    };
    for (let tries = 0; tries < SETTLE_TRIES; tries++) {
      await Promise.all(copyInFlight.current.values());
      await flushAll();
      if (settled()) return true;
    }
    return false;
    // Deps deliberately not exhaustive: refs only
  }, [flushAll]);

  // An offloaded note, downloaded to be shown. The text is the disk's; a
  // rename or move still waiting to be written keeps its name and folder.
  // Resolves false when the download failed.
  const downloadOffloaded = useCallback(
    async (id) => {
      if (!isElectron) return false;
      const external = await window.electronAPI.downloadNote(id);
      if (!external) return false;
      const links = editorLinksRef.current;
      const local = links?.latestNoteDataRef?.current?.[id] ?? noteDataRef.current[id];
      if (!local) return true;
      const pending = dirtyNotes.current.has(id) || !!links?.unflushedNotes?.current?.has(id);
      trace("download done", id, pending ? "name pending, text taken" : "applied");
      if (!pending) {
        applyExternal(external);
        return true;
      }
      links.adoptNoteData((prev) => {
        const n = prev[id];
        if (!n) return prev;
        const { offloaded: _, ...rest } = n;
        return { ...prev, [id]: { ...rest, content: { ...external.content, title: n.title } } };
      });
      sayTaken([external]);
      if (syncGeneration && links.activeNoteRef.current === id) syncGeneration.current++;
      return true;
    },
    // Deps deliberately not exhaustive: refs only
    [applyExternal],
  );
  flushRef.current = flush;

  // A note whose file the main process has just put in the Trash
  // (`trash-untouched-note`): it leaves state, and nothing is sent again.
  const forgetTrashed = useCallback((id) => {
    const links = editorLinksRef.current;
    const note = links.latestNoteDataRef.current[id];
    if (!note) return;
    alreadyTrashed.current.set(id, note);
    links.adoptNoteData((prev) => {
      const { [id]: _, ...rest } = prev;
      return rest;
    });
    links.unflushedNotes.current.delete(id);
  }, []);

  // A note whose file could not be opened as text, read again (Try again):
  // taken as the disk holds it now, as text or still not.
  const rereadNote = useCallback(
    async (id) => {
      if (!isElectron) return;
      const note = await window.electronAPI.downloadNote(id);
      if (!note) return;
      takeOutsideVersion(note);
    },
    [takeOutsideVersion],
  );

  // A note outside every location, opened from Finder (electron/outsideNotes.ts):
  // taken as the disk holds it, never written for being opened. Resolves to
  // its id, or to why it could not open.
  const openOutside = useCallback(
    async (filePath) => {
      if (!isElectron) return { error: "missing" };
      const opened = await window.electronAPI.openOutsideNote(filePath);
      if (opened.error) return { error: opened.error };
      if (opened.note) applyExternal(opened.note);
      return { id: opened.id ?? opened.note.id };
    },
    [applyExternal],
  );

  // ─── Listen for external file changes (the tree watcher → IPC; the phone's sync) ───
  useEffect(() => {
    if (!isNative) return;
    const api = getAPI();

    const unsubChange = api.onFileChanged((note) => {
      if (!note?.id) return;
      takeOutsideVersion(note);
    });

    // A note renamed or moved outside the app is the same note under a new
    // name or folder: the main process followed its inode and re-pointed the
    // index, so the next write already lands at the new path. The name and
    // folder are adopted as a change of record (no history entry, the path
    // the filename a write produced takes), the text stays whatever it is
    // here, pending keystrokes included. Edits pending for the note keep
    // their dirty mark and go out at the new path with the ordinary flush; a
    // note with nothing pending is not rewritten for a rename the app did
    // not make (`externalIds`: the scan leaves it clean), so no mtime moves
    // and nothing is stamped as edited here. Read as a delete instead, the
    // flush would recreate the old file beside the new one.
    const unsubMove = api.onFileMoved
      ? api.onFileMoved((external) => {
          if (!external?.id) return;
          const id = external.id;
          const links = editorLinksRef.current;
          const local = links?.latestNoteDataRef?.current?.[id] ?? noteDataRef.current[id];
          // Told back once taken up: a save after this that carries an old
          // name is the user renaming the note, not one sent before the move.
          const taken = () => api.outsideMoveTaken?.(id);
          if (!local) {
            applyExternal(external);
            taken();
            return;
          }
          const pending = dirtyNotes.current.has(id) || !!links?.unflushedNotes?.current?.has(id);
          trace(
            "file-moved recv",
            id,
            JSON.stringify(external.title),
            external.folder ?? "/",
            pending ? "pending edits follow" : "nothing pending",
          );
          if (!pending) externalIds.current.add(id);
          links.adoptNoteData((prev) => {
            const n = prev[id];
            if (!n) return prev;
            return {
              ...prev,
              [id]: {
                ...n,
                title: external.title,
                folder: external.folder ?? null,
                content: { ...n.content, title: external.title },
              },
            };
          });
          // The disk's news, not an edit: the quit/blur net must not write it
          // back (a rewrite is a new file to a sync client, and the next
          // outside edit would meet "pending edits" and make a copy).
          if (!pending) links.unflushedNotes?.current.delete(id);
          // A rename of the app's not yet followed is overtaken: the name is
          // the outside one now, and links never follow that.
          links.onOutsideMove?.(id);
          taken();
          ensureFolder(external.folder);
        })
      : () => {};

    // The phone learnt from Dropbox that notes were last edited earlier than
    // when their files landed. A change of record: nothing is written back. A
    // note with edits waiting is left alone, as its time is about to be now.
    const unsubTimes = api.onEditTimes
      ? api.onEditTimes((times) => {
          const links = editorLinksRef.current;
          const pending = (id) =>
            dirtyNotes.current.has(id) || !!links.unflushedNotes?.current?.has(id);
          const latest = links.latestNoteDataRef?.current ?? noteDataRef.current;
          const told = Object.keys(times).filter((id) => latest[id] && !pending(id));
          if (told.length === 0) return;
          for (const id of told) externalIds.current.add(id);
          links.adoptNoteData((prev) => {
            const next = { ...prev };
            for (const id of told)
              if (prev[id]) next[id] = { ...prev[id], lastModified: times[id] };
            return next;
          });
          // Nor the quit/blur net, which every change of record joins.
          for (const id of told) links.unflushedNotes?.current.delete(id);
        })
      : () => {};

    // The folder list is re-read whenever the disk may have changed it.
    const syncFoldersFromDisk = async () => {
      try {
        await refreshFolders();
      } catch (err) {
        console.error("useFileSystem: folder sync failed", err);
        onError?.("Failed to sync folders from disk");
      }
    };

    // A directory made or removed outside the app (Finder, git, another editor).
    const unsubFolders = api.onFoldersChanged
      ? api.onFoldersChanged(() => {
          syncFoldersFromDisk();
        })
      : () => {};

    const unsubDelete = api.onFileDeleted((deleted) => {
      // The open note's file gone: the editor is told once the rebuild has
      // taken it out of the notes, or written it back with pending edits.
      const links0 = editorLinksRef.current;
      const openId = deleted?.id && links0.activeNoteRef.current === deleted.id ? deleted.id : null;
      const openNote = openId
        ? (links0.latestNoteDataRef.current[openId] ?? noteDataRef.current[openId])
        : null;
      // Re-read all notes and sync folders to remove stale entries
      (async () => {
        try {
          const diskNotes = await api.readAllNotes();
          // Disk is the base, but what exists only here survives the rebuild:
          // drafts, and every note with edits not yet written, whether its
          // write is scheduled (dirty) or its keystrokes are still inside
          // the text commit (unflushed), or whose conflict copy is on its way.
          // Those are taken from the keystroke
          // ref, the newest version, and marked dirty, so the ordinary flush
          // writes them; a note deleted outside while its edits were unsaved
          // is therefore written back rather than lost, and one also edited
          // outside is refused its save and kept as both. A note the user has
          // deleted here whose Trash move is still pending stays deleted.
          const links = editorLinksRef.current;
          const latest = links.latestNoteDataRef.current;
          const next = { ...diskNotes };
          for (const id of deletedNotes.current) delete next[id];
          const kept = [];
          for (const [id, n] of Object.entries(noteDataRef.current)) {
            if (n._draft) next[id] = n;
            else if (
              dirtyNotes.current.has(id) ||
              links.unflushedNotes.current.has(id) ||
              conflicted.current.has(id)
            ) {
              next[id] = latest[id] ?? n;
              kept.push(id);
            }
          }
          takeFromDisk(next);
          if (kept.length > 0) {
            for (const id of kept) dirtyNotes.current.add(id);
            clearTimeout(writeTimer.current);
            writeTimer.current = setTimeout(() => flushRef.current(), WRITE_DEBOUNCE_MS);
          }
          if (openNote && !(openId in diskNotes))
            links.onOpenNoteDeleted?.({
              id: openId,
              title: openNote.title,
              folder: openNote.folder ?? null,
              writtenBack: kept.includes(openId),
            });
          await syncFoldersFromDisk();
        } catch (err) {
          console.error("useFileSystem: re-read after delete failed", err);
        }
      })();
    });

    // An outside note's file deleted, or moved out of its folder. Edits not
    // yet written are written back, which makes the file again, as for a note
    // in a location; with none, the note leaves the app.
    const unsubOutsideGone = api.onOutsideNoteGone
      ? api.onOutsideNoteGone(({ id, title }) => {
          const links = editorLinksRef.current;
          const pending = dirtyNotes.current.has(id) || !!links?.unflushedNotes?.current?.has(id);
          trace("outside note gone", id, pending ? "pending: written back" : "closed");
          if (pending) {
            clearTimeout(writeTimer.current);
            writeTimer.current = setTimeout(() => flushRef.current(), WRITE_DEBOUNCE_MS);
          } else {
            externalIds.current.add(id);
            links.adoptNoteData((prev) => {
              if (!prev[id]) return prev;
              const { [id]: _, ...rest } = prev;
              return rest;
            });
            api.forgetOutsideNote?.(id);
          }
          links.onOutsideNoteGone?.({ id, title, writtenBack: pending });
        })
      : () => {};

    // A PDF dropped into the vault in Finder is seen when the window is back,
    // and so is an edit made in another app to a note opened from outside
    // every location, whether or not its folder could be watched.
    const onFocus = () => {
      syncFoldersFromDisk();
      if (Object.values(noteDataRef.current).some((n) => n?.outside)) api.checkOutsideNotes?.();
    };
    window.addEventListener("focus", onFocus);

    return () => {
      unsubChange();
      unsubMove();
      unsubTimes();
      unsubDelete();
      unsubFolders();
      unsubOutsideGone();
      window.removeEventListener("focus", onFocus);
    };
    // Deps deliberately not exhaustive: onError is not stable; setCustomFolders/syncGeneration are stable refs/setters
  }, [
    takeFromDisk,
    setCustomFolders,
    syncGeneration,
    refreshFolders,
    keepBothVersions,
    ensureFolder,
  ]);

  // Cleanup timer
  useEffect(() => {
    return () => {
      clearTimeout(writeTimer.current);
      clearTimeout(retryTimer.current);
    };
  }, []);

  // ─── Change notes directory (Electron only) ───
  // The main process switches the vault inside the picker call, and every
  // write resolves the vault live, so the old vault's pending edits are
  // written before the picker opens (the picker is modal: nothing can be
  // typed while it is up) and the old notes leave state before anything
  // else can run. Nothing of the old vault is ever written into the new one;
  // what could not be written before the switch is left behind, as at quit.
  // With `target`, a vault already in the list (the vault menu);
  // without, the native picker, opened at `near` when that is a folder found.
  const changeNotesDir = useCallback(
    async (target, near) => {
      if (!isElectron) return false;
      try {
        await flushAll();
        const newDir =
          typeof target === "string"
            ? await window.electronAPI.openVault(target)
            : await window.electronAPI.chooseNotesDir(near);
        if (!newDir) {
          // Cancelled, or a listed vault that has gone since the menu opened.
          await refreshVaults();
          return false;
        }
        takeFromDisk({});
        dirtyNotes.current.clear();
        deletedNotes.current.clear();
        conflicted.current.clear();
        clearTimeout(retryTimer.current);
        retryTimer.current = null;
        setNotesDir(newDir);

        const diskNotes = await window.electronAPI.readAllNotes();
        takeFromDisk(diskNotes);
        if (syncGeneration) syncGeneration.current++;
        // The new vault's directories replace the old vault's, never merge with them.
        await refreshFolders();
        await refreshVaults();
        return true;
      } catch (err) {
        console.error("useFileSystem: changeNotesDir failed", err);
        onError?.("Failed to change notes directory");
      }
      return false;
      // Deps deliberately not exhaustive: onError is not stable
    },
    [takeFromDisk, refreshFolders, refreshVaults, flushAll],
  );

  // Settings' Add location: the picker, then the list gains the folder and the
  // app switches to it. Not over edits that can't be saved: a switch leaves
  // them behind, so the location is only listed. Answers "open", "listed", or
  // false when the picker was left.
  const addVault = useCallback(
    async (near) => {
      const api = getAPI();
      if (typeof api?.addVault !== "function") return false;
      const added = await api.addVault(near);
      if (!added) return false;
      setVaults(added.vaults);
      if (added.vaults.some((v) => v.current && v.path === added.dir)) return "open";
      if (await settleForRestart()) return (await changeNotesDir(added.dir)) ? "open" : "listed";
      onError?.(
        "Location added. Boojy Notes stayed here because your latest edits couldn't be saved.",
      );
      return "listed";
    },
    // Deps deliberately not exhaustive: onError is not stable
    [settleForRestart, changeNotesDir],
  );

  // Settings' Remove location…: the folder and its notes stay on disk.
  const forgetVault = useCallback(async (dir) => {
    const api = getAPI();
    if (typeof api?.forgetVault !== "function") return;
    setVaults(await api.forgetVault(dir));
  }, []);

  // Settings' Rename…: the location's name in the app; the folder keeps its own.
  const renameVault = useCallback(async (dir, name) => {
    const api = getAPI();
    if (typeof api?.renameVault !== "function") return;
    setVaults(await api.renameVault(dir, name));
  }, []);

  // A file that is not a note, to the OS Trash; the list follows the disk.
  const trashFile = useCallback(
    async (relPath) => {
      const api = getAPI();
      if (typeof api?.trashFile !== "function") return false;
      const { trashed } = await api.trashFile(relPath);
      await refreshFolders();
      return trashed;
    },
    [refreshFolders],
  );

  // ─── Folder operations (desktop): the disk answers, state follows ───
  // Each call returns the vault-relative path the directory actually got, the
  // way write-note answers with a note's final basename. `null` on web, where
  // useNoteCrud keeps folders in memory.
  const folderOps = useMemo(() => {
    if (!isNative) return null;
    return {
      /** mkdir now, so the folder exists before anything is put in it. */
      create: async (relPath) => {
        const { path } = await getAPI().createFolder(relPath);
        setCustomFolders((prev) => (prev.includes(path) ? prev : [...prev, path]));
        return path;
      },
      /**
       * Rename (same parent) or move (new parent) as one directory rename, so
       * every file inside travels together. Pending edits under the folder are
       * flushed first, or a late write would land at the old path. The notes'
       * `folder` fields then follow the answer without becoming dirty: nothing
       * was edited, so nothing is rewritten and no mtime moves.
       */
      rename: async (oldPath, newPath) => {
        await flushAll();
        const { path: finalPath } = await getAPI().renameFolder(oldPath, newPath);
        const remap = remapFolderPath(oldPath, finalPath);
        const moved = Object.entries(noteDataRef.current).filter(
          ([, n]) => n.folder && remap(n.folder) !== n.folder,
        );
        const affected = moved.length > 0;
        // The links that spelled the old path follow (useLinksFollow), once
        // the notes hold their new folders.
        const links = editorLinksRef.current;
        for (const [id, n] of moved) {
          links.onNoteRenamed?.(
            id,
            { title: n.title ?? "", folder: n.folder },
            { title: n.title ?? "", folder: remap(n.folder) },
          );
        }
        const follow = () => links.onNamesWritten?.();
        if (affected) {
          // Not a local edit: the next state change must not mark anything
          // dirty. If the history ref already agreed (nothing to change), no
          // render is coming to consume the flag; clear it or the next real
          // edit would be mistaken for an external one and never reach disk.
          isExternalUpdate.current = true;
          if (editorLinksRef.current.remapNoteFolders(remap)) {
            afterExternalUpdate.current.push(follow);
          } else {
            isExternalUpdate.current = false;
            follow();
          }
        }
        setCustomFolders((prev) => prev.map(remap));
        return finalPath;
      },
      /**
       * Copy the directory beside itself, everything in it included. Pending
       * edits under it are flushed first, so the copy holds what is on
       * screen. The copied notes come back read from disk with ids of their
       * own and are taken as the disk holds them, never as edits: nothing
       * becomes dirty and nothing is written again.
       */
      duplicate: async (relPath) => {
        await flushAll();
        const { path, folders, notes } = await getAPI().duplicateFolder(relPath);
        setCustomFolders((prev) => {
          const added = folders.filter((f) => !prev.includes(f));
          return added.length ? [...prev, ...added] : prev;
        });
        for (const note of notes) applyExternal(note);
        return path;
      },
      /**
       * Remove the directory once its notes have reached the Trash, and only
       * if nothing else is left in it; a folder that keeps other files stays,
       * with a toast saying so. With no notes at stake it runs at once.
       */
      remove: async (relPath, { hasNotes }) => {
        const run = async () => {
          const { removed } = await getAPI().deleteFolder(relPath);
          if (removed) {
            setCustomFolders((prev) => prev.filter((f) => !withinFolder(f, relPath)));
            return;
          }
          const name = baseName(relPath);
          onErrorRef.current?.(
            `"${name}" still holds files that are not notes, so it stays on disk`,
            "notice",
          );
        };
        if (hasNotes) afterNextFlush(run);
        else await run();
      },
    };
  }, [setCustomFolders, afterNextFlush, applyExternal, flushAll]);

  return {
    notesDir,
    loading,
    changeNotesDir,
    vaults,
    forgetVault,
    renameVault,
    otherFiles,
    trashFile,
    refreshVaults,
    addVault,
    flushToDisk: flush,
    flushAll,
    saveNote,
    settleForRestart,
    downloadOffloaded,
    rereadNote,
    openOutside,
    folderOps,
    /** A note as the disk holds it now (a restore): taken, never written back. */
    takeNoteFromDisk: applyExternal,
    forgetTrashed,
  };
}
