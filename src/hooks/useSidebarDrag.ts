import { type RefObject, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import {
  currentSettleMs,
  DROP_SETTLE_MS,
  MOTION_EXIT_MS,
  prefersReducedMotion,
} from "../tokens/motion";
import { TREE_ROW_GAP } from "../constants/layout";
import type { NoteData } from "../types/notes";
import { cssZoom, suppressNextClick } from "../utils/domHelpers";
import { edgeScrollSpeed } from "../utils/edgeScroll";
import { POINTER_FOCUS } from "../utils/focusRing";
import {
  endPinReorder,
  type PinDrop,
  pinDropAt,
  pinTops,
  settlePins,
  showPinLine,
  startPinReorder,
  updatePinReorder,
} from "./pinDrop";
import { setPinnedCollapsed } from "./usePinned";
import type { RowTouch } from "../phone/useRowHold";
import { isPhone } from "../utils/platform";
import { itemCount, type RowItems, rowItems, topLevel } from "../utils/rowSelection";
import { folderKey, noteKey } from "../utils/treeNav";
import { parentFolder, withinFolder } from "../utils/vaultPath";

/**
 * A pointer drag starts once the press has travelled this far, as in Finder,
 * Notion and Obsidian; no hold. A click's jitter stays under it.
 */
const DRAG_THRESHOLD = 5;
/** Touch keeps the hold: a finger that moves without holding first is scrolling. */
const HOLD_MS = 400;
/** Where the label's corner sits from the pointer: below and to the right, so
 *  the row being aimed at is never under it. */
const LABEL_DX = 14;
const LABEL_DY = 12;
/** A finger covers what is under it: what it carries rides centred this far
 *  above it, clear of the row being aimed at, wherever the row was held. */
const FINGER_GAP = 28;
/** The widest a carried row is drawn, on a screen with the room. */
const LIFTED_MAX_W = 280;
/** How near the screen's edge a carried row comes. */
const SCREEN_EDGE = 8;
/** On <body> while a finger carries something out of a folder: Home shows its way to the root. */
const FROM_FOLDER = "data-drag-from-folder";
/** How long the pointer rests on a closed folder before it opens: long enough
 *  that folders passed over on the way stay shut. */
const SPRING_OPEN_MS = 550;

/** What a drop here would do: into `folder`, or to the root (`null`). */
type DropTarget = { folder: string | null; el: HTMLElement };
type MoveOptions = { reveal: boolean };

type DragState = {
  active: boolean;
  /** "pin": a pinned row. Within Pinned it is reordered, its file no part of
   *  it; carried out onto a lit row, it is its note. */
  type: "note" | "folder" | "pin" | null;
  /** The pin is among the pins, taking a place there. */
  reordering: boolean;
  id: string | null;
  /** What is carried: note ids (a pin's note among them) and folder paths. */
  notes: string[];
  folders: string[];
  /** The scroller the drag lives in, and the row it was lifted from. */
  scrollEl: HTMLElement | null;
  originEl: HTMLElement | null;
  /** The rows dimmed while their note or folder is in the air. */
  origins: HTMLElement[];
  label: HTMLElement | null;
  /** A finger carries it (the phone's hold), and has not moved yet. */
  finger: boolean;
  still: boolean;
  /** How far in from its row's left edge a carried row stands. */
  inset: number;
  /** The list's scroll when the row was lifted. */
  scrollStart: number;
  dropTarget: DropTarget | null;
  /** Where a release would pin the note, and whether the drag opened Pinned. */
  pinDrop: PinDrop | null;
  pinTimer: ReturnType<typeof setTimeout> | null;
  pinSprung: boolean;
  /** Folders this drag opened by resting on them. */
  sprung: string[];
  springTimer: ReturnType<typeof setTimeout> | null;
  holdTimer: ReturnType<typeof setTimeout> | null;
  frame: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  treeEl: HTMLElement | null;
  keyHandler: ((ev: KeyboardEvent) => void) | null;
  moveHandler: ((ev: PointerEvent) => void) | null;
  upHandler: (() => void) | null;
};

/** The press a row hands the drag: React's event, or its like. */
type RowPress = {
  button: number;
  target: EventTarget | null;
  clientX: number;
  clientY: number;
  pointerType: string;
  preventDefault?: () => void;
};

const TARGETS = "[data-folder-path], [data-drop-root], [data-drop-scope]";
/** Anything that is a row of its own, a destination or not. */
const ROWS = `${TARGETS}, [data-note-id], button, [role='treeitem']`;

/**
 * Drag of a note or folder row (by the mouse, once it has moved
 * DRAG_THRESHOLD; by touch, after a HOLD_MS hold) to another place in the
 * vault. A drop moves the file or directory, never an order.
 *
 * **Only what is lit is a destination.** A folder row means "into this
 * folder"; the row carrying `data-drop-root` (the sidebar's location row) or
 * `data-drop-scope` (the path popup's head row, whose value is the folder
 * shown, `""` for the root) means that folder, and the empty space under the
 * last row lights that row too. Everything else, a note row, anywhere
 * outside, is no destination, and a release there sends the label home. A row is lit only if the drop would
 * move something: never the folder being dragged or one inside it, never the
 * folder the thing is already in.
 *
 * The destination is whatever is under the pointer (`elementFromPoint`), read
 * again every frame, so it stays true while the list scrolls or a folder
 * opens under a still pointer, and a row hidden behind another is never one.
 *
 * The sidebar's scroller is the default; a row inside an element carrying
 * `data-drag-scroller` drags within that element instead (the path's folder
 * popup). A drop made there asks the move to reveal where the thing landed
 * (`{ reveal: true }`), since the sidebar was not where the drop happened.
 *
 * What is painted is CSS (GlobalStyles), switched by attributes the drag
 * sets: `data-drop-target`, `data-drop-settle`, `data-drag-origin`, and
 * `row-dragging` on the body. React never renders those attributes, so a
 * re-render mid-drag leaves them alone.
 */
export function useSidebarDrag({
  noteDataRef,
  moveItems,
  placePin,
  setFolderOpen,
  sidebarScrollRef,
  selectionRef,
  clearSelectionRef,
}: {
  noteDataRef: RefObject<NoteData>;
  moveItems: (items: RowItems, folder: string | null, opts: MoveOptions) => void;
  /** Pin the note before another pin, or last; an existing pin moves there. */
  placePin: (id: string, beforeId: string | null) => void;
  /** Opens or closes a folder in the sidebar's tree, for a rest on a closed one. */
  setFolderOpen?: (path: string, open: boolean) => void;
  sidebarScrollRef: RefObject<HTMLElement | null>;
  /** The selected rows, by key (utils/rowSelection.ts). */
  selectionRef?: RefObject<Set<string> | null>;
  clearSelectionRef?: RefObject<(() => void) | null>;
}) {
  const sidebarDrag = useRef<DragState>({
    active: false,
    type: null,
    reordering: false,
    id: null,
    notes: [],
    folders: [],
    scrollEl: null,
    originEl: null,
    origins: [],
    label: null,
    finger: false,
    still: false,
    inset: 0,
    scrollStart: 0,
    dropTarget: null,
    pinDrop: null,
    pinTimer: null,
    pinSprung: false,
    sprung: [],
    springTimer: null,
    holdTimer: null,
    frame: 0,
    startX: 0,
    startY: 0,
    x: 0,
    y: 0,
    treeEl: null,
    keyHandler: null,
    moveHandler: null,
    upHandler: null,
  });

  /** The label's corner for a pointer at (x, y). The label is inside the UI
   *  scale's zoom, so a measured position is divided by it. */
  const placeLabel = (label: HTMLElement, x: number, y: number) => {
    const zoom = cssZoom(document.body);
    label.style.transform = `translate(${x / zoom}px, ${y / zoom}px)`;
  };

  /** The label where the pointer has it: under a mouse, over a finger. */
  const followPointer = (label: HTMLElement) => {
    const sd = sidebarDrag.current;
    if (!sd.finger) {
      placeLabel(label, sd.x + LABEL_DX, sd.y + LABEL_DY);
      return;
    }
    const { x, y } = overFinger(label);
    placeLabel(label, x, y);
  };

  /** A carried row's corner: centred above the finger, whole on the screen. */
  const overFinger = (label: HTMLElement) => {
    const sd = sidebarDrag.current;
    const zoom = cssZoom(document.body);
    const width = label.offsetWidth * zoom;
    const right = window.innerWidth - width - SCREEN_EDGE;
    return {
      x: Math.max(SCREEN_EDGE, Math.min(sd.x - width / 2, right)),
      y: Math.max(SCREEN_EDGE, sd.y - FINGER_GAP - label.offsetHeight * zoom),
    };
  };

  const activateSidebarDrag = (type: "note" | "folder" | "pin", id: string, el: HTMLElement) => {
    const sd = sidebarDrag.current;
    const scrollEl = sd.scrollEl;
    if (!scrollEl) return;
    sd.active = true;
    sd.type = type;
    sd.id = id;
    sd.originEl = el;
    sd.scrollStart = scrollEl.scrollTop;

    // Prevent browser scroll during touch drag
    const treeEl = el.closest<HTMLElement>("[role='tree']");
    if (treeEl) treeEl.style.touchAction = "none";
    sd.treeEl = treeEl;

    // A selection drags as one if the row pressed is part of it.
    const sel = selectionRef?.current;
    const key = type === "note" ? noteKey(id) : type === "folder" ? folderKey(id) : "";
    const several = !!sel && sel.size > 1 && sel.has(key);
    if (!several) clearSelectionRef?.current?.();
    // What is counted and dimmed is what was selected; what moves is without
    // the rows a selected folder brings along.
    const lifted = rowItems(several ? sel : [key]);
    const { notes, folders } = lifted;
    const moving = several ? topLevel(lifted, noteDataRef.current ?? {}) : lifted;
    sd.notes = type === "pin" ? [id] : moving.notes;
    sd.folders = moving.folders;

    // What was lifted stays where it was, dimmed: the list holds still under
    // the drag, and the gap a removed row leaves would move every target.
    sd.origins = several
      ? [...scrollEl.querySelectorAll<HTMLElement>("[data-note-id], [data-folder-path]")].filter(
          ({ dataset }) =>
            notes.includes(dataset.noteId ?? "") || folders.includes(dataset.folderPath ?? ""),
        )
      : [el];
    for (const row of sd.origins) row.setAttribute("data-drag-origin", "");
    if (type === "pin") startPinReorder(el, sd.startY);

    // The label: the name alone (a note row carries no glyph at rest, so
    // neither does what is lifted off it), or `3 notes` when several travel.
    // Under a finger it is the row itself, so a folder brings its glyph.
    const name =
      (several && itemCount(lifted)) ||
      ((type === "note" || sd.finger) && noteDataRef.current?.[id]?.title) ||
      el.textContent?.trim() ||
      "Untitled";
    const label = document.createElement("div");
    label.className = "sidebar-drag-label";
    // On <body> the face would be the browser's default; take the row's.
    label.style.fontFamily = getComputedStyle(el).fontFamily;
    const text = document.createElement("span");
    text.textContent = name;
    const glyph = sd.finger && type === "folder" && !several ? el.querySelector("svg") : null;
    if (glyph) label.appendChild(glyph.cloneNode(true));
    label.appendChild(text);
    document.body.appendChild(label);
    if (sd.finger) {
      label.classList.add("is-lifted");
      const zoom = cssZoom(document.body);
      label.style.maxWidth = `min(${LIFTED_MAX_W}px, ${(window.innerWidth - 2 * SCREEN_EDGE) / zoom}px)`;
      // It rises from its row, its words over the row's own. The rise is CSS
      // (`translate`) on top of the place the finger gives it (`transform`),
      // so the finger never waits for it.
      const row = el.getBoundingClientRect();
      const pad = Number.parseFloat(getComputedStyle(label).paddingLeft) || 0;
      const words = (el.firstElementChild ?? el).getBoundingClientRect().left;
      sd.inset = words - row.left - pad * zoom;
      const to = overFinger(label);
      label.style.setProperty("--lift-x", `${(row.left + sd.inset - to.x) / zoom}px`);
      label.style.setProperty("--lift-y", `${(row.top - to.y) / zoom}px`);
    }
    followPointer(label);
    sd.label = label;

    document.body.classList.add("block-dragging", "row-dragging");

    // Escape cancels a live drag: the label goes home and nothing moves. On
    // the document in the capture phase, so the surface the drag started in
    // (the popup closes itself on Escape) never sees the key. The key ends a
    // pointer gesture, so the row pressed does not gain a focus ring from it.
    const pressed = document.activeElement?.hasAttribute(POINTER_FOCUS)
      ? document.activeElement
      : null;
    sd.keyHandler = (ev) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      pressed?.setAttribute(POINTER_FOCUS, "");
      cancelSidebarDrag();
    };
    document.addEventListener("keydown", sd.keyHandler, true);

    // Each frame: scroll if the pointer is in an edge band, then read what is
    // under it again, which a scroll or an opening folder may have changed
    // without the pointer moving.
    let last = performance.now();
    let carry = 0;
    const tick = (now: number) => {
      if (!sd.active) return;
      const dt = Math.min(now - last, 50) / 1000;
      last = now;
      // Held and not yet carried: near an edge, the list must not run off
      // under a finger that may only want the row's menu.
      if (sd.still) {
        sd.frame = requestAnimationFrame(tick);
        return;
      }
      const rect = scrollEl.getBoundingClientRect();
      // The sidebar's location row sticks to its scroller's top: the rows
      // begin under it. The phone's scrolls away, and the bar that stands in
      // for it is over the list, when it shows.
      const head = sd.finger
        ? scrollEl.parentElement?.querySelector('[data-drop-root="bar"]')
        : scrollEl.querySelector("[data-drop-root]");
      const top = head ? Math.max(rect.top, head.getBoundingClientRect().bottom) : rect.top;
      // A finger that overshoots the top goes on scrolling, unless the bar is
      // there to be aimed at.
      const y = sd.finger && top === rect.top ? Math.max(sd.y, top) : sd.y;
      const speed =
        (!sd.reordering || sd.finger) && sd.x >= rect.left && sd.x <= rect.right
          ? edgeScrollSpeed(y, top, rect.bottom)
          : 0;
      // Whole pixels only, the rest carried: a slow scroll must not stall on
      // a fraction that rounds to nothing every frame.
      carry = speed ? carry + speed * dt : 0;
      const step = Math.trunc(carry);
      if (step) {
        scrollEl.scrollTop += step;
        carry -= step;
      }
      updateDropTarget();
      sd.frame = requestAnimationFrame(tick);
    };
    sd.frame = requestAnimationFrame(tick);
  };

  /** Whether the pointer, over `at`, is in the list's empty space under its last row. */
  const underRows = (at: Element | null) => {
    const sd = sidebarDrag.current;
    // On the phone a pin has no such place: the name it would light may have
    // scrolled away (and the bar is not for pins), and nothing moves unshown.
    if (sd.finger && sd.type === "pin") return false;
    if (!at || !sd.scrollEl?.contains(at) || at.closest(ROWS)) return false;
    const rows = sd.scrollEl.querySelectorAll(ROWS);
    const last = rows[rows.length - 1];
    return !!last && sd.y > last.getBoundingClientRect().bottom;
  };

  /** What a release at the pointer would move into, or null. */
  const targetAtPointer = (): DropTarget | null => {
    const sd = sidebarDrag.current;
    if (!sd.scrollEl || !sd.id) return null;
    // The sidebar's drop zone holds the location row above the list's
    // scroller as well as the list; a popup's own scroller is its whole zone.
    const zone = sd.scrollEl.closest("[data-drop-zone]") || sd.scrollEl;
    const under = (y: number) => document.elementFromPoint?.(sd.x, y) ?? null;
    const at = under(sd.y);
    // The gap under a row is that row's: a pointer crossing from one folder
    // to the next must not pass through "nowhere" on the way.
    const row = at?.closest(ROWS) ? at : under(sd.y - TREE_ROW_GAP);
    const over = row?.closest<HTMLElement>(TARGETS);
    // A pin let go just past the last pin must not move its note to the root:
    // the location's row, right under Pinned, takes no pin. A folder does,
    // and so does the empty space under the tree.
    if (sd.type === "pin" && over?.matches("[data-drop-root]")) return null;
    const el =
      over ??
      // The space under the last row is the folder shown, and lights its row.
      (underRows(row)
        ? zone.querySelector<HTMLElement>("[data-drop-root], [data-drop-scope]")
        : null);
    if (!el || !zone.contains(el)) return null;
    const folder = el.dataset.folderPath ?? el.dataset.dropScope ?? "";
    const dest = folder || null;
    // Never a folder into itself or its own subtree, and not where it all is already.
    if (sd.folders.some((path) => withinFolder(folder, path))) return null;
    const notes = noteDataRef.current ?? {};
    if (
      sd.folders.every((path) => parentFolder(path) === dest) &&
      sd.notes.every((id) => (notes[id]?.folder || null) === dest)
    )
      return null;
    return { folder: dest, el };
  };

  /**
   * One note carried over Pinned would be pinned where the line shows,
   * and then nothing is lit: a drag has one outcome. Closed, Pinned opens
   * after the folders' own beat and takes no drop until it has.
   */
  const updatePinDrop = () => {
    const sd = sidebarDrag.current;
    const pin =
      sd.type === "note" &&
      sd.id &&
      sd.notes.length === 1 &&
      sd.folders.length === 0 &&
      sd.scrollEl === sidebarScrollRef.current
        ? pinDropAt(sd.x, sd.y, sd.id)
        : null;
    const closed = !!pin && pin.lineY === null;
    const wasClosed = !!sd.pinDrop && sd.pinDrop.lineY === null;
    sd.pinDrop = pin;
    showPinLine(pin);
    if (closed === wasClosed) return;
    if (sd.pinTimer) clearTimeout(sd.pinTimer);
    sd.pinTimer = closed
      ? setTimeout(() => {
          sd.pinTimer = null;
          if (!sd.active || sd.pinDrop?.lineY !== null) return;
          sd.pinSprung = true;
          setPinnedCollapsed(false);
        }, SPRING_OPEN_MS)
      : null;
  };

  /** Pinned goes back to closed if the drag opened it and did not pin. */
  const closePinned = () => {
    const sd = sidebarDrag.current;
    if (sd.pinSprung) setPinnedCollapsed(true);
    sd.pinSprung = false;
  };

  const updateDropTarget = () => {
    const sd = sidebarDrag.current;
    if (!sd.active) return;
    // A pin among the pins lights nothing, its own row showing the
    // place; carried out of Pinned it is its note, and a folder takes it.
    const scrolled = sd.scrollEl
      ? (sd.scrollEl.scrollTop - sd.scrollStart) * cssZoom(sd.scrollEl)
      : 0;
    sd.reordering = sd.type === "pin" && updatePinReorder(sd.x, sd.y, scrolled);
    if (sd.type !== "pin") updatePinDrop();
    const target = sd.reordering || sd.pinDrop ? null : targetAtPointer();
    if (target?.el === sd.dropTarget?.el) return;
    sd.dropTarget?.el.removeAttribute("data-drop-target");
    if (sd.springTimer) clearTimeout(sd.springTimer);
    sd.springTimer = null;
    sd.dropTarget = target;
    if (!target) return;
    target.el.setAttribute("data-drop-target", "");
    // A rest on a closed folder opens it, so a drop can go deeper. In the
    // sidebar only: the popup shows one folder's contents and keeps its own
    // expansion.
    const { folder, el } = target;
    if (
      folder &&
      setFolderOpen &&
      sd.scrollEl === sidebarScrollRef.current &&
      el.getAttribute("aria-expanded") === "false"
    ) {
      sd.springTimer = setTimeout(() => {
        sd.springTimer = null;
        if (!sd.active || sd.dropTarget?.el !== el) return;
        sd.sprung.push(folder);
        setFolderOpen(folder, true);
      }, SPRING_OPEN_MS);
    }
  };

  /** Closes the folders the drag opened, but those `keep` lies in. */
  const closeSprung = (keep: string | null) => {
    const sd = sidebarDrag.current;
    for (const path of sd.sprung) {
      if (keep && withinFolder(keep, path)) continue;
      setFolderOpen?.(path, false);
    }
    sd.sprung = [];
  };

  const finalizeSidebarDrag = () => {
    const sd = sidebarDrag.current;
    if (!sd.active || !sd.id) return;
    // Where the pointer is now, not where it last moved: the list may have
    // scrolled since.
    updateDropTarget();
    const target = sd.dropTarget;
    // The pointerup that ends a drag is followed by a click on whatever is
    // under the pointer — very often the row we lifted from. Swallow it. (A finger's
    // touchend is refused instead, so no click follows.)
    if (!sd.finger) suppressNextClick();

    const pin = sd.pinDrop;
    // A pin released in a new place is reordered there, the rows redrawn in
    // the task that puts them back, so none is seen to jump.
    const placed = sd.type === "pin" ? endPinReorder(true) : null;
    if (placed) flushSync(() => placePin(placed.id, placed.beforeId));
    if (!placed && !target && !(pin && pin.lineY !== null)) {
      sendHome();
      return;
    }

    // The label fades where it is: the thing is seen to have gone in.
    const label = sd.label;
    sd.label = null;
    if (label) {
      label.classList.add("is-dropped");
      setTimeout(() => label.remove(), prefersReducedMotion() ? 0 : MOTION_EXIT_MS);
    }
    const settle = (el: Element | null | undefined) => {
      el?.setAttribute("data-drop-settle", "");
      setTimeout(() => el?.removeAttribute("data-drop-settle"), DROP_SETTLE_MS);
    };

    if (!target) {
      // Pinned where the line was (an existing pin moves there), the
      // rows settling into the new order. The note's file is not touched.
      if (pin && !placed) {
        const { section, beforeId } = pin;
        const before = pinTops(section);
        const id = sd.id;
        if (id) flushSync(() => placePin(id, beforeId));
        settlePins(section, before);
      }
      closeSprung(null);
      cleanupSidebarDrag();
      return;
    }

    // The destination keeps its fill for a beat and lets it go (CSS).
    const { el, folder } = target;
    el.removeAttribute("data-drop-target");
    settle(el);
    closePinned();
    // A folder opened on the way stays open only if the drop went into it.
    closeSprung(folder);

    // A drop in the sidebar lands where the eye already is; one made in the
    // popup asks the sidebar (if it is showing) to reveal the destination.
    const reveal = sd.scrollEl !== sidebarScrollRef.current;
    moveItems({ notes: sd.notes, folders: sd.folders }, folder, { reveal });
    cleanupSidebarDrag();
  };

  /** No destination: the label returns to the row it came from, the folders
   *  the drag opened close, and nothing has moved. */
  const sendHome = () => {
    const sd = sidebarDrag.current;
    const label = sd.label;
    const origin = sd.originEl;
    const origins = sd.origins;
    const inset = sd.inset;
    sd.label = null;
    sd.origins = [];
    closeSprung(null);
    closePinned();
    cleanupSidebarDrag();
    const land = () => {
      label?.remove();
      // Still dimmed until the label is back; a row a new drag has already
      // lifted keeps its dim.
      for (const row of origins) {
        if (!sidebarDrag.current.origins.includes(row)) row.removeAttribute("data-drag-origin");
      }
    };
    if (!label || !origin?.isConnected || prefersReducedMotion()) {
      land();
      return;
    }
    const rect = origin.getBoundingClientRect();
    label.classList.add("is-home");
    placeLabel(label, rect.left + inset, rect.top);
    setTimeout(land, currentSettleMs());
  };

  const cleanupSidebarDrag = () => {
    const sd = sidebarDrag.current;
    sd.label?.remove();
    sd.label = null;
    cancelAnimationFrame(sd.frame);
    if (sd.springTimer) clearTimeout(sd.springTimer);
    sd.springTimer = null;
    sd.dropTarget?.el.removeAttribute("data-drop-target");
    sd.dropTarget = null;
    if (sd.pinTimer) clearTimeout(sd.pinTimer);
    sd.pinTimer = null;
    sd.pinDrop = null;
    sd.pinSprung = false;
    sd.reordering = false;
    sd.finger = false;
    sd.still = false;
    sd.inset = 0;
    document.body.removeAttribute(FROM_FOLDER);
    showPinLine(null);
    endPinReorder(false);
    for (const row of sd.origins) row.removeAttribute("data-drag-origin");
    sd.origins = [];
    sd.originEl = null;
    if (sd.treeEl) sd.treeEl.style.touchAction = "";
    sd.treeEl = null;
    document.body.classList.remove("block-dragging", "row-dragging");
    if (sd.keyHandler) document.removeEventListener("keydown", sd.keyHandler, true);
    sd.keyHandler = null;
    sd.scrollEl = null;
    sd.active = false;
    sd.type = null;
    sd.id = null;
    sd.notes = [];
    sd.folders = [];
    sd.sprung = [];
    sd.holdTimer = null;
    if (sd.moveHandler) window.removeEventListener("pointermove", sd.moveHandler);
    if (sd.upHandler) window.removeEventListener("pointerup", sd.upHandler);
    sd.moveHandler = null;
    sd.upHandler = null;
  };

  const cancelSidebarDrag = () => {
    const sd = sidebarDrag.current;
    if (sd.holdTimer) clearTimeout(sd.holdTimer);
    sd.holdTimer = null;
    if (sd.active) {
      if (!sd.finger) suppressNextClick();
      sendHome();
      return;
    }
    cleanupSidebarDrag();
  };

  /** What a row is to a drag, and where: the scroller is the row's own, or the sidebar's. */
  const takeRow = (rowEl: HTMLElement, x: number, y: number) => {
    const { noteId, pinnedId, folderPath } = rowEl.dataset;
    const sd = sidebarDrag.current;
    sd.scrollEl = rowEl.closest<HTMLElement>("[data-drag-scroller]") || sidebarScrollRef.current;
    sd.startX = sd.x = x;
    sd.startY = sd.y = y;
    const type: "note" | "pin" | "folder" = noteId ? "note" : pinnedId ? "pin" : "folder";
    return { type, id: noteId || pinnedId || folderPath || "" };
  };

  const follow = (x: number, y: number) => {
    const sd = sidebarDrag.current;
    sd.x = x;
    sd.y = y;
    if (sd.label) followPointer(sd.label);
    updateDropTarget();
  };

  /** The same drag, driven by the phone's hold on a row (phone/useRowHold.ts). */
  const rowTouch: RowTouch = {
    lift: (row, x, y) => {
      const sd = sidebarDrag.current;
      const { type, id } = takeRow(row, x, y);
      sd.finger = true;
      sd.still = true;
      activateSidebarDrag(type, id, row);
    },
    move: (x, y) => {
      const sd = sidebarDrag.current;
      // Escape (the phone's Back) may have ended it under the finger.
      if (!sd.active) return;
      if (sd.still) {
        sd.still = false;
        const notes = noteDataRef.current ?? {};
        const nested =
          sd.type !== "pin" &&
          (sd.folders.some((path) => parentFolder(path) !== null) ||
            sd.notes.some((id) => !!notes[id]?.folder));
        if (nested) document.body.setAttribute(FROM_FOLDER, "");
      }
      follow(x, y);
    },
    drop: () => finalizeSidebarDrag(),
    cancel: () => cancelSidebarDrag(),
    putDown: () => {
      if (!sidebarDrag.current.active) return false;
      cleanupSidebarDrag();
      return true;
    },
  };

  const handleSidebarPointerDown = (e: RowPress) => {
    // The phone's finger scrolls, taps or holds: `rowTouch`.
    if (isPhone) return;
    if (e.button !== 0) return;
    const pressed = e.target as HTMLElement;
    if (pressed.closest("input")) return;

    // A folder row is a button beside its children, so a press on a nested
    // note resolves to the note, never to the folder above it.
    const rowEl = pressed.closest<HTMLElement>(
      "[data-note-id], [data-folder-path], [data-pinned-id]",
    );
    if (!rowEl) return;

    // Prevent browser scroll takeover on touch devices
    if (e.pointerType === "touch") e.preventDefault?.();

    const sd = sidebarDrag.current;
    const { type, id } = takeRow(rowEl, e.clientX, e.clientY);

    const touch = e.pointerType === "touch";
    if (touch) {
      sd.holdTimer = setTimeout(() => {
        sd.holdTimer = null;
        activateSidebarDrag(type, id, rowEl);
      }, HOLD_MS);
    }
    let pending = !touch;

    const onMove = (ev: PointerEvent) => {
      const travelled = Math.hypot(ev.clientX - sd.startX, ev.clientY - sd.startY);
      if (pending) {
        // A mouse press becomes a drag once it has travelled.
        if (travelled <= DRAG_THRESHOLD) return;
        pending = false;
        activateSidebarDrag(type, id, rowEl);
        follow(ev.clientX, ev.clientY);
        return;
      }
      if (sd.holdTimer && !sd.active) {
        // Touch: moving before the hold completes is a scroll, not a drag.
        if (travelled > DRAG_THRESHOLD) {
          clearTimeout(sd.holdTimer);
          sd.holdTimer = null;
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
        }
        return;
      }
      if (sd.active) follow(ev.clientX, ev.clientY);
    };
    const onUp = () => {
      if (sd.holdTimer) clearTimeout(sd.holdTimer);
      sd.holdTimer = null;
      if (sd.active) finalizeSidebarDrag();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    sd.moveHandler = onMove;
    sd.upHandler = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Deps deliberately not exhaustive: cleanupSidebarDrag is stable (no deps), safe to omit
  useEffect(() => () => cleanupSidebarDrag(), []);

  return { sidebarDrag, handleSidebarPointerDown, cancelSidebarDrag, rowTouch };
}
