// @ts-check

/**
 * Sidebar sizing — the single source of truth, its own module because
 * LayoutContext imports usePanelResize and both need it. It is also read by
 * `electron/main.js`, so it imports nothing.
 */

// ── The chrome row ──────────────────────────────────────────────────────────
// The sidebar's header and the editor's top row share one control grammar.
// The numbers live here, not in EditorChrome, because the sidebar's minimum
// width is derived from them (below) and this module must stay importable
// from the main process, which reads WINDOW_MIN_W.

/** Control hit box in the chrome rows (the 18px navigation glyph sits in it). */
export const CHROME_BTN = 32;
/**
 * Windows and Linux: the strip across the window's top with the menu and the
 * system's window buttons (WindowStrip, the title bar overlay's height).
 */
export const WINDOW_STRIP_H = 32;
/** The name field's hover pill: its side padding, pulled back out with a
 *  negative margin so the path centres on the letters. Shared with the
 *  stylesheet, which sizes the empty field to its placeholder plus this. */
export const LABEL_PAD_X = 5;
/** Between buttons of one group, and between the two groups. A group reads as
 *  a group only if the step out of it is bigger than the step within it. */
export const BTN_GAP = 2;
/**
 * The editor scroller's scrollbar lane (GlobalStyles' `::-webkit-scrollbar`
 * width). Styled bars take layout width, and the editor keeps the lane
 * whether the note overflows or not (`scrollbar-gutter: stable`), so what is
 * measured from the window's right edge inside the scroller is this much less.
 */
export const SCROLLBAR_W = 12;
/**
 * Left inset that clears the macOS traffic lights: x:14, three 14px lights on
 * a 23px pitch on macOS 26 (they end at 75px), then breathing room. Shared by
 * the sidebar header's wordmark and the collapsed control group. Pairs with
 * `trafficLightsAt` in electron/trafficLights.ts. This is the figure at 100%;
 * at any other interface size ask `trafficInset`.
 */
export const MAC_TRAFFIC_INSET = 84;
/** Where the lights end, from the window's left edge, in screen pixels. */
const MAC_LIGHTS_END = 75;
/**
 * That inset at an interface size (`scale`: 1 is 100%), in the app's own
 * pixels. It is two things. The lights are the system's and stay one size on
 * screen, so the room they take is divided by the scale. The air after them
 * is the app's own and grows with it: beside a large wordmark the 100% gap
 * read as touching. It never shrinks below what 100% has, so a small wordmark
 * keeps clear too.
 * @param {number} [scale]
 */
export const trafficInset = (scale = 1) =>
  MAC_LIGHTS_END / scale + (MAC_TRAFFIC_INSET - MAC_LIGHTS_END) * Math.max(1, 1 / scale);
/** Breathing room between the header's last control and the sidebar divider. */
export const HEADER_RIGHT_INSET = 6;
/** The wordmark's drawn height in the sidebar header (a label, not a headline:
 *  at 20 it out-shouted the note's H1), and its width at that height. The
 *  asset is 858×226, so 18px tall is 68.3px wide. */
export const WORDMARK_H = 18;
export const WORDMARK_W = 69;
/**
 * What the sidebar's header row holds on macOS, where it is widest: the
 * traffic-light inset, the wordmark, Search and the toggle at their gap, and
 * the right inset. Nothing in the row can shrink, so a narrower sidebar would
 * clip the toggle.
 */
export const SIDEBAR_HEADER_W =
  MAC_TRAFFIC_INSET + WORDMARK_W + 2 * CHROME_BTN + BTN_GAP + HEADER_RIGHT_INSET;
/** Air between the wordmark and Search's box when the sidebar is at its
 *  minimum (the glyph sits 7px inside the box, so the visible gap is 9). */
export const HEADER_AIR = 2;

/**
 * Narrowest the sidebar can be dragged: the header row plus HEADER_AIR, so
 * every control in it stays whole. Derived, never a number of its own: add a
 * control to the row and the minimum follows.
 */
