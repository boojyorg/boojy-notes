// The editor's vertical rhythm: body type and the space each kind of block
// keeps around itself. One blank line between blocks is structure, not a row
// (utils/markdown.js), so every gap on screen comes from here, never from how
// many blank lines a file happens to hold.
//
// A few levers, the rest derived, so one change moves every level together.
// The dev spacing panel (dev/RhythmTweaker.jsx, `?tweak`) lays live values
// over these through `setRhythm`; a judged value comes back here.
import { useSyncExternalStore } from "react";
import { isPhone } from "../utils/platform";

export interface Rhythm {
  /** Body text size in px, for every text block. */
  bodySize: number;
  /** Line height of a paragraph, list row and quote. */
  lineHeight: number;
  /** Space between two paragraphs: Enter. A soft break is line height alone. */
  paragraphGap: number;
  /** Space above an H2; the other levels are scaled from it. */
  headingAbove: number;
  /** Space below an H2, before the text it heads. */
  headingBelow: number;
  /** Space above and below a code block, table or callout. */
  blockGap: number;
  /**
   * Space inside a code block above its first line and below its last. The hover
   * toolbar (language, copy) has no row of its own: it stands on the first line,
   * at its right, and leaves while you type there.
   */
  codePadTop: number;
  codePadBottom: number;
  /** The same for a diagram, whose top keeps the toolbar a row above the drawing. */
  diagramPad: number;
  /**
   * The longest a line of text gets, in ems of the body size, so it holds the
   * same number of characters at any body size and any interface size (the
   * UI scale enlarges text and column together). The window decides how close
   * a line gets to it; the column is centred and the margins take the rest.
   */
  measure: number;
  /** The note's name at the top of the page, at a 15px body. */
  titleSize: number;
  /** Air between the chrome row and the name's line. */
  titleAbove: number;
  /** Between the name and the note's first block: a heading, or anything else. */
  titleToHeading: number;
  titleToText: number;
}

/** Judged against Obsidian and Notion: more above a heading floats it away,
 *  less sits it on its own text. */
export const DEFAULT_RHYTHM: Rhythm = {
  bodySize: 15,
  // A phone's narrow column reads closer: 1.6 beside Notion and Obsidian's 1.5.
  lineHeight: isPhone ? 1.6 : 1.7,
  paragraphGap: 10,
  headingAbove: 28,
  headingBelow: 8,
  blockGap: 16,
  codePadTop: 14,
  codePadBottom: 14,
  diagramPad: 26,
  measure: 43,
  // The step H1 takes over H2, taken again. The name's first line is centred on
  // the sidebar's location row as it stands with nothing pinned.
  // The phone's is smaller and closer, for a narrow column and a keyboard under it.
  titleSize: isPhone ? 28 : 36,
  titleAbove: isPhone ? 14 : 41.5,
  titleToHeading: isPhone ? 24 : 32,
  titleToText: isPhone ? 18 : 24,
};

/** Heading type at a 15px body: size, weight, line height, tracking. */
const HEADING_TYPE = {
  h1: { fontSize: 28, fontWeight: 700, lineHeight: 1.3, letterSpacing: "-0.4px" },
  h2: { fontSize: 22, fontWeight: 600, lineHeight: 1.35, letterSpacing: "-0.2px" },
  h3: { fontSize: 20, fontWeight: 600, lineHeight: 1.35 },
  h4: { fontSize: 18, fontWeight: 600, lineHeight: 1.35 },
  h5: { fontSize: 16.5, fontWeight: 600, lineHeight: 1.35 },
  h6: { fontSize: 15, fontWeight: 700, lineHeight: 1.4 },
} as const;

export type HeadingType = keyof typeof HEADING_TYPE;

export const isHeadingType = (type: string): type is HeadingType => type in HEADING_TYPE;

/**
 * A heading's type and margins. Much more space above than below, so a heading
 * reads as the start of what follows it. H1 takes a step more than H2, H3 a
 * quarter less, H4–H6 a little less again; sizes follow the body size.
 */
export function headingStyle(type: HeadingType, r: Rhythm) {
  const base = HEADING_TYPE[type];
  const above =
    type === "h1"
      ? r.headingAbove + 8
      : type === "h2"
        ? r.headingAbove
        : type === "h3"
          ? Math.round(r.headingAbove * 0.75)
          : Math.round(r.headingAbove * 0.625);
  const below =
    type === "h1"
      ? r.headingBelow + 4
      : type === "h2"
        ? r.headingBelow
        : Math.max(2, Math.round(r.headingBelow * 0.75));
  return {
    ...base,
    fontSize: Math.round(((base.fontSize * r.bodySize) / 15) * 2) / 2,
    margin: `${above}px 0 ${below}px`,
  };
}

/**
 * The name at the top of the page, over a note whose first block is `first`.
 * `largeType` is the phone's interface size as a factor of its 100%: above that the
 * name grows at half the text's rate, or a long one would fill the screen.
 */
export function noteNameStyle(r: Rhythm, first = "p", largeType = 1) {
  const ease = largeType > 1 ? (1 + largeType) / (2 * largeType) : 1;
  const fontSize = Math.round(((r.titleSize * r.bodySize) / 15) * ease * 2) / 2;
  return {
    fontSize,
    fontWeight: 700,
    lineHeight: `${Math.round(fontSize * 1.22)}px`,
    letterSpacing: "-0.013em",
    overflowWrap: "anywhere",
    whiteSpace: "pre-wrap",
    margin: `0 0 ${isHeadingType(first) ? r.titleToHeading : r.titleToText}px`,
  } as const;
}

let current: Rhythm = DEFAULT_RHYTHM;
const listeners = new Set<() => void>();

/** Lay values over the defaults (the dev panel); null restores them. */
export function setRhythm(next: Partial<Rhythm> | null): void {
  current = next ? { ...DEFAULT_RHYTHM, ...next } : DEFAULT_RHYTHM;
  for (const listener of listeners) listener();
}

export const getRhythm = (): Rhythm => current;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The rhythm in force; re-renders when the dev panel changes it. */
export function useRhythm(): Rhythm {
  return useSyncExternalStore(subscribe, getRhythm, getRhythm);
}
