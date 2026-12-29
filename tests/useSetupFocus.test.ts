import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSetupFocus } from "../src/hooks/useSetupFocus";
import type { NoteData } from "../src/types/notes";

/** The note as the editor draws it: a name and a body of one empty paragraph. */
function draw(id: string) {
  document.body.innerHTML = `<div id="title" contenteditable="true" tabindex="0"></div>
    <div id="editor" contenteditable="true" tabindex="0"><p id="${id}-p"><br></p></div>
    <input id="other" />`;
}
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const draft = (id: string) =>
  ({
    [id]: {
      id,
      title: "",
      folder: null,
      content: { blocks: [{ id: `${id}-p`, type: "p", text: "" }] },
    },
  }) as unknown as NoteData;

function setup() {
  const refs = {
    noteDataRef: { current: {} as NoteData },
    activeNoteRef: { current: null as string | null },
    blockRefs: { current: {} as Record<string, HTMLElement | null> },
    titleRef: { current: null as HTMLElement | null },
  };
  const hook = renderHook(
    (p: { noteData: NoteData; activeNote: string | null }) => {
      refs.activeNoteRef.current = p.activeNote;
      return useSetupFocus({ ...p, ...refs });
    },
    { initialProps: { noteData: {} as NoteData, activeNote: null as string | null } },
  );
  const open = (id: string) => {
    draw(id);
    refs.noteDataRef.current = draft(id);
    refs.blockRefs.current = { [`${id}-p`]: $(`${id}-p`) };
    refs.titleRef.current = $("title");
    hook.rerender({ noteData: refs.noteDataRef.current, activeNote: id });
  };
  const end = (how: "start" | "dismiss") => {
    act(() => hook.result.current(how));
    act(() => vi.advanceTimersToNextFrame());
  };
  return { open, end, refs };
}

describe("useSetupFocus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<input id="other" />';
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("places the caret a frame later when the note is there", () => {
    const h = setup();
    h.open("a");
    h.end("start");
    expect(document.activeElement).toBe($("editor"));
  });

  it("waits for a note that is not on screen yet, then places it once", () => {
    const h = setup();
    h.end("start");
    expect(document.activeElement).toBe(document.body);
    h.open("b");
    expect(document.activeElement).toBe($("editor"));
    expect($("b-p").contains(getSelection()?.anchorNode ?? null)).toBe(true);
    h.open("c");
    expect(document.activeElement).toBe(document.body);
  });

  it("never lands in a draft the switch has already dropped", () => {
    const h = setup();
    h.open("old");
    h.refs.noteDataRef.current = {};
    h.end("start");
    expect(document.activeElement).toBe(document.body);
    h.open("new");
    expect(document.activeElement).toBe($("editor"));
  });

  it("a dismissal waits for the name", () => {
    const h = setup();
    h.end("dismiss");
    h.open("b");
    expect(document.activeElement).toBe($("title"));
  });

  it.each(["focus", "press"])("a %s by the user while it waits ends it", (what) => {
    const h = setup();
    h.end("start");
    if (what === "focus") $("other").focus();
    else document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    h.open("b");
    expect(document.activeElement).not.toBe($("editor"));
  });
});
