import { useEffect, useRef, useState } from "react";
import { useTheme } from "../hooks/useTheme";
import { useExitGhost } from "../hooks/useExitGhost";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { TOUCH } from "../constants/layout";
import { Z } from "../constants/zIndex";
import { isPhone } from "../utils/platform";

/**
 * Themed confirmation dialog for destructive/irreversible actions.
 * Driven by the Overlay context's `confirmState` + `resolveConfirm`.
 * Resolves the pending requestConfirm() promise with true (confirm) or false (cancel).
 *
 * confirm shape: { title, message, confirmLabel?, cancelLabel?, danger?, confirmIcon? }
 * `confirmIcon` is a glyph drawn before the confirm label (Change notes folder
 * carries the open folder its next step shows).
 * `field` ({ label }) asks for a name: Enter in it confirms, a blank one
 * cannot, and the promise resolves with the name typed instead of true.
 *
 * Enter activates the focused button, natively: a destructive dialog opens
 * with Cancel focused, so Enter cancels until the user Tabs to the other
 * button; a plain one opens on Confirm. A window listener confirming on any
 * Enter would make the safer default no protection. The dialog takes only
 * Escape.
 * Focus is placed once per dialog and Tab stays inside it.
 */
export default function ConfirmDialog({ confirm, onConfirm, onCancel, onAlt }) {
  const { theme } = useTheme();
  const dialogRef = useRef(null);
  const scrimRef = useRef(null);
  useExitGhost(scrimRef, !!confirm);
  const cancelRef = useRef(null);
  const confirmRef = useRef(null);
  const danger = confirm?.danger;
  const field = confirm?.field;
  const [name, setName] = useState("");
  const blank = !!field && !name.trim();
  // The callbacks are fresh arrows every render; read through a ref so the
  // effect below runs once per dialog rather than refocusing the default
  // button on every app re-render (a toast expiring undid a Tab).
  const handlers = useRef({ onConfirm, onCancel });
  handlers.current = { onConfirm, onCancel };

  useFocusTrap(dialogRef, !!confirm);

  useEffect(() => {
    if (!confirm) return;
    setName("");
    // For destructive actions, focus Cancel by default (safer); otherwise focus Confirm.
    // A name asked for takes the focus itself (autoFocus).
    if (!confirm.field) (danger ? cancelRef.current : confirmRef.current)?.focus();

    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handlers.current.onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [confirm, danger]);

  if (!confirm) return null;

  const accept = () => {
    if (!blank) onConfirm(field ? name.trim() : true);
  };

  // One button for every choice, the app's bordered one; the confirm is told
  // by its weight, and a destructive one by its red ink.
  const button = {
    height: 34,
    padding: "0 20px",
    borderRadius: 8,
    border: `1px solid ${theme.button.border}`,
    background: theme.button.bg,
    color: theme.TEXT.primary,
    fontSize: 13,
    fontWeight: 500,
    fontFamily: "inherit",
    cursor: "pointer",
    // A finger's size, and it grows with its words on a narrow or enlarged screen.
    ...(isPhone && { height: "auto", minHeight: TOUCH, padding: "6px 16px" }),
  };

  return (
    <div
      ref={scrimRef}
      className="motion-fade"
      role="presentation"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.5)",
        backdropFilter: "blur(4px)",
        WebkitBackdropFilter: "blur(4px)",
        zIndex: Z.CONFIRM,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      onClick={onCancel}
    >
      <div
        ref={dialogRef}
        className="motion-pop motion-from-center"
        role={field ? "dialog" : "alertdialog"}
        aria-modal="true"
        aria-label={confirm.title || "Confirm"}
        onClick={(e) => e.stopPropagation()}
        style={{
          background: theme.modalBg,
          borderRadius: 14,
          padding: "28px 32px",
          boxShadow: theme.modalShadow,
          maxWidth: 400,
          width: "90%",
          textAlign: "center",
        }}
      >
        <h3
          style={{
            margin: "0 0 10px",
            fontSize: 17,
            fontWeight: 600,
            color: theme.TEXT.primary,
          }}
        >
          {confirm.title || "Are you sure?"}
        </h3>
        {confirm.message && (
          <p
            style={{
              margin: "0 0 22px",
              fontSize: 14,
              color: theme.TEXT.secondary,
              lineHeight: 1.5,
            }}
          >
            {confirm.message}
          </p>
        )}
        {field && (
          <input
            // biome-ignore lint/a11y/noAutofocus: the dialog exists to ask for this name
            autoFocus
            aria-label={field.label}
            placeholder={field.label}
            value={name}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              accept();
            }}
            style={{
              width: "100%",
              height: 34,
              boxSizing: "border-box",
              margin: "6px 0 22px",
              padding: "0 10px",
              borderRadius: 8,
              border: `1px solid ${theme.button.border}`,
              background: theme.BG.editor,
              color: theme.TEXT.primary,
              fontSize: 14,
              fontFamily: "inherit",
            }}
          />
        )}
        <div
          style={{
            display: "flex",
            flexWrap: isPhone ? "wrap" : undefined,
            gap: 10,
            justifyContent: "center",
          }}
        >
          <button ref={cancelRef} onClick={onCancel} className="settings-button" style={button}>
            {confirm.cancelLabel || "Cancel"}
          </button>
          {/* A middle way, where there is one (Keep Them beside Delete Them). */}
          {confirm.altLabel && (
            <button type="button" onClick={onAlt} className="settings-button" style={button}>
              {confirm.altLabel}
            </button>
          )}
          <button
            ref={confirmRef}
            onClick={accept}
            disabled={blank}
            className="settings-button"
            style={{
              ...button,
              color: danger ? theme.SEMANTIC.error : blank ? theme.TEXT.muted : theme.TEXT.primary,
              cursor: blank ? "default" : "pointer",
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            {confirm.confirmIcon}
            {confirm.confirmLabel || "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}
