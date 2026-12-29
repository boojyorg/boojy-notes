import { useCallback, useEffect, useRef, useState } from "react";
import { useTheme } from "../../hooks/useTheme";
import { useSettings } from "../../context/SettingsContext";
import { SCALE_DEFAULT, parseScale, stepScale } from "../../utils/uiScale";
import { SCALE_MAX, SCALE_MIN } from "../../utils/uiScale";
import { TOUCH } from "../../constants/layout";
import { isPhone } from "../../utils/platform";
import { MinusIcon, MonitorIcon, MoonIcon, PlusIcon, SunIcon } from "../Icons";
import { Segment, SegmentGroup } from "../Segmented";
import { Dropdown, ROW_FONT, ROW_H, SettingRow } from "./rows";

/** Stored keys stay "day"/"night"/"auto" so every saved preference keeps
 *  working; the product words are Light / Dark / System. */
const MODES = [
  ["day", "Light", SunIcon],
  ["night", "Dark", MoonIcon],
  ["auto", "System", MonitorIcon],
] as const;

function ThemeRow() {
  const { themeMode, setThemeMode } = useTheme();
  return (
    <SettingRow label="Theme">
      <Dropdown
        label="Theme"
        testId="theme-choice"
        items={MODES.map(([mode, label, Icon]) => ({
          label,
          icon: <Icon />,
          role: "menuitemradio" as const,
          checked: themeMode === mode,
          action: () => setThemeMode(mode),
        }))}
      >
        {MODES.find(([mode]) => mode === themeMode)?.[1] ?? "System"}
      </Dropdown>
    </SettingRow>
  );
}

/**
 * Settings → Interface size: how big the app draws everything,
 * the `Cmd+±` scale given a control, so the app says the feature exists,
 * what scale you are on, and the way back.
 *
 * **One segmented control** — `−`, the figure and `+` in a single pill — and
 * **every press applies at once**. It is the pane that holds still, not the
 * scale: Settings keeps the size it opened with (`SettingsModal`), so the app
 * behind it resizes under each press while the button stays under the pointer.
 * There is no timer here: a debounce's pending value could land on top of a
 * newer one.
 *
 * **The figure is a control**: clicking it types a whole percentage in the same
 * range, applied on Enter or on leaving the field and never while it is typed
 * (the field would resize under the caret). Escape cancels, and so does a scale
 * that arrives from anywhere else — a shortcut or Reset — so an unfinished edit
 * can never overwrite something newer. `Reset` shows only off the default (at
 * 100% there is nothing to go back to), with no surface of its own, and sits to
 * the left so `−` and `+` never move when it appears; on a phone with no room
 * for it there it goes underneath, for the same reason.
 */
function InterfaceSize() {
  const { theme } = useTheme();
  const { TEXT } = theme;
  const { uiScale, setUiScale } = useSettings() as {
    uiScale: number;
    setUiScale: (scale: number) => void;
  };
  const [typing, setTyping] = useState<string | null>(null);
  // The scale the row itself last asked for, so one that arrives from anywhere
  // else can be told apart — and take an unfinished edit with it.
  const askedRef = useRef(uiScale);
  // Escape unmounts the field, and the blur that follows must not commit it.
  const cancelledRef = useRef(false);

  const apply = useCallback(
    (next: number) => {
      askedRef.current = next;
      setUiScale(next);
    },
    [setUiScale],
  );

  useEffect(() => {
    if (uiScale === askedRef.current) return;
    askedRef.current = uiScale;
    setTyping(null);
  }, [uiScale]);

  const commitTyped = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    const next = parseScale(typing ?? "");
    setTyping(null);
    if (next !== null && next !== uiScale) apply(next);
  };

  const bump = (direction: number) => {
    const next = stepScale(uiScale, direction);
    if (next !== uiScale) apply(next);
  };

  const label = <span id="interface-size-label">Interface size</span>;
  // No surface, as the notes folder path: information until the pointer
  // reaches it (`settingsStyles`). Only off the default.
  const reset = uiScale !== SCALE_DEFAULT && (
    <button
      type="button"
      className="settings-reset"
      onMouseDown={(e) => {
        // Before the field's blur, so a half-typed value cannot land
        // after the reset it was abandoned for.
        e.preventDefault();
        cancelledRef.current = true;
      }}
      onClick={() => {
        setTyping(null);
        apply(SCALE_DEFAULT);
      }}
      style={{
        border: "none",
        background: "transparent",
        padding: "4px 2px",
        color: TEXT.secondary,
        minHeight: isPhone ? TOUCH - 4 : undefined,
        fontSize: 13,
        fontWeight: 500,
        fontFamily: "inherit",
        cursor: "pointer",
        transition: "color var(--motion-fast)",
      }}
    >
      Reset
    </button>
  );
  const steps = (
    <SegmentGroup
      aria-labelledby="interface-size-label"
      className={isPhone ? "interface-size-steps" : undefined}
      style={isPhone ? { height: TOUCH - 4 } : undefined}
    >
      <Segment aria-label="Smaller" disabled={uiScale <= SCALE_MIN} onClick={() => bump(-1)}>
        <MinusIcon size={14} />
      </Segment>
      {typing === null ? (
        <Segment
          divider
          aria-label="Set a custom size"
          data-testid="ui-scale-value"
          onClick={() => {
            // A fresh edit: an Escape's cancel never outlives its field.
            cancelledRef.current = false;
            setTyping(String(uiScale));
          }}
          style={{ minWidth: 62, fontVariantNumeric: "tabular-nums" }}
        >
          {`${uiScale}%`}
        </Segment>
      ) : (
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            minWidth: 62,
            borderLeft: `1px solid ${theme.button.border}`,
            color: TEXT.primary,
            fontSize: 13,
          }}
        >
          <input
            // Opened on purpose, by a click on the figure itself.
            autoFocus
            inputMode="numeric"
            aria-label="Interface size, per cent"
            data-testid="ui-scale-input"
            value={typing}
            onChange={(e) => setTyping(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={commitTyped}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitTyped();
              } else if (e.key === "Escape") {
                // The dialog's own Escape would close Settings behind this,
                // and the blur that follows must not commit what was typed.
                e.preventDefault();
                cancelledRef.current = true;
                setTyping(null);
              }
            }}
            style={{
              width: 34,
              border: "none",
              background: "transparent",
              color: "inherit",
              fontSize: 13,
              fontWeight: 500,
              fontFamily: "inherit",
              textAlign: "right",
              outline: "none",
              padding: 0,
            }}
          />
          <span style={{ color: TEXT.muted }}>%</span>
        </div>
      )}
      <Segment divider aria-label="Larger" disabled={uiScale >= SCALE_MAX} onClick={() => bump(1)}>
        <PlusIcon size={14} />
      </Segment>
    </SegmentGroup>
  );

  // The phone's row chooses its own lines by its width (`settingsStyles`), never
  // by whether Reset is there: the stepper stays under the finger as it comes.
  if (isPhone) {
    return (
      <div className="interface-size" style={{ minHeight: ROW_H, fontSize: ROW_FONT }}>
        <div className="interface-size-row" style={{ minHeight: ROW_H }}>
          {label}
          {reset}
          {steps}
        </div>
      </div>
    );
  }
  return (
    <SettingRow label={label}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {reset}
        {steps}
      </div>
    </SettingRow>
  );
}

/** Theme and Interface size: Settings' first rows, on the desktop and the phone. */
export default function AppearanceRows() {
  return (
    <>
      <ThemeRow />
      <InterfaceSize />
    </>
  );
}
