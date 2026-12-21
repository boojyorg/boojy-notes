// @ts-check

/**
 * The panel's one clock. Everything that moves when the sidebar
 * is shown or hidden — the sidebar's slide, the wrapper's width, the editor
 * column's breath, the chrome row's history pair, the note label's step —
 * runs on this duration and this curve, so they arrive together.
 *
 * Ease-out, not the symmetric `ease`: the panel decelerates into place, which
 * reads as settling rather than gliding.
 *
 * 280, not the 200 most kits default to: a 240px panel is a bigger object
 * than a menu, and 200 reads too fast. macOS sidebars sit near 250 and Notion's near 300; past 300 it reads as
 * waiting.
 */
export const PANEL_MS = 280;
export const PANEL_EASE = "cubic-bezier(0.2, 0, 0, 1)";

/** How long the sidebar's contents take to fade, inside the panel's clock:
 *  half of it, so the panel is never a blank slab for long. */
export const PANEL_FADE_MS = PANEL_MS / 2;

/**
 * A `transition` value for the given properties on the panel's clock.
 * @param {...string} props CSS property names
 */
export const panelTransition = (...props) =>
  props.map((p) => `${p} ${PANEL_MS}ms ${PANEL_EASE}`).join(", ");

/**
 * How long a row the app has just made wears the sidebar's row pill (Duplicate
 * folder). Long enough to find the copy among its neighbours after the eye has
 * travelled to the tree, short enough that it is gone before it becomes a
 * state the user has to reason about; hovering the row takes it off at once.
 */
export const NEW_ROW_MS = 2400;

/**
 * The small clock, for everything that is not the panel: a popover, a
 * tooltip, a dialog, a toast, a press. Apple-Notes quick with a soft landing,
 * never a spring. Nothing here is over ~200ms; past that a small thing reads
 * as waiting (the panel earned its 280 by being big). The 0.95 grow is what
 * makes the motion visible; less is too subtle to see, more too much.
 *
 * Leaving is quicker than arriving: an arrival is watched, a departure is
 * only confirmed, and it is what makes macOS menus feel answered rather than
 * animated.
 *
 * The values reach CSS as variables on `:root` (`MOTION_VARS`, written by
 * GlobalStyles) so `?tweak` can move them live; a component reads the
 * variable, never these numbers, unless it needs a timer.
 */
export const MOTION_FAST_MS = 100;
export const MOTION_ENTER_MS = 150;
export const MOTION_EXIT_MS = 95;

/**
 * A block that changed place glides to its new one (a drop, Cmd+Shift+Arrow,
 * the drag's copy going home). Longer than an arrival because a block travels
 * further than a menu grows; still under the panel's clock.
 */
export const MOTION_SETTLE_MS = 190;

/**
 * How long a drop's destination takes to let its fill go, once the thing is
 * in: the one beat that says where it went, in place of a message. Longer
 * than the small clock's arrivals because it is a colour settling, not a
 * thing travelling.
 */
export const DROP_SETTLE_MS = 320;

/** Arriving decelerates into place; it is the panel's own curve. */
export const EASE_ENTER = PANEL_EASE;
/** Leaving accelerates away. */
export const EASE_EXIT = "cubic-bezier(0.4, 0, 1, 1)";

/** How far a pressed control's glyph dips. Never the control itself: scaling a
 *  button pulls its edges in from under the pointer and loses an edge press. */
export const PRESS_ICON_SCALE = 0.93;

/** Where a popover starts growing from, and how far a toast or the toolbar
 *  starts below where it rests. */
export const POP_SCALE_FROM = 0.95;
export const RISE_PX = 8;
/** The phone's change of screen (`phone/screenMotion.ts`), timed by eye on a
 *  phone and apart from the two clocks: the note in, and back out sooner,
 *  since going back should never feel waited for. */
export const SCREEN_IN_MS = 180;
export const SCREEN_OUT_MS = 120;
/** How far from its place the phone's note starts as its screen arrives
 *  (`phone/screenMotion.ts`), and ends as it leaves. */
export const SCREEN_SHIFT = "25%";

export const MOTION_VARS = {
  "--motion-fast": `${MOTION_FAST_MS}ms`,
  "--motion-enter": `${MOTION_ENTER_MS}ms`,
  "--motion-exit": `${MOTION_EXIT_MS}ms`,
  "--motion-settle": `${MOTION_SETTLE_MS}ms`,
  "--ease-enter": EASE_ENTER,
  "--ease-exit": EASE_EXIT,
  "--press-icon-scale": String(PRESS_ICON_SCALE),
  "--pop-from": String(POP_SCALE_FROM),
  "--rise": `${RISE_PX}px`,
};

/**
 * A duration as the page has it now, in ms: what a timer or a scripted
 * animation waits for, so `?tweak` (which moves the variable, and can slow it
 * to be watched) and the code never disagree.
 * @param {string} name the `:root` variable
 * @param {number} fallback the token, when the page has none
 */
const currentMs = (name, fallback) => {
  if (typeof document === "undefined") return fallback;
  const ms = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(ms) && ms > 0 ? ms : fallback;
};

/** How long an arrival takes, and a reveal's shrinking away. */
export const currentEnterMs = () => currentMs("--motion-enter", MOTION_ENTER_MS);

/** How long a leaving copy lives. */
export const currentExitMs = () => currentMs("--motion-exit", MOTION_EXIT_MS);

/** How long a block takes to settle into its new place. */
export const currentSettleMs = () => currentMs("--motion-settle", MOTION_SETTLE_MS);

/**
 * Whether the user has asked the system for less motion. Read where it is
 * used, not at import: the setting can change while the app runs.
 */
export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
