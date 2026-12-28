/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

import { useSidebarDrag } from "../../src/hooks/useSidebarDrag";

// jsdom lays nothing out, so the tests say where each element is, and
// `elementFromPoint` (which the drag reads its destination from) answers from
// that: the element placed last that holds the point, as if drawn on top.
let placed = [];
const place = (el, top, height = 28, left = 0, width = 240) => {
  const rect = { top, bottom: top + height, height, left, right: left + width, width };
  el.getBoundingClientRect = () => rect;
  placed = placed.filter(([p]) => p !== el);
  placed.push([el, rect]);
  return el;
};
const under = (x, y) =>
  placed.findLast(
    ([el, r]) => el.isConnected && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
  )?.[0] ?? null;

const row = (attrs, top, parent) => {
  const el = document.createElement("div");
  Object.assign(el.dataset, attrs);
  parent.append(el);
  return place(el, top);
};

let moveItems;
let setFolderOpen;
let notes;

const mountWith = (scroller, extra = {}) =>
  renderHook(() =>
    useSidebarDrag({
      noteDataRef: { current: notes },
      moveItems,
      setFolderOpen,
      sidebarScrollRef: { current: scroller },
      selectionRef: { current: new Set() },
      clearSelectionRef: { current: null },
      ...extra,
    }),
  );

const pressOn = (result, target, y, pointerType = "mouse") =>
  act(() =>
    result.current.handleSidebarPointerDown({
      button: 0,
      target,
      clientX: 20,
      clientY: y,
      pointerType,
      preventDefault: () => {},
    }),
  );
const moveTo = (y, x = 20) =>
  act(() => {
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: y }));
  });
const release = () =>
  act(() => {
    window.dispatchEvent(new MouseEvent("pointerup"));
  });
const lit = () => document.querySelector("[data-drop-target]");

beforeEach(() => {
  vi.useFakeTimers();
  placed = [];
  document.elementFromPoint = under;
  moveItems = vi.fn();
  setFolderOpen = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  delete document.elementFromPoint;
  document.body.innerHTML = "";
  document.body.className = "";
});

