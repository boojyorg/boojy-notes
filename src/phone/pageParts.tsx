import { useEffect, useRef, useState } from "react";
import { useTheme } from "../hooks/useTheme";
import { BackIcon } from "../components/Icons";
import { NAV_BAR_H, STATUS_BAR_H } from "../utils/uiScale";

/** What the phone's own pages (Settings, a new location) are made of. */
const BACK = 44;
const PAGE_SIDE = 20;
const HEAD_TOP = 4;
const HEAD_GAP = 20;
/** What `PageHead` takes below the status bar, the room under it included. */
export const PAGE_HEAD_H = HEAD_TOP + BACK + HEAD_GAP;
/** A page's padding. None at the top: `PageHead` clears the status bar, so nothing shows above it. */
export const PAGE_PADDING = `0 ${PAGE_SIDE}px calc(${NAV_BAR_H} + 16px)`;

type Theme = ReturnType<typeof useTheme>["theme"];

/** A row of the page: a glyph, what it says, and room for its chevron. */
export const rowStyle = ({ TEXT, BG }: Theme) =>
  ({
    display: "flex",
    alignItems: "center",
    gap: 14,
    width: "100%",
    minHeight: 56,
    boxSizing: "border-box",
    padding: "10px 12px 10px 16px",
    border: `1px solid ${BG.divider}`,
    borderRadius: 14,
    background: BG.editor,
    color: TEXT.primary,
    font: "inherit",
    textAlign: "left",
  }) as const;

/** Back, and the page's name (if it is not the page's own to say) centred on its line, as the note's header has it.
 *  It stays at the top while the page scrolls beneath it, with a line under it
 *  once it does. A direct child of the page, whose scrolling it reads. */
export function PageHead({ title, onBack }: { title?: string; onBack: () => void }) {
  const { theme } = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const page = ref.current?.parentElement;
    if (!page) return;
    const read = () => setScrolled(page.scrollTop > 0);
    read();
    page.addEventListener("scroll", read, { passive: true });
    return () => page.removeEventListener("scroll", read);
  }, []);
  return (
    <div
      ref={ref}
      style={{
        position: "sticky",
        top: 0,
        zIndex: 1,
        display: "grid",
        gridTemplateColumns: `${BACK}px 1fr ${BACK}px`,
        alignItems: "center",
        margin: `0 -${PAGE_SIDE}px ${HEAD_GAP}px`,
        padding: `calc(${STATUS_BAR_H} + ${HEAD_TOP}px) 8px 0`,
        background: theme.BG.standard,
        boxShadow: scrolled ? `0 1px ${theme.BG.divider}` : "none",
        flexShrink: 0,
      }}
    >
      <button
        type="button"
        aria-label="Back"
        onClick={onBack}
        style={{
          width: BACK,
          height: BACK,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          border: "none",
          background: "transparent",
          color: theme.TEXT.primary,
        }}
      >
        <BackIcon />
      </button>
      {title && (
        <h1 style={{ margin: 0, fontSize: 17, fontWeight: 600, textAlign: "center" }}>{title}</h1>
      )}
    </div>
  );
}

/** What a page tells, name over value, in one card; a long value wraps and is never cut. */
export function Facts({ facts }: { facts: [string, string][] }) {
  const { BG, TEXT } = useTheme().theme;
  return (
    <dl
      style={{
        margin: "0 0 20px",
        flexShrink: 0,
        border: `1px solid ${BG.divider}`,
        borderRadius: 14,
        background: BG.editor,
      }}
    >
      {facts.map(([name, value], i) => (
        <div
          key={name}
          style={{
            padding: "12px 16px",
            borderTop: i ? `1px solid ${BG.divider}` : undefined,
            overflowWrap: "anywhere",
          }}
        >
          <dt style={{ fontSize: 14, lineHeight: "20px", color: TEXT.muted }}>{name}</dt>
          <dd style={{ margin: 0 }}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
