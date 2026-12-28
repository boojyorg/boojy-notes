import { useEffect, useMemo, useState, memo, useRef } from "react";
import { flushSync } from "react-dom";
import { useTheme } from "../hooks/useTheme";
import { useLayout } from "../context/LayoutContext";
import { useNoteData } from "../context/NoteDataContext";
import { useSidebar } from "../context/SidebarContext";
import {
  ATTACHMENTS_KEY,
  ATTACHMENTS_PATH,
  visibleTreeRows,
  treeNoteLabel,
  treeMove,
  noteKey,
  folderKey,
  fileKey,
} from "../utils/treeNav";
import { attachmentLabel, groupOtherFiles, nameAndType } from "../utils/otherFiles";
import { useVaultView } from "../hooks/useVaultView";
import { pinTops, settlePins } from "../hooks/pinDrop";
import HomeSections, { RootDropBar } from "../phone/HomeSections";
import { useRowHold } from "../phone/useRowHold";
import { setPinnedCollapsed, usePinnedCollapsed } from "../hooks/usePinned";
import { pinHints } from "../utils/pinned";
import { focusNote } from "../utils/domHelpers";
import { POINTER_FOCUS } from "../utils/focusRing";
import { isGroup } from "../hooks/useMultiSelect";
import { useDrawnScale, useSettings } from "../context/SettingsContext";
import {
  AttachmentsIcon,
  TrashIcon,
  FoldChevronIcon,
  OffloadedIcon,
  UnreadableIcon,
  NewFolderIcon,
  SearchIcon,
  MoreHorizontalIcon,
  NewNoteIcon,
  SidebarToggleIcon,
  SortIcon,
} from "./Icons";
import {
  BTN_GAP,
  CHROME_INSET,
  CHROME_TOP,
  CHROME_BTN,
  trafficInset,
  ChromeButton,
  SHORTCUTS,
  trafficLightsShown,
} from "./EditorChrome";
import { Tooltip, useTooltip } from "./Tooltip";
import SortMenu from "./SortMenu";
import VaultMenu from "./VaultMenu";
import { HOME_LIST_END, HomeFoot, HomeTop } from "../phone/HomeChrome";
import HomeMenu from "../phone/HomeMenu";
import { scrollToTop } from "../phone/scrollToTop";
import RecentCards from "../phone/RecentCards";
import { liveRows } from "../phone/locations";
import { syncFolderName } from "../phone/syncFolder";
import RenameField from "./RenameField";
import FolderGlyph from "./FolderGlyph";
import Collapsible, { FOLDER_ANIM_MS, GuidedGroup } from "./Collapsible";
import { isElectronMac, isPhone } from "../utils/platform";
import { treeIndent } from "../utils/treeStep";
import { NAV_BAR_H } from "../utils/uiScale";
import Wordmark from "./Wordmark";
import { PANEL_FADE_MS, PANEL_MS, panelTransition, prefersReducedMotion } from "../tokens/motion";
import {
  ACTION_RADIUS,
  ACTION_ROW_H,
  COLUMN_HEAD_GAP,
  HEADER_RIGHT_INSET,
  NOTES_ROW_GAP,
  PINNED_GAP,
  ROW_INSET,
  ROW_LABEL_LINE_HEIGHT,
  ROW_LABEL_SIZE,
  SIDEBAR_TREE_INSET,
  SPINE,
  SPINE_ICON,
  TEXT_COL,
  TREE_GUIDE_X,
  TOUCH,
  PHONE_ROW_H,
  PHONE_LABEL_SIZE,
  TREE_ROW_GAP,
  TREE_ROW_H as DESKTOP_ROW_H,
  WORDMARK_H,
} from "../constants/layout";
import { fromTouch } from "../utils/touch";
import { baseName, parentFolder } from "../utils/vaultPath";

// ── Sidebar header geometry ─────────────────────────────────────────────────
// Wordmark left, panel toggle right near the divider. Without traffic lights
// (web, full screen, Windows, Linux) the wordmark starts on the column's spine
// (TREE_SPINE), so the N's straight side stands on the line New note and the
// rows start on; `trafficInset` otherwise. The right inset, the wordmark's
// size and the control box live in constants/layout.js, because the sidebar's
// minimum width is derived from what this row holds.
/** Optical drop for the whole header row (wordmark + toggle together). */
const HEADER_NUDGE = 4;

// ── Desktop alignment system: one spine, one text column ────────────────────
// The row grammar (SPINE, TEXT_COL, the row height and pill radius) lives in
// constants/layout.js, shared with the path's folder popup so
// the popup is this tree drawn small. Rows are inset from both sidebar edges
// so hover pills breathe; tree pills keep the 4px left inset but run only
// ROW_INSET_RIGHT short of the scrollbar gutter on the right. Pairs with the .sidebar-scroll thumb override in GlobalStyles.jsx.
// The phone has no scrollbar lane, so its pills sit evenly between the edges.
const ROW_INSET_RIGHT = isPhone ? ROW_INSET : 2;
/** Gap between a folder glyph and its name = TEXT_COL − SPINE − SPINE_ICON. */
const ICON_GAP = TEXT_COL - SPINE - SPINE_ICON;
/** The spine as this column draws it: SPINE plus the sidebar's own inset.
 *  Every desktop x below (New note, the Notes row, rows, guides) starts here,
 *  so the column moves as one and the popup, on the bare SPINE, does not. */
const TREE_SPINE = SPINE + SIDEBAR_TREE_INSET;
/** A row on the phone is one touch target tall, with no rhythm gap between
 *  (the target already is the air); the desktop's is a label high. */
const TREE_ROW_H = isPhone ? PHONE_ROW_H : DESKTOP_ROW_H;
/** A row's name: a size up on the phone. */
const ROW_NAME_SIZE = isPhone ? PHONE_LABEL_SIZE : ROW_LABEL_SIZE;
const ROW_GAP = isPhone ? 0 : TREE_ROW_GAP;

// ── Row grammar (desktop) ────────────────────────────────────────────────────
// Picito-style rows: full-width hit areas (minus ROW_INSET), 12px radius,
// neutral BG.hover for hover AND selected, no boxes at rest. Tree rows are
// 28px with a 2px rhythm gap; the vault header is the same height.
// ···-menu placement, tunable here. The menu drops
// just below the note row and grows rightward into the editor, its left edge
// slightly left of the ··· button.
/** Gap between the row's bottom edge and the menu. */
const NOTE_MENU_GAP = 4;
/** How far left of the ··· button's left edge the menu's left edge sits. */
const NOTE_MENU_SHIFT = 8;
/** Keys the tree claims even where they move nothing (an arrow at the end
 *  would otherwise scroll the sidebar). */
const NAV_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);

/**
 * The anchor a row's ··· hands its menu: the row's own rectangle with the
 * menu's gap either side, left edge shifted left of the dots. Below the row
 * when it fits; when it does not, useMenuPosition flips it to sit ABOVE the
 * row. A point anchor would flip the menu over the row, under the resting
 * pointer, lighting its last item, Delete.
 */
const rowMenuAnchor = (btn, row) => ({
  top: row.top - NOTE_MENU_GAP,
  bottom: row.bottom + NOTE_MENU_GAP,
  left: btn.left - NOTE_MENU_SHIFT,
  right: btn.right,
});
/**
 * A tree row's box: the column's width less its insets, one label high, its
 * glyph or title starting on the spine at its depth. The pill is CSS
 * (`.sidebar-row` in GlobalStyles): hover, `.is-held`, `.is-open`,
 * `.lift-ink`. A row passes no `color` when it is the open one: `.is-open`
 * inks it, and only off the phone.
 */
const treeRowStyle = (depth, color) => ({
  width: `calc(100% - ${ROW_INSET + ROW_INSET_RIGHT}px)`,
  marginLeft: ROW_INSET,
  marginRight: ROW_INSET_RIGHT,
  marginBottom: ROW_GAP,
  height: TREE_ROW_H,
  boxSizing: "border-box",
  padding: `0 8px 0 ${TREE_SPINE - ROW_INSET + depth * treeIndent}px`,
  borderRadius: ACTION_RADIUS,
  border: "none",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  gap: ICON_GAP,
  color,
  fontSize: ROW_NAME_SIZE,
  // 400 for every kind: the glyph alone tells a folder from a note.
  fontWeight: 400,
  fontFamily: "inherit",
  textAlign: "left",
});
/** A file row's type (`PDF`): small capitals, never cut before the name is;
 *  a long extension gives way at 40% of the row. */
