import { useEffect, useRef, useState } from "react";
import { useExitGhost } from "../hooks/useExitGhost";
import { type ToastKind, toastPersists } from "../hooks/useToast";
import { CloseIcon, ToastIcon } from "./Icons";
import type { Theme } from "../hooks/useTheme";
import { isPhone } from "../utils/platform";
import { fromTouch } from "../utils/touch";

interface ToastProps {
  message: string;
  kind?: ToastKind;
  icon?: string;
  onDismiss: () => void;
  theme: Theme;
  /** Its words name something the user can name (a save point): click them to type one. */
  nameable?: boolean;
  editing?: boolean;
  onStartEditing?: () => void;
  onEndEditing?: (name: string | null) => void;
  /** Pointed at: a receipt waits rather than fading under the pointer. */
  onHold?: (held: boolean) => void;
  /** One thing it offers to do about what it reports (Undo), then it goes. */
  action?: { label: string; run: () => void };
}

/** The mark a kind carries when the message does not ask for its own. */
const KIND_GLYPH: Record<ToastKind, string> = {
  done: "check",
  notice: "info",
  warning: "warning",
  error: "error",
};

/**
 * What colour the mark is. The message itself is always the ordinary ink: the
 * meaning lives in one 16px glyph, never a coloured slab (accent is never a
 * desktop surface).
 */
function markColour(kind: ToastKind, theme: Theme): string {
  if (kind === "error") return theme.SEMANTIC.error;
  if (kind === "warning") return theme.SEMANTIC.warning;
  if (kind === "notice") return theme.ACCENT.text;
  return theme.TEXT.muted;
}

/**
 * One notification: the menus' own surface, a mark, a line of prose.
 *
 * A receipt (`done`) fades by itself and a click anywhere on it takes it away
 * early. Everything else stays until it is dismissed, so its own × is the way
 * out and the message can be selected and copied rather than being a click
 * target the user may not have finished reading.
 */
