import { type RefObject, useEffect, useRef } from "react";
import { drifted, HOLD_MS } from "../utils/holdGesture";

/** The sidebar drag, as a finger drives it (`useSidebarDrag`'s `rowTouch`). */
export interface RowTouch {
  /** The finger held still on `row`: it lifts, and goes nowhere yet. */
  lift: (row: HTMLElement, x: number, y: number) => void;
  /** The finger has moved: the row follows it. */
  move: (x: number, y: number) => void;
  drop: () => void;
  /** The touch was taken away: the row goes home and nothing moves. */
  cancel: () => void;
  /** Let go where it was held: put back unseen. False if the drag had already ended. */
  putDown: () => boolean;
}

/** The rows a finger can carry; a file's hold and a recent card's stay the system's. */
const ROWS = "[data-note-id], [data-folder-path], [data-pinned-id]";

interface Touch {
  /** The finger's `identifier`: only its moves and its lift are the hold's. */
  finger: number;
  x: number;
  y: number;
  row: HTMLElement;
  timer: ReturnType<typeof setTimeout>;
  claimed: boolean;
  /** The held finger has left where it landed: a drag for the rest of the touch. */
  moved: boolean;
  release: () => void;
}

const ownFinger = (list: TouchList, finger: number) =>
  Array.from(list).find((t) => t.identifier === finger);

/**
 * Home's hold, the note's own grammar (`useHoldToGrab`) for a row of the
 * list: a tap and a scroll stay the browser's; a finger kept still lifts the
 * row, felt once; moved, it drags it, and let go where it was, it opens the
 * row's menu. The menu is the row's own `contextmenu`, which a long press
 * without a finger here (TalkBack, a mouse) still sends by itself.
 */
export function useRowHold(
  scrollRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  handlers: RowTouch | undefined,
) {
  const on = useRef(handlers);
  on.current = handlers;

  useEffect(() => {
    const list = scrollRef.current;
    if (!enabled || !list) return;
    let touch: Touch | null = null;

    const forget = () => {
      if (!touch) return;
      clearTimeout(touch.timer);
      touch.release();
      touch = null;
    };
    /** The touch ends without its finger: a waiting hold never fires, a lifted row goes home. */
    const abort = () => {
      const claimed = touch?.claimed;
      forget();
      if (claimed) on.current?.cancel();
    };
    const claim = () => {
      if (!touch || touch.claimed) return;
      clearTimeout(touch.timer);
      touch.claimed = true;
      window.boojyPhoneAPI?.holdFelt();
      on.current?.lift(touch.row, touch.x, touch.y);
    };

    const onMove = (e: TouchEvent) => {
      const finger = touch && ownFinger(e.touches, touch.finger);
      if (!touch || !finger) return;
      const at = { x: finger.clientX, y: finger.clientY };
      if (!touch.claimed) {
        // Moved before the hold: a scroll, for good.
        if (drifted(touch, at)) forget();
        return;
      }
      if (e.cancelable) e.preventDefault();
      if (!touch.moved && !drifted(touch, at)) return;
      touch.moved = true;
      on.current?.move(at.x, at.y);
    };

    const onEnd = (e: TouchEvent) => {
      if (!touch || !ownFinger(e.changedTouches, touch.finger)) return;
      if (e.type === "touchcancel") return abort();
      const { claimed, moved, row, x, y } = touch;
      forget();
      if (!claimed) return;
      // A hold's release is no tap: the row under it must not open.
      if (e.cancelable) e.preventDefault();
      if (moved) on.current?.drop();
      else if (on.current?.putDown() && row.isConnected)
        row.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
          }),
        );
    };

    const onStart = (e: TouchEvent) => {
      // A hold with one finger on the glass, newly landed, lost its lift: it
      // ends here. A second finger beside a held one is ignored.
      if (touch?.claimed) {
        if (e.touches.length !== 1) return;
        abort();
      }
      forget();
      const target = e.target;
      if (e.touches.length !== 1 || !(target instanceof Element)) return;
      const row = list.contains(target) ? target.closest<HTMLElement>(ROWS) : null;
      // A rename's field selects its text on a hold.
      if (!row || target.closest("input")) return;
      const { clientX: x, clientY: y, identifier: finger } = e.touches[0];
      // Heard on the element touched, where the rest of the touch is sent even
      // if a sync redraws the list and takes that element away.
      const end = onEnd as EventListener;
      const move = onMove as EventListener;
      target.addEventListener("touchmove", move, { passive: false });
      target.addEventListener("touchend", end, { passive: false });
      target.addEventListener("touchcancel", end);
      touch = {
        finger,
        x,
        y,
        row,
        timer: setTimeout(claim, HOLD_MS),
        claimed: false,
        moved: false,
        release: () => {
          target.removeEventListener("touchmove", move);
          target.removeEventListener("touchend", end);
          target.removeEventListener("touchcancel", end);
        },
      };
    };

    // The system's long press may come before the timer or after it: refused
    // either way (left alone, it would take the touch away), and it is the hold.
    const onContextMenu = (e: Event) => {
      if (!touch) return;
      e.preventDefault();
      e.stopPropagation();
      claim();
    };
    // Chromium decides as a finger lands whether the page may refuse its
    // scroll, from the listeners already there: this one says it may.
    const mayRefuse = () => {};
    const onHidden = () => {
      if (document.hidden) abort();
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    list.addEventListener("touchmove", mayRefuse, { passive: false });
    list.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("blur", abort);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      abort();
      document.removeEventListener("touchstart", onStart);
      list.removeEventListener("touchmove", mayRefuse);
      list.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("blur", abort);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [scrollRef, enabled]);
}
