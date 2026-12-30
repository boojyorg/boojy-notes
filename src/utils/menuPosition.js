// @ts-check

/**
 * Shared viewport-aware placement for fixed-position menus (the note-actions
 * ··· menu, the slash menu, and any future popover). One rule set:
 *
 *   1. honour the anchor position where possible
 *   2. keep a small margin from every viewport edge
 *   3. flip to the anchor's other side when the preferred side overflows
 *   4. clamp as the final fallback
 *
 * Interactive menu content must never render outside the viewport.
 *
 * @param {{ top: number, bottom: number, left: number, right: number }} anchor
 *   The anchor's viewport rect. A point anchor (e.g. a right-click position)
 *   passes the same value for top/bottom and left/right.
 * @param {{ width: number, height: number }} size The menu's rendered size.
 * @param {{ margin?: number, gapY?: number, align?: "start" | "end", viewport?: { width: number, height: number } }} [opts]
 *   `margin` — minimum distance from the viewport edges (default 8).
 *   `gapY` — vertical gap between anchor and menu (default 0).
 *   `align` — which of the menu's edges meets the anchor's. `"start"`
 *   (default) puts the menu's left edge on the anchor's left; `"end"` puts its
 *   right edge on the anchor's right, for a trigger that sits at the right of
 *   what it belongs to (the code block's language label). Either flips to the
 *   other when it overflows, then clamps.
 *   `viewport` — injectable for tests; defaults to the window size.
 * @returns {{ left: number, top: number }}
 */
export function positionMenu(anchor, size, opts = {}) {
  const { margin = 8, gapY = 0, align = "start" } = opts;
  const vw = opts.viewport?.width ?? window.innerWidth;
  const vh = opts.viewport?.height ?? window.innerHeight;

  const clamp = (value, max) => Math.min(Math.max(value, margin), Math.max(margin, max));

  // Horizontal: honour the requested edge; flip to the other when that
  // overflows, then clamp.
  let left = align === "end" ? anchor.right - size.width : anchor.left;
  if (align === "end") {
    if (left < margin) left = anchor.left;
  } else if (left + size.width > vw - margin) {
    left = anchor.right - size.width;
  }
  left = clamp(left, vw - size.width - margin);

  // Vertical: prefer below the anchor; flip above when that overflows and
  // there is room, then clamp.
  let top = anchor.bottom + gapY;
  if (top + size.height > vh - margin) {
    const above = anchor.top - gapY - size.height;
    if (above >= margin) top = above;
  }
  top = clamp(top, vh - size.height - margin);

  return { left, top };
}

/**
 * The tallest a menu may be and still stand clear of its anchor: the room on
 * the roomier side. A menu held to it always fits one side, so `positionMenu`
 * never falls back to the clamp, which would put it over the line being typed.
 * @param {{ top: number, bottom: number }} anchor
 * @param {{ margin?: number, gapY?: number, viewportHeight?: number }} [opts]
 * @returns {number}
 */
export function roomBeside(anchor, opts = {}) {
  const { margin = 8, gapY = 0, viewportHeight = window.innerHeight } = opts;
  const below = viewportHeight - margin - (anchor.bottom + gapY);
  const above = anchor.top - gapY - margin;
  return Math.max(0, below, above);
}

/**
 * A menu's size as it rests. A menu arrives growing (`.motion-pop`'s
 * `scale`), and a rect measured a frame into that is 4% short: a flip or
 * clamp would judge it smaller than it rests at and leave its foot off the
 * window. An `!important` declaration outranks an animation, so it is
 * measured at scale 1 and the animation's own value put back.
 * @param {HTMLElement} el
 * @returns {{ width: number, height: number }}
 */
export function restingSize(el) {
  const scale = el.style.getPropertyValue("scale");
  const priority = el.style.getPropertyPriority("scale");
  el.style.setProperty("scale", "1", "important");
  const { width, height } = el.getBoundingClientRect();
  if (scale) el.style.setProperty("scale", scale, priority);
  else el.style.removeProperty("scale");
  return { width, height };
}
