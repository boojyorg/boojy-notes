import { useLayoutEffect, useRef } from "react";
import { RestoreIcon } from "../components/Icons";
import { SmallButton } from "../components/settings/SettingsPrimitives";
import { PHONE_LABEL_SIZE, TOUCH } from "../constants/layout";
import { useTheme } from "../hooks/useTheme";
import { cssZoom } from "../utils/domHelpers";
import { NAV_BAR_H } from "../utils/uiScale";

/**
 * The foot of the phone's screen while a deleted note is shown: what it is,
 * and the one thing wanted of it, in words. In the layout under the note, not
 * over it, so it stays in reach however far the note scrolls. The rest
 * (Delete permanently, Close) is the ···'s (DeletedNoteButton).
 */
export default function DeletedNoteBar({
  onRestore,
  onHeight,
}: {
  onRestore: () => void;
  /** Its height in the app's own pixels, which the toasts stand above. */
  onHeight: (height: number) => void;
}) {
  const { theme } = useTheme();
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => onHeight(el.getBoundingClientRect().height / cssZoom(el));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onHeight]);
  return (
    <section
      ref={ref}
      aria-label="Deleted note"
      style={{
        flexShrink: 0,
        display: "flex",
        // At a large interface size the button takes a line of its own.
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "4px 12px",
        padding: `8px 16px calc(8px + ${NAV_BAR_H})`,
        borderTop: `1px solid ${theme.BG.divider}`,
        background: theme.BG.editor,
        color: theme.TEXT.secondary,
        fontSize: PHONE_LABEL_SIZE,
      }}
    >
      <span>This note is deleted</span>
      <SmallButton
        kind="strong"
        icon={<RestoreIcon size={16} />}
        onClick={onRestore}
        style={{ height: TOUCH, fontSize: PHONE_LABEL_SIZE }}
      >
        Restore
      </SmallButton>
    </section>
  );
}
