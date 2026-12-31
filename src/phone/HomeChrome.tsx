import {
  CheckIcon,
  MoreHorizontalIcon,
  NewNoteIcon,
  RefreshIcon,
  SearchIcon,
} from "../components/Icons";
import type { MenuAnchor } from "../components/Menu";
import Wordmark from "../components/Wordmark";
import { TOUCH } from "../constants/layout";
import { useTheme } from "../hooks/useTheme";
import { NAV_BAR_H } from "../utils/uiScale";
import { useSyncedTick } from "./syncTurn";

/** The teal New note button's side: 80 on screen. */
const NEW_NOTE_SIZE = 72;

/** The N's height in the top row. */
const MARK_H = 28;

/** The air on either side of the Search field: to the N, and to the ···'s dots. */
const FIELD_GAP = 20;
/** The least of it, beside the N, at a large interface size. */
const FIELD_GAP_MIN = 8;
/** How far the ···'s dots stand inside their button: an 18px glyph, centred, its dots 3px inside it. */
const MORE_INSET = (TOUCH - 18) / 2 + 3;

/** Air that gives way before the field beside it does. */
const Air = ({ width, least }: { width: number; least: number }) => (
  <span aria-hidden="true" style={{ flex: `0 1000 ${width}px`, minWidth: least }} />
);

/**
 * Sync at work, seen without opening the menu: at the Search field's far end
 * the arrows turn while a pass runs (one long enough to show at all:
 * `SYNCING_SHOWS_AFTER_MS`) and end in a tick for a moment. Nothing at rest,
 * offline or in trouble: the ···'s dot and its menu say those. Part of the
 * field, so a tap on it opens Search; it does nothing of its own, and is
 * drawn for the eye alone (the menu's row says sync's state in words).
 */
function SyncMark({ state }: { state: string }) {
  const turning = state === "syncing";
  const done = useSyncedTick(turning, state);
  if (!turning && !done) return null;
  return (
    <span
      aria-hidden="true"
      data-testid={turning ? "home-sync-turning" : "home-sync-synced"}
      className="motion-fade home-search-sync"
      style={{ display: "flex", marginLeft: "auto", flexShrink: 0 }}
    >
      <span className={turning ? "sync-turning" : undefined} style={{ display: "flex" }}>
        {turning ? <RefreshIcon size={16} /> : <CheckIcon size={16} />}
      </span>
    </span>
  );
}

const PLAIN = { border: "none", background: "transparent", padding: 0, font: "inherit" } as const;

/**
 * Home's one top row on the phone: the N (the brand; a tap takes the list
 * back to its top, and leads nowhere), a field that opens Search, and the ···
 * whose menu holds everything else (`HomeMenu`): one way to each thing. The
 * ··· is the note's own ··· button (EditorChrome): its size and corners, on
 * the row's grey while its menu is open. It carries a dot only while sync
 * needs the person; sync at work shows at the field's far end (`SyncMark`). The field
 * stands as far from the N as from the ···'s dots, which sit inside a button
 * wider than they are. At a large interface size that air goes first, then the
 * field's own; its word is never cut short (`.home-search-in`, GlobalStyles).
 * A press brightens the N (`.home-mark`, GlobalStyles).
 */
