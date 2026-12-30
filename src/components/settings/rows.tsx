import { type ReactNode, useState } from "react";
import { TOUCH } from "../../constants/layout";
import { useTheme } from "../../hooks/useTheme";
import { isPhone } from "../../utils/platform";
import { atScale } from "../../utils/uiScale";
import { ChevronDownIcon, ChevronRightIcon } from "../Icons";
import Menu, { type MenuAnchor, type MenuItem, rectAnchor } from "../Menu";

/**
 * The rows Settings is made of, on the desktop and the phone alike: what it
 * is on the left, how it stands on the right. Where the two don't fit side by
 * side (a long name, a large interface size) the value goes under its label;
 * nothing is cut and nothing scrolls sideways.
 */
export const ROW_FONT = isPhone ? 16 : 14;
export const ROW_H = isPhone ? TOUCH + 4 : 36;
/** A menu's width, and on the phone never past the screen (a large interface size). */
const menuWidth = (px: number) => (isPhone ? `min(${px}px, ${atScale("100vw - 16px")})` : px);
const rowLayout = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  columnGap: 16,
  minHeight: ROW_H,
  flexShrink: 0,
  fontSize: ROW_FONT,
  lineHeight: 1.45,
} as const;
/** A pressable value: its ground stands outside the column, its words on it. */
const pressable = {
  border: "none",
  borderRadius: 8,
  background: "transparent",
  padding: "5px 8px",
  margin: "0 -8px",
  minHeight: isPhone ? TOUCH : 30,
  font: "inherit",
  cursor: "pointer",
} as const;
const value = {
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  minWidth: 0,
  maxWidth: "100%",
  fontWeight: 600,
  overflowWrap: "anywhere",
  textAlign: "left",
} as const;

/** A label and its control. */
export function SettingRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <div style={{ ...rowLayout, color: theme.TEXT.primary }}>
      <div>{label}</div>
      {children}
    </div>
  );
}

/** A row that leads to a page of its own: pressed anywhere, a chevron at its end. */
export function PageRow({
  label,
  value: shown,
  onOpen,
  testId,
}: {
  label: string;
  value: string;
  onOpen: () => void;
  testId?: string;
}) {
  const { theme } = useTheme();
  return (
    <button
      type="button"
      className="settings-value press"
      aria-label={`${label}, ${shown}`}
      data-testid={testId}
      onClick={onOpen}
      style={{
        // The row's own size of type after the button's `font: inherit`, which resets it.
        ...pressable,
        ...rowLayout,
        color: theme.TEXT.primary,
        textAlign: "left",
      }}
    >
      <span>{label}</span>
      <span style={value}>
        <span style={{ minWidth: 0 }}>{shown}</span>
        <ChevronRightIcon />
      </span>
    </button>
  );
}

/**
 * The current value, which opens its choices. A choice closes the menu; a
 * tick (`menuitemcheckbox`) leaves it open, since there may be another.
 */
export function Dropdown({
  label,
  children,
  items,
  icon,
  align = "end",
  color,
  footer,
  maxHeight,
  stays = false,
  testId,
}: {
  /** The menu's name, and the button's with its value after it. */
  label: string;
  /** The value shown. */
  children: string;
  items: MenuItem[];
  icon?: ReactNode;
  align?: "start" | "end";
  color?: string;
  footer?: ReactNode;
  maxHeight?: number;
  /** Every choice leaves the menu open: what it does shows in the menu. */
  stays?: boolean;
  testId?: string;
}) {
  const { theme } = useTheme();
  const [menu, setMenu] = useState<{ anchor: MenuAnchor; keyboard: boolean } | null>(null);
  const close = () => setMenu(null);
  return (
    <>
      <button
        type="button"
        className={`settings-value press${menu ? " is-open" : ""}`}
        aria-label={children === label ? label : `${label}, ${children}`}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        data-testid={testId}
        // A click with no pointer (Enter or Space) starts on a row.
        onClick={(e) => setMenu({ anchor: rectAnchor(e.currentTarget), keyboard: e.detail === 0 })}
        // Its padding stands outside the column, so a parent as wide as its words is 16px short of it.
        style={{
          ...pressable,
          ...value,
          maxWidth: "calc(100% + 16px)",
          color: color ?? theme.TEXT.primary,
        }}
      >
        {icon}
        <span style={{ minWidth: 0 }}>{children}</span>
        <ChevronDownIcon size={isPhone ? 16 : 14} />
      </button>
      {menu && (
        <Menu
          label={label}
          idPrefix={`settings-${label.toLowerCase().replace(/\W+/g, "-")}`}
          overSettings
          anchor={menu.anchor}
          align={align}
          gapY={4}
          minWidth={menuWidth(180)}
          maxWidth={menuWidth(300)}
          maxHeight={maxHeight}
          initialActive={
            menu.keyboard
              ? Math.max(
                  0,
                  items.findIndex((i) => i.checked),
                )
              : -1
          }
          footer={footer}
          onClose={close}
          items={items.map((item) => ({
            ...item,
            action: () => {
              if (!stays && item.role !== "menuitemcheckbox") close();
              item.action?.();
            },
          }))}
        />
      )}
    </>
  );
}