export const SIDEBAR_MIN_W = SIDEBAR_HEADER_W + HEADER_AIR;
/**
 * The sidebar's minimum beside the traffic lights at an interface size: below
 * 100% the inset that clears them takes more of the header (`trafficInset`),
 * and the row must still hold its toggle. Never under the 100% minimum.
 * @param {number} [scale]
 */
export const sidebarMinFor = (scale = 1) =>
  SIDEBAR_MIN_W + Math.max(0, trafficInset(scale) - MAC_TRAFFIC_INSET);

/** Widest the sidebar can be dragged. */
export const SIDEBAR_MAX_W = 400;

/** The sidebar's divider: a hairline in the layout between sidebar and editor. */
export const SIDEBAR_HANDLE_W = 1;

/**
 * The divider's grab area, invisible and wider than the line: it reaches
 * SIDEBAR_GRAB_OVERLAP into the sidebar (onto the transparent pixel beside the
 * scrollbar thumb, never the thumb) and the rest into the editor's margin.
 */
export const SIDEBAR_GRAB_W = 6;
export const SIDEBAR_GRAB_OVERLAP = 1;

/**
 * Narrowest editor the sidebar is allowed to leave beside itself. Below this
 * the panel yields first, down to its own minimum, before the note loses
 * another pixel: 316px of editor is about 268px of text at the gutter floor,
 * some 34 characters a line, and it is the user's toggle, never the window,
 * that takes the note below it.
 */
export const EDITOR_FLOOR_W = 316;

/**
 * The window's minimum width falls out of the two floors rather than being a
 * number of its own: the narrowest sidebar beside the narrowest editor.
 * `electron/main.js` reads it for `minWidth`.
 */
export const WINDOW_MIN_W = SIDEBAR_MIN_W + SIDEBAR_HANDLE_W + EDITOR_FLOOR_W;

/**
 * The width the sidebar is drawn at: the width the user dragged to, capped by
 * what the window can hold beside an editor at its floor, and never below the
 * sidebar's own minimum. The preference is untouched by a resize, so widening
 * the window gives the dragged width back.
 * @param {number} preference the dragged width
 * @param {number} windowWidth `window.innerWidth`
 * @param {number} [min] the sidebar's minimum (`sidebarMinFor`)
 */
export const sidebarWidthFor = (preference, windowWidth, min = SIDEBAR_MIN_W) =>
  Math.max(min, Math.min(preference, windowWidth - SIDEBAR_HANDLE_W - EDITOR_FLOOR_W));

/**
 * First-run width. Not persisted, so this is what every reload lands on —
 * which makes it directly observable when judging a candidate value.
 */
export const SIDEBAR_DEFAULT_W = 240;

// ── Tree rows ───────────────────────────────────────────────────────────────
// The sidebar's row grammar, shared with the path's folder popup, which is
// that tree drawn small under a crumb: same spine, same label column,
// same row height, so the two read as one thing. Two columns: everything
// structural (folder glyphs, section labels) sits on SPINE, every label on
// TEXT_COL. The exception is the sidebar's note rows: a note
// carries no glyph and its title starts on the glyph column of its depth
// (SPINE + depth × the tree's step, `treeIndent`), so notes and folders at one
// depth share a left edge. The popup's note rows keep TEXT_COL.

/** Structural spine: the left edge of folder glyphs and section labels. */
export const SPINE = 12;
/**
 * The sidebar's own column (New note, the Notes row, the tree and its indent
 * guides) sits this much further in than SPINE; every x in it is SPINE + this, so nesting and the
 * glyph-to-name gap are unchanged.
 * Sidebar only: the folder popup draws its tree on the bare SPINE. The
 * wordmark starts here too wherever no traffic lights stand before it.
 */
export const SIDEBAR_TREE_INSET = 6;
/** Label column: where every text label in a tree starts. */
export const TEXT_COL = 34;
/** Rows are inset this much from the panel's edges so hover pills breathe. */
export const ROW_INSET = 4;
/** Folder-row glyph box on the spine (16px list tier). */
export const SPINE_ICON = 16;
/**
 * The desktop's step: each level of nesting moves the row's contents this far
 * right. Less than a glyph, so a tree five folders deep keeps its names'
 * room. A step short of a name's offset (TEXT_COL − SPINE) does not say whose
 * child a row is; the folder's indent guide does. The phone's is
 * `PHONE_TREE_INDENT`; a tree reads `treeIndent` (utils/treeStep.ts), which
 * chooses, and never either constant.
 */
