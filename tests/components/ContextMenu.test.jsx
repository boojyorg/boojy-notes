/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup, act } from "@testing-library/react";

// ── Theme mock ──────────────────────────────────────────────────────────────
vi.mock("../../src/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: {
      TEXT: { primary: "#fff", secondary: "#aaa", muted: "#666" },
      BG: {
        dark: "#1a1a1e",
        editor: "#1a1a1e",
        elevated: "#2a2a2e",
        surface: "#333",
        divider: "#444",
        hover: "#555",
        darkest: "#111",
      },
      ACCENT: { primary: "#A4CACE", text: "#A4CACE", onAccent: "#FFFFFF" },
      SEMANTIC: { error: "#ef4444" },
      overlay: (a) => `rgba(255,255,255,${a})`,
    },
    isDark: true,
    themeMode: "night",
    setThemeMode: vi.fn(),
  }),
}));

// ── Settings mock ───────────────────────────────────────────────────────────
// The header menu is the one route to Settings, so the menu opens it itself.
const setSettingsOpen = vi.fn();
vi.mock("../../src/context/SettingsContext", () => ({
  useSettings: () => ({ setSettingsOpen }),
}));

// ── Import component after mocks ────────────────────────────────────────────
import { SHOW_IN_FOLDER_LABEL } from "../../src/components/settings/SettingsPrimitives";
import ContextMenu from "../../src/components/ContextMenu.jsx";

// ── Helpers ─────────────────────────────────────────────────────────────────
const baseProps = () => ({
  ctxMenu: null,
  setCtxMenu: vi.fn(),
  openNote: vi.fn(),
  duplicateNote: vi.fn(),
  deleteNote: vi.fn(),
  deleteFolder: vi.fn(),
  duplicateFolder: vi.fn(),
  createNote: vi.fn(),
  createFolder: vi.fn(),
  setRenamingFolder: vi.fn(),
  onRenameNote: vi.fn(),
  selectedNotes: new Set(),
  bulkDeleteNotes: vi.fn(),
  onMoveTo: vi.fn(),
});

