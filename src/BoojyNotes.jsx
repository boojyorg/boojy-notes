import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { fontStack } from "./tokens/typography";
import WindowStrip from "./components/WindowStrip";
import { useWindowResizing } from "./hooks/useWindowResizing";
import { belowItem, selectedIds } from "./utils/blockRun";
import { changedBlockIds } from "./utils/blockIds";
import { useNoteData, useNoteDataActions } from "./context/NoteDataContext";
import { useSettings } from "./context/SettingsContext";
import { useLayout, useSourceView } from "./context/LayoutContext";
import { PANEL_MS, panelTransition } from "./tokens/motion";
import { useSidebar } from "./context/SidebarContext";
import { useFileSystem } from "./hooks/useFileSystem";
import { useOffloadedNote } from "./hooks/useOffloadedNote";
import { useOverlays } from "./hooks/useOverlays";
import { useQuitFlush } from "./hooks/useQuitFlush";
import { useActiveNote } from "./hooks/useActiveNote";
import { useNoteCrud } from "./hooks/useNoteCrud";
import { useBlockOperations } from "./hooks/useBlockOperations";
import { useInlineFormatting } from "./hooks/useInlineFormatting";
import { useBlockDrag } from "./hooks/useBlockDrag";
import { useSidebarDrag } from "./hooks/useSidebarDrag";
import { useMultiSelect } from "./hooks/useMultiSelect";
import { useEditorHandlers } from "./hooks/useEditorHandlers";
import { useTheme } from "./hooks/useTheme";
import { Z } from "./constants/zIndex";
import { SIDEBAR_GRAB_OVERLAP, SIDEBAR_GRAB_W, SIDEBAR_HANDLE_W, TOUCH } from "./constants/layout";
import { paintHandles } from "./hooks/usePanelResize";
const SettingsModal = React.lazy(() => import("./components/settings/SettingsModal"));
const PhoneSettings = React.lazy(() => import("./phone/PhoneSettings"));
const SetupDialog = React.lazy(() => import("./components/settings/SetupDialog"));
const ConnectDialog = React.lazy(() => import("./components/settings/ConnectDialog"));
import ContextMenu from "./components/ContextMenu";
import PathTreeMenu from "./components/PathTreeMenu";
import FolderStylePicker from "./components/FolderStylePicker";
import { itemCount, sharedParent, topLevel } from "./utils/rowSelection";
import { folderKey } from "./utils/treeNav";
import SlashMenu from "./components/SlashMenu";
import LinkPicker from "./components/LinkPicker";
import TagMenu from "./components/TagMenu";
import Sidebar from "./components/Sidebar";
import { EditorProvider } from "./context/EditorContext";
import EditorArea from "./components/EditorArea";
import GlobalStyles from "./components/GlobalStyles";
import Toast from "./components/Toast";
import EditorChrome from "./components/EditorChrome";
import ConfirmDialog from "./components/ConfirmDialog";
import { toastPersists, useToast } from "./hooks/useToast";
import { useSavePoint } from "./hooks/useSavePoint";
import { useSetupFocus } from "./hooks/useSetupFocus";
import { useUpdateReadyToast } from "./hooks/useUpdateReadyToast";
import { useVersionHistory } from "./hooks/useVersionHistory";
import { useMoveFootnotes } from "./hooks/useMoveFootnotes";
import { useMoveToNewNote } from "./hooks/useMoveToNewNote";
import VersionHistoryList from "./components/VersionHistoryList";
import { versionMoment, versionTime } from "./utils/versionTime";
import UiScaleChip from "./components/UiScaleChip";
import TextFieldMenu from "./components/TextFieldMenu";
import { indentSpan, useAppKeyboard } from "./hooks/useAppKeyboard";
import { useAppPersistence } from "./hooks/useAppPersistence";
import { useNoteStats, wordsIn } from "./hooks/useNoteStats";
import { useDocumentTitle } from "./hooks/useDocumentTitle";
import { useResolvedTitle } from "./hooks/useResolvedTitle";
import { useLinksFollow } from "./hooks/useLinksFollow";
import {
  caretLength,
  caretOffsetAt,
  focusTitleEnd,
  getCaretOffset,
  nameInView,
  placeCaret,
} from "./utils/domHelpers";
import { binnedToast, deletionPrompt, trashedToast } from "./utils/deletionPrompt";
import { useDeletedNotice } from "./hooks/useDeletedNotice";
import { useRecentlyDeleted } from "./hooks/useRecentlyDeleted";
import { usePhoneStorage } from "./phone/usePhoneStorage";
import { settingsPageToOpen } from "./phone/reopenSettings";
import { firstConnectPage } from "./phone/startConnect";
import { useSyncStatus } from "./hooks/useSyncStatus";
import { useStartShown } from "./phone/startShown";
import RecentlyDeletedMenu from "./components/RecentlyDeletedMenu";
import { useSearchNavigation } from "./hooks/useSearchNavigation";
import SearchPalette from "./components/SearchPalette";
import { readRecents, recordRecent } from "./utils/recentNotes";
import { cloudProvider, removeLocationPrompt } from "./utils/storageLocations";
import { connectionOf } from "./utils/syncWords";
import { useTagHandlers } from "./hooks/useTagHandlers";
import { useWikilinkHandlers } from "./hooks/useWikilinkHandlers";
import { removeLinkElement, useLinkPicker } from "./hooks/useLinkPicker";
import { describeWikilink } from "./utils/linkDescription";
import { describeFootnote, ownFootnoteRef, refLabel } from "./utils/footnoteTarget";
import { canWriteFootnoteFor } from "./utils/footnoteDraft";
import { FOOTNOTE_REF_CLASS } from "./utils/footnotes";
import { linkTargetIn } from "./utils/embedTarget";
import { useEditorFocusUX } from "./hooks/useEditorFocusUX";
import { hasWindowStrip, isElectron, isPhone, isWeb, keyBarInWeb } from "./utils/platform";
import { usePinned } from "./hooks/usePinned";
import { useFolderStyles } from "./hooks/useFolderStyles";
import { FolderStylesContext } from "./context/FolderStylesContext";
import { STATUS_BAR_H, drawnScale } from "./utils/uiScale";
import { usePhoneScreens } from "./phone/usePhoneScreens";
import { toastFoot } from "./phone/HomeChrome";
import { useDeletedReturn } from "./phone/useDeletedReturn";
import DeletedNoteBar from "./phone/DeletedNoteBar";
import PhoneKeyBar from "./components/PhoneKeyBar";
import { SLASH_COMMANDS } from "./constants/data";
import { getAPI } from "./services/apiProvider";
import { fileFromHistoryKey, fileHistoryKey, useNoteHistory } from "./hooks/useNoteHistory";
import { useOpenRequests } from "./hooks/useOpenRequests";
import { useFileView } from "./hooks/useFileView";
import { AttachmentFolder, OutsideFolder } from "./hooks/useAttachment";
import { fileLinkTarget, pageLink } from "./utils/fileView";
import { blocksToMarkdown } from "./utils/markdown";
import { wholeBlocksCopy } from "./utils/clipboardCopy";
import { ancestorFolders, parentFolder, withinFolder, baseName } from "./utils/vaultPath";
import { recencyOf } from "./utils/noteSort";