export const TREE_INDENT = 12;
/**
 * Where a folder's indent guide stands, from its glyph's left edge: on the
 * folder's drawn left side (its stroke is centred 1.3px in), a whole step
 * before its children. A whole number: a 1px line on a half pixel is
 * snapped by the screen, and not the same way at every interface size.
 */
export const TREE_GUIDE_X = 1;
/** Tree rows are this tall, with a 2px rhythm gap. */
export const TREE_ROW_H = 28;
export const TREE_ROW_GAP = 2;
/** The pill radius of every tree and action row. */
export const ACTION_RADIUS = 12;
/**
 * Every menu, picker and palette: one surface, its rows inset by MENU_PAD and
 * rounded by MENU_ROW_RADIUS, so a highlighted row is a pill like a sidebar
 * row's. The row's radius is the box's less its inset,
 * so the two curves stay concentric where a row meets the edge.
 */
export const MENU_RADIUS = 12;
export const MENU_PAD = 4;
export const MENU_ROW_RADIUS = MENU_RADIUS - MENU_PAD;
/** The labelled New note row: a touch taller than a tree row, as the one
 *  action among a list of names. */
export const ACTION_ROW_H = 32;
/**
 * Air under the chrome row before the first row of a column — the sidebar's
 * New note row, and with it the note's first line, whose middle is set level
 * with that row's (`columnTop` in `EditorArea`). Check a heading-first and a
 * paragraph-first note before moving it: a first heading reaches up from here.
 */
export const COLUMN_HEAD_GAP = 13;
/** The phone's note has no New note row beside it and keeps its own air. */
export const PHONE_COLUMN_HEAD_GAP = 23;
/**
 * Between the New note row and the Notes row. Tighter than the air above them,
 * so the action and the list's name read as one head to the column rather than
 * as two sections. Move it with `COLUMN_HEAD_GAP`: it gives back most of what
 * that takes, so the list moves less than New note does.
 */
export const NOTES_ROW_GAP = 5;
/** The air between the last pinned note and the storage location's row. */
export const PINNED_GAP = 20;
/**
 * The New note row's label. Its line height is stated rather than left to the
 * browser's `normal`; the label is centred in the row, and the note's first
 * line is set on that row's middle (`columnTop` in `EditorArea`).
 */
export const ROW_LABEL_SIZE = 14;
export const ROW_LABEL_LINE_HEIGHT = 1.2;

// ── The phone ───────────────────────────────────────────────────────────────
// The Android app (src/phone/) draws the desktop's own grammar a size up and
// one screen at a time: Home (the sidebar, full width) or the open note.

/** What the phone draws its 100% at, in the desktop's percentages: the 15px
 *  body reads at 16.5, about Android's own body text. Every size the phone
 *  offers is drawn this much up (`drawnScale`), so Settings reads 100%. */
export const PHONE_UI_SCALE = 110;
/**
 * A touch target in CSS px at that scale: 44 on screen, the smallest box a
 * finger reliably hits. Tree rows, chrome buttons and menu rows on the phone
 * are this tall, never the desktop's 28 and 32.
 */
export const TOUCH = 40;
/** Home's rows on the phone: a touch target with a little air, their names a
 *  size up from the desktop's 14. Judged beside Notion on a Pixel 8a. */
export const PHONE_ROW_H = 42;
export const PHONE_LABEL_SIZE = 15;
/** The phone's step per level, in Home and the folder popup alike: a row
 *  there is half as tall again as the desktop's and the screen has the width
 *  to spare, so the desktop's 12 read as tight. Still short of a name's
 *  offset, so the guides stay. Read through `treeIndent`. */
export const PHONE_TREE_INDENT = 18;