export function HomeTop({
  onTop,
  onSearch,
  onMenu,
  menuOpen,
  syncTrouble,
  syncState = "off",
}: {
  onTop: () => void;
  onSearch: () => void;
  onMenu: (anchor: MenuAnchor) => void;
  menuOpen: boolean;
  syncTrouble: boolean;
  /** Sync's state as Home shows it. */
  syncState?: string;
}) {
  const { theme } = useTheme();
  const { TEXT, BG } = theme;
  return (
    <div style={{ display: "flex", alignItems: "center", flexGrow: 1, minWidth: 0 }}>
      {/* A mark beside the field, not a block as tall as it: the field is the row's height. */}
      <button
        type="button"
        data-testid="home-mark"
        className="home-mark"
        aria-label="Back to top"
        onClick={onTop}
        style={{
          ...PLAIN,
          height: TOUCH,
          display: "flex",
          alignItems: "center",
          flexShrink: 0,
        }}
      >
        <Wordmark height={MARK_H} markOnly />
      </button>
      <Air width={FIELD_GAP} least={FIELD_GAP_MIN} />
      <button
        type="button"
        data-testid="home-search"
        aria-label="Search notes"
        onClick={onSearch}
        style={{
          ...PLAIN,
          // As wide as it needs to be roomy, so the air beside it shrinks first.
          flex: "1 1 140px",
          minWidth: 0,
          height: TOUCH,
          containerType: "inline-size",
          borderRadius: 12,
          background: BG.hover,
          color: TEXT.muted,
          fontSize: 16,
          textAlign: "left",
        }}
      >
        <span className="home-search-in">
          <SearchIcon size={18} />
          <span className="home-search-word">Search</span>
          <SyncMark state={syncState} />
        </span>
      </button>
      <Air width={FIELD_GAP - MORE_INSET} least={0} />
      <button
        type="button"
        data-testid="home-more"
        className="press"
        aria-label={syncTrouble ? "More. Sync needs attention" : "More"}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={(e) => onMenu(e.currentTarget.getBoundingClientRect())}
        style={{
          ...PLAIN,
          position: "relative",
          width: TOUCH,
          height: TOUCH,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          borderRadius: 6,
          background: menuOpen ? BG.hover : "transparent",
          // The note's ··· and every chrome button: muted at rest, full ink while held.
          color: menuOpen ? TEXT.primary : TEXT.muted,
        }}
      >
        <MoreHorizontalIcon />
        {syncTrouble && (
          <span
            data-testid="home-sync-dot"
            style={{
              position: "absolute",
              top: 9,
              right: 7,
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: theme.SEMANTIC.warning,
              // A ring of the ground it is on, so the dot reads apart from the glyph under it.
              boxShadow: `0 0 0 2px ${menuOpen ? BG.hover : BG.standard}`,
            }}
          />
        )}
      </button>
    </div>
  );
}

/** How far the New note button stands from the side of the screen. */
const NEW_NOTE_SIDE = 20;
/**
 * How far it stands above the bottom of the screen's usable part: a little
 * more than from the side, since the gesture bar under it makes that gap
 * read smaller than it is. Judged on a Pixel.
 */
export const NEW_NOTE_LIFT = 24;
/** The air between the list's last row and the button, once scrolled to the end. */
const NEW_NOTE_CLEAR = 12;
/**
 * The room the list keeps at its end on the phone, over the gesture bar's
 * own (`NAV_BAR_H`): the New note button standing over the list's corner and
 * a little air, so the last row scrolls wholly clear of the button.
 */
export const HOME_LIST_END = NEW_NOTE_LIFT + NEW_NOTE_SIZE + NEW_NOTE_CLEAR;

/**
 * Where the phone's toasts stand: over the gesture bar, and on Home over the
 * New note button too, by the air the list's last row keeps. A toast that
 * waits for its × would otherwise cover the one button Home has. On a note
 * with a bar at its foot (the formatting bar, a deleted note's Restore), over
 * that: `barH` is its height, 0 with none.
 */
export const toastFoot = (onHome: boolean, barH = 0) =>
  !onHome && barH
    ? `${barH + 8}px`
    : `calc(${onHome ? HOME_LIST_END : NEW_NOTE_LIFT}px + ${NAV_BAR_H})`;

/**
 * Home's foot on the phone is New note alone, standing over the list's
 * corner: the one teal surface in the app, so the thing done most is the
 * easiest to find and reach. The list runs to the bottom of the screen
 * behind it (Recently Deleted is in Home's menu). Its glyph is white on the
 * mark by Tyr's choice (about 2:1): the button's place, size and colour say
 * what it is, not the glyph alone.
 */
export function HomeFoot({ onNewNote }: { onNewNote: () => void }) {
  const { theme } = useTheme();
  return (
    // No height of its own: the button hangs from the foot of the screen.
    <div style={{ position: "relative", flexShrink: 0, height: 0 }}>
      <button
        type="button"
        className="press"
        data-testid="home-new-note"
        aria-label="New note"
        onClick={onNewNote}
        style={{
          ...PLAIN,
          position: "absolute",
          right: NEW_NOTE_SIDE,
          bottom: `calc(${NEW_NOTE_LIFT}px + ${NAV_BAR_H})`,
          width: NEW_NOTE_SIZE,
          height: NEW_NOTE_SIZE,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 22,
          background: theme.ACCENT.primary,
          color: theme.ACCENT.onAccent,
        }}
      >
        <NewNoteIcon size={29} />
      </button>
    </div>
  );
}
