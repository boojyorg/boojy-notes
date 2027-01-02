import { useTheme } from "../hooks/useTheme";
import {
  REMOVE_X_ALPHA,
  TAG_PILL_RADIUS,
  TAG_PILL_TEXT_LIFT,
  tagPillCss,
  tagPillGround,
} from "../styles/tagPill";
import {
  ACTION_RADIUS,
  CHROME_BTN,
  LABEL_PAD_X,
  MENU_PAD,
  PHONE_LABEL_SIZE,
  PHONE_ROW_H,
  ROW_INSET,
  SCROLLBAR_W,
  TOUCH,
  TREE_ROW_H,
} from "../constants/layout";
import { Z } from "../constants/zIndex";
import { CHROME_TOP } from "./EditorChrome";
import {
  DROP_SETTLE_MS,
  EASE_EXIT,
  MOTION_VARS,
  NEW_ROW_MS,
  PANEL_EASE,
  SCREEN_IN_MS,
  SCREEN_OUT_MS,
  SCREEN_SHIFT,
} from "../tokens/motion";
import { useRhythm } from "../tokens/rhythm";
import { fontStack } from "../tokens/typography";
import { bandFill, withAlpha } from "../utils/selectionBand";
import { SEARCH_HIT_ALPHA, SEARCH_HIT_STEPS } from "../utils/searchHighlight";
import { LIST_MARKER_W } from "./EditableBlock";
import { settingsStyles } from "./settings/SettingsPrimitives";
import { isPhone } from "../utils/platform";

/** What the phone shades on a press (`:active`), and fades back out after. */
const PHONE_PRESSABLE = `html.is-phone :is(
  .press, .chrome-button, .sidebar-row, .sidebar-action-row, .sidebar-vault-label,
  .settings-location, .code-copy-btn, .callout-icon-btn,
  [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"],
  [role="option"], [role="treeitem"]
)`;