describe("useSidebarDrag in the sidebar", () => {
  let zone;
  let rootRow;
  let scroller;
  let work;
  let archive;
  let plan;
  let inWork;

  beforeEach(() => {
    notes = {
      n1: { id: "n1", title: "Plan", folder: null },
      n2: { id: "n2", title: "Brief", folder: "Work" },
      n3: { id: "n3", title: "Ideas", folder: null },
    };
    zone = document.createElement("div");
    zone.dataset.dropZone = "";
    document.body.append(zone);
    place(zone, 0, 430);
    rootRow = row({ dropRoot: "true" }, 0, zone);
    scroller = document.createElement("div");
    scroller.setAttribute("role", "tree");
    zone.append(scroller);
    place(scroller, 30, 400);
    work = row({ folderPath: "Work" }, 40, scroller);
    work.setAttribute("aria-expanded", "true");
    inWork = row({ noteId: "n2" }, 70, scroller);
    archive = row({ folderPath: "Work/Archive" }, 100, scroller);
    archive.setAttribute("aria-expanded", "false");
    plan = row({ noteId: "n1" }, 130, scroller);
    row({ noteId: "n3" }, 160, scroller);
  });

  const lift = (result, el = plan, y = 140) => {
    pressOn(result, el, y);
    moveTo(y + 10);
  };

  // Finder's, Notion's and Obsidian's rule: a mouse press lifts the row once
  // it has moved, with no hold.
  it("a mouse press lifts the row as soon as it has moved 5px, with no hold", () => {
    const { result } = mountWith(scroller);
    pressOn(result, plan, 140);
    moveTo(143);
    expect(result.current.sidebarDrag.current.active).toBe(false);
    moveTo(50);
    expect(result.current.sidebarDrag.current.active).toBe(true);
    // The destination is read on the move that lifted it.
    expect(lit()).toBe(work);
    act(() => result.current.cancelSidebarDrag());
  });

  it("a mouse press held still never lifts, and its release is an ordinary click", () => {
    const { result } = mountWith(scroller);
    pressOn(result, plan, 140);
    act(() => vi.advanceTimersByTime(2000));
    expect(result.current.sidebarDrag.current.active).toBe(false);
    release();
    expect(moveItems).not.toHaveBeenCalled();
  });

  it("touch keeps the hold: moving first is a scroll, holding then moving drags", () => {
    const { result } = mountWith(scroller);
    pressOn(result, plan, 140, "touch");
    moveTo(170);
    act(() => vi.advanceTimersByTime(400));
    expect(result.current.sidebarDrag.current.active).toBe(false);

    pressOn(result, plan, 140, "touch");
    act(() => vi.advanceTimersByTime(400));
    expect(result.current.sidebarDrag.current.active).toBe(true);
    act(() => result.current.cancelSidebarDrag());
  });

  it("the label travels below and to the right of the pointer, measured inside the UI scale", () => {
    document.body.currentCSSZoom = 1.25;
    const { result } = mountWith(scroller);
    lift(result);
    moveTo(200, 100);
    const label = document.querySelector(".sidebar-drag-label");
    expect(label.textContent).toBe("Plan");
    // (100 + 14) / 1.25, (200 + 12) / 1.25
    expect(label.style.transform).toBe("translate(91.2px, 169.6px)");
    act(() => result.current.cancelSidebarDrag());
    delete document.body.currentCSSZoom;
  });

  it("a drop on a folder row moves the note into it, with no reveal: the eye is already there", () => {
    const { result } = mountWith(scroller);
    lift(result);
    moveTo(50);
    release();
    expect(moveItems).toHaveBeenCalledWith({ notes: ["n1"], folders: [] }, "Work", {
      reveal: false,
    });
    expect(result.current.sidebarDrag.current.active).toBe(false);
    expect(document.body.classList.contains("row-dragging")).toBe(false);
  });

  it("a drop on the location row moves it to the root", () => {
    const { result } = mountWith(scroller);
    lift(result, inWork, 80);
    moveTo(10);
    expect(lit()).toBe(rootRow);
    release();
    expect(moveItems).toHaveBeenCalledWith({ notes: ["n2"], folders: [] }, null, { reveal: false });
  });

  // The implicit root is gone: a release that lit nothing moved the note to
  // the root from anywhere in the list.
  it("the empty space under the last row lights the location row, and a drop there is the root", () => {
    const { result } = mountWith(scroller);
    lift(result, inWork, 80);
    moveTo(300);
    expect(lit()).toBe(rootRow);
    release();
    expect(moveItems).toHaveBeenCalledWith({ notes: ["n2"], folders: [] }, null, { reveal: false });
  });

  it("the empty space lights nothing for a note the root already holds", () => {
    const { result } = mountWith(scroller);
    lift(result);
    moveTo(300);
    expect(lit()).toBeNull();
    release();
    expect(moveItems).not.toHaveBeenCalled();
  });

  it("only a lit row is a destination: a note row and outside both cancel", () => {
    const { result } = mountWith(scroller);
    lift(result, inWork, 80);
    for (const [x, y] of [
      [20, 170], // another note's row
      [600, 50], // outside the sidebar, level with a folder
      [20, 900], // below the window
    ]) {
      moveTo(y, x);
      expect(lit()).toBeNull();
      expect(result.current.sidebarDrag.current.dropTarget).toBeNull();
    }
    release();
    expect(moveItems).not.toHaveBeenCalled();
    act(() => vi.runAllTimers());
    expect(document.body.classList.contains("block-dragging")).toBe(false);
    expect(document.querySelector(".sidebar-drag-label")).toBeNull();
  });

  it("a row is lit only if the drop would move something: never the folder the note is in", () => {
    const { result } = mountWith(scroller);
    lift(result, inWork, 80);
    moveTo(50); // Work, where it lives
    expect(lit()).toBeNull();
    moveTo(110);
    expect(lit()).toBe(archive);
    act(() => result.current.cancelSidebarDrag());

    lift(result); // a root note over the location row
    moveTo(10);
    expect(lit()).toBeNull();
    release();
    expect(moveItems).not.toHaveBeenCalled();
  });

  it("a folder never goes into itself, its own subtree or the folder it is already in", () => {
    const deep = row({ folderPath: "Work/Archive/2024" }, 190, scroller);
    const { result } = mountWith(scroller);
    lift(result, archive, 110);
    moveTo(112); // itself
    expect(lit()).toBeNull();
    moveTo(200); // inside itself
    expect(lit()).toBeNull();
    moveTo(50); // its parent
    expect(lit()).toBeNull();
    release();
    expect(moveItems).not.toHaveBeenCalled();

    lift(result, deep, 200);
    moveTo(50);
    expect(lit()).toBe(work);
    release();
    expect(moveItems).toHaveBeenCalledWith({ notes: [], folders: ["Work/Archive/2024"] }, "Work", {
      reveal: false,
    });

    lift(result, archive, 110);
    moveTo(10);
    release();
    expect(moveItems).toHaveBeenLastCalledWith({ notes: [], folders: ["Work/Archive"] }, null, {
      reveal: false,
    });
  });

  it("the gap under a folder row is that row's, but a note row's first pixels are its own", () => {
    const { result } = mountWith(scroller);
    lift(result);
    moveTo(129); // between Work/Archive (100–128) and the note under it
    expect(lit()).toBe(archive);
    inWork.setAttribute("role", "treeitem");
    moveTo(70); // the top edge of the note row under Work
    expect(lit()).toBeNull();
    act(() => result.current.cancelSidebarDrag());
  });

  it("a row hidden behind another is no destination", () => {
    // A folder row scrolled under the location row: the pointer is on the
    // location row, whatever lies beneath.
    place(work, 0);
    place(rootRow, 0);
    const { result } = mountWith(scroller);
    lift(result, inWork, 80);
    moveTo(10);
    expect(lit()).toBe(rootRow);
    act(() => result.current.cancelSidebarDrag());
  });

  it("what was lifted stays in place, marked, until the label is home again", () => {
    // The suite runs with reduced motion on (tests/setup.js); this is the flight.
    const reduced = window.matchMedia;
    window.matchMedia = (query) => ({ matches: false, media: query });
    const { result } = mountWith(scroller);
    lift(result);
    expect(plan.hasAttribute("data-drag-origin")).toBe(true);
    expect(inWork.hasAttribute("data-drag-origin")).toBe(false);
    act(() => result.current.cancelSidebarDrag());
    window.matchMedia = reduced;
    // In flight: the label heads for the row it came from.
    const label = document.querySelector(".sidebar-drag-label");
    expect(label.classList.contains("is-home")).toBe(true);
    expect(label.style.transform).toBe("translate(0px, 130px)");
    expect(plan.hasAttribute("data-drag-origin")).toBe(true);
    act(() => vi.runAllTimers());
    expect(plan.hasAttribute("data-drag-origin")).toBe(false);
    expect(document.querySelector(".sidebar-drag-label")).toBeNull();
  });

  it("with reduced motion a cancel lands at once", () => {
    const { result } = mountWith(scroller);
    lift(result);
    act(() => result.current.cancelSidebarDrag());
    expect(document.querySelector(".sidebar-drag-label")).toBeNull();
    expect(plan.hasAttribute("data-drag-origin")).toBe(false);
  });

  it("a selection drags as one, with its count, when the row pressed is part of it", () => {
    const clear = vi.fn();
    const { result } = mountWith(scroller, {
      selectionRef: { current: new Set(["n:n1", "n:n3"]) },
      clearSelectionRef: { current: clear },
    });
    lift(result);
    expect(document.querySelector(".sidebar-drag-label").textContent).toBe("2 notes");
    expect(scroller.querySelectorAll("[data-drag-origin]")).toHaveLength(2);
    moveTo(50);
    release();
    expect(moveItems).toHaveBeenCalledWith({ notes: ["n1", "n3"], folders: [] }, "Work", {
      reveal: false,
    });
    expect(clear).not.toHaveBeenCalled();
    act(() => vi.runAllTimers());

    // A row outside the selection drags alone and drops the selection.
    lift(result, inWork, 80);
    expect(document.querySelector(".sidebar-drag-label").textContent).toBe("Brief");
    expect(clear).toHaveBeenCalled();
    act(() => result.current.cancelSidebarDrag());
  });

  it("notes and folders drag together, never into a folder that is one of them", () => {
    const { result } = mountWith(scroller, {
      selectionRef: { current: new Set(["n:n1", "f:Work/Archive"]) },
    });
    lift(result);
    expect(document.querySelector(".sidebar-drag-label").textContent).toBe("2 items");
    expect(scroller.querySelectorAll("[data-drag-origin]")).toHaveLength(2);
    const archive = scroller.querySelector('[data-folder-path="Work/Archive"]');
    moveTo(archive.getBoundingClientRect().top + 2);
    expect(lit()).toBeNull();
    moveTo(50);
    release();
    expect(moveItems).toHaveBeenCalledWith({ notes: ["n1"], folders: ["Work/Archive"] }, "Work", {
      reveal: false,
    });
  });

  it("a folder and a note in it are counted as two and moved as the folder", () => {
    notes.n4 = { id: "n4", title: "Old", folder: "Work/Archive" };
    const old = row({ noteId: "n4" }, 190, scroller);
    const { result } = mountWith(scroller, {
      selectionRef: { current: new Set(["f:Work/Archive", "n:n4"]) },
    });
    lift(result, old, 200);
    expect(document.querySelector(".sidebar-drag-label").textContent).toBe("2 items");
    expect(scroller.querySelectorAll("[data-drag-origin]")).toHaveLength(2);
    // Work holds the folder already: the drop would move nothing.
    moveTo(50);
    expect(lit()).toBeNull();
    moveTo(10);
    release();
    expect(moveItems).toHaveBeenCalledWith({ notes: [], folders: ["Work/Archive"] }, null, {
      reveal: false,
    });
  });

  it("the destination settles after a drop, then is left as it was", () => {
    const { result } = mountWith(scroller);
    lift(result);
    moveTo(50);
    release();
    expect(work.hasAttribute("data-drop-target")).toBe(false);
    expect(work.hasAttribute("data-drop-settle")).toBe(true);
    act(() => vi.runAllTimers());
    expect(work.hasAttribute("data-drop-settle")).toBe(false);
    expect(document.querySelector(".sidebar-drag-label")).toBeNull();
  });

  describe("a rest on a closed folder", () => {
    it("opens it after a beat; folders passed over stay shut", () => {
      const { result } = mountWith(scroller);
      lift(result);
      moveTo(110);
      act(() => vi.advanceTimersByTime(400));
      moveTo(170); // away before the beat
      act(() => vi.advanceTimersByTime(400));
      expect(setFolderOpen).not.toHaveBeenCalled();
      moveTo(110);
      act(() => vi.advanceTimersByTime(549));
      expect(setFolderOpen).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1));
      expect(setFolderOpen).toHaveBeenCalledWith("Work/Archive", true);
      act(() => result.current.cancelSidebarDrag());
    });

    it("an immediate drop leaves it closed", () => {
      const { result } = mountWith(scroller);
      lift(result);
      moveTo(110);
      release();
      act(() => vi.runAllTimers());
      expect(moveItems).toHaveBeenCalledWith({ notes: ["n1"], folders: [] }, "Work/Archive", {
        reveal: false,
      });
      expect(setFolderOpen).not.toHaveBeenCalled();
    });

    it("a cancel closes what the drag opened", () => {
      const { result } = mountWith(scroller);
      lift(result);
      moveTo(110);
      act(() => vi.advanceTimersByTime(550));
      moveTo(300);
      release();
      expect(setFolderOpen.mock.calls).toEqual([
        ["Work/Archive", true],
        ["Work/Archive", false],
      ]);
      expect(moveItems).not.toHaveBeenCalled();
    });

    it("a drop inside it leaves it open; a drop elsewhere closes it", () => {
      const { result } = mountWith(scroller);
      lift(result);
      moveTo(110);
      act(() => vi.advanceTimersByTime(550));
      archive.setAttribute("aria-expanded", "true");
      const deep = row({ folderPath: "Work/Archive/2024" }, 190, scroller);
      moveTo(200);
      release();
      expect(moveItems).toHaveBeenCalledWith({ notes: ["n1"], folders: [] }, "Work/Archive/2024", {
        reveal: false,
      });
      expect(setFolderOpen.mock.calls).toEqual([["Work/Archive", true]]);
      deep.remove();

      archive.setAttribute("aria-expanded", "false");
      setFolderOpen.mockClear();
      lift(result, row({ noteId: "n3" }, 160, scroller), 170);
      moveTo(110);
      act(() => vi.advanceTimersByTime(550));
      moveTo(50);
      release();
      expect(moveItems).toHaveBeenLastCalledWith({ notes: ["n3"], folders: [] }, "Work", {
        reveal: false,
      });
      expect(setFolderOpen.mock.calls).toEqual([
        ["Work/Archive", true],
        ["Work/Archive", false],
      ]);
    });

    it("an open folder is left alone", () => {
      const { result } = mountWith(scroller);
      lift(result);
      moveTo(50);
      act(() => vi.advanceTimersByTime(2000));
      expect(setFolderOpen).not.toHaveBeenCalled();
      act(() => result.current.cancelSidebarDrag());
    });
  });

  it("near the list's edge it scrolls, and reads the destination again under a still pointer", () => {
    const { result } = mountWith(scroller);
    lift(result);
    moveTo(425); // 5px inside the bottom edge, over nothing
    expect(lit()).toBeNull();
    scroller.scrollTop = 0;
    // The list scrolls a folder row under the pointer.
    place(archive, 415);
    act(() => vi.advanceTimersToNextFrame());
    act(() => vi.advanceTimersToNextFrame());
    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(lit()).toBe(archive);
    // Off to the side, level with the edge: the list holds still.
    moveTo(425, 600);
    const at = scroller.scrollTop;
    act(() => vi.advanceTimersToNextFrame());
    expect(scroller.scrollTop).toBe(at);
    act(() => result.current.cancelSidebarDrag());
  });

  it("Escape cancels a live drag before the surface it started in sees the key", () => {
    const { result } = mountWith(scroller);
    lift(result);
    moveTo(50);
    const seen = vi.fn();
    document.addEventListener("keydown", seen);
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(seen).not.toHaveBeenCalled();
    expect(result.current.sidebarDrag.current.active).toBe(false);
    expect(lit()).toBeNull();
    release();
    expect(moveItems).not.toHaveBeenCalled();
    document.removeEventListener("keydown", seen);
  });
});

