import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Z } from "../constants/zIndex";
import { useExitGhost } from "../hooks/useExitGhost";
import { useTheme } from "../hooks/useTheme";
import { prefersReducedMotion } from "../tokens/motion";
import { cssZoom } from "../utils/domHelpers";
import { isMac } from "../utils/platform";
import { fromTouch } from "../utils/touch";

/**
 * The app's one tooltip: a chip naming a control, with its shortcut in a small
 * grey pill where one exists, in place of the browser's own `title` tooltip,
 * which arrives a second late, unstyled and without the shortcut. A control that shows the chip
 * carries no `title`.
 */

/** How long the pointer rests on a control before its chip shows. */
export const TOOLTIP_REST_MS = 400;
/**
 * After a chip has shown, a neighbour hovered within this window shows its own
 * at once, the way macOS toolbars behave: the rest is paid once per pass over
 * a group, not once per button.
 */
export const TOOLTIP_WARM_MS = 300;
/**
 * Air between the control and the chip (any more and the chip floats as its
 * own object rather than attached to the button it names), and between the chip and the window's edge.
 */
const GAP = 4;
const EDGE = 8;
/**
 * A touch chip's air above its control: clear of the fingertip on it (a chip
 * 4px up was under the finger), near enough to read as the control's. Its
 * tail spans most of it.
 */
const TOUCH_LIFT = 20;
/** The tail's square, turned to a point; kept this far in from the chip's rounded corners. */
const TAIL = 16;
const TAIL_INSET = 18;

let warmUntil = 0;

/**
 * The warm window, shared by every chip: the chrome row's (useTooltip) and the
 * selection toolbar's, which keeps its own rest timer. `coolTooltips` after a
 * chip that was showing hides (`coolTooltips(0)` ends the window);
 * `tooltipsWarm` to show the next one at once.
 */
export function coolTooltips(ms: number = TOOLTIP_WARM_MS): void {
  warmUntil = Date.now() + ms;
}
export function tooltipsWarm(): boolean {
  return Date.now() < warmUntil;
}

/** Whether the browser would draw a focus ring on `el`: keyboard focus, not a click's. */
function focusVisible(el: Element): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    // An engine without the selector (jsdom) cannot tell; treat focus as keyboard focus.
    return true;
  }
}

export interface ShortcutSpec {
  key: string;
  shift?: boolean;
  /** The key on Windows and Linux where it differs (Redo: ⇧⌘Z on a Mac, Ctrl+Y elsewhere). */
  win?: { key: string; shift?: boolean };
}

/** `⇧⌘S` on a Mac, `Ctrl+Shift+S` elsewhere: each platform's own modifier order. */
export function shortcutLabel(spec: ShortcutSpec, mac: boolean = isMac): string {
  if (mac) return `${spec.shift ? "⇧" : ""}⌘${spec.key}`;
  const { key, shift } = spec.win ?? spec;
  return `Ctrl+${shift ? "Shift+" : ""}${key}`;
}

interface TooltipProps {
  label: string;
  /**
   * Gestures, one to a line, in place of the label's one line (the block
   * grip): the gesture in the label's ink, what it does muted.
   */
  lines?: ReadonlyArray<readonly [gesture: string, does: string]>;
  /** A muted line under the label: why a greyed control does nothing here. */
  note?: string;
  /** Muted, smaller words under the label: what a control opens (Headings, H1–H6). */
  detail?: string;
  /** The label drawn as what the control makes (Heading 1 at its size, Bold in bold). */
  look?: CSSProperties;
  /** A mark before the label, as the editor draws it (a list's bullet, number or box). */
  lead?: ReactNode;
  shortcut?: string;
  /** The control the chip names; the chip is centred on it. */
  anchor: HTMLElement | null;
  /** Above for a control mid-page (the toolbar); below for one on the window's top row. */
  placement?: "above" | "below";
  /**
   * Named under a finger (the phone's key bar): larger, lifted clear of the
   * fingertip, with a tail pointing at the control, since the chip can sit
   * well above it and off its centre at the screen's edge.
   */
  touch?: boolean;
  testId?: string;
}

