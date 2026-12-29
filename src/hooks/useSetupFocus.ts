import { type RefObject, useCallback, useEffect, useRef } from "react";
import type { NoteData } from "../types/notes";
import { placeCaret } from "../utils/domHelpers";

/** How setup ended: a choice made ("start") or × / Escape / a click outside. */
type SetupEnd = "start" | "dismiss";

interface Request {
  how: SetupEnd;
  /** Setup is saved and a frame has passed: place it as soon as the note is there. */
  due: boolean;
  /** A key has been pressed since, so a focus change may be the user's. */
  keyed: boolean;
}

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
 * Called as the dialog closes; the answer is called once setup is saved, and
 * places the caret a frame later. Choosing a folder replaces the empty app's
 * draft with a new one, and on a slow machine that one is not on screen yet:
 * the request then waits for it.
 *
 * From the call on, the user's own place wins: a press, a key typed into
 * something, or focus moved by a key ends the request. Focus that moves with
 * neither is the closing dialog handing it back (`useFocusTrap`), and does not.
 */
export function useSetupFocus({
  noteData,
  activeNote,
  noteDataRef,
  activeNoteRef,
  blockRefs,
  titleRef,
}: SetupFocusDeps) {
  const waiting = useRef<Request | null>(null);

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

  const placeIfDue = useCallback(() => {
    const request = waiting.current;
    if (request?.due && place(request.how)) waiting.current = null;
  }, [place]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each render of the notes is the signal to look again
  useEffect(placeIfDue, [noteData, activeNote, placeIfDue]);

  // On the window and before any dialog's own (`useModalEscape`), so the
  // Escape that ends setup is heard before the request it makes.
  useEffect(() => {
    const drop = () => {
      waiting.current = null;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      // A held key was pressed before; a key with nothing focused has no place to keep.
      if (e.repeat || !waiting.current) return;
      if (e.target !== document.body) drop();
      else waiting.current.keyed = true;
    };
    const onFocusIn = () => {
      if (waiting.current?.keyed) drop();
    };
    window.addEventListener("pointerdown", drop, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("focusin", onFocusIn, true);
    return () => {
      window.removeEventListener("pointerdown", drop, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("focusin", onFocusIn, true);
    };
  }, []);

  return useCallback(
    (how: SetupEnd) => {
      const request: Request = { how, due: false, keyed: false };
      waiting.current = request;
      return () => {
        requestAnimationFrame(() => {
          request.due = true;
          placeIfDue();
        });
      };
    },
    [placeIfDue],
  );
}
