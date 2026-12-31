import type { ReactNode, Ref } from "react";
import dropboxGlyph from "/assets/dropbox-glyph.svg";
import { type Theme, useTheme } from "../../hooks/useTheme";
import { isPhone } from "../../utils/platform";
import { ChevronRightIcon } from "../Icons";

/** What first run draws alike on the desktop and the phone. */

/** Dropbox's own glyph: the one mark here that is not the app's. */
export const DropboxGlyph = ({ size }: { size: number }) => (
  <img src={dropboxGlyph} alt="" width={size} height={size} draggable="false" />
);

/** Setup's width: the two choices and the default path with its button, each on one line. */
export const SETUP_WIDTH = 440;
/** The frame of a desktop step: setup's, and a connect's. */
export const SETUP_PADDING = "16px 28px 28px";

/** A desktop step's words, under its heading. */
export const stepText = ({ TEXT }: Theme) =>
  ({
    margin: 0,
    fontSize: 14,
    lineHeight: "20px",
    textWrap: "balance",
    color: TEXT.secondary,
  }) as const;

/** The head of a desktop step to do with Dropbox. It can hold the focus, and is no control. */
export function StepHead({
  ref,
  children,
}: {
  ref?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  const { theme } = useTheme();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
      <DropboxGlyph size={36} />
      <h1
        ref={ref}
        tabIndex={-1}
        style={{
          margin: "0 0 12px",
          fontSize: 20,
          lineHeight: "28px",
          fontWeight: 600,
          color: theme.TEXT.primary,
          outline: "none",
        }}
      >
        {children}
      </h1>
    </div>
  );
}

/** A choice's glyph, a finger's size on the phone. */
export const CHOICE_GLYPH = isPhone ? 26 : 22;

/** A way on, as the welcome's two are: what it is, and what it takes. */
export function Choice({
  icon,
  label,
  detail,
  autoFocus,
  disabled = false,
  testId,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  detail: ReactNode;
  autoFocus?: boolean;
  /** Shown but not to be had; `detail` says why. */
  disabled?: boolean;
  testId?: string;
  onClick: () => void;
}) {
  const { theme } = useTheme();
  return (
    <button
      type="button"
      className={isPhone ? "press" : "settings-button"}
      autoFocus={autoFocus}
      data-testid={testId}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
      style={{
        display: "flex",
        // The glyph goes above the words where the longest of them has no room beside it.
        flexWrap: "wrap",
        alignItems: "center",
        gap: 14,
        width: "100%",
        flexShrink: 0, // in a page that scrolls, never shorter than its words
        minHeight: isPhone ? 84 : 64,
        boxSizing: "border-box",
        padding: isPhone ? "10px 12px 10px 18px" : "10px 12px 10px 16px",
        border: `1px solid ${theme.button.border}`,
        borderRadius: isPhone ? 16 : 10,
        background: theme.BG.elevated,
        color: disabled ? theme.TEXT.muted : theme.TEXT.primary,
        font: "inherit",
        textAlign: "left",
        cursor: isPhone ? undefined : "pointer",
      }}
    >
      <span
        style={{
          display: "flex",
          flexShrink: 0,
          color: theme.ACCENT.text,
          opacity: disabled ? 0.5 : 1,
        }}
      >
        {icon}
      </span>
      <span
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          flex: "1 1 0",
          minWidth: "min-content",
        }}
      >
        <span style={{ flexGrow: 1, minWidth: "min-content" }}>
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
              color: disabled ? theme.TEXT.muted : theme.TEXT.secondary,
            }}
          >
            {detail}
          </span>
        </span>
        {!disabled && (
          <span style={{ display: "flex", flexShrink: 0, marginLeft: -8, color: theme.TEXT.muted }}>
            <ChevronRightIcon size={isPhone ? 20 : 16} />
          </span>
        )}
      </span>
    </button>
  );
}
