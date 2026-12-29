import type { ReactNode } from "react";
import dropboxGlyph from "/assets/dropbox-glyph.svg";
import { useTheme } from "../../hooks/useTheme";
import { isPhone } from "../../utils/platform";
import { ChevronRightIcon } from "../Icons";

/** What first run draws alike on the desktop and the phone. */

/** Dropbox's own glyph: the one mark here that is not the app's. */
export const DropboxGlyph = ({ size }: { size: number }) => (
  <img src={dropboxGlyph} alt="" width={size} height={size} draggable="false" />
);

/** A choice's glyph, a finger's size on the phone. */
export const CHOICE_GLYPH = isPhone ? 26 : 22;

/** One of the welcome's two ways on: what it is, and what it takes. */
export function Choice({
  icon,
  label,
  detail,
  autoFocus,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  detail: string;
  autoFocus?: boolean;
  onClick: () => void;
}) {
  const { theme } = useTheme();
  return (
    <button
      type="button"
      className={isPhone ? "press" : "settings-button"}
      autoFocus={autoFocus}
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        width: "100%",
        minHeight: isPhone ? 84 : 64,
        boxSizing: "border-box",
        padding: isPhone ? "10px 12px 10px 18px" : "10px 12px 10px 16px",
        border: `1px solid ${theme.button.border}`,
        borderRadius: isPhone ? 16 : 10,
        background: theme.BG.elevated,
        color: theme.TEXT.primary,
        font: "inherit",
        textAlign: "left",
        cursor: isPhone ? undefined : "pointer",
      }}
    >
      <span style={{ display: "flex", flexShrink: 0, color: theme.ACCENT.text }}>{icon}</span>
      <span style={{ flexGrow: 1, minWidth: 0 }}>
        <span
          style={{
            display: "block",
            fontSize: isPhone ? 17 : 14,
            lineHeight: isPhone ? 24 / 17 : "20px",
            fontWeight: 600,
          }}
        >
          {label}
        </span>{" "}
        <span
          style={{
            display: "block",
            fontSize: isPhone ? 14 : 13,
            lineHeight: isPhone ? 20 / 14 : "18px",
            color: theme.TEXT.secondary,
          }}
        >
          {detail}
        </span>
      </span>
      <span style={{ display: "flex", flexShrink: 0, marginLeft: -8, color: theme.TEXT.muted }}>
        <ChevronRightIcon size={isPhone ? 20 : 16} />
      </span>
    </button>
  );
}
