import { EASE_ENTER, prefersReducedMotion } from "../tokens/motion";
import { cssZoom } from "../utils/domHelpers";
import { gapY, placeMarker } from "../utils/dropMarker";

/**
 * Pinned as a place a sidebar drag can end (useSidebarDrag).
 *
 * A note carried in from the tree is inserted between pins, and a line says
 * where; the pins hold still. A pin carried within Pinned is reordered, and
 * its own faded row slides to the place it would take, its neighbours
 * stepping aside. Neither touches the note's file. A pin carried out below
 * Pinned is its note again, the sidebar drag's to place.
 */

/** The rows' slide and settle. */
const SLIDE_MS = 150;
/** How far under the last pin still counts as "after it", inside the air the
 *  section keeps below itself. */
const REACH = 16;
/** How far the line stops short of the row's ends. */
const LINE_INSET = 13;
/** How far the pointer may stray above or beside the pins before a reorder
 *  stands down: generous, so an overshoot still holds that end. Below, the
 *  tree begins, and the reorder ends with Pinned's own air (REACH). */
const LEAVE_Y = 72;
const LEAVE_X = 64;

const slide = () => (prefersReducedMotion() ? "none" : `transform ${SLIDE_MS}ms ${EASE_ENTER}`);
const pinRows = (section: HTMLElement) => [
  ...section.querySelectorAll<HTMLElement>("[data-pinned-id]"),
];
const idOf = (row: HTMLElement) => row.dataset.pinnedId ?? "";

// ── A note from the tree: inserted where the line shows ─────────────────────

/** `lineY` null: Pinned is closed under the pointer; no place to drop, only to rest until it opens. */
export type PinDrop = { section: HTMLElement; beforeId: string | null; lineY: number | null };

/**
 * The pin a release at (x, y) would make of `noteId`, or null: outside
 * Pinned, or beside the note's own pin, where nothing would change. A row's
 * upper half means "before it", its lower half "after it"; the heading is
 * "before the first" and the air under the rows "after the last".
 */
export function pinDropAt(x: number, y: number, noteId: string): PinDrop | null {
  const section = document.querySelector<HTMLElement>("[data-pin-zone]");
  if (!section) return null;
  const rows = pinRows(section);
  const box = section.getBoundingClientRect();
  const air = Number.parseFloat(getComputedStyle(section).marginBottom) || 0;
  const reach = rows.length ? Math.min(REACH, air) * cssZoom(section) : 0;
  if (x < box.left || x > box.right || y < box.top || y > box.bottom + reach) return null;
  if (rows.length === 0) return { section, beforeId: null, lineY: null };
  const at = rows.filter((row) => {
    const r = row.getBoundingClientRect();
    return (r.top + r.bottom) / 2 < y;
  }).length;
  const ids = rows.map(idOf);
  if (ids[at] === noteId || ids[at - 1] === noteId) return null;
  return {
    section,
    beforeId: ids[at] ?? null,
    lineY: gapY(rows[at] ?? null, rows[at - 1] ?? null),
  };
}

let line: HTMLElement | null = null;

/** Draw the insertion line for `drop`, or take it away. */
export function showPinLine(drop: PinDrop | null) {
  const row = drop?.section.querySelector("[data-pinned-id]");
  if (!drop || drop.lineY === null || !row) {
    line?.remove();
    line = null;
    return;
  }
  if (!line) {
    line = document.createElement("div");
    line.className = "pin-drop-line";
    document.body.appendChild(line);
  }
  const zoom = cssZoom(document.body);
  const { left, width } = row.getBoundingClientRect();
  const inset = LINE_INSET * zoom;
  placeMarker(line, { left: left + inset, width: width - 2 * inset } as DOMRect, drop.lineY, zoom);
}

/** Where each pin is now, to settle from once the order has changed. */
export function pinTops(section: HTMLElement) {
  return new Map(pinRows(section).map((row) => [idOf(row), row.getBoundingClientRect().top]));
}

/**
 * The order has just changed: a pin that is new opens its own room, so the
 * rows under it (and the tree) glide down rather than jump; a pin that moved
 * has every row travel from where it was.
 */
