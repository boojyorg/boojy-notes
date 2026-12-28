import { type KeyboardEvent, type ReactNode, type RefObject, useContext, useRef } from "react";
import { createPortal } from "react-dom";
import { MENU_ROW_RADIUS } from "../constants/layout";
import { Z } from "../constants/zIndex";
import { FolderStylesContext } from "../context/FolderStylesContext";
import { useExitGhost } from "../hooks/useExitGhost";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useMenuPosition } from "../hooks/useMenuPosition";
import { useModalEscape } from "../hooks/useModalEscape";
import { useTheme } from "../hooks/useTheme";
import { useWindowWidth } from "../hooks/useWindowWidth";
import { cssZoom } from "../utils/domHelpers";
import {
  FOLDER_COLOURS,
  FOLDER_ICONS,
  type FolderStyle,
  type FolderStyleChoice,
} from "../utils/folderStyles";
import { POINTER_FOCUS } from "../utils/focusRing";
import { isPhone } from "../utils/platform";
import { atScale, NAV_BAR_H } from "../utils/uiScale";
import { baseName } from "../utils/vaultPath";
import { folderInk } from "./FolderGlyph";
import { FolderIcon, ICON_STROKE_PICKER } from "./Icons";
import { type MenuAnchor, menuSurface } from "./Menu";
import { SCRIM } from "./settings/SettingsPrimitives";

type Group = keyof FolderStyle;

/** One grid for both: the swatches are its first row. */
const COLUMNS = FOLDER_COLOURS.length;
/** Between two tiles, across and down; each cell keeps half of it on every side. */
const TILE_GAP = 4;
/** The desktop's cell: a 30px tile and its gap. */
const CELL = 34;
/** The surface's own margin. */
const PAD = 6;
/** On the phone the cells share the sheet's width, up to this. */
const PHONE_CELL_MAX = 52;
/**
 * The narrowest cell an icon is comfortable in, a hair under TOUCH so that a
 * phone 360 wide still has all eight across. A narrower screen, or a larger
 * interface size, has its icons six to a row.
 */
const PHONE_CELL_MIN = 39;
/** Icons to a row on a phone `width` wide, in the app's own pixels. */
const phoneIconColumns = (width: number) =>
  (width - 2 * PAD) / COLUMNS >= PHONE_CELL_MIN ? COLUMNS : 6;

/**
 * One swatch or icon, named for a reader alone. The button is the whole cell,
 * so a press has no gaps to fall in; what shows its state is the tile centred
 * in it, round for a swatch (`.folder-style-tile` in GlobalStyles).
 */
function Choice({
  label,
  checked,
  round,
  onChoose,
  children,
}: {
  label: string;
  checked: boolean;
  round?: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a swatch or a glyph, drawn as the app draws its controls
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={label}
      // One Tab stop a group, on what is chosen; the arrows reach the rest.
      tabIndex={checked ? 0 : -1}
      className="folder-style-choice"
      onClick={(e) => {
        // A click on what the keys had focused leaves no ring behind (focusRing.ts).
        if (e.detail) e.currentTarget.setAttribute(POINTER_FOCUS, "");
        onChoose();
      }}
      style={{
        width: "100%",
        minWidth: 0,
        aspectRatio: "1",
        // The narrowest screens squeeze a swatch's cell: it stays a finger tall.
        minHeight: isPhone ? atScale("40px") : undefined,
        padding: 0,
        border: 0,
        background: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
      }}
    >
      <span
        className="folder-style-tile"
        style={{
          width: `calc(100% - ${TILE_GAP}px)`,
          aspectRatio: "1",
          borderRadius: round ? "50%" : MENU_ROW_RADIUS,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {children}
      </span>
    </button>
  );
}

/**
 * A folder's icon and colour, from its menu: the colours over the icons, the
 * first of each the default. A choice is applied at once and the picker stays,
 * so both can be changed; a press outside, Escape or Back closes it. A popover
 * where the menu stood on the desktop, a sheet at the foot of the phone.
 *
 * What is chosen stands on a grey tile, a step past the hover's, so it is told
 * by more than its colour. The icons wear the chosen colour, since the sheet
 * may cover the folder's own row. The arrows move between choices and Enter or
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
  const { TEXT } = theme;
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

  const screen = useWindowWidth() / cssZoom(document.documentElement);
  const columns = { colour: COLUMNS, icon: isPhone ? phoneIconColumns(screen) : COLUMNS };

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
      const next = list[i + (down ? 1 : -1) * columns[group]];
      const other = group === "colour" ? "icon" : "colour";
      if (next) next.focus();
      else if (down === (group === "colour")) {
        // Over the gap between the two: the choice nearest under or over this one.
        const across = (i % columns[group]) / (columns[group] - 1);
        choices(other)[Math.round(across * (columns[other] - 1))]?.focus();
      }
    }
  };

  const grid = (group: Group, label: string, children: ReactNode) => (
    <div
      role="radiogroup"
      aria-label={label}
      data-choices={group}
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${columns[group]}, minmax(0, 1fr))`,
        width: "100%",
        maxWidth: isPhone ? COLUMNS * PHONE_CELL_MAX : undefined,
      }}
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
          alignItems: "center",
          gap: isPhone ? 8 : 6,
          // A phone on its side at a large interface size: the sheet scrolls.
          maxHeight: atScale("100vh"),
          overflowY: "auto",
          ...(isPhone
            ? {
                left: 0,
                right: 0,
                bottom: 0,
                border: "none",
                borderRadius: "16px 16px 0 0",
                padding: `12px ${PAD}px calc(12px + ${NAV_BAR_H})`,
              }
            : {
                top: pos?.top,
                left: pos?.left,
                width: COLUMNS * CELL + 2 * PAD + 2,
                padding: PAD,
              }),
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
              round
              onChoose={() => onChoose({ colour: id })}
            >
              <span
                style={{
                  width: dot,
                  // Smaller only where the cell is (the phone at a large interface size).
                  maxWidth: "66%",
                  aspectRatio: "1",
                  borderRadius: "50%",
                  background: folderInk(theme, id) ?? TEXT.secondary,
                }}
              />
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
              <FolderIcon
                name={id ?? undefined}
                size={isPhone ? 22 : 17}
                color={folderInk(theme, colour) ?? TEXT.secondary}
                strokeWidth={ICON_STROKE_PICKER}
              />
            </Choice>
          )),
        )}
      </div>
    </>,
    document.body,
  );
}