/**
 * The chip itself. Portalled to `body` and fixed, so it sits over the sidebar
 * and the note alike (drawn inside its control it was clipped at the sidebar's
 * edge and hidden under the editor). Measured once when it appears: centred on
 * the control, then moved in from the window's edge by the least it must. The
 * rects Chromium reports are already multiplied by the UI scale and a fixed
 * element inside the zoom is multiplied again on paint, so the placement is
 * divided by the zoom before it becomes a style (the menus do the same).
 */
export function Tooltip({
  label,
  lines,
  note,
  detail,
  look,
  lead,
  shortcut,
  anchor,
  placement = "above",
  touch = false,
  testId,
}: TooltipProps) {
  const { theme } = useTheme();
  const { BG, TEXT } = theme;
  const ref = useRef<HTMLSpanElement>(null);
  // `glide`: placed before, so a move to another control eases there (a touch chip's slide).
  const [pos, setPos] = useState<{
    left: number;
    top: number;
    tail: number;
    glide: boolean;
  } | null>(null);
  // A touch chip leaves as the menus do: gone at once, a copy fading behind it.
  useExitGhost(ref, touch);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the words change the chip's size; a slide changes them with the control
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const a = anchor.getBoundingClientRect();
    const c = el.getBoundingClientRect();
    const maxLeft = Math.max(EDGE, window.innerWidth - EDGE - c.width);
    const left = Math.min(maxLeft, Math.max(EDGE, a.left + a.width / 2 - c.width / 2));
    const gap = touch ? TOUCH_LIFT : GAP;
    const top = placement === "below" ? a.bottom + gap : a.top - gap - c.height;
    // The tail points at the control's centre, wherever the edge moved the chip.
    const tail = Math.min(c.width - TAIL_INSET, Math.max(TAIL_INSET, a.left + a.width / 2 - left));
    const zoom = cssZoom(document.documentElement);
    setPos((was) => ({
      left: left / zoom,
      top: top / zoom,
      tail: tail / zoom,
      glide: !!was && touch && !prefersReducedMotion(),
    }));
  }, [anchor, placement, touch, label, detail, note, shortcut]);
  if (typeof document === "undefined") return null;
  // Two lines under a finger sit centred over the tail; a hover chip's start at its left.
  const centred = touch ? ({ alignItems: "center", textAlign: "center" } as const) : {};
  return createPortal(
    <span
      ref={ref}
      // A touch chip lifts in, as the selection toolbar does; a hover chip fades.
      className={touch ? "motion-rise" : "motion-fade"}
      role="tooltip"
      aria-hidden="true"
      data-testid={testId}
      data-placement={placement}
      style={{
        position: "fixed",
        left: pos?.left ?? 0,
        top: pos?.top ?? 0,
        visibility: pos ? "visible" : "hidden",
        transition: pos?.glide
          ? "left var(--motion-fast) var(--ease-enter), top var(--motion-fast) var(--ease-enter)"
          : undefined,
        display: "flex",
        alignItems: "center",
        gap: touch ? 10 : 8,
        padding: touch
          ? shortcut
            ? "9px 10px 9px 14px"
            : "9px 14px"
          : shortcut
            ? "5px 6px 5px 10px"
            : "5px 10px",
        borderRadius: touch ? 12 : 8,
        background: BG.elevated,
        // A hairline and no shadow: a shadow says "a surface you can act on",
        // which the menus are and a label is not. The border draws the edge on
        // both grounds.
        border: `1px solid ${BG.divider}`,
        color: TEXT.primary,
        // A control's label, read at a glance: 13px/500 in the primary ink.
        // The shortcut is a step smaller on a grey pill (the content-hover
        // grey, secondary ink), so it reads as a key and never as prose.
        fontSize: touch ? 16 : 13,
        fontWeight: 500,
        lineHeight: touch ? "22px" : "18px",
        whiteSpace: "nowrap",
        pointerEvents: "none",
        zIndex: Z.TOOLTIP,
      }}
    >
      {lines ? (
        <span aria-label={label} style={{ display: "flex", flexDirection: "column" }}>
          {lines.map(([gesture, does]) => (
            <span key={gesture}>
              {gesture} <span style={{ color: TEXT.muted, fontWeight: 400 }}>{does}</span>
            </span>
          ))}
        </span>
      ) : note ? (
        <span style={{ display: "flex", flexDirection: "column", ...centred }}>
          {label}
          <span style={{ color: TEXT.muted, fontWeight: 400 }}>{note}</span>
        </span>
      ) : (
        <span style={{ display: "flex", flexDirection: "column", ...centred }}>
          {look || lead ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, ...look }}>
              {lead}
              {label}
            </span>
          ) : (
            label
          )}
          {detail && (
            <span
              style={{
                color: TEXT.muted,
                fontWeight: 400,
                fontSize: touch ? 14 : 12,
                lineHeight: touch ? "20px" : "16px",
              }}
            >
              {detail}
            </span>
          )}
        </span>
      )}
      {shortcut && (
        <span
          style={{
            fontSize: touch ? 15 : 11,
            fontWeight: 500,
            lineHeight: touch ? "20px" : "14px",
            padding: touch ? "1px 7px" : "1px 5px",
            borderRadius: touch ? 6 : 5,
            background: BG.surface,
            color: TEXT.secondary,
          }}
        >
          {shortcut}
        </span>
      )}
      {touch && pos && placement === "above" && (
        <span
          aria-hidden
          style={{
            position: "absolute",
            left: pos.tail - TAIL / 2,
            transition: pos.glide ? "left var(--motion-fast) var(--ease-enter)" : undefined,
            bottom: -TAIL / 2,
            width: TAIL,
            height: TAIL,
            rotate: "45deg",
            // Only the point below the edge: the half inside would cover the label.
            clipPath: "polygon(100% 0, 100% 100%, 0 100%)",
            background: BG.elevated,
            // The hairline continues round the point; its inner sides stay open.
            borderRight: `1px solid ${BG.divider}`,
            borderBottom: `1px solid ${BG.divider}`,
          }}
        />
      )}
    </span>,
    document.body,
  );
}

