import { type KeyboardEvent, type ReactNode, type RefObject, useContext, useRef } from "react";
import { createPortal } from "react-dom";
import { MENU_ROW_RADIUS, TOUCH } from "../constants/layout";
import { Z } from "../constants/zIndex";
import { FolderStylesContext } from "../context/FolderStylesContext";
import { useExitGhost } from "../hooks/useExitGhost";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useMenuPosition } from "../hooks/useMenuPosition";
import { useModalEscape } from "../hooks/useModalEscape";
import { useTheme } from "../hooks/useTheme";
import {
  FOLDER_COLOURS,
  FOLDER_ICONS,
  type FolderStyle,
  type FolderStyleChoice,
} from "../utils/folderStyles";
import { isPhone } from "../utils/platform";
import { NAV_BAR_H } from "../utils/uiScale";
import { baseName } from "../utils/vaultPath";
import { folderInk } from "./FolderGlyph";
import { CheckIcon, FolderIcon } from "./Icons";
import { type MenuAnchor, menuSurface } from "./Menu";
import { SCRIM } from "./settings/SettingsPrimitives";
import { Tooltip, useTooltip } from "./Tooltip";

const COLUMNS = { colour: FOLDER_COLOURS.length, icon: 6 };
type Group = keyof FolderStyle;

/** One swatch or icon: named by its chip on the desktop, by its label to a reader. */
function Choice({
  label,
  checked,
  onChoose,
  children,
}: {
  label: string;
  checked: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const tip = useTooltip();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a swatch or a glyph, drawn as the app draws its controls
    <button
      ref={ref}
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={label}
      // One Tab stop a group, on what is chosen; the arrows reach the rest.
      tabIndex={checked ? 0 : -1}
      className="folder-style-choice press"
      onClick={onChoose}
      style={{
        height: isPhone ? TOUCH : 32,
        padding: 0,
        border: 0,
        borderRadius: MENU_ROW_RADIUS,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
      }}
      {...tip.handlers}
    >
      {children}
      {tip.shown && !isPhone && (
        <Tooltip label={label} anchor={ref.current} testId="chrome-tooltip" />
      )}
    </button>
  );
}

/**
 * A folder's icon and colour, from its menu: the colours over the icons, the
 * first of each the default. A choice is applied at once and the picker stays,
 * so both can be changed; a press outside, Escape or Back closes it. A popover
 * where the menu stood on the desktop, a sheet at the foot of the phone.
 *
 * What is chosen is told by more than its colour: a tick in the swatch, a
 * frame round the icon. The icons wear the chosen colour, since the sheet may
 * cover the folder's own row. The arrows move between choices and Enter or
 * Space chooses: choosing as they move would write the file at every step.
 */
export default function FolderStylePicker({
  path,
  anchor,
  onChoose,
  onClose,
}: {
  path: string;
  anchor: MenuAnchor;
  onChoose: (choice: FolderStyleChoice) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const { BG, TEXT } = theme;
  const style = useContext(FolderStylesContext).get(path);
  // A choice this version doesn't know is drawn as the default, and shown as it.
  const icon = FOLDER_ICONS.find(({ id }) => id && id === style?.icon)?.id ?? null;
  const colour = FOLDER_COLOURS.find(({ id }) => id && id === style?.colour)?.id ?? null;

  const surfaceRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  useFocusTrap(surfaceRef as RefObject<HTMLElement>, true, "container");
  useModalEscape(true, onClose);
  useExitGhost(surfaceRef);
  useExitGhost(scrimRef, isPhone);
  const pos = useMenuPosition(surfaceRef, !isPhone, anchor);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const choices = (group: Group) => [
      ...(surfaceRef.current?.querySelectorAll<HTMLElement>(
        `[data-choices="${group}"] [role="radio"]`,
      ) ?? []),
    ];
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: 0, ArrowDown: 0, Home: 0, End: 0 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const on = document.activeElement as HTMLElement;
    const group = on.closest<HTMLElement>("[data-choices]")?.dataset.choices as Group | undefined;
    if (!group) {
      surfaceRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
      return;
    }
    const list = choices(group);
    const i = list.indexOf(on);
    if (e.key === "Home" || e.key === "End") list.at(e.key === "Home" ? 0 : -1)?.focus();
    else if (step) list[i + step]?.focus();
    else {
      const down = e.key === "ArrowDown";
      const next = list[i + (down ? 1 : -1) * COLUMNS[group]];
      const other = group === "colour" ? "icon" : "colour";
      if (next) next.focus();
      else if (down === (group === "colour")) {
        // Over the gap between the two: the choice nearest under or over this one.
        const across = (i % COLUMNS[group]) / (COLUMNS[group] - 1);
        choices(other)[Math.round(across * (COLUMNS[other] - 1))]?.focus();
      }
    }
  };

  const grid = (group: Group, label: string, children: ReactNode) => (
    <div
      role="radiogroup"
      aria-label={label}
      data-choices={group}
      style={{ display: "grid", gridTemplateColumns: `repeat(${COLUMNS[group]}, 1fr)` }}
    >
      {children}
    </div>
  );
  const dot = isPhone ? 26 : 18;

  return createPortal(
    <>
      <div
        ref={scrimRef}
        className={isPhone ? "motion-fade" : undefined}
        data-testid="folder-style-scrim"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: Z.CONTEXT_BACKDROP,
          background: isPhone ? SCRIM : undefined,
          ["WebkitAppRegion" as string]: "no-drag",
        }}
      />
      <div
        ref={surfaceRef}
        className={isPhone ? "motion-rise" : "motion-pop"}
        role="dialog"
        aria-modal="true"
        aria-label={`Icon and colour for ${baseName(path)}`}
        tabIndex={-1}
        data-testid="folder-style-picker"
        onKeyDown={onKeyDown}
        style={{
          ...menuSurface(theme),
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          gap: isPhone ? 12 : 6,
          ...(isPhone
            ? {
                left: 0,
                right: 0,
                bottom: 0,
                border: "none",
                borderRadius: "16px 16px 0 0",
                padding: `16px 12px calc(12px + ${NAV_BAR_H})`,
              }
            : { top: pos?.top, left: pos?.left, width: 244, padding: 8 }),
          ["WebkitAppRegion" as string]: "no-drag",
        }}
      >
        {grid(
          "colour",
          "Colour",
          FOLDER_COLOURS.map(({ id, label }) => (
            <Choice
              key={label}
              label={label}
              checked={id === colour}
              onChoose={() => onChoose({ colour: id })}
            >
              <span
                style={{
                  width: dot,
                  height: dot,
                  borderRadius: "50%",
                  background: folderInk(theme, id) ?? TEXT.secondary,
                  color: BG.elevated,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {id === colour && <CheckIcon size={isPhone ? 18 : 13} />}
              </span>
            </Choice>
          )),
        )}
        {grid(
          "icon",
          "Icon",
          FOLDER_ICONS.map(({ id, label }) => (
            <Choice
              key={label}
              label={label}
              checked={id === icon}
              onChoose={() => onChoose({ icon: id })}
            >
              <span
                style={{
                  width: isPhone ? TOUCH : 32,
                  height: isPhone ? TOUCH : 32,
                  boxSizing: "border-box",
                  borderRadius: MENU_ROW_RADIUS,
                  boxShadow: id === icon ? `inset 0 0 0 1.5px ${TEXT.primary}` : undefined,
                  color: folderInk(theme, colour) ?? TEXT.secondary,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <FolderIcon name={id ?? undefined} size={isPhone ? 22 : 17} />
              </span>
            </Choice>
          )),
        )}
      </div>
    </>,
    document.body,
  );
}