// ── Tests ───────────────────────────────────────────────────────────────────

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("ContextMenu", () => {
  it("renders nothing when ctxMenu is null", () => {
    const { container } = render(<ContextMenu {...baseProps()} />);
    expect(container.innerHTML).toBe("");
  });

  it("renders note context menu items", () => {
    const props = baseProps();
    props.ctxMenu = { type: "note", id: "n1", x: 100, y: 100 };
    const { getByText } = render(<ContextMenu {...props} />);
    expect(getByText("Rename")).toBeInTheDocument();
    expect(getByText("Duplicate")).toBeInTheDocument();
    expect(getByText("Delete")).toBeInTheDocument();
  });

  it("ends a row's menu with that note's footer, but not a selection's", () => {
    const props = baseProps();
    props.ctxMenu = { type: "note", id: "n1", x: 100, y: 100 };
    props.footer = { words: 5, editedAt: null };
    const { getByTestId, queryByTestId, rerender } = render(<ContextMenu {...props} />);
    expect(getByTestId("note-words")).toHaveTextContent("5 words");
    rerender(<ContextMenu {...props} selectedNotes={new Set(["n1", "n2"])} />);
    expect(queryByTestId("note-stats")).toBeNull();
  });

  it("renders folder context menu items", () => {
    const props = baseProps();
    props.ctxMenu = { type: "folder", id: "f1", x: 100, y: 100 };
    const { getByText } = render(<ContextMenu {...props} />);
    expect(getByText("New note")).toBeInTheDocument();
    expect(getByText("New folder")).toBeInTheDocument();
    expect(getByText("Rename")).toBeInTheDocument();
    expect(getByText("Delete folder")).toBeInTheDocument();
  });

  it("New folder creates under the clicked folder", () => {
    const props = baseProps();
    props.ctxMenu = { type: "folder", id: "Uni/Sem 1", x: 100, y: 100 };
    const { getByText } = render(<ContextMenu {...props} />);
    fireEvent.click(getByText("New folder"));
    expect(props.createFolder).toHaveBeenCalledWith("Uni/Sem 1");
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
  });

  it("Duplicate folder copies the clicked folder", () => {
    const props = baseProps();
    props.ctxMenu = { type: "folder", id: "Uni/Sem 1", x: 100, y: 100 };
    const { getByText } = render(<ContextMenu {...props} />);
    fireEvent.click(getByText("Duplicate folder"));
    expect(props.duplicateFolder).toHaveBeenCalledWith("Uni/Sem 1");
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
  });

  it("the folder menu is exactly seven glyphed items in order, with no rule (2026-09-20)", () => {
    const props = baseProps();
    props.ctxMenu = { type: "folder", id: "f1", x: 100, y: 100 };
    const { getAllByRole, getByRole } = render(<ContextMenu {...props} />);
    const items = getAllByRole("menuitem");
    expect(items.map((el) => el.textContent)).toEqual([
      "New note",
      "New folder",
      "Rename",
      "Icon and colour",
      "Duplicate folder",
      "Move to…",
      "Delete folder",
    ]);
    // Every row carries a Lucide glyph, as the note menu's rows do.
    for (const el of items) expect(el.querySelector("svg.lucide")).not.toBeNull();
    expect(getByRole("menu").querySelector("[role='separator'], hr")).toBeNull();
  });

  it("Icon and colour opens the folder's picker where the menu stood", () => {
    const props = { ...baseProps(), onStyleFolder: vi.fn() };
    props.ctxMenu = { type: "folder", id: "f1", x: 100, y: 120 };
    const { getByText } = render(<ContextMenu {...props} />);
    fireEvent.click(getByText("Icon and colour"));
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
    expect(props.onStyleFolder).toHaveBeenCalledWith(
      "f1",
      expect.objectContaining({ top: 120, left: 100 }),
    );
  });

  it("takes a row's rect anchor over the point, so a flipped menu sits above the row", () => {
    const props = baseProps();
    props.ctxMenu = {
      type: "folder",
      id: "f1",
      x: 1,
      y: 2,
      anchor: { top: 96, bottom: 132, left: 200, right: 220 },
    };
    const { getByRole } = render(<ContextMenu {...props} />);
    const menu = getByRole("menu");
    // jsdom measures the menu as 0×0, so the hook answers the anchor's own
    // bottom-left: the rect, not the point, is what it was handed.
    expect(menu.style.left).toBe("200px");
    expect(menu.style.top).toBe("132px");
  });

  it("divides its placement by the UI scale so it lands under the pointer at 125%", () => {
    const props = baseProps();
    props.ctxMenu = { type: "folder", id: "f1", x: 200, y: 100 };
    Object.defineProperty(document.documentElement, "currentCSSZoom", {
      value: 1.25,
      configurable: true,
    });
    try {
      const { getByRole } = render(<ContextMenu {...props} />);
      const menu = getByRole("menu");
      // jsdom measures every rect as 0, so the hook's answer is the anchor
      // itself; the write is what is under test.
      expect(Number.parseFloat(menu.style.left)).toBeCloseTo(160);
      expect(Number.parseFloat(menu.style.top)).toBeCloseTo(80);
    } finally {
      delete document.documentElement.currentCSSZoom;
    }
  });

  it("New note creates inside the clicked folder", () => {
    const props = baseProps();
    props.ctxMenu = { type: "folder", id: "Uni/Sem 1", x: 100, y: 100 };
    const { getByText } = render(<ContextMenu {...props} />);
    fireEvent.click(getByText("New note"));
    expect(props.createNote).toHaveBeenCalledWith("Uni/Sem 1");
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
  });

  it("has no Import item (removed 2026-09-05; files are added in the OS file manager)", () => {
    const props = baseProps();
    props.ctxMenu = { type: "folder", id: "f1", x: 100, y: 100 };
    const { queryByText } = render(<ContextMenu {...props} />);
    expect(queryByText("Import files here")).not.toBeInTheDocument();
  });

  it("calls deleteNote when Delete is clicked", () => {
    const props = baseProps();
    props.ctxMenu = { type: "note", id: "n1", x: 100, y: 100 };
    const { getByText } = render(<ContextMenu {...props} />);
    fireEvent.click(getByText("Delete"));
    expect(props.deleteNote).toHaveBeenCalledWith("n1");
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
  });

  it("calls duplicateNote when Duplicate is clicked", () => {
    const props = baseProps();
    props.ctxMenu = { type: "note", id: "n1", x: 100, y: 100 };
    const { getByText } = render(<ContextMenu {...props} />);
    fireEvent.click(getByText("Duplicate"));
    expect(props.duplicateNote).toHaveBeenCalledWith("n1");
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
  });

  it("closes menu on Escape key", () => {
    const props = baseProps();
    props.ctxMenu = { type: "note", id: "n1", x: 100, y: 100 };
    render(<ContextMenu {...props} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
  });

  it("closes menu when clicking the backdrop overlay", () => {
    const props = baseProps();
    props.ctxMenu = { type: "note", id: "n1", x: 100, y: 100 };
    const { getByRole } = render(<ContextMenu {...props} />);
    // The backdrop overlay (position: fixed, inset: 0) sits just before the menu.
    fireEvent.mouseDown(getByRole("menu").previousSibling);
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
  });
});

/**
 * The editor header's ··· is its own menu: the open note's actions plus
 * Settings, the sidebar's selection never redirecting it, and Settings still
 * reachable with no note open at all.
 */
describe("the header menu", () => {
  const headerProps = (id) => {
    const props = baseProps();
    props.ctxMenu = { type: "header", id, x: 100, y: 100 };
    return props;
  };

  it("carries the note's actions, the view, Settings, then Delete alone, each with a glyph", () => {
    const { getByText, getByRole, queryAllByRole, getAllByRole } = render(
      <ContextMenu {...headerProps("n1")} copyNoteText={vi.fn()} />,
    );
    for (const label of ["Rename", "Duplicate", "Delete", "Show Markdown", "Settings"]) {
      expect(getByText(label)).toBeInTheDocument();
      expect(getByText(label).closest("button").querySelector("svg")).toBeInTheDocument();
    }
    expect(getByRole("menu")).toHaveAttribute("aria-label", "Note actions");
    // Version A (2026-09-27): the note's own actions, then how it is seen,
    // then Settings, then Delete alone at the foot, each group under a rule.
    const rows = getAllByRole("menuitem").map(
      (b) => b.querySelector("span:not([aria-hidden])")?.textContent,
    );
    expect(rows.slice(0, 3)).toEqual(["Rename", "Copy", "Duplicate"]);
    expect(rows.at(-1)).toBe("Delete");
    expect(rows.at(-2)).toBe("Settings");
    const settings = getByText("Settings").closest("button");
    const del = getByText("Delete").closest("button");
    expect(settings.previousElementSibling).toHaveAttribute("role", "separator");
    expect(del.previousElementSibling).toHaveAttribute("role", "separator");
    // The keys the open note answers to are shown beside their items.
    expect(getByText("Duplicate").closest("button").textContent).toMatch(/D$/);
    expect(settings.textContent).toMatch(/,$/);
    // Every edge set on every item: an edge left unset by the inline style
    // showed Chromium's own 2px outset button border (2026-09-14).
    expect(getByText("Rename").closest("button").style.borderTopWidth).toBe("0px");
    // The view's group (with or without Version History), Settings, Delete.
    expect(queryAllByRole("separator")).toHaveLength(3);
  });

  it("offers the Markdown view with its shortcut, and the formatted view back", () => {
    const props = headerProps("n1");
    props.onToggleSourceView = vi.fn();
    const { getByText, rerender } = render(<ContextMenu {...props} />);
    const show = getByText("Show Markdown").closest("button");
    expect(show).toHaveTextContent(/⌘\/|Ctrl\+\//);
    fireEvent.click(show);
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
    expect(props.onToggleSourceView).toHaveBeenCalledTimes(1);
    // Says what it will do, as View's sidebar item does; never a check.
    rerender(<ContextMenu {...props} sourceView />);
    expect(getByText("Show Formatted")).toBeInTheDocument();
  });

  it("ends with the note's word count, one muted line under a rule", () => {
    const props = headerProps("n1");
    props.footer = { words: 412, editedAt: null };
    const { getByTestId, getAllByRole, queryByRole } = render(<ContextMenu {...props} />);
    const stats = getByTestId("note-stats");
    expect(getByTestId("note-words")).toHaveTextContent("412 words");
    expect(stats).not.toHaveTextContent("character");
    expect(stats.previousElementSibling).toHaveAttribute("role", "separator");
    // The three groups' rules, and the count's.
    expect(getAllByRole("separator")).toHaveLength(4);
    // Not an item: the arrows never land on it.
    expect(queryByRole("menuitem", { name: /words/ })).toBeNull();
  });

  it("spells one word in the singular", () => {
    const props = headerProps("n1");
    props.footer = { words: 1, editedAt: null };
    const { getByTestId } = render(<ContextMenu {...props} />);
    expect(getByTestId("note-words")).toHaveTextContent(/^1 word$/);
  });

  it("groups a long count's digits and says when the note was edited", () => {
    const props = headerProps("n1");
    props.footer = { words: 23421, editedAt: Date.now() - 12 * 60_000 };
    const { getByTestId } = render(<ContextMenu {...props} />);
    expect(getByTestId("note-words").textContent).toBe(
      `${new Intl.NumberFormat().format(23421)} words`,
    );
    expect(getByTestId("note-edited")).toHaveTextContent("Edited 12 min ago");
  });

  it("moves Edited on while the menu stays open", () => {
    vi.useFakeTimers();
    try {
      const props = headerProps("n1");
      props.footer = { words: 3, editedAt: Date.now() };
      const { getByTestId } = render(<ContextMenu {...props} />);
      expect(getByTestId("note-edited")).toHaveTextContent("Edited just now");
      act(() => vi.advanceTimersByTime(90_000));
      expect(getByTestId("note-edited")).toHaveTextContent("Edited 1 min ago");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows only what it has: no time for a draft, no count for an offloaded note", () => {
    const props = headerProps("n1");
    props.footer = { words: 0, editedAt: null };
    const { queryByTestId, rerender } = render(<ContextMenu {...props} />);
    expect(queryByTestId("note-words")).toHaveTextContent("0 words");
    expect(queryByTestId("note-edited")).toBeNull();
    rerender(<ContextMenu {...props} footer={{ words: null, editedAt: Date.now() }} />);
    expect(queryByTestId("note-words")).toBeNull();
    expect(queryByTestId("note-edited")).toHaveTextContent("Edited just now");
  });

  it("opens Settings and closes itself", () => {
    const props = headerProps("n1");
    const { getByText } = render(<ContextMenu {...props} />);
    fireEvent.click(getByText("Settings"));
    expect(setSettingsOpen).toHaveBeenCalledWith(true);
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
  });

  it("holds Settings alone when no note is open", () => {
    const props = headerProps(null);
    const { getByText, queryByText, getByRole, queryByTestId, queryByRole } = render(
      <ContextMenu {...props} />,
    );
    expect(getByText("Settings")).toBeInTheDocument();
    expect(queryByTestId("note-stats")).toBeNull();
    expect(queryByRole("separator")).toBeNull();
    for (const gone of ["Rename", "Duplicate", "Delete"]) {
      expect(queryByText(gone)).not.toBeInTheDocument();
    }
    expect(getByRole("menu")).toHaveAttribute("aria-label", "App options");
  });

  // A multi-select made in the sidebar must not redirect an action taken from
  // the note on screen: the sidebar's own menu is where bulk lives.
  it("acts on the active note even with a sidebar multi-selection", () => {
    const props = headerProps("n1");
    props.selectedNotes = new Set(["n2", "n3"]);
    const { getByText, queryByText } = render(<ContextMenu {...props} />);
    expect(queryByText("Delete 2 notes")).not.toBeInTheDocument();
    fireEvent.click(getByText("Delete"));
    expect(props.deleteNote).toHaveBeenCalledWith("n1");
    expect(props.bulkDeleteNotes).not.toHaveBeenCalled();
  });
});

// The component stays mounted between opens, so a highlight is state that
// would carry over: hover Rename, close, and the next menu opened with Rename
// already lit before the pointer arrived (seen live 2026-09-16 from a row's
// ···, a folder's and the header's alike). Every open starts with nothing.
describe("the highlight belongs to one open", () => {
  // The mock's BG.hover, as jsdom reads it back.
  const hoverBg = "rgb(85, 85, 85)";

  it("starts a reopened menu with nothing highlighted", () => {
    const props = baseProps();
    props.ctxMenu = { type: "note", id: "n1", x: 100, y: 100 };
    const { getByRole, getByText, rerender } = render(<ContextMenu {...props} />);
    fireEvent.mouseMove(getByText("Rename").closest("button"));
    expect(getByRole("menu")).toHaveAttribute("aria-activedescendant", "ctx-item-0");

    rerender(<ContextMenu {...props} ctxMenu={null} />);
    rerender(<ContextMenu {...props} ctxMenu={{ type: "folder", id: "f1", x: 10, y: 10 }} />);
    const menu = getByRole("menu");
    expect(menu).not.toHaveAttribute("aria-activedescendant");
    for (const item of menu.querySelectorAll("[role=menuitem]")) {
      expect(item.style.background).not.toBe(hoverBg);
    }
  });

  it("clears the highlight when the pointer leaves the row", () => {
    const props = baseProps();
    props.ctxMenu = { type: "note", id: "n1", x: 100, y: 100 };
    const { getByRole, getByText } = render(<ContextMenu {...props} />);
    const rename = getByText("Rename").closest("button");
    fireEvent.mouseMove(rename);
    expect(rename.style.background).toBe(hoverBg);
    fireEvent.mouseLeave(rename);
    expect(getByRole("menu")).not.toHaveAttribute("aria-activedescendant");
    expect(rename.style.background).not.toBe(hoverBg);
  });

  it("Move to… closes the menu and hands the picker the subject and this menu's anchor", () => {
    const props = baseProps();
    props.onMoveTo = vi.fn();
    props.ctxMenu = {
      type: "note",
      id: "n1",
      x: 1,
      y: 2,
      anchor: { top: 96, bottom: 132, left: 200, right: 220 },
    };
    const { getByText } = render(<ContextMenu {...props} />);
    fireEvent.click(getByText("Move to…"));
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
    expect(props.onMoveTo).toHaveBeenCalledWith(
      { kind: "notes", ids: ["n1"] },
      { top: 96, bottom: 132, left: 200, right: 220 },
    );
  });

  it("a bulk selection's Move to… carries every selected note, and Delete follows it", () => {
    const props = baseProps();
    props.onMoveTo = vi.fn();
    props.selectedNotes = new Set(["n1", "n2"]);
    props.ctxMenu = { type: "note", id: "n1", x: 100, y: 100 };
    const { getAllByRole, getByText } = render(<ContextMenu {...props} />);
    expect(getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "Move 2 notes to…",
      "Delete 2 notes",
    ]);
    fireEvent.click(getByText("Move 2 notes to…"));
    expect(props.onMoveTo).toHaveBeenCalledWith(
      { kind: "notes", ids: ["n1", "n2"] },
      { top: 100, bottom: 100, left: 100, right: 100 },
    );
  });

  it("a selection pins unless every note in it is pinned, then unpins together", () => {
    const props = { ...baseProps(), onSetPins: vi.fn(), onTogglePin: vi.fn() };
    props.selectedNotes = new Set(["n1", "n2"]);
    props.ctxMenu = { type: "note", id: "n1", x: 100, y: 100 };
    const { getAllByRole, rerender } = render(<ContextMenu {...props} />);
    const labels = () => getAllByRole("menuitem").map((el) => el.textContent);
    expect(labels()).toEqual(["Pin 2 notes", "Move 2 notes to…", "Delete 2 notes"]);

    // Mixed: the clicked note is pinned, the other is not.
    rerender(<ContextMenu {...props} pinned={["n1", "n9"]} />);
    expect(labels()[0]).toBe("Pin 2 notes");
    fireEvent.click(getAllByRole("menuitem")[0]);
    expect(props.onSetPins).toHaveBeenLastCalledWith(["n1", "n2"], true);

    rerender(<ContextMenu {...props} pinned={["n2", "n9", "n1"]} />);
    expect(labels()[0]).toBe("Unpin 2 notes");
    fireEvent.click(getAllByRole("menuitem")[0]);
    expect(props.onSetPins).toHaveBeenLastCalledWith(["n1", "n2"], false);
    expect(props.onTogglePin).not.toHaveBeenCalled();
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
  });

  it("Select starts with the note, Select notes with the folder, and neither shows without a handler", () => {
    const props = { ...baseProps(), onSelectNote: vi.fn(), onSelectInFolder: vi.fn() };
    props.ctxMenu = { type: "note", id: "n1", x: 1, y: 1 };
    const { getByText, queryByText, rerender } = render(<ContextMenu {...props} />);
    fireEvent.click(getByText("Select"));
    expect(props.onSelectNote).toHaveBeenCalledWith("n1");
    const folder = { type: "folder", id: "Work", x: 1, y: 1 };
    rerender(<ContextMenu {...props} ctxMenu={folder} />);
    fireEvent.click(getByText("Select notes"));
    expect(props.onSelectInFolder).toHaveBeenCalledWith("Work");
    rerender(<ContextMenu {...props} ctxMenu={folder} onSelectInFolder={undefined} />);
    expect(queryByText("Select notes")).toBeNull();
  });

  it("a note outside the selection keeps its own menu while the selection stands", () => {
    const props = baseProps();
    props.selectedNotes = new Set(["n2", "n3"]);
    props.ctxMenu = { type: "note", id: "n1", x: 1, y: 1 };
    const { getByText, queryByText } = render(<ContextMenu {...props} />);
    expect(queryByText("Delete 2 notes")).toBeNull();
    fireEvent.click(getByText("Delete"));
    expect(props.deleteNote).toHaveBeenCalledWith("n1");
  });

  it("a folder's Move to… names the folder", () => {
    const props = baseProps();
    props.onMoveTo = vi.fn();
    props.ctxMenu = { type: "folder", id: "Work/Archive", x: 5, y: 6 };
    const { getByText } = render(<ContextMenu {...props} />);
    fireEvent.click(getByText("Move to…"));
    expect(props.onMoveTo).toHaveBeenCalledWith(
      { kind: "folder", path: "Work/Archive" },
      { top: 6, bottom: 6, left: 5, right: 5 },
    );
  });
});

describe("ContextMenu for a file that is not a note", () => {
  afterEach(cleanup);

  it("offers Open in Default App, Show in Finder and Delete, each with its glyph, and nothing that renames", () => {
    const props = {
      ...baseProps(),
      ctxMenu: { x: 10, y: 10, type: "file", id: "Uni/handout.pdf" },
      openFile: vi.fn(),
      revealFile: vi.fn(),
      trashFile: vi.fn(),
    };
    const { getAllByRole, getByRole } = render(<ContextMenu {...props} />);
    const items = getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Open in Default App",
      SHOW_IN_FOLDER_LABEL,
      "Delete",
    ]);
    for (const item of items) expect(item.querySelector("svg")).not.toBeNull();
    fireEvent.click(getByRole("menuitem", { name: "Open in Default App" }));
    expect(props.openFile).toHaveBeenCalledWith("Uni/handout.pdf");
    fireEvent.click(getByRole("menuitem", { name: SHOW_IN_FOLDER_LABEL }));
    expect(props.revealFile).toHaveBeenCalledWith("Uni/handout.pdf");
    fireEvent.click(getByRole("menuitem", { name: "Delete" }));
    expect(props.trashFile).toHaveBeenCalledWith("Uni/handout.pdf");
  });

  it("··· on a viewed PDF: its app, its folder, its path, a link to the page, the Trash", () => {
    const viewedFile = {
      openDefault: vi.fn(),
      reveal: vi.fn(),
      copyPath: vi.fn(),
      copyPageLink: vi.fn(),
      trash: vi.fn(),
    };
    const props = {
      ...baseProps(),
      ctxMenu: { x: 10, y: 10, type: "viewed-file", id: "Uni/Lecture 3.pdf" },
      viewedFile,
    };
    const { getAllByRole, getByRole, rerender } = render(<ContextMenu {...props} />);
    expect(getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Open in Default App",
      SHOW_IN_FOLDER_LABEL,
      "Copy Path",
      "Copy Link to This Page",
      "Delete",
    ]);
    fireEvent.click(getByRole("menuitem", { name: "Copy Link to This Page" }));
    expect(viewedFile.copyPageLink).toHaveBeenCalled();
    expect(props.setCtxMenu).toHaveBeenCalledWith(null);
    // A picture has no pages to link to.
    rerender(<ContextMenu {...props} viewedFile={{ ...viewedFile, copyPageLink: null }} />);
    expect(getAllByRole("menuitem").map((i) => i.textContent)).not.toContain(
      "Copy Link to This Page",
    );
  });

  it("Copy copies the note it was opened for, and closes", () => {
    const copyNoteText = vi.fn();
    const setCtxMenu = vi.fn();
    const { getByText } = render(
      <ContextMenu
        {...baseProps()}
        copyNoteText={copyNoteText}
        setCtxMenu={setCtxMenu}
        ctxMenu={{ x: 10, y: 10, type: "note", id: "n1" }}
      />,
    );
    fireEvent.click(getByText("Copy"));
    expect(setCtxMenu).toHaveBeenCalledWith(null);
    expect(copyNoteText).toHaveBeenCalledWith("n1");
  });
});