export function settlePins(section: HTMLElement, before: Map<string, number>) {
  if (prefersReducedMotion()) return;
  const rows = pinRows(section);
  const timing = { duration: SLIDE_MS, easing: EASE_ENTER };
  const made = rows.find((row) => !before.has(idOf(row)));
  if (made) {
    const { height, marginBottom } = getComputedStyle(made);
    made.animate(
      [
        { height: "0px", marginBottom: "0px", opacity: 0, overflow: "hidden" },
        { height, marginBottom, opacity: 1, overflow: "hidden" },
      ],
      timing,
    );
    return;
  }
  for (const row of rows) {
    const moved = ((before.get(idOf(row)) ?? 0) - row.getBoundingClientRect().top) / cssZoom(row);
    if (moved)
      row.animate([{ transform: `translateY(${moved}px)` }, { transform: "none" }], timing);
  }
}

// ── A pin within Pinned: its faded row slides to the place it would take ────

/** Which place a row whose top is `top` takes, among `count` rows `pitch` apart. */
export const pinSlot = (top: number, firstTop: number, pitch: number, count: number) =>
  Math.min(count - 1, Math.max(0, Math.round((top - firstTop) / pitch)));

let reorder: {
  section: HTMLElement;
  rows: HTMLElement[];
  from: number;
  target: number;
  pitch: number;
  firstTop: number;
  originTop: number;
  startY: number;
  zoom: number;
} | null = null;

function paint() {
  if (!reorder) return;
  const { rows, from, target, pitch, zoom } = reorder;
  rows.forEach((row, j) => {
    const shift =
      j === from
        ? (target - from) * pitch
        : from < j && j <= target
          ? -pitch
          : target <= j && j < from
            ? pitch
            : 0;
    row.style.transform = shift ? `translateY(${shift / zoom}px)` : "";
  });
}

/** A pin has been picked up at `startY`: its neighbours are ready to slide. */
export function startPinReorder(row: HTMLElement, startY: number) {
  const section = row.closest<HTMLElement>("[data-pin-zone]");
  if (!section) return;
  const rows = pinRows(section);
  const tops = rows.map((r) => r.getBoundingClientRect().top);
  const from = rows.indexOf(row);
  reorder = {
    section,
    rows,
    from,
    target: from,
    pitch: rows.length > 1 ? tops[1] - tops[0] : row.getBoundingClientRect().height,
    firstTop: tops[0],
    originTop: tops[from],
    startY,
    // The rows are inside the UI scale's zoom; a measured distance is divided by it.
    zoom: cssZoom(row),
  };
  for (const r of rows) r.style.transition = slide();
}

/**
 * The pointer is at (x, y): the pin takes the place it has been carried to,
 * held at the first and last, as if the row itself had travelled with the
 * pointer. Away from the pins it goes home; coming back takes it up again.
 * `scrolled` is how far the list has scrolled under it since, on screen.
 * Answers whether the pin is among the pins.
 */
export function updatePinReorder(x: number, y: number, scrolled = 0) {
  if (!reorder) return false;
  const { section, rows, from, pitch, firstTop, originTop, startY, zoom } = reorder;
  const side = section.getBoundingClientRect();
  const air = Number.parseFloat(getComputedStyle(section).marginBottom) || 0;
  const inside =
    y >= firstTop - scrolled - LEAVE_Y &&
    y <= side.bottom + Math.min(REACH, air) * zoom &&
    x >= side.left - LEAVE_X &&
    x <= side.right + LEAVE_X;
  const target = inside
    ? pinSlot(originTop + y - startY + scrolled, firstTop, pitch, rows.length)
    : from;
  if (target !== reorder.target) {
    reorder.target = target;
    paint();
  }
  return inside;
}

/**
 * The drag is over. Every row is put back at once, with no slide; committed
 * to a new place, the answer says which, and the caller's reorder then draws
 * the rows exactly where they stood.
 */
export function endPinReorder(commit: boolean) {
  const ended = reorder;
  reorder = null;
  if (!ended) return null;
  const { rows, from, target } = ended;
  const moved = commit && target !== from;
  for (const row of rows) {
    // Cancelled, the rows slide home first and lose their transition after.
    if (moved || slide() === "none") row.style.transition = "";
    else setTimeout(() => (row.style.transition = ""), SLIDE_MS);
    row.style.transform = "";
  }
  if (!moved) return null;
  const rest = rows.filter((_, j) => j !== from).map(idOf);
  return {
    id: idOf(rows[from]),
    beforeId: rest[target] ?? null,
  };
}
