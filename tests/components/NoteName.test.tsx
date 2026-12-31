/**
 * @vitest-environment jsdom
 */
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Note, NoteData } from "../../src/types/notes";

const state = vi.hoisted(() => ({ noteData: {} as Record<string, unknown> }));
const ctx = vi.hoisted(() => ({
  titleRef: { current: null as HTMLElement | null },
  noteDataRef: { current: {} as Record<string, unknown> },
  commitTextChange: vi.fn(),
}));
vi.mock("../../src/context/EditorContext", () => ({ useEditorContext: () => ctx }));
vi.mock("../../src/context/NoteDataContext", () => ({
  useNoteData: () => ({ noteData: state.noteData }),
}));

import NoteName from "../../src/components/NoteName";
import { ThemeProvider } from "../../src/context/ThemeContext";

const note = (title: string): Note =>
  ({ id: "n", title, folder: null, content: { title, blocks: [] } }) as Note;
/** The note as state publishes it. */
const publish = (title: string, autoName?: string) => {
  ctx.noteDataRef.current = { n: { ...note(title), ...(autoName && { autoName }) } };
  state.noteData = ctx.noteDataRef.current;
};
const onLeave = vi.fn();
const names = (props: { syncGen?: number } = {}) => (
  <ThemeProvider>
    {(["path", "page"] as const).map((place) => (
      <NoteName
        key={place}
        noteId="n"
        place={place}
        syncGen={props.syncGen ?? 0}
        onEnterNote={() => {}}
        onLeave={onLeave}
      />
    ))}
  </ThemeProvider>
);
const field = (place: string) =>
  document.querySelector(`[data-note-name="${place}"]`) as HTMLElement;
const shown = () => [field("path").textContent, field("page").textContent];

