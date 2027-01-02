import { useEffect, useRef } from "react";
import { useTheme } from "../hooks/useTheme";
import { Z } from "../constants/zIndex";
import { useLayout, useSourceView } from "../context/LayoutContext";
import { useDrawnScale } from "../context/SettingsContext";
import {
  SidebarToggleIcon,
  MoreHorizontalIcon,
  SearchIcon,
  NewNoteIcon,
  SourceViewIcon,
  HistoryIcon,
  CloseIcon,
  BackIcon,
} from "./Icons";
import DeletedNoteButton from "./DeletedNoteButton";
import FileControls from "./FileControls";
import { hasWindowStrip, isElectronMac, isMac, isPhone } from "../utils/platform";
import { WINDOW_STRIP_H as STRIP_H } from "../constants/layout";
import { BTN_GAP, CHROME_BTN, TOUCH, trafficInset } from "../constants/layout";
import { PANEL_MS } from "../tokens/motion";
import { STATUS_BAR_H } from "../utils/uiScale";
import { Tooltip, shortcutLabel, useTooltip } from "./Tooltip";
import { tagPillGround } from "../styles/tagPill";
import { historyShortcut } from "../utils/noteHistory";

/**
 * The editor's own chrome: two fixed corners, no horizontal strip.
 *
 * Left, only while the sidebar is not showing: the panel toggle, New note and
 * Search. When the sidebar IS showing those three live in it (see
 * Sidebar.jsx), so exactly one of each exists at any moment and it always
 * means the same thing. The trio fades in at the corner as the panel finishes
 * leaving (tokens/motion.js). Undo and Redo are the menu bar's
 * (electron/appMenu.ts).
 *
 * Right, the note's ··· menu — the active note's actions, and Settings under a
 * separator. It is rendered with no active note too, carrying Settings alone:
 * app settings must never need a note to reach. While the Markdown view is on,
 * a lit `</>` stands left of it: the mode's one mark on screen, and its way
 * back. It is not there at rest; the ··· menu, View and ⌘/ open
 * the view.
 *
 * Between the two, centred on the pane, the note's path and name (NotePath,
 * rendered by EditorArea at the top of its scroller so the note scrolls under
 * it); the band it sits in starts `chromePathInset` from the editor's left
 * edge and stops `CHROME_PATH_RIGHT_INSET` short of its right, so it never
 * reaches a control in either sidebar state, and it is the window's drag
 * region on macOS.
 *
 * On macOS Electron the native traffic lights render over our chrome
 * (hiddenInset, no title bar): expanded, they share the sidebar header, which
 * doubles as the window drag region; collapsed, they sit alone at the top-left
 * and the left group shifts right of them (MAC_TRAFFIC_INSET), with the path
 * band keeping the window draggable. In full screen macOS takes the lights
 * away (and nothing can be dragged), so the inset falls back to the ordinary
 * one (`trafficLightsShown`).
 */

export const CHROME_INSET = 10;
/** Top of the chrome row's buttons; centres them on the traffic lights
 *  (main.js trafficLightPosition.y = CHROME_TOP + CHROME_BTN / 2). */
export const CHROME_TOP = 7;
/**
 * The Windows and Linux menu strip's height (WindowStrip), which every control
 * fixed to the window's top stands below; 0 on the Mac and the web.
 */
export const WINDOW_STRIP_H = hasWindowStrip ? STRIP_H : 0;
/** Where a control fixed to the window's top stands, `offset` below the row's top. */
const fixedTop = (offset) =>
  isPhone ? `calc(${offset}px + ${STATUS_BAR_H})` : offset + WINDOW_STRIP_H;
export {
  CHROME_BTN,
  BTN_GAP,
  MAC_TRAFFIC_INSET,
  trafficInset,
  SIDEBAR_HANDLE_W,
} from "../constants/layout";
import { fromTouch } from "../utils/touch";
/** Air between the path's band and the control groups either side of it; less
 *  on the phone, whose larger boxes hold air of their own. */
export const PATH_AIR = isPhone ? 6 : 12;
/**
 * Whether the traffic lights are on screen to be cleared: macOS Electron, and
 * not in full screen, where macOS hides them and the inset would be dead space
 * in front of the wordmark and the collapsed group. `fullScreen` is
 * LayoutContext's; every inset that keys off the lights asks this, never
 * `isElectronMac` alone.
 */
export const trafficLightsShown = (fullScreen = false) => isElectronMac && !fullScreen;
/** The chrome row's control box: the desktop's 32, a touch target on the phone. */
export const CHROME_BOX = isPhone ? TOUCH : CHROME_BTN;
/** The controls left of the path while the sidebar is hidden: the toggle, New
 *  note and Search; on the phone, ‹ alone (Home holds the other two). */
