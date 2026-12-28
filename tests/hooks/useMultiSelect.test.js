/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useMultiSelect } from "../../src/hooks/useMultiSelect";

afterEach(cleanup);

// Four root notes in sidebar order; no folders.
const setup = (
  notes = { a: { title: "A" }, b: { title: "B" }, c: { title: "C" }, d: { title: "D" } },
) => {
  const openNote = vi.fn();
  const hook = renderHook(() =>
    useMultiSelect({
      folderTree: [],
      sortedRootNotes: ["a", "b", "c", "d"],
      expanded: {},
      noteDataRef: { current: notes },
      openNote,
    }),
  );
  const click = (id, mods = {}) =>
    act(() =>
      hook.result.current.handleNoteClick(id, {
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        ...mods,
      }),
    );
  const selected = () => [...hook.result.current.selectedNotes].sort();
  return { openNote, click, selected };
};

describe("Shift-click ranges", () => {
  it("from the note a plain click opened", () => {
    const { openNote, click, selected } = setup();
    click("a");
    expect(openNote).toHaveBeenCalledWith("a");
    click("c", { shiftKey: true });
    expect(selected()).toEqual(["a", "b", "c"]);
    // The range is a selection; it opens nothing new.
    expect(openNote).toHaveBeenCalledTimes(1);
  });

  it("upwards as well as down", () => {
    const { click, selected } = setup();
    click("d");
    click("b", { shiftKey: true });
    expect(selected()).toEqual(["b", "c", "d"]);
  });

  it("from the note a Cmd-click added", () => {
    const { click, selected } = setup();
    click("b", { metaKey: true });
    click("d", { shiftKey: true });
    expect(selected()).toEqual(["b", "c", "d"]);
  });

  it("a plain click clears the selection and moves the anchor", () => {
    const { click, selected } = setup();
    click("a");
    click("b", { shiftKey: true });
    click("d");
    expect(selected()).toEqual([]);
    click("c", { shiftKey: true });
    expect(selected()).toEqual(["c", "d"]);
  });

  it("over the rows the sidebar shows: a draft has no row and is never selected", () => {
    const { click, selected } = setup({
      a: { title: "A" },
      b: { title: "", _draft: true },
      c: { title: "C" },
      d: { title: "D" },
    });
    click("a");
    click("c", { shiftKey: true });
    expect(selected()).toEqual(["a", "c"]);
  });
});

describe("picking, begun from a row's menu", () => {
  const notes = { a: { title: "A" }, b: { title: "B" }, c: { title: "C" }, d: { title: "D" } };
  const start = (over = {}) => {
    const openNote = vi.fn();
    const props = {
      folderTree: [{ name: "F", _path: "F", children: [], notes: ["a", "b"] }],
      sortedRootNotes: ["c", "d"],
      expanded: { F: true },
      noteData: notes,
      noteDataRef: { current: notes },
      openNote,
      activeNote: "d",
      vaultKey: "v",
      ...over,
    };
    const hook = renderHook((p) => useMultiSelect(p), { initialProps: props });
    const now = () => hook.result.current;
    return {
      now,
      openNote,
      begin: (id) => act(() => now().startSelecting(id)),
      click: (id, mods = {}) => act(() => now().handleNoteClick(id, mods)),
      update: (change) => hook.rerender({ ...props, ...change }),
      selected: () => [...now().selectedNotes].sort(),
    };
  };

  it("a plain click adds or takes away and opens nothing; the last one gone, picking goes on", () => {
    const { now, begin, click, selected, openNote } = start();
    begin("a");
    click("c");
    expect(selected()).toEqual(["a", "c"]);
    click("a");
    click("c");
    expect(selected()).toEqual([]);
    expect(now().selecting).toBe(true);
    expect(openNote).not.toHaveBeenCalled();
  });

  it("Shift-click adds the range to what is picked", () => {
    const { begin, click, selected } = start();
    begin("a");
    click("c");
    click("d", { shiftKey: true });
    expect(selected()).toEqual(["a", "c", "d"]);
  });

  it("a folder closed takes its notes out, unless a pin still shows them", () => {
    const pinsShown = ["b"];
    const { begin, click, update, selected } = start({ pinsShown });
    begin("a");
    click("b");
    click("c");
    update({ expanded: {} });
    expect(selected()).toEqual(["b", "c"]);
  });

  it("a note gone from the vault leaves the selection", () => {
    const { begin, click, update, selected } = start();
    begin("c");
    click("d");
    update({ noteData: { a: notes.a, b: notes.b, d: notes.d } });
    expect(selected()).toEqual(["d"]);
  });

  it.each([
    ["another note is opened", { activeNote: "a" }],
    ["the location changes", { vaultKey: "w" }],
    ["the sidebar is hidden", { sidebarVisible: false }],
  ])("ends when %s", (_, change) => {
    const { now, begin, update, selected } = start();
    begin("c");
    update(change);
    expect(now().selecting).toBe(false);
    expect(selected()).toEqual([]);
  });

  it("acting on a note outside it leaves it be; acting on one inside ends it", () => {
    const { now, begin, selected } = start();
    begin("c");
    act(() => now().passSelection());
    act(() => now().endSelectionOf(["d"]));
    expect(selected()).toEqual(["c"]);
    act(() => now().endSelectionOf(["c", "d"]));
    expect(now().selecting).toBe(false);
  });

  it("Escape ends it, but not from under an open menu", () => {
    const { now, begin } = start();
    begin("c");
    const menu = document.body.appendChild(document.createElement("div"));
    menu.setAttribute("role", "menu");
    const pressEscape = () =>
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
      });
    pressEscape();
    expect(now().selecting).toBe(true);
    menu.remove();
    pressEscape();
    expect(now().selecting).toBe(false);
  });
});
