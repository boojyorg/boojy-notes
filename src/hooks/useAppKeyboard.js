import { useEffect, useRef } from "react";
import { getAPI } from "../services/apiProvider";
import { SCALE_DEFAULT, stepScale } from "../utils/uiScale";
import { withAlignment } from "../utils/tableShape";
import { indentRun } from "../utils/blockRun";
import { focusSidebar } from "../utils/domHelpers";
import { isMac } from "../utils/platform";
import { todoFlip } from "../utils/todoToggle";
import { selectedLinesOf } from "../utils/selectedLines";
import { historyKey } from "../utils/noteHistory";
import { footnotesOutOfPlace } from "../utils/footnoteMove";

/**
 * Global keyboard shortcuts for the app shell.
 *
 * The window listener is registered once. Everything it reads — state AND the
 * action callbacks — goes through `latest`, a ref refreshed on every render,
 * so a stale closure can never act on an old note or an old layout.
 *
 * The closest active surface owns the key.
 * This handler is the last to see a keystroke, a bubble-phase listener on the
 * window, and it acts only on a key nobody above it has claimed:
 *
 * - a surface that takes a key prevents its default, and a prevented key is
 *   not the shell's, so Escape in a menu never also acts beneath it;
 * - a modal dialog or a menu that holds focus owns every key beneath it, so
 *   no shortcut runs over Settings, a confirm dialog or a context menu; each
 *   of them closes itself on Escape;
 * - a native text field outside the editor (the palette's field, a rename
 *   field, the find bar) owns its editing keys: Cmd+Z there is the field's
 *   undo, not the note's. The title field and a code block's textarea are
 *   the editor's, so the note's undo stays theirs.
 *
 * A surface that needs to run before this handler listens on its element, on
 * the document, or in the capture phase — never on the window in the bubble
 * phase, where a listener registered after this one runs after it and its
 * preventDefault comes too late.
 *
 * The application menu (electron/appMenu.ts) is the same commands with a
 * pointer: an item arrives here as its id and runs what its key runs, under
 * the same ownership rules, and the hook tells the menu what can act so it
 * greys the rest.
 */
