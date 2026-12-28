import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { selectedRows } from "../utils/rowSelection";
import { folderKey, noteKey, treeNoteLabel, visibleTreeRows } from "../utils/treeNav";

const NONE = new Set();

/**
 * The sidebar's selection of notes and folders, by row key (utils/treeNav).
 * Cmd/Ctrl-click toggles a row, Shift-click takes the rows from the last one
 * clicked, or from the open note when there is none; a plain click lets the
 * selection go and does what the row does.
 */
export function useMultiSelect({
  folderTree,
  sortedRootNotes,
  expanded,
  noteDataRef,
  activeNote,
  openNote,
  toggleFolder,
  // The storage location: another one's rows are never the ones selected.
  resetKey,
}) {
  const [keys, setKeys] = useState(NONE);
  const anchor = useRef(null);

  const rows = useCallback(
    () =>
      visibleTreeRows(folderTree, sortedRootNotes, expanded, (id) =>
        treeNoteLabel(noteDataRef.current[id]),
      ),
    [folderTree, sortedRootNotes, expanded, noteDataRef],
  );
  const selection = useMemo(
    () => (keys.size ? new Set(selectedRows(rows(), keys)) : NONE),
    [keys, rows],
  );

  const clearSelection = useCallback(() => {
    setKeys(NONE);
    anchor.current = null;
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the location changes
  useEffect(clearSelection, [resetKey]);

  const selectRows = useCallback((next) => setKeys(new Set(next)), []);

  /** Whether the click was the selection's; if not, the row does its own thing. */
  const pick = useCallback(
    (key, event) => {
      if (event.metaKey || event.ctrlKey) {
        const next = new Set(selection);
        if (!next.delete(key)) {
          // The newest pick stands: a selected folder it lies in is let go.
          const byKey = new Map(rows().map((row) => [row.key, row]));
          for (let up = byKey.get(key)?.parentKey; up; up = byKey.get(up)?.parentKey)
            next.delete(up);
          next.add(key);
        }
        setKeys(next);
        anchor.current = key;
        return true;
      }
      if (event.shiftKey) {
        const shown = rows().map((row) => row.key);
        // A menu, a drag or a click in the note forgets the last row clicked;
        // the open note is still lit, so the range is read from there.
        const start = shown.includes(anchor.current) ? anchor.current : noteKey(activeNote);
        const from = shown.indexOf(start);
        const to = shown.indexOf(key);
        if (from >= 0 && to >= 0) {
          setKeys(new Set(shown.slice(Math.min(from, to), Math.max(from, to) + 1)));
          return true;
        }
      }
      // A later Shift-click ranges from here (Finder's rule).
      setKeys(NONE);
      anchor.current = key;
      return false;
    },
    [selection, rows, activeNote],
  );

  const handleNoteClick = useCallback(
    (id, event) => {
      if (!pick(noteKey(id), event)) openNote(id);
    },
    [pick, openNote],
  );
  const handleFolderClick = useCallback(
    (path, event) => {
      if (!pick(folderKey(path), event)) toggleFolder(path);
    },
    [pick, toggleFolder],
  );

  return { selection, handleNoteClick, handleFolderClick, selectRows, clearSelection };
}
