import type { ReactNode } from "react";
import Collapsible, { FOLDER_ANIM_MS } from "../components/Collapsible";
import { FoldChevronIcon } from "../components/Icons";
import { setPinnedCollapsed, usePinnedCollapsed } from "../hooks/usePinned";
import { useTheme } from "../hooks/useTheme";
import { PHONE_ROW_H } from "../constants/layout";
import { Z } from "../constants/zIndex";

// The air under Pinned, before the list's name: 20 on screen, open or folded.
const PINNED_END = 18;

/**
 * Home's two headings on the phone, between the recent cards and the list:
 * Pinned over its notes, then the storage location's name over the tree.
 * Both are one row tall with their words on the rows' own left edge, so the
 * air under each is the same.
 *
 * Pinned folds: the whole heading is the control, a small chevron after the
 * word saying which way, and its rows slide as a folder's do. Neither heading
 * shows without a pin: the name is there to tell two lists apart, and a Home
 * with one list needs no label over it.
 */
export default function HomeSections({
  pinned,
  renderPinned,
  name,
  inset,
}: {
  /** The location's pinned note ids, in order. */
  pinned: string[];
  /** A pinned note's row: the caller's to draw. */
  renderPinned: (id: string) => ReactNode;
  /** The open storage location's name. */
  name: string;
  /** The list's left edge. */
  inset: number;
}) {
  const { theme } = useTheme();
  const folded = usePinnedCollapsed();
  if (pinned.length === 0) return null;

  const heading = {
    display: "flex",
    alignItems: "center",
    gap: 4,
    width: "100%",
    height: PHONE_ROW_H,
    boxSizing: "border-box",
    padding: `0 ${inset}px`,
    border: "none",
    background: "transparent",
    font: "inherit",
    // The desktop's list label: a step quieter than a row, a step heavier.
    fontSize: 14,
    fontWeight: 500,
    color: theme.TEXT.muted,
    textAlign: "left",
    flexShrink: 0,
  } as const;

  return (
    <>
      <section
        aria-label="Pinned"
        data-testid="home-pinned"
        // Where a drag pins or reorders (hooks/pinDrop.ts).
        data-pin-zone=""
        style={{ flexShrink: 0 }}
      >
        <button
          type="button"
          data-testid="home-pinned-toggle"
          aria-expanded={!folded}
          onClick={() => setPinnedCollapsed(!folded)}
          style={heading}
        >
          Pinned
          <span
            aria-hidden="true"
            style={{
              display: "flex",
              transform: `rotate(${folded ? -90 : 0}deg)`,
              transition: `transform ${FOLDER_ANIM_MS}ms ease`,
            }}
          >
            <FoldChevronIcon size={14} />
          </span>
        </button>
        <Collapsible open={!folded}>{pinned.map(renderPinned)}</Collapsible>
        <div aria-hidden="true" data-testid="home-pinned-gap" style={{ height: PINNED_END }} />
      </section>
      <div
        data-testid="home-location-name"
        className="sidebar-section-header"
        data-drop-root="name"
        style={heading}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {name}
        </span>
      </div>
    </>
  );
}

/**
 * The way out of a folder while a finger carries something from inside one:
 * a bar over the top of the list that means the location itself. The
 * desktop's location row stays at its list's top for this; Home's name
 * scrolls away, or is not there at all without a pin. It is drawn over the
 * list, so nothing moves under the finger, and shown by GlobalStyles alone.
 */
export function RootDropBar({ name, inset }: { name: string; inset: number }) {
  const { theme } = useTheme();
  return (
    <div
      aria-hidden="true"
      data-testid="root-drop-bar"
      className="root-drop-bar sidebar-section-header"
      data-drop-root="bar"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        zIndex: Z.BASE,
        alignItems: "center",
        height: PHONE_ROW_H,
        boxSizing: "border-box",
        padding: `0 ${inset}px`,
        background: theme.BG.standard,
        borderBottom: `1px solid ${theme.BG.divider}`,
        fontSize: 14,
        fontWeight: 500,
        color: theme.TEXT.secondary,
      }}
    >
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        Move to {name}
      </span>
    </div>
  );
}