export function useAppKeyboard({
  activeNote,
  noteData,
  uiScale,
  blockDrag,
  sidebarDrag,
  titleRef,
  // Actions
  undo,
  redo,
  createNote,
  createFolder,
  // Lets the sidebar's selection go; undefined while nothing is selected.
  clearRowSelection,
  revealSidebar,
  toggleSidebar,
  openSearch,
  openSettings,
  setUiScale,
  cancelBlockDrag,
  cancelSidebarDrag,
  // The menu's own commands
  canUndo,
  canRedo,
  renameNote,
  duplicateNote,
  moveNote,
  deleteNote,
  applyFormat,
  setBlockKind,
  // Format → Check Off: ⌘Enter's to-dos (`todoFlip`).
  checkTodos,
  insertFootnote,
  // Whether Insert Footnote can act at the caret (greys the Format item).
  canInsertFootnote,
  // Format → Move Footnotes to Bottom (useMoveFootnotes).
  moveFootnotes,
  duplicateBlocks,
  blockSelectionIds,
  // The phone's ⇤ ⇥: what Tab and Shift+Tab run (`indentSpan`).
  updateBlockIndent,
  indentBlockRange,
  copyNoteText,
  // ⇧⌘P, File → Pin or Unpin.
  togglePin,
  updateTableRows,
  openFind,
  detectActiveFormats,
  sidebarVisible,
  // The Markdown view: EditorArea's switch, and whether the view is on.
  toggleSourceView,
  sourceView,
  // The vault menu (⌘O and File → Switch Storage Location…).
  openVaultMenu,
  // ⌘S: the open note as a save point in its history; ⌥⌘S its Version History.
  savePoint,
  openVersionHistory,
  // File → Recently Deleted…
  openRecentlyDeleted,
  // ⌘[ / ⌘] and View → Back / Forward: the notes opened (useNoteHistory).
  goBack,
  goForward,
  canBack,
  canForward,
  // A PDF open: its page's link into the note it was opened from (⌥⌘L), and that note's name.
  linkPageInNote,
  linkPageTo,
}) {
  const latest = useRef(null);
  latest.current = {
    activeNote,
    noteData,
    uiScale,
    undo,
    redo,
    createNote,
    createFolder,
    clearRowSelection,
    revealSidebar,
    toggleSidebar,
    openSettings,
    openSearch,
    setUiScale,
    cancelBlockDrag,
    cancelSidebarDrag,
    renameNote,
    duplicateNote,
    moveNote,
    deleteNote,
    applyFormat,
    setBlockKind,
    checkTodos,
    insertFootnote,
    canInsertFootnote,
    moveFootnotes,
    duplicateBlocks,
    blockSelectionIds,
    updateBlockIndent,
    indentBlockRange,
    copyNoteText,
    togglePin,
    updateTableRows,
    openFind,
    detectActiveFormats,
    toggleSourceView,
    sidebarVisible,
    openVaultMenu,
    savePoint,
    openVersionHistory,
    openRecentlyDeleted,
    goBack,
    goForward,
    linkPageInNote,
    linkPageTo,
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: every input is read through `latest` or a stable ref
  useEffect(() => {
    const handler = (e) => {
      const L = latest.current;
      // A drag is pointer-modal: Escape cancels it before anything else.
      if (e.key === "Escape" && blockDrag.current.active) {
        e.preventDefault();
        L.cancelBlockDrag();
        return;
      }
      if (e.key === "Escape" && sidebarDrag.current.active) {
        e.preventDefault();
        L.cancelSidebarDrag();
        return;
      }
      if (e.defaultPrevented) return;
      // AltGr types a character (a German `\\` is AltGr+ß) and Windows reports
      // it as Ctrl+Alt: never a shortcut, the scale keys included, or the
      // character is never typed.
      if (e.getModifierState?.("AltGraph")) return;
      const owner = focusOwner();
      // The scale keys are the one shortcut Settings does not stand in front
      // of: the app resizes behind the open pane, so the keys
      // that resize it belong there too, and the row's figure follows. Every
      // other shortcut still stands down over every modal, and these stand down
      // over any other modal — including a confirm dialog opened *from*
      // Settings, which holds the focus the test below asks about.
      const scaleKey = scaleKeyOf(e);
      if (scaleKey) {
        if (owner !== "modal" || settingsHoldsKeys()) {
          e.preventDefault();
          L.setUiScale(scaleFor(scaleKey, L.uiScale));
          return;
        }
      }
      if (owner === "modal") return;
      // Escape never reaches the sidebar: a panel the user can see sitting in
      // the layout is hidden by its toggle and by nothing else.
      // It lets the sidebar's selection go, wherever the focus is.
      if (e.key === "Escape" && owner !== "field" && L.clearRowSelection) {
        e.preventDefault();
        L.clearRowSelection();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && (key === "z" || key === "y")) {
        if (owner === "field") return;
        e.preventDefault();
        if (key === "z" && !e.shiftKey) L.undo();
        else L.redo();
        return;
      }
      // Cmd+Shift+N is New folder (Apple Notes' and Finder's key), at the root.
      if (mod && key === "n" && e.shiftKey) {
        e.preventDefault();
        L.createFolder?.(null);
        return;
      }
      if (mod && key === "n") {
        e.preventDefault();
        newNote(L, titleRef);
        return;
      }
      // Back and Forward through the notes opened (`historyKey`).
      const historyDir = historyKey(e, isMac);
      if (historyDir) {
        e.preventDefault();
        if (historyDir < 0) L.goBack?.();
        else L.goForward?.();
        return;
      }
      // ⌥⌘L (Ctrl+Alt+L elsewhere): a PDF's page linked into the note it was
      // opened from. The physical key, as ⌥ changes the character on a Mac.
      if (mod && e.altKey && !e.shiftKey && e.code === "KeyL") {
        if (!L.linkPageTo) return;
        e.preventDefault();
        L.linkPageInNote?.();
        return;
      }
      // Cmd+S is a save point: notes save as they are typed, so
      // the platform's Save key keeps the note as it is now in its history.
      // Ctrl+Cmd+S, Go to Sidebar, is claimed above.
      // Option+Cmd+S opens the note's Version History (Option makes `ß`, so the
      // physical key is matched). Mac only: Ctrl+Alt+S elsewhere is Go to Sidebar.
      if (e.metaKey && e.altKey && !e.ctrlKey && !e.shiftKey && e.code === "KeyS") {
        if (!L.activeNote) return;
        e.preventDefault();
        L.openVersionHistory?.();
        return;
      }
      // Shift+Cmd+D duplicates the open note and Shift+Cmd+C copies it, the
      // ··· menu's Duplicate and Copy; without Shift the two are the line's
      // and the selection's (the editor's own).
      if (
        mod &&
        e.shiftKey &&
        !e.altKey &&
        (e.code === "KeyD" || e.code === "KeyC" || (e.code === "KeyP" && L.togglePin))
      ) {
        if (!L.activeNote) return;
        e.preventDefault();
        if (e.code === "KeyP") L.togglePin(L.activeNote);
        else if (e.code === "KeyD") L.duplicateNote?.(L.activeNote);
        else L.copyNoteText?.(L.activeNote);
        return;
      }
      if (mod && key === "s" && !e.shiftKey && !e.altKey && !(e.ctrlKey && e.metaKey)) {
        if (!L.activeNote) return;
        e.preventDefault();
        L.savePoint?.();
        return;
      }
      // Cmd+O opens the vault menu, the platform's Open key: which vault is
      // open, and Open folder… for another.
      if (mod && key === "o" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        L.openVaultMenu?.();
        return;
      }
      // Search is a palette over the window, so it needs no sidebar. Cmd+P
      // opens it; Cmd+K is the editor's link shortcut, because
      // Boojy Notes has Search, not a command palette.
      if (mod && key === "p") {
        e.preventDefault();
        L.openSearch?.();
        return;
      }
      // Cmd+, is Settings, the platform's own key; Cmd+\ toggles the sidebar
      // (Notion's key; Apple's Option+Cmd+S is three keys, and Cmd+B is Bold
      // here). The backslash is matched by the
      // physical key too, for layouts where the character sits elsewhere.
      if (mod && e.key === ",") {
        e.preventDefault();
        L.openSettings?.();
        return;
      }
      if (mod && (e.key === "\\" || e.code === "Backslash")) {
        e.preventDefault();
        L.toggleSidebar?.();
        return;
      }
      // Ctrl+Cmd+S moves the keyboard into the sidebar's tree (Apple's
      // sidebar key; Shift+Cmd+E, VS Code's, is a table column's
      // Align Centre here). Ctrl+Alt+S off the Mac. Escape in the tree comes
      // back to the note.
      if (e.ctrlKey && (e.metaKey || e.altKey) && !e.shiftKey && key === "s") {
        e.preventDefault();
        goToSidebar(L);
        return;
      }
      // Shift+Cmd+L, E, R align the column the caret is in (Google Docs' and
      // Word's keys). Outside a table cell they are not claimed.
      if (mod && e.shiftKey && !e.altKey && key in ALIGN_KEYS && owner !== "field") {
        if (alignColumn(L, ALIGN_KEYS[key])) e.preventDefault();
        return;
      }
      // Cmd+/ shows the note as its Markdown, and back (Typora's key; Obsidian's Cmd+E is inline code here). The slash is matched by
      // the physical key too, for layouts where the character needs Shift.
      if (mod && !e.altKey && (e.key === "/" || e.code === "Slash")) {
        if (!L.activeNote) return;
        e.preventDefault();
        L.toggleSourceView?.();
        return;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: every input is read through `latest` or a stable ref
  useEffect(() => {
    const api = getAPI();
    if (!api?.onMenuCommand) return;
    return api.onMenuCommand((id) => runMenuCommand(id, latest.current, titleRef));
  }, []);

  // What the menu shows: the note's items with a note open, Undo and Redo
  // with something to take back (or always in a text field, whose own they
  // are then), a check on the formats the selection holds and on the line's
  // kind, and Hide or Show Sidebar. Focus and the selection are watched, the
  // selection on a short timer since it moves on every keystroke; the main
  // process rebuilds the menu only when something it shows has changed.
  useEffect(() => {
    const api = getAPI();
    if (!api?.setMenuState) return;
    const hasFile = !!activeNote && !noteData[activeNote]?._draft;
    const publish = () => {
      const L = latest.current;
      const blocks = L.noteData[L.activeNote]?.content?.blocks ?? [];
      const [caretBlock] = selectedBlockIds(blocks);
      const formats = caretBlock ? L.detectActiveFormats?.() : null;
      api.setMenuState({
        hasNote: !!activeNote,
        hasFile,
        canUndo: !!canUndo,
        canRedo: !!canRedo,
        textField: isTextField(document.activeElement),
        formats: formats ? Object.keys(formats).filter((f) => formats[f]) : [],
        kind: blocks.find((b) => b.id === caretBlock)?.type ?? null,
        todosDone: todosDone(L, blocks),
        align: columnAlignment(blocks),
        sidebarVisible: !!sidebarVisible,
        sourceView: !!sourceView,
        canBack: !!canBack,
        canForward: !!canForward,
        linkPageTo: linkPageTo ?? null,
        footnotesToMove: !!L.moveFootnotes && footnotesOutOfPlace(blocks),
        canFootnote: !!L.canInsertFootnote?.(),
      });
    };
    let timer = null;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(publish, 120);
    };
    // Focus arriving is told at once; focus leaving waits a beat, because
    // focus moving from one field to the next (an arrow key between table
    // cells) passes through nothing focused, and told at once that instant
    // rebuilt the menu bar twice a keystroke, a visible flicker. The arrival
    // publishes first and the late one finds nothing changed.
    const arrive = () => {
      clearTimeout(timer);
      publish();
    };
    publish();
    document.addEventListener("focusin", arrive);
    document.addEventListener("focusout", soon);
    document.addEventListener("selectionchange", soon);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", arrive);
      document.removeEventListener("focusout", soon);
      document.removeEventListener("selectionchange", soon);
    };
  }, [
    activeNote,
    canUndo,
    canRedo,
    noteData,
    sidebarVisible,
    sourceView,
    canBack,
    canForward,
    linkPageTo,
  ]);
}

/** Shows the sidebar if it is hidden, then focuses it once it can take focus. */
function goToSidebar(L) {
  if (!L.sidebarVisible) L.revealSidebar?.();
  let tries = 0;
  const attempt = () => {
    if (focusSidebar() || ++tries > 10) return;
    requestAnimationFrame(attempt);
  };
  attempt();
}

function newNote(L, titleRef) {
  if (L.activeNote && L.noteData[L.activeNote]?._draft) {
    titleRef.current?.focus();
    return;
  }
  L.createNote(null);
}

/**
 * A native text field outside the editor: its Undo is its own. One that edits
 * the note from outside it (`data-note-field`: an inline formula's source) is
 * the editor's, so Undo stays the note's.
 */
function isTextField(el) {
  if (!el) return false;
  const tag = el.tagName;
  return (tag === "INPUT" || tag === "TEXTAREA") && !el.closest("[data-editor], [data-note-field]");
}

/** The alignment keys (with Shift and Cmd) and the menu's ids, by the value they set. */
const ALIGN_KEYS = { l: "left", e: "center", r: "right" };
const ALIGN_COMMANDS = { alignLeft: "left", alignCenter: "center", alignRight: "right" };

/** The table cell holding focus, as its table's block id and its column. */
function focusedTableColumn() {
  const cell = document.activeElement?.closest?.(
    '[data-block-type="table"] th, [data-block-type="table"] td',
  );
  const blockId = cell?.closest("[data-block-id]")?.getAttribute("data-block-id");
  return blockId ? { blockId, col: cell.cellIndex } : null;
}

/** The focused column's alignment, for the menu's check; null outside a table cell. */
function columnAlignment(blocks) {
  const at = focusedTableColumn();
  const block = at && blocks.find((b) => b.id === at.blockId);
  return block ? (block.alignments?.[at.col] ?? "left") : null;
}

/**
 * Align the column the caret is in: the keys and Format → Align. It rewrites
 * only the table's separator line, and a choice the column already holds
 * writes nothing. False when focus is not in a table cell.
 */
function alignColumn(L, value) {
  const at = focusedTableColumn();
  const note = L.activeNote;
  if (!at || !note) return false;
  const blocks = L.noteData[note]?.content?.blocks ?? [];
  const index = blocks.findIndex((b) => b.id === at.blockId);
  if (index === -1) return false;
  const aligns = blocks[index].alignments ?? [];
  if (withAlignment(aligns, at.col, value) !== aligns) {
    L.updateTableRows?.(note, index, (rows, a) => ({
      rows,
      alignments: withAlignment(a, at.col, value),
    }));
  }
  return true;
}

const INLINE_FORMATS = new Set(["bold", "italic", "strikethrough", "highlight", "code", "link"]);
const BLOCK_KINDS = {
  body: "p",
  h1: "h1",
  h2: "h2",
  h3: "h3",
  // The phone's heading row; the desktop menu stops at H3.
  h4: "h4",
  h5: "h5",
  h6: "h6",
  todo: "checkbox",
  bullet: "bullet",
  numbered: "numbered",
  quote: "blockquote",
};

/**
 * Where the phone's ⇤ ⇥ act: the blocks selected whole, else the lines the
 * selection runs through, first to last. Null when Tab's own rule
 * (`indentRun`) would move nothing there, which greys the button.
 *
 * @param {import("../types/notes").Block[]} blocks
 * @param {string[]} chosenIds the blocks selected whole
 * @param {1 | -1} delta
 */
export function indentSpan(blocks, chosenIds, delta) {
  const ids = chosenIds.length ? chosenIds : selectedBlockIds(blocks);
  const from = blocks.findIndex((b) => b.id === ids[0]);
  const to = blocks.findIndex((b) => b.id === ids.at(-1));
  if (from < 0 || to < 0) return null;
  return indentRun(blocks, from, to, delta) ? { from, to } : null;
}

/** Check Off's blocks: those selected whole, else the lines the text selection covers. */
function todoTargets(L, blocks) {
  const chosen = L.blockSelectionIds?.() ?? [];
  return chosen.length ? chosen : selectedBlockIds(blocks);
}

/** Whether Check Off's to-dos are all ticked, for its check; null with none (greyed). */
function todosDone(L, blocks) {
  const flip = todoFlip(blocks, todoTargets(L, blocks));
  return flip ? !flip.checked : null;
}

/** The lines the selection covers, first to last, in the editor (`selectedLines`). */
function selectedBlockIds(blocks) {
  return selectedLinesOf(blocks, window.getSelection());
}

/**
 * One menu command, run as its key runs it and owned as its key is: nothing
 * acts under a modal dialog or a focused menu, except the scale over Settings
 * (the keys' own exception) and a text field's Undo, which is the field's.
 */
function runMenuCommand(id, L, titleRef) {
  const owner = focusOwner();
  if (id === "undo" || id === "redo") {
    if (isTextField(document.activeElement)) {
      document.execCommand(id);
      return;
    }
    if (owner === "modal") return;
    if (id === "undo") L.undo();
    else L.redo();
    return;
  }
  if (id === "bigger" || id === "smaller" || id === "actualSize") {
    if (owner === "modal" && !settingsHoldsKeys()) return;
    const key = id === "bigger" ? "+" : id === "smaller" ? "-" : "0";
    L.setUiScale(scaleFor(key, L.uiScale));
    return;
  }
  if (owner === "modal") return;
  const note = L.activeNote;
  switch (id) {
    case "newNote":
      return newNote(L, titleRef);
    case "newFolder":
      return L.createFolder?.(null);
    case "settings":
      return L.openSettings?.();
    case "checkUpdates":
      L.openSettings?.();
      getAPI()?.checkForUpdate?.();
      return;
    case "search":
      return L.openSearch?.();
    case "toggleSidebar":
      return L.toggleSidebar?.();
    case "goToSidebar":
      return goToSidebar(L);
    case "openVault":
      return L.openVaultMenu?.();
    case "recentlyDeleted":
      return L.openRecentlyDeleted?.();
    case "back":
      return L.goBack?.();
    case "forward":
      return L.goForward?.();
    case "linkPage":
      return L.linkPageInNote?.();
  }
  if (!note) return;
  switch (id) {
    case "toggleSourceView":
      return L.toggleSourceView?.();
    case "rename":
      return L.renameNote?.(note);
    case "duplicate":
      return L.duplicateNote?.(note);
    case "duplicateBlock":
      return L.duplicateBlocks?.();
    case "copyText":
      return L.copyNoteText?.(note);
    case "pin":
      return L.togglePin?.(note);
    case "moveTo": {
      // The picker opens under the note's name in the top row, the place the
      // path of the note already stands.
      const r = document.querySelector('[data-note-name="path"]')?.getBoundingClientRect();
      const anchor = r
        ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right }
        : { top: 48, bottom: 48, left: window.innerWidth / 2, right: window.innerWidth / 2 };
      return L.moveNote?.({ notes: [note] }, anchor);
    }
    case "reveal":
      return getAPI()?.revealNote?.(note);
    case "trash":
      return L.deleteNote?.(note);
    case "savePoint":
      return L.savePoint?.();
    case "versionHistory":
      return L.openVersionHistory?.();
    case "find":
      return L.openFind?.("find");
    case "findNext":
      return L.openFind?.("next");
    case "findPrevious":
      return L.openFind?.("prev");
    case "replace":
      return L.openFind?.("replace");
    case "footnote":
      return L.insertFootnote?.();
    case "moveFootnotes":
      return L.moveFootnotes?.();
  }
  if (id in ALIGN_COMMANDS) {
    alignColumn(L, ALIGN_COMMANDS[id]);
    return;
  }
  const blocks = L.noteData[note]?.content?.blocks ?? [];
  if (INLINE_FORMATS.has(id)) {
    if (selectedBlockIds(blocks).length > 0) L.applyFormat?.(id);
    return;
  }
  if (id === "indent" || id === "outdent") {
    // Phone only: the desktop's Tab is a key, never a menu item, which would
    // take Tab from every field. One item keeps its caret, as Tab does.
    const delta = id === "indent" ? 1 : -1;
    const span = indentSpan(blocks, L.blockSelectionIds?.() ?? [], delta);
    if (!span) return;
    if (span.from === span.to) L.updateBlockIndent?.(note, span.from, delta, true);
    else L.indentBlockRange?.(note, span.from, span.to, delta);
    return;
  }
  if (id === "toggleTodo") {
    const flip = todoFlip(blocks, todoTargets(L, blocks));
    if (flip) L.checkTodos?.(note, flip.ids, flip.checked);
    return;
  }
  if (id in BLOCK_KINDS) {
    // Selected blocks first (the grip's selection), else the lines the text
    // selection runs through.
    const chosen = L.blockSelectionIds?.() ?? [];
    const ids = chosen.length ? chosen : selectedBlockIds(blocks);
    if (ids.length > 0) L.setBlockKind?.(note, ids, BLOCK_KINDS[id]);
  }
}

/** The keys that step the UI scale, with `+` in both its spellings. */
const SCALE_KEYS = new Set(["=", "+", "-"]);

/**
 * The scale a key press asks for, as `scaleFor` reads it ("0" the reset), or
 * null. The reset is Shift+Cmd+0, read by its key's place: Shift turns the 0
 * into a different character on every layout, and Cmd+0 is Text.
 */
function scaleKeyOf(e) {
  if (!(e.ctrlKey || e.metaKey)) return null;
  if (e.code === "Digit0") return e.shiftKey ? "0" : null;
  return SCALE_KEYS.has(e.key) ? e.key : null;
}

/**
 * The scale a key asks for. A press at either end of the range answers with
 * the scale it is already on: the chip it raises is the whole feedback the
 * scale has, and saying nothing reads as a missed keystroke rather than a
 * limit. Setting the scale already held is a no-op for state.
 * From a custom scale the keys move to the nearest preset on the side they
 * point, so 93% goes up to 100 and down to 90.
 */
function scaleFor(key, current) {
  if (key === "0") return SCALE_DEFAULT;
  return stepScale(current, key === "-" ? -1 : 1);
}

/**
 * Whether the Settings pane is the modal on screen — the one place a scale key
 * may act over a modal. The test is which modal is *there*, not where focus
 * happens to be: the pane's focus trap places focus a frame after it opens,
 * and a key pressed inside that frame is still Settings'. A confirm dialog opened from Settings is a second modal above
 * it, and a menu inside Settings holds the keys itself; the scale keys stand
 * down for both.
 */
function settingsHoldsKeys() {
  const modals = document.querySelectorAll('[aria-modal="true"]');
  if (modals.length !== 1 || !modals[0].hasAttribute("data-settings-pane")) return false;
  return !document.activeElement?.closest?.('[role="menu"]');
}

/**
 * Which kind of surface owns the keys: "modal" for a dialog or menu (every
 * key is its own), "field" for a native text field outside the editor (its
 * editing keys are its own), null when the shell may act. A modal dialog owns
 * them from the moment it is in the DOM, before its focus trap has placed
 * focus a frame later (a Cmd+N inside that frame made a note behind
 * Settings); a menu owns them while it holds focus.
 */
export function focusOwner() {
  if (document.querySelector('[aria-modal="true"]')) return "modal";
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  // A menu, or a non-modal dialog such as the path's folder popup, owns the
  // keys while it holds focus; a modal one owns them from the moment it exists.
  if (el.closest('[role="menu"], [role="dialog"]')) return "modal";
  const tag = el.tagName;
  if ((tag === "INPUT" || tag === "TEXTAREA") && !el.closest("[data-editor], [data-note-field]"))
    return "field";
  return null;
}