export interface TooltipHandlers {
  onMouseEnter: (e?: { nativeEvent?: Event }) => void;
  onMouseLeave: () => void;
  onMouseDown: () => void;
  onMouseUp: () => void;
  onFocus: (e: { currentTarget: Element }) => void;
  onBlur: () => void;
  onKeyDown: (e: { key: string }) => void;
}

/**
 * When a control's chip shows. Hover: after TOOLTIP_REST_MS at rest, or at
 * once while a neighbour's chip has just hidden (warm). Keyboard focus: at
 * once, since the user is on the control on purpose. Focus that a press gave,
 * and focus a closing menu or dialog hands back to the button that opened it,
 * is not keyboard focus and shows nothing: the browser's own `:focus-visible`
 * is the judge (false when the last interaction was a pointer). A press, Enter, Space or Escape hides it, and it
 * stays hidden until the pointer leaves and returns or the control is focused
 * again, so a toggle never flashes its old name after it has acted.
 */
export function useTooltip(): { shown: boolean; handlers: TooltipHandlers } {
  const [shown, setShown] = useState(false);
  const shownRef = useRef(false);
  shownRef.current = shown;
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerDown = useRef(false);
  const cancel = () => {
    if (pending.current) clearTimeout(pending.current);
    pending.current = null;
  };
  const hide = () => {
    cancel();
    setShown(false);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: unmount only clears the pending timer
  useEffect(() => cancel, []);
  const handlers: TooltipHandlers = {
    onMouseEnter: (e) => {
      // A tap is not a rest on the control: the phone explains on a hold.
      if (e && fromTouch(e)) return;
      cancel();
      if (tooltipsWarm()) {
        setShown(true);
        return;
      }
      pending.current = setTimeout(() => {
        pending.current = null;
        setShown(true);
      }, TOOLTIP_REST_MS);
    },
    onMouseLeave: () => {
      if (shownRef.current) coolTooltips();
      pointerDown.current = false;
      hide();
    },
    onMouseDown: () => {
      pointerDown.current = true;
      hide();
    },
    onMouseUp: () => {
      pointerDown.current = false;
    },
    onFocus: (e) => {
      if (pointerDown.current || !focusVisible(e.currentTarget)) return;
      cancel();
      setShown(true);
    },
    onBlur: hide,
    onKeyDown: (e) => {
      if (e.key === "Enter" || e.key === " " || e.key === "Escape") hide();
    },
  };
  return { shown, handlers };
}
