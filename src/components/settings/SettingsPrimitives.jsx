import { useRef } from "react";
import { useTheme } from "../../hooks/useTheme";
import { Tooltip, useTooltip } from "../Tooltip";
import { FolderIcon } from "../Icons";
import { isElectronMac } from "../../utils/platform";
import { displayPath } from "../../utils/storageLocations";

/**
 * The parts Settings and first-run setup are built from, so the
 * two read as one surface: the palette's ground with a hairline and a 12px
 * radius, section titles in the `Notes` row's grammar, bordered buttons in
 * the confirm dialog's, and the folder path as a control of its own.
 */

/** The dialog surface: the search palette's, not a second modal style. */
export const dialogSurface = (theme) => ({
  background: theme.BG.elevated,
  border: `1px solid ${theme.BG.divider}`,
  borderRadius: 12,
  boxShadow: theme.modalShadow,
});

/** The scrim under a dialog: the palette's 30% black, no blur. */
export const SCRIM = "rgba(0,0,0,0.3)";

/** A section's title: 14px medium in muted ink, a label not a heading. */
export function SectionTitle({ title }) {
  const { theme } = useTheme();
  return (
    <div style={{ fontSize: 14, fontWeight: 500, lineHeight: "20px", color: theme.TEXT.muted }}>
      {title}
    </div>
  );
}

/** The rule between sections: 1px of the divider with 12px either side. */
export function SettingsRule() {
  const { theme } = useTheme();
  return (
    <div
      role="separator"
      style={{ height: 1, background: theme.BG.divider, margin: "12px 0", flexShrink: 0 }}
    />
  );
}

/** An on/off switch: the mark when on, a neutral track when off. */
export function Switch({ checked, label, onChange }) {
  const { theme } = useTheme();
  const { ACCENT, BG, TEXT } = theme;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      style={{
        width: 40,
        height: 22,
        boxSizing: "border-box",
        borderRadius: 11,
        background: checked ? ACCENT.primary : BG.hover,
        border: `1px solid ${checked ? ACCENT.primary : BG.hover}`,
        position: "relative",
        cursor: "pointer",
        transition: "background var(--motion-fast)",
        padding: 0,
        flexShrink: 0,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 18,
          height: 18,
          borderRadius: "50%",
          // The knob is a shape, so it keeps the white of the tick on the
          // mark; off, a secondary-ink dot on the neutral track.
          background: checked ? ACCENT.onAccent : TEXT.secondary,
          boxShadow: "0 1px 2px rgba(0,0,0,0.2)",
          position: "absolute",
          top: 1,
          left: checked ? 19 : 1,
          transition: "left 0.15s",
        }}
      />
    </button>
  );
}

/**
 * A 30px bordered button. `kind`: "normal" (enabled, primary ink on the
 * theme's button surface), "disabled" (`aria-disabled`, muted, no surface, so
 * an enabled button is told from it before hover), "strong" (normal with a
 * bold label, for the one action a pane or dialog is asking for). Never
 * filled: one button shape across the app.
 * Hover and focus are CSS (`settingsStyles`).
 *
 * @param {{
 *   kind?: "normal" | "disabled" | "strong",
 *   icon?: import("react").ReactNode,
 *   style?: import("react").CSSProperties,
 * } & import("react").ComponentPropsWithRef<"button">} props
 */
export function SmallButton({
  kind = "normal",
  icon = null,
  children,
  style = undefined,
  ...rest
}) {
  const { theme } = useTheme();
  const { TEXT } = theme;
  const disabled = kind === "disabled";
  const strong = kind === "strong";
  return (
    <button
      type="button"
      className="settings-button"
      aria-disabled={disabled || undefined}
      {...rest}
      onClick={disabled ? undefined : rest.onClick}
      style={{
        height: 30,
        padding: "0 12px",
        borderRadius: 8,
        border: `1px solid ${disabled ? theme.BG.divider : theme.button.border}`,
        background: disabled ? "transparent" : theme.button.bg,
        color: disabled ? TEXT.muted : TEXT.primary,
        fontSize: 13,
        fontWeight: strong ? 600 : 500,
        fontFamily: "inherit",
        cursor: disabled ? "default" : "pointer",
        whiteSpace: "nowrap",
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        ...style,
      }}
    >
      {icon}
      <span>{children}</span>
    </button>
  );
}

/** The path with a break opportunity after each separator, so a long one wraps at its folders. */
export function BreakablePath({ path }) {
  const parts = path.split("/");
  return parts.map((part, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the segments are positional
    <span key={i}>
      {part}
      {i < parts.length - 1 && (
        <>
          /<wbr />
        </>
      )}
    </span>
  ));
}

export const SHOW_IN_FOLDER_LABEL = isElectronMac ? "Show in Finder" : "Show in folder";

/**
 * The folder glyph and the path as one control that reveals the folder. No
 * surface: it reads as information until the pointer reaches it, when the
 * ink lifts a step and the app's chip names it after the usual rest; keyboard
 * focus draws the inset accent ring (`settingsStyles`). Without `onReveal`
 * (a folder that does not exist yet, the web build) it is the same text and
 * does nothing. With `name` (a storage location's row) the name leads and the
 * path sits under it, quieter; `pathText` stands in for the path ("Not found").
 *
 * @param {{
 *   path: string,
 *   onReveal?: () => void,
 *   name?: string | null,
 *   icon?: import("react").ReactNode,
 *   pathText?: string | null,
 *   testId?: string,
 * }} props
 */
