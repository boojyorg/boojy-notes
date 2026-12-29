import { type HTMLAttributes, type ReactNode, type Ref, useState } from "react";
import { TOUCH } from "../../constants/layout";
import { useTheme } from "../../hooks/useTheme";
import { isPhone } from "../../utils/platform";
import { CheckIcon, MoreHorizontalIcon, PlusIcon, VaultIcon } from "../Icons";
import Menu, { type MenuAnchor, type MenuItem, pointAnchor, rectAnchor } from "../Menu";
import { Dropdown, ROW_FONT } from "./rows";

/** The name's line: the glyph, the tick and the ··· are centred on it, however many lines follow. */
const LINE = isPhone ? 24 : 20;
const PAD = isPhone ? 10 : 8;
const GAP = isPhone ? 14 : 10;
const MORE_W = isPhone ? 48 : 32;
const onLine = { height: LINE, display: "flex", alignItems: "center", flexShrink: 0 } as const;

/**
 * A storage location in Settings' list, on the desktop and the phone alike:
 * its glyph (a cloud if it syncs), its name, where it is or how it stands
 * under that, and a tick on the open one. A press on it switches to it; its
 * ··· (a right-click too) holds what can be done to it. Names, paths and
 * addresses wrap, never cut; only the name shares its line with the tick and
 * the ···, so what stands under it has the row's whole width.
 */
export function LocationItem({
  name,
  label,
  cloud,
  missing = false,
  ticked,
  tickTestId,
  opening = false,
  onOpen,
  items,
  moreLabel,
  moreRef,
  moreTestId,
  field,
  rootProps,
  bodyProps,
  children,
}: {
  name: string;
  /** The row read out: its name and all that stands under it. */
  label: string;
  cloud: boolean;
  missing?: boolean;
  ticked: boolean;
  tickTestId: string;
  /** A press is opening a location: no row stays shaded through the restart. */
  opening?: boolean;
  /** Absent where a press can't switch: the open one, a missing one. */
  onOpen?: () => void;
  items: MenuItem[];
  moreLabel: string;
  moreRef?: Ref<HTMLButtonElement>;
  moreTestId?: string;
  /** The name's field, in its place while it is being renamed. */
  field?: ReactNode;
  rootProps?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, unknown>;
  bodyProps?: Record<string, unknown>;
  /** What stands under the name. */
  children?: ReactNode;
}) {
  const { theme } = useTheme();
  const { BG, TEXT } = theme;
  const [menu, setMenu] = useState<{ anchor: MenuAnchor; keyboard: boolean } | null>(null);
  const close = () => setMenu(null);
  // The open one is where you are, and a field is typed in: nothing to press.
  const Body = onOpen && !field ? "button" : "div";
  return (
    <div
      role="listitem"
      aria-label={label}
      {...rootProps}
      onContextMenu={(e) => {
        if (isPhone || field) return;
        e.preventDefault();
        setMenu({ anchor: pointAnchor(e), keyboard: false });
      }}
      className="settings-location"
      style={{ borderTop: `1px solid ${BG.divider}`, padding: "3px 0" }}
    >
      <div
        className={`settings-location-row press-card${menu ? " is-open" : ""}`}
        data-opening={opening || undefined}
        style={{ position: "relative", display: "flex", margin: "0 -8px", borderRadius: 8 }}
      >
        <Body
          {...(Body === "button"
            ? { type: "button", className: "press-card-body", onClick: onOpen, "aria-label": label }
            : ticked
              ? { "aria-current": "true" }
              : {})}
          {...bodyProps}
          style={{
            flex: 1,
            minWidth: 0,
            boxSizing: "border-box",
            display: "flex",
            gap: GAP,
            padding: `${PAD}px 8px`,
            border: "none",
            borderRadius: 8,
            background: "transparent",
            color: missing ? TEXT.muted : TEXT.primary,
            font: "inherit",
            fontSize: ROW_FONT,
            lineHeight: `${LINE}px`,
            textAlign: "left",
            cursor: Body === "button" ? "pointer" : undefined,
          }}
        >
          <span style={{ ...onLine, color: TEXT.secondary }}>
            <VaultIcon cloud={cloud} missing={missing} size={isPhone ? 20 : 16} />
          </span>
          <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
            <span style={{ display: "flex", gap: GAP, paddingRight: field ? 0 : MORE_W - 4 }}>
              <span style={{ flex: 1, minWidth: 0 }}>{field ?? name}</span>
              {ticked && (
                <span data-testid={tickTestId} style={{ ...onLine, color: TEXT.primary }}>
                  <CheckIcon size={isPhone ? 18 : 16} />
                </span>
              )}
            </span>
            <span
              style={{
                display: "block",
                fontSize: ROW_FONT - (isPhone ? 2 : 1),
                lineHeight: isPhone ? "20px" : "18px",
                color: TEXT.muted,
              }}
            >
              {children}
            </span>
          </span>
        </Body>
        <button
          ref={moreRef}
          type="button"
          className="settings-location-more press"
          aria-label={moreLabel}
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          data-testid={moreTestId}
          hidden={!!field}
          onClick={(e) =>
            setMenu({ anchor: rectAnchor(e.currentTarget), keyboard: e.detail === 0 })
          }
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            width: MORE_W,
            height: Math.max(LINE + 2 * PAD, isPhone ? TOUCH : 0),
            display: field ? "none" : "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 0,
            border: "none",
            borderRadius: 8,
            background: "transparent",
            color: menu ? TEXT.primary : TEXT.secondary,
            cursor: "pointer",
          }}
        >
          <MoreHorizontalIcon size={isPhone ? 20 : 16} />
        </button>
      </div>
      {menu && (
        <Menu
          label={`${name} options`}
          idPrefix="location-item"
          testId="location-menu"
          overSettings
          anchor={menu.anchor}
          align="end"
          gapY={isPhone ? undefined : 4}
          minWidth={200}
          maxWidth={300}
          initialActive={menu.keyboard ? 0 : -1}
          onClose={close}
          items={items.map((item) => ({
            ...item,
            action: () => {
              close();
              item.action?.();
            },
          }))}
        />
      )}
    </div>
  );
}

/** + Add location: a folder on this device, or Dropbox where the app can. */
export function AddLocation({
  here,
  onHere,
  onDropbox,
}: {
  /** `On this Mac`, `On this phone`. */
  here: string;
  onHere: () => void;
  onDropbox?: () => void;
}) {
  const { BG } = useTheme().theme;
  return (
    <div style={{ borderTop: `1px solid ${BG.divider}`, paddingTop: 8, flexShrink: 0 }}>
      <Dropdown
        label="Add location"
        testId="location-add"
        align="start"
        icon={<PlusIcon />}
        items={[
          { label: here, icon: <VaultIcon />, testId: "location-add-here", action: onHere },
          ...(onDropbox
            ? [
                {
                  label: "Dropbox",
                  icon: <VaultIcon cloud />,
                  testId: "location-add-dropbox",
                  action: onDropbox,
                },
              ]
            : []),
        ]}
      >
        Add location
      </Dropdown>
    </div>
  );
}
