import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "../hooks/useTheme";
import type { NoteData } from "../types/notes";
import { cardPreview, cardTime, recentlyEdited } from "../utils/recentCards";
import { recencyOf } from "../utils/noteSort";

/** A card's height: the name, three lines of the note, and where and when. */
const CARD_H = 124;
const CARD_GAP = 10;
/** The air under the cards, before the list. */
const CARDS_END = 9;
/**
 * How much of the third card shows at rest: enough to say there is more to
 * the side, and less than a card's own edge and padding (13), so none of its
 * words show cut.
 */
const HINT = 10;
/** How often the cards' times are said again. */
const TICK_MS = 30_000;

/**
 * Home's recent notes on the phone: the notes edited last, up to six, as one
 * row of cards (name, first lines, folder and time) swiped sideways, each a
 * way to its note. Two cards show whole with a sliver of the third, whatever
 * the screen's width or the interface size: the width is the row's own, never
 * measured. A swipe carries as far as it was thrown and comes to rest on a
 * card's edge. Fewer notes, fewer cards; none, nothing. No heading, dots or
 * arrows: a card's time says why it is here and the sliver that there are
 * more. The same whichever way the list is sorted.
 *
 * The row goes back to its start when a different note becomes the newest
 * (the one just edited is then first, and would be off screen); otherwise it
 * stays where it was left, as Home's list does.
 */
export default function RecentCards({
  noteData,
  editedAt,
  onOpen,
  inset,
}: {
  noteData: NoteData;
  editedAt: Record<string, number>;
  onOpen: (id: string, event: React.MouseEvent) => void;
  /** The list's left edge, which the heading and the grid keep. */
  inset: number;
}) {
  const { theme } = useTheme();
  const { TEXT, BG } = theme;
  const ids = useMemo(() => recentlyEdited(noteData, editedAt), [noteData, editedAt]);
  const railRef = useRef<HTMLDivElement>(null);
  const newest = ids[0];
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new newest note is the trigger
  useEffect(() => {
    if (railRef.current) railRef.current.scrollLeft = 0;
  }, [newest]);
  // The cards' own clock: "Just now" must not stand for an hour. It moves
  // every half minute, and at once when the app comes back to the front.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  if (ids.length === 0) return null;
  return (
    <section
      aria-label="Recent"
      data-testid="recent-cards"
      style={{ padding: `4px 0 ${CARDS_END}px`, flexShrink: 0 }}
    >
      {/* Android draws a scrollbar over a scroller's content while it moves: not under the cards. */}
      <style>{".recent-rail::-webkit-scrollbar { display: none; }"}</style>
      <div
        ref={railRef}
        className="recent-rail"
        style={{
          display: "flex",
          gap: CARD_GAP,
          padding: `0 ${inset}px`,
          overflowX: "auto",
          // A card comes to rest on the list's left edge, never mid-card.
          scrollSnapType: "x mandatory",
          scrollPaddingLeft: inset,
          // A swipe at either end stays the row's: it never pulls the page.
          overscrollBehaviorX: "contain",
        }}
      >
        {ids.map((id) => {
          const note = noteData[id];
          const lines = cardPreview(note);
          // The folder it is in, not the path to it: the time must fit beside it.
          const where = [
            note.folder?.split("/").pop(),
            cardTime(recencyOf(id, noteData, editedAt), now),
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <button
              key={id}
              type="button"
              className="press"
              data-testid="recent-card"
              onClick={(e) => onOpen(id, e)}
              style={{
                display: "flex",
                flexDirection: "column",
                height: CARD_H,
                minWidth: 0,
                // Two cards and the sliver fill the row: its width, less the gaps, the
                // sliver and the far side's inset (which a percentage here already leaves out).
                flex: `0 0 calc((100% + ${inset}px - ${2 * CARD_GAP + HINT}px) / 2)`,
                scrollSnapAlign: "start",
                boxSizing: "border-box",
                padding: "12px 12px 10px",
                border: `1px solid ${BG.divider}`,
                borderRadius: 14,
                background: BG.editor,
                color: TEXT.primary,
                font: "inherit",
                textAlign: "left",
              }}
            >
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 600,
                  lineHeight: "20px",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: "100%",
                  color: note.title ? TEXT.primary : TEXT.muted,
                }}
              >
                {note.title || "Untitled"}
              </span>
              <span
                style={{
                  flexGrow: 1,
                  minHeight: 0,
                  marginTop: 4,
                  fontSize: 13,
                  lineHeight: "18px",
                  color: TEXT.secondary,
                  overflow: "hidden",
                  display: "-webkit-box",
                  WebkitBoxOrient: "vertical",
                  WebkitLineClamp: 3,
                  // A line per block, as the note has them.
                  whiteSpace: "pre-line",
                  overflowWrap: "anywhere",
                }}
              >
                {lines.join("\n") || " "}
              </span>
              <span
                style={{
                  marginTop: 6,
                  fontSize: 12,
                  lineHeight: "16px",
                  color: TEXT.muted,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: "100%",
                }}
              >
                {where}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