describe("NoteName", () => {
  beforeEach(() => {
    publish("Plan");
    ctx.commitTextChange.mockReset();
    onLeave.mockClear();
    ctx.commitTextChange.mockImplementation((update: (prev: NoteData) => NoteData) => {
      ctx.noteDataRef.current = update(ctx.noteDataRef.current as NoteData);
    });
  });
  afterEach(cleanup);

  it("draws one name in both places, and the page's is the note's title field", () => {
    render(names());
    expect(shown()).toEqual(["Plan", "Plan"]);
    expect(ctx.titleRef.current).toBe(field("page"));
    expect(document.querySelectorAll("[data-title]")).toHaveLength(1);
  });

  it.each(["path", "page"])(
    "typed in the %s, the other follows at the keystroke, one commit",
    (at) => {
      render(names());
      ctx.commitTextChange.mockClear();
      field(at).textContent = "Plans";
      fireEvent.input(field(at));
      expect(shown()).toEqual(["Plans", "Plans"]);
      expect(ctx.commitTextChange).toHaveBeenCalledTimes(1);
      expect((ctx.noteDataRef.current.n as Note).title).toBe("Plans");
      expect((ctx.noteDataRef.current.n as Note).content.title).toBe("Plans");
    },
  );

  it("paints a rename from elsewhere, under the caret too: the next letter would undo it", () => {
    const view = render(names());
    field("page").tabIndex = 0;
    act(() => field("page").focus());
    publish("Renamed");
    view.rerender(names());
    expect(shown()).toEqual(["Renamed", "Renamed"]);
  });

  const named = () => ctx.noteDataRef.current.n as Note;
  const type = (place: string, text: string) => {
    field(place).textContent = text;
    fireEvent.input(field(place));
  };

  it("never repaints the field for its own typing", () => {
    const view = render(names());
    field("page").tabIndex = 0;
    act(() => field("page").focus());
    type("page", "Plan ");
    const typed = field("page").firstChild;
    publish(named().title);
    view.rerender(names());
    expect(field("page").firstChild).toBe(typed);
    expect(field("page").textContent).toBe("Plan ");
  });

  it("shows the app's own name as the page's placeholder and the toolbar's text", () => {
    publish("New note 2", "New note 2");
    const view = render(names());
    expect(shown()).toEqual(["New note 2", ""]);
    // The number is the toolbar's to say: the page asks for a name.
    expect(field("page").dataset.placeholder).toBe("New note");
    expect(field("page").getAttribute("aria-placeholder")).toBe("New note");
    expect(field("path").dataset.placeholder).toBe("New note 2");
    // The number its file got, while the caret waits in the field.
    field("page").tabIndex = 0;
    act(() => field("page").focus());
    publish("New note 3", "New note 3");
    view.rerender(names());
    expect(shown()).toEqual(["New note 3", ""]);
    expect(field("page").dataset.placeholder).toBe("New note");
    expect(field("path").dataset.placeholder).toBe("New note 3");
  });

  it("a numbered name that is not the app's is a name, in full in both", () => {
    publish("New note 3");
    render(names());
    expect(shown()).toEqual(["New note 3", "New note 3"]);
  });

  it.each(["path", "page"])("typing in the %s replaces the app's name, never adds to it", (at) => {
    publish("New note", "New note");
    render(names());
    field(at).tabIndex = 0;
    act(() => field(at).focus());
    expect(field(at).textContent).toBe("");
    type(at, "N");
    expect(shown()).toEqual(["N", "N"]);
    // The same words are the user's once typed.
    type(at, "New note");
    expect(named()).toMatchObject({ title: "New note" });
    expect(named().autoName).toBeUndefined();
    expect(shown()).toEqual(["New note", "New note"]);
  });

  it("the toolbar's name comes back when the caret leaves it unnamed", () => {
    publish("New note", "New note");
    render(names());
    field("path").tabIndex = 0;
    act(() => field("path").focus());
    act(() => field("path").blur());
    expect(shown()).toEqual(["New note", ""]);
    expect(ctx.commitTextChange).not.toHaveBeenCalled();
  });

  it("a cleared name is the app's again, the first free one", () => {
    publish("Plan");
    ctx.noteDataRef.current.other = { ...note("New note"), id: "other" };
    render(names());
    type("page", "");
    expect(named()).toMatchObject({ title: "New note 2", autoName: "New note 2" });
    expect(field("path").textContent).toBe("New note 2");
    expect(field("page").dataset.placeholder).toBe("New note");
  });

  it.each(["historyUndo", "historyRedo"])(
    "a browser %s from another field never names the note",
    (inputType) => {
      publish("New note 3", "New note 3");
      render(names());
      field("path").textContent = "New note 3Shopping";
      fireEvent.input(field("path"), { inputType });
      expect(ctx.commitTextChange).not.toHaveBeenCalled();
      expect(shown()).toEqual(["New note 3", ""]);
    },
  );

  it("settles when it goes with the caret in it", () => {
    const view = render(names());
    field("page").tabIndex = 0;
    act(() => field("page").focus());
    view.unmount();
    expect(onLeave).toHaveBeenCalled();
  });

  it("hands the caret to the next note's name in the same commit, never to a later one", () => {
    const page = (id: string) => (
      <ThemeProvider>
        <NoteName key={id} noteId={id} place="page" syncGen={0} onEnterNote={() => {}} />
      </ThemeProvider>
    );
    ctx.noteDataRef.current.m = { ...note("New note"), id: "m", autoName: "New note" };
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    const view = render(page("n"));
    field("page").tabIndex = 0;
    act(() => field("page").focus());
    focus.mockClear();
    view.rerender(page("m"));
    expect(focus.mock.instances).toEqual([field("page")]);
    // Gone with nothing in its place, and a note opened later: no caret.
    field("page").tabIndex = 0;
    act(() => field("page").focus());
    view.rerender(<ThemeProvider>{null}</ThemeProvider>);
    focus.mockClear();
    return Promise.resolve().then(() => {
      view.rerender(page("n"));
      expect(focus).not.toHaveBeenCalled();
      focus.mockRestore();
    });
  });
});
