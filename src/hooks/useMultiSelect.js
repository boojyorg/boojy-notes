import { useState, useCallback, useEffect, useRef } from "react";
import { treeNoteLabel, visibleTreeRows } from "../utils/treeNav";

/** What owns Escape before the selection does: a menu, a picker, a confirm. */
const OVERLAY = '[role="menu"], [role="dialog"], [role="alertdialog"]';

/** Whether a note's menu, opened on `id`, is the whole selection's. */
export const isGroup = (selectedNotes, id) => selectedNotes.size > 1 && selectedNotes.has(id);

/**
 * The notes selected in the sidebar. Two ways in: ⌘-click and Shift-click,
 * where a plain click still opens a note and lets the selection go; and Select
 * in a row's menu (`selecting`), where a plain click adds or takes away until
 * Done, Escape, an action on the selection, or the person moving on (another
 * note opened, the sidebar hidden, another location).
 */
export function useMultiSelect({
  folderTree,
  sortedRootNotes,
  expanded,
  noteData,
  noteDataRef,
  openNote,
  activeNote,
  // The pins showing: a second place a selected note can be seen.
  pinsShown,
  vaultKey,
  sidebarVisible = true,
}) {
  const [selectedNotes, setSelectedNotes] = useState(new Set());
  const [selecting, setSelecting] = useState(false);
  const lastClickedNote = useRef(null);
  const selectingRef = useRef(false);
  selectingRef.current = selecting;
  const selectedRef = useRef(selectedNotes);
  selectedRef.current = selectedNotes;

  const clearSelection = useCallback(() => {
    setSelecting(false);
    setSelectedNotes(new Set());
    lastClickedNote.current = null;
  }, []);

  /** Select in a note's menu; with no note, Select notes in a folder's. */
  const startSelecting = useCallback((noteId = null) => {
    setSelecting(true);
    setSelectedNotes(new Set(noteId ? [noteId] : []));
    lastClickedNote.current = noteId;
  }, []);

  /** A menu or drag on a note outside the selection: that note's alone. It
   *  lets a ⌘-click selection go, but never the one being picked by hand. */
  const passSelection = useCallback(() => {
    if (!selectingRef.current) clearSelection();
  }, [clearSelection]);

  /** `ids` have been acted on: the selection is over, unless they were none of it. */
  const endSelectionOf = useCallback(
    (ids) => {
      if (selectingRef.current && !ids.some((id) => selectedRef.current.has(id))) return;
      clearSelection();
    },
    [clearSelection],
  );

  const rowsShown = useCallback(
    (notes) =>
      visibleTreeRows(folderTree, sortedRootNotes, expanded, (id) => treeNoteLabel(notes[id]))
        .filter((row) => row.kind === "note")
        .map((row) => row.id),
    [folderTree, sortedRootNotes, expanded],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: moving on is the trigger
  useEffect(() => {
    if (selectingRef.current) clearSelection();
  }, [activeNote, vaultKey, sidebarVisible, clearSelection]);

  // Nothing is acted on unseen: a note whose row goes (its folder closed, the
  // note deleted elsewhere) leaves the selection, and the count with it.
  useEffect(() => {
    if (!selecting) return;
    const shown = new Set([...rowsShown(noteData), ...(pinsShown ?? [])]);
    setSelectedNotes((prev) => {
      const here = [...prev].filter((id) => noteData[id] && shown.has(id));
      return here.length === prev.size ? prev : new Set(here);
    });
  }, [selecting, rowsShown, noteData, pinsShown]);

  useEffect(() => {
    if (!selecting) return;
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(OVERLAY)) return;
      e.preventDefault();
      clearSelection();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selecting, clearSelection]);

  const handleNoteClick = useCallback(
    (noteId, event) => {
      const isMeta = event.metaKey || event.ctrlKey;

      if (event.shiftKey && !isMeta && lastClickedNote.current) {
        // Select range from anchor to target, over the rows the sidebar shows.
        const visible = rowsShown(noteDataRef.current);
        const anchorIdx = visible.indexOf(lastClickedNote.current);
        const targetIdx = visible.indexOf(noteId);
        if (anchorIdx !== -1 && targetIdx !== -1) {
          const start = Math.min(anchorIdx, targetIdx);
          const end = Math.max(anchorIdx, targetIdx);
          const range = visible.slice(start, end + 1);
          // While picking, a range adds to what is picked.
          setSelectedNotes((prev) => new Set(selecting ? [...prev, ...range] : range));
          return;
        }
        if (!selecting) return;
      }
      if (isMeta || selecting) {
        // Toggle note in/out of selection
        setSelectedNotes((prev) => {
          const next = new Set(prev);
          if (next.has(noteId)) {
            next.delete(noteId);
          } else {
            next.add(noteId);
          }
          return next;
        });
        lastClickedNote.current = noteId;
      } else {
        // Plain click: clear selection, open note, and anchor a later
        // Shift-click's range here (Finder's rule). Clearing the anchor too
        // left Shift-click after a plain click doing nothing but open.
        clearSelection();
        lastClickedNote.current = noteId;
        openNote(noteId);
      }
    },
    [rowsShown, noteDataRef, openNote, clearSelection, selecting],
  );

  return {
    selectedNotes,
    selecting,
    startSelecting,
    handleNoteClick,
    clearSelection,
    passSelection,
    endSelectionOf,
  };
}