export default function BoojyNotes() {
  const { theme } = useTheme();
  const { toasts, showToast, dismissToast, holdToast, updateToast } = useToast();

  // ── Contexts ───────────────────────────────────────────────────────
  const { noteData } = useNoteData();
  const {
    syncGeneration,
    activeNoteRef,
    undo: stepBack,
    redo: stepForward,
    nextRedoBeside,
    canUndo,
    canRedo,
    onActiveNoteChanged,
    commitNoteData,
    adoptNoteData,
    applyExternalNote,
    remapNoteFolders,
    replaceNoteData,
    commitTextChange,
    noteDataRef,
    textOnlyEdit,
    textOnlyEditForEditor,
    unflushedNotes,
  } = useNoteDataActions();

  const { uiScale, setUiScale, settingsOpen, setSettingsOpen, settingsPage, openLocations } =
    useSettings();

  const {
    sidebarWidth,
    sidebarVisible,
    revealSidebar,
    hideSidebar,
    toggleSidebar,
    pauseSourceView,
    accentColor,
    sidebarHandles,
    isDragging,
    startDrag,
  } = useLayout();

  const {
    search,
    setSearch,
    setTagFilter,
    setFolderFilter,
    sidebarScrollRef,
    expanded,
    setExpanded,
    customFolders,
    setCustomFolders,
    setRenamingFolder,
    setRenamingNote,
    markNewFolder,
    markNewRows,
    folderTree,
    sortedRootNotes,
    markEdited,
    editedAt,
  } = useSidebar();

  const {
    ctxMenu,
    setCtxMenu,
    slashMenu,
    setSlashMenu,
    slashMenuRef,
    wikilinkMenu,
    setWikilinkMenu,
    wikilinkMenuRef,
    tagMenu,
    setTagMenu,
    tagMenuRef,
    confirmState,
    requestConfirm,
    resolveConfirm,
  } = useOverlays();

  // ── State ──────────────────────────────────────────────────────────
  // Navigation state: one active note. Opening a note replaces the current one.
  const { activeNote, setActiveNote: setActiveNoteRaw } = useActiveNote();
  const [sourceView] = useSourceView(activeNote);
  // On the phone a note is a screen of its own: opening one shows it, and
  // losing the open note (deleted, the vault switched) goes back to Home. A
  // launch restores the note without passing here, so the app opens on Home;
  // the draft made when nothing is open passes `show: false` for the same reason.
  const setActiveNote = useCallback(
    (id, { show = true } = {}) => {
      setActiveNoteRaw(id);
      if (isPhone && show) (id ? hideSidebar : revealSidebar)();
    },
    [setActiveNoteRaw, hideSidebar, revealSidebar],
  );

  const [editorFadeIn, setEditorFadeIn] = useState(false);

  // Keep document + native window title in sync with the active note
  useDocumentTitle(activeNote, noteData[activeNote]?.title);

  const [, forceRender] = useState(0);
  const [toolbarState, setToolbarState] = useState(null);

  // ── Refs ────────────────────────────────────────────────────────────
  const blockRefs = useRef({});
  const editorRef = useRef(null);
  const titleRef = useRef(null);
  const focusBlockId = useRef(null);
  const focusCursorPos = useRef(null);
  const mouseIsDown = useRef(false);
  const editorScrollRef = useRef(null);

  // ── Sync activeNoteRef from context ─────────────────────────────────
  activeNoteRef.current = activeNote;

  // Undo and redo belong to the open note, so history is told when that
  // changes: it closes the previous note's typing group and re-reads what
  // the newly open note has to undo. The ref above is already the new id.
  // Navigation is not an edit and nothing is pushed or dropped.
  useEffect(() => {
    onActiveNoteChanged();
  }, [activeNote, onActiveNoteChanged]);

  // A persisted note's title is its filename: when a write lands under
  // another basename, the title follows it, in state and in the title field.
  const { onTitleResolved, settleTitle } = useResolvedTitle({
    activeNoteRef,
    noteDataRef,
    adoptNoteData,
  });

  // Links follow a rename or a move the app wrote, once the name has settled:
  // after the write, and when the caret leaves the name field.
  const {
    onNoteWritten,
    onNoteRenamed,
    onOutsideMove,
    settle: settleLinks,
  } = useLinksFollow({
    noteDataRef,
    adoptNoteData,
    unflushedNotes,
    activeNoteRef,
    syncGeneration,
    showToast,
  });
  const settleLinksOnClose = useCallback(() => settleLinks({ final: true }), [settleLinks]);
  const settleNames = useCallback(() => {
    settleTitle();
    settleLinks();
  }, [settleTitle, settleLinks]);

  // The open note's file was deleted outside the app (useFileSystem). Handled
  // below, once Recently Deleted is wired up and the editor has moved off it.
  const [deletedOutside, setDeletedOutside] = useState(null);
  const onOpenNoteDeleted = useCallback((deleted) => setDeletedOutside(deleted), []);
  // A note opened from outside every location whose file went (useFileSystem):
  // edits pending were written back; with none, it left the app.
  const onOutsideNoteGone = useCallback(
    ({ title, writtenBack }) =>
      showToast(
        writtenBack
          ? `"${title}" was deleted or moved outside Boojy Notes. Your unsaved edits were written back to it.`
          : `"${title}" was deleted or moved outside Boojy Notes, so it was closed.`,
        "notice",
      ),
    [showToast],
  );

  // EditorArea's answer to the open note taking a version from disk: it
  // closes what was aimed at text that changed (useRef, filled by EditorArea).
  const outsideChangeRef = useRef(null);

  // The block the editor's caret is in, if the editor holds it.
  const caretBlockId = useCallback(() => {
    const sel = window.getSelection();
    const node = sel?.rangeCount ? sel.anchorNode : null;
    const blockEl = (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.(
      "[data-block-id]",
    );
    const blockId = blockEl?.getAttribute("data-block-id");
    const el = blockId ? blockRefs.current[blockId] : null;
    return el && editorRef.current?.contains(el) ? blockId : null;
  }, []);

  // The open note is about to take a version from disk. Blocks that are still
  // there keep their ids and the caret is painted back in its own; a caret
  // whose block is gone moves to the start of the block now in its place,
  // else the next keystroke would open a paragraph at the note's end. Only
  // while the editor holds the caret: a rescue never takes focus.
  const onOpenNoteFromDisk = useCallback(
    (before, after) => {
      outsideChangeRef.current?.(changedBlockIds(before?.content?.blocks, after?.content?.blocks));
      const blockId = caretBlockId();
      const blocks = after?.content?.blocks;
      if (!blockId || !blocks?.length || blocks.some((b) => b.id === blockId)) return;
      const index = before?.content?.blocks?.findIndex((b) => b.id === blockId) ?? -1;
      if (index < 0) return;
      focusBlockId.current = blocks[Math.min(index, blocks.length - 1)].id;
      focusCursorPos.current = 0;
    },
    [caretBlockId],
  );

  // The open note changed on disk while edits were pending, and the local
  // version has just been saved as a conflict copy. Continue in the copy: it
  // keeps the note's block ids, so the caret's block and offset carry over
  // through the focus refs the note switch consumes.
  const onExternalConflict = useCallback(
    ({ title, copyId, copyTitle, active = true }) => {
      // The note on screen continues in its copy, caret carried over. A note
      // the user has left keeps its copy as a sidebar row: the toast says so,
      // and nothing jumps away from what they are reading.
      if (active) {
        const blockId = caretBlockId();
        if (blockId) {
          focusBlockId.current = blockId;
          focusCursorPos.current = Math.max(0, getCaretOffset(blockRefs.current[blockId]));
        }
        // The copy is the open note from now, not from the render: the note's
        // blocks have just become the outside version's, so a keystroke in
        // between, read against them, found no block and was cancelled. The
        // copy holds the blocks on screen.
        activeNoteRef.current = copyId;
        setActiveNote(copyId);
      }
      showToast(
        active
          ? `"${title}" changed outside Boojy Notes. You're editing your version in "${copyTitle}"; the outside version is in "${title}".`
          : `"${title}" changed outside Boojy Notes. Your edits were kept in "${copyTitle}"; the outside version is in "${title}".`,
        "notice",
      );
    },
    [setActiveNote, showToast, caretBlockId],
  );

  // ── External hooks ──────────────────────────────────────────────────
  const {
    notesDir,
    loading: fsLoading,
    changeNotesDir,
    vaults,
    forgetVault,
    renameVault,
    otherFiles,
    trashFile,
    refreshVaults,
    addVault,
    flushAll,
    saveNote,
    settleForRestart,
    downloadOffloaded,
    rereadNote,
    openOutside,
    folderOps,
    takeNoteFromDisk,
    forgetTrashed,
  } = useFileSystem(noteData, setCustomFolders, syncGeneration, showToast, {
    unflushedNotes,
    latestNoteDataRef: noteDataRef,
    activeNoteRef,
    applyExternalNote,
    adoptNoteData,
    replaceNoteData,
    onExternalConflict,
    onOpenNoteFromDisk,
    onOpenNoteDeleted,
    onOutsideNoteGone,
    onNotesEdited: markEdited,
    onTitleResolved,
    onNoteWritten,
    onNoteRenamed,
    onOutsideMove,
    onNamesWritten: settleLinks,
    remapNoteFolders,
  });
  useQuitFlush(flushAll, settleLinksOnClose);
  useUpdateReadyToast({ showToast, flushAll });
  const savePoint = useSavePoint({
    activeNote,
    activeNoteRef,
    saveNote,
    toasts,
    showToast,
    updateToast,
    holdToast,
  });
  const versionHistory = useVersionHistory({
    activeNote,
    activeNoteRef,
    noteDataRef,
    saveNote,
    commitNoteData,
    syncGeneration,
    pauseSourceView,
    showToast,
    requestConfirm,
  });
  const { moveFootnotes, canMoveFootnotes } = useMoveFootnotes({
    noteDataRef,
    activeNoteRef,
    flushAll,
    commitNoteData,
    syncGeneration,
    showToast,
  });
  // Move to new note…, and the app's undo and redo: an undo of a move takes
  // its note back too, so every undo and redo goes through here.
  const moveToNote = useMoveToNewNote({
    noteDataRef,
    activeNoteRef,
    unflushedNotes,
    syncGeneration,
    otherFiles,
    flushAll,
    commitNoteData,
    adoptNoteData,
    takeNoteFromDisk,
    forgetTrashed,
    undo: stepBack,
    redo: stepForward,
    nextRedoBeside,
    onMoved: ({ linkId, link, note: made, folder }) => {
      setSelectedBlockId(null);
      focusBlockId.current = linkId;
      focusCursorPos.current = link.length;
      // Beside this note its row is in reach; in a folder chosen for it, shown.
      if (folder === undefined) markNewRows({ notes: [made.id] });
      else moveRef.current?.revealInSidebar(folder, { notes: [made.id] });
    },
    showToast,
  });
  const { undo, redo } = moveToNote;
  // Dropbox sync: Home's on the phone, the locations' on the desktop; null
  // where the app offers none.
  const [searchOpen, setSearchOpen] = useState(false);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const sync = useSyncStatus({
    showToast,
    dismissToast,
    openSettings: settingsOpen && settingsPage === "locations" ? undefined : openLocations,
    onConnectLeft: openLocations,
    findNotes: (words) => {
      setSettingsOpen(false);
      setTagFilter(null);
      setSearch(words);
      openSearch();
    },
  });
  // A desktop connect has the screen to itself: what began it stands aside.
  const connecting = !isPhone && !!(sync?.joining || sync?.choosing || sync?.confirming);
  const connectDropbox = sync?.connect;
  // Where the phone keeps its notes, for its Settings page.
  const phoneStorage = usePhoneStorage({ showToast, settleForRestart });
  // A start that opens on Settings has its page loaded already: no frame of Home first.
  const [PhoneSettingsPage] = useState(() => settingsPageToOpen() ?? PhoneSettings);
  // A first run that chose Dropbox starts under this; Settings, open, puts up its own.
  const FirstConnectPage = firstConnectPage();
  const [binOpen, setBinOpen] = useState(false);
  const recentlyDeleted = useRecentlyDeleted({
    notesDir,
    takeNoteFromDisk,
    markNewRows,
    requestConfirm,
    listOpen: binOpen,
  });
  const { preview: deletedPreview, closePreview: closeDeletedPreview } = recentlyDeleted;
  const showDeletedNotice = useDeletedNotice({
    items: recentlyDeleted.items,
    showToast,
    dismissToast,
  });
  // The note the shell's commands act on (the ···, the menu bar, every key):
  // none while a deleted note stands in the open one's place, or Pin, Delete
  // and Undo would change a note that is not on screen.
  const commandNote = deletedPreview ? null : activeNote;
  // A menu or a past version of the open note's that was up as the preview came.
  const showingDeleted = !!deletedPreview;
  const closeVersionHistory = versionHistory.close;
  React.useLayoutEffect(() => {
    if (!showingDeleted) return;
    setCtxMenu((m) => (m?.type === "header" || m?.type === "viewed-file" ? null : m));
    closeVersionHistory();
  }, [showingDeleted, setCtxMenu, closeVersionHistory]);
  // The bar at the foot of the phone's note (Restore, or the formatting bar;
  // never both), which the toasts stand above.
  const [footBarH, setFootBarH] = useState(0);
  // Another note opened (or a new one) ends the look at a deleted one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the open note is the trigger
  useEffect(() => closeDeletedPreview(), [activeNote, closeDeletedPreview]);
  const deletedReturn = useDeletedReturn({
    previewing: !!deletedPreview,
    homeShowing: sidebarVisible,
    activeNote,
    showHome: revealSidebar,
    showNote: hideSidebar,
    setListOpen: setBinOpen,
    closePreview: closeDeletedPreview,
  });
  // Restored from its own preview: opened, since it was being looked at.
  const restoreDeleted = useCallback(
    async (id) => {
      const viewing = deletedPreview?.item.id === id;
      const undo = viewing ? deletedReturn.restoring() : () => {};
      if (!(await recentlyDeleted.restore(id))) {
        undo();
        return;
      }
      if (!viewing) return;
      setBinOpen(false);
      setActiveNote(id);
    },
    [deletedPreview, deletedReturn.restoring, recentlyDeleted.restore, setActiveNote],
  );
  // For a notice's Restore, which runs long after it was made: the preview
  // it finds then decides whether the note opens.
  const restoreDeletedRef = useRef(restoreDeleted);
  restoreDeletedRef.current = restoreDeleted;
  const viewDeleted = useCallback(
    (item) => {
      versionHistory.close();
      deletedReturn.chose();
      recentlyDeleted.view(item);
    },
    [versionHistory.close, deletedReturn.chose, recentlyDeleted.view],
  );
  // The bin's menu stands beside its row: with the sidebar gone, it goes too.
  useEffect(() => {
    if (!sidebarVisible) setBinOpen(false);
  }, [sidebarVisible]);
  // The open note deleted outside the app. With pending edits it is being
  // written back, and the notice says so. Otherwise its last text, kept in
  // Recently Deleted, stands read-only in its place with a notice whose
  // Restore puts it back (never over a file that has taken its name). The
  // preview waits for the editor to move off the note: a note opening ends a
  // preview, and the draft that takes the note's place is one.
  useEffect(() => {
    const deleted = deletedOutside;
    if (!deleted) return;
    const title = deleted.title || "Untitled";
    if (deleted.writtenBack) {
      setDeletedOutside(null);
      showToast(
        `"${title}" was deleted outside Boojy Notes while you were editing it. Your version was saved again.`,
        "notice",
      );
      return;
    }
    if (!activeNote || activeNote === deleted.id) return;
    setDeletedOutside(null);
    (async () => {
      const text = await getAPI()?.readDeletedNote?.(deleted.id);
      if (text == null) {
        showToast(`"${title}" was deleted outside Boojy Notes.`, "notice");
        return;
      }
      viewDeleted({ id: deleted.id, name: title, folder: deleted.folder ?? "", at: Date.now() });
      showDeletedNotice(deleted.id, title, () => restoreDeletedRef.current(deleted.id));
    })();
  }, [deletedOutside, activeNote, showToast, showDeletedNotice, viewDeleted]);

  const openRecentlyDeleted = useCallback(() => {
    if (sidebarVisible) setBinOpen(true);
    else {
      revealSidebar();
      setTimeout(() => setBinOpen(true), PANEL_MS);
    }
  }, [sidebarVisible, revealSidebar]);
  // What floats at the foot of the editor (toasts, the scale chip) starts
  // past the sidebar; the phone's Home is the whole screen, never beside it.
  const besideSidebar = !isPhone && sidebarVisible ? sidebarWidth : 0;
  const pastShown = versionHistory.state.selected
    ? versionHistory.state.versions.find((v) => v.id === versionHistory.state.selected)
    : null;
  // Storage locations (electron/vaults.ts; code calls one a vault). The
  // sidebar's menu switches at once, since nothing moves; adding, removing
  // and revealing are Settings', where Manage storage locations… lands.
  const switchVault = useCallback((dir) => changeNotesDir(dir), [changeNotesDir]);
  const revealVaultAt = useCallback((dir) => getAPI()?.revealVault?.(dir), []);
  // Settings lists the locations as they are now: one may have gone since.
  useEffect(() => {
    if (settingsOpen) refreshVaults();
  }, [settingsOpen, refreshVaults]);
  // Remove location… asks first, saying what stays where. The open location
  // can go too: the app always needs one, so it switches to the first other
  // that is there, then removes; with none, the row offers no Remove. A
  // switch that fails removes nothing: the app never forgets where it is.
  const removeVault = useCallback(
    async (vault) => {
      const next = vault.current ? vaults.find((v) => !v.current && v.exists) : null;
      if (vault.current && !next) return;
      if (
        !(await requestConfirm(
          removeLocationPrompt({ ...vault, sync: connectionOf(vault, sync) }, next),
        ))
      )
        return;
      if (next && !(await changeNotesDir(next.path))) return;
      await forgetVault(vault.path);
    },
    [vaults, sync, requestConfirm, changeNotesDir, forgetVault],
  );
  // Add location's Dropbox: a folder for it on this computer, then the sign-in.
  const addDropboxLocation = useCallback(async () => {
    if ((await addVault(true)) === "open") connectDropbox?.("added");
  }, [addVault, connectDropbox]);
  // A file that is not a note, by its vault-relative path: opened in its own
  // app, shown in Finder, or moved to the Trash at once with a toast, as a
  // single note is.
  const openOtherFile = useCallback((rel) => getAPI()?.openPath?.(rel), []);
  const revealOtherFile = useCallback((rel) => getAPI()?.showItemInFolder?.(rel), []);
  const trashOtherFile = useCallback(
    async (rel) => {
      if (await trashFile(rel)) {
        showToast(trashedToast(baseName(rel)), "done", { icon: "trash" });
      }
    },
    [trashFile, showToast],
  );
  // A file that is not a note, shown in the note's place (a PDF, a picture,
  // or a card saying it can't be): no note is open while it is, so every
  // note command (Format, Rename, ⌘S, Version History) already has nothing
  // to act on. Opening a note, or switching storage location, ends it.
  const [openFile, setOpenFile] = useState(null);
  const fileSeq = useRef(0);
  // The note you were in when you turned to a file, and where its cursor
  // was (block and visible offset; none if the cursor was elsewhere): Link
  // Page in Note puts a page's link back there.
  const leftNoteRef = useRef(null);
  const [leftNoteId, setLeftNoteId] = useState(null);
  const showFile = useCallback(
    (rel, page = null) => {
      const left = activeNote ? noteDataRef.current[activeNote] : null;
      if (left && !left._draft) {
        const sel = window.getSelection();
        const node = sel?.rangeCount ? sel.anchorNode : null;
        const el = node && editorRef.current?.contains(node) ? node : null;
        const block = (el?.nodeType === Node.ELEMENT_NODE ? el : el?.parentElement)?.closest(
          "[data-block-id]",
        );
        leftNoteRef.current = {
          id: activeNote,
          blockId: block?.getAttribute("data-block-id") ?? null,
          offset: block ? Math.max(0, getCaretOffset(block)) : null,
        };
        setLeftNoteId(activeNote);
      }
      setActiveNote(null);
      setOpenFile({ rel, page, seq: ++fileSeq.current });
    },
    [setActiveNote, activeNote, noteDataRef, editorRef],
  );
  useEffect(() => {
    if (activeNote) setOpenFile(null);
  }, [activeNote]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a switch of storage location is the trigger
  useEffect(() => setOpenFile(null), [notesDir]);
  // Gone from the vault (deleted, or moved in Finder): it leaves the note's place.
  useEffect(() => {
    if (openFile && !otherFiles.some((f) => f.path === openFile.rel)) setOpenFile(null);
  }, [openFile, otherFiles]);
  // A note opened takes the place at once; the file is let go an effect later,
  // so for that one render the note wins (its name field must mount then).
  const fileView = useFileView(activeNote ? null : openFile, notesDir || "");
  const viewedRel = fileView?.rel ?? null;
  const copyText = useCallback(
    async (text, said) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(said, "done");
      } catch {}
    },
    [showToast],
  );
  // Link Page in Note: back to the note left for this file, the page's link
  // put where its cursor was (else at the end of its last line), the way the
  // link picker writes one: a link element in the DOM, read back as typing.
  const pendingLinkRef = useRef(null);
  const leftNoteName =
    leftNoteId && noteData[leftNoteId] ? noteData[leftNoteId].title || "Untitled" : null;
  const linkPageInNote = useCallback(
    (page) => {
      const left = leftNoteRef.current;
      if (!viewedRel || !left || !noteDataRef.current[left.id]) return;
      pendingLinkRef.current = {
        ...left,
        target: `${fileLinkTarget(viewedRel, otherFiles)}#page=${page}`,
      };
      setActiveNote(left.id);
    },
    [viewedRel, otherFiles, noteDataRef, setActiveNote],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: the note opened is the trigger; the rest is read when it paints
  useEffect(() => {
    const p = pendingLinkRef.current;
    if (!p || p.id !== activeNote) return;
    pendingLinkRef.current = null;
    // Once the note's blocks have painted.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const blocks = noteDataRef.current[p.id]?.content?.blocks ?? [];
        let el = p.blockId ? blockRefs.current[p.blockId] : null;
        let offset = p.offset ?? 0;
        if (!el?.isContentEditable) {
          const last = [...blocks]
            .reverse()
            .find((b) => blockRefs.current[b.id]?.isContentEditable);
          el = last ? blockRefs.current[last.id] : null;
          offset = el ? caretLength(el) : 0;
        }
        if (!el) return;
        editorRef.current?.focus({ preventScroll: true });
        placeCaret(el, Math.min(offset, caretLength(el)));
        const sel = window.getSelection();
        if (!sel?.rangeCount) return;
        const range = sel.getRangeAt(0);
        const before =
          range.startContainer.nodeType === Node.TEXT_NODE
            ? (range.startContainer.textContent ?? "").slice(0, range.startOffset)
            : "";
        const link = document.createElement("span");
        link.className = "wikilink";
        link.setAttribute("data-target", p.target);
        link.textContent = p.target;
        range.insertNode(link);
        // A word just before the cursor keeps a space between it and the link.
        if (before && !/\s$/.test(before)) link.before(document.createTextNode(" "));
        const after = document.createRange();
        after.setStartAfter(link);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
        const pos = caretOffsetAt(el, after.startContainer, after.startOffset);
        reReadBlockFromDom();
        if (pos >= 0) placeCaret(el, pos);
      }),
    );
  }, [activeNote]);

  // ··· on a viewed file: its own app, its folder, its path, a link to the
  // page in view (a PDF), putting that link in the note you came from, the Trash.
  const viewedFileMenu = useMemo(() => {
    if (!viewedRel) return null;
    const sep = notesDir?.includes("\\") ? "\\" : "/";
    return {
      openDefault: () => openOtherFile(viewedRel),
      reveal: () => revealOtherFile(viewedRel),
      copyPath: () =>
        copyText(`${notesDir}${sep}${viewedRel.split("/").join(sep)}`, "Copied the file’s path"),
      copyPageLink:
        fileView.kind === "pdf"
          ? () =>
              copyText(
                pageLink(viewedRel, fileView.page, otherFiles),
                `Copied a link to page ${fileView.page}`,
              )
          : null,
      trash: () => trashOtherFile(viewedRel),
      // The PDF's right-click (PdfActions) and ···'s Link Page in Note.
      copy: copyText,
      pageLink: (n) => pageLink(viewedRel, n, otherFiles),
      linkInNote: fileView.kind === "pdf" && leftNoteName ? linkPageInNote : null,
      linkNoteName: leftNoteName,
      page: fileView.page,
    };
  }, [
    viewedRel,
    fileView?.kind,
    fileView?.page,
    notesDir,
    otherFiles,
    copyText,
    openOtherFile,
    revealOtherFile,
    trashOtherFile,
    leftNoteName,
    linkPageInNote,
  ]);

  // ── First-run setup ──────────────────────────────────────────────────
  // Shown on a new install, and after a reinstall the Windows installer
  // marked (the main process decides; an existing user's config is settled
  // before the window exists), or again from Settings → Locations. Every way
  // out saves the choice on screen and puts the caret in the empty draft's
  // name, if that is what is open. Nothing is written until the first keystroke.
  const [firstRun, setFirstRun] = useState(false);
  const [setupFolderExists, setSetupFolderExists] = useState(false);
  const [freshInstall, setFreshInstall] = useState(false);
  useEffect(() => {
    if (!isElectron || !window.electronAPI?.getSetupState) return;
    let cancelled = false;
    window.electronAPI.getSetupState().then((state) => {
      if (cancelled || !state?.firstRun) return;
      setSetupFolderExists(state.folderExists);
      setFreshInstall(state.fresh);
      setFirstRun(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const showWelcome = useCallback(() => {
    setSetupFolderExists(!!vaults.find((v) => v.current)?.exists);
    setFreshInstall(false);
    setSettingsOpen(false);
    setFirstRun(true);
  }, [vaults, setSettingsOpen]);
  const chooseFolderInSetup = useCallback(async () => {
    const chosen = await changeNotesDir();
    // A chosen folder is a real one: its path can show it from now on.
    if (chosen) setSetupFolderExists(true);
    return chosen;
  }, [changeNotesDir]);
  const openFolderInSetup = useCallback(
    async (dir) => {
      const opened = await changeNotesDir(dir);
      if (opened) setSetupFolderExists(true);
      return opened;
    },
    [changeNotesDir],
  );
  const requestSetupFocus = useSetupFocus({
    noteData,
    activeNote,
    noteDataRef,
    activeNoteRef,
    titleRef,
  });
  const finishSetup = useCallback(async () => {
    const placeFocus = requestSetupFocus();
    setFirstRun(false);
    try {
      await window.electronAPI?.completeSetup?.();
    } catch (err) {
      console.error("completeSetup failed", err);
    }
    placeFocus();
  }, [requestSetupFocus]);
  const toggle = useCallback((n) => setExpanded((p) => ({ ...p, [n]: !p[n] })), [setExpanded]);

  // Start renaming a note where the user can see it: the sidebar row swaps to
  // an inline input (same grammar as folder rename). Only when the sidebar is
  // hidden — e.g. Rename from the editor's ··· with the panel collapsed — does
  // it fall back to the note's name in the editor, caret at the end (no
  // select-all wash), the row's if the page's has scrolled away.
  const startNoteRename = useCallback(
    (id) => {
      // A note from outside every location has no row: its name is the path's.
      if (sidebarVisible && !noteDataRef.current[id]?.outside) {
        setRenamingNote(id);
        return;
      }
      setActiveNote(id);
      setTimeout(() => {
        focusTitleEnd(nameInView());
      }, 60);
    },
    [sidebarVisible, setRenamingNote, setActiveNote, noteDataRef],
  );
  const {
    createNote,
    startNote,
    deleteNote,
    duplicateNote: duplicateNoteRaw,
    renameNote,
    renameFolder,
    moveFolder,
    deleteFolder,
    createFolder,
    createNamedFolder,
    duplicateFolder,
    createDraftNote,
    discardDraft,
  } = useNoteCrud({
    commitNoteData,
    noteDataRef,
    setActiveNote,
    activeNote,
    setCustomFolders,
    customFolders,
    setExpanded,
    titleRef,
    setRenamingFolder,
    markNewFolder,
    folderOps,
    onError: showToast,
  });
  // Duplicate (the ··· menus, ⇧⌘D, File → Duplicate): the copy opens under
  // the original's name, selected whole in the name field, since renaming it
  // is nearly always next. Left as it is, the write names the file by the
  // clash rule (`Name-2`) and the field adopts it on blur. The toast says it
  // happened: for that moment the copy's name is the original's.
  const duplicateNote = useCallback(
    (id) => {
      const name = noteDataRef.current[id]?.title || "Untitled";
      const copy = duplicateNoteRaw(id);
      if (!copy) return copy;
      showToast(`Duplicated ${name}`, "done");
      setTimeout(() => {
        const el = titleRef.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }, 60);
      return copy;
    },
    [duplicateNoteRaw, noteDataRef, showToast],
  );
  // The editor's block operations and handlers go to EditorArea whole, through
  // EditorContext; the root names only those it also uses itself.
  const blockOps = useBlockOperations({
    commitNoteData,
    commitTextChange,
    blockRefs,
    focusBlockId,
    focusCursorPos,
    onError: showToast,
    noteDataRef,
  });
  const { updateBlockText, insertBlockAfter, deleteBlock, indentBlockRange, setBlockKind } =
    blockOps;

  // The whole-block selection (utils/blockRun): the block it started on and
  // the one Shift last reached; the grip's drag reads it through the ref.
  const [blockSelection, setBlockSelection] = useState(null);
  // A window resize follows the hand; only a sidebar toggle eases.
  useWindowResizing();

  // Copy text (the ··· menus, File → Copy Text): the note as its Markdown,
  // the file's own spelling, and as HTML for apps that take formatting.
  const copyNoteText = useCallback(
    async (id) => {
      // A note whose file cannot be read as text has none here to copy.
      if (noteDataRef.current[id]?.unreadable) return;
      const blocks = noteDataRef.current[id]?.content?.blocks ?? [];
      const text = blocksToMarkdown(blocks);
      const { html } = wholeBlocksCopy(blocks, 0, blocks.length - 1).payload;
      const api = getAPI();
      let ok = false;
      try {
        if (api?.copyTextToClipboard) ok = await api.copyTextToClipboard({ text, html });
        else {
          await navigator.clipboard.writeText(text);
          ok = true;
        }
      } catch {
        ok = false;
      }
      if (ok) showToast("Copied to clipboard", "done");
      else showToast("Couldn't copy the note's text", "error");
    },
    [noteDataRef, showToast],
  );
  const blockSelectionRef = useRef(null);
  blockSelectionRef.current = blockSelection;
  const setSelectedBlockId = useCallback(
    (id) => setBlockSelection(id ? { anchor: id, head: id } : null),
    [],
  );
  const selectBlockRun = useCallback((anchor, head) => setBlockSelection({ anchor, head }), []);

  // The link picker (useLinkPicker, below): Cmd+K and the toolbar's Link
  // reach it through this ref, because the format hook is made first.
  const linkPickerRef = useRef(null);
  const openLinkEditor = useCallback(() => linkPickerRef.current?.openFromSelection(), []);
  const getLinkContextRef = useRef(null);

  const { applyFormat, detectActiveFormats, reReadBlockFromDom, getLinkContext } =
    useInlineFormatting({
      blockRefs,
      editorRef,
      noteDataRef,
      activeNote,
      updateBlockText,
      setToolbarState,
      onOpenLinkEditor: openLinkEditor,
    });
  getLinkContextRef.current = getLinkContext;

  const { blockDrag, startHandleDrag, cancelBlockDrag, holdDrag } = useBlockDrag({
    noteDataRef,
    activeNoteRef,
    commitNoteData,
    blockRefs,
    editorRef,
    editorScrollRef,
    setToolbarState,
    blockSelectionRef,
  });
  const selectionRef = useRef(null);
  const clearSelectionRef = useRef(null);
  // Read by the paste handler (frozen at mount) to paint wikilinks when it
  // repaints a block directly; filled below once useWikilinkHandlers runs.
  const noteTitleSetRef = useRef(null);
  // The drag's moves are the app's own (`moveItems`, defined below
  // with the selection it clears), read through a ref at drop
  // time; the hook's handlers are made once.
  const moveRef = useRef(null);
  const { sidebarDrag, handleSidebarPointerDown, cancelSidebarDrag, rowTouch } = useSidebarDrag({
    noteDataRef,
    moveItems: (items, folder, opts) => moveRef.current?.moveItems(items, folder, opts),
    placePin: (id, before) => moveRef.current?.placePin(id, before),
    sidebarScrollRef,
    selectionRef,
    clearSelectionRef: clearSelectionRef,
    setFolderOpen: (path, open) =>
      setExpanded((prev) => (!!prev[path] === open ? prev : { ...prev, [path]: open })),
  });
  const editorHandlers = useEditorHandlers({
    noteDataRef,
    noteTitleSetRef,
    activeNoteRef,
    commitNoteData,
    blockRefs,
    editorRef,
    focusBlockId,
    focusCursorPos,
    slashMenuRef,
    setSlashMenu,
    wikilinkMenuRef,
    setWikilinkMenu,
    tagMenuRef,
    setTagMenu,
    syncGeneration,
    updateBlockText,
    insertBlockAfter,
    openCodeBlock: blockOps.openCodeBlock,
    openMathBlock: blockOps.openMathBlock,
    openDivider: blockOps.openDivider,
    deleteBlock,
    saveAndInsertFiles: blockOps.saveAndInsertFiles,
    reReadBlockFromDom,
    applyFormat,
    mouseIsDown,
    updateBlockIndent: blockOps.updateBlockIndent,
    indentBlockRange,
    moveBlock: blockOps.moveBlock,
    checkTodos: blockOps.checkTodos,
    selectBlock: setSelectedBlockId,
    selectBlockRun,
    onError: showToast,
  });
  // Search-result navigation (clear multi-select on search; scroll + highlight on open)
  // The desktop search palette (Cmd+P). Closing clears the shared search
  // state so the sidebar tree, filtered behind the scrim, comes back whole.
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearch("");
    setTagFilter(null);
    setFolderFilter(null);
  }, [setSearch, setTagFilter, setFolderFilter]);

  // The notes opened most recently, for the palette's empty state: recorded
  // per vault as the active note changes, read when the palette opens. A
  // separate list, never a timestamp on the note (the sort's rule).
  const recentKey = notesDir || "web";
  // This location's pinned notes, and the one toggle for the menus, ⇧⌘P and
  // File → Pin or Unpin (hooks/usePinned.ts).
  const { pinned, togglePin: toggleNotePin, setPins, placePin } = usePinned(notesDir || "web");
  // Its folders' icons and colours, and the folder whose picker is open
  // ({ path, anchor }: where its menu stood).
  const { folderStyles, styleFolder } = useFolderStyles(notesDir || "web", (message) =>
    showToast(message, "error"),
  );
  const [stylePicker, setStylePicker] = useState(null);
  useEffect(() => {
    if (activeNote) recordRecent(recentKey, activeNote);
  }, [activeNote, recentKey]);
  const recentIds = useMemo(
    () => (searchOpen ? readRecents(recentKey) : []),
    [searchOpen, recentKey],
  );
  const { handleSearchResultOpen } = useSearchNavigation({
    search,
    clearSelectionRef,
    blockRefs,
    accentColor,
    openNote: setActiveNote,
  });

  // ── Effects ─────────────────────────────────────────────────────────
  // Editor fade-in
  useEffect(() => {
    setEditorFadeIn(false);
    setSelectedBlockId(null);
    const t = setTimeout(() => setEditorFadeIn(true), 30);
    return () => clearTimeout(t);
  }, [activeNote]);

  // The scale's own feedback: a shortcut says what it changed the scale to,
  // Shift+Cmd+0 included, and a press at either end of the range answers with the
  // scale it is on. Settings' own control needs none of this — the figure is
  // beside the buttons — so only the keyboard path raises it.
  const [scaleHint, setScaleHint] = useState(null);
  const hideScaleHint = useCallback(() => setScaleHint(null), []);
  const setUiScaleByKey = useCallback(
    (next) => {
      setUiScale(next);
      setScaleHint({ at: Date.now(), scale: next });
    },
    [setUiScale],
  );

  useAppPersistence({
    activeNote,
    expanded,
    noteData,
    customFolders,
    showToast,
  });

  // Registered once. Both cancel functions read the drag's own state through
  // refs (useBlockDrag keys its restore by the note the drag started in), so
  // the mount-time capture is safe — don't hand them anything render-bound.
  useEffect(() => {
    // Unconditional: each cancel handles the inactive case itself, and a
    // press on the grip (or a held sidebar row) that never became a drag
    // still holds window listeners. Guarded on `.active`, a press followed
    // by Cmd-Tab would leave them, and the next pointer movement would start
    // a phantom drag with no button down.
    const onBlur = () => {
      cancelBlockDrag();
      cancelSidebarDrag();
    };
    const onVisChange = () => {
      if (document.hidden) onBlur();
    };
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisChange);
    };
  }, []);

  // Floating-toolbar positioning + focus/caret placement
  useEditorFocusUX({
    activeNote,
    editorRef,
    editorScrollRef,
    blockRefs,
    focusBlockId,
    focusCursorPos,
    noteDataRef,
    setToolbarState,
    mouseIsDown,
  });

  // The phone: Back and a launch after Android closed the app (src/phone/).
  usePhoneScreens({
    onNote: isPhone && !sidebarVisible,
    loaded: !fsLoading,
    showHome: revealSidebar,
    showNote: useCallback(() => {
      const open = noteDataRef.current[activeNote];
      if (open && !open._draft) hideSidebar({ motion: false });
    }, [noteDataRef, activeNote, hideSidebar]),
    closeCaretMenus: () => {
      if (!slashMenu && !wikilinkMenu && !tagMenu) return false;
      setSlashMenu(null);
      setWikilinkMenu(null);
      setTagMenu(null);
      return true;
    },
  });

  // The phone's bar above the keyboard: a table, a code block or a divider
  // at the caret's block, as the slash menu makes them. An empty line becomes
  // the block; under a line of text it goes after the line's list item and
  // the items nested under it (`belowItem`). One commit, one undo, either way.
  const caretBlockIndex = () => {
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    const id = el?.closest?.("[data-editor] [data-block-id]")?.getAttribute("data-block-id");
    const blocks = noteDataRef.current[activeNote]?.content?.blocks ?? [];
    return id ? blocks.findIndex((b) => b.id === id) : -1;
  };
  const insertHere = (id) => {
    const index = caretBlockIndex();
    if (index < 0) return;
    const blocks = noteDataRef.current[activeNote].content.blocks;
    const block = blocks[index];
    const command = SLASH_COMMANDS.find((c) => c.id === id);
    const empty = block.type === "p" && !block.text;
    editorHandlers.executeSlashCommand(
      activeNote,
      index,
      command,
      empty ? {} : { at: belowItem(blocks, index) },
    );
  };

  useStartShown(isPhone, fsLoading);

  // ── Ghost note (draft) effects ────────────────────────────────────────
  useEffect(() => {
    if (fsLoading) return;
    if (activeNote && !noteData[activeNote]) {
      setActiveNote(null);
    }
  }, [fsLoading, noteData, activeNote]);

  // No note open means a draft to type into, except while a file stands in
  // the note's place: it is what is open then.
  useEffect(() => {
    if (fsLoading) return;
    if (activeNote || openFile) return;
    createDraftNote();
  }, [activeNote, fsLoading, openFile]);

  // A draft ends at the keystroke that first gives it text (useHistory's
  // commitTextChange), never here on state: read 300 ms late, the discard
  // below and the quit flush saw a draft and lost the text.
  const prevActiveRef = useRef(null);
  useEffect(() => {
    const prevId = prevActiveRef.current;
    prevActiveRef.current = activeNote;
    if (prevId && prevId !== activeNote && noteDataRef.current[prevId]?._draft) {
      discardDraft(prevId);
    }
  }, [activeNote]);

  // ── Derived data ────────────────────────────────────────────────────
  const note = activeNote ? noteData[activeNote] : null;
  const offloadedNote = useOffloadedNote(activeNote, !!note?.offloaded, downloadOffloaded);
  const offloaded = useMemo(
    () => offloadedNote && { ...offloadedNote, provider: cloudProvider(notesDir) },
    [offloadedNote, notesDir],
  );
  // A note whose file cannot be opened as text: what the editor shows in its
  // place, and the three ways on (the file's own app, its folder, a re-read).
  const unreadableReason = note?.unreadable ?? null;
  const unreadable = useMemo(() => {
    if (!unreadableReason || !activeNote) return null;
    if (isPhone) return { reason: unreadableReason };
    const n = noteDataRef.current[activeNote];
    const rel = `${n?.folder ? `${n.folder}/` : ""}${n?.title}.md`;
    return {
      reason: unreadableReason,
      openFile: () => openOtherFile(rel),
      revealFile: () => revealOtherFile(rel),
      retry: () => rereadNote(activeNote),
    };
  }, [unreadableReason, activeNote, noteDataRef, openOtherFile, revealOtherFile, rereadNote]);
  const { wordCount } = useNoteStats(note?.content?.blocks);

  // Wikilink wiring (title set, click/select)
  const openLinkFixerRef = useRef(null);
  // The editor's heading-link moves (EditorArea) and the history, which is
  // made further down (useNoteHistory).
  const headingNavRef = useRef(null);
  const noteHistoryRef = useRef(null);
  const {
    noteTitleSet,
    handleWikilinkClick,
    handleVaultLinkClick,
    handleWikilinkSelect,
    openFileInPlace,
  } = useWikilinkHandlers({
    noteData,
    noteDataRef,
    activeNote,
    headingNavRef,
    noteHistoryRef,
    textOnlyEdit,
    openNote: setActiveNote,
    wikilinkMenuRef,
    setWikilinkMenu,
    syncGeneration,
    commitNoteData,
    focusBlockId,
    focusCursorPos,
    showToast,
    openLinkFixerRef,
    otherFiles,
    showFile,
  });
  noteTitleSetRef.current = noteTitleSet;

  // The link picker: one popover for an address and a note alike.
  const linkPicker = useLinkPicker({
    noteData,
    noteDataRef,
    activeNoteRef,
    editorRef,
    getLinkContextRef,
    reReadBlockFromDom,
    createNote,
    wikilinkMenu,
    setWikilinkMenu,
    handleWikilinkSelect,
    blockRefs,
  });
  linkPickerRef.current = linkPicker;
  openLinkFixerRef.current = linkPicker.openForLink;
  const removeLink = useCallback(
    (el) => {
      removeLinkElement(el);
      reReadBlockFromDom();
    },
    [reReadBlockFromDom],
  );
  // What the chip says a link points at: the URL, or where a wikilink goes
  // (utils/linkDescription), a missing note, heading or block said; a
  // footnote reference's definition (utils/footnoteTarget).
  const describeLink = useCallback(
    (el) => {
      if (el.tagName === "A") {
        const url = el.getAttribute("data-url") || el.getAttribute("href");
        return url ? { label: url } : null;
      }
      if (el.classList.contains(FOOTNOTE_REF_CLASS)) {
        // One in an embed is the embedded note's: no chip.
        if (!ownFootnoteRef(el)) return null;
        const blocks = noteDataRef.current[activeNoteRef.current]?.content?.blocks ?? [];
        return describeFootnote(blocks, refLabel(el.textContent || ""), canWriteFootnoteFor(el));
      }
      return describeWikilink(linkTargetIn(el), noteDataRef.current, activeNoteRef.current);
    },
    [noteDataRef, activeNoteRef],
  );

  // Tag interactions (sidebar filter on click; token-replace + caret restore on select)
  const { handleTagClick, handleTagSelect } = useTagHandlers({
    setSearch,
    setTagFilter,
    openSearch,
    tagMenuRef,
    noteDataRef,
    blockRefs,
    noteTitleSetRef,
    commitNoteData,
    syncGeneration,
    focusBlockId,
    focusCursorPos,
    setTagMenu,
  });

  // ── Multi-select ────────────────────────────────────────────────────
  const { selection, handleNoteClick, handleFolderClick, selectRows, clearSelection } =
    useMultiSelect({
      folderTree,
      sortedRootNotes,
      expanded,
      noteDataRef,
      activeNote,
      openNote: setActiveNote,
      toggleFolder: toggle,
      resetKey: notesDir,
    });

  selectionRef.current = selection;
  clearSelectionRef.current = clearSelection;

  // The row a menu was opened from, one of several selected or not.
  const menuRowType = ctxMenu?.rowType ?? ctxMenu?.type;

  // The foot of a note's ··· menu (the header's, or one row's): its length and
  // when it was last edited, by the sort's own clock (`recencyOf`). A note
  // whose text is not here (offloaded, unreadable) has no count; one with no
  // file yet (a draft) has no time.
  const menuNote =
    (ctxMenu?.type === "header" || ctxMenu?.type === "note") && ctxMenu.id
      ? noteData[ctxMenu.id]
      : null;
  const menuFooter = menuNote
    ? {
        words:
          menuNote.offloaded || menuNote.unreadable
            ? null
            : ctxMenu.id === activeNote
              ? wordCount
              : wordsIn(menuNote.content?.blocks),
        editedAt: menuNote._draft ? null : recencyOf(ctxMenu.id, noteData, editedAt) || null,
      }
    : null;

  // Deletion asks only when it should, in words that say what happens
  // (utils/deletionPrompt owns the wording). Desktop moves a note's file to the
  // OS Trash: a single note goes at once with a quiet toast; a folder or a bulk
  // selection asks first. The folder on disk and any file in it that is not a
  // note are never touched. Web deletion is permanent, so every kind asks.
  const askBeforeDeleting = useCallback(
    async (kind, ctx) => {
      const prompt = deletionPrompt(kind, { ...ctx, isWeb, isPhone });
      return prompt ? requestConfirm(prompt) : true;
    },
    [requestConfirm],
  );

  const confirmDeleteNote = useCallback(
    async (id) => {
      const note = noteDataRef.current?.[id];
      if (!(await askBeforeDeleting("note", { count: 1, name: note?.title }))) return false;
      // A deleted note is unpinned; Undo puts its pin back where it stood (a
      // later restore from Recently Deleted does not).
      const at = pinned.indexOf(id);
      const pinBefore = at < 0 ? undefined : (pinned[at + 1] ?? null);
      deleteNote(id);
      if (recentlyDeleted.available)
        showToast(binnedToast(note?.title), "done", {
          icon: "trash",
          // The note's file goes to the Trash on the next write; Undo waits for
          // that, then puts it back where it was.
          action: {
            label: "Undo",
            run: async () => {
              await flushAll();
              const back = await recentlyDeleted.restore(id);
              if (back && pinBefore !== undefined) placePin(id, pinBefore);
            },
          },
        });
      else if (!isWeb) showToast(trashedToast(note?.title), "done", { icon: "trash" });
      return true;
    },
    [
      deleteNote,
      askBeforeDeleting,
      noteDataRef,
      showToast,
      recentlyDeleted.available,
      recentlyDeleted.restore,
      flushAll,
      pinned,
      placePin,
    ],
  );

  const countNotesIn = useCallback(
    (folderPath) =>
      Object.values(noteDataRef.current || {}).filter(
        (n) => n.folder && withinFolder(n.folder, folderPath),
      ).length,
    [noteDataRef],
  );
  const confirmDeleteFolder = useCallback(
    async (folderPath) => {
      const count = countNotesIn(folderPath);
      const name = baseName(folderPath);
      if (!(await askBeforeDeleting("folder", { count, name }))) return;
      deleteFolder(folderPath);
    },
    [deleteFolder, askBeforeDeleting, countNotesIn],
  );

  // The sidebar's selection: always asked about, the notes inside its folders
  // counted, once each. The title counts the rows selected.
  const confirmDeleteItems = useCallback(
    async (items) => {
      const { notes, folders } = topLevel(items, noteDataRef.current);
      const inside = folders.reduce((sum, path) => sum + countNotesIn(path), 0);
      const count = notes.length + inside;
      const ctx = { count, inside, folders: items.folders.length, selected: itemCount(items) };
      if (!(await askBeforeDeleting("bulk", ctx))) return;
      for (const path of folders) deleteFolder(path);
      for (const id of notes) deleteNote(id);
      clearSelection();
    },
    [deleteNote, deleteFolder, clearSelection, askBeforeDeleting, countNotesIn, noteDataRef],
  );

  // ── Moving, from wherever it was asked ──────────────────────────────
  // Move to… (every menu), a drag in the sidebar and a drag in the path's
  // popup end here. Where the thing landed is shown, not
  // announced: the destination and the folders above it open in the sidebar
  // and the moved rows wear the row pill for a beat (`markNewRows`), if the
  // sidebar is showing; a hidden sidebar keeps the state and is never
  // reopened for it. A drag made in the sidebar itself skips the reveal —
  // the pointer is already on the destination.
  const revealInSidebar = useCallback(
    (folder, rows) => {
      const open = folder ? [...ancestorFolders(folder), folder] : [];
      if (open.length > 0)
        setExpanded((prev) => {
          if (open.every((f) => prev[f])) return prev;
          const next = { ...prev };
          for (const f of open) next[f] = true;
          return next;
        });
      markNewRows(rows);
    },
    [setExpanded, markNewRows],
  );
  // A note opened from Finder or a launch opens as a click on its row does,
  // its folders opened in the sidebar.
  useOpenRequests(!fsLoading, {
    notesDir,
    switchVault,
    openOutside,
    adopt: takeNoteFromDisk,
    openNote: (id) => {
      setActiveNote(id);
      revealInSidebar(noteDataRef.current[id]?.folder ?? null);
    },
    notify: (message, kind) => showToast(message, kind),
  });
  // The phone's path crumb: Home, with the open note's folders open so its
  // row (held, as the open note's always is) shows under the folder tapped.
  const showFolder = useCallback(() => {
    revealSidebar();
    revealInSidebar(noteDataRef.current[activeNote]?.folder ?? null);
    requestAnimationFrame(() =>
      document.querySelector(`[data-note-id="${activeNote}"]`)?.scrollIntoView({ block: "center" }),
    );
  }, [revealSidebar, revealInSidebar, noteDataRef, activeNote]);
  const moveItems = useCallback(
    async (items, folder, { reveal = true } = {}) => {
      const { notes, folders } = topLevel(items, noteDataRef.current);
      const dest = folder || null;
      if (dest && folders.some((path) => withinFolder(dest, path))) return;
      clearSelection();
      // Only what actually changes place is written or lit; a note dropped on
      // the folder it is in stays exactly as it was, pending edits included.
      const moving = notes.filter(
        (id) => noteDataRef.current[id] && (noteDataRef.current[id].folder || null) !== dest,
      );
      // A location is a change of record, adopted without an undo entry; undo
      // never moves a file (see restoreSnapshot in useHistory). The notes go
      // first: a folder's move writes everything pending before it renames,
      // and the change it then takes from the disk is never written.
      if (moving.length > 0)
        adoptNoteData((prev) => {
          const next = { ...prev };
          for (const id of moving) if (next[id]) next[id] = { ...next[id], folder: dest };
          return next;
        });
      // One directory at a time. The disk names each one's final path (a
      // de-duplicated name), so the reveal waits for the answers; one that
      // could not move is said (useNoteCrud), and stays selected.
      const landed = [];
      const failed = [];
      for (const path of folders) {
        if (parentFolder(path) === dest) continue;
        const at = await moveFolder(path, dest);
        if (at) landed.push(at);
        else failed.push(folderKey(path));
      }
      if (reveal && moving.length + landed.length > 0)
        revealInSidebar(dest, { notes: moving, folders: landed });
      if (failed.length > 0 && notes.length + folders.length > 1) selectRows(failed);
    },
    [noteDataRef, adoptNoteData, moveFolder, clearSelection, selectRows, revealInSidebar],
  );
  moveRef.current = { moveItems, placePin, revealInSidebar };

  // New folder with 3 items: named first, so a cancel makes nothing. It is
  // made where the selected rows are, or at the root when they are apart.
  const newFolderWith = async (items) => {
    const parent = sharedParent(items, noteDataRef.current) ?? null;
    const name = await requestConfirm({
      title: `New folder with ${itemCount(items)}`,
      message: parent ? `In “${baseName(parent)}”` : undefined,
      field: { label: "Folder name" },
      confirmLabel: "Create",
    });
    if (!name) return;
    const path = await createNamedFolder(parent, name);
    if (path) await moveItems(items, path);
  };
  // The Move to… picker: what is being moved and where the menu that asked
  // for it stood. `subject` is `{ notes, folders }`.
  const [movePicker, setMovePicker] = useState(null);
  const openMovePicker = useCallback((subject, anchor) => setMovePicker({ subject, anchor }), []);

  // The shell's keys and the application menu: one set of commands.
  const openFindRef = useRef(null);
  // Show Markdown / Show Formatted: EditorArea's switch, which reads the
  // caret's place on the way (the ··· menu, View, ⌘/ and the lit `</>`).
  const switchViewRef = useRef(null);
  // Edit → Duplicate Block: EditorArea's ⌘D.
  const blockActionsRef = useRef(null);
  const toggleSourceView = useCallback(() => {
    // The menus a keystroke opened under the caret (`/`, `[[`, `#`) belong to
    // the view being left; left open, the slash menu stood over the Markdown
    // view and was still there on the way back.
    setSlashMenu(null);
    setWikilinkMenu(null);
    setTagMenu(null);
    switchViewRef.current?.();
  }, [setSlashMenu, setWikilinkMenu, setTagMenu]);
  // ⌘O: the sidebar's vault menu, from the keyboard. A hidden sidebar is
  // shown first and the menu asked for once it has slid in.
  const [vaultMenuRequest, setVaultMenuRequest] = useState(0);
  const openVaultMenu = useCallback(() => {
    if (!isElectron) return;
    if (sidebarVisible) setVaultMenuRequest((n) => n + 1);
    else {
      revealSidebar();
      setTimeout(() => setVaultMenuRequest((n) => n + 1), PANEL_MS);
    }
  }, [sidebarVisible, revealSidebar]);
  // ⌘[ / ⌘]: back and forward through the notes opened, per storage location.
  const noteHistory = useNoteHistory({
    current: activeNote || (openFile ? fileHistoryKey(openFile.rel) : null),
    open: (key) => {
      const rel = fileFromHistoryKey(key);
      if (rel) showFile(rel);
      else setActiveNote(key);
    },
    restoreHere: (place) => headingNavRef.current?.applyPlace(place),
    placeNow: () => headingNavRef.current?.place() ?? null,
    exists: (key) => {
      const rel = fileFromHistoryKey(key);
      return rel ? otherFiles.some((f) => f.path === rel) : !!noteDataRef.current[key];
    },
    resetKey: notesDir,
  });
  noteHistoryRef.current = noteHistory;

  const blockSelectionIds = () =>
    selectedIds(noteDataRef.current[activeNote]?.content?.blocks ?? [], blockSelectionRef.current);
  // Move Footnotes to Bottom acts on the note itself, never on a past version,
  // a deleted note's preview or a note whose text is not here.
  const footnotesMovable =
    !versionHistory.state.past && !deletedPreview && !offloaded && !unreadable;
  const commandFile = deletedPreview ? null : viewedFileMenu;
  useAppKeyboard({
    activeNote: commandNote,
    noteData,
    uiScale,
    blockDrag,
    sidebarDrag,
    titleRef,
    // Undo reads the open note itself, so it is held back here.
    undo: deletedPreview ? () => {} : undo,
    redo: deletedPreview ? () => {} : redo,
    createNote,
    createFolder,
    clearRowSelection: selection.size > 0 ? clearSelection : undefined,
    revealSidebar,
    toggleSidebar,
    openSearch,
    openSettings: () => setSettingsOpen(true),
    setUiScale: setUiScaleByKey,
    cancelBlockDrag,
    cancelSidebarDrag,
    canUndo: canUndo && !deletedPreview,
    canRedo: canRedo && !deletedPreview,
    renameNote: startNoteRename,
    duplicateNote,
    moveNote: openMovePicker,
    deleteNote: confirmDeleteNote,
    applyFormat,
    setBlockKind,
    duplicateBlocks: () => blockActionsRef.current?.duplicate(),
    copyNoteText,
    togglePin: toggleNotePin,
    blockSelectionIds,
    updateBlockIndent: blockOps.updateBlockIndent,
    indentBlockRange,
    moveBlock: blockOps.moveBlock,
    checkTodos: blockOps.checkTodos,
    insertFootnote: editorHandlers.insertFootnote,
    canInsertFootnote: editorHandlers.canInsertFootnote,
    moveFootnotes: footnotesMovable ? moveFootnotes : undefined,
    updateTableRows: blockOps.updateTableRows,
    openFind: (mode) => openFindRef.current?.(mode),
    detectActiveFormats,
    sidebarVisible,
    toggleSourceView,
    sourceView,
    openVaultMenu,
    savePoint,
    // Not kept for a note opened from outside every location (the ··· says so).
    openVersionHistory: () => {
      if (!noteDataRef.current[activeNoteRef.current]?.outside) versionHistory.open();
    },
    openRecentlyDeleted: recentlyDeleted.available ? openRecentlyDeleted : undefined,
    goBack: noteHistory.back,
    goForward: noteHistory.forward,
    linkPageInNote: commandFile?.linkInNote
      ? () => commandFile.linkInNote(commandFile.page)
      : undefined,
    linkPageTo: commandFile?.linkInNote ? commandFile.linkNoteName : null,
    canBack: noteHistory.canBack,
    canForward: noteHistory.canForward,
  });
  const closeMovePicker = useCallback(() => setMovePicker(null), []);
  const pickTarget = React.useMemo(() => {
    if (!movePicker) return null;
    const { notes = [], folders = [] } = movePicker.subject;
    const one = folders[0] ? baseName(folders[0]) : noteData[notes[0]]?.title || "Untitled";
    return {
      label:
        notes.length + folders.length === 1
          ? `Move “${one}” to`
          : `Move ${itemCount(movePicker.subject)} to`,
      // Spread over more than one folder, the picker ticks nothing.
      current: sharedParent(movePicker.subject, noteData),
      excluded: folders,
      onPick: (folder) => moveItems(movePicker.subject, folder),
    };
  }, [movePicker, noteData, moveItems]);

  // The sidebar's divider, desktop only and only while the sidebar shows
  // (collapsed, its fill left a hairline down the window's left edge). On
  // Windows and Linux a second piece continues it up through the strip; the
  // pieces share one hover and one drag through `sidebarHandles`.
  const sidebarHandle = (slot, style) => (
    <div
      ref={(el) => {
        // Assign null on unmount too, so the hover handlers don't restyle a
        // detached node once the sidebar collapses.
        sidebarHandles.current[slot] = el;
      }}
      data-testid="sidebar-divider"
      onMouseDown={startDrag}
      style={{
        position: "relative",
        zIndex: Z.SIDEBAR_DIVIDER,
        // The line itself; hover and drag repaint only this element.
        background: theme.BG.divider,
        transition: "background var(--motion-fast)",
        ...style,
      }}
      onMouseEnter={() => {
        // Neutral, never accent: the handle is chrome, and the accent is
        // reserved for identity/focus/markers. The line darkens and takes a
        // second pixel; the col-resize cursor announces the affordance.
        if (!isDragging.current) {
          paintHandles(sidebarHandles.current, theme.sidebarHandle.hover, true);
        }
      }}
      onMouseLeave={() => {
        if (!isDragging.current) {
          paintHandles(sidebarHandles.current, theme.BG.divider, false);
        }
      }}
    >
      {/* The grab area: wider than the line, invisible. */}
      <div
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: -SIDEBAR_GRAB_OVERLAP,
          width: SIDEBAR_GRAB_W,
          cursor: "col-resize",
        }}
      />
    </div>
  );

  // ── Render ──────────────────────────────────────────────────────────
  const app = (
    <div
      data-testid="app-ground"
      className="theme-fade"
      style={{
        width: "100%",
        height: `${10000 / drawnScale(uiScale)}vh`,
        // The phone's app starts below Android's status bar, which stands on
        // the ground of the screen shown: Home's, or the note's sheet.
        ...(isPhone && { boxSizing: "border-box", paddingTop: STATUS_BAR_H }),
        background: isPhone
          ? sidebarVisible
            ? theme.BG.standard
            : theme.BG.editor
          : theme.BG.darkest,
        display: "flex",
        flexDirection: "column",
        fontFamily: fontStack,
        color: theme.TEXT.primary,
        overflow: "hidden",
        fontSize: 13,
        transition: `background-color ${theme.transitionMs}ms ease, color ${theme.transitionMs}ms ease`,
      }}
    >
      {/* The page's first Tab stop, shown only while focused (.skip-link). */}
      <a href="#main-content" className="skip-link" style={{ zIndex: Z.ERROR_BOUNDARY }}>
        Skip to content
      </a>

      {/* Windows and Linux: the menu and the window buttons, over the app's own row. */}
      {hasWindowStrip && (
        <WindowStrip
          sidebarVisible={sidebarVisible}
          sidebarWidth={sidebarWidth}
          // The divider continues up through the strip, so it can be taken
          // from the window's top and the sidebar's grey ends where it does below.
          resizeHandle={
            sidebarVisible &&
            sidebarHandle(0, {
              position: "absolute",
              top: 0,
              bottom: 0,
              left: sidebarWidth,
              width: SIDEBAR_HANDLE_W,
              WebkitAppRegion: "no-drag",
            })
          }
        />
      )}

      {/* Minimal chrome: two pinned controls instead of a top strip (desktop/web).
          The old desktop TitleBar (28px faux title strip) is gone — the window
          uses hiddenInset traffic lights over the sidebar header instead. */}
      {(!isPhone || !sidebarVisible) && (
        <EditorChrome
          activeNote={commandNote}
          // Its own menu type: the active note's actions plus Settings, never
          // the sidebar's multi-selection, and open with no note at all.
          noteActionsOpen={
            ctxMenu?.type === "header" ||
            ctxMenu?.type === "viewed-file" ||
            versionHistory.state.listOpen
          }
          onNoteActions={({ x, y }) => {
            // The ··· again closes Version History, which stands in its menu's place.
            if (versionHistory.state.listOpen) versionHistory.close();
            else if (viewedRel) setCtxMenu({ x, y, type: "viewed-file", id: viewedRel });
            else setCtxMenu({ x, y, type: "header", id: commandNote });
          }}
          past={
            deletedPreview
              ? {
                  deleted: true,
                  onPurge: () => recentlyDeleted.purge(deletedPreview.item),
                  onBack: () => {
                    setBinOpen(false);
                    closeDeletedPreview();
                  },
                  ask: recentlyDeleted.ask,
                  onRestore: () => restoreDeleted(deletedPreview.item.id),
                  onDismissAsk: () => recentlyDeleted.setAsk(false),
                }
              : pastShown
                ? {
                    time: versionTime(pastShown.at, Date.now(), versionHistory.hour12),
                    moment: versionMoment(pastShown.at, versionHistory.hour12),
                    listOpen: versionHistory.state.listOpen,
                    onToggleList: () => versionHistory.setListOpen(!versionHistory.state.listOpen),
                    onBack: versionHistory.close,
                    ask: versionHistory.state.ask,
                    onRestore: () => versionHistory.restore(pastShown.id),
                    onDismissAsk: () => versionHistory.setAsk(false),
                  }
                : null
          }
          onNewNote={() => createNote(null)}
          onOpenSearch={openSearch}
          onToggleSourceView={toggleSourceView}
          fileView={fileView}
        />
      )}

      {/* === MAIN AREA === */}
      <div
        id="main-content"
        // A click anywhere but on a note's or a folder's row lets the
        // sidebar's selection go; the rows decide for themselves.
        onClick={(e) => {
          if (selection.size > 0 && !e.target.closest("[data-note-id], [data-folder-path]"))
            clearSelection();
        }}
        style={{ display: "flex", flex: 1, overflow: "hidden", position: "relative" }}
      >
        {/* Sidebar wrapper */}
        <div
          className="panel-motion"
          style={{
            // In the layout at every width: the editor beside it gets
            // narrower, never covered. Kept mounted while hidden so drag
            // queries and scroll position survive.
            // The phone shows one screen at a time: Home is the sidebar, full width.
            width: sidebarVisible ? (isPhone ? "100%" : sidebarWidth) : 0,
            minWidth: sidebarVisible ? (isPhone ? "100%" : sidebarWidth) : 0,
            background: theme.BG.standard,
            display: "flex",
            flexShrink: 0,
            overflow: "hidden",
            position: "relative",
            transition: isPhone ? undefined : panelTransition("width", "min-width"),
          }}
        >
          <Sidebar
            activeNote={activeNote}
            pinned={pinned}
            onPlacePin={placePin}
            toggle={toggle}
            renameNote={renameNote}
            setCtxMenu={setCtxMenu}
            ctxMenuNoteId={menuRowType === "note" ? ctxMenu.id : null}
            ctxMenuFolderId={menuRowType === "folder" ? ctxMenu.id : (stylePicker?.path ?? null)}
            renameFolder={renameFolder}
            createFolder={createFolder}
            createNote={createNote}
            startNote={() => {
              // A deleted note's preview may stand over the draft itself.
              closeDeletedPreview();
              startNote();
            }}
            handleSidebarPointerDown={handleSidebarPointerDown}
            rowTouch={rowTouch}
            selection={selection}
            handleNoteClick={handleNoteClick}
            handleFolderClick={handleFolderClick}
            clearSelection={clearSelection}
            onOpenSearch={openSearch}
            deleteNote={confirmDeleteNote}
            deleteFolder={confirmDeleteFolder}
            deleteItems={confirmDeleteItems}
            notesDir={notesDir}
            vaults={vaults}
            otherFiles={otherFiles}
            onSwitchVault={switchVault}
            onManageVaults={openLocations}
            onOpenFile={showFile}
            openFilePath={viewedRel}
            trashFile={trashOtherFile}
            ctxMenuFileId={ctxMenu?.type === "file" ? ctxMenu.id : null}
            vaultMenuRequest={vaultMenuRequest}
            onVaultMenuOpen={refreshVaults}
            sync={sync}
            locations={phoneStorage.locations}
            loaded={!fsLoading}
            recentlyDeleted={
              recentlyDeleted.available
                ? {
                    open: binOpen,
                    onToggle: () => setBinOpen((o) => !o),
                  }
                : undefined
            }
          />
        </div>
        {/* Sidebar divider — desktop only, and only while the sidebar is
            showing (collapsed, it left a hairline down the window's edge). */}
        {sidebarVisible && !isPhone && sidebarHandle(1, { width: SIDEBAR_HANDLE_W, flexShrink: 0 })}
        {/* Editor area */}
        {/* Kept mounted behind Home on the phone, so the note keeps its place. */}
        <div
          style={{
            flex: 1,
            display: isPhone && sidebarVisible ? "none" : "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <EditorProvider
            value={{
              editorRef,
              editorScrollRef,
              titleRef,
              blockRefs,
              noteDataRef,
              focusBlockId,
              focusCursorPos,
              forceRender,
              ...blockOps,
              ...editorHandlers,
              startHandleDrag,
              holdDrag,
              cancelBlockDrag,
              commitTextChange,
              syncGeneration,
              detectActiveFormats,
              applyFormat,
              reReadBlockFromDom,
            }}
          >
            {/* Embeds are read from the open note's folder (`useAttachment`). */}
            <AttachmentFolder.Provider value={note?.folder ?? null}>
              <OutsideFolder.Provider value={note?.outside ?? null}>
                <EditorArea
                  openFindRef={openFindRef}
                  switchViewRef={switchViewRef}
                  blockActionsRef={blockActionsRef}
                  outsideChangeRef={outsideChangeRef}
                  onEditorClick={clearSelection}
                  textOnlyEditForEditor={textOnlyEditForEditor}
                  syncGen={syncGeneration.current}
                  note={note}
                  activeNote={activeNote}
                  editorFadeIn={editorFadeIn}
                  onWikilinkClick={handleWikilinkClick}
                  onVaultLinkClick={handleVaultLinkClick}
                  onFileOpenInPlace={openFileInPlace}
                  onTagClick={handleTagClick}
                  toolbarState={toolbarState}
                  noteTitleSet={noteTitleSet}
                  onEditLink={linkPicker.openForLink}
                  onRemoveLink={removeLink}
                  describeLink={describeLink}
                  blockSelection={blockSelection}
                  setBlockSelection={setBlockSelection}
                  openNote={setActiveNote}
                  onPathRowPointerDown={handleSidebarPointerDown}
                  onShowFolder={isPhone ? showFolder : undefined}
                  noteHistory={noteHistory}
                  noteHistoryRef={noteHistoryRef}
                  headingNavRef={headingNavRef}
                  onTitleBlur={settleNames}
                  pastVersion={versionHistory.state.past}
                  deletedNote={deletedPreview}
                  onTypeIntoDeleted={() => {
                    setBinOpen(false);
                    recentlyDeleted.setAsk(true);
                  }}
                  offloaded={offloaded}
                  unreadable={unreadable}
                  fileView={fileView}
                  onOpenFileDefault={viewedFileMenu?.openDefault}
                  onRevealFile={viewedFileMenu?.reveal}
                  fileActions={viewedFileMenu}
                  onTypeIntoPast={() => versionHistory.setAsk(true)}
                  canMoveFootnotes={footnotesMovable ? canMoveFootnotes : undefined}
                  moveFootnotes={moveFootnotes}
                  moveToNote={moveToNote}
                  rootName={vaults.find((v) => v.current)?.name ?? "Notes"}
                  showToast={showToast}
                />
              </OutsideFolder.Provider>
            </AttachmentFolder.Provider>
          </EditorProvider>
          {isPhone && deletedPreview && (
            <DeletedNoteBar
              onRestore={() => restoreDeleted(deletedPreview.item.id)}
              onHeight={setFootBarH}
            />
          )}
          {(isPhone || keyBarInWeb) && (
            <PhoneKeyBar
              editorRef={editorRef}
              onInsert={insertHere}
              canIndent={(delta) =>
                !!indentSpan(
                  noteDataRef.current[activeNote]?.content?.blocks ?? [],
                  blockSelectionIds(),
                  delta,
                )
              }
              canFootnote={editorHandlers.canInsertFootnote}
              onHeight={setFootBarH}
              always={keyBarInWeb}
            />
          )}
        </div>
      </div>

      {/* === Overlays === */}
      {searchOpen && (
        <SearchPalette
          onOpenResult={handleSearchResultOpen}
          onCreateNote={createNote}
          otherFiles={otherFiles}
          onOpenFile={showFile}
          onClose={closeSearch}
          recentIds={recentIds}
          currentNoteId={activeNote}
        />
      )}
      <ContextMenu
        outsideNote={!!noteData[ctxMenu?.id]?.outside}
        ctxMenu={ctxMenu}
        setCtxMenu={setCtxMenu}
        duplicateNote={duplicateNote}
        copyNoteText={copyNoteText}
        deleteNote={confirmDeleteNote}
        deleteFolder={confirmDeleteFolder}
        duplicateFolder={duplicateFolder}
        createNote={createNote}
        createFolder={createFolder}
        setRenamingFolder={setRenamingFolder}
        onRenameNote={startNoteRename}
        onDeleteItems={confirmDeleteItems}
        onNewFolderWith={newFolderWith}
        onMoveTo={openMovePicker}
        onStyleFolder={(path, anchor) => setStylePicker({ path, anchor })}
        footer={menuFooter}
        hour12={versionHistory.hour12}
        sourceView={sourceView}
        onToggleSourceView={toggleSourceView}
        openFile={openOtherFile}
        revealFile={revealOtherFile}
        trashFile={trashOtherFile}
        viewedFile={viewedFileMenu}
        onVersionHistory={window.electronAPI?.history ? versionHistory.open : undefined}
        pinned={pinned}
        onTogglePin={toggleNotePin}
        // The phone has no multi-select yet, nor its vault the call.
        onSetPins={isPhone ? undefined : setPins}
      />
      {binOpen && (
        <RecentlyDeletedMenu
          items={recentlyDeleted.items}
          restore={restoreDeleted}
          purge={recentlyDeleted.purge}
          onClose={() => setBinOpen(false)}
          onEscape={() => {
            setBinOpen(false);
            closeDeletedPreview();
          }}
          view={viewDeleted}
          viewingId={deletedPreview?.item.id ?? null}
        />
      )}
      {versionHistory.state.listOpen && (
        <VersionHistoryList
          state={versionHistory.state}
          hour12={versionHistory.hour12}
          editedAt={editedAt?.[activeNote] ?? note?.lastModified ?? null}
          select={versionHistory.select}
          restore={versionHistory.restore}
          rename={versionHistory.rename}
          remove={versionHistory.remove}
          setOff={versionHistory.setOff}
          hide={() => versionHistory.setListOpen(false)}
          close={versionHistory.close}
          onTypeIntoPast={() => versionHistory.setAsk(true)}
        />
      )}
      {pickTarget && (
        <PathTreeMenu
          anchor={movePicker.anchor}
          scope=""
          initialExpanded={[]}
          activeNote={null}
          onClose={closeMovePicker}
          pick={pickTarget}
        />
      )}
      {stylePicker && (
        <FolderStylePicker
          path={stylePicker.path}
          anchor={stylePicker.anchor}
          onChoose={(choice) => styleFolder(stylePicker.path, choice)}
          onClose={() => setStylePicker(null)}
        />
      )}

      <SlashMenu
        slashMenu={slashMenu}
        setSlashMenu={setSlashMenu}
        executeSlashCommand={editorHandlers.executeSlashCommand}
      />

      {linkPicker.picker && (
        <LinkPicker
          anchor={linkPicker.picker.anchor}
          mode={linkPicker.picker.mode}
          initialText={linkPicker.picker.text}
          initialDest={linkPicker.picker.dest}
          searchAtOpen={linkPicker.picker.searchAtOpen}
          candidateIds={linkPicker.picker.candidateIds}
          notes={linkPicker.notes}
          onApply={linkPicker.apply}
          onRemove={linkPicker.remove}
          onClose={linkPicker.close}
        />
      )}
      {!linkPicker.picker && linkPicker.quick && (
        <LinkPicker
          anchor={linkPicker.quick.anchor}
          mode="create"
          notesOnly
          initialDest={linkPicker.quick.initialDest}
          notes={linkPicker.notes}
          onApply={linkPicker.applyQuick}
          onClose={linkPicker.closeQuick}
        />
      )}

      {tagMenu && (
        <>
          <TagMenu
            position={tagMenu.rect}
            filter={tagMenu.filter}
            noteData={noteData}
            onSelect={handleTagSelect}
            onDismiss={() => setTagMenu(null)}
          />
        </>
      )}

      {FirstConnectPage && sync?.joining && !settingsOpen && (
        <FirstConnectPage sync={sync} storage={phoneStorage} />
      )}

      <React.Suspense fallback={null}>
        {isPhone ? (
          <PhoneSettingsPage
            open={settingsOpen}
            sync={sync}
            storage={phoneStorage}
            confirm={requestConfirm}
            onClose={() => setSettingsOpen(false)}
          />
        ) : (
          <SettingsModal
            isDesktop={isElectron}
            vaults={vaults}
            switchVault={switchVault}
            addVault={addVault}
            forgetVault={removeVault}
            renameVault={renameVault}
            revealVault={revealVaultAt}
            sync={sync}
            confirm={requestConfirm}
            addDropbox={addDropboxLocation}
            showWelcome={showWelcome}
            standsAside={connecting}
          />
        )}
        {firstRun && (
          <SetupDialog
            open={!connecting}
            fresh={freshInstall}
            syncing={!!sync && sync.status.state !== "off"}
            notesDir={notesDir}
            folderExists={setupFolderExists}
            onChooseFolder={chooseFolderInSetup}
            onUseFolder={openFolderInSetup}
            onSignIn={() => connectDropbox?.("first-run")}
            onReveal={() => revealVaultAt(notesDir)}
            onDone={finishSetup}
          />
        )}
        {connecting && (
          <ConnectDialog
            sync={sync}
            notesDir={notesDir}
            // The first run's folder is made only once its person has agreed.
            onAgree={firstRun ? finishSetup : undefined}
            onClose={() => {
              sync.leaveConnect();
              if (firstRun) finishSetup();
              else setSettingsOpen(false);
            }}
          />
        )}
      </React.Suspense>

      <GlobalStyles />

      <ConfirmDialog
        confirm={confirmState}
        onConfirm={resolveConfirm}
        onCancel={() => resolveConfirm(false)}
        onAlt={() => resolveConfirm("alt")}
      />

      <TextFieldMenu />

      <UiScaleChip
        // Settings says the figure itself, so the chip stands down while it is
        // open: two readouts of one number, one of them floating over the app.
        hint={settingsOpen ? null : scaleHint}
        onHide={hideScaleHint}
        left={24 + besideSidebar}
      />

      {toasts.length > 0 && (
        <div
          className="panel-motion"
          style={{
            position: "fixed",
            bottom: isPhone ? toastFoot(sidebarVisible, footBarH) : 24,
            // At the foot of the editor, centred on it as the path and the note
            // are, never on the window: the sidebar is the one surface whose
            // rows a toast could hide, and the row a deletion just took away
            // is the worst thing to cover. It travels with the panel on the
            // panel's own clock. The band spans the pane; only the toasts
            // take the pointer, and none is wider than the pane. The phone
            // shows one screen at a time: the band spans it, above whatever
            // is at its foot (`toastFoot`) and below the row at its top, where
            // a long notice at a large size scrolls rather than run off.
            top: isPhone ? `calc(${TOUCH + 8}px + ${STATUS_BAR_H})` : undefined,
            left: isPhone ? 12 : 24 + besideSidebar,
            right: isPhone ? 12 : 24,
            transition: panelTransition(isPhone ? "bottom" : "left"),
            display: "flex",
            flexDirection: "column",
            justifyContent: "flex-end",
            alignItems: "center",
            gap: 8,
            pointerEvents: "none",
            zIndex: Z.TOAST,
          }}
        >
          {toasts.map((t) => (
            <Toast
              key={t.id}
              message={t.message}
              kind={t.kind}
              icon={t.icon}
              theme={theme}
              onDismiss={() => dismissToast(t.id)}
              action={t.action}
              nameable={!!t.nameable}
              editing={!!t.editing}
              onHold={(held) => {
                if (!toastPersists(t.kind) && !t.editing) holdToast(t.id, held);
              }}
              onStartEditing={() => {
                holdToast(t.id, true);
                updateToast(t.id, { editing: true });
              }}
              onEndEditing={(name) => {
                if (name) t.nameable?.onCommit(name);
                updateToast(
                  t.id,
                  name
                    ? { editing: false, message: name, nameable: undefined }
                    : { editing: false },
                );
                holdToast(t.id, false);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
  // What the user's folders look like, wherever one is drawn (FolderGlyph).
  return <FolderStylesContext.Provider value={folderStyles}>{app}</FolderStylesContext.Provider>;
}