const LEFT_GROUP = isPhone ? 1 : 3;
/** Back and Forward, left of the path in both sidebar states (NotePath), their
 *  boxes touching so the pair reads as one control; the desktop's only (the
 *  phone has Home and the system's Back). */
export const HISTORY_GROUP = isPhone ? 0 : 2;
const groupWidth = (n) => n * CHROME_BOX + (n - 1) * BTN_GAP;
/** The collapsed trio's fade-in, timed to end with the panel's slide. */
const TRIO_FADE_MS = PANEL_MS / 2;

/**
 * Where the left-hand controls begin, measured from the EDITOR's left edge.
 * Collapsed that edge is the viewport's, and on macOS the group starts right
 * of the traffic lights (unless full screen has hidden them); expanded the
 * sidebar holds the corner and the group takes the editor's own inset.
 * `scale` is the interface size as a factor (`useDrawnScale`): the lights
 * keep their size on screen, so the inset that clears them is divided by it.
 */
export const chromeControlsLeft = (collapsed, fullScreen = false, scale = 1) =>
  collapsed && trafficLightsShown(fullScreen) ? trafficInset(scale) : CHROME_INSET;

/**
 * Where the path's band begins, measured from the editor's left edge: past
 * the whole visible control group, not just the toggle, plus its air. Counted
 * from CHROME_INSET or the toggle alone, controls would sit on the note's
 * name. Keep this beside the group it measures — the two must move
 * together.
 */
export const chromePathInset = (collapsed, fullScreen = false, scale = 1) =>
  historyLeft(collapsed, fullScreen, scale) + HISTORY_GROUP * CHROME_BOX + PATH_AIR;

/**
 * Where Back and Forward begin, from the editor's left edge: after the
 * collapsed trio, else at the editor's own inset. On the phone, which has
 * none, the end of the left group, so the path's inset is the group's alone.
 */
export const historyLeft = (collapsed, fullScreen = false, scale = 1) =>
  chromeControlsLeft(collapsed, fullScreen, scale) +
  (collapsed ? groupWidth(LEFT_GROUP) + (HISTORY_GROUP ? BTN_GAP : 0) : 0);

/**
 * Where the path's band ends, measured from the editor's right edge: the ···,
 * the room the Markdown view's `</>` takes beside it, and the air. Reserved
 * whether the view is on or not, so switching never moves the path.
 */
export const CHROME_PATH_RIGHT_INSET = CHROME_INSET + groupWidth(isPhone ? 1 : 2) + PATH_AIR;

/**
 * The same for a viewed file, whose controls stand where `</>` would: the
 * ···, their measured width beside it, and the air.
 */
export const chromePathRightInset = (controlsW) =>
  controlsW > 0
    ? CHROME_INSET + CHROME_BOX + BTN_GAP + controlsW + PATH_AIR
    : CHROME_PATH_RIGHT_INSET;

/**
 * The shell's shortcuts as the chips show them: the map in useAppKeyboard
 * and the menu's accelerators (electron/appMenu.ts), and the three must agree.
 */
export const SHORTCUTS = {
  newNote: shortcutLabel({ key: "N" }),
  newFolder: shortcutLabel({ key: "N", shift: true }),
  openVault: shortcutLabel({ key: "O" }),
  search: shortcutLabel({ key: "P" }),
  settings: shortcutLabel({ key: "," }),
  toggleSidebar: shortcutLabel({ key: "\\" }),
  sourceView: shortcutLabel({ key: "/" }),
  back: historyShortcut(-1, isMac),
  forward: historyShortcut(1, isMac),
};

/**
 * A 32px chrome control. Its name is a chip under it (Tooltip), never a
 * native `title`: `label` is the chip and the accessible name, `shortcut` the
 * pill beside it. Disabled is `aria-disabled`, not the attribute, so a greyed
 * Undo still takes the pointer and keyboard focus and still says `Undo ⌘Z`
 * (a natively disabled button shows nothing); the click is dropped here.
 */