export function FolderPathControl({
  path,
  onReveal = undefined,
  name = null,
  icon = <FolderIcon />,
  pathText = null,
  testId = "notes-folder-path",
}) {
  const { theme } = useTheme();
  const { TEXT } = theme;
  const tip = useTooltip();
  const ref = useRef(null);
  const shown = displayPath(path);
  const inner = (
    <>
      <span
        className="settings-path-glyph"
        style={{ display: "inline-flex", marginTop: 3, color: TEXT.muted }}
      >
        {icon}
      </span>
      {name ? (
        <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
          <span style={{ fontSize: 14, lineHeight: "22px", color: TEXT.primary }}>{name}</span>
          <span
            style={{
              fontSize: 12.5,
              lineHeight: "18px",
              color: TEXT.muted,
              overflowWrap: "anywhere",
            }}
          >
            {pathText ?? <BreakablePath path={shown} />}
          </span>
        </span>
      ) : (
        <span style={{ fontSize: 14, lineHeight: "22px", overflowWrap: "anywhere", minWidth: 0 }}>
          <BreakablePath path={shown} />
        </span>
      )}
    </>
  );
  const layout = {
    display: "inline-flex",
    alignItems: "flex-start",
    gap: 8,
    padding: "4px 8px",
    margin: "0 0 0 -8px",
    borderRadius: 8,
    textAlign: "left",
    minWidth: 0,
    flex: "1 1 auto",
    color: TEXT.secondary,
  };
  if (!onReveal) {
    return (
      <div data-testid={testId} style={layout}>
        {inner}
      </div>
    );
  }
  return (
    <div style={{ position: "relative", display: "flex", minWidth: 0, flex: "1 1 auto" }}>
      <button
        ref={ref}
        type="button"
        className="settings-path-control"
        data-testid={testId}
        aria-label={SHOW_IN_FOLDER_LABEL}
        onClick={onReveal}
        onMouseEnter={tip.handlers.onMouseEnter}
        onMouseLeave={tip.handlers.onMouseLeave}
        onMouseDown={tip.handlers.onMouseDown}
        onMouseUp={tip.handlers.onMouseUp}
        onFocus={tip.handlers.onFocus}
        onBlur={tip.handlers.onBlur}
        onKeyDown={tip.handlers.onKeyDown}
        style={{
          ...layout,
          border: "none",
          background: "transparent",
          cursor: "pointer",
          fontFamily: "inherit",
        }}
      >
        {inner}
      </button>
      {tip.shown && (
        <Tooltip
          label={SHOW_IN_FOLDER_LABEL}
          anchor={ref.current}
          placement="below"
          testId="path-tooltip"
        />
      )}
    </div>
  );
}

/**
 * The hover and focus rules for the parts above, in GlobalStyles. Hover
 * lifts ink; the path never takes a surface; focus is the app's inset ring.
 */
export const settingsStyles = (theme) => `
  .settings-path-control:hover { color: ${theme.TEXT.primary} !important; }
  .settings-path-control:hover .settings-path-glyph { color: ${theme.TEXT.secondary} !important; }
  .settings-path-control:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--boojy-focus-ring); }
  .settings-button:not([aria-disabled="true"]):hover { background: ${theme.BG.surface} !important; }
  /* Pressed, the ground goes a step deeper and the label is left alone: a
     filter would dim Delete's red under 4.5:1 (BG.hover is a contrast-tested ground). */
  .settings-button:not([aria-disabled="true"]):active { background: ${theme.BG.hover} !important; }
  .settings-button:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--boojy-focus-ring); }
  .settings-reset:hover { color: ${theme.TEXT.primary} !important; }
  .settings-reset:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--boojy-focus-ring); border-radius: 6px; }
  /* The phone's Interface size, by the row's own width: one line; Reset on a
     line below; or the label, the stepper across the page, then Reset. */
  .interface-size { container-type: inline-size; flex-shrink: 0; line-height: 1.45; }
  .interface-size-row { display: flex; align-items: center; column-gap: 12px; }
  .interface-size-row > :first-child { margin-right: auto; }
  @container (max-width: 299.9px) {
    .interface-size-row { display: grid; grid-template: 44px / 1fr auto; }
    .interface-size-row > .settings-reset { grid-row: 2; grid-column: 2; justify-self: end; }
  }
  @container (max-width: 255.9px) {
    .interface-size-row { grid-template: none / 1fr; row-gap: 6px; padding: 6px 0; }
    .interface-size-row > .settings-reset { grid-row: 3; grid-column: 1; justify-self: start; padding-left: 0 !important; }
    .interface-size-steps > * { flex: 1 1 0; min-width: 0 !important; padding: 0 !important; }
  }
  @container (max-width: 155.9px) {
    .settings-foot-next { display: block; }
    .settings-foot-dot { display: none; }
  }
  .settings-value { transition: background var(--motion-fast); }
  html:not(.is-phone) .settings-value:hover, .settings-value.is-open,
  html:not(.is-phone) .settings-location-row:is(:hover, .is-open) { background: ${theme.BG.hover} !important; }
  .settings-value:focus-visible, .settings-location-row button:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--boojy-focus-ring); }
  html:not(.is-phone) .settings-location-more:hover { color: ${theme.TEXT.primary} !important; }
  .settings-location-field:focus { outline: none; box-shadow: 0 0 0 2px var(--boojy-focus-ring); }
`;
