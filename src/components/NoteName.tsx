import {
  type ClipboardEvent,
  type CSSProperties,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { LABEL_PAD_X } from "../constants/layout";
import { useEditorContext } from "../context/EditorContext";
import { useNoteData } from "../context/NoteDataContext";
import { useTheme } from "../hooks/useTheme";
import type { Note, NoteData } from "../types/notes";
import { AUTO_NAME, autoNameIn, isAutoNamed } from "../utils/autoName";
import {
  caretRect,
  getCaretOffset,
  nameFields,
  placeCaret,
  titleFieldText,
} from "../utils/domHelpers";
import { settleTypedSpaces } from "../utils/inlineFormatting";
import { isPhone } from "../utils/platform";
import { fromTouch } from "../utils/touch";
import { CHROME_BOX, CHROME_TOP } from "./EditorChrome";
import { NAME_WEIGHT, PATH_FONT } from "./NotePath";

/**
 * The note's name, which is its filename: a field in the chrome row (`path`)
 * and a large one that scrolls with the note (`page`). Never a block, so nothing
 * of it reaches the Markdown.
 *
 * Both commit the same title through the same `commitTextChange`, so there is one
 * rename and one write. The field being typed in is ahead of state; it paints the
 * other at the keystroke, and each paints itself from the latest text whenever the
 * title changes elsewhere (the filename a write answered with, a rename in the
 * sidebar or outside the app, an undo), the one holding the caret too.
 *
 * A name the app gave (`utils/autoName`) is the field's placeholder, never its
 * text, so what is typed replaces it: always on the page, and in the chrome row
 * while the caret is there (at rest that row shows it as any name). A name
 * cleared is the app's again. The phone gives none: its unnamed note is blank, and
 * both fields ask with the same faint words.
 */

interface EditorNameContext {
  titleRef: RefObject<HTMLElement | null>;
  noteDataRef: RefObject<NoteData>;
  commitTextChange: (updater: (prev: NoteData) => NoteData) => void;
}

interface NoteNameProps {
  noteId: string;
  place: "path" | "page";
  /** Bumped when a note is repainted from state: an undo, a redo. */
  syncGen: number;
  /** Enter, or down past the last line: the caret goes into the note. */
  onEnterNote: () => void;
  /** The caret has left the name, which can now take the file's. */
  onLeave?: () => void;
  style?: CSSProperties;
}

/** The page's field left with the caret in it, and the next one takes it. */
let caretHandedOn = false;

/** What the field holds for `note`. */
const textFor = (el: HTMLElement, note: Note) =>
  isAutoNamed(note) && (el.dataset.noteName === "page" || document.activeElement === el)
    ? ""
    : note.title;

/** Draws `note`'s name in the field: its text, or the placeholder over an empty one. */
function paint(el: HTMLElement, note: Note) {
  const text = textFor(el, note);
  if ((el.textContent ?? "") === text && el.firstChild) return;
  if (text === "") el.innerHTML = "<br>";
  else el.textContent = text;
}

/**
 * The page asks for a name, so its placeholder is the plain words whatever number the
 * file got; the row's is the file's whole name, as it reads there at rest.
 */
function setPlaceholder(el: HTMLElement, note: Note) {
  const numbered = el.dataset.noteName === "path" && isAutoNamed(note);
  const name = numbered ? note.title : AUTO_NAME;
  el.dataset.placeholder = name;
  el.setAttribute("aria-placeholder", name);
}

/** The name is one line: of what is pasted, the first line with text on it. */
const firstLine = (text: string) => (text.split(/\r?\n/).find((l) => l.trim() !== "") ?? "").trim();

/** Whether the caret is on the field's last line: a page name wraps. */
function onLastLine(el: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return true;
  const caret = caretRect(sel.getRangeAt(0), el);
  return caret.bottom > el.getBoundingClientRect().bottom - caret.height / 2;
}

export default function NoteName({
  noteId,
  place,
  syncGen,
  onEnterNote,
  onLeave,
  style,
}: NoteNameProps) {
  const { titleRef, noteDataRef, commitTextChange } =
    useEditorContext() as unknown as EditorNameContext;
  const { noteData } = useNoteData() as { noteData: NoteData };
  const { theme } = useTheme();
  const { BG, TEXT } = theme;
  // The page's is the one the app means by "the note's name": where a new note's caret goes.
  const onPage = place === "page";
  const ref = useRef<HTMLDivElement>(null);
  const { title, autoName } = noteData[noteId] ?? {};

  const painted = useRef({ noteId, syncGen });
  /** The title as last typed in this field: any other is from elsewhere. */
  const typedTitle = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `title` and `autoName` are the signal; the keystroke ref, ahead of it, is what is painted
  useLayoutEffect(() => {
    const el = ref.current;
    const note = noteDataRef.current?.[noteId];
    if (!el || !note) return;
    setPlaceholder(el, note);
    const repaint = painted.current.syncGen !== syncGen || painted.current.noteId !== noteId;
    painted.current = { noteId, syncGen };
    const focused = document.activeElement === el;
    // Its own typing is there already. A rename made elsewhere is shown under the
    // caret too: left with the old name, the next letter would rename it back.
    if (focused && !repaint && note.title === typedTitle.current) return;
    // A repaint under the caret would throw it to the start of the name.
    const caret = focused ? getCaretOffset(el) : -1;
    paint(el, note);
    if (caret >= 0) placeCaret(el, Math.min(caret, textFor(el, note).length));
  }, [noteId, title, autoName, syncGen, noteDataRef]);

  // The page's field is a new one for each note. Another note opened by key with
  // the caret in this one (⌘N, Back) has the caret in its name at once: left to
  // a timer, the first letters typed went nowhere. Not the phone's: it would
  // bring the keyboard up over a note only opened.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it takes the last one's place
  useLayoutEffect(() => {
    const el = ref.current;
    if (!onPage || !el || isPhone) return;
    if (caretHandedOn) {
      el.focus({ preventScroll: true });
      placeCaret(el, el.textContent?.length ?? 0, { reveal: false });
    }
    caretHandedOn = false;
    return () => {
      caretHandedOn = document.activeElement === el;
      // Only to a field that arrives in this same commit.
      queueMicrotask(() => {
        caretHandedOn = false;
      });
    };
  }, []);

  // A field unmounted under the caret (another note opened by key) has no blur.
  const leave = useRef(onLeave);
  leave.current = onLeave;
  const focused = useRef(false);
  useEffect(
    () => () => {
      if (focused.current) leave.current?.();
      focused.current = false;
    },
    [],
  );

  // What an Android keyboard sends that no key or paste event says: its clipboard
  // is one insertText holding every line, and an Enter it is still composing with
  // is a new paragraph.
  const enter = useRef(onEnterNote);
  enter.current = onEnterNote;
  useEffect(() => {
    const el = ref.current;
    if (!isPhone || !el) return;
    const onBeforeInput = (e: InputEvent) => {
      const newLine = e.inputType === "insertParagraph" || e.inputType === "insertLineBreak";
      const lines = e.inputType === "insertText" && !!e.data?.includes("\n");
      if (!newLine && !lines) return;
      e.preventDefault();
      if (newLine) enter.current();
      else document.execCommand("insertText", false, firstLine(e.data ?? ""));
    };
    el.addEventListener("beforeinput", onBeforeInput);
    return () => el.removeEventListener("beforeinput", onBeforeInput);
  }, []);

  const onInput = (e: FormEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    // The browser's own undo, sent to another field (the sidebar's rename), can
    // reach back to an edit made here, in another note's name. The app's undo
    // never comes this way, so the field is put back as the note has it.
    const { inputType } = e.nativeEvent as InputEvent;
    if (!isPhone && (inputType === "historyUndo" || inputType === "historyRedo")) {
      const note = noteDataRef.current[noteId];
      if (note) paint(el, note);
      return;
    }
    const typed = titleFieldText(el);
    if (typed === "" && !onPage) el.setAttribute("data-placeholder-floor", "");
    commitTextChange((prev: NoteData) => {
      const { autoName: _was, ...note } = prev[noteId];
      const auto =
        typed.trim() === "" && !isPhone ? autoNameIn(prev, note.folder ?? null, noteId) : undefined;
      // A space Chromium typed as U+00A0 would reach the file's name.
      const next = auto ?? settleTypedSpaces(typed, note.title);
      return {
        ...prev,
        [noteId]: {
          ...note,
          title: next,
          ...(auto && { autoName: auto }),
          content: { ...note.content, title: next },
        },
      };
    });
    const now = noteDataRef.current[noteId];
    typedTitle.current = now.title;
    for (const field of nameFields() as NodeListOf<HTMLElement>) {
      setPlaceholder(field, now);
      if (field !== el) paint(field, now);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // An Enter the keyboard is composing with is its own.
    if (isPhone && e.nativeEvent.isComposing) return;
    const down = e.key === "ArrowDown" && !e.shiftKey && (!onPage || onLastLine(e.currentTarget));
    if (e.key !== "Enter" && !down) return;
    e.preventDefault();
    onEnterNote();
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const line = firstLine(e.clipboardData.getData("text/plain"));
    if (line) document.execCommand("insertText", false, line);
  };

  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    focused.current = true;
    if (onPage) return;
    const el = e.currentTarget;
    const note = noteDataRef.current?.[noteId];
    if (note) paint(el, note);
    // The placeholder's width holds under the caret from the moment the
    // placeholder has shown in this editing session (a new note, a name cleared
    // and retyped) until the caret leaves, so a short name typed over it never
    // snaps the pill narrow and re-centres the path per letter. A rename that
    // never empties follows its text, as a rename field should. GlobalStyles
    // reads it.
    if (titleFieldText(el) === "") el.setAttribute("data-placeholder-floor", "");
    // Truncation is a display concern: editing reveals the whole name.
    el.style.background = BG.surface;
    el.style.textOverflow = "clip";
    el.style.overflowX = "auto";
  };

  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    focused.current = false;
    const el = e.currentTarget;
    if (!onPage) {
      el.removeAttribute("data-placeholder-floor");
      el.style.background = "transparent";
      el.style.textOverflow = "ellipsis";
      el.style.overflowX = "hidden";
      const note = noteDataRef.current?.[noteId];
      if (note) paint(el, note);
    }
    // The name takes the filename the write answered with, now.
    onLeave?.();
  };

  const hover = (on: boolean) => (e: MouseEvent<HTMLDivElement>) => {
    if (onPage || (on && fromTouch(e)) || document.activeElement === e.currentTarget) return;
    e.currentTarget.style.background = on ? BG.surface : "transparent";
  };

  const pathStyle: CSSProperties = {
    // In the path band the name's box is its text, and the hover pill's
    // padding is pulled back out with a negative margin so the path centres
    // on the letters, not on the pill.
    ...PATH_FONT,
    fontWeight: NAME_WEIGHT,
    margin: `0 ${-LABEL_PAD_X}px`,
    // A finger tall on the phone.
    padding: `${isPhone ? (CHROME_BOX - 20) / 2 : 0}px ${LABEL_PAD_X}px`,
    borderRadius: 4,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    // min-width is the stylesheet's: 0, or the placeholder's width while the
    // field is empty (GlobalStyles).
    flex: "1 1 auto",
    // The shadow is the unnamed field's ground beyond its box (GlobalStyles):
    // it leaves on the background's clock.
    transition:
      "background var(--motion-fast), color var(--motion-fast), box-shadow var(--motion-fast)",
  };

  return (
    <div
      ref={(el) => {
        ref.current = el;
        if (onPage) titleRef.current = el;
      }}
      contentEditable
      suppressContentEditableWarning
      data-note-name={place}
      data-title={onPage ? true : undefined}
      role="textbox"
      aria-label={onPage ? "Note title" : "Name in toolbar"}
      // Android's Enter reads Next: it goes on to the text.
      enterKeyHint={isPhone ? "next" : undefined}
      onInput={onInput}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onFocus={onFocus}
      onBlur={onBlur}
      onMouseEnter={hover(true)}
      onMouseLeave={hover(false)}
      style={{
        color: TEXT.primary,
        outline: "none",
        position: "relative",
        cursor: "text",
        ...(onPage
          ? // Clear of the sticky row when it is brought back into view.
            { scrollMarginTop: CHROME_TOP + CHROME_BOX + 16, ...style }
          : pathStyle),
      }}
    />
  );
}