export function ChromeButton({
  onClick,
  label,
  shortcut,
  ariaLabel,
  disabled,
  keepSelection,
  // Held in the hover state (surface and primary ink) while whatever it opened
  // is open, so the pointer leaving for the popup does not drop it.
  active,
  // A mode that is on (the Markdown view): the glyph in the accent ink on the
  // tag pill's teal wash, a step stronger under the pointer. Never the grey
  // of hover, which reads as a hovered button.
  lit,
  // A panel that is open (a PDF's page column): the glyph alone in the accent
  // ink, no wash, quieter than a mode.
  on,
  // The chip's side: above for a control at the window's foot.
  tipPlacement = "below",
  children,
  style,
  ...rest
}) {
  const { theme } = useTheme();
  const { BG, TEXT, ACCENT } = theme;
  const tip = useTooltip();
  const restBg = lit ? tagPillGround(theme) : active ? BG.hover : "none";
  const restInk = lit || on ? ACCENT.text : active ? TEXT.primary : TEXT.muted;
  const ref = useRef(null);
  // The hover's paint is the element's own, so a control greyed under the
  // pointer (Back, at the list's start) drops it here: the leave below does
  // not repaint a disabled one, and the render does not touch an unchanged style.
  useEffect(() => {
    if (!disabled || !ref.current) return;
    ref.current.style.background = restBg;
    ref.current.style.color = restInk;
  }, [disabled, restBg, restInk]);
  return (
    <button
      type="button"
      className="press chrome-button"
      {...rest}
      ref={ref}
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled || undefined}
      // A press on a history button must not take the editor's selection with
      // it: preventing the mousedown default leaves the caret and any selected
      // run exactly where they were, so typing continues after the undo.
      // Keyboard focus and Enter/Space are untouched by this.
      onMouseDown={(e) => {
        if (keepSelection) e.preventDefault();
        tip.handlers.onMouseDown();
      }}
      onMouseUp={tip.handlers.onMouseUp}
      onFocus={tip.handlers.onFocus}
      onBlur={tip.handlers.onBlur}
      onKeyDown={(e) => {
        tip.handlers.onKeyDown(e);
        if (disabled && (e.key === "Enter" || e.key === " ")) e.preventDefault();
      }}
      aria-label={ariaLabel || label}
      style={{
        position: "relative",
        width: CHROME_BOX,
        height: CHROME_BOX,
        background: restBg,
        border: "none",
        borderRadius: 6,
        cursor: disabled ? "default" : "pointer",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 0,
        color: restInk,
        // Disabled reads as inactive ink, never as a second colour: the glyph
        // is the same one, just further back.
        opacity: disabled ? 0.4 : 1,
        transition:
          "background var(--motion-fast), color var(--motion-fast), opacity var(--motion-fast)",
        // Chrome buttons can sit inside window drag regions (sidebar header,
        // collapsed strip) — keep them clickable there. Harmless on web.
        WebkitAppRegion: "no-drag",
        ...style,
      }}
      onMouseEnter={(e) => {
        if (fromTouch(e)) return;
        tip.handlers.onMouseEnter();
        if (disabled) return;
        e.currentTarget.style.background = lit ? tagPillGround(theme, true) : BG.hover;
        e.currentTarget.style.color = lit || on ? ACCENT.text : TEXT.primary;
      }}
      onMouseLeave={(e) => {
        tip.handlers.onMouseLeave();
        if (disabled || active) return;
        e.currentTarget.style.background = lit ? restBg : "transparent";
        e.currentTarget.style.color = restInk;
      }}
    >
      {children}
      {tip.shown && (
        <Tooltip
          label={label}
          shortcut={shortcut}
          anchor={ref.current}
          placement={tipPlacement}
          testId="chrome-tooltip"
        />
      )}
    </button>
  );
}

