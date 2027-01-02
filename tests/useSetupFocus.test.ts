import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSetupFocus } from "../src/hooks/useSetupFocus";
import type { NoteData } from "../src/types/notes";

/** The note as the editor draws it: a name and a body. */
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
      _draft: true,
      content: { blocks: [{ id: `${id}-p`, type: "p", text: "" }] },
    },
  }) as unknown as NoteData;

function setup() {
  const refs = {
    noteDataRef: { current: {} as NoteData },
    activeNoteRef: { current: null as string | null },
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
    refs.titleRef.current = $("title");
    hook.rerender({ noteData: refs.noteDataRef.current, activeNote: id });
  };
  /** Setup ends, `saving` runs while it is being saved, `saved` before the frame after. */
  const end = ({ saving = () => {}, saved = () => {} } = {}) => {
    const place = hook.result.current();
    saving();
    act(() => place());
    saved();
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
    h.end();
    expect(document.activeElement).toBe($("title"));
  });

  it("leaves the name of a note that holds something alone", () => {
    const h = setup();
    h.open("a");
    delete h.refs.noteDataRef.current.a._draft;
    h.end();
    expect(document.activeElement).not.toBe($("title"));
    // And it is settled: a draft opened later is not its to take.
    h.open("b");
    expect(document.activeElement).not.toBe($("title"));
  });

  it("waits for a note that is not on screen yet, then places it once", () => {
    const h = setup();
    h.end();
    expect(document.activeElement).toBe(document.body);
    h.open("b");
    expect(document.activeElement).toBe($("title"));
    h.open("c");
    expect(document.activeElement).toBe(document.body);
  });

  it("never lands in a draft the switch has already dropped", () => {
    const h = setup();
    h.open("old");
    h.refs.noteDataRef.current = {};
    h.end();
    expect(document.activeElement).toBe(document.body);
    h.open("new");
    expect(document.activeElement).toBe($("title"));
  });

  const key = (target: HTMLElement, init: KeyboardEventInit) =>
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
  const acts: [string, () => void][] = [
    ["press", () => $("other").dispatchEvent(new Event("pointerdown", { bubbles: true }))],
    [
      "Tab",
      () => {
        key(document.body, { key: "Tab" });
        $("other").focus();
      },
    ],
    [
      "typing in a field that was handed the focus",
      () => {
        $("other").focus();
        key($("other"), { key: "a" });
      },
    ],
  ];

  describe.each(acts)("a user's %s wins", (_name, userActs) => {
    it("while setup is saved", () => {
      const h = setup();
      h.open("a");
      h.end({ saving: userActs });
      expect(document.activeElement).not.toBe($("title"));
    });

    it("before the first frame", () => {
      const h = setup();
      h.open("a");
      h.end({ saved: userActs });
      expect(document.activeElement).not.toBe($("title"));
    });

    it("while the note is waited for", () => {
      const h = setup();
      h.end();
      userActs();
      h.open("b");
      expect(document.activeElement).not.toBe($("title"));
    });
  });

  it("focus the closing dialog hands back is not the user's", () => {
    const h = setup();
    h.open("a");
    h.end({ saving: () => $("other").focus() });
    expect(document.activeElement).toBe($("title"));
  });

  it("a held key, or one typed with nothing focused, keeps the request", () => {
    const h = setup();
    h.open("a");
    h.end({
      saving: () => {
        $("other").focus();
        key($("other"), { key: "Escape", repeat: true });
        $("other").blur();
        key(document.body, { key: "a" });
      },
    });
    expect(document.activeElement).toBe($("title"));
  });
});