export default function Toast({
  message,
  kind = "error",
  icon,
  onDismiss,
  theme,
  nameable = false,
  editing = false,
  onStartEditing,
  onEndEditing,
  onHold,
  action,
}: ToastProps) {
  const persists = toastPersists(kind);
  const [hovered, setHovered] = useState(false);
  const [wordsHovered, setWordsHovered] = useState(false);
  const [draft, setDraft] = useState("");
  // Where the writing was when the name field took the keys, to put it back
  // exactly there (focused without scrolling the note) when the field closes.
  const returnTo = useRef<{ el: HTMLElement | null; range: Range | null } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useExitGhost(rootRef);

  useEffect(() => {
    if (!editing) return;
    const sel = window.getSelection();
    returnTo.current = {
      el: document.activeElement as HTMLElement | null,
      range: sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null,
    };
    setDraft("");
    field.current?.focus({ preventScroll: true });
  }, [editing]);

  const endEditing = (name: string | null) => {
    // Enter moves focus back to the note, and that blur must not end it twice.
    const back = returnTo.current;
    if (!back) return;
    returnTo.current = null;
    onEndEditing?.(name);
    if (back?.el && document.contains(back.el)) {
      back.el.focus({ preventScroll: true });
      if (back.range) {
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(back.range);
      }
    }
  };

  return (
    <div
      onMouseEnter={(e) => {
        if (fromTouch(e)) return;
        onHold?.(true);
      }}
      onMouseLeave={() => {
        if (!editing) onHold?.(false);
      }}
      // A receipt is news; anything waiting to be dismissed is worth
      // interrupting a screen reader for, and nothing else is.
      ref={rootRef}
      className="motion-rise"
      role={persists ? "alert" : "status"}
      aria-live={persists ? "assertive" : "polite"}
      data-toast-kind={kind}
      onClick={persists || nameable || action ? undefined : onDismiss}
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        background: theme.BG.elevated,
        border: `1px solid ${theme.BG.divider}`,
        borderRadius: 12,
        padding: persists ? "10px 8px 10px 12px" : "10px 14px 10px 12px",
        color: theme.TEXT.primary,
        fontSize: 13,
        lineHeight: 1.45,
        maxWidth: "min(360px, 100%)",
        // In the phone's band, which ends below the top row, it gives way and its words scroll.
        minHeight: isPhone ? 0 : undefined,
        boxSizing: "border-box",
        // The stack's band lets the pointer through; the toast itself takes it.
        pointerEvents: "auto",
        // The menus' own shadow, not the tooltip chip's none: a chip labels the
        // control it points at, while this floats free over the sheet — and in
        // Light the elevated ground *is* the sheet's white, so without it the
        // receipt would be a hairline outline on white.
        boxShadow: theme.modalShadow,
        cursor: persists || nameable || action ? "default" : "pointer",
      }}
    >
      <span
        aria-hidden="true"
        className="motion-glyph"
        style={{
          display: "flex",
          alignItems: "center",
          // The mark sits on the first line's centre, whatever the message wraps to.
          height: `calc(13px * 1.45)`,
          flexShrink: 0,
          color: markColour(kind, theme),
        }}
      >
        <ToastIcon name={icon || KIND_GLYPH[kind]} />
      </span>
      {/* The offer drops under the words where there is no room beside them,
          so the × is always on the screen. */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-start",
          columnGap: 14,
          minWidth: 0,
          ...(isPhone && { alignSelf: "stretch", overflowY: "auto" }),
        }}
      >
        {editing ? (
          <input
            ref={field}
            value={draft}
            placeholder="Name this save point"
            aria-label="Save point name"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                endEditing(draft.trim() || null);
              } else if (e.key === "Escape") {
                e.preventDefault();
                endEditing(null);
              }
            }}
            onBlur={() => endEditing(draft.trim() || null)}
            style={{
              border: "none",
              outline: "none",
              background: "transparent",
              font: "inherit",
              color: theme.TEXT.primary,
              width: 200,
              padding: 0,
            }}
          />
        ) : nameable ? (
          <button
            type="button"
            aria-label={`${message}. Name this save point`}
            onClick={onStartEditing}
            onMouseEnter={(e) => {
              if (fromTouch(e)) return;
              setWordsHovered(true);
            }}
            onMouseLeave={() => setWordsHovered(false)}
            style={{
              border: "none",
              font: "inherit",
              color: "inherit",
              textAlign: "left",
              cursor: "text",
              padding: "0 4px",
              margin: "0 -4px",
              borderRadius: 4,
              background: wordsHovered ? theme.BG.surface : "transparent",
            }}
          >
            {message}
          </button>
        ) : (
          <span style={{ flex: "1 1 9em", maxWidth: "max-content", overflowWrap: "anywhere" }}>
            {message}
          </span>
        )}
        {action && (
          <button
            type="button"
            className="press"
            onClick={() => {
              action.run();
              onDismiss();
            }}
            style={{
              border: "none",
              background: "transparent",
              font: "inherit",
              fontWeight: 600,
              color: theme.ACCENT.text,
              cursor: "pointer",
              padding: "0 4px",
              margin: "0 -4px",
              borderRadius: 4,
              flexShrink: 0,
            }}
          >
            {action.label}
          </button>
        )}
      </div>
      {persists && (
        <button
          type="button"
          className="press"
          aria-label="Dismiss"
          onClick={onDismiss}
          onMouseEnter={(e) => {
            if (fromTouch(e)) return;
            setHovered(true);
          }}
          onMouseLeave={() => setHovered(false)}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            width: 22,
            height: 22,
            marginTop: -1,
            padding: 0,
            border: "none",
            borderRadius: 6,
            background: hovered ? theme.BG.surface : "transparent",
            color: hovered ? theme.TEXT.primary : theme.TEXT.muted,
            cursor: "pointer",
            transition: "background var(--motion-fast), color var(--motion-fast)",
          }}
        >
          <CloseIcon size={14} />
        </button>
      )}
    </div>
  );
}
