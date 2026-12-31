import { type RefObject, useLayoutEffect } from "react";
import { cssZoom } from "../utils/domHelpers";

/**
 * Tells `onHeight` how tall the bar at the foot of the phone's note is, in the
 * app's own pixels, and 0 once it goes: the toasts stand above it (`toastFoot`).
 */
export function useBarHeight(
  ref: RefObject<HTMLElement | null>,
  onHeight: ((height: number) => void) | undefined,
  shown = true,
) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!shown || !el || !onHeight) return;
    const measure = () => onHeight(el.getBoundingClientRect().height / cssZoom(el));
    measure();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      onHeight(0);
    };
  }, [ref, onHeight, shown]);
}
