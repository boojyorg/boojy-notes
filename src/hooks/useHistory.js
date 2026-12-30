import { useState, useRef, useCallback, startTransition } from "react";

import { trace } from "../utils/trace";
import { reconcileListEdit } from "../utils/listStructure";
import { isAutoNamed } from "../utils/autoName";
import { keepGapsInPlace } from "../utils/blockOrder";

/** Undo entries kept for the session, shared by every note. */
const HISTORY_LIMIT = 50;

export function useHistory(noteData, setNoteData, syncGeneration, activeNoteRef) {
  const undoStack = useRef([]);
  const redoStack = useRef([]);
  const historyTimer = useRef(null);
  // The note the open typing group belongs to. A group is one note's burst:
  // typing in another note, or leaving and coming back, starts a fresh one.
  const historyGroupNote = useRef(null);
  const textFlushTimer = useRef(null);
  const hasPendingFlush = useRef(false);
  const textOnlyEdit = useRef(false);
  const textOnlyEditForSidebar = useRef(false);
  const textOnlyEditForEditor = useRef(false);
  // Notes edited since the last quit/blur disk flush. This survives multi-note
  // edit bursts so the quit flush can write every note whose edits may not have
  // reached React state.
  const unflushedNotes = useRef(new Set());

  const noteDataRef = useRef(noteData);
  // Only sync ref from state when no pending flush (avoid overwriting batched updates)
  if (!hasPendingFlush.current) noteDataRef.current = noteData;

  // A structural change supersedes the text commit pending for the active
  // note: the ref already holds that text, the change is applied on top of
  // it, and both go out together. Left to fire, the timer would publish the
  // ref as it was and revert the change (the sidebar move, the block drop and
  // the vault rebuild all did exactly that while they used the raw setter).
  const cancelPendingText = () => {
    if (textFlushTimer.current) {
      clearTimeout(textFlushTimer.current);
      textFlushTimer.current = null;
    }
    hasPendingFlush.current = false;
    markTextOnly(false);
  };

  // A text-only edit is pending: the editor and the sidebar each skip the
  // render it would cost, and each clears its own flag once it has.
  const markTextOnly = (on) => {
    textOnlyEdit.current = on;
    textOnlyEditForSidebar.current = on;
    textOnlyEditForEditor.current = on;
  };

  // Ends the typing group now, so the next text commit opens an undo entry of
  // its own. Not a seventh way to change a note: it changes nothing, only
  // where the next entry begins (a completion inserted as one step: `\fr` →
  // `\frac{}{}` is undone back to `\fr`, never with the typing before it).
  const closeTypingGroup = useCallback(() => {
    if (historyTimer.current) clearTimeout(historyTimer.current);
    historyTimer.current = null;
    historyGroupNote.current = null;
  }, []);

  const cloneNote = (n) => {
    if (!n?.content?.blocks) return { ...n };
    return {
      ...n,
      content: {
        ...n.content,
        blocks: n.content.blocks.map((b) =>
          b.rows ? { ...b, rows: b.rows.map((r) => [...r]) } : { ...b },
        ),
      },
    };
  };

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Undo and redo act on the note the user is looking at and on no other, so
  // what the buttons report is what the open note has. The stacks stay shared
  // and note-tagged: one 50-entry budget for the session, not a cache per
  // note, and an entry of another live note is never spent to reach one of
  // this note's.
  const hasEntryFor = (stack, noteId) => !!noteId && stack.some((e) => e.noteId === noteId);
  const syncAvailability = () => {
    const noteId = activeNoteRef.current;
    setCanUndo(hasEntryFor(undoStack.current, noteId));
    setCanRedo(hasEntryFor(redoStack.current, noteId));
  };

  // Entries of a note that no longer exists are unreachable (only the active
  // note's are ever taken) and would otherwise hold part of the budget.
  // History never brings a note back; the OS Trash is the recovery surface.
  const dropDeadEntries = () => {
    const live = (e) => !!noteDataRef.current[e.noteId];
    undoStack.current = undoStack.current.filter(live);
    redoStack.current = redoStack.current.filter(live);
  };

  const pushHistory = (beside) => {
    const noteId = activeNoteRef.current;
    if (!noteId || !noteDataRef.current[noteId]) return;
    const noteToClone = noteDataRef.current[noteId];
    queueMicrotask(() => {
      const snapshot = cloneNote(noteToClone);
      // The commit has applied by now. If it left the open note's object
      // untouched — discarding the launch draft on the way into a note,
      // making or deleting another note — there is nothing here to take
      // back, and an entry that restores the note to itself would light the
      // Undo button on a note nobody has edited.
      if (noteDataRef.current[noteId] === noteToClone) return;
      undoStack.current.push({ noteId, snapshot, beside });
      dropDeadEntries();
      if (undoStack.current.length > HISTORY_LIMIT) undoStack.current.shift();
      // A new edit ends this note's redo lineage and no one else's: an edit
      // here says nothing about an edit undone in another note.
      redoStack.current = redoStack.current.filter((e) => e.noteId !== noteId);
      syncAvailability();
    });
  };

  // The active note changed. Two things follow, and nothing else: the typing
  // group the previous note owned is closed, so the first keystroke back in
  // it starts its own entry rather than joining a burst it was never part of;
  // and availability is re-read for the note now open. Navigation is not an
  // edit and leaves the stacks alone. Called from an effect in BoojyNotes;
  // `activeNoteRef` is already the new id by then.
  const onActiveNoteChanged = useCallback(() => {
    closeTypingGroup();
    syncAvailability();
  }, [closeTypingGroup]);

  // `ownGaps`: the commit spells every gap it means (Move footnotes to
  // bottom), so a reorder's gaps are not handed back by position.
  // `beside`: what the commit did beyond this note's text (a note made for the
  // blocks it moved, `useMoveToNewNote`). Carried by the entry, whichever
  // stack it is on, and never read here: the step hands it to its caller.
  const commitNoteData = (updater, { ownGaps = false, beside } = {}) =>
    applyCommit(updater, true, ownGaps, beside);

  // Take a change of record that came from persistence rather than from the
  // user: the filename the write actually produced. Same publication path as
  // a structural commit (pending text is already in the ref and goes out with
  // it), but no history entry, so Cmd+Z after a rename undoes the rename
  // itself instead of bouncing between the requested name and the one the
  // file got. The note becomes dirty like any change and is written once
  // more under its own name, which is then already its path.
  // `forget`: notes whose text this changes (the links that followed a
  // rename). Their undo entries are snapshots of the note with the old text;
  // stepping back to one would put it back and write it, so they go, as an
  // outside edit's do.
  const adoptNoteData = (updater, { forget } = {}) => {
    if (forget?.length) {
      const gone = new Set(forget);
      undoStack.current = undoStack.current.filter((e) => !gone.has(e.noteId));
      redoStack.current = redoStack.current.filter((e) => !gone.has(e.noteId));
      syncAvailability();
    }
    applyCommit(updater, false);
  };

  // A folder rename or move on disk changes where notes live without any of
  // them being edited. The `folder` field follows in the live data; undo
  // never restores a folder (restoreSnapshot keeps the live one), so the
  // snapshots need no rewriting. Not an edit: no history entry, nothing joins
  // the quit-flush net, and the caller (useFileSystem) tells its dirty
  // detection to ignore the update. Returns whether anything changed, so the
  // caller knows whether a render (and its external-update bookkeeping) is
  // coming.
  const remapNoteFolders = (remap) => {
    const move = (n) => {
      if (!n?.folder) return n;
      const folder = remap(n.folder);
      return folder === n.folder ? n : { ...n, folder };
    };
    const before = noteDataRef.current;
    let changed = false;
    const next = {};
    for (const [id, n] of Object.entries(before)) {
      next[id] = move(n);
      if (next[id] !== n) changed = true;
    }
    if (!changed) return false;
    cancelPendingText();
    noteDataRef.current = next;
    setNoteData(next);
    return true;
  };

  // Take the vault as the disk now holds it: the initial load, a vault
  // switch, the rebuild after an outside delete. `next` is the whole id→note
  // map that replaces the current one; the caller has already folded in any
  // note that exists only in memory (a draft, edits not yet written), taken
  // from `noteDataRef` so pending text travels with it. The ref and state
  // take it together, and a text commit still pending is cancelled: its
  // text is either in `next` or deliberately left behind, and letting it
  // fire would republish the map this call replaces. History and the
  // quit-flush net keep only the notes that still exist; an undo entry for a
  // note that is gone would otherwise write it into whatever vault is open.
  const replaceNoteData = (next) => {
    cancelPendingText();
    const keep = (e) => e.noteId in next;
    undoStack.current = undoStack.current.filter(keep);
    redoStack.current = redoStack.current.filter(keep);
    syncAvailability();
    for (const id of unflushedNotes.current) if (!(id in next)) unflushedNotes.current.delete(id);
    trace("replaceNoteData", Object.keys(next).length);
    noteDataRef.current = next;
    setNoteData(next);
  };

  // Take a note as the disk now holds it: an edit made in another program,
  // or the conflict copy the app has just written. This is the one path for a
  // change of record that did not come from the user here. The history ref
  // takes it at once, so a text commit pending for another note republishes
  // the disk version instead of the stale one the ref would otherwise have
  // carried (which marked the note dirty and wrote the old bytes back over
  // the outside edit). Pending text for the note itself is superseded: the
  // caller has either established there is none, or has moved it into a
  // conflict copy. Its undo entries describe a lineage the disk no longer
  // holds and are dropped. Nothing becomes dirty and nothing joins the
  // quit-flush net; the note is already on disk.
  const applyExternalNote = (note) => {
    const id = note.id;
    if (id === activeNoteRef.current && textFlushTimer.current) cancelPendingText();
    undoStack.current = undoStack.current.filter((e) => e.noteId !== id);
    redoStack.current = redoStack.current.filter((e) => e.noteId !== id);
    syncAvailability();
    unflushedNotes.current.delete(id);
    trace("applyExternalNote", id);
    noteDataRef.current = { ...noteDataRef.current, [id]: note };
    setNoteData((prev) => ({ ...prev, [id]: note }));
  };

  const applyCommit = (updater, recordHistory, ownGaps = false, beside) => {
    if (recordHistory) pushHistory(beside);
    cancelPendingText();
    // A structural edit ends the typing group, as an undo does: the
    // keystrokes after Enter, a paste or a checkbox are a new entry, not part
    // of the one this commit pushed.
    if (recordHistory) closeTypingGroup();
    // Apply updater to ref so it reflects both pending text changes AND this structural change
    const before = noteDataRef.current;
    noteDataRef.current = updater(before);
    if (recordHistory) {
      for (const [id, note] of Object.entries(noteDataRef.current)) {
        const previous = before[id]?.content?.blocks;
        if (!previous || !note?.content?.blocks) continue;
        const placed = ownGaps
          ? note.content.blocks
          : keepGapsInPlace(previous, note.content.blocks);
        const blocks = reconcileListEdit(previous, placed);
        if (blocks !== note.content.blocks) {
          noteDataRef.current = {
            ...noteDataRef.current,
            [id]: { ...note, content: { ...note.content, blocks } },
          };
        }
      }
    }
    // The quit/blur net records the notes this commit actually changed — not
    // the active note, which a commit about something else (discarding the
    // launch draft, renaming another row) would otherwise stamp without it
    // ever becoming dirty, so the quit flush would rewrite it untouched.
    if (noteDataRef.current !== before) {
      for (const id of Object.keys(noteDataRef.current)) {
        const note = noteDataRef.current[id];
        if (note !== before[id] && !note?._draft) unflushedNotes.current.add(id);
      }
    }
    setNoteData(noteDataRef.current);
  };

  // A draft is a note that has never held text. It ends at the keystroke
  // that first gives it a title or a character of body, and it ends in the
  // ref, so that everything reading the ref inside the commit window sees a
  // note: the switch that discards a draft, the quit flush that skips one,
  // the rebuild after an outside delete. Decided from React state, 300 ms
  // later, the draft would be discarded or skipped with its text. A draft is always the active note.
  // Text is text wherever it is typed: a paragraph, a code block, a callout's
  // title or body, a table cell. The app's own name for it is not text.
  const hasText = (n) =>
    (!isAutoNamed(n) && (n?.title || "").trim() !== "") ||
    !!n?.content?.blocks?.some(
      (b) =>
        (b.text || "").trim() !== "" ||
        (b.title || "").trim() !== "" ||
        !!b.rows?.some((row) => row.some((cell) => (cell || "").trim() !== "")),
    );
  const endDraftIfText = () => {
    const id = activeNoteRef.current;
    const n = noteDataRef.current[id];
    if (!n?._draft || !hasText(n)) return;
    const { _draft, ...note } = n;
    noteDataRef.current = { ...noteDataRef.current, [id]: note };
  };

  const commitTextChange = (updater) => {
    // Flush any pending debounced text change first so it cannot overwrite this one
    if (hasPendingFlush.current && textFlushTimer.current) {
      clearTimeout(textFlushTimer.current);
      textFlushTimer.current = null;
      hasPendingFlush.current = false;
      setNoteData(noteDataRef.current);
    }

    // A group belongs to one note. Typing in another note inside the 500ms
    // window opens that note's own group at once; without the check the
    // second note's first burst joined the first note's entry and left the
    // second with nothing to undo.
    const groupNote = activeNoteRef.current;
    if (!historyTimer.current || historyGroupNote.current !== groupNote) {
      pushHistory();
    } else {
      clearTimeout(historyTimer.current);
    }
    historyGroupNote.current = groupNote;
    historyTimer.current = setTimeout(() => {
      historyTimer.current = null;
      historyGroupNote.current = null;
    }, 500);

    // Apply to ref immediately (for reads by other handlers)
    noteDataRef.current = updater(noteDataRef.current);
    endDraftIfText();
    hasPendingFlush.current = true;
    markTextOnly(true);
    if (activeNoteRef.current) unflushedNotes.current.add(activeNoteRef.current);

    // State trails the ref by one keystroke. A keystroke while another is
    // pending publishes that one at once (above) and holds itself back; the
    // last of a burst is published 300 ms after it, in a transition. The
    // contentEditable DOM is already right, and handlers read the ref.
    if (textFlushTimer.current) clearTimeout(textFlushTimer.current);
    textFlushTimer.current = setTimeout(() => {
      textFlushTimer.current = null;
      hasPendingFlush.current = false;
      markTextOnly(false);
      trace("textcommit → setNoteData");
      startTransition(() => {
        setNoteData(noteDataRef.current);
      });
    }, 300);
  };

  // Restore a snapshot as the note's current state, for undo and redo.
  //
  // History is the editor's: a snapshot restores what the editor shows, the
  // title and the blocks, and never where the file lives. The live `folder`
  // is kept, so undoing the typing that followed a move (a drag, Move to, a
  // folder rename) cannot carry the old folder back into state and have the
  // next write relocate the file. The live draft state is kept for the same
  // reason: a note that has been written is a file, and undoing its first
  // keystroke must not make it a draft again, which the next switch would
  // discard while the file stays on disk. The caller has established the
  // note still exists: a snapshot never conjures a note that was deleted or
  // belongs to a vault no longer open.
  //
  // Two more things here are load-bearing. A text commit may still be
  // pending in `textFlushTimer`; left alone it would fire after the restore
  // and write the pre-undo text back over it, and while it is pending the
  // "text-only edit" flags tell the editor to skip its next render, which
  // would skip painting the restored text. And `noteDataRef` only syncs from
  // state when no flush is pending, so the restored data goes to the ref
  // directly, as every commit does.
  const restoreSnapshot = (noteId, snapshot) => {
    cancelPendingText();
    // Typing that resumes after an undo starts a fresh history entry.
    closeTypingGroup();
    syncGeneration.current++;
    trace("restoreSnapshot (undo/redo)", noteId);
    const live = noteDataRef.current[noteId];
    const { _draft, ...restored } = snapshot;
    if (live._draft) restored._draft = true;
    noteDataRef.current = {
      ...noteDataRef.current,
      [noteId]: { ...restored, folder: live.folder ?? null },
    };
    setNoteData(noteDataRef.current);
  };

  // The newest entry for one note, lifted out of the shared stack. Scanning
  // backwards rather than popping is what leaves every other live note's
  // history where it is; entries in front of it are not spent reaching it.
  const takeNewestFor = (stack, noteId) => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].noteId === noteId) return stack.splice(i, 1)[0];
    }
    return null;
  };

  // Undo and redo read the active note at the moment they are invoked, never
  // a rendered flag: the button may have been painted a beat before the note
  // changed. A note that is gone has no history, so nothing is restored.
  // Answers with the entry's `beside`, if it had one.
  const step = (from, to, beside) => {
    const noteId = activeNoteRef.current;
    let done;
    if (noteId && noteDataRef.current[noteId]) {
      const entry = takeNewestFor(from, noteId);
      if (entry) {
        done = entry.beside;
        const snapshot = cloneNote(noteDataRef.current[noteId]);
        to.push({ noteId, snapshot, beside: beside ?? done });
        if (to.length > 50) to.shift();
        restoreSnapshot(noteId, entry.snapshot);
      }
    }
    syncAvailability();
    return done;
  };

  const undo = () => step(undoStack.current, redoStack.current);
  // `rewrite` changes the open note's waiting redo snapshots first, and
  // `beside` replaces the entry's own: a note made again can get another name,
  // and every state still to come holds the link to it.
  const redo = ({ rewrite, beside } = {}) => {
    if (rewrite) {
      const noteId = activeNoteRef.current;
      redoStack.current = redoStack.current.map((e) =>
        e.noteId === noteId ? { ...e, snapshot: rewrite(e.snapshot) } : e,
      );
    }
    return step(redoStack.current, undoStack.current, beside);
  };
  /** What the open note's next redo did beyond its text, before it is taken. */
  const nextRedoBeside = () =>
    redoStack.current.findLast((e) => e.noteId === activeNoteRef.current)?.beside;

  return {
    canUndo,
    canRedo,
    undo,
    redo,
    nextRedoBeside,
    onActiveNoteChanged,
    commitNoteData,
    adoptNoteData,
    applyExternalNote,
    remapNoteFolders,
    replaceNoteData,
    commitTextChange,
    closeTypingGroup,
    noteDataRef,
    hasPendingFlush,
    textOnlyEdit,
    textOnlyEditForSidebar,
    textOnlyEditForEditor,
    unflushedNotes,
  };
}
