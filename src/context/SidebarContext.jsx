import {
  createContext,
  useState,
  useRef,
  useContext,
  useMemo,
  useEffect,
  useCallback,
} from "react";
import { useNoteData, useNoteDataActions } from "./NoteDataContext";
import { useSearch } from "../hooks/useSearch";
import { loadFromStorage } from "../utils/storage";
import { isNative } from "../utils/platform";
import { buildTree, collectPaths, pathsToTree, naturalCompare } from "../utils/sidebarTree";
import { compareNotes, sortNoteIds, SORT_RECENT } from "../utils/noteSort";
import { useNoteSort } from "../hooks/useNoteSort";
import { NEW_ROW_MS } from "../tokens/motion";
import { vaultNotes } from "../utils/vaultNotes";

const SidebarContext = createContext(null);

export function SidebarProvider({ children }) {
  const { noteData } = useNoteData();
  const { noteDataRef, textOnlyEditForSidebar } = useNoteDataActions();

  // ── State ─────────────────────────────────────────────────────────────
  const [search, setSearch] = useState("");
  const sidebarScrollRef = useRef(null);

  const [expanded, setExpanded] = useState(() => {
    const ui = (() => {
      try {
        return JSON.parse(localStorage.getItem("boojy-ui-state"));
      } catch {
        return null;
      }
    })();
    if (ui?.expanded) return ui.expanded;
    const saved = loadFromStorage();
    return saved?.expanded || {};
  });

  const [customFolders, setCustomFolders] = useState(() => {
    if (isNative) return [];
    const saved = loadFromStorage();
    return saved?.customFolders || [];
  });

  const [renamingFolder, setRenamingFolder] = useState(null);
  /**
   * The folder row just made by Duplicate folder. A copy lands beside its
   * original in alphabetical order, where it is one more row among its
   * neighbours, so for NEW_ROW_MS it wears the sidebar's own row pill and the
   * tree scrolls it into view: the feedback is the thing itself, not a message
   * about it. New folder needs none of this — its rename field is already the
   * cue. A second copy takes the mark from the first; folders moved together
   * are marked together.
   */
  const [newFolders, setNewFolders] = useState(() => new Set());
  /**
   * The note rows that just landed somewhere by Move to… or a drag made in
   * the path's popup: the same pill for the same beat, because a
   * moved note lands in the sort's order among its new neighbours exactly as
   * a copied folder does. One mark at a time; a new one takes it.
   */
  const [newNotes, setNewNotes] = useState(() => new Set());
  const newRowTimer = useRef(null);
  const markNewRows = useCallback(({ folders = [], notes = [] } = {}) => {
    if (newRowTimer.current) clearTimeout(newRowTimer.current);
    setNewFolders(new Set(folders));
    setNewNotes(new Set(notes));
    newRowTimer.current = setTimeout(() => {
      setNewFolders(new Set());
      setNewNotes(new Set());
    }, NEW_ROW_MS);
  }, []);
  const markNewFolder = useCallback((path) => markNewRows({ folders: [path] }), [markNewRows]);
  useEffect(() => () => clearTimeout(newRowTimer.current), []);
  // Note id whose sidebar row is showing the inline rename input (the note
  // counterpart of renamingFolder — same grammar, same input treatment).
  const [renamingNote, setRenamingNote] = useState(null);

  // The one ordering source for every note list in the panel.
  const { sortMode, setSortMode, editedAt, markEdited } = useNoteSort();

  // ── Search ────────────────────────────────────────────────────────────
  const {
    searchResults,
    search: runSearch,
    flushSearch,
    clearSearch,
    tagFilter,
    setTagFilter,
    folderFilter,
    setFolderFilter,
    tags,
  } = useSearch(noteData);

  // The palette's query, run debounced.
  useEffect(() => {
    runSearch(search);
  }, [search, runSearch]);

  // ── Derived data ──────────────────────────────────────────────────────
  const prevSidebarResult = useRef(null);
  const { derivedRootNotes, folderNoteMap } = useMemo(() => {
    // O(1) bail-out: text-only edits never change folders, drafts, or note membership
    if (textOnlyEditForSidebar.current && prevSidebarResult.current) {
      textOnlyEditForSidebar.current = false;
      return prevSidebarResult.current;
    }
    textOnlyEditForSidebar.current = false;
    const roots = [];
    const map = {};
    for (const [id, n] of Object.entries(vaultNotes(noteData))) {
      if (n._draft) continue; // Hide drafts from sidebar
      if (n.folder) {
        if (!map[n.folder]) map[n.folder] = [];
        map[n.folder].push(id);
      } else {
        roots.push(id);
      }
    }
    const result = { derivedRootNotes: roots, folderNoteMap: map };
    prevSidebarResult.current = result;
    return result;
  }, [noteData]);

  const { allFolders, knownPaths } = useMemo(() => {
    const allPaths = new Set([...customFolders, ...Object.keys(folderNoteMap)]);
    const folders = pathsToTree([...allPaths]);
    const paths = new Set(collectPaths(folders));
    return { allFolders: folders, knownPaths: paths };
  }, [customFolders, folderNoteMap]);

  // Alphabetical mode can't care when a note was edited, so it must not rebuild
  // the tree every time one is. Only recency subscribes to the timestamps.
  const sortSignal = sortMode === SORT_RECENT ? editedAt : null;

  const { folderTree, sortedRootNotes } = useMemo(() => {
    // Titles come from the ref, not from `noteData` in the dep list: depending
    // on the store directly would rebuild the whole tree on every keystroke and
    // undo the text-only bail-out above. Anything that can change a *title*
    // also changes folderNoteMap/derivedRootNotes identity, so this stays fresh.
    const compare = compareNotes(sortMode, noteDataRef.current, sortSignal || {});
    const sortNotes = (ids) => sortNoteIds(ids, compare);
    const tree = [...buildTree(allFolders, folderNoteMap, sortNotes)].sort((a, b) =>
      naturalCompare(a.name, b.name),
    );
    return { folderTree: tree, sortedRootNotes: sortNotes(derivedRootNotes) };
  }, [allFolders, folderNoteMap, derivedRootNotes, sortMode, sortSignal, noteDataRef]);

  const folderList = useMemo(() => [...knownPaths].sort(), [knownPaths]);

  // ── Context value ─────────────────────────────────────────────────────
  const value = useMemo(
    () => ({
      search,
      setSearch,
      sidebarScrollRef,
      expanded,
      setExpanded,
      customFolders,
      setCustomFolders,
      renamingFolder,
      setRenamingFolder,
      renamingNote,
      setRenamingNote,
      newFolders,
      newNotes,
      markNewFolder,
      markNewRows,
      searchResults,
      flushSearch,
      clearSearch,
      tagFilter,
      setTagFilter,
      folderFilter,
      setFolderFilter,
      tags,
      folderTree,
      sortedRootNotes,
      folderList,
      sortMode,
      setSortMode,
      markEdited,
      // When each note was last edited this session (Version History's Now).
      editedAt,
    }),
    [
      editedAt,
      search,
      expanded,
      customFolders,
      renamingFolder,
      renamingNote,
      newFolders,
      newNotes,
      markNewFolder,
      markNewRows,
      searchResults,
      flushSearch,
      clearSearch,
      tagFilter,
      setTagFilter,
      folderFilter,
      setFolderFilter,
      tags,
      folderTree,
      sortedRootNotes,
      folderList,
      sortMode,
      setSortMode,
      markEdited,
    ],
  );

  return <SidebarContext.Provider value={value}>{children}</SidebarContext.Provider>;
}

export function useSidebar() {
  const ctx = useContext(SidebarContext);
  if (!ctx) throw new Error("useSidebar must be used within SidebarProvider");
  return ctx;
}
