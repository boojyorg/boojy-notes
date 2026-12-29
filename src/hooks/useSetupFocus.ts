import { type RefObject, useCallback, useEffect, useRef } from "react";
import type { NoteData } from "../types/notes";
import { placeCaret } from "../utils/domHelpers";

/** How setup ended: a choice made ("start") or × / Escape / a click outside. */
type SetupEnd = "start" | "dismiss";

interface SetupFocusDeps {
  noteData: NoteData;
  activeNote: string | null;
  noteDataRef: RefObject<NoteData>;
  activeNoteRef: RefObject<string | null>;
  blockRefs: RefObject<Record<string, HTMLElement | null>>;
  titleRef: RefObject<HTMLElement | null>;
}

/**
 * The caret as first-run setup ends: a choice puts it in the open note's body,
 * a dismissal in its name.
 *
 * Choosing a folder replaces the empty app's draft with a new one, and on a
 * slow machine setup is over before that one is on screen. The request then
 * waits for it, and ends unplaced if the user presses or focuses something
 * first: their place wins.
 */
export function useSetupFocus({
  noteData,
  activeNote,
  noteDataRef,
  activeNoteRef,
  blockRefs,
  titleRef,
}: SetupFocusDeps) {
  const waiting = useRef<SetupEnd | null>(null);

  const place = useCallback(
    (how: SetupEnd) => {
      const id = activeNoteRef.current;
      const note = id ? noteDataRef.current[id] : null;
      // Between two drafts: what is on screen, if anything, is on its way out.
      if (!note) return false;
      const first = note.content?.blocks?.[0];
      const el = first ? blockRefs.current[first.id] : null;
      if (how === "start" && el) {
        el.closest<HTMLElement>('[contenteditable="true"]')?.focus();
        placeCaret(el, 0);
        return true;
      }
      titleRef.current?.focus();
      return !!titleRef.current;
    },
    [activeNoteRef, noteDataRef, blockRefs, titleRef],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: each render of the notes is the signal to look again
  useEffect(() => {
    if (waiting.current && place(waiting.current)) waiting.current = null;
  }, [noteData, activeNote, place]);

  useEffect(() => {
    const drop = () => {
      waiting.current = null;
    };
    document.addEventListener("focusin", drop);
    document.addEventListener("pointerdown", drop, true);
    return () => {
      document.removeEventListener("focusin", drop);
      document.removeEventListener("pointerdown", drop, true);
    };
  }, []);

  return useCallback(
    (how: SetupEnd) => {
      requestAnimationFrame(() => {
        if (!place(how)) waiting.current = how;
      });
    },
    [place],
  );
}
