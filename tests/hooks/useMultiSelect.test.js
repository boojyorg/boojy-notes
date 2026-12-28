/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useMultiSelect } from "../../src/hooks/useMultiSelect";

afterEach(cleanup);

const CMD = { metaKey: true };
const SHIFT = { shiftKey: true };
const folder = (path, notes = [], children = []) => ({
  name: path.split("/").at(-1),
  _path: path,
  notes,
  children,
});

// In sidebar order: Home (closed: h), Work (open): Work/Sub (closed: s), w ; then a, b, c, d.
const setup = (over = {}) => {
  const openNote = vi.fn();
  const toggleFolder = vi.fn();
  const notes = Object.fromEntries(
    ["h", "s", "w", "a", "b", "c", "d"].map((id) => [id, { title: id }]),
  );
  const props = {
    folderTree: [folder("Home", ["h"]), folder("Work", ["w"], [folder("Work/Sub", ["s"])])],
    sortedRootNotes: ["a", "b", "c", "d"],
    expanded: { Work: true },
    noteDataRef: { current: { ...notes, ...over.notes } },
    openNote,
    toggleFolder,
    resetKey: "vault",
  };
  const hook = renderHook((p) => useMultiSelect(p), { initialProps: props });
  /** A row by key: `n:a`, `f:Work`. */
  const click = (key, mods = {}) =>
    act(() => {
      const { handleNoteClick, handleFolderClick } = hook.result.current;
      (key.startsWith("f:") ? handleFolderClick : handleNoteClick)(key.slice(2), mods);
    });
  return {
    openNote,
    toggleFolder,
    click,
    hook,
    rerender: (next) => hook.rerender({ ...props, ...next }),
    selected: () => [...hook.result.current.selection],
  };
};

describe("Shift-click ranges", () => {
  it("from the note a plain click opened, up or down, opening nothing new", () => {
    const { openNote, click, selected } = setup();
    click("n:b");
    expect(openNote).toHaveBeenCalledWith("b");
    click("n:d", SHIFT);
    expect(selected()).toEqual(["n:b", "n:c", "n:d"]);
    click("n:a", SHIFT);
    expect(selected()).toEqual(["n:a", "n:b"]);
    expect(openNote).toHaveBeenCalledTimes(1);
  });

  it("from the row a Cmd-click added", () => {
    const { click, selected } = setup();
    click("n:b", CMD);
    click("n:d", SHIFT);
    expect(selected()).toEqual(["n:b", "n:c", "n:d"]);
  });

  it("a plain click clears the selection and moves the anchor", () => {
    const { click, selected } = setup();
    click("n:a");
    click("n:b", SHIFT);
    click("n:d");
    expect(selected()).toEqual([]);
    click("n:c", SHIFT);
    expect(selected()).toEqual(["n:c", "n:d"]);
  });

  it("from the open note once the last row clicked is forgotten", () => {
    const { openNote, click, selected, hook, rerender } = setup();
    rerender({ activeNote: "b" });
    click("n:d", SHIFT);
    expect(selected()).toEqual(["n:b", "n:c", "n:d"]);
    // A drag that went nowhere, a row's menu, Escape, a click in the note.
    act(() => hook.result.current.clearSelection());
    click("n:a", SHIFT);
    expect(selected()).toEqual(["n:a", "n:b"]);
    expect(openNote).not.toHaveBeenCalled();
    // A row clicked since still comes first.
    click("n:d", CMD);
    click("n:c", SHIFT);
    expect(selected()).toEqual(["n:c", "n:d"]);
  });

  it("with the open note not showing either, a Shift-click is a plain one", () => {
    const { openNote, click, selected, rerender } = setup();
    rerender({ activeNote: "h" });
    click("n:b", SHIFT);
    expect(selected()).toEqual([]);
    expect(openNote).toHaveBeenCalledWith("b");
  });

  it("a draft has no row and is never selected", () => {
    const { click, selected } = setup({ notes: { b: { title: "", _draft: true } } });
    click("n:a");
    click("n:c", SHIFT);
    expect(selected()).toEqual(["n:a", "n:c"]);
  });

  it("takes notes and folders in the order shown, an open folder's rows among them", () => {
    const { click, selected, toggleFolder } = setup();
    click("f:Home", CMD);
    expect(toggleFolder).not.toHaveBeenCalled();
    click("n:a", SHIFT);
    expect(selected()).toEqual(["f:Home", "f:Work", "f:Work/Sub", "n:w", "n:a"]);
  });

  it("between a folder and a note in it, from either end", () => {
    const down = setup();
    down.click("f:Work", CMD);
    down.click("n:w", SHIFT);
    expect(down.selected()).toEqual(["f:Work", "f:Work/Sub", "n:w"]);
    const up = setup();
    up.click("n:w");
    up.click("f:Work", SHIFT);
    expect(up.selected()).toEqual(["f:Work", "f:Work/Sub", "n:w"]);
    expect(up.toggleFolder).not.toHaveBeenCalled();
  });

  it("from inside a folder, the rows from there on, without the folder", () => {
    const { click, selected } = setup();
    click("f:Work/Sub", CMD);
    click("n:a", SHIFT);
    expect(selected()).toEqual(["f:Work/Sub", "n:w", "n:a"]);
  });
});

describe("folders and what they hold", () => {
  it("a plain click on a folder opens or closes it and lets the selection go", () => {
    const { click, selected, toggleFolder } = setup();
    click("n:a", CMD);
    click("f:Work");
    expect(toggleFolder).toHaveBeenCalledWith("Work");
    expect(selected()).toEqual([]);
  });

  it("a folder and a row in it are chosen and let go apart, in either order", () => {
    const { click, selected } = setup();
    click("f:Work", CMD);
    expect(selected()).toEqual(["f:Work"]);
    click("n:w", CMD);
    expect(selected()).toEqual(["f:Work", "n:w"]);
    click("f:Work", CMD);
    expect(selected()).toEqual(["n:w"]);
    click("f:Work", CMD);
    expect(selected()).toEqual(["f:Work", "n:w"]);
    click("n:w", CMD);
    expect(selected()).toEqual(["f:Work"]);
  });

  it("a row no longer showing is not selected, and another location starts with none", () => {
    const { click, selected, rerender } = setup();
    click("n:w", CMD);
    click("n:a", CMD);
    rerender({ expanded: {} });
    expect(selected()).toEqual(["n:a"]);
    // Showing again, it is not selected again.
    rerender({});
    expect(selected()).toEqual(["n:a"]);
    rerender({ resetKey: "other" });
    expect(selected()).toEqual([]);
  });
});
