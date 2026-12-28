import type { ReactNode } from "react";
import dropboxGlyph from "/assets/dropbox-glyph.svg";
import { useTheme } from "../hooks/useTheme";
import { atScale, STATUS_BAR_H } from "../utils/uiScale";
import { PAGE_HEAD_H, PageHead } from "./pageParts";

/**
 * What the pages of setting up share (the welcome, the notes folder, the
 * Dropbox connect), so a heading holds its place from one to the next.
 * Line heights are ratios: Android's font size enlarges the letters alone,
 * and a height in pixels would run the lines together.
 */

/** Where a page's mark starts: about 22% down the screen, whatever its size. */
export const STEP_TOP = `clamp(120px, ${atScale("22vh")}, 200px)`;
const MARK_H = 52;

/** Dropbox's own glyph: the one mark here that is not the app's. */
export const DropboxGlyph = ({ size }: { size: number }) => (
  <img src={dropboxGlyph} alt="" width={size} height={size} draggable="false" />
);

/**
 * One step: Back, which stays put as the page scrolls, then a mark over a
 * heading, and what it asks. A fragment, as `PageHead` reads the page's scrolling.
 */
export function Step({
  mark,
  title,
  onBack,
  children,
}: {
  mark: ReactNode;
  title: string;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <PageHead onBack={onBack} />
      <div
        style={{
          flexShrink: 0,
          boxSizing: "border-box",
          width: "100%",
          padding: `calc(${STEP_TOP} - ${STATUS_BAR_H} - ${PAGE_HEAD_H}px) 4px 16px`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
        }}
      >
        <div
          data-testid="step-mark"
          style={{ height: MARK_H, display: "grid", placeItems: "center" }}
        >
          {mark}
        </div>
        {/* Focused by the page as it opens, so it is read out; it is no control. */}
        <h1
          tabIndex={-1}
          style={{
            margin: "18px 0 0",
            fontSize: 26,
            lineHeight: 32 / 26,
            fontWeight: 600,
            letterSpacing: "-0.2px",
            outline: "none",
          }}
        >
          {title}
        </h1>
        {children}
      </div>
    </>
  );
}

/** What is chosen, whole however long it is, and a quiet way to choose another. */
export function Chosen({
  value,
  change,
  onChange,
}: {
  value: string;
  /** What Change changes, for a screen reader. */
  change: string;
  onChange: () => void;
}) {
  const { theme } = useTheme();
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "center",
        columnGap: 14,
        maxWidth: "100%",
        minHeight: 48,
        marginTop: 4,
      }}
    >
      <span
        style={{
          minWidth: 0,
          fontSize: 16,
          lineHeight: 1.5,
          fontWeight: 500,
          overflowWrap: "anywhere",
        }}
      >
        {value}
      </span>
      <button
        type="button"
        className="press"
        aria-label={change}
        onClick={onChange}
        style={{ ...quietButton, margin: "0 -10px", color: theme.ACCENT.text }}
      >
        Change
      </button>
    </div>
  );
}

/** A button that is words alone, at a finger's size. */
export const quietButton = {
  minHeight: 48,
  padding: "0 10px",
  border: "none",
  borderRadius: 8,
  background: "transparent",
  font: "inherit",
  fontSize: 15,
  lineHeight: 1.4,
} as const;

/** The step's one button, and under it the line that says what pressing it brings. */
export function StepButton({
  children,
  hint,
  disabled = false,
  onClick,
}: {
  children: ReactNode;
  hint?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const { theme } = useTheme();
  const { TEXT, BG } = theme;
  return (
    <>
      <button
        type="button"
        className="press"
        aria-disabled={disabled || undefined}
        aria-describedby={hint ? "step-hint" : undefined}
        onClick={disabled ? undefined : onClick}
        style={{
          flexShrink: 0,
          boxSizing: "border-box",
          minWidth: 200,
          maxWidth: "100%",
          minHeight: 52,
          padding: "0 16px",
          border: `1px solid ${disabled ? BG.divider : theme.button.border}`,
          borderRadius: 14,
          background: BG.elevated,
          color: disabled ? TEXT.muted : TEXT.primary,
          font: "inherit",
          fontSize: 16,
          lineHeight: 1.5,
          fontWeight: 700,
        }}
      >
        {children}
      </button>
      {hint && (
        <p
          id="step-hint"
          style={{
            margin: "14px 0 0",
            fontSize: 14,
            lineHeight: 20 / 14,
            fontWeight: 400,
            textAlign: "center",
            textWrap: "balance",
            color: TEXT.secondary,
          }}
        >
          {hint}
        </p>
      )}
    </>
  );
}