export default function EditorChrome({
  activeNote,
  onNoteActions,
  // The ···'s menu (or Version History in its place) is open: the ··· stays lit.
  noteActionsOpen = false,
  onNewNote,
  onOpenSearch,
  onToggleSourceView,
  // Version History with a version on screen: the pill that says so, and the
  // question typing into it asks. { time, moment, listOpen, onToggleList,
  // onBack, ask, onRestore, onDismissAsk }
  past,
  // A file shown in the note's place (useFileView): its controls stand left of the ···.
  fileView = null,
}) {
  const { sidebarVisible, fullScreen, toggleSidebar, revealSidebar } = useLayout();
  const drawnScale = useDrawnScale();
  const [sourceView] = useSourceView(activeNote);
  const { theme } = useTheme();
  const collapsed = !sidebarVisible;

  // The left controls belong to the editor, so they start at its left edge,
  // which collapsed is the viewport's. An expanded sidebar leaves the
  // editor's side of the row empty.
  const trioLeft = chromeControlsLeft(true, fullScreen, drawnScale);

  return (
    <>
      {collapsed && (
        <div
          className="panel-motion"
          style={{
            position: "fixed",
            top: fixedTop(CHROME_TOP),
            left: trioLeft,
            zIndex: Z.TOOLBAR,
            // In after the panel has gone, not over it: the sidebar's own
            // toggle slides out under the window's edge and this one takes
            // the corner as it arrives.
            animation: `fadeIn ${TRIO_FADE_MS}ms ease ${PANEL_MS - TRIO_FADE_MS}ms both`,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: BTN_GAP }}>
            {isPhone ? (
              <ChromeButton onClick={revealSidebar} label="Back to notes">
                <BackIcon />
              </ChromeButton>
            ) : (
              <>
                <ChromeButton
                  onClick={toggleSidebar}
                  label="Toggle sidebar"
                  shortcut={SHORTCUTS.toggleSidebar}
                  data-sidebar-toggle
                >
                  <SidebarToggleIcon />
                </ChromeButton>
                <ChromeButton onClick={onNewNote} label="New note" shortcut={SHORTCUTS.newNote}>
                  <NewNoteIcon size={18} />
                </ChromeButton>
                <ChromeButton
                  onClick={onOpenSearch}
                  label="Search notes"
                  shortcut={SHORTCUTS.search}
                >
                  <SearchIcon size={18} />
                </ChromeButton>
              </>
            )}
          </div>
        </div>
      )}
      <div
        style={{
          position: "fixed",
          top: fixedTop(CHROME_TOP),
          right: CHROME_INSET,
          zIndex: Z.TOOLBAR,
          display: "flex",
          alignItems: "center",
          gap: BTN_GAP,
        }}
      >
        {past?.deleted && (
          // A deleted note on screen: its own button, alone, in the ···'s place.
          <DeletedNoteButton
            onRestore={past.onRestore}
            onPurge={past.onPurge}
            onClose={past.onBack}
          />
        )}
        {past && !past.deleted && (
          // A version on screen is a mode, shown as the Markdown view's is: lit,
          // in the same slot, and the way back. The time shows or hides the
          // list; the × is Now.
          <div data-past-pill style={{ display: "flex", alignItems: "center" }}>
            <ChromeButton
              onClick={past.onToggleList}
              label={`${past.moment} · ${past.listOpen ? "Hide the list" : "Show the list"}`}
              lit
              style={{
                width: "auto",
                gap: 6,
                padding: "0 8px 0 10px",
                borderRadius: "6px 0 0 6px",
                fontSize: 13,
                fontWeight: 500,
                fontFamily: "inherit",
                whiteSpace: "nowrap",
              }}
            >
              <HistoryIcon />
              {past.time}
            </ChromeButton>
            <ChromeButton
              onClick={past.onBack}
              label="Back to now"
              shortcut="Esc"
              lit
              style={{ width: 26, borderRadius: "0 6px 6px 0" }}
            >
              <CloseIcon size={14} />
            </ChromeButton>
          </div>
        )}
        {past?.ask && (
          <div
            data-past-ask
            role="dialog"
            aria-label={past.deleted ? "Viewing a deleted note" : "Viewing an earlier version"}
            style={{
              position: "fixed",
              top: fixedTop(CHROME_TOP + CHROME_BTN + 6),
              right: CHROME_INSET + CHROME_BTN + BTN_GAP,
              width: 290,
              background: theme.BG.elevated,
              border: `1px solid ${theme.BG.divider}`,
              borderRadius: 12,
              boxShadow: theme.modalShadow,
              padding: "14px 14px 12px",
              zIndex: Z.CONTEXT_MENU + 2,
              color: theme.TEXT.primary,
              fontSize: 13.5,
              lineHeight: 1.5,
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                past.onDismissAsk();
              }
            }}
          >
            <p style={{ margin: "0 0 12px" }}>
              {past.deleted
                ? "This note is deleted. Restore it to edit it."
                : `You’re viewing ${past.time}. To edit, go back to now or restore this version.`}
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              {[
                past.deleted
                  ? { label: "Cancel", run: past.onDismissAsk }
                  : { label: "Back to Now", run: past.onBack },
                { label: "Restore", run: past.onRestore },
              ].map((b, i) => (
                <button
                  key={b.label}
                  type="button"
                  // biome-ignore lint/a11y/noAutofocus: the question takes the keys it answers
                  autoFocus={i === 0}
                  onClick={b.run}
                  className="settings-button"
                  style={{
                    height: 30,
                    padding: "0 12px",
                    borderRadius: 8,
                    border: `1px solid ${theme.button.border}`,
                    background: theme.button.bg,
                    color: theme.TEXT.primary,
                    fontSize: 13,
                    fontFamily: "inherit",
                    cursor: "pointer",
                  }}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {sourceView && activeNote && !past && (
          // Lit while the view is on: it says the mode is on, and it is the
          // way back. The chip names what a press does.
          <ChromeButton
            onClick={onToggleSourceView}
            label="Show formatted"
            shortcut={SHORTCUTS.sourceView}
            lit
            data-testid="source-view-toggle"
          >
            <SourceViewIcon />
          </ChromeButton>
        )}
        {fileView && !past?.deleted && <FileControls view={fileView} />}
        {!past?.deleted && (
          <ChromeButton
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              // Anchor the menu under the button, right-aligned to it.
              onNoteActions({ x: r.right, y: r.bottom + 4 });
            }}
            label={activeNote ? "Note actions" : fileView ? "File actions" : "App options"}
            active={noteActionsOpen}
          >
            <MoreHorizontalIcon />
          </ChromeButton>
        )}
      </div>
    </>
  );
}