const FILE_TYPE_TAG = {
  flexShrink: 0,
  maxWidth: "40%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  textTransform: "uppercase",
  fontSize: isPhone ? 11 : 10,
  fontWeight: 600,
  letterSpacing: "0.06em",
};
/** The folder row's two trailing glyph boxes (New note, ···), 20px each with
 *  4px between them (adjacent, the pen's ink sits on the dots), the note row's single ··· slot twice over. */
const FOLDER_ACTIONS_W = 44;

/**
 * The inline rename field is invisible: no border, fill or padding, the row's
 * own font at the row's own place, so nothing on screen moves when it appears
 * and the selected name is the whole signal. The row itself
 * stands down while it renames (`.is-renaming` in GlobalStyles: no pill,
 * actions hidden). The height is the row's so the input's centred text sits
 * on the label's baseline.
 * @param {{ TEXT: { primary: string } }} theme
 * @param {number} fontSize
 */
const renameFieldStyle = ({ TEXT }, fontSize) => ({
  background: "transparent",
  border: 0,
  borderRadius: 0,
  padding: 0,
  margin: 0,
  outline: "none",
  boxShadow: "none",
  color: TEXT.primary,
  caretColor: TEXT.primary,
  fontSize,
  fontFamily: "inherit",
  fontWeight: 400,
  lineHeight: "inherit",
  height: "100%",
  flex: 1,
  minWidth: 0,
  cursor: "text",
});

// ── Section headers (desktop) ───────────────────────────────────────────────
// Header labels sit on the SPINE with the icons, one step quieter in colour
// (TEXT.secondary) so they read as structure without out-shouting the selected
// row. The trailing button's 16px glyph lands 12px from the right edge,
// mirroring the spine. No chevrons — the sections do not collapse.
//
// The head of the column is New note and the Notes row, one above the other:
// COLUMN_HEAD_GAP of air under the chrome row, then the action, then
// NOTES_ROW_GAP, then the label, then SECTION_CONTENT_GAP down to its first row.
const SECTION_HEADER_H = TREE_ROW_H;
const SECTION_HEADER_LEFT = TREE_SPINE;
/** The header's 16px glyphs share a right edge with the chrome row's 18px ones:
 *  HEADER_RIGHT_INSET (12) + the chrome glyph's 7px inset − this row's 8px. */
const SECTION_HEADER_RIGHT = 5;
/** Header controls share the chrome row's 32px hit box. Desktop only: the
 *  phone has no such row (its New folder and Sort are HomeMenu's). */
const SECTION_BTN = 32;
const SECTION_GLYPH = 16;
/** Air between the Notes row and its first row: the tree's own gap below the
 *  controls' box, which is taller than the row and overhangs it. On the row's
 *  gap alone a hovered box touched the first row's pill. */
const SECTION_CONTENT_GAP = (SECTION_BTN - SECTION_HEADER_H) / 2 + TREE_ROW_GAP;
// Header controls (New folder, Sort) are hidden at rest and revealed, muted,
// while the pointer is on the Notes row or a keyboard focus is in it, lifting
// to full ink on their own hover; the pair is held while the Sort menu is open.
// Hidden at rest because the folder rows under it reveal their own pair on
// hover, and a row that kept its glyphs would be the odd one out. All
// rest/emphasis states are CSS
// (.sidebar-section-action in GlobalStyles); Sidebar.jsx only adds the
// held-open class while the menu is up.

/**
 * The one section lid: the list's name left, its controls right.
 * `role="presentation"` keeps it out of the tree below — the text still
 * reads, it just isn't announced as a row. The name is the vault folder's
 * (`VaultLabel`): quiet muted ink, a label for the list rather than a second
 * wordmark, and the default vault still reads `Notes`. Without a vault list
 * (the web build) it is the plain word.
 */
function SectionHeader({ label, TEXT, children, dropRoot, menuOpen }) {
  return (
    <div
      role="presentation"
      // `menu-open` holds the row's controls revealed while one of their menus
      // is up, as a folder row holds its pair (see .sidebar-section-header).
      className={menuOpen ? "sidebar-section-header menu-open" : "sidebar-section-header"}
      // The header doubles as the visible root drop target during a drag:
      // drop on a folder → into that folder, drop here → back to the root.
      // useSidebarDrag finds it by this attribute and paints it neutrally.
      {...(dropRoot ? { "data-drop-root": "true" } : {})}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        height: SECTION_HEADER_H,
        boxSizing: "border-box",
        paddingLeft: SECTION_HEADER_LEFT,
        paddingRight: SECTION_HEADER_RIGHT,
        marginTop: NOTES_ROW_GAP,
        marginBottom: SECTION_CONTENT_GAP,
        flexShrink: 0,
      }}
    >
      {typeof label === "string" ? (
        <span
          style={{
            // Row size, a step quieter in ink, a step heavier in weight: a
            // label for the list, not a heading over it.
            fontSize: 14,
            fontWeight: 500,
            color: TEXT.muted,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            minWidth: 0,
          }}
        >
          {label}
        </span>
      ) : (
        label
      )}
      <span style={{ display: "flex", alignItems: "center", flexShrink: 0, gap: 2 }}>
        {children}
      </span>
    </div>
  );
}

/**
 * A trailing header control (New folder, Sort). One component so all
 * wear the same geometry and the same reveal/hover ink. Never more than
 * three: muted glyphs in threes read as a set, four read as a toolbar.
 * `active` is the control whose menu is open: full ink on its hover surface
 * until the menu closes.
 */
function SectionAction({ onClick, label, shortcut, ariaLabel, active, children, ...rest }) {
  // The row's controls name themselves with the chrome's chip, after the same rest, so brushing across the row on the way to a folder
  // shows nothing.
  const tip = useTooltip();
  const ref = useRef(null);
  return (
    <button
      type="button"
      ref={ref}
      className={active ? "sidebar-section-action is-active" : "sidebar-section-action"}
      onClick={onClick}
      aria-label={ariaLabel || label}
      style={{
        width: SECTION_BTN,
        height: SECTION_BTN,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 0,
        border: "none",
        borderRadius: 6,
        cursor: "pointer",
      }}
      {...rest}
      {...tip.handlers}
    >
      {children}
      {tip.shown && (
        <Tooltip
          label={label}
          shortcut={shortcut}
          anchor={ref.current}
          placement="below"
          testId="chrome-tooltip"
        />
      )}
    </button>
  );
}

/**
 * The sidebar's one labelled action: New note, above the list it adds to.
 * A full-width pill in the tree's own row grammar (hover to BG.hover, the
 * same 12px radius and 4px inset), so it reads as part of the column rather
 * than as a button dropped on it — no filled accent, no border at rest. The
 * plus sits on the structural SPINE and the label on TEXT_COL, with the
 * folder names and note titles below it.
 */
function SidebarNewNote({ onClick, TEXT }) {
  return (
    <button
      type="button"
      className="sidebar-action-row sidebar-row lift-ink"
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        width: `calc(100% - ${ROW_INSET + ROW_INSET_RIGHT}px)`,
        marginLeft: ROW_INSET,
        marginRight: ROW_INSET_RIGHT,
        minHeight: isPhone ? PHONE_ROW_H : ACTION_ROW_H,
        boxSizing: "border-box",
        paddingLeft: TREE_SPINE - ROW_INSET,
        paddingRight: 8,
        border: "none",
        borderRadius: ACTION_RADIUS,
        cursor: "pointer",
        color: TEXT.secondary,
        fontFamily: "inherit",
        fontSize: ROW_NAME_SIZE,
        // Stated, not `normal`, so the label's box is the app's own number.
        lineHeight: ROW_LABEL_LINE_HEIGHT,
        textAlign: "left",
      }}
    >
      {/* Left-aligned in a box the width of the spine-to-label gap, so the
          glyph starts on SPINE and the label starts exactly on TEXT_COL. */}
      <span
        style={{
          width: TEXT_COL - SPINE,
          display: "flex",
          alignItems: "center",
          flexShrink: 0,
        }}
      >
        <NewNoteIcon size={18} />
      </span>
      New note
    </button>
  );
}