export default function GlobalStyles() {
  const { theme } = useTheme();
  const rhythm = useRhythm();

  return (
    <style>{`
        :root {
          --boojy-error-bg: ${theme.BG.darkest};
          --boojy-error-surface: ${theme.BG.surface};
          --boojy-error-text: ${theme.TEXT.primary};
          --boojy-error-muted: ${theme.TEXT.muted};
          --boojy-error-accent: ${theme.ACCENT.primary};
          --boojy-error-danger: ${theme.SEMANTIC.error};
          /* The focus ring is accent as ink, not the mark: the mark is 2:1 on
             Light's grounds and a ring has to show (3:1). */
          --boojy-focus-ring: ${theme.ACCENT.text};
          ${Object.entries(MOTION_VARS)
            .map(([name, value]) => `${name}: ${value};`)
            .join("\n          ")}
        }
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .sidebar-dragging *, .window-resizing * { transition: none !important; }
        /* A scale change (applyUiScale): only what is laid out from the scale. */
        .scale-changing .scale-fit { transition: none !important; }
        /* While the divider is dragged nothing else answers the pointer: a row
           or button passed over would light up as if it could be pressed. The
           drag itself listens on the window, and body keeps the cursor. */
        .sidebar-dragging body * { pointer-events: none !important; }
        /* The small clock (tokens/motion.js). A surface arrives wearing one
           of these: .motion-pop (a menu or dialog grows in), .motion-rise
           (a toast or the selection toolbar lifts in), .motion-fade (a scrim
           or tooltip). When it closes, useExitGhost leaves a copy wearing
           .motion-ghost that fades away, so the surface itself is gone at once.
           scale and translate are their own properties, so they never fight a
           surface's own transform, and a keyframe with only a start lands on
           whatever the surface rests at. */
        @keyframes motion-pop-in { from { opacity: 0; scale: var(--pop-from); } }
        @keyframes motion-rise-in { from { opacity: 0; translate: 0 var(--rise); } }
        @keyframes motion-fade-in { from { opacity: 0; } }
        /* The phone's two screens (phone/screenMotion.ts), on times of their own:
           the app arrives as the note over a copy of Home that holds still,
           and a copy of the note leaves over Home. The arrival fills
           backwards only, so the app is left with no transform. */
        @keyframes screen-in { from { opacity: 0; transform: translateX(${SCREEN_SHIFT}); } }
        @keyframes screen-out { to { opacity: 0; transform: translateX(${SCREEN_SHIFT}); } }
        .screen-ghost { position: fixed; top: 0; left: 0; width: 100%; pointer-events: none; }
        .screen-ghost.screen-under { z-index: -1; }
        .screen-ghost.screen-out {
          z-index: ${Z.OVERLAY};
          animation: screen-out ${SCREEN_OUT_MS}ms ${EASE_EXIT} both;
        }
        #root.screen-in { animation: screen-in ${SCREEN_IN_MS}ms ${PANEL_EASE} backwards; }
        @keyframes motion-glyph-in { from { opacity: 0; scale: 0.6; } }
        @keyframes motion-pop-out { to { opacity: 0; scale: 0.97; } }
        @keyframes motion-rise-out { to { opacity: 0; translate: 0 5px; } }
        @keyframes motion-fade-out { to { opacity: 0; } }
        /* Sync at work (the phone's Home menu): the arrows turn; still under reduced motion, below. */
        @keyframes sync-turn { to { rotate: 360deg; } }
        .sync-turning { animation: sync-turn 1s linear infinite; }
        .motion-pop {
          transform-origin: var(--motion-origin, top left);
          animation: motion-pop-in var(--motion-enter) var(--ease-enter) backwards;
        }
        .motion-rise { animation: motion-rise-in var(--motion-enter) var(--ease-enter) backwards; }
        .motion-fade { animation: motion-fade-in var(--motion-enter) var(--ease-enter) backwards; }
        /* The toast's one coloured mark lands a beat after its toast: the
           moment that says done. */
        .motion-glyph {
          animation: motion-glyph-in var(--motion-enter) var(--ease-enter)
            calc(var(--motion-fast) * 0.6) backwards;
        }
        .motion-from-end { --motion-origin: top right; }
        .motion-from-top { --motion-origin: top center; }
        .motion-from-bottom { --motion-origin: bottom left; }
        .motion-from-center { --motion-origin: center; }
        .motion-ghost {
          animation: motion-pop-out var(--motion-exit) var(--ease-exit) forwards !important;
          pointer-events: none !important;
        }
        .motion-ghost.motion-rise { animation-name: motion-rise-out !important; }
        .motion-ghost.motion-fade { animation-name: motion-fade-out !important; }
        /* The copy's insides must not replay their own arrival. */
        .motion-ghost .motion-pop, .motion-ghost .motion-rise,
        .motion-ghost .motion-fade, .motion-ghost .motion-glyph,
        .screen-ghost .motion-fade { animation: none !important; }
        /* Everything on the panel's clock (tokens/motion.js) carries this
           class; a reduced-motion user gets the two states and no travel.
           Keyframe animations (every popover's arrival, the loading pulse) are
           all travel or pulse, so none plays; a colour transition stays. */
        @media (prefers-reduced-motion: reduce) {
          .panel-motion, .theme-fade { transition: none !important; }
          .checkbox-tick, .press svg, .sidebar-section-action svg { transition: none !important; }
          .block-drop-marker, html.is-phone .home-mark img, .wordmark-lit img { transition: none !important; }
          *, *::before, *::after { animation: none !important; }
        }
        body.block-dragging { cursor: grabbing !important; user-select: none !important; }
        body.block-dragging * { cursor: grabbing !important; user-select: none !important; }
        /* Block drag handle (BlockDragHandle.jsx) follows the note-row ···
           grammar for reveal: muted ink at 0.55 beside the hovered block, gone
           while a drag is live. The grip is a control (a click selects), so
           hovering it takes the chrome controls' grey and ink. All states are
           CSS — no JS opacity handlers. */
        .block-drag-handle {
          opacity: 0.55;
          color: ${theme.TEXT.muted};
          animation: blockHandleIn 120ms ease;
          transition: opacity var(--motion-fast) ease, color var(--motion-fast) ease, background var(--motion-fast) ease;
        }
        @keyframes blockHandleIn { from { opacity: 0; } to { opacity: 0.55; } }
        .block-drag-handle:hover,
        .block-drag-handle[data-pressed] {
          opacity: 1;
          background: ${theme.BG.surface};
          color: ${theme.TEXT.primary};
        }
        body.block-dragging .block-drag-handle { opacity: 0 !important; }
        /* A picture's controls are for one at rest: gone from the original too while it travels. */
        body.block-dragging [data-drag-chrome] { display: none !important; }
        /* Insertion marker (useBlockDrag, painted on <body>): where the block
           lands on release. 3px of the accent at 40% — accent is allowed as a
           2-3px marker, never as a surface, and a drop line is a caret between
           blocks. Height is read back by the hook to centre it in the gap. */
        .block-drop-marker {
          position: fixed;
          height: 3px;
          border-radius: 1.5px;
          pointer-events: none;
          z-index: 999;
          background: color-mix(in srgb, ${theme.ACCENT.primary} 40%, transparent);
          transition: top var(--motion-fast) var(--ease-enter);
        }
        * { box-sizing: border-box; }
        /* Firefox only. Chromium 121+ IGNORES every ::-webkit-scrollbar rule on any
           element that sets scrollbar-width or scrollbar-color, so declaring these
           globally silently killed the thumb hover state in Electron and Chrome.
           Chromium supports this selector and skips the block; Firefox doesn't and
           takes it, so it still gets a thin themed bar. Don't hoist these out. */
        @supports not selector(::-webkit-scrollbar) {
          * { scrollbar-width: thin; scrollbar-color: ${theme.scrollbar.thumb} transparent; }
        }
        /* The phone styles no scrollbar: an unstyled one is Android's own,
           drawn over the content while it scrolls and gone at rest, as in
           every app there. A styled bar would take a lane of its own. */
        ${
          isPhone
            ? ""
            : `
        ::-webkit-scrollbar { width: ${SCROLLBAR_W}px; height: ${SCROLLBAR_W}px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-corner { background: transparent; }
        /* 12px of hit area, 7px of visible thumb: the transparent border is padding
           the grab target, not the ink. Use background-color (not the background
           shorthand) in the state rules — the shorthand resets background-clip and
           the thumb would jump to full width on hover. The 2.5px border is what
           standardises the visible weight at 7px with the sidebar bar; fractional borders are exact on retina, and may
           round a device pixel unevenly on 1× displays. */
        ::-webkit-scrollbar-thumb {
          background-color: ${theme.scrollbar.thumb};
          background-clip: padding-box;
          border: 2.5px solid transparent;
          border-radius: 999px;
        }
        ::-webkit-scrollbar-thumb:hover { background-color: ${theme.scrollbar.thumbHover}; }
        ::-webkit-scrollbar-thumb:active { background-color: ${theme.scrollbar.thumbActive}; }
        /* The note's bar starts below the chrome row (NotePath's sticky band,
           measured from the scroller's own top), never behind the ···. */
        .editor-scroll::-webkit-scrollbar-track { margin-top: ${CHROME_TOP + CHROME_BTN}px; }
        /* A long note's or list's thumb stays tall enough to grab. These two
           alone: in a menu or a code block it would fill the track. */
        .editor-scroll::-webkit-scrollbar-thumb:vertical,
        .sidebar-scroll::-webkit-scrollbar-thumb:vertical { min-height: 40px; }
        /* Sidebar-only scrollbar geometry. Same 7px
           visible pill as the global bar, but beside the divider: 3px border
           on the content side, 2px on the edge side, so the ink sits 2px off
           the line (the divider's grab area takes the nearer pixel). Same
           colours as the global bar. Pairs with ROW_INSET_RIGHT in Sidebar.jsx. */
        .sidebar-scroll::-webkit-scrollbar-thumb {
          border-left-width: 3px;
          border-right-width: 2px;
        }
        /* A capped menu's bar: MENU_PAD between it and the row pills, as on
           the menu's other side, and 2px off the surface's edge. Its gutter is
           13px, one wider than the app's: 4px of border, 7px of ink, 2px of
           border. The track starts 6px down so the ink clears the 12px corner. */
        .menu-scroll::-webkit-scrollbar { width: ${MENU_PAD + 7 + 2}px; }
        .menu-scroll::-webkit-scrollbar-track { margin-block: 3.5px; }
        .menu-scroll::-webkit-scrollbar-thumb {
          border-left-width: ${MENU_PAD}px;
          border-right-width: 2px;
        }
        `
        }
        /* Note-row ··· reveal. Hidden at rest and on a merely-selected row;
           row hover or keyboard focus shows muted dots; hovering the control
           itself lifts them to primary ink. The slot takes NO width at rest so
           a long title truncates against the full row, and re-truncates only
           20px + the row gap shorter while the dots are revealed. Width snaps
           (a sliding re-truncation reads worse than an instant one) — only
           the ink transitions. An open menu holds the slot via
           inline styles in Sidebar.jsx. */
        /* Rest ground for the drag's drop targets when their inline background is
           absent. A folder row is a <button>: with no inline background it falls to
           the UA's buttonface (#EFEFEF), which no theme covers. Inline values, the
           row's own rest colour and the drag's paint alike, still win over this. */
        [data-folder-path], [data-drop-root] { background: transparent; }
        .sidebar-note-more {
          opacity: 0;
          width: 0;
          overflow: hidden;
          color: ${theme.TEXT.muted};
          transition: opacity var(--motion-fast), color var(--motion-fast);
        }
        .sidebar-note:hover .sidebar-note-more,
        .sidebar-note:focus-visible .sidebar-note-more {
          opacity: 1;
          width: 20px;
        }
        .sidebar-note-more:hover {
          opacity: 1;
          color: ${theme.TEXT.primary};
        }
        /* A folder row's trailing New note and ···: the note
           row's slot grammar, two glyph boxes wide. Zero-width at rest,
           revealed on row hover or focus; muted, each glyph primary on its
           own hover. Sidebar.jsx holds the slot open inline while the row's
           menu is up. */
        .sidebar-folder-actions {
          opacity: 0;
          width: 0;
          overflow: hidden;
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
          color: ${theme.TEXT.muted};
          transition: opacity var(--motion-fast);
        }
        .sidebar-folder:hover .sidebar-folder-actions,
        .sidebar-folder:focus-visible .sidebar-folder-actions {
          opacity: 1;
          width: 44px;
        }
        .sidebar-folder-action {
          width: 20px;
          height: 24px;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 6px;
          cursor: pointer;
          transition: color var(--motion-fast);
        }
        .sidebar-folder-action:hover { color: ${theme.TEXT.primary}; }
        /* The sidebar's rows: the neutral pill on hover, while held (a
           selection, a row whose menu is up: .is-held) and on what is open
           beside the list (.is-open), which also takes the primary ink (its
           row sets no ink of its own); ink lifts to primary on hover where
           the row's label is muted (.lift-ink). A drag's drop paint is
           inline, so it still wins. The phone's Home has nothing open beside
           it, so .is-open marks no row there, by pill or by ink: the grey
           would read as a press held. */
        .sidebar-row {
          background-color: transparent;
          transition: background-color var(--motion-fast), color var(--motion-fast);
        }
        .sidebar-row:hover, .sidebar-row.is-held, :where(html:not(.is-phone)) .sidebar-row.is-open {
          background-color: ${theme.BG.hover};
        }
        /* Off the phone a tree row's grey and ink change at once, in and
           out: a fade is always a step behind a pointer sweeping down the
           list. The rows outside the tree (New note, Recently Deleted) are
           single controls and keep the fade; the phone keeps its press
           fading out. */
        :where(html:not(.is-phone)) [role="tree"] .sidebar-row { transition: none; }
        /* While rows are selected the open note keeps its ink but not its
           pill, so every grey row is one the selection's menu acts on. */
        [data-selecting] .sidebar-row.is-open:not(.is-held, :hover) { background-color: transparent; }
        .sidebar-row.is-open { color: ${theme.TEXT.secondary}; }
        :where(html:not(.is-phone)) .sidebar-row.is-open { color: ${theme.TEXT.primary}; }
        .sidebar-row.lift-ink:hover, .sidebar-row.lift-ink.is-held { color: ${theme.TEXT.primary}; }
        /* A row renaming stands down: no pill under the field, however it is
           hovered, active or selected, and no trailing actions, whose only
           effect would be to blur the field. The selected name is the whole
           signal. */
        .sidebar-row.is-renaming { background-color: transparent; }
        /* A row the app has just made or moved (Duplicate folder, Move to…)
           wears the pill for NEW_ROW_MS, so it is found among its alphabetical
           neighbours instead of announced in a message. */
        .sidebar-row.is-new { background-color: ${theme.BG.hover}; }
        /* Its last beat fades, where a tree row has no transition to do it:
           a mark blinking off a row the pointer is not on reads as a glitch.
           It ends clear and stays so until the class goes. */
        @keyframes row-new-out { from, 96% { background-color: ${theme.BG.hover}; } to { background-color: transparent; } }
        :where(html:not(.is-phone)) [role="tree"] .sidebar-row.is-new {
          animation: row-new-out ${NEW_ROW_MS}ms linear forwards;
        }
        /* A drag of a row (useSidebarDrag). Only the destination is lit, in
           the rows' own grey and primary ink, with no ring and no fade in or
           out while the pointer travels. Nothing else is filled meanwhile:
           rows the pointer crosses show no hover, the open note and a
           selection give up their pill (keeping their ink), and no row
           offers its actions, so a filled row always means "it would go
           here". */
        [data-drop-target], [data-drop-target] * { color: ${theme.TEXT.primary} !important; }
        [data-drop-target]:not(.sidebar-section-header) { background-color: ${theme.BG.hover} !important; }
        body.row-dragging .sidebar-row:not([data-drop-target]),
        body.row-dragging [data-drag-scroller] [role="treeitem"]:not([data-drop-target]) {
          background-color: transparent !important;
        }
        body.row-dragging .sidebar-row.lift-ink:hover:not([data-drop-target]) {
          color: ${theme.TEXT.secondary};
        }
        body.row-dragging :is(.sidebar-note-more, .sidebar-folder-actions) {
          opacity: 0 !important;
          width: 0 !important;
        }
        body.row-dragging .sidebar-section-action { opacity: 0 !important; }
        /* The location row is not a row pill at rest; as a destination it
           wears one of the rows' shape, drawn behind its name. */
        .sidebar-section-header { position: relative; isolation: isolate; }
        .sidebar-section-header:is([data-drop-target], [data-drop-settle])::before {
          content: "";
          position: absolute;
          inset: 0 2px 0 ${ROW_INSET}px;
          z-index: -1;
          border-radius: ${ACTION_RADIUS}px;
          background-color: ${theme.BG.hover};
        }
        /* Dropped: the destination lets its fill go, to whatever it wears
           next (the hover the pointer is still giving it, or nothing). */
        @keyframes drop-settle { from { background-color: ${theme.BG.hover}; } }
        @keyframes drop-settle-out { to { background-color: transparent; } }
        [data-drop-settle]:not(.sidebar-section-header) { animation: drop-settle ${DROP_SETTLE_MS}ms ease-out !important; }
        .sidebar-section-header[data-drop-settle]::before { animation: drop-settle-out ${DROP_SETTLE_MS}ms ease-out forwards; }
        /* What was lifted stays in its place, dimmed, a folder with what is
           open under it. */
        [data-drag-origin], [data-folder-path][data-drag-origin] + * { opacity: 0.4; }
        /* The label that travels with the pointer: the name on a raised
           surface. It arrives with the small clock's pop, goes home on the
           settle clock (.is-home), and after a drop just fades (.is-dropped). */
        .sidebar-drag-label {
          position: fixed;
          left: 0;
          top: 0;
          z-index: ${Z.TOOLTIP};
          pointer-events: none;
          display: flex;
          align-items: center;
          max-width: 220px;
          height: ${TREE_ROW_H}px;
          box-sizing: border-box;
          padding: 0 10px;
          border-radius: 8px;
          background: ${theme.BG.elevated};
          color: ${theme.TEXT.primary};
          box-shadow: ${theme.dragShadow}, 0 0 0 1px ${theme.BG.divider};
          font-size: 13px;
          font-weight: 500;
          white-space: nowrap;
          transform-origin: 0 0;
          will-change: transform;
          animation: drag-label-in var(--motion-enter) var(--ease-enter);
        }
        /* Under a finger it is the row itself, at a row's size, glyph and all. */
        .sidebar-drag-label.is-lifted {
          gap: 6px;
          height: ${PHONE_ROW_H}px;
          padding: 0 14px;
          border-radius: 12px;
          font-size: ${PHONE_LABEL_SIZE}px;
          animation-name: drag-label-lift;
        }
        .sidebar-drag-label > svg { flex-shrink: 0; }
        /* The finger that lifted a row is still down on it: its press grey
           would read as a destination. */
        html.is-phone body.row-dragging .sidebar-row[data-drag-origin]:not([data-drop-target]) {
          background-color: transparent !important;
        }
        /* Home's way out of a folder, while something from inside one is carried. */
        .root-drop-bar { display: none; }
        body[data-drag-from-folder] .root-drop-bar { display: flex; }
        .sidebar-drag-label > span { overflow: hidden; text-overflow: ellipsis; }
        @keyframes drag-label-in { from { opacity: 0; scale: 0.96; } }
        /* From the row it was (useSidebarDrag) to over the finger. */
        @keyframes drag-label-lift { from { opacity: 0; translate: var(--lift-x) var(--lift-y); } }
        .sidebar-drag-label.is-home {
          opacity: 0;
          transition: transform var(--motion-settle) var(--ease-enter), opacity var(--motion-settle) var(--ease-exit);
        }
        .sidebar-drag-label.is-dropped {
          opacity: 0;
          scale: 0.97;
          transition: opacity var(--motion-exit) var(--ease-exit), scale var(--motion-exit) var(--ease-exit);
        }
        .sidebar-note.is-renaming .sidebar-note-more,
        .sidebar-folder.is-renaming .sidebar-folder-actions {
          opacity: 0 !important;
          width: 0 !important;
          pointer-events: none;
        }
        /* The Notes row's New folder and Sort: hidden at rest,
           revealed muted while the pointer is on the row or a focus is in it
           (the folder rows' own grammar), each full ink on its own hover.
           .menu-open on the row holds the pair while the Sort menu is up,
           and .is-active is the control whose menu it is. Only the ink
           fades; the slot keeps its width, so the label never re-truncates. */
        .sidebar-section-action {
          background: transparent;
          color: ${theme.TEXT.secondary};
          opacity: 0;
          transition: background var(--motion-fast), color var(--motion-fast), opacity var(--motion-fast);
        }
        /* Pinned's name is its own fold. Ink only, never a box; the chevron
           shows on hover, focus, or while closed. */
        /* Where a note dragged from the tree would be pinned (pinDrop.ts): a
           line between the pins with a dot at its head, the accent as a thin
           marker. */
        .pin-drop-line {
          position: fixed;
          height: 2px;
          border-radius: 1px;
          pointer-events: none;
          z-index: 999;
          background: ${theme.ACCENT.primary};
          transition: top var(--motion-fast) var(--ease-enter);
        }
        .pin-drop-line::before {
          content: "";
          position: absolute;
          left: -3px;
          top: -2px;
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: ${theme.ACCENT.primary};
        }
        @media (prefers-reduced-motion: reduce) { .pin-drop-line { transition: none; } }
        .sidebar-pinned-toggle {
          background: transparent;
          color: ${theme.TEXT.muted};
          transition: color var(--motion-fast);
        }
        /* A swatch or icon in a folder's picker (FolderStylePicker). */
        .folder-style-tile { background: transparent; }
        :where(html:not(.is-phone)) .folder-style-choice:hover .folder-style-tile,
        .folder-style-choice:active .folder-style-tile { background: ${theme.BG.hover}; }
        .folder-style-choice[aria-checked="true"] .folder-style-tile { background: ${theme.BG.chosen}; }
        /* Smaller only where the tile is (the phone at a large interface size). */
        .folder-style-tile svg { max-width: 70%; height: auto; }
        .folder-style-choice:active svg { scale: var(--press-icon-scale); }
        .sidebar-pinned-toggle:focus-visible { color: ${theme.TEXT.primary}; }
        @media (hover: hover) {
          .sidebar-pinned-toggle:hover { color: ${theme.TEXT.primary}; }
          .sidebar-pinned-toggle:hover .sidebar-pinned-chevron { opacity: 1; }
        }
        .sidebar-pinned-chevron { opacity: 0; transition: opacity var(--motion-fast), transform var(--motion-fast); }
        .sidebar-pinned-toggle:focus-visible .sidebar-pinned-chevron,
        .sidebar-pinned-toggle.is-collapsed .sidebar-pinned-chevron { opacity: 1; }
        .sidebar-section-header:hover .sidebar-section-action,
        .sidebar-section-header:has(:focus-visible) .sidebar-section-action,
        .sidebar-section-header.menu-open .sidebar-section-action {
          opacity: 0.55;
        }
        /* The phone has no hover. The Notes row's New folder and Sort show at
           rest, in the cog's ink (a fainter glyph that never lifts reads as
           disabled); a row's own ··· and New note never do (a long-press opens the
           row's menu); and a tapped row keeps no pill, since a touch leaves
           :hover on whatever it last touched. */
        html.is-phone .sidebar-section-action { opacity: 1; }
        html.is-phone .sidebar-note-more, html.is-phone .sidebar-folder-actions { display: none !important; }
        html.is-phone .sidebar-row:hover:not(.is-held) { background-color: transparent; }
        /* The phone's row is one line, its end cut as the desktop's is: the
           page shows the name whole. Edited in the row, a name cut there wraps,
           so a finger can reach all of it, and scrolls past four lines. */
        html.is-phone [data-name-cut] [data-note-name="path"]:focus {
          white-space: pre-wrap !important;
          overflow-wrap: anywhere;
          overflow: hidden auto !important;
          max-height: 100px;
        }
        /* The vault's name: muted at rest, and the controls' own grey and
           ink on hover, keyboard focus, or while its menu is open. */
        .sidebar-vault-label {
          background: transparent;
          color: ${theme.TEXT.muted};
          transition: background var(--motion-fast), color var(--motion-fast);
        }
        .sidebar-vault-label:focus-visible,
        .sidebar-vault-label.is-open {
          background: ${theme.BG.hover};
          color: ${theme.TEXT.primary};
        }
        @media (hover: hover) {
          .sidebar-vault-label:hover {
            background: ${theme.BG.hover};
            color: ${theme.TEXT.primary};
          }
        }
        .sidebar-section-header .sidebar-section-action:focus-visible,
        .sidebar-section-header .sidebar-section-action.is-active,
        .sidebar-section-header .sidebar-section-action:active {
          background: ${theme.BG.hover};
          color: ${theme.TEXT.primary};
          opacity: 1;
        }
        @media (hover: hover) {
          .sidebar-section-header .sidebar-section-action:hover {
            background: ${theme.BG.hover};
            color: ${theme.TEXT.primary};
            opacity: 1;
          }
        }
        /* The phone's press, one look for everything a finger can tap: the
           row grey, in the control's own shape, while the finger is down
           (Chromium shows :active only once a touch is not a scroll). No
           system tap flash over it, and no hover left behind (hover rules
           sit under @media (hover: hover); JS hover returns on fromTouch).
           A control that refuses the touch (the key bar) is pressed by its
           data-pressed instead, since no :active follows.
           !important: menu and list rows set their background inline. */
        html.is-phone * { -webkit-tap-highlight-color: transparent; }
        ${PHONE_PRESSABLE}:active:not(:disabled):not([aria-disabled="true"]),
        html.is-phone .press[data-pressed]:not(:disabled):not([aria-disabled="true"]) {
          background-color: ${theme.BG.hover} !important;
          transition: none !important;
        }
        /* The N replaces the usual ChromeButton hover background. */
        button[data-wordmark] { background: transparent !important; }
        .wordmark-lit img { opacity: 0; transition: opacity var(--motion-enter) ease-out, filter var(--motion-enter) ease-out; }
        @media (hover: hover) {
          button[data-wordmark]:hover .wordmark-lit img {
            opacity: 1;
            filter: saturate(1.6) brightness(1.1);
          }
        }
        /* Home's N answers a press in its own teal, a touch livelier while the
           finger is down and fading back after: the brand is not a grey
           button, and the answer is felt more than seen. */
        html.is-phone .home-mark img { transition: filter calc(var(--motion-settle) * 1.7) ease-out; }
        html.is-phone .home-mark:active img {
          filter: saturate(1.35) brightness(1.04);
          transition: none;
        }
        /* Home's Search field by its own width (HomeTop), so its word is never
           cut short. Roomy; then closer, sync's mark in the glass's place;
           then the word alone; then no mark; and at the last the glass alone. */
        .home-search-in { display: flex; align-items: center; gap: 10px; padding: 0 14px; }
        .home-search-in > svg { flex-shrink: 0; }
        .home-search-word { white-space: nowrap; }
        @container (max-width: 133.9px) {
          .home-search-in { gap: 6px; padding: 0 8px; }
          .home-search-in:has(> .home-search-sync) > svg { display: none; }
        }
        @container (max-width: 91.9px) {
          .home-search-in { justify-content: center; }
          .home-search-in > svg { display: none; }
        }
        @container (max-width: 83.9px) {
          .home-search-in > .home-search-sync { display: none !important; }
        }
        @container (max-width: 67.9px) {
          .home-search-in > svg { display: block !important; }
          .home-search-word { display: none; }
        }
        /* Home's list keeps a pull past its end to itself. Without this a drag
           that starts at the top (or the bottom) is handed to the page, which
           cannot scroll, so Android's stretch showed only when a scroll ran
           into the end and never on a pull from rest. */
        html.is-phone .sidebar-scroll { overscroll-behavior-y: contain; }
        /* A card of two controls (a storage location's row and its ···) is
           one thing to the eye: a press on its row greys the whole card. */
        html.is-phone .press-card:not([data-opening]):has(> .press-card-body:active) {
          background-color: ${theme.BG.hover} !important;
          transition: none !important;
        }
        /* It fades out as every press does. A press that starts the app again
           (data-opening) lets go at once: the page stops drawing while it
           restarts, and the grey would stand until the new page. */
        html.is-phone .press-card {
          transition: background-color var(--motion-enter) !important;
        }
        /* A hold on a row is its menu: Android's long-press also selected the
           row's words, handles and all. A rename's field still selects. */
        html.is-phone :is(.sidebar-row, .sidebar-action-row, [role="treeitem"]) {
          -webkit-user-select: none;
          user-select: none;
          -webkit-touch-callout: none;
        }
        /* The press comes at once and leaves slowly: a quick tap holds :active
           for a few frames, too short to see, so the grey fades out after it. */
        ${PHONE_PRESSABLE} {
          transition: background-color var(--motion-enter), color var(--motion-fast),
            opacity var(--motion-fast) !important;
        }
        /* A window drag region takes the press before the page sees it, so
           while the path's folder popup is open every drag region stands down
           and a press on the empty top row closes the popup instead.
           !important, because the regions are set inline. */
        html.popup-open [data-drag-region] { -webkit-app-region: no-drag !important; }
        input::placeholder { color: ${theme.TEXT.muted}; }
        /* The app font on the body too, so a surface portalled to it (the
           table's cell menu) inherits the app font rather than the browser's serif
           The app root sets the same stack. */
        body {
          font-family: ${fontStack};
        }
        [contenteditable]:focus:not(:focus-visible) { outline: none; }
        *:focus-visible { outline: 2px solid var(--boojy-focus-ring); outline-offset: 2px; border-radius: 2px; }
        [contenteditable]:focus-visible { outline: none; }
        /* Skip to content: off-screen until the first Tab of a session, then a
           quiet chip centred at the top, clear of the traffic lights and the
           wordmark; never the browser's blue link. */
        .skip-link {
          position: fixed; top: 8px; left: 50%; translate: -50% -200%;
          padding: 6px 12px; border-radius: 8px;
          background: ${theme.BG.elevated}; color: ${theme.TEXT.primary};
          border: 1px solid ${theme.BG.divider}; box-shadow: ${theme.floatShadow};
          font-size: 13px; font-weight: 500; text-decoration: none;
        }
        .skip-link:focus { translate: -50% 0; }
        .sidebar-action-row:focus-visible { border-radius: 12px; }
        .sidebar-section-action:focus-visible { border-radius: 6px; }
        /* Tree rows touch their neighbours, so the ring sits inside the pill. */
        .sidebar-note:focus-visible, .sidebar-folder:focus-visible {
          outline: 2px solid var(--boojy-focus-ring); outline-offset: -2px;
        }
        /* Focus a click gave keeps no ring when a lone modifier is pressed
           (utils/focusRing). After every ring rule, so it outranks them. */
        /* Round the drawn tile, not the wider cell that is pressed. */
        .folder-style-choice:focus-visible { outline: none; }
        .folder-style-choice:focus-visible:not([data-pointer-focus]) .folder-style-tile {
          outline: 2px solid var(--boojy-focus-ring); outline-offset: -2px;
        }
        [data-pointer-focus]:focus-visible { outline: none; }
        /* The press squeezes the drawn box; the hit area around it never
           transforms. On .checkbox-box itself the scale would pull the
           element's edges in from under the pointer, and a press near an edge
           would release onto the row. */
        .checkbox-box {
          transition: background var(--motion-fast) var(--ease-enter),
            border-color var(--motion-fast) var(--ease-enter),
            transform var(--motion-fast) var(--ease-enter);
        }
        .checkbox-hit:active .checkbox-box { transform: scale(0.85); }
        /* Unticking is not the draw run backwards: the tick and the fill fade
           out together, ease-out (a leaving curve starts slow, and on 100ms
           that read as a lag and then a snap). The stroke is put back only
           once it has faded, unseen. */
        .checkbox-hit[aria-checked="false"] .checkbox-box {
          transition-duration: calc(var(--motion-fast) * 1.2);
        }
        /* The tick is a stroke that draws itself: it waits for the box to
           fill, then runs in over the arrival clock. */
        .checkbox-tick {
          stroke-dasharray: 1;
          stroke-dashoffset: 1;
          opacity: 0;
          transition: opacity calc(var(--motion-fast) * 1.2) var(--ease-enter),
            stroke-dashoffset 0s calc(var(--motion-fast) * 1.2);
        }
        .checkbox-tick[data-checked="true"] {
          stroke-dashoffset: 0;
          opacity: 1;
          transition: stroke-dashoffset var(--motion-enter) var(--ease-enter)
              calc(var(--motion-fast) * 0.5),
            opacity 0s calc(var(--motion-fast) * 0.5);
        }
        /* A press is answered on the contents, never the box: scaling the
           button itself pulls its edges in from under the pointer, as above,
           and a press near an edge would release onto its neighbour. So the
           glyph dips, and the whole button is a shade deeper (instant: a press
           is answered before it is finished). Only an icon-only control dips:
           beside a label, an icon shrinking alone reads as two things
           moving, so a labelled row (New note) only shades. .press is the
           opt-in for a control that has none of its own; one that refuses
           the touch itself (the phone's key bar) marks the press with
           data-pressed, since no :active follows a refused touchstart. */
        .press:active:not(:disabled):not([aria-disabled="true"]),
        .press[data-pressed]:not([aria-disabled="true"]),
        .theme-pill:active,
        .sidebar-action-row:active,
        .sidebar-section-action:active { filter: brightness(0.93); }
        .press svg, .sidebar-section-action svg {
          transition: scale var(--motion-fast) var(--ease-enter);
        }
        .press:active:not(:disabled):not([aria-disabled="true"]) svg,
        .press[data-pressed]:not([aria-disabled="true"]) svg,
        .sidebar-section-action:active svg { scale: var(--press-icon-scale); }
        [data-block-id] code {
          background: ${theme.inlineCode.bg};
          border-radius: 3px;
          padding: 2px 5px;
          font-family: 'SF Mono', 'Fira Code', monospace;
          font-size: 0.9em;
          /* Every space in a code span is the file's (GitHub's rule): a
             collapsed one, standing for a line break in the source, was
             dropped by Chromium on the next keystroke beside it. */
          white-space: break-spaces;
        }
        [data-block-id] a {
          color: ${theme.link.color};
          text-decoration: underline;
          text-decoration-color: ${theme.link.underline};
          cursor: pointer;
        }
        @media (hover: hover) {
          [data-block-id] a:hover {
            text-decoration-color: ${theme.link.color};
            background: ${theme.link.hoverBg};
            border-radius: 2px;
          }
        }
        /* The arrow says a click leaves the app, so it reads as a glyph (3:1 at 0.75).
           Inline-block keeps the link's underline from running on under it; a small
           lift keeps it beside the word rather than floating above it. */
        [data-block-id] .external-link-icon {
          display: inline-block;
          font-size: 0.75em;
          opacity: 0.75;
          vertical-align: 0.3em;
          user-select: none;
          pointer-events: none;
          margin-left: 1px;
        }
        @media (hover: hover) {
          [data-block-id] a:hover .external-link-icon {
            opacity: 1;
          }
        }
        /* The strike is drawn in the text's own colour, never the accent:
           struck words are no inline format with a colour of its own. */
        [data-block-id] del {
          text-decoration: line-through;
          text-decoration-thickness: 1.5px;
          color: inherit;
        }
        /* Bold in a note is semibold: an emphasis, not a shout. The browser's 700 stood out
           more than the quiet chrome asks for, and the Markdown view already draws 600. */
        [data-block-id] strong, [data-block-id] b { font-weight: 600; }
        /* Bold on text that is already heavy is one step heavier than it. Left to the browser,
           "bolder" on a 600 or 700 heading jumps to 900, a different face rather than an
           emphasis; at the body's 600 a header cell's or callout title's bold would vanish.
           Equal specificity, so these come after the body rule. */
        [data-block-type="h1"] strong, [data-block-type="h6"] strong { font-weight: 800; }
        [data-block-type="h2"] strong, [data-block-type="h3"] strong,
        [data-block-type="h4"] strong, [data-block-type="h5"] strong,
        .table-block th strong, .table-block th b,
        .callout-title strong, .callout-title b { font-weight: 700; }
        [data-block-id] mark {
          background: ${theme.mark.bg};
          color: inherit;
          border-radius: 2px;
          padding: 0 2px;
        }
${tagPillCss(theme)}
        /* An embed (EmbedBlock): a neutral line, lighter and wider than a quote's
           bar; the right strip holds its open arrow, which nothing runs under. */
        [data-block-id] .embed {
          position: relative;
          border-left: 3px solid ${theme.BG.divider};
          padding: 2px 32px 2px 16px;
        }
        /* The arrow is the code block's tool button (.code-tool): placed only. */
        [data-block-id] .embed > .embed-open {
          position: absolute;
          top: 0;
          right: 0;
        }
        [data-block-id] .embed > .embed-open.is-nudged { color: ${theme.TEXT.primary}; background: ${theme.BG.hover}; }
        html.is-phone [data-block-id] .embed > .embed-open { width: 44px; height: 44px; top: -8px; right: -10px; }
        /* A picked embed's link (EmbedBlock), in a panel underneath that floats
           over the text below, as a formula's source does. */
        [data-block-id] .embed-edit {
          position: absolute;
          z-index: 5;
          top: calc(100% + 6px);
          left: 0;
          right: 0;
          display: flex;
          flex-wrap: wrap;
          align-items: baseline;
          padding: 10px 14px;
          border-radius: 10px;
          cursor: text;
          font: 13.5px/1.6 'SF Mono', 'Fira Code', 'Cascadia Code', monospace;
        }
        [data-block-id] .embed-edit .embed-link-field {
          flex: 0 1 auto;
          /* As wide as its text, whatever the characters, so the closing ]] follows it. */
          field-sizing: content;
          min-width: 1ch;
          border: 0;
          outline: none;
          background: transparent;
          color: ${theme.TEXT.primary};
          /* The picked block it sits in hides the editor's caret: the field draws its own. */
          caret-color: ${theme.caretColor};
          font: inherit;
          padding: 0;
        }
        [data-block-id] .embed-link-reason { flex-basis: 100%; font: 12px ${fontStack}; margin-top: 2px; }
        /* A block ID (^first-block): kept as text, drawn quietly (utils/blockTarget). */
        [data-editor] .block-id { color: ${theme.TEXT.muted}; white-space: nowrap; }
        /* A %% comment: the file's text, muted, markers and all (utils/comments). */
        [data-block-id] .md-comment { color: ${theme.TEXT.muted}; }
        /* Footnotes as Obsidian's editing view shows them (utils/footnotes):
           a reference small and raised, an inline footnote muted at body
           size, both the file's text, brackets and all. */
        [data-block-id] .md-fn-ref {
          color: ${theme.TEXT.muted};
          font-size: 0.75em;
          vertical-align: super;
          line-height: 0;
        }
        [data-block-id] .md-fn-inline { color: ${theme.TEXT.muted}; }
        /* A numbered footnote (numberFootnotes): its number over its hidden
           source. A reference reads as a link, in the accent's ink, with room
           for a finger or a pointer; one with no definition stays its text. */
        [data-editor] :is(.md-fn-ref, [data-footnote-label])[data-n] > .md-fn-src { display: none; }
        /* A definition shows "1." (EditableBlock draws its column). */
        [data-editor] [data-footnote-label][data-n]::after { content: attr(data-n) "."; }
        /* A footnote no reference names: a dash. Hovered, or holding the caret
           (so the keys and a phone's tap reach it too), its label floats above
           the dash as a chip, so nothing in the row moves however long it is. */
        [data-editor] [data-footnote-label]:not([data-n]) > .md-fn-src { display: none; }
        [data-editor] [data-footnote-label]:not([data-n])::after { content: "–"; }
        [data-editor] [data-block-type="footnote"]:has([data-footnote-label]:not([data-n])):is(:hover, [data-fn-caret])::before {
          content: attr(data-fn-label);
          position: absolute;
          left: 0;
          bottom: calc(100% + 2px);
          z-index: 1;
          width: max-content;
          max-width: min(360px, 100%);
          box-sizing: border-box;
          padding: 3px 8px;
          border-radius: 8px;
          border: 1px solid ${theme.BG.divider};
          background: ${theme.BG.elevated};
          color: ${theme.TEXT.primary};
          font-size: 13px;
          font-weight: 500;
          line-height: 18px;
          white-space: normal;
          overflow-wrap: anywhere;
          pointer-events: none;
        }
        /* The divider above the footnotes that end the note. */
        [data-editor] [data-fn-group] {
          margin-top: 28px !important;
          padding-top: 16px;
          border-top: 1px solid ${theme.BG.divider};
        }
        /* The way back up: ↩ after a numbered footnote's text (never in the
           file), shown on hover or with the caret in the line; always on a
           touch screen, which has no hover. */
        [data-editor] [data-block-type="footnote"]:has([data-footnote-label][data-n]) > [role="textbox"]::after {
          /* Drawn only: its named twin is the line's menu, Back to reference. */
          content: "↩" / "";
          color: ${theme.TEXT.muted};
          margin-left: 0.35em;
          cursor: pointer;
          user-select: none;
          transition: opacity 120ms;
        }
        @media (hover: hover) {
          [data-editor] [data-block-type="footnote"]:not(:hover):not([data-fn-caret]) > [role="textbox"]::after { opacity: 0; }
        }
        /* A reference reads [1], as Reading view draws it: never mistaken for a power. */
        [data-editor] .md-fn-ref[data-n]::after { content: "[" attr(data-n) "]"; }
        /* Footnotes on adjacent lines in the file sit tight, as a list's items do. */
        [data-block-type="footnote"]:has(+ [data-block-type="footnote"][data-tight-above]) {
          margin-bottom: 0 !important;
        }
        [data-block-id] .md-fn-ref[data-n] {
          color: ${theme.ACCENT.text};
          font-size: 0.8em;
          font-weight: 500;
          padding: 0;
          cursor: pointer;
          font-variant-numeric: tabular-nums;
        }
        /* A footnote's later paragraph: a faint guide line, as Obsidian draws. */
        p[data-footnote-continuation] {
          border-left: 1px solid ${theme.BG.divider};
          margin-left: ${LIST_MARKER_W / 2}px;
          padding-left: ${LIST_MARKER_W / 2}px;
        }
        [data-block-id] .wikilink {
          /* A web link's ink, underline and hover; dashed is kept for a link to no note. */
          color: ${theme.link.color};
          text-decoration: underline;
          text-decoration-color: ${theme.link.underline};
          cursor: pointer;
        }
        @media (hover: hover) {
          [data-block-id] .wikilink:hover {
            text-decoration-color: ${theme.link.color};
            background: ${theme.link.hoverBg};
            border-radius: 2px;
          }
        }
        /* A box drag from the margin (useMarqueeSelect): no text is
           selected under it; the box is a thin edge over a light wash. */
        html.marquee-dragging, html.marquee-dragging * { user-select: none !important; cursor: default; }
        .marquee-box {
          position: fixed;
          z-index: 50;
          pointer-events: none;
          border: 1px solid;
          border-radius: 3px;
        }
        /* Selected text in the note, and in every field (Search, a rename),
           wears the selection's one colour, the band a selected block wears
           (utils/selectionBand); a code field keeps its own, below. */
        [data-editor] ::selection,
        input::selection,
        textarea::selection {
          background: ${bandFill(theme.ACCENT.primary, theme.name)};
        }
        /* The words a search matched, as the note opens from Search: a
           highlight painted over the text, never written into it, faded by
           stepping through the names (utils/searchHighlight). */
        ${SEARCH_HIT_STEPS.map(
          (name, i) =>
            `::highlight(${name}) { background-color: ${withAlpha(
              theme.ACCENT.primary,
              SEARCH_HIT_ALPHA[theme.name === "night" ? "night" : "day"][i],
            )}; }`,
        ).join("\n        ")}
        /* The same tint on what a highlight cannot paint (tintElement). */
        ${SEARCH_HIT_STEPS.map(
          (_, i) =>
            `[data-tint="${i}"] { background-color: ${withAlpha(
              theme.ACCENT.primary,
              SEARCH_HIT_ALPHA[theme.name === "night" ? "night" : "day"][i],
            )}; border-radius: 3px; }`,
        ).join("\n        ")}
        /* A misspelled word's line (hooks/editor/useSpellingMarks): laid
           over the text, as Chromium drew its own (2px dots, about 2px apart,
           touching the letters); the hook places and spaces each one. */
        .spelling-layer {
          position: absolute;
          inset: 0;
          pointer-events: none;
          overflow: hidden;
        }
        .spelling-layer > i {
          position: absolute;
          height: 2px;
          /* One dot at the start of each tile; the tile is the hook's pitch. */
          background-image: radial-gradient(circle at 1px 1px, ${theme.SEMANTIC.misspelled} 1px, transparent 1px);
          background-repeat: repeat-x;
          background-position: 0 0;
        }
        /* The words the link picker will link, while it holds focus: the
           selection's colour, standing in for it, unwrapped before the block
           is read back (useLinkPicker). Never the saved ==highlight==. */
        [data-block-id] mark.link-picker-wash {
          background: ${bandFill(theme.ACCENT.primary, theme.name)};
          color: inherit;
          border-radius: 2px;
        }
        [data-block-id] .wikilink-broken {
          color: ${theme.wikilinkBroken.color};
          text-decoration-style: dashed;
          text-decoration-color: ${theme.wikilinkBroken.underline};
        }
        @media (hover: hover) {
          [data-block-id] .wikilink-broken:hover {
            color: ${theme.wikilinkBroken.hoverColor};
            text-decoration-color: ${theme.wikilinkBroken.hoverUnderline};
            background: none;
          }
        }
        /* A $$ block (MathBlock): the content hover while the pointer is on
           it or its source is open; a selection's band, drawn inline, wins. */
        .math-block { transition: background-color var(--motion-fast); }
        @media (hover: hover) { .math-block:hover { background: ${theme.BG.surface}; } }
        .math-block-open { background: ${theme.BG.surface}; }
        .math-render .katex-display { margin: 4px 0; }
        /* An inline formula: one character to the caret, drawn by KaTeX. Its
           box grows with what it draws, so the hover covers a tall fraction. */
        [data-block-id] .inline-math {
          display: inline-block;
          padding: 0 2px;
          border-radius: 4px;
          cursor: text;
          transition: background-color var(--motion-fast);
        }
        @media (hover: hover) { [data-block-id] .inline-math:hover { background: ${theme.BG.surface}; } }
        [data-block-id] .inline-math[data-editing] { background: ${theme.BG.surface}; }
        .inline-math-error { font-family: 'SF Mono', 'Fira Code', monospace; font-size: 0.88em; color: ${theme.TEXT.muted}; }
        .math-source textarea::placeholder { color: ${theme.TEXT.muted}; }
        @media (hover: hover) { .math-done:hover { background: ${theme.BG.surface} !important; } }
        .math-done:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--boojy-focus-ring); }
        .code-block {
          position: relative;
          background: ${theme.codeBlockBg};
          /* Never seen but in the system's high-contrast mode, which draws it. */
          border: 1px solid transparent;
          border-radius: 8px;
          margin: ${rhythm.blockGap}px 0;
          padding: ${rhythm.codePadTop}px 16px ${rhythm.codePadBottom}px;
        }
        .diagram-block { padding-block: ${rhythm.diagramPad}px; }
        .code-body {
          position: relative;
          /* The field and its painted layer share one cell, so the layer, which
             wraps the same text the same way, makes the block as tall as its
             code: never measured, so right at any width and while unseen. */
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          overflow: hidden;
        }
        .code-textarea, .code-overlay { grid-area: 1 / 1; }
        /* An empty diagram's hint is two lines, and in the field alone. */
        .diagram-block .code-textarea:placeholder-shown { min-height: 2lh; }
        .code-textarea {
          display: block;
          width: 100%;
          height: 100%;
          min-height: 1lh;
          padding: 0;
          margin: 0;
          background: transparent;
          color: transparent;
          -webkit-text-fill-color: transparent;
          caret-color: ${theme.caretColor};
          border: none;
          outline: none;
          resize: none;
          overflow: hidden;
          font-family: 'SF Mono', 'Fira Code', 'Cascadia Code', monospace;
          font-size: 13px;
          line-height: 1.6;
          tab-size: 4;
          white-space: pre-wrap;
          word-wrap: break-word;
          position: relative;
          z-index: 1;
        }
        .code-textarea::placeholder {
          color: ${theme.TEXT.muted};
          -webkit-text-fill-color: ${theme.TEXT.muted};
          opacity: 0.75;
        }
        .code-textarea::selection {
          background: ${theme.codeSelection};
          -webkit-text-fill-color: transparent;
        }
        .code-overlay {
          margin: 0;
          padding: 0;
          background: transparent;
          border: none;
          pointer-events: none;
          font-family: 'SF Mono', 'Fira Code', 'Cascadia Code', monospace;
          font-size: 13px;
          line-height: 1.6;
          tab-size: 4;
          white-space: pre-wrap;
          word-wrap: break-word;
          color: ${theme.TEXT.primary};
          overflow: hidden;
        }
        .code-overlay code {
          display: block;
          /* The textarea's wrapping, not an inline span's: the layers must agree. */
          white-space: inherit;
          font-family: inherit;
          font-size: inherit;
          line-height: inherit;
          background: transparent;
          padding: 0;
          border-radius: 0;
        }
        /* The Markdown view (SourceView): a transparent field over a painted
           layer, one font, one size, the two boxes laid out alike so every
           line of the layer sits under the same line of the field. */
        .source-view {
          position: relative;
        }
        .source-field,
        .source-layer {
          display: block;
          width: 100%;
          box-sizing: border-box;
          margin: 0;
          padding: 0;
          border: none;
          /* Each platform's own monospace: SF Mono, then Menlo, on a Mac;
             Cascadia Mono, then Consolas, on Windows; DejaVu Sans Mono on
             Linux. No ligatures in either box: the view shows the file's
             characters, and the two must lay them out alike. */
          font-family: 'SF Mono', Menlo, 'Cascadia Mono', Consolas, 'DejaVu Sans Mono', monospace;
          font-variant-ligatures: none;
          font-size: 14px;
          line-height: 1.7;
          tab-size: 4;
          white-space: pre-wrap;
          overflow-wrap: break-word;
          word-wrap: break-word;
        }
        .source-field {
          position: relative;
          z-index: 1;
          min-height: 200px;
          background: transparent;
          color: transparent;
          -webkit-text-fill-color: transparent;
          caret-color: ${theme.caretColor};
          outline: none;
          resize: none;
          overflow: hidden;
        }
        .source-field::selection {
          background: ${theme.codeSelection};
          -webkit-text-fill-color: transparent;
        }
        /* A figure in the file's controls (the zoom, the page count) takes the
           room of its widest value, drawn unseen behind it, so the controls
           keep their width and the centred path beside them never moves. A
           pseudo-element, so the text read is only the figure. */
        .held-figure {
          display: inline-grid;
        }
        .held-figure::before {
          content: attr(data-widest);
          visibility: hidden;
        }
        .held-figure::before,
        .held-figure > * {
          grid-area: 1 / 1;
        }
        /* A PDF page's words, laid invisibly over its picture so they can be
           selected and copied (PDF.js's TextLayer, its own rules trimmed to
           what this app draws: no search highlights). Each span is placed and
           sized by the variables PDF.js writes; the page sets
           --total-scale-factor. The selection is the note's teal. */
        .pdf-text {
          position: absolute;
          inset: 0;
          overflow: clip;
          line-height: 1;
          text-align: initial;
          letter-spacing: normal;
          word-spacing: normal;
          text-size-adjust: none;
          forced-color-adjust: none;
          transform-origin: 0 0;
          z-index: 0;
          --min-font-size: 1;
          --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
          --min-font-size-inv: calc(1 / var(--min-font-size));
        }
        .pdf-text :is(span, br) {
          color: transparent;
          position: absolute;
          white-space: pre;
          cursor: text;
          transform-origin: 0% 0%;
          user-select: text;
        }
        .pdf-text > :not(.markedContent),
        .pdf-text .markedContent span:not(.markedContent) {
          z-index: 1;
          --font-height: 0;
          font-size: calc(var(--text-scale-factor) * var(--font-height));
          --scale-x: 1;
          --rotate: 0deg;
          transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
        }
        .pdf-text .markedContent {
          display: contents;
        }
        .pdf-text span[role="img"] {
          user-select: none;
          cursor: default;
        }
        .pdf-text ::selection {
          background: ${bandFill(theme.ACCENT.primary, theme.name)};
          color: transparent;
        }
        .pdf-text br::selection {
          background: transparent;
        }
        .source-layer {
          position: absolute;
          inset: 0;
          pointer-events: none;
          background: transparent;
          color: ${theme.TEXT.primary};
          overflow: hidden;
        }
        /* What each part of the file is, by colour alone, in the Markdown view
           and a \`markdown\` code block alike (paintMarkdown): nothing here may
           change a character's width, or the layer slides from the field. */
        :is(.source-layer, .code-overlay) .md-mark { color: ${theme.TEXT.muted}; }
        :is(.source-layer, .code-overlay) :is(.md-meta, .md-info, .md-quote) {
          color: ${theme.TEXT.secondary};
        }
        :is(.source-layer, .code-overlay) .md-strong { font-weight: 600; }
        :is(.source-layer, .code-overlay) :is(.md-hmark, .md-link, .md-wiki, .md-tag, .md-callout, .md-fn) {
          color: ${theme.ACCENT.text};
        }
        :is(.source-layer, .code-overlay) .md-list { color: ${theme.sourceView.list}; }
        :is(.source-layer, .code-overlay) .md-code {
          background-color: ${theme.inlineCode.bg};
          border-radius: 3px;
        }
        /* One toolbar on every code block (CodeBlock), top right: shown on
           the pointer or while the block has focus, held while its language
           menu is open, gone while you type: it stands on the first line and
           would cover a long one. The language, then icons, copy always last; a diagram's
           \`</>\` sits between them, lit while its code is open, as the
           header's is for the Markdown view. */
        .code-tools {
          position: absolute;
          /* 26px tall about the middle of a 13px/1.6 first line. */
          top: ${rhythm.codePadTop - 3}px;
          right: 8px;
          z-index: 2;
          /* The block's own ground: over a first line that runs under it the
             toolbar stays legible. */
          background: ${theme.codeBlockBg};
          border-radius: 6px;
          display: flex;
          align-items: center;
          gap: 2px;
          opacity: 0;
          pointer-events: none;
          transition: opacity var(--motion-fast);
        }
        .code-block:hover .code-tools,
        .code-block:focus-within .code-tools,
        .code-tools-held {
          opacity: 1;
          pointer-events: auto;
        }
        .code-block[data-typing] .code-tools:not(.code-tools-held) {
          opacity: 0;
          pointer-events: none;
        }
        /* A finger's tap that found it hidden goes to the code (CodeBlock). */
        .code-block[data-through] .code-tools { pointer-events: none; }
        /* A diagram's stands in the row above its code and drawing. */
        .diagram-block > .code-tools { top: 2px; right: 2px; }
        .code-tool {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 4px;
          height: 26px;
          min-width: 26px;
          padding: 0 6px;
          border: none;
          border-radius: 6px;
          background: transparent;
          color: ${theme.TEXT.muted};
          font: 500 12px ${fontStack};
          cursor: pointer;
          transition: background-color var(--motion-fast), color var(--motion-fast);
        }
        .code-tool svg { width: 15px; height: 15px; flex: none; }
        @media (hover: hover) {
          .code-tool:hover { background: ${theme.BG.hover}; color: ${theme.TEXT.primary}; }
        }
        /* The language is a label in the chrome's face, not code. */
        .code-lang {
          user-select: none;
        }
        .code-lang svg { width: 12px; height: 12px; }
        .code-lang-open { background: ${theme.BG.hover}; color: ${theme.TEXT.primary}; }
        .code-copied { color: ${theme.ACCENT.text}; }
        .code-show[aria-pressed="true"] {
          background: ${tagPillGround(theme)};
          color: ${theme.ACCENT.text};
        }
        @media (hover: hover) {
          .code-show[aria-pressed="true"]:hover { background: ${tagPillGround(theme, true)}; }
        }
        /* A \`\`\`mermaid block: its code above, growing open on the small
           clock; the drawing below on the code block's ground, a wide one
           shrunk to fit (\`fitToColumn\`), then scrolling. The scroller
           reaches the block's sides and bottom, so a drawing scrolls to the
           edge and the scrollbar sits on the border; the side padding is two
           spacers, which a scroller's own end padding wouldn't be. */
        .diagram-view {
          overflow-x: auto;
          cursor: text;
          margin: 0 -16px -${rhythm.diagramPad}px;
          padding-bottom: ${rhythm.diagramPad}px;
          border-radius: 0 0 7px 7px;
        }
        .diagram-render { display: flex; }
        .diagram-render::before, .diagram-render::after { content: ""; flex: none; width: 16px; }
        .diagram-render svg { display: block; flex: none; margin: 0 auto; width: calc(100% - 32px); }
        .diagram-code {
          display: grid;
          grid-template-rows: 0fr;
          transition: grid-template-rows var(--motion-enter) var(--ease-enter);
        }
        .diagram-code[data-open] { grid-template-rows: 1fr; }
        .diagram-code-inner { position: relative; min-height: 0; overflow: hidden; }
        .diagram-code[data-open] .diagram-code-inner {
          border-bottom: 1px solid ${theme.codeBlockBorder};
          margin: -${rhythm.diagramPad}px -16px 14px;
          padding: ${rhythm.diagramPad}px 16px 12px;
        }
        @media (prefers-reduced-motion: reduce) { .diagram-code { transition: none; } }
        /* Prism.js token colors */
        .token.comment, .token.prolog, .token.doctype, .token.cdata { color: ${theme.syntax.comment}; font-style: italic; }
        .token.punctuation { color: ${theme.syntax.punctuation}; }
        .token.property, .token.tag, .token.boolean, .token.number, .token.constant, .token.symbol { color: ${theme.syntax.property}; }
        .token.selector, .token.attr-name, .token.string, .token.char, .token.builtin { color: ${theme.syntax.string}; }
        .token.operator, .token.entity, .token.url { color: ${theme.syntax.operator}; }
        .token.atrule, .token.attr-value, .token.keyword { color: ${theme.syntax.keyword}; }
        .token.function, .token.class-name { color: ${theme.syntax.function}; }
        .token.regex, .token.important, .token.variable { color: ${theme.syntax.variable}; }
        .token.important, .token.bold { font-weight: bold; }
        .token.italic { font-style: italic; }
        /* Callout block styles */
        .callout-block {
          margin: ${rhythm.blockGap}px 0;
        }
        @media (hover: hover) {
          .callout-icon-btn:hover {
            background: ${theme.calloutIconHover} !important;
          }
        }
        /* An empty title is the type's name (CalloutBlock's shownTitle): the
           title the reader sees, so full strength; faint only while the caret
           is in it, to type over. */
        .callout-title[data-empty]::before {
          content: attr(data-placeholder);
          pointer-events: none;
        }
        .callout-title[data-empty]:focus::before { opacity: 0.35; }
        /* A foldable callout's body slides on the small clock (grid rows, as a
           diagram's code); it clips only while folded or sliding. */
        .callout-fold {
          display: grid;
          grid-template-rows: 1fr;
          transition: grid-template-rows var(--motion-enter) var(--ease-enter);
        }
        .callout-fold[data-folded] { grid-template-rows: 0fr; }
        .callout-fold-inner { min-height: 0; }
        .callout-fold:is([data-folded], [data-moving]) > .callout-fold-inner { overflow: hidden; }
        .callout-fold-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex: none;
          width: 22px;
          height: 22px;
          margin-left: 2px;
          padding: 0;
          border: none;
          border-radius: 4px;
          background: transparent;
          cursor: pointer;
        }
        .callout-fold-btn svg { transition: transform var(--motion-fast); }
        .callout-fold-btn[aria-expanded="true"] svg { transform: rotate(90deg); }
        @media (hover: hover) { .callout-fold-btn:hover { background: ${theme.calloutIconHover}; } }
        @media (prefers-reduced-motion: reduce) {
          .callout-fold, .callout-fold-btn svg { transition: none; }
        }
        .callout-body[data-empty]::before {
          content: attr(data-placeholder);
          color: ${theme.TEXT.muted};
          opacity: 0.5;
          pointer-events: none;
        }
        .callout-body p { margin: 0; }
        /* Table block styles. The grid sizes to its content (Obsidian's
           model; Markdown holds no column width), with a minimum cell width
           so an empty table reads as a small grid, capped at the column by the
           scroller it sits in. No focus ring on a cell: the caret is the
           signal, as in a paragraph. */
        .table-outer {
          position: relative;
          outline: none;
        }
        /* Shrink before you scroll, the way Chrome's tabs do: auto layout
           shares the column's width between the columns in proportion to
           their content and wraps text at its words, down to a 72px floor per
           cell; a column of short cells never wraps (shortColumns); only past
           that does the scroller take over. A word breaks only when it cannot
           fit a line alone: overflow-wrap: anywhere made every column
           shrinkable to one letter, so a tight table cut COMP201 in two. A
           cell holding a run too long to keep (a URL: hasLongToken) still
           takes anywhere, or its column would be the URL's width. The
           240px minimum is the table's, not the cells', so an empty 2×2 still
           reads as a small grid while eight empty columns fit the column. */
        .table-block {
          width: auto;
          min-width: 240px;
          table-layout: auto;
          border-collapse: collapse;
          font-size: 14px;
        }
        /* One grid, one thickness: the cells' collapsed 1px borders are the
           whole grid, outer edge included (no border on the scroller, which
           would double the edge), and no rounded corners, as Obsidian's. */
        .table-block th, .table-block td {
          border: 1px solid ${theme.BG.divider};
          padding: 8px 12px;
          text-align: left;
          outline: none;
          min-width: 72px;
          overflow-wrap: break-word;
        }
        /* The header row on a faint ground mixed from the ink: neutral in
           both themes, never the accent; the selection band shows through. */
        .table-block th {
          background: color-mix(in srgb, ${theme.TEXT.primary} 4%, transparent);
          font-weight: 600;
          color: ${theme.TEXT.primary};
        }
        .table-block td {
          color: ${theme.TEXT.primary};
          background: transparent;
        }
        /* A row or column carried by its grip leaves an empty slot: the grid
           lines stay, its contents go (TableHandles). */
        .table-block .table-cell-lifted {
          color: transparent !important;
          caret-color: transparent;
        }
        .table-block .table-cell-lifted * { visibility: hidden; }
        /* The add-row and add-column boxes, Obsidian's: a bordered box the
           grid's height at its right edge and its width under its bottom
           edge, sharing the grid's own border line, with a Plus centred.
           Hidden at rest and shown only while the pointer is past that edge,
           on the box itself (reveal is CSS, never a JS hover state). */
        .table-add-bar {
          opacity: 0;
          transition: opacity var(--motion-fast);
          color: ${theme.TEXT.muted};
        }
        @media (hover: hover) {
          .table-add-bar:hover {
            opacity: 1;
            color: ${theme.TEXT.primary};
          }
        }
        /* Preview rows */
        .table-preview-row td {
          background: ${theme.ACCENT.primary}08 !important;
          border-style: dashed !important;
        }
        /* A note's properties (PropertiesBlock): rows on the sheet, never a box;
           only the YAML field is boxed, as code. Chrome words are CSS, so Find
           never meets them. */
        .props { margin: 2px 0 26px; }
        .props-head { display: flex; align-items: center; gap: 2px; height: 28px; }
        .props-title {
          border: 0; background: transparent; cursor: pointer; padding: 2px 6px; margin-left: -6px;
          border-radius: 6px; font-family: inherit; font-size: 14px; font-weight: 600; line-height: 1.4;
          color: ${theme.TEXT.primary}; display: inline-flex; align-items: center; gap: 3px;
        }
        .props-title::before { content: attr(data-label); }
        /* Its menu open, the title wears the selected ground, as a row does for its own. */
        .props-title[data-menu] { background: ${theme.BG.hover}; }
        /* The fold chevron is part of the title, shown with the tools (hover, focus); always on the phone. */
        .props-chev {
          display: inline-flex; color: ${theme.TEXT.secondary};
          opacity: 0; transition: opacity var(--motion-fast);
        }
        .props-chev svg { width: 14px; height: 14px; transition: transform var(--motion-fast); }
        .props[data-folded] .props-chev svg { transform: rotate(-90deg); }
        /* Unfolded by hand, the rows (or the YAML) fade in while the note below glides down. */
        .props[data-arrived] :is(.props-rows, .props-yaml) {
          animation: motion-fade-in var(--motion-enter) var(--ease-enter) backwards;
        }
        .props:focus-within .props-chev, html.is-phone .props-chev, .props-title[data-menu] .props-chev { opacity: 1; }
        /* Add property: a row of the rows' own grid, shown as the tools are (on hover or focus),
           and always when there is nothing else to show. */
        /* Add property: a row of the rows' own grid, shown on hover or focus,
           and always when there is nothing else to show. */
        .props-add {
          grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; align-items: center;
          height: 30px; margin: 0 -6px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent;
          font: inherit; font-size: 13.5px; color: ${theme.TEXT.secondary}; cursor: pointer; text-align: left;
          opacity: 0; pointer-events: none; transition: opacity var(--motion-fast);
        }
        .props-add svg { width: 15px; height: 15px; justify-self: center; }
        .props-add span::before, .props-action span::before { content: attr(data-label); }
        .props-action {
          display: inline-flex; align-items: center; gap: 8px; justify-self: start; height: 30px;
          margin: 0 -6px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent;
          font: inherit; font-size: 13.5px; color: ${theme.TEXT.secondary}; cursor: pointer;
        }
        .props-action svg { width: 15px; height: 15px; flex: none; }
        /* In YAML the way back is always shown, under the field. */
        .props-back { margin-top: 6px; }
        .props:focus-within .props-add, .props[data-empty] .props-add,
        .props[data-picking] .props-add {
          opacity: 1; pointer-events: auto;
        }
        .props[data-picking] .props-add { background: ${theme.BG.hover}; }
        /* No hover on the phone: Add property is always there to tap. */
        html.is-phone .props-add { height: 40px; opacity: 1; pointer-events: auto; }
        @media (hover: hover) {
          .props:hover :is(.props-add, .props-chev) { opacity: 1; pointer-events: auto; }
          :is(.props-add, .props-action):hover { background: ${theme.BG.surface}; color: ${theme.TEXT.primary}; }
          .props-title:hover { background: ${theme.BG.surface}; }
          .props-title[data-menu]:hover { background: ${theme.BG.hover}; }
          .props-row:hover { background: ${theme.BG.surface}; }
          .props-row:is([data-editing], [data-menu]):hover { background: ${theme.BG.hover}; }
          .props-icon:hover { color: ${theme.TEXT.primary}; }
          .props-x:hover { color: ${theme.TEXT.primary}; opacity: 1; }
          .props-tag .props-x:hover { color: inherit; opacity: 1; }
          .props-tag:not([data-editing]):hover { background: ${tagPillGround(theme, true)}; }
        }
        .props-rows {
          /* The name column is as wide as the names (at least 136px, at most 240px), sized by
             the names alone: a field being typed into never widens it and moves the values. */
          display: grid; grid-template-columns: 20px fit-content(240px) minmax(0, 1fr);
          column-gap: 12px; margin-top: 2px; font-size: 14px;
        }
        html.is-phone .props-rows { grid-template-columns: 20px fit-content(140px) minmax(0, 1fr); }
        /* A row is one thing: tinted whole on hover, a step darker while it is edited. */
        .props-row {
          grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; align-items: start;
          min-height: 30px; border-radius: 6px; margin: 0 -6px; padding: 0 6px;
        }
        /* Edited, or the row its open menu is about: the selected ground. */
        .props-row:is([data-editing], [data-menu]) { background: ${theme.BG.hover}; }
        .props-icon {
          display: flex; align-items: center; justify-content: center; width: 20px; height: 30px;
          padding: 0; border: 0; background: transparent; color: ${theme.TEXT.secondary}; cursor: pointer;
          border-radius: 5px; position: relative;
        }
        .props-icon[aria-expanded="true"] { color: ${theme.TEXT.primary}; }
        .props-name {
          color: ${theme.TEXT.secondary}; font: inherit; font-size: 13.5px; line-height: 30px; height: 30px;
          min-width: 136px; max-width: 100%;
          overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
          border: 0; background: transparent; padding: 0; text-align: left; cursor: text;
        }
        .props-name-edit { display: flex; align-items: center; min-width: 136px; height: 30px; }
        html.is-phone :is(.props-name, .props-name-edit) { min-width: 100px; }
        .props-val {
          all: unset; box-sizing: border-box; display: flex; flex-wrap: wrap; align-items: center; gap: 4px;
          max-width: 100%; min-height: 24px; cursor: text; user-select: text;
        }
        .props-input {
          all: unset; box-sizing: border-box; flex: 1; min-width: 8ch; height: 24px; line-height: 24px;
          font: inherit; color: ${theme.TEXT.primary}; user-select: text;
        }
        /* Width 0 to the column, all of it once laid out. */
        .props-name-edit .props-input { width: 0; min-width: 100%; font-size: 13.5px; height: 30px; }
        .props-input::placeholder { color: ${theme.TEXT.muted}; }
        .props-input[type="date"], .props-input[type="datetime-local"] { flex: none; }
        .props-error { width: 100%; font-size: 12px; line-height: 1.4; color: ${theme.SEMANTIC.error}; }
        .props-notice {
          grid-column: 1 / -1; margin: 0 0 4px; font-size: 12.5px; color: ${theme.TEXT.secondary};
        }
        .props-restore {
          border: 0; background: none; padding: 0; font: inherit; color: ${theme.ACCENT.text};
          text-decoration: underline; text-underline-offset: 2px; cursor: pointer;
        }
        /* × removes its item: quiet, beside the text. Its box is a fixed 14×13 (a stray press
           next to it must not delete); the glyph inside is drawn larger and takes no press. */
        .props-x {
          display: inline-flex; align-items: center; justify-content: center; flex: none;
          box-sizing: border-box; width: 14px; height: 13px; padding: 0 0 0 3px; margin-left: 1px;
          border: 0; background: none; font: inherit; line-height: 1; color: ${theme.TEXT.muted};
          cursor: pointer; overflow: visible; opacity: ${REMOVE_X_ALPHA.item};
        }
        .props-x svg { flex: none; pointer-events: none; }
        .props-confirm { padding: 6px 8px 4px; max-width: 264px; }
        .props-confirm p { margin: 0; font-size: 12.5px; line-height: 1.45; color: ${theme.TEXT.secondary}; }
        .props-confirm .props-confirm-title { font-size: 13px; font-weight: 600; color: ${theme.TEXT.primary}; margin-bottom: 2px; }
        .props-value {
          min-width: 0; min-height: 30px; box-sizing: border-box; display: flex; flex-wrap: wrap;
          align-items: center; gap: 4px; padding: 3px 0; line-height: 24px; color: ${theme.TEXT.primary}; overflow-wrap: anywhere;
        }
        .props-muted { color: ${theme.TEXT.muted}; }
        .props-empty::before { content: "Empty"; color: ${theme.TEXT.muted}; }
        /* A list: each item is its text and its ×, one unit that never wraps apart (the text
           inside a long one may). Plain text; a tag keeps the text's own pill. The unused space
           after the items is the list's own: a press there adds one. */
        .props-list { flex: 1; min-width: 0; align-self: stretch; column-gap: 2px; row-gap: 2px; }
        .props-item {
          display: inline-flex; align-items: center; max-width: 100%; min-height: 24px;
          border-radius: ${TAG_PILL_RADIUS}px; padding: 0 2px 0 6px; margin-left: -6px; margin-right: 6px;
          color: ${theme.TEXT.primary};
        }
        .props-item-text {
          all: unset; min-width: 0; overflow-wrap: anywhere; cursor: text;
        }
        .props-item:has(.props-item-text:focus-visible) { box-shadow: inset 0 0 0 2px var(--boojy-focus-ring); }
        /* Picked by Backspace, next to go: the selection's own band. */
        .props-item[data-armed] { background: ${bandFill(theme.ACCENT.primary, theme.name)}; }
        .props-item[data-editing] .props-input { field-sizing: content; min-width: 4ch; flex: 0 1 auto; max-width: 100%; }
        .props-tag {
          height: 22px; padding: 0 5px 0 8px; margin-left: 0; margin-right: 4px; font-size: 0.92em;
          background: ${tagPillGround(theme)}; color: ${theme.ACCENT.tagText};
        }
        .props-tag .props-x { color: inherit; opacity: ${REMOVE_X_ALPHA.tag}; }
        /* The words sit half a pixel high, as the text's own pill sets them; the × stays centred. */
        .props-tag :is(.props-item-text, .props-input) { position: relative; top: -${TAG_PILL_TEXT_LIFT}px; }
        .props-tag[data-editing] { background: ${tagPillGround(theme)}; }
        .props-tag .props-input { color: inherit; }
        .props-tag[data-armed] { box-shadow: inset 0 0 0 1.5px ${theme.ACCENT.tagText}; }
        .props-tag::before { content: "#"; }
        .props-list > .props-input { flex: 1 1 8ch; }
        .props-empty-add { all: unset; cursor: text; }
        .props-empty-add:focus-visible { outline: 2px solid var(--boojy-focus-ring); outline-offset: 2px; border-radius: 4px; }
        /* The phone: the list always ends with a finger's width of its own space (a tap there
           adds), drawn as nothing; it takes a line of its own only when the last one is full. */
        html.is-phone .props-list:not(:has(.props-input))::after { content: ""; flex: 1 0 ${TOUCH}px; height: 24px; }
        /* The phone: a hold is the item's menu, never a text selection. */
        html.is-phone .props-item { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
        .props-check {
          display: flex; align-items: center; justify-content: center; width: 16px; height: 16px;
          padding: 0; border: 0; background: transparent; cursor: pointer;
        }
        .props-yaml-field {
          display: block; width: 100%; box-sizing: border-box; margin-top: 4px; padding: 10px 12px;
          resize: none; overflow: hidden; border-radius: 8px; outline: none;
          background: ${theme.codeBlockBg}; border: 1px solid ${theme.codeBlockBorder}; color: ${theme.TEXT.primary};
          font: 13px/1.6 'SF Mono', Menlo, 'Cascadia Mono', Consolas, 'DejaVu Sans Mono', monospace;
          white-space: pre; overflow-x: auto; tab-size: 2;
        }
        .props-yaml-field:focus { border-color: ${theme.codeBlockBorderFocus}; }
        .props-note { margin: 6px 0 0; font-size: 12.5px; color: ${theme.TEXT.secondary}; }
        /* Settings and setup: hover lifts ink, focus is the inset ring
           (settings/SettingsPrimitives.jsx). */
        ${settingsStyles(theme)}
        /* The paragraph pitch (rhythm.paragraphGap): a soft break is
           line height alone, Enter adds this, an empty row adds a whole line.
           A paragraph after a list item is its own structure now (the file
           has a blank line between them) and gets the same gap above it,
           which the list's tight row padding does not give. */
        p[data-block-type="p"] {
          margin: 0 0 ${rhythm.paragraphGap}px;
        }
        [data-block-type="bullet"] + p[data-block-type="p"],
        [data-block-type="numbered"] + p[data-block-type="p"],
        [data-block-type="checkbox"] + p[data-block-type="p"] {
          margin-top: ${rhythm.paragraphGap}px;
        }
        .empty-block {
          position: relative;
        }
        /* Placeholder shows only while the note is one empty line: the
           first block holds no text (\`data-empty\`, kept by EditableBlock
           from the live DOM, so it hides on the keystroke, never the
           debounced block.text, which lingered) and no block follows it, so
           an empty first line above a written one carries no hint; and only
           with the caret in the note, never beside a name being typed.
           Not \`:has(> br:only-child)\`: a soft break is one <br> too. */
        [data-editor]:focus .empty-block[data-empty]:not(:has(~ [data-block-id]))::before {
          content: attr(data-placeholder);
          color: ${theme.TEXT.muted};
          opacity: 0.4;
          position: absolute;
          pointer-events: none;
        }
        /* An empty heading names its level, in its own size and weight
           (the pseudo-element inherits the heading's type), by the same two
           rules as the paragraph's placeholder: while the element holds
           nothing, or only the caret's <br>. Every heading, focused or not:
           the editor is one contentEditable, so a block is never :focus, and
           an empty heading is otherwise an invisible row. */
        [data-block-type^="h"][data-placeholder]:empty::before,
        [data-block-type^="h"][data-placeholder]:has(> br:only-child)::before {
          content: attr(data-placeholder);
          color: ${theme.TEXT.muted};
          opacity: 0.4;
          position: absolute;
          pointer-events: none;
        }
        /* A typed [^'s completion (useFootnoteDraft): faint as a placeholder,
           its text CSS so nothing reads it as the note's. */
        .fn-ghost::after {
          content: attr(data-ghost);
          color: ${theme.TEXT.muted};
          opacity: 0.55;
          pointer-events: none;
          user-select: none;
        }
        /* The name's placeholder follows the same rule as the block's: it
           shows while the field is empty on screen (nothing, or the <br>
           the sync paints for the caret), read from the DOM and never from
           the debounced title, which showed an empty pill for 300 ms after a
           Backspace. Absolute, as the block's is, because Chromium draws the
           caret after an in-flow ::before; it inherits the field's padding
           so the text starts where the caret does rather than 5px behind
           it, which put the caret through the U. While empty the field is
           as wide as the placeholder (NotePath measures it), so the pill
           holds its width and the path stays centred. */
        [data-note-name="path"] {
          min-width: 0;
        }
        /* While empty, and for the rest of an editing session in which the
           placeholder has shown (data-placeholder-floor, set by the field on
           focus and on input, cleared on blur): a short name typed over the
           placeholder keeps its width instead of snapping to a one-letter
           pill and re-centring the path on every keystroke; a rename that
           never empties follows its text. The field fits
           the name and re-centres once, when the caret leaves. border-box,
           so the pill's padding is inside the minimum. */
        [data-note-name="path"]:empty,
        [data-note-name="path"]:has(> br:only-child),
        [data-note-name="path"][data-placeholder-floor] {
          min-width: calc(var(--title-placeholder-width, 0px) + ${2 * LABEL_PAD_X}px);
        }
        [data-note-name]:empty::before,
        [data-note-name]:has(> br:only-child)::before {
          content: attr(data-placeholder);
          color: ${theme.TEXT.muted};
          opacity: 0.4;
          position: absolute;
          top: 0;
          left: 0;
          padding: inherit;
          pointer-events: none;
        }
        /* An unnamed note asking for its name (the same marker: the caret is
           in a field the placeholder has shown in): a neutral ground a step
           stronger than a rename's, hugging the word with the same 10px
           either side of it and 3px above and below, and the placeholder less
           faint. Drawn as shadows, so nothing in the row moves; a root
           note's glyph steps clear of it. Desktop only. */
        html:not(.is-phone) [data-note-name][data-placeholder-floor] {
          background: ${theme.BG.hover} !important;
          /* It arrives whole: faded in, the box filled behind a shadow
             already there, a white word in a grey ring for a moment. */
          transition: none !important;
          box-shadow: ${LABEL_PAD_X - 10 + 3}px 0 0 3px ${theme.BG.hover}, ${10 - LABEL_PAD_X - 3}px 0 0 3px ${theme.BG.hover};
        }
        html:not(.is-phone) [data-note-name][data-placeholder-floor]::before {
          opacity: 0.6;
        }
        html:not(.is-phone) [data-testid="note-path-root"] + span:has([data-note-name][data-placeholder-floor]) {
          margin-left: 6px;
        }
      `}</style>
  );
}
