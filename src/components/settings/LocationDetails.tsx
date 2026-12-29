import { type RefObject, useRef } from "react";
import { TOUCH } from "../../constants/layout";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { useModalEscape } from "../../hooks/useModalEscape";
import { useTheme } from "../../hooks/useTheme";
import { fontWeight } from "../../tokens/typography";
import { isPhone } from "../../utils/platform";
import { atScale } from "../../utils/uiScale";
import { CloseIcon } from "../Icons";
import { dialogSurface, SCRIM } from "./SettingsPrimitives";
import { ROW_FONT } from "./rows";

/**
 * What is known of a storage location, whole, in a small dialog over Settings:
 * for reading only, so an open and a closed one alike. Long paths and
 * addresses wrap and are never cut. Escape (Android's Back), its × and a press
 * outside close it; the page under it leaves Escape alone meanwhile.
 */
export default function LocationDetails({
  facts,
  onClose,
}: {
  facts: [string, string][];
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const { TEXT } = theme;
  const ref = useRef<HTMLDivElement>(null);
  const title = "Location details";
  useFocusTrap(ref as RefObject<HTMLElement>, true, "container");
  useModalEscape(true, onClose);
  return (
    <div
      role="presentation"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: SCRIM,
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-testid="location-details"
        className="motion-pop motion-from-center"
        onClick={(e) => e.stopPropagation()}
        style={{
          ...dialogSurface(theme),
          boxSizing: "border-box",
          width: 360,
          maxWidth: atScale("100vw - 32px"),
          maxHeight: atScale("100vh - 64px"),
          overflowY: "auto",
          padding: "14px 20px 20px",
          color: TEXT.primary,
          fontSize: ROW_FONT,
          lineHeight: 1.45,
          outline: "none",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            margin: "0 -8px 6px 0",
          }}
        >
          <h2 style={{ margin: 0, fontSize: ROW_FONT + 1, fontWeight: fontWeight.semibold }}>
            {title}
          </h2>
          <button
            type="button"
            className="settings-value press"
            aria-label="Close details"
            onClick={onClose}
            style={{
              width: isPhone ? TOUCH : 32,
              height: isPhone ? TOUCH : 32,
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 0,
              border: "none",
              borderRadius: 8,
              background: "transparent",
              color: TEXT.secondary,
              cursor: "pointer",
            }}
          >
            <CloseIcon />
          </button>
        </div>
        <dl style={{ margin: 0 }}>
          {facts.map(([name, value]) => (
            <div key={name} style={{ marginTop: 10, overflowWrap: "anywhere" }}>
              <dt style={{ fontSize: ROW_FONT - 1, color: TEXT.muted }}>{name}</dt>
              <dd style={{ margin: 0, userSelect: "text", WebkitUserSelect: "text" }}>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