/**
 * The list's name is the vault's: its folder's own name, as a note's title
 * is its filename, so the default vault reads `Notes`. A button that opens
 * the vault menu (or ⌘O), in the row's control grammar: muted at rest, the
 * controls' grey and full ink on hover, focus or while its menu is open
 * (`.sidebar-vault-label` in GlobalStyles, so the tooltip's own hover
 * handlers never compete with it). No chevron: the sidebar's rows carry none,
 * and the hover and the chip say it opens something.
 */
function VaultLabel({ name, open, onOpen }) {
  const tip = useTooltip();
  const ref = useRef(null);
  return (
    <button
      type="button"
      ref={ref}
      className={open ? "sidebar-vault-label is-open" : "sidebar-vault-label"}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={`Storage location: ${name}`}
      data-testid="vault-label"
      onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      style={{
        minWidth: 0,
        height: 26,
        // The pill reaches past the name so the name keeps its column.
        margin: "0 0 0 -6px",
        padding: "0 6px",
        border: "none",
        borderRadius: 8,
        fontFamily: "inherit",
        fontSize: 14,
        fontWeight: 500,
        cursor: "pointer",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      }}
      {...tip.handlers}
    >
      {name}
      {tip.shown && !open && (
        <Tooltip
          label="Switch storage location"
          shortcut={SHORTCUTS.openVault}
          anchor={ref.current}
          placement="below"
          testId="chrome-tooltip"
        />
      )}
    </button>
  );
}

/**
 * The location row while notes are being picked: how many, and the way out.
 * It changes in place, so nothing under it moves. A drag needs the row back as
 * the root's name, which it lights: both are here and CSS shows one
 * (`.sidebar-picking` in GlobalStyles).
 */
function PickingLabel({ count, name, onDone, TEXT }) {
  const text = {
    fontSize: 14,
    fontWeight: 500,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    minWidth: 0,
  };
  return (
    <>
      <span
        role="status"
        data-testid="selection-count"
        className="sidebar-picking"
        style={{ ...text, color: TEXT.primary }}
      >
        {count} selected
      </span>
      <span aria-hidden="true" className="sidebar-picking-root" style={text}>
        {name}
      </span>
      <button
        type="button"
        className="sidebar-vault-label sidebar-picking"
        onClick={onDone}
        style={{
          flexShrink: 0,
          marginLeft: "auto",
          color: TEXT.primary,
          height: 26,
          padding: "0 8px",
          border: "none",
          borderRadius: 8,
          fontFamily: "inherit",
          fontSize: 14,
          fontWeight: 500,
          cursor: "pointer",
        }}
      >
        Done
      </button>
    </>
  );
}

const NO_PINS = [];

