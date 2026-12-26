import { BackIcon } from "../components/Icons";
import { useTheme } from "../hooks/useTheme";

/** What the phone's own pages (Settings, a new location) are made of. */
const BACK = 44;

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

/** Back, and the page's name centred on its line, as the note's header has it. */
export function PageHead({ title, onBack }: { title: string; onBack: () => void }) {
  const { theme } = useTheme();
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `${BACK}px 1fr ${BACK}px`,
        alignItems: "center",
        margin: "4px -12px 20px",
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
      <h1 style={{ margin: 0, fontSize: 17, fontWeight: 600, textAlign: "center" }}>{title}</h1>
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