describe("useSidebarDrag: a row inside a `data-drag-scroller` drags within it (the path's popup)", () => {
  let sidebar;
  let popup;
  let head;
  let popupFolder;
  let popupNote;

  beforeEach(() => {
    notes = { n1: { id: "n1", title: "Plan", folder: "Work/Archive" } };
    sidebar = document.createElement("div");
    document.body.append(sidebar);
    place(sidebar, 0, 400);
    row({ dropRoot: "true" }, 0, sidebar);
    row({ folderPath: "Elsewhere" }, 30, sidebar);
    popup = document.createElement("div");
    popup.dataset.dragScroller = "";
    popup.setAttribute("role", "tree");
    document.body.append(popup);
    place(popup, 500, 200);
    head = row({ dropScope: "" }, 500, popup);
    popupFolder = row({ folderPath: "Work" }, 530, popup);
    popupFolder.setAttribute("aria-expanded", "false");
    popupNote = row({ noteId: "n1" }, 560, popup);
  });

  const lift = (result, el = popupNote, y = 570) => {
    pressOn(result, el, y);
    moveTo(y + 10);
  };

  it("targets the popup's folder rows, and asks the move to reveal where it landed", () => {
    const { result } = mountWith(sidebar);
    lift(result);
    moveTo(540);
    expect(lit()).toBe(popupFolder);
    release();
    expect(moveItems).toHaveBeenCalledWith({ notes: ["n1"], folders: [] }, "Work", {
      reveal: true,
    });
  });

  it("the head row is the scope: a drop on it moves up into that folder, the root here", () => {
    const { result } = mountWith(sidebar);
    lift(result);
    moveTo(510);
    expect(lit()).toBe(head);
    release();
    expect(moveItems).toHaveBeenCalledWith({ notes: ["n1"], folders: [] }, null, { reveal: true });

    head.dataset.dropScope = "Work";
    lift(result);
    moveTo(510);
    release();
    expect(moveItems).toHaveBeenLastCalledWith({ notes: ["n1"], folders: [] }, "Work", {
      reveal: true,
    });
  });

  it("looks for destinations in the popup alone, and opens no folder by resting", () => {
    const { result } = mountWith(sidebar);
    lift(result);
    moveTo(40); // the sidebar's folder row
    expect(lit()).toBeNull();
    moveTo(10); // the sidebar's location row
    expect(lit()).toBeNull();
    moveTo(540);
    act(() => vi.advanceTimersByTime(2000));
    expect(setFolderOpen).not.toHaveBeenCalled();
    act(() => result.current.cancelSidebarDrag());
  });
});