const Sidebar = memo(function Sidebar({
  activeNote,
  toggle,
  renameNote,
  setCtxMenu,
  renameFolder,
  createFolder,
  createNote,
  handleSidebarPointerDown,
  // The same drag for the phone's finger (phone/useRowHold.ts).
  rowTouch,
  // The location's pinned note ids, in their order (hooks/usePinned.ts).
  pinned = NO_PINS,
  // Move a pin before another, or last (null).
  onPlacePin,
  selectedNotes,
  handleNoteClick,
  clearSelection,
  // A menu on a note outside the selection (hooks/useMultiSelect.js).
  passSelection,
  // Notes are being picked (Select in a row's menu): a click picks.
  selecting = false,
  bulkDeleteNotes,
  ctxMenuNoteId,
  ctxMenuFolderId,
  // Desktop only: the Notes row's Search glyph opens the search palette.
  onOpenSearch,
  // The tree's ⌘⌫: the same confirmed deletes as the row menus.
  deleteNote,
  deleteFolder,
  // The vault: its path (the key its view is kept under), the vaults the app
  // has opened, and the files that are not notes. Desktop; empty on web.
  notesDir,
  vaults = [],
  otherFiles = [],
  onSwitchVault,
  // Settings, at the storage locations.
  onManageVaults,
  // A file that is not a note: opened in its own app, or trashed from the tree.
  onOpenFile,
  // The file shown in the note's place, whose row wears the open note's pill.
  openFilePath = null,
  trashFile,
  ctxMenuFileId,
  // Bumped by ⌘O: open the vault menu from the keyboard.
  vaultMenuRequest = 0,
  // The menu re-reads the list as it opens: a vault may have gone since.
  onVaultMenuOpen,
  // Desktop: the pinned Recently Deleted row. { open, onToggle }
  recentlyDeleted,
  // The phone: sync's state, said in Home's menu (useSyncStatus).
  sync = null,
  locations = [],
  loaded = true,
}) {
  const { sidebarVisible, sidebarWidth, fullScreen, toggleSidebar } = useLayout();
  // A hidden sidebar keeps its DOM — drag hit-tests and the scroll position
  // survive a collapse — but a zero-width, overflow-hidden panel still hands
  // its buttons to Tab and to a screen reader, and the editor header renders
  // the toggle, Search and New note while the panel is away. Its controls are
  // therefore inert while it is not showing, so exactly one of each is ever
  // reachable. Only the controls: `inert` on the whole column would also
  // swallow the second click of a double-click while the panel animates shut.
  const hiddenControls = !sidebarVisible;
  const { setSettingsOpen } = useSettings();
  const drawnScale = useDrawnScale();
  const { theme } = useTheme();
  const wordmarkTip = useTooltip();
  const wordmarkRef = useRef(null);
  const { BG, TEXT } = theme;
  const { noteData } = useNoteData();
  const {
    sidebarScrollRef,
    expanded,
    folderTree,
    sortedRootNotes,
    renamingFolder,
    setRenamingFolder,
    renamingNote,
    setRenamingNote,
    newFolder,
    newNotes,
    sortMode,
    setSortMode,
    editedAt,
  } = useSidebar();

  useRowHold(sidebarScrollRef, isPhone, rowTouch);

  // Anchor rect of the Sort button, or null when the Sort menu is closed.
  const [sortMenuAnchor, setSortMenuAnchor] = useState(null);
  const closeSortMenu = () => setSortMenuAnchor(null);

  // The vault menu under the vault's name: its anchor, and whether ⌘O opened it.
  const [vaultMenu, setVaultMenuState] = useState(null);
  const setVaultMenu = (next) => {
    if (next) onVaultMenuOpen?.();
    setVaultMenuState(next);
  };
  const closeVaultMenu = () => setVaultMenu(null);
  // The phone's locations, the open one as sync has it now: a connect or
  // disconnect shows at once.
  const liveLocations = useMemo(() => liveRows(locations, sync?.status), [locations, sync?.status]);
  // The phone's Home menu, under the ··· of its top row: its anchor while open.
  const [homeMenu, setHomeMenu] = useState(null);
  const syncTrouble = isPhone && sync?.status.state === "problem";
  const [vaultView, setVaultView] = useVaultView(notesDir || "web");
  const pinnedCollapsed = usePinnedCollapsed();
  const pinnedTip = useTooltip();
  const pinnedToggleRef = useRef(null);
  // The phone's open storage location: its own name, or until it has one the
  // Dropbox folder it syncs with, or "Phone".
  const vaultName =
    vaults.find((v) => v.current)?.name ??
    liveLocations.find((l) => l.open)?.name ??
    (!isPhone
      ? "Notes"
      : sync?.status.folder == null
        ? "Phone"
        : syncFolderName(sync.status.folder));
  // ⌘O, File → Open Vault…: the same menu from the keyboard, its open vault
  // active. The app shows a hidden sidebar first and asks once it has arrived.
  useEffect(() => {
    if (!vaultMenuRequest) return;
    // While notes are being picked the name is away: its row stands in.
    const label =
      document.querySelector('[data-testid="vault-label"]') ??
      document.querySelector(".sidebar-section-header[data-drop-root]");
    if (!label) return;
    onVaultMenuOpen?.();
    setVaultMenuState({ anchor: label.getBoundingClientRect(), fromKeyboard: true });
  }, [vaultMenuRequest, onVaultMenuOpen]);

  // Files that are not notes, where the tree shows them (utils/otherFiles.ts).
  const fileGroups = useMemo(() => groupOtherFiles(otherFiles, vaultView), [otherFiles, vaultView]);
  const filesIn = (folderPath) => fileGroups.byFolder.get(folderPath) ?? [];

  // ── The tree from the keyboard (WAI-ARIA tree pattern) ─────────────
  // One row is the tree's Tab stop (roving tabindex): the row last focused,
  // else the open note, else the first. Arrows move between the rows that
  // are showing; each row tells a screen reader its level and place.
  const treeRef = useRef(null);
  const [focusKey, setFocusKey] = useState(null);
  const pendingFocus = useRef(null);
  const treeRows = useMemo(
    () =>
      visibleTreeRows(folderTree, sortedRootNotes, expanded, (id) => treeNoteLabel(noteData[id]), {
        inFolder: (path) => fileGroups.byFolder.get(path) ?? [],
        attachments: fileGroups.attachments,
        fileLabel: baseName,
        attachmentLabel,
      }),
    [folderTree, sortedRootNotes, expanded, noteData, fileGroups],
  );
  const rowByKey = useMemo(() => new Map(treeRows.map((r) => [r.key, r])), [treeRows]);
  const tabKey = rowByKey.has(focusKey)
    ? focusKey
    : activeNote && rowByKey.has(noteKey(activeNote))
      ? noteKey(activeNote)
      : openFilePath && rowByKey.has(fileKey(openFilePath))
        ? fileKey(openFilePath)
        : treeRows[0]?.key;
  const focusRow = (key) => {
    setFocusKey(key);
    treeRef.current?.querySelector(`[data-tree-key="${CSS.escape(key)}"]`)?.focus();
  };
  // Picking begins from a menu, which hands focus back to the note's text,
  // where Escape and Enter are the editor's. The list takes it, unringed until
  // a key is used.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs as picking begins
  useEffect(() => {
    if (!selecting) return;
    const frame = requestAnimationFrame(() => {
      const list = sidebarScrollRef.current;
      if (!list || list.contains(document.activeElement)) return;
      const [first] = selectedNotes;
      const id = first && CSS.escape(first);
      const row =
        (id && list.querySelector(`[data-note-id="${id}"], [data-pinned-id="${id}"]`)) ||
        treeRef.current?.querySelector('[tabindex="0"]');
      row?.focus({ preventScroll: true });
      row?.setAttribute(POINTER_FOCUS, "");
    });
    return () => cancelAnimationFrame(frame);
  }, [selecting]);
  const rowProps = (key) => {
    const r = rowByKey.get(key);
    if (!r) return { tabIndex: -1 };
    return {
      "data-tree-key": key,
      tabIndex: key === tabKey ? 0 : -1,
      "aria-level": r.level,
      "aria-setsize": r.setsize,
      "aria-posinset": r.posinset,
      onFocus: (e) => {
        if (e.target === e.currentTarget) setFocusKey(key);
      },
    };
  };
  // A rename field closed by Enter or Escape hands focus back to its row
  // (else it fell to the page). A renamed folder's row is a new one, under
  // its new path once the rename lands: focus waits for it (`renamedTo`).
  const refocusAfterRename = (field, renamedTo) => {
    const row = field.closest("[data-tree-key]");
    if (renamedTo) awaitFocus(renamedTo, row?.dataset.treeKey);
    requestAnimationFrame(() => {
      // Only while nothing else has taken focus in the meantime (⌘N typed
      // straight after Enter lands in the new note's name).
      const at = document.activeElement;
      if (at && at !== document.body && !treeRef.current?.contains(at)) return;
      if (row?.isConnected) row.focus({ preventScroll: true });
      else treeRef.current?.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
    });
  };
  // Focus a row that is about to appear, once `gone` has left the tree: the
  // neighbour after ⌘⌫ (a folder waits for its confirm), a renamed folder.
  // A wish not met within a few seconds (a cancelled confirm) lapses.
  const awaitFocus = (key, gone) => {
    pendingFocus.current = { key, gone, until: Date.now() + 5000 };
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the rows change
  useEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    if (Date.now() > pending.until) {
      pendingFocus.current = null;
      return;
    }
    if (rowByKey.has(pending.gone) || !rowByKey.has(pending.key)) return;
    pendingFocus.current = null;
    // A closing confirm still holds focus for a frame or two; wait it out.
    // Focus anywhere else means the person has moved on.
    let frames = 0;
    const land = () => {
      const at = document.activeElement;
      if (at?.closest('[role="alertdialog"], [role="dialog"]') && ++frames < 30) {
        requestAnimationFrame(land);
        return;
      }
      if (at && at !== document.body && !treeRef.current?.contains(at)) return;
      focusRow(pending.key);
    };
    requestAnimationFrame(land);
  }, [rowByKey]);
  const onTreeKeyDown = (e) => {
    const rowEl = e.target;
    const key = rowEl?.dataset?.treeKey;
    const row = key && rowByKey.get(key);
    if (!row || e.defaultPrevented) return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === "Escape" && !mod) {
      // Picking notes ends first (useMultiSelect).
      if (selecting) return;
      // A layer that is open (a row's menu still taking focus) owns Escape.
      if (document.querySelector('[role="menu"], [role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      focusNote();
      return;
    }
    if (e.key === "F2") {
      e.preventDefault();
      if (row.kind === "note") setRenamingNote(row.id);
      else if (row.kind === "folder") setRenamingFolder(row.id);
      return;
    }
    if ((mod && e.key === "Backspace") || (!mod && e.key === "Delete")) {
      e.preventDefault();
      if (selecting && row.kind === "note" && isGroup(selectedNotes, row.id)) {
        bulkDeleteNotes?.([...selectedNotes]);
        return;
      }
      const i = treeRows.indexOf(row);
      // Past a folder's own contents: its next sibling, else the row above.
      let j = i + 1;
      while (j < treeRows.length && treeRows[j].level > row.level) j++;
      const next = treeRows[j] ?? treeRows[i - 1];
      if (next) awaitFocus(next.key, key);
      if (row.kind === "note") deleteNote?.(row.id);
      else if (row.kind === "folder") deleteFolder?.(row.id);
      else if (row.kind === "file") trashFile?.(row.id);
      return;
    }
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      if (row.kind === "attachments") return;
      const r = rowEl.getBoundingClientRect();
      const anchor = rowMenuAnchor({ left: r.right - 28, right: r.right }, r);
      // As a right-click: a note outside the selection is acted on alone.
      if (row.kind === "note" && !selectedNotes?.has(row.id)) passSelection?.();
      setCtxMenu({ x: anchor.left, y: anchor.bottom, anchor, type: row.kind, id: row.id });
      return;
    }
    if (mod || e.altKey) return;
    const move = treeMove(treeRows, key, e.key);
    if (NAV_KEYS.has(e.key) || move) e.preventDefault();
    if (!move) return;
    if ("focus" in move) focusRow(move.focus);
    else toggle(rowByKey.get(move.expand ?? move.collapse).id);
  };

  // Render a note row at given depth
  const renderNote = (nId, depth) => {
    const n = noteData[nId];
    if (!n || n._draft) return null;
    // While picking, grey means picked: the open note gives its own up.
    const act = activeNote === nId && !selecting;
    const sel = selectedNotes?.has(nId);
    // The row that opened the note menu (··· or right-click) holds its hover
    // pill and keeps its dots visible until the menu closes.
    const menuOpen = ctxMenuNoteId === nId;
    // Desktop: quiet row grammar — a full-width pill; hover, selection and
    // multi-select all use neutral BG.hover, and the active note is
    // distinguished by ink (TEXT.primary, never bold), never by accent. The
    // open note's pill and ink are `.is-open`, never `.is-held`: the phone's
    // Home draws neither, and says no row is selected. A note's
    // title starts where a folder at the same depth puts its glyph (SPINE +
    // depth × `treeIndent`, the folder row's own padding), so notes
    // and folders at one depth share a left edge and a folder's name is further
    // right only by its glyph. The folder popup keeps its notes on TEXT_COL
    // (PathTreeMenu), a deliberate difference.
    return (
      <button
        key={nId}
        data-note-id={nId}
        role="treeitem"
        aria-selected={selecting ? sel : act && !isPhone}
        {...rowProps(noteKey(nId))}
        onClick={(e) => handleNoteClick(nId, e)}
        // Double-click = rename in place: the row swaps its title for the same
        // inline input folders use. The two single-clicks it also fires just
        // open the note, harmlessly.
        onDoubleClick={renamingNote !== nId && !selecting ? () => setRenamingNote(nId) : undefined}
        className={[
          "sidebar-note sidebar-row",
          sel || menuOpen ? "is-held" : "",
          act ? "is-open" : "",
          renamingNote === nId ? "is-renaming" : "",
          // A note that just landed here (Move to…, a drag in the path's
          // popup) wears the pill for a beat, as a duplicated folder does.
          newNotes?.has(nId) ? "is-new" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!sel) passSelection?.();
          setCtxMenu({ x: e.clientX, y: e.clientY, type: "note", id: nId });
        }}
        style={{
          // The open note's ink is `.is-open`'s, never bold.
          ...treeRowStyle(depth, sel ? TEXT.primary : act ? undefined : TEXT.secondary),
          gap: 5,
          appearance: "none",
          WebkitAppearance: "none",
        }}
      >
        {renamingNote === nId ? (
          <RenameField
            name={n.title}
            label="Rename note"
            style={renameFieldStyle(theme, ROW_NAME_SIZE)}
            onRename={(value) => renameNote(nId, value)}
            onClose={() => setRenamingNote(null)}
            onKeyClose={(field) => refocusAfterRename(field)}
          />
        ) : (
          <span
            style={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              flex: 1,
              // An unnamed note (a new one under the caret, a cleared name)
              // reads `Untitled` a step quieter, so the row is never blank
              // and a note really called Untitled still looks named.
              // So does a note whose text a sync service keeps online, or
              // one whose file cannot be opened as text.
              color: n.title && !n.offloaded && !n.unreadable ? undefined : TEXT.muted,
            }}
          >
            {n.title || "Untitled"}
          </span>
        )}
        {n.offloaded && renamingNote !== nId && (
          <span
            role="img"
            aria-label="Not downloaded"
            data-testid="offloaded-mark"
            style={{ display: "flex", flexShrink: 0, color: TEXT.muted }}
          >
            <OffloadedIcon />
          </span>
        )}
        {n.unreadable && renamingNote !== nId && (
          <span
            role="img"
            aria-label="Can’t be opened as text"
            data-testid="unreadable-mark"
            style={{ display: "flex", flexShrink: 0, color: TEXT.muted }}
          >
            <UnreadableIcon />
          </span>
        )}
        {/* Trailing ··· opens the same note menu as right-click. The slot is
            zero-width at rest so a long title truncates against the full row;
            hovering the row (or keyboard focus) expands it and the title
            re-truncates shorter — sizing lives in .sidebar-note-more in
            GlobalStyles, so no inline width/margin here except while the menu
            holds the slot open. span+role, tabIndex -1: a real button nested
            in the treeitem button is invalid HTML and fails axe
            nested-interactive; the row itself stays the keyboard path (focus
            reveals the dots, right-click opens the menu). */}
        <span
          role="button"
          tabIndex={-1}
          aria-label="Note actions"
          title="Note actions"
          className="sidebar-note-more"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (!sel) passSelection?.();
            const btn = e.currentTarget.getBoundingClientRect();
            const row = e.currentTarget.closest("[data-note-id]").getBoundingClientRect();
            // Drop below the row, left edge shifted left of the dots, growing
            // rightward into the editor; above the row when there is no room
            // (rowMenuAnchor). Right-click keeps cursor placement.
            const anchor = rowMenuAnchor(btn, row);
            setCtxMenu({ x: anchor.left, y: anchor.bottom, anchor, type: "note", id: nId });
          }}
          style={{
            // Inline styles out-specify the class's collapsed rest state,
            // holding the slot open (and inked) while this row's menu is up.
            opacity: menuOpen ? 1 : undefined,
            width: menuOpen ? 20 : undefined,
            height: 24,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 6,
            cursor: "pointer",
          }}
        >
          <MoreHorizontalIcon size={16} />
        </span>
      </button>
    );
  };

  // Render a folder and its children recursively
  const renderFolder = (folder, depth) => {
    const folderPath = folder._path || folder.name;
    // Coerced so aria-expanded is always announced — with no chevron it is the
    // only programmatic expansion signal (undefined would omit the attribute).
    const isOpen = !!expanded[folderPath];
    const files = filesIn(folderPath);
    const hasChildren = folder.children.length > 0 || folder.notes.length > 0 || files.length > 0;
    // The row that opened the folder menu (··· or right-click) holds its pill
    // and its actions until the menu, or the icon and colour picker it led to,
    // closes, as a note row does.
    const folderMenuOpen = ctxMenuFolderId === folderPath;
    return (
      <div key={folderPath}>
        <button
          data-folder-path={folderPath}
          role="treeitem"
          aria-expanded={isOpen}
          {...rowProps(folderKey(folderPath))}
          className={[
            "sidebar-folder sidebar-row lift-ink",
            folderMenuOpen ? "is-held" : "",
            renamingFolder === folderPath ? "is-renaming" : "",
            // A folder the app has just made wears the row pill for a beat, so
            // the copy is found rather than hunted for (SidebarContext).
            newFolder === folderPath ? "is-new" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          // A click toggles, every click; no double-click rename, by decision:
          // the first click of the pair would toggle the folder under the
          // field, which reads as a glitch. A folder is renamed from its
          // ··· menu, as ChatGPT's projects are. Notes keep double-click, since
          // a click on a note only opens it.
          onClick={() => toggle(folderPath)}
          onContextMenu={(e) => {
            e.preventDefault();
            setCtxMenu({ x: e.clientX, y: e.clientY, type: "folder", id: folderPath });
          }}
          // Folder glyph on the SPINE, name on TEXT_COL, the note rows' pill.
          style={treeRowStyle(depth, TEXT.secondary)}
        >
          {/* No disclosure chevron — the whole row toggles, the open-folder icon
              and indented children carry the state. aria-expanded still announces
              it. A plain glyph inherits the row's currentColor like the other nav icons. */}
          <FolderGlyph path={folderPath} open={isOpen} />
          {renamingFolder === folderPath ? (
            <RenameField
              name={folder.name}
              label="Rename folder"
              style={renameFieldStyle(theme, ROW_NAME_SIZE)}
              onRename={(value) => renameFolder(folderPath, value.trim())}
              onClose={() => setRenamingFolder(null)}
              // The renamed folder's row is a new one, under its new path.
              onKeyClose={(field, value) => {
                const name = value?.trim();
                const parent = parentFolder(folderPath);
                refocusAfterRename(
                  field,
                  name ? folderKey(parent ? `${parent}/${name}` : name) : undefined,
                );
              }}
            />
          ) : (
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                flex: 1,
              }}
            >
              {folder.name}
            </span>
          )}
          {/* Trailing New note and ··· (ChatGPT's project rows):
              what a folder does, write here and organise here. Zero-width
              at rest so a long name truncates against the full row, revealed
              on row hover or focus exactly as a note row's dots are
              (.sidebar-folder-actions in GlobalStyles), held open while this
              row's menu is up. New note (named for the folder, so it is never
              the sidebar pill's own name) makes the note inside this folder;
              ··· opens the same folder menu as right-click, growing rightward.
              span+role, tabIndex -1, as the note dots: a real button inside
              the treeitem button fails axe nested-interactive; the row stays
              the keyboard path (right-click opens the menu). Clicks stop here
              so the row does not toggle. */}
          <span
            className="sidebar-folder-actions"
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              opacity: folderMenuOpen ? 1 : undefined,
              width: folderMenuOpen ? FOLDER_ACTIONS_W : undefined,
            }}
          >
            <span
              role="button"
              tabIndex={-1}
              aria-label={`New note in ${folder.name}`}
              title={`New note in ${folder.name}`}
              className="sidebar-folder-action"
              onClick={(e) => {
                e.stopPropagation();
                createNote(folderPath);
              }}
            >
              <NewNoteIcon size={16} />
            </span>
            <span
              role="button"
              tabIndex={-1}
              aria-label="Folder actions"
              title="Folder actions"
              className="sidebar-folder-action"
              onClick={(e) => {
                e.stopPropagation();
                const btn = e.currentTarget.getBoundingClientRect();
                const row = e.currentTarget.closest("[data-folder-path]").getBoundingClientRect();
                const anchor = rowMenuAnchor(btn, row);
                setCtxMenu({
                  x: anchor.left,
                  y: anchor.bottom,
                  anchor,
                  type: "folder",
                  id: folderPath,
                });
              }}
            >
              <MoreHorizontalIcon size={16} />
            </span>
          </span>
        </button>
        {hasChildren && (
          <Collapsible open={isOpen}>
            {/* An indent guide, a hairline dropping from the
                folder glyph's left side through its children; the line ending is
                what says "this folder ends here" in a mixed tree. */}
            <GuidedGroup bottom={ROW_GAP} left={TREE_SPINE + TREE_GUIDE_X + depth * treeIndent}>
              {folder.children.map((child) => renderFolder(child, depth + 1))}
              {folder.notes.map((nId) => renderNote(nId, depth + 1))}
              {files.map((path) => renderFile(path, depth + 1))}
            </GuidedGroup>
          </Collapsible>
        )}
      </div>
    );
  };

  // A file that is not a note: its name on a note's column with no glyph, and
  // its type a small muted tag at the row's right edge (it is what tells
  // `report` the PDF from `report` the note, and it stays whole when a long
  // name is cut). The row is named by the whole filename. A click shows it in
  // the note's place, and the row then wears the open note's pill. Not
  // draggable and not renamed here
  // (an attachment renamed would break the notes that embed it, since a
  // rename rewrites no links).
  const renderFile = (path, depth, label = baseName(path)) => {
    const { shown: name, type } = nameAndType(label);
    const menuOpen = ctxMenuFileId === path;
    const shown = openFilePath === path && !selecting;
    return (
      <button
        key={path}
        type="button"
        data-file-path={path}
        role="treeitem"
        aria-label={label}
        aria-selected={shown && !isPhone}
        {...rowProps(fileKey(path))}
        // Not a note, so not to be picked: faded, and a click neither opens it
        // nor loses what is.
        aria-disabled={selecting || undefined}
        className={`sidebar-file sidebar-row${menuOpen ? " is-held" : ""}${shown ? " is-open" : ""}`}
        onClick={() => !selecting && onOpenFile?.(path)}
        onContextMenu={(e) => {
          e.preventDefault();
          setCtxMenu({ x: e.clientX, y: e.clientY, type: "file", id: path });
        }}
        style={{ ...treeRowStyle(depth, shown ? undefined : TEXT.secondary), gap: 8 }}
      >
        <span
          style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}
        >
          {name}
        </span>
        {type && (
          <span data-file-type style={{ ...FILE_TYPE_TAG, color: TEXT.muted }}>
            {type}
          </span>
        )}
      </button>
    );
  };

  // The attachment store, the root's last row when shown: a paperclip, not a
  // folder, because it is the app's store for what notes embed rather than
  // one of the user's folders. It opens like a folder and holds nothing else.
  const renderAttachments = () => {
    const files = fileGroups.attachments;
    if (!files) return null;
    const isOpen = !!expanded[ATTACHMENTS_PATH];
    return (
      <div key={ATTACHMENTS_KEY}>
        <button
          type="button"
          role="treeitem"
          aria-expanded={isOpen}
          {...rowProps(ATTACHMENTS_KEY)}
          className="sidebar-attachments sidebar-row lift-ink"
          data-testid="attachments-row"
          onClick={() => toggle(ATTACHMENTS_PATH)}
          onContextMenu={(e) => e.preventDefault()}
          style={treeRowStyle(0, TEXT.secondary)}
        >
          <AttachmentsIcon />
          <span style={{ flex: 1 }}>Attachments</span>
        </button>
        {files.length > 0 && (
          <Collapsible open={isOpen}>
            <GuidedGroup bottom={ROW_GAP} left={TREE_SPINE + TREE_GUIDE_X}>
              {files.map((path) => renderFile(path, 1, attachmentLabel(path)))}
            </GuidedGroup>
          </Collapsible>
        )}
      </div>
    );
  };

  // A folder the app has just made brings itself into view, by the least the
  // list has to move: a copy lands in alphabetical order, which may be off
  // screen in a long tree.
  useEffect(() => {
    if (!newFolder) return;
    const row = sidebarScrollRef.current?.querySelector(
      `[data-folder-path="${CSS.escape(newFolder)}"]`,
    );
    row?.scrollIntoView({ block: "nearest" });
  }, [newFolder, sidebarScrollRef]);
  useEffect(() => {
    const first = newNotes?.values().next().value;
    if (!first) return;
    const row = sidebarScrollRef.current?.querySelector(`[data-note-id="${CSS.escape(first)}"]`);
    row?.scrollIntoView({ block: "nearest" });
  }, [newNotes, sidebarScrollRef]);

  // Pinned: a second route to a note, never a move, so the note keeps its row
  // in the tree, and both are lit while it is open. A plain row: it opens the
  // note, and its ··· or a right-click is the note's own menu, where Unpin is.
  const livePinned = pinned.filter((id) => noteData[id] && !noteData[id]._draft);
  // Two pins of one name are told apart by their folders, and only then.
  const pinnedHints = pinHints(
    livePinned.map((id) => ({ id, title: noteData[id].title, folder: noteData[id].folder })),
  );
  // One Tab stop, as the tree is: the pin last focused, else the open note's,
  // else the first. Arrows walk the pins; ⌘⇧↑/↓ move the focused one.
  const [pinFocus, setPinFocus] = useState(null);
  const pinStop = [pinFocus, activeNote].find((id) => livePinned.includes(id)) ?? livePinned[0];
  const onPinKeyDown = (e, nId) => {
    if (e.defaultPrevented || e.target !== e.currentTarget) return;
    const mod = e.metaKey || e.ctrlKey;
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    const i = livePinned.indexOf(nId);
    if (step && !e.altKey && mod === e.shiftKey) {
      e.preventDefault();
      const to = i + step;
      if (to < 0 || to >= livePinned.length) return;
      if (!mod) {
        e.currentTarget.parentElement
          ?.querySelector(`[data-pinned-id="${CSS.escape(livePinned[to])}"]`)
          ?.focus();
        return;
      }
      // The rows glide to the new order, as after a drag.
      const section = e.currentTarget.closest("[data-pin-zone]");
      const before = pinTops(section);
      flushSync(() => onPlacePin?.(nId, livePinned[step > 0 ? to + 1 : to] ?? null));
      settlePins(section, before);
      return;
    }
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      const anchor = rowMenuAnchor({ left: r.right - 28, right: r.right }, r);
      passSelection?.();
      setCtxMenu({ x: anchor.left, y: anchor.bottom, anchor, type: "note", id: nId });
      return;
    }
    if (e.key === "Escape" && !mod) {
      if (selecting) return;
      if (document.querySelector('[role="menu"], [role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      focusNote();
    }
  };
  const renderPinned = (nId) => {
    const n = noteData[nId];
    const menuOpen = ctxMenuNoteId === nId;
    const sel = selecting && selectedNotes.has(nId);
    const act = activeNote === nId && !selecting;
    const openMenu = (anchor, x, y) => {
      passSelection?.();
      setCtxMenu({ x, y, anchor, type: "note", id: nId });
    };
    return (
      <button
        key={nId}
        type="button"
        data-pinned-id={nId}
        tabIndex={nId === pinStop ? 0 : -1}
        onFocus={() => setPinFocus(nId)}
        onKeyDown={(e) => onPinKeyDown(e, nId)}
        aria-pressed={selecting ? sel : undefined}
        onClick={(e) => handleNoteClick(nId, selecting ? e : {})}
        className={[
          "sidebar-note sidebar-row",
          sel || menuOpen ? "is-held" : "",
          act ? "is-open" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu(undefined, e.clientX, e.clientY);
        }}
        style={{
          ...treeRowStyle(0, sel ? TEXT.primary : act ? undefined : TEXT.secondary),
          gap: 5,
          appearance: "none",
          WebkitAppearance: "none",
        }}
      >
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            flex: 1,
            color: n.title ? undefined : TEXT.muted,
          }}
        >
          {n.title || "Untitled"}
          {pinnedHints.has(nId) && (
            <span data-pin-hint="" style={{ marginLeft: 6, color: TEXT.muted }}>
              {pinnedHints.get(nId)}
            </span>
          )}
        </span>
        <span
          role="button"
          tabIndex={-1}
          aria-label="Note actions"
          className="sidebar-note-more"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            const btn = e.currentTarget.getBoundingClientRect();
            const rowRect = e.currentTarget.closest("[data-pinned-id]").getBoundingClientRect();
            const anchor = rowMenuAnchor(btn, rowRect);
            openMenu(anchor, anchor.left, anchor.bottom);
          }}
          style={{
            opacity: menuOpen ? 1 : undefined,
            width: menuOpen ? 20 : undefined,
            height: 24,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 6,
            cursor: "pointer",
          }}
        >
          <MoreHorizontalIcon size={16} />
        </span>
      </button>
    );
  };
  // Present only while something is pinned: it comes with the first pin and
  // goes with the last.
  const pinnedSection = !isPhone && livePinned.length > 0 && (
    <fieldset
      aria-label="Pinned"
      data-testid="pinned-section"
      // Where a sidebar drag pins or reorders (hooks/pinDrop.ts).
      data-pin-zone=""
      style={{
        margin: 0,
        // The section stands clear of the location's row by more than a
        // row's gap, so the two lists read as two. Closed, the air goes with
        // the rows, at their pace.
        marginBottom: pinnedCollapsed ? 0 : PINNED_GAP,
        transition: prefersReducedMotion() ? undefined : `margin-bottom ${FOLDER_ANIM_MS}ms ease`,
        padding: 0,
        border: "none",
        minWidth: 0,
        flexShrink: 0,
      }}
    >
      {/* The name and its chevron are one control: ink lifts on hover, no
          box (the location's name below has the pill, and opens a menu). The
          chevron shows on hover or focus, and stays while the section is
          closed: what is hidden is explained. CSS in GlobalStyles. */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          height: SECTION_HEADER_H,
          boxSizing: "border-box",
          paddingLeft: SECTION_HEADER_LEFT,
          marginTop: NOTES_ROW_GAP,
          marginBottom: SECTION_CONTENT_GAP,
        }}
      >
        <button
          type="button"
          className={
            pinnedCollapsed ? "sidebar-pinned-toggle is-collapsed" : "sidebar-pinned-toggle"
          }
          aria-expanded={!pinnedCollapsed}
          data-testid="pinned-toggle"
          ref={pinnedToggleRef}
          {...pinnedTip.handlers}
          onClick={() => setPinnedCollapsed(!pinnedCollapsed)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            height: 26,
            margin: 0,
            padding: 0,
            border: "none",
            fontFamily: "inherit",
            fontSize: 14,
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          Pinned
          {/* One glyph; closed, it turns to point at the name. */}
          <span
            className="sidebar-pinned-chevron"
            style={{
              display: "flex",
              transform: `rotate(${pinnedCollapsed ? -90 : 0}deg)`,
            }}
          >
            <FoldChevronIcon size={12} />
          </span>
          {pinnedTip.shown && (
            <Tooltip
              label={pinnedCollapsed ? "Show pinned" : "Hide pinned"}
              anchor={pinnedToggleRef.current}
              placement="below"
              testId="chrome-tooltip"
            />
          )}
        </button>
      </div>
      {/* The folders' own slide, so every fold in the column moves alike. */}
      <Collapsible open={!pinnedCollapsed}>{livePinned.map(renderPinned)}</Collapsible>
    </fieldset>
  );

  // The list's head, above the scroller, so the scrollbar spans the list
  // alone: New note and the list's name with its controls. The phone has none:
  // New note is the teal button at the foot, and the name, New folder and Sort
  // are in Home's menu (HomeMenu), so the cards stand right under the top row.
  // Pinned, then the location's row: both scroll with the list, so the
  // scrollbar starts under New note, but the location's row stays at the
  // scroller's top: the root drop target and its controls never leave.
  const headRows = !isPhone && (
    <>
      {pinnedSection}
      <div
        inert={hiddenControls}
        style={{
          flexShrink: 0,
          background: theme.BG.standard,
          position: "sticky",
          top: 0,
          zIndex: 1,
        }}
      >
        <SectionHeader
          label={
            selecting ? (
              <PickingLabel
                count={selectedNotes.size}
                name={vaultName}
                onDone={clearSelection}
                TEXT={TEXT}
              />
            ) : vaults.length > 0 ? (
              <VaultLabel
                name={vaultName}
                open={vaultMenu !== null}
                onOpen={(anchor) => setVaultMenu({ anchor, fromKeyboard: false })}
              />
            ) : (
              vaultName
            )
          }
          TEXT={TEXT}
          dropRoot
          menuOpen={sortMenuAnchor !== null || vaultMenu !== null}
        >
          {!selecting && (
            <>
              <SectionAction
                onClick={() => createFolder(null)}
                label="New folder"
                shortcut={SHORTCUTS.newFolder}
              >
                <NewFolderIcon size={SECTION_GLYPH} />
              </SectionAction>
              <SectionAction
                onClick={(e) => setSortMenuAnchor(e.currentTarget.getBoundingClientRect())}
                label="Sort"
                aria-haspopup="menu"
                aria-expanded={sortMenuAnchor !== null}
                active={sortMenuAnchor !== null}
              >
                <SortIcon size={SECTION_GLYPH} />
              </SectionAction>
            </>
          )}
        </SectionHeader>
      </div>
    </>
  );

  const listHead = (
    <div inert={hiddenControls} style={{ background: theme.BG.standard, flexShrink: 0 }}>
      {/* On the phone the cards stand a little clear of the top row's field. */}
      <div style={{ height: isPhone ? 12 : COLUMN_HEAD_GAP }} />
      {!isPhone && <SidebarNewNote onClick={() => createNote(null)} TEXT={TEXT} />}
    </div>
  );

  // Pinned under the tree however long it is: where a deleted note waits,
  // always in the same place (Apple Notes hides it when empty; a row that
  // comes and goes is harder to trust). No count: no other row carries one,
  // and a number reads as something to clear, which a safety net is not.
  const recentlyDeletedRow = recentlyDeleted && (
    <button
      type="button"
      data-testid="recently-deleted-row"
      className={`sidebar-row lift-ink${recentlyDeleted.open ? " is-held" : ""}`}
      aria-haspopup="dialog"
      aria-expanded={recentlyDeleted.open}
      onClick={recentlyDeleted.onToggle}
      style={{ ...treeRowStyle(0, TEXT.secondary), marginBottom: 0 }}
    >
      <TrashIcon />
      <span style={{ flex: 1 }}>Recently Deleted</span>
    </button>
  );

  return (
    <div
      className="panel-motion"
      style={{
        // The column is its full width whatever the wrapper is showing
        // of it, and slides out under the window's edge as the wrapper
        // closes over it, never `flex: 1` in a tweening wrapper, which
        // would re-lay it out every frame. Nothing inside reflows; the
        // contents fade instead, out
        // as the slide begins and in as it ends. `transform: none` at
        // rest, never an identity translate, so nothing fixed inside
        // the column gains a containing block. Once the slide has
        // ended the column is `visibility: hidden` (flipped at the end
        // of the hide and at the start of the show), so its rows are
        // out of the tab order and off the accessibility tree while
        // the DOM and scroll position stay; `inert` on the whole
        // column would break a double-click mid-slide.
        // On the phone it is Home: the whole screen, swapped with the note;
        // the move between them is a copy's (phone/screenMotion.ts).
        width: isPhone ? "100%" : sidebarWidth,
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        transform: sidebarVisible || isPhone ? "none" : `translateX(${-sidebarWidth}px)`,
        opacity: sidebarVisible ? 1 : 0,
        visibility: sidebarVisible ? "visible" : "hidden",
        transition: isPhone
          ? undefined
          : `${panelTransition("transform")}, opacity ${PANEL_FADE_MS}ms ease ${
              sidebarVisible ? PANEL_MS - PANEL_FADE_MS : 0
            }ms, visibility 0s linear ${sidebarVisible ? 0 : PANEL_MS}ms`,
      }}
    >
      {/* Sidebar header: wordmark left, panel toggle right near the divider.
          On macOS Electron the native traffic lights sit in this row too
          (hiddenInset, no title bar): the wordmark shifts right to clear them
          (not in full screen, where macOS hides them) and the whole header
          doubles as the window drag region — the wordmark and toggle opt back
          out so they stay clickable. */}
      <div
        data-drag-region=""
        inert={hiddenControls}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: CHROME_TOP + (isPhone ? TOUCH : CHROME_BTN),
          boxSizing: "border-box",
          // Children are centred, so top padding shifts them by half of it.
          // Height is unchanged, so nothing below the header moves.
          paddingTop: HEADER_NUDGE * 2,
          // On the phone the N stands 2px inside the column's spine: the cards under
          // it have round corners, and its straight side level with them read as
          // standing out. The ··· stands where the note's own does (CHROME_INSET),
          // so it does not move between Home and a note.
          paddingLeft: trafficLightsShown(fullScreen)
            ? trafficInset(drawnScale)
            : isPhone
              ? TREE_SPINE + 2
              : TREE_SPINE,
          paddingRight: isPhone ? CHROME_INSET : HEADER_RIGHT_INSET,
          flexShrink: 0,
          WebkitAppRegion: isElectronMac ? "drag" : undefined,
        }}
      >
        {isPhone ? (
          // The phone's one row: the N, the Search field and the ··· (HomeChrome).
          <HomeTop
            onTop={() => sidebarScrollRef.current && scrollToTop(sidebarScrollRef.current)}
            onSearch={onOpenSearch}
            onMenu={setHomeMenu}
            menuOpen={homeMenu !== null}
            syncTrouble={syncTrouble}
            syncState={sync?.status.state}
          />
        ) : (
          <>
            <button
              data-testid="wordmark-settings-button"
              ref={wordmarkRef}
              className="wordmark-button"
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Notes — open Settings"
              style={{
                position: "relative",
                background: "none",
                border: "none",
                cursor: "pointer",
                padding: 0,
                display: "flex",
                alignItems: "center",
                flexShrink: 0,
                WebkitAppRegion: "no-drag",
              }}
              onMouseEnter={(e) => {
                if (fromTouch(e)) return;
                wordmarkTip.handlers.onMouseEnter();
              }}
              onMouseLeave={wordmarkTip.handlers.onMouseLeave}
              onMouseDown={wordmarkTip.handlers.onMouseDown}
              onMouseUp={wordmarkTip.handlers.onMouseUp}
              onFocus={wordmarkTip.handlers.onFocus}
              onBlur={wordmarkTip.handlers.onBlur}
              onKeyDown={wordmarkTip.handlers.onKeyDown}
            >
              {/* WORDMARK_H, 18px: a label, not a headline — at 20 it out-shouted
              the note's H1. Drawn in the theme's ink (Wordmark picks the
              per-theme asset); the 0.92-opacity stand-in for a black asset is
              gone with it. */}
              <Wordmark height={WORDMARK_H} litMark />
              {/* The wordmark is the one control nothing marks as clickable: the
              chip is what says it opens Settings. */}
              {wordmarkTip.shown && (
                <Tooltip
                  label="Settings"
                  shortcut={SHORTCUTS.settings}
                  anchor={wordmarkRef.current}
                  placement="below"
                  testId="chrome-tooltip"
                />
              )}
            </button>
            {/* Search and the toggle, one group at the chrome row's own gap. The
            same two neighbours the collapsed header shows, so Search keeps
            its place beside the toggle in both sidebar states. */}
            <div style={{ display: "flex", alignItems: "center", gap: BTN_GAP, flexShrink: 0 }}>
              <ChromeButton onClick={onOpenSearch} label="Search notes" shortcut={SHORTCUTS.search}>
                <SearchIcon size={18} />
              </ChromeButton>
              <ChromeButton
                onClick={toggleSidebar}
                label="Toggle sidebar"
                shortcut={SHORTCUTS.toggleSidebar}
              >
                <SidebarToggleIcon />
              </ChromeButton>
            </div>
          </>
        )}
      </div>

      {/* The drop zone (useSidebarDrag): the vault row above the scroller is
          a target as much as the rows in it. */}
      <div
        data-drop-zone=""
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          position: isPhone ? "relative" : undefined,
        }}
      >
        {isPhone && <RootDropBar name={vaultName} inset={TREE_SPINE} />}
        {listHead}

        {/* The list's scroller: the tree alone on the desktop, results and the
          tree on a phone. */}
        <div
          ref={sidebarScrollRef}
          className={selecting ? "sidebar-scroll is-picking" : "sidebar-scroll"}
          onPointerDown={handleSidebarPointerDown}
          // A click in the empty space under the list ends picking. Only there:
          // the slivers between rows are too easily hit.
          onClick={(e) => {
            const end = treeRef.current?.getBoundingClientRect().bottom;
            if (selecting && end !== undefined && e.clientY > end) clearSelection();
          }}
          style={{
            flex: 1,
            overflow: "auto",
            display: "flex",
            flexDirection: "column",
            // The phone's list runs under Android's gesture bar; its last row
            // scrolls clear of that and of the New note button (HomeFoot).
            padding: isPhone ? `0 0 calc(${HOME_LIST_END}px + ${NAV_BAR_H})` : "0 0 2px",
          }}
        >
          {/* The phone: the notes edited last, under the top row and over the list. */}
          {headRows}
          {isPhone && (
            <RecentCards
              noteData={noteData}
              editedAt={editedAt}
              onOpen={handleNoteClick}
              inset={TREE_SPINE}
            />
          )}
          {/* The phone: the same pins in the vault's order, then the
              location's name over the tree. */}
          {isPhone && (
            <HomeSections
              pinned={livePinned}
              renderPinned={renderPinned}
              name={vaultName}
              inset={TREE_SPINE}
            />
          )}
          {/* The vault header: where you are, and everything that makes
              something. It is also the root drop target, so it stays
              put however empty the vault is. Folders come first,
              alphabetical; root notes follow in the sort preference,
              exactly as inside a folder — the root is a folder. */}
          {/* The vault row is a title with quiet controls: New folder and
              Sort, revealed on row hover or focus (held while the Sort
              menu is open), at the 16px row tier so they read with the
              folder glyphs below, not with the chrome row above. */}
          {vaultMenu && (
            <VaultMenu
              anchor={vaultMenu.anchor}
              fromKeyboard={vaultMenu.fromKeyboard}
              vaults={vaults}
              view={vaultView}
              setView={setVaultView}
              onSwitch={(path) => onSwitchVault?.(path)}
              onManage={() => onManageVaults?.()}
              onClose={closeVaultMenu}
            />
          )}
          {homeMenu && (
            <HomeMenu
              anchor={homeMenu}
              name={vaultName}
              sync={sync}
              sortMode={sortMode}
              setSortMode={setSortMode}
              onNewFolder={() => createFolder(null)}
              onRecentlyDeleted={recentlyDeleted?.onToggle}
              onSettings={() => setSettingsOpen(true)}
              onClose={() => setHomeMenu(null)}
            />
          )}
          {sortMenuAnchor && (
            <SortMenu
              anchor={sortMenuAnchor}
              sortMode={sortMode}
              setSortMode={setSortMode}
              onClose={closeSortMenu}
            />
          )}
          {/* An empty tree fails axe, so the element exists only with rows. */}
          {/* The unfiltered tree: the palette's query never reaches the
              sidebar, which stays exactly as it was behind the scrim. */}
          {folderTree.length > 0 ||
          sortedRootNotes.length > 0 ||
          filesIn("").length > 0 ||
          fileGroups.attachments ? (
            <div
              role="tree"
              aria-label={vaultName}
              aria-multiselectable={selecting || undefined}
              ref={treeRef}
              onKeyDown={onTreeKeyDown}
            >
              {folderTree.map((f) => renderFolder(f, 0))}
              {/* No breath before the root notes: the guide line ending
                  says the folder ended; the row rhythm stays even. */}
              {sortedRootNotes.map((nId) => renderNote(nId, 0))}
              {filesIn("").map((path) => renderFile(path, 0))}
              {renderAttachments()}
            </div>
          ) : (
            // The phone's Home is the whole screen: an empty one says so, or it reads as not
            // loaded; one still being read says nothing, since its notes are about to show.
            isPhone &&
            loaded && (
              <p
                style={{
                  margin: 0,
                  padding: `12px ${TREE_SPINE}px`,
                  fontSize: PHONE_LABEL_SIZE,
                  color: TEXT.muted,
                }}
              >
                No notes yet
              </p>
            )
          )}
        </div>
      </div>
      {isPhone ? (
        <HomeFoot onNewNote={() => createNote(null)} />
      ) : (
        recentlyDeletedRow && (
          <div style={{ borderTop: `1px solid ${BG.divider}`, padding: "6px 0", flexShrink: 0 }}>
            {recentlyDeletedRow}
          </div>
        )
      )}
    </div>
  );
});

export default Sidebar;
