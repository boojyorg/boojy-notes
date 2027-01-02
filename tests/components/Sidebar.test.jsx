/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";

// jsdom does not implement scrollIntoView — stub it globally.
Element.prototype.scrollIntoView = vi.fn();

// ── Static mocks (hoisted) ────────────────────────────────────────────────────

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
      modalShadow: "0 8px 24px rgba(0,0,0,0.4)",
      SEMANTIC: { error: "#ef4444" },
      link: { color: "#7AA2F7", underline: "#7AA2F744", hoverBg: "#7AA2F710" },
    },
    isDark: true,
    themeMode: "night",
    setThemeMode: vi.fn(),
  }),
}));

const layoutState = {
  sidebarWidth: 220,
  accentColor: "#A4CACE",
  // The column is `visibility: hidden` once hidden (2026-09-14), so a mock
  // that leaves this out renders a sidebar nothing can query.
  sidebarVisible: true,
  toggleSidebar: vi.fn(),
  sidebarHandles: { current: [] },
  isDragging: { current: false },
  startDrag: vi.fn(),
};

vi.mock("../../src/context/LayoutContext", () => ({
  useLayout: () => layoutState,
  LayoutProvider: ({ children }) => children,
}));

vi.mock("../../src/context/NoteDataContext", () => ({
  useNoteData: () => ({ noteData: _sidebarOverrides.noteData ?? {} }),
  useNoteDataActions: () => ({
    canUndo: false,
    canRedo: false,
    undo: vi.fn(),
    redo: vi.fn(),
  }),
  NoteDataProvider: ({ children }) => children,
}));

const settingsState = {
  settingsOpen: false,
  setSettingsOpen: vi.fn(),
};

vi.mock("../../src/context/SettingsContext", () => ({
  useSettings: () => settingsState,
  useDrawnScale: () => 1,
  SettingsProvider: ({ children }) => children,
}));

// ── Sidebar context mock ─────────────────────────────────────────────────────
// We use a module-level variable so the mock can read overrides set per test.
let _sidebarOverrides = {};

const emptySearchResults = {
  results: [],
  totalCount: 0,
};

vi.mock("../../src/context/SidebarContext", () => ({
  useSidebar: () => ({
    search: _sidebarOverrides.search ?? "",
    setSearch: _sidebarOverrides.setSearch ?? vi.fn(),
    sidebarScrollRef: _sidebarOverrides.sidebarScrollRef ?? { current: null },
    expanded: _sidebarOverrides.expanded ?? {},
    setExpanded: _sidebarOverrides.setExpanded ?? vi.fn(),
    folderTree: _sidebarOverrides.folderTree ?? [],
    sortedRootNotes: _sidebarOverrides.sortedRootNotes ?? [],
    tags: _sidebarOverrides.tags ?? extractAllTags(_sidebarOverrides.noteData ?? {}),
    renamingFolder: _sidebarOverrides.renamingFolder ?? null,
    setRenamingFolder: _sidebarOverrides.setRenamingFolder ?? vi.fn(),
    renamingNote: _sidebarOverrides.renamingNote ?? null,
    setRenamingNote: _sidebarOverrides.setRenamingNote ?? vi.fn(),
    searchResults: _sidebarOverrides.searchResults ?? emptySearchResults,
    clearSearch: vi.fn(),
    customFolders: [],
    setCustomFolders: vi.fn(),
    folderList: [],
    sortMode: _sidebarOverrides.sortMode ?? "recent",
    editedAt: _sidebarOverrides.editedAt ?? {},
    setSortMode: _sidebarOverrides.setSortMode ?? vi.fn(),
  }),
  SidebarProvider: ({ children }) => children,
}));

// ── Import component after mocks ──────────────────────────────────────────────
import Sidebar from "../../src/components/Sidebar.jsx";
import { extractAllTags } from "../../src/utils/tags";
import {
  ROW_INSET,
  PHONE_TREE_INDENT,
  SIDEBAR_TREE_INSET,
  SPINE,
  SPINE_ICON,
  TEXT_COL,
  TREE_GUIDE_X,
  TREE_INDENT,
} from "../../src/constants/layout.js";

// ── Helpers ───────────────────────────────────────────────────────────────────
const noop = () => {};

function buildNoteData(notes) {
  return Object.fromEntries(notes.map(({ id, title }) => [id, { title, blocks: [] }]));
}

function renderSidebar(overrides = {}) {
  // Set sidebar context overrides before rendering
  _sidebarOverrides = overrides;

  const props = {
    activeNote: overrides.activeNote ?? null,
    pinned: overrides.pinned,
    toggle: overrides.toggle ?? vi.fn(),
    renameNote: overrides.renameNote ?? vi.fn(),
    setCtxMenu: overrides.setCtxMenu ?? vi.fn(),
    ctxMenuFolderId: overrides.ctxMenuFolderId ?? null,
    renameFolder: noop,
    createFolder: overrides.createFolder ?? vi.fn(),
    createNote: overrides.createNote ?? vi.fn(),
    startNote: overrides.startNote ?? vi.fn(),
    handleSidebarPointerDown: noop,
    selection: overrides.selection ?? new Set(),
    handleFolderClick: (path) => overrides.toggle?.(path),
    handleNoteClick: overrides.handleNoteClick ?? vi.fn(),
    clearSelection: overrides.clearSelection ?? noop,
    deleteItems: overrides.deleteItems,
    deleteNote: overrides.deleteNote,
    onOpenSearch: overrides.onOpenSearch,
    notesDir: overrides.notesDir ?? "/v/University",
    vaults: overrides.vaults ?? [],
    otherFiles: overrides.otherFiles ?? [],
    loaded: overrides.loaded,
    onSwitchVault: overrides.onSwitchVault,
    onManageVaults: overrides.onManageVaults,
    onOpenFile: overrides.onOpenFile,
    trashFile: overrides.trashFile,
    recentlyDeleted: overrides.recentlyDeleted,
    sync: overrides.sync,
    locations: overrides.locations,
  };

  const Component = overrides.Component ?? Sidebar;
  return render(<Component {...props} />);
}

// ── Tests ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem("boojy-vault-view");
  _sidebarOverrides = {};
  settingsState.setSettingsOpen = vi.fn();
});

afterEach(() => {
  cleanup();
  _sidebarOverrides = {};
});

// Which rows a menu acts on: a group only from two up, and only from a row in it.
describe("the selection's menu", () => {
  const setCtxMenu = vi.fn();
  const clearSelection = vi.fn();
  const mount = (selection) =>
    renderSidebar({
      noteData: buildNoteData([
        { id: "a", title: "Alpha" },
        { id: "b", title: "Beta" },
      ]),
      sortedRootNotes: ["a", "b"],
      folderTree: [{ name: "Work", _path: "Work", children: [], notes: [] }],
      selection: new Set(selection),
      setCtxMenu,
      clearSelection,
    }).container;
  const row = (c, key) => c.querySelector(`[data-tree-key="${key}"]`);
  const opened = () => setCtxMenu.mock.lastCall[0];

  it("one selected note or folder has its ordinary menu, by pointer and by key", () => {
    let c = mount(["n:a"]);
    fireEvent.contextMenu(row(c, "n:a"));
    expect(opened()).toMatchObject({ type: "note", id: "a" });
    fireEvent.keyDown(row(c, "n:a"), { key: "F10", shiftKey: true });
    expect(opened()).toMatchObject({ type: "note", id: "a" });
    cleanup();
    c = mount(["f:Work"]);
    fireEvent.contextMenu(row(c, "f:Work"));
    expect(opened()).toMatchObject({ type: "folder", id: "Work" });
    expect(clearSelection).not.toHaveBeenCalled();
  });

  it("from any of several it is the group's: right-click, ··· and the menu key", () => {
    const c = mount(["f:Work", "n:a"]);
    const group = { type: "group", keys: ["f:Work", "n:a"] };
    fireEvent.contextMenu(row(c, "n:a"));
    expect(opened()).toMatchObject(group);
    fireEvent.click(row(c, "f:Work").querySelector('[aria-label="Folder actions"]'));
    expect(opened()).toMatchObject({ ...group, id: "Work" });
    fireEvent.keyDown(row(c, "f:Work"), { key: "ContextMenu" });
    expect(opened()).toMatchObject(group);
    expect(clearSelection).not.toHaveBeenCalled();
    expect(row(c, "f:Work")).toHaveClass("is-held");
  });

  it("a row outside it acts alone, and the selection is let go", () => {
    const c = mount(["f:Work", "n:a"]);
    fireEvent.contextMenu(row(c, "n:b"));
    expect(opened()).toMatchObject({ type: "note", id: "b" });
    expect(clearSelection).toHaveBeenCalledTimes(1);
  });

  it("Delete takes the group from a row in it, one note from a row outside", () => {
    const deleteItems = vi.fn();
    const deleteNote = vi.fn();
    const { container: c } = renderSidebar({
      noteData: buildNoteData([
        { id: "a", title: "Alpha" },
        { id: "b", title: "Beta" },
        { id: "c", title: "Gamma" },
      ]),
      sortedRootNotes: ["a", "b", "c"],
      selection: new Set(["n:a", "n:b"]),
      deleteItems,
      deleteNote,
    });
    fireEvent.keyDown(row(c, "n:a"), { key: "Delete" });
    expect(deleteItems).toHaveBeenCalledWith({ notes: ["a", "b"], folders: [] });
    expect(deleteNote).not.toHaveBeenCalled();
    fireEvent.keyDown(row(c, "n:c"), { key: "Delete" });
    expect(deleteNote).toHaveBeenCalledWith("c");
  });
});

describe("Sidebar", () => {
  // The header's toggle is the same action as the pinned one in EditorChrome.
  it("puts the panel toggle in the sidebar header and toggles on click", () => {
    const { getByLabelText } = renderSidebar();
    fireEvent.click(getByLabelText("Toggle sidebar"));
    expect(layoutState.toggleSidebar).toHaveBeenCalledTimes(1);
  });

  // Search is a palette over the window (2026-09-05). Its glyph sits on the
  // window's own row, a chrome button immediately left of the toggle
  // (2026-09-16; on the Notes row from 2026-09-12); the desktop panel never
  // shows a field or results.
  it("opens the search palette from the header's Search button, beside the toggle", () => {
    const onOpenSearch = vi.fn();
    const { getByLabelText } = renderSidebar({ onOpenSearch });
    const search = getByLabelText("Search notes");
    expect(search.closest(".sidebar-section-header")).toBeNull();
    expect(search.tagName).toBe("BUTTON");
    expect(search.nextElementSibling).toBe(getByLabelText("Toggle sidebar"));
    expect(search.style.width).toBe(getByLabelText("Toggle sidebar").style.width);
    fireEvent.click(search);
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
    cleanup();
    // Still no field, whatever the search state.
    const r = renderSidebar({ search: "abc" });
    expect(r.container.querySelector("input")).toBeNull();
  });

  it("renders folder names from folderTree", () => {
    const folderTree = [
      { name: "My Folder", _path: "My Folder", children: [], notes: [] },
      { name: "Another Folder", _path: "Another Folder", children: [], notes: [] },
    ];
    const { getByText } = renderSidebar({ folderTree });
    expect(getByText("My Folder")).toBeInTheDocument();
    expect(getByText("Another Folder")).toBeInTheDocument();
  });

  it("renders note titles under expanded folders", () => {
    const noteData = buildNoteData([
      { id: "n1", title: "First Note" },
      { id: "n2", title: "Second Note" },
    ]);
    const folderTree = [
      {
        name: "My Folder",
        _path: "My Folder",
        children: [],
        notes: ["n1", "n2"],
      },
    ];
    const expanded = { "My Folder": true };
    const { getByText } = renderSidebar({ folderTree, noteData, expanded });
    expect(getByText("First Note")).toBeInTheDocument();
    expect(getByText("Second Note")).toBeInTheDocument();
  });

  it("reads an unnamed note as a muted `Untitled`, never a blank row", () => {
    const noteData = buildNoteData([
      { id: "n1", title: "" },
      { id: "n2", title: "Untitled" },
    ]);
    const folderTree = [
      { name: "My Folder", _path: "My Folder", children: [], notes: ["n1", "n2"] },
    ];
    const { getAllByText } = renderSidebar({
      folderTree,
      noteData,
      expanded: { "My Folder": true },
    });
    const [unnamed, named] = getAllByText("Untitled");
    expect(unnamed.closest("[data-note-id]")).toHaveAttribute("data-note-id", "n1");
    expect(unnamed).toHaveStyle({ color: "#666" });
    expect(named.closest("[data-note-id]")).toHaveAttribute("data-note-id", "n2");
    expect(named.style.color).toBe("");
  });

  it("hides note titles when folder is collapsed", () => {
    const noteData = buildNoteData([{ id: "n1", title: "Hidden Note" }]);
    const folderTree = [
      {
        name: "My Folder",
        _path: "My Folder",
        children: [],
        notes: ["n1"],
      },
    ];
    const expanded = { "My Folder": false };
    const { queryByText } = renderSidebar({ folderTree, noteData, expanded });
    expect(queryByText("Hidden Note")).not.toBeInTheDocument();
  });

  it("opens a note when its row is clicked", () => {
    const handleNoteClick = vi.fn();
    const noteData = buildNoteData([{ id: "n1", title: "Clickable Note" }]);
    const folderTree = [
      {
        name: "My Folder",
        _path: "My Folder",
        children: [],
        notes: ["n1"],
      },
    ];
    const expanded = { "My Folder": true };
    const { getByText } = renderSidebar({ folderTree, noteData, expanded, handleNoteClick });
    fireEvent.click(getByText("Clickable Note"));
    expect(handleNoteClick).toHaveBeenCalledWith("n1", expect.anything());
  });

  it("calls toggle when a folder is clicked", () => {
    const toggle = vi.fn();
    const folderTree = [{ name: "Toggle Folder", _path: "Toggle Folder", children: [], notes: [] }];
    const { getByText } = renderSidebar({ folderTree, toggle });
    fireEvent.click(getByText("Toggle Folder"));
    expect(toggle).toHaveBeenCalledWith("Toggle Folder");
  });

  // No double-click rename on a folder (2026-09-16): the first click of the
  // pair toggled the folder under the field. Every click toggles; Rename is
  // the folder menu's.
  it("double-click on a folder only toggles it, twice, and renames nothing", () => {
    const toggle = vi.fn();
    const setRenamingFolder = vi.fn();
    const folderTree = [{ name: "Dbl Folder", _path: "Dbl Folder", children: [], notes: [] }];
    const { getByText } = renderSidebar({ folderTree, toggle, setRenamingFolder });
    const row = getByText("Dbl Folder");
    fireEvent.click(row, { detail: 1 });
    fireEvent.click(row, { detail: 2 });
    fireEvent.dblClick(row, { detail: 2 });
    expect(setRenamingFolder).not.toHaveBeenCalled();
    expect(toggle).toHaveBeenCalledTimes(2);
  });

  it("double-click on a note starts the inline rename", () => {
    const setRenamingNote = vi.fn();
    const noteData = buildNoteData([{ id: "n1", title: "Dbl Note" }]);
    const folderTree = [{ name: "F", _path: "F", children: [], notes: ["n1"] }];
    const expanded = { F: true };
    const { getByText } = renderSidebar({ folderTree, noteData, expanded, setRenamingNote });
    fireEvent.dblClick(getByText("Dbl Note"));
    expect(setRenamingNote).toHaveBeenCalledWith("n1");
  });

  it("renders an inline input for the renaming note and commits on Enter", () => {
    const renameNote = vi.fn();
    const setRenamingNote = vi.fn();
    const noteData = buildNoteData([{ id: "n1", title: "Old Name" }]);
    const folderTree = [{ name: "F", _path: "F", children: [], notes: ["n1"] }];
    const expanded = { F: true };
    const { getByLabelText, queryByText } = renderSidebar({
      folderTree,
      noteData,
      expanded,
      renameNote,
      setRenamingNote,
      renamingNote: "n1",
    });
    expect(queryByText("Old Name")).not.toBeInTheDocument();
    const input = getByLabelText("Rename note");
    fireEvent.keyDown(input, { key: "Enter", target: { value: "New Name" } });
    expect(renameNote).toHaveBeenCalledWith("n1", "New Name");
    expect(setRenamingNote).toHaveBeenCalledWith(null);
  });

  // On the phone a row's name is a size up, and a rename showed it a size
  // down: both rename fields hard-coded the desktop's 14px.
  it("on the phone, renaming a note or a folder keeps the name's size", async () => {
    vi.resetModules();
    vi.doMock("../../src/utils/platform", async (actual) => ({
      ...(await actual()),
      isPhone: true,
    }));
    try {
      const { default: PhoneSidebar } = await import("../../src/components/Sidebar.jsx");
      const { PHONE_LABEL_SIZE } = await import("../../src/constants/layout.js");
      const noteData = buildNoteData([{ id: "n1", title: "Old Name" }]);
      const folderTree = [{ name: "F", _path: "F", children: [], notes: ["n1"] }];
      const { getByLabelText } = renderSidebar({
        Component: PhoneSidebar,
        folderTree,
        noteData,
        expanded: { F: true },
        renamingNote: "n1",
        renamingFolder: "F",
      });
      expect(getByLabelText("Rename note").style.fontSize).toBe(`${PHONE_LABEL_SIZE}px`);
      expect(getByLabelText("Rename folder").style.fontSize).toBe(`${PHONE_LABEL_SIZE}px`);
    } finally {
      vi.doUnmock("../../src/utils/platform");
      vi.resetModules();
    }
  });

  it("on the phone, the pinned notes stand over the list, in the vault's order", async () => {
    vi.resetModules();
    vi.doMock("../../src/utils/platform", async (actual) => ({
      ...(await actual()),
      isPhone: true,
    }));
    try {
      const { default: PhoneSidebar } = await import("../../src/components/Sidebar.jsx");
      const noteData = {
        n1: { title: "Plan", blocks: [] },
        n2: { title: "Brief", blocks: [] },
      };
      const handleNoteClick = vi.fn();
      const { container, getByTestId } = renderSidebar({
        Component: PhoneSidebar,
        noteData,
        pinned: ["n2", "n1"],
        handleNoteClick,
      });
      const pins = [...container.querySelectorAll("[data-pinned-id]")];
      expect(pins.map((el) => el.dataset.pinnedId)).toEqual(["n2", "n1"]);
      expect(container.querySelector(".sidebar-scroll").contains(getByTestId("home-pinned"))).toBe(
        true,
      );
      fireEvent.click(pins[0]);
      expect(handleNoteClick).toHaveBeenCalledWith("n2", {});
    } finally {
      vi.doUnmock("../../src/utils/platform");
      vi.resetModules();
    }
  });

  // The phone's tree steps further than the desktop's (its rows are taller),
  // and the folder's guide moves with it.
  it("on the phone, a nested row and its folder's guide step the phone's step", async () => {
    vi.resetModules();
    vi.doMock("../../src/utils/platform", async (actual) => ({
      ...(await actual()),
      isPhone: true,
    }));
    try {
      const { default: PhoneSidebar } = await import("../../src/components/Sidebar.jsx");
      const layout = await import("../../src/constants/layout.js");
      const noteData = buildNoteData([{ id: "n1", title: "Deep Note" }]);
      const folderTree = [
        {
          name: "Outer",
          _path: "Outer",
          notes: [],
          children: [{ name: "Inner", _path: "Outer/Inner", children: [], notes: ["n1"] }],
        },
      ];
      const { getByText } = renderSidebar({
        Component: PhoneSidebar,
        folderTree,
        noteData,
        expanded: { Outer: true, "Outer/Inner": true },
      });
      const spine = layout.SPINE + layout.SIDEBAR_TREE_INSET;
      const step = layout.PHONE_TREE_INDENT;
      expect(step).not.toBe(layout.TREE_INDENT);
      const note = getByText("Deep Note").closest("[data-note-id]");
      expect(note.style.paddingLeft).toBe(`${spine + 2 * step - layout.ROW_INSET}px`);
      // Inner's guide: one step in, on its glyph's left side.
      const guide = note.parentElement.querySelector("[data-indent-guide]");
      expect(guide.style.left).toBe(`${spine + layout.TREE_GUIDE_X + step}px`);
    } finally {
      vi.doUnmock("../../src/utils/platform");
      vi.resetModules();
    }
  });

  // The rename field is invisible (2026-09-16): no border, fill or padding,
  // the row's own font, so the name does not move when it appears and the
  // selection is the whole signal; the row stands down under it (the
  // `is-renaming` hook, which GlobalStyles turns into no pill and no
  // trailing actions; jsdom cannot evaluate that sheet, so the hook is what
  // is asserted here).
  describe("the inline rename field", () => {
    const invisible = (input) => {
      expect(input.style.border).toBe("0px");
      expect(input.style.padding).toBe("0px");
      expect(input.style.background).toBe("transparent");
      expect(input.style.fontSize).toBe("14px");
      expect(input.style.fontWeight).toBe("400");
    };

    it("is invisible under a note's name and the row stands down", () => {
      const noteData = buildNoteData([{ id: "n1", title: "Old Name" }]);
      const folderTree = [{ name: "F", _path: "F", children: [], notes: ["n1"] }];
      const { getByLabelText } = renderSidebar({
        folderTree,
        noteData,
        expanded: { F: true },
        renamingNote: "n1",
      });
      const input = getByLabelText("Rename note");
      invisible(input);
      const row = input.closest('[role="treeitem"]');
      expect(row.classList.contains("is-renaming")).toBe(true);
      // The whole name is selected, Finder-style, ready to overwrite.
      expect([input.selectionStart, input.selectionEnd]).toEqual([0, "Old Name".length]);
    });

    it("is invisible under a folder's name, selects it, and the row stands down", () => {
      const noteData = buildNoteData([{ id: "n1", title: "Child" }]);
      const folderTree = [{ name: "Work", _path: "Work", children: [], notes: ["n1"] }];
      const { getByLabelText } = renderSidebar({
        folderTree,
        noteData,
        expanded: { Work: true },
        renamingFolder: "Work",
      });
      const input = getByLabelText("Rename folder");
      invisible(input);
      const row = input.closest('[role="treeitem"]');
      expect(row.classList.contains("is-renaming")).toBe(true);
      // Until 2026-09-16 the folder field opened with the caret at the end.
      expect([input.selectionStart, input.selectionEnd]).toEqual([0, "Work".length]);
    });
  });

  it("a note's rename field renames once on Enter (the blur after it is not a second), and never on Escape", () => {
    const noteData = buildNoteData([{ id: "n1", title: "Old" }]);
    const renameNote = vi.fn();
    const setRenamingNote = vi.fn();
    const folderTree = [{ name: "F", _path: "F", children: [], notes: ["n1"] }];
    const first = renderSidebar({
      folderTree,
      noteData,
      expanded: { F: true },
      renamingNote: "n1",
      renameNote,
      setRenamingNote,
    });
    const input = first.getByLabelText("Rename note");
    fireEvent.change(input, { target: { value: "New" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(renameNote).toHaveBeenCalledExactlyOnceWith("n1", "New");
    expect(setRenamingNote).toHaveBeenCalledWith(null);
    first.unmount();

    renameNote.mockClear();
    const second = renderSidebar({
      folderTree,
      noteData,
      expanded: { F: true },
      renamingNote: "n1",
      renameNote,
      setRenamingNote,
    });
    const again = second.getByLabelText("Rename note");
    fireEvent.change(again, { target: { value: "Typed" } });
    fireEvent.keyDown(again, { key: "Escape" });
    fireEvent.blur(again);
    expect(renameNote).not.toHaveBeenCalled();
  });

  it("renders folder rows without a disclosure chevron but keeps aria-expanded", () => {
    const noteData = buildNoteData([{ id: "n1", title: "Child Note" }]);
    const folderTree = [
      { name: "Open Folder", _path: "Open Folder", children: [], notes: ["n1"] },
      { name: "Shut Folder", _path: "Shut Folder", children: [], notes: ["n1"] },
    ];
    const { getByText } = renderSidebar({
      folderTree,
      noteData,
      expanded: { "Open Folder": true },
    });
    for (const [name, open] of [
      ["Open Folder", "true"],
      ["Shut Folder", "false"],
    ]) {
      const row = getByText(name).closest('[role="treeitem"]');
      expect(row.getAttribute("aria-expanded")).toBe(open);
      expect(row.querySelector(".lucide-chevron-right, .lucide-chevron-down")).toBeNull();
    }
  });

  it("renders no Trash/Recently Deleted section", () => {
    const { queryByText } = renderSidebar();
    expect(queryByText("Trash")).not.toBeInTheDocument();
    expect(queryByText("Recently Deleted")).not.toBeInTheDocument();
  });

  it("the Notes wordmark is a button that starts a note, beside New note", () => {
    const startNote = vi.fn();
    const createNote = vi.fn();
    const { getByRole } = renderSidebar({ startNote, createNote });
    fireEvent.click(getByRole("button", { name: "Notes: new note" }));
    expect(startNote).toHaveBeenCalledOnce();
    expect(createNote).not.toHaveBeenCalled();
    expect(settingsState.setSettingsOpen).not.toHaveBeenCalled();
  });

  it("has one row at the foot: Recently Deleted, and Settings as a gear beside it", () => {
    const onToggle = vi.fn();
    const { getByTestId } = renderSidebar({ recentlyDeleted: { open: false, onToggle } });
    const foot = getByTestId("sidebar-foot");
    const [bin, settings] = foot.children;
    expect(foot.children).toHaveLength(2);
    expect([bin.tagName, settings.tagName]).toEqual(["BUTTON", "BUTTON"]);
    expect(bin).toHaveAccessibleName("Recently Deleted");
    expect(settings).toHaveAccessibleName("Settings");
    expect(settings.textContent).toBe("");
    fireEvent.click(settings);
    expect(onToggle).not.toHaveBeenCalled();
    fireEvent.click(bin);
    expect(onToggle).toHaveBeenCalledOnce();
    expect(settingsState.setSettingsOpen).toHaveBeenCalledTimes(1);
  });

  it("opens Settings from the gear at the foot", () => {
    const { getByTestId, queryByRole, queryByText } = renderSidebar();
    fireEvent.click(getByTestId("sidebar-settings"));
    expect(queryByRole("menu")).not.toBeInTheDocument();
    expect(queryByText("About")).not.toBeInTheDocument();
    expect(settingsState.setSettingsOpen).toHaveBeenCalledWith(true);
  });

  // ── The Notes row and its controls (2026-09-12; Sort since 2026-09-16) ───
  // One row labelled `Notes` heads the list, with New folder and Sort on it,
  // revealed on row hover or focus. The storage folder's name is not shown
  // here at all; it lives in Settings → Storage. New note is the labelled
  // action row above it.

  it("labels the list Notes, not the storage folder, and carries the labelled New note", () => {
    const createNote = vi.fn();
    const { getByText, queryByText, getByRole } = renderSidebar({ createNote });
    expect(getByText("Notes")).toBeInTheDocument();
    expect(queryByText("My Vault")).not.toBeInTheDocument();
    expect(queryByText("Folders")).not.toBeInTheDocument();
    fireEvent.click(getByRole("button", { name: "New note" }));
    expect(createNote).toHaveBeenCalledWith(null);
  });

  // Both stay reachable however far the tree is scrolled: New note above
  // the scroller, the location's row stuck to its top (Pinned scrolls away
  // above it, so the scrollbar starts under New note).
  it("keeps New note above the list's scroller and the Notes row stuck to its top", () => {
    const { getByRole, getByText, container } = renderSidebar();
    const scroller = container.querySelector(".sidebar-scroll");
    const block = getByRole("button", { name: "New note" }).parentElement;
    expect(scroller.contains(block)).toBe(false);
    expect(block.compareDocumentPosition(scroller) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const stuck = getByText("Notes").closest("[data-drop-root]").parentElement;
    expect(stuck.parentElement).toBe(scroller);
    expect(stuck.style.position).toBe("sticky");
    expect(stuck.style.top).toBe("0px");
  });

  describe("Pinned", () => {
    const noteData = {
      n1: { title: "Plan", blocks: [] },
      n2: { title: "Plan", folder: "Work", blocks: [] },
      n3: { title: "Brief", folder: "Work", blocks: [] },
    };
    const pins = (c) => [...c.querySelectorAll("[data-pinned-id]")];

    it("is absent until something is pinned", () => {
      const { queryByTestId } = renderSidebar({ noteData });
      expect(queryByTestId("pinned-section")).toBeNull();
    });

    it("lists the pinned notes in their order, above the location's row, leaving out ones not here", () => {
      const { container, getByTestId } = renderSidebar({ noteData, pinned: ["n3", "gone", "n1"] });
      expect(pins(container).map((el) => el.dataset.pinnedId)).toEqual(["n3", "n1"]);
      const section = getByTestId("pinned-section");
      const root = container.querySelector("[data-drop-root]");
      expect(section.compareDocumentPosition(root) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(container.querySelector(".sidebar-scroll").contains(section)).toBe(true);
    });

    it("opens the note on a click, and is lit with the note's own row while it is open", () => {
      const handleNoteClick = vi.fn();
      const { container } = renderSidebar({
        noteData,
        pinned: ["n1"],
        activeNote: "n1",
        handleNoteClick,
        folderTree: [{ name: "Work", _path: "Work", children: [], notes: ["n1"] }],
        expanded: { Work: true },
      });
      const [pin] = pins(container);
      fireEvent.click(pin);
      expect(handleNoteClick).toHaveBeenCalledWith("n1", {});
      expect(pin.classList.contains("is-open")).toBe(true);
      expect(container.querySelector("[data-note-id='n1']").classList.contains("is-open")).toBe(
        true,
      );
    });

    it("names the folder of two pins that share a name, and of no other", () => {
      const { container } = renderSidebar({ noteData, pinned: ["n1", "n2", "n3"] });
      expect(pins(container).map((el) => el.querySelector("[data-pin-hint]")?.textContent)).toEqual(
        [undefined, "Work", undefined],
      );
    });

    it("folds from its name, on this device", () => {
      const { getByTestId } = renderSidebar({ noteData, pinned: ["n1"] });
      const toggle = getByTestId("pinned-toggle");
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(toggle);
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(localStorage.getItem("boojy-pinned-collapsed")).toBe("1");
      fireEvent.click(toggle);
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
    });
  });

  it("makes a root folder from the header's New folder control", () => {
    const createFolder = vi.fn();
    const { getByLabelText, queryByText } = renderSidebar({ createFolder });
    fireEvent.click(getByLabelText("New folder"));
    expect(createFolder).toHaveBeenCalledWith(null);
    // The old tree-style row is gone on desktop.
    expect(queryByText("New Folder")).not.toBeInTheDocument();
  });

  it("keeps the header and tree while a search runs: the palette owns the results", () => {
    const { getByText, queryByText } = renderSidebar({
      searchMode: true,
      search: "xyz",
      searchResults: { results: [], totalCount: 0 },
    });
    expect(getByText("Notes")).toBeInTheDocument();
    expect(queryByText(/No results for/)).not.toBeInTheDocument();
  });

  it("keeps the header, and renders no empty tree, when the vault has no rows", () => {
    const { getByText, getByLabelText, queryByRole } = renderSidebar({
      folderTree: [],
      sortedRootNotes: [],
    });
    expect(getByText("Notes")).toBeInTheDocument();
    expect(getByLabelText("New folder")).toBeInTheDocument();
    // An empty tree fails axe's aria-required-children.
    expect(queryByRole("tree")).not.toBeInTheDocument();
  });

  it("keeps the header while a search narrows the tree to nothing", () => {
    const { getByText } = renderSidebar({ search: "zzz", folderTree: [], sortedRootNotes: [] });
    expect(getByText("Notes")).toBeInTheDocument();
  });

  it("renders one tree named Notes: folders first, then root notes", () => {
    const noteData = buildNoteData([
      { id: "r1", title: "Loose Note" },
      { id: "n1", title: "Nested Note" },
    ]);
    const folderTree = [{ name: "Zed Folder", _path: "Zed Folder", children: [], notes: ["n1"] }];
    const { getAllByRole, getByRole } = renderSidebar({
      noteData,
      folderTree,
      sortedRootNotes: ["r1"],
      expanded: { "Zed Folder": true },
    });
    expect(getAllByRole("tree")).toHaveLength(1);
    const tree = getByRole("tree", { name: "Notes" });
    const rows = Array.from(tree.querySelectorAll('[role="treeitem"]')).map((r) =>
      r.textContent.trim(),
    );
    expect(rows[0]).toBe("Zed Folder");
    expect(rows[1]).toContain("Nested Note");
    expect(rows[2]).toContain("Loose Note");
  });

  it("marks the Notes row as the root drop target", () => {
    const { getByText } = renderSidebar({ sortedRootNotes: [] });
    expect(getByText("Notes").closest("[data-drop-root]")).not.toBeNull();
  });

  // ── The Sort menu (2026-09-16) ────────────────────────────────────────────
  // The row's ··· became a Sort glyph whose menu is the two modes alone, each
  // with its glyph and the chosen one marked with a check. Folders stay first
  // and alphabetical; the choice orders notes.

  it("opens the Sort menu with the current mode checked, and flips it", () => {
    const setSortMode = vi.fn();
    const { getByLabelText, getByRole, queryByRole, getAllByRole } = renderSidebar({
      setSortMode,
      sortMode: "recent",
    });
    expect(queryByRole("menu", { name: "Sort notes" })).not.toBeInTheDocument();
    fireEvent.click(getByLabelText("Sort"));
    const menu = getByRole("menu", { name: "Sort notes" });
    expect(menu).toBeInTheDocument();
    // Two radio items and nothing else: no New folder, no Reveal, no heading.
    expect(getAllByRole("menuitemradio")).toHaveLength(2);
    expect(queryByRole("menuitem")).toBeNull();
    const recent = getByRole("menuitemradio", { name: "Most recent" });
    const alpha = getByRole("menuitemradio", { name: "Alphabetical" });
    expect(recent).toHaveAttribute("aria-checked", "true");
    expect(alpha).toHaveAttribute("aria-checked", "false");
    // Each item carries a glyph; only the chosen one carries the check.
    expect(recent.querySelector("svg")).not.toBeNull();
    expect(alpha.querySelector("svg")).not.toBeNull();
    expect(recent.querySelector("[data-testid='sort-check']")).not.toBeNull();
    expect(alpha.querySelector("[data-testid='sort-check']")).toBeNull();
    fireEvent.click(alpha);
    expect(setSortMode).toHaveBeenCalledWith("alpha");
    expect(queryByRole("menu", { name: "Sort notes" })).not.toBeInTheDocument();
  });

  it("marks Alphabetical when it is the mode", () => {
    const { getByLabelText, getByRole } = renderSidebar({ sortMode: "alpha" });
    fireEvent.click(getByLabelText("Sort"));
    expect(getByRole("menuitemradio", { name: "Alphabetical" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(
      getByRole("menuitemradio", { name: "Alphabetical" }).querySelector(
        "[data-testid='sort-check']",
      ),
    ).not.toBeNull();
  });

  it("walks the Sort menu with the arrows and chooses with Enter, and Escape closes it", () => {
    const setSortMode = vi.fn();
    const { getByLabelText, getByRole, queryByRole } = renderSidebar({
      setSortMode,
      sortMode: "recent",
    });
    fireEvent.click(getByLabelText("Sort"));
    fireEvent.keyDown(document, { key: "ArrowDown" });
    fireEvent.keyDown(document, { key: "ArrowDown" });
    fireEvent.keyDown(document, { key: "Enter" });
    expect(setSortMode).toHaveBeenCalledWith("alpha");
    expect(queryByRole("menu", { name: "Sort notes" })).not.toBeInTheDocument();

    fireEvent.click(getByLabelText("Sort"));
    expect(getByRole("menu", { name: "Sort notes" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(queryByRole("menu", { name: "Sort notes" })).not.toBeInTheDocument();
  });

  // The Notes row's two controls are hidden at rest and revealed on row hover
  // or focus, held while the Sort menu is open (2026-09-16). jsdom can't
  // compute the stylesheet, so assert the DOM hooks: the shared class, inside
  // the header its selectors scope to, keyboard-reachable, and the held-open
  // classes on the row and the Sort control while its menu is up.
  it("keeps both list controls keyboard-reachable and on the one class", () => {
    const { getByLabelText } = renderSidebar();
    for (const name of ["New folder", "Sort"]) {
      const btn = getByLabelText(name);
      expect(btn.tabIndex).toBe(0);
      expect(btn.className).toBe("sidebar-section-action");
      expect(btn.closest(".sidebar-section-header")).not.toBeNull();
    }
  });

  it("holds the row's pair revealed, and Sort lit, while the Sort menu is open", () => {
    const { getByLabelText, queryByRole } = renderSidebar();
    const sort = getByLabelText("Sort");
    const header = sort.closest(".sidebar-section-header");
    expect(header.classList.contains("menu-open")).toBe(false);
    fireEvent.click(sort);
    expect(header.classList.contains("menu-open")).toBe(true);
    expect(sort.classList.contains("is-active")).toBe(true);
    expect(sort).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(queryByRole("menu")).toBeNull();
    expect(header.classList.contains("menu-open")).toBe(false);
    expect(sort.classList.contains("is-active")).toBe(false);
  });

  // A folder row's trailing New note and ··· (2026-09-16). jsdom can't
  // compute the reveal stylesheet, so assert the DOM hooks: both inside the
  // row, on the shared classes, tabIndex -1 (the row stays the keyboard
  // path), and each click reaching its action without toggling the folder.
  it("gives a folder row a trailing New note and ··· that act on that folder", () => {
    const createNote = vi.fn();
    const setCtxMenu = vi.fn();
    const toggle = vi.fn();
    const folderTree = [
      {
        name: "Work",
        _path: "Work",
        notes: [],
        children: [{ name: "Client", _path: "Work/Client", children: [], notes: [] }],
      },
    ];
    const { getAllByLabelText, getByLabelText } = renderSidebar({
      folderTree,
      expanded: { Work: true },
      createNote,
      setCtxMenu,
      toggle,
    });
    // Named for the folder, never the sidebar pill's own "New note".
    const newNotes = [getByLabelText("New note in Work"), getByLabelText("New note in Client")];
    const menus = getAllByLabelText("Folder actions");
    // One pair per folder row, nested rows included.
    expect(newNotes).toHaveLength(2);
    expect(menus).toHaveLength(2);
    for (const el of [...newNotes, ...menus]) {
      expect(el.tagName).toBe("SPAN");
      expect(el.getAttribute("role")).toBe("button");
      expect(el.tabIndex).toBe(-1);
      expect(el.className).toBe("sidebar-folder-action");
      expect(el.closest(".sidebar-folder-actions")).not.toBeNull();
      expect(el.closest(".sidebar-folder")).not.toBeNull();
    }
    fireEvent.click(newNotes[1]);
    expect(createNote).toHaveBeenCalledWith("Work/Client");
    fireEvent.click(menus[0]);
    // The menu is handed the row's rectangle with the gap either side (jsdom
    // rects are 0×0), so it can flip above the row rather than over it.
    expect(setCtxMenu).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "folder",
        id: "Work",
        anchor: { top: -4, bottom: 4, left: -8, right: 0 },
      }),
    );
    expect(toggle).not.toHaveBeenCalled();
  });

  it("holds a folder row's actions open while its menu is up", () => {
    const folderTree = [{ name: "Work", _path: "Work", notes: [], children: [] }];
    const { getByLabelText } = renderSidebar({ folderTree, ctxMenuFolderId: "Work" });
    const slot = getByLabelText("Folder actions").closest(".sidebar-folder-actions");
    expect(slot.style.opacity).toBe("1");
    expect(slot.style.width).toBe("44px");
  });

  it("renders note rows without a file glyph, at any depth", () => {
    const noteData = buildNoteData([
      { id: "r1", title: "Loose Note" },
      { id: "n1", title: "Nested Note" },
    ]);
    const folderTree = [{ name: "My Folder", _path: "My Folder", children: [], notes: ["n1"] }];
    const { getByText } = renderSidebar({
      noteData,
      sortedRootNotes: ["r1"],
      folderTree,
      expanded: { "My Folder": true },
    });
    for (const title of ["Loose Note", "Nested Note"]) {
      const row = getByText(title).closest("[data-note-id]");
      expect(row).not.toBeNull();
      // No document glyph — the row's only svg is the trailing ··· action.
      expect(row.querySelector("svg.lucide-file-text")).toBeNull();
    }
  });

  it("starts a note's title on the glyph column of its depth, like a folder's", () => {
    const noteData = buildNoteData([
      { id: "r1", title: "Loose Note" },
      { id: "n1", title: "Nested Note" },
    ]);
    const folderTree = [{ name: "My Folder", _path: "My Folder", children: [], notes: ["n1"] }];
    const { getByText } = renderSidebar({
      noteData,
      sortedRootNotes: ["r1"],
      folderTree,
      expanded: { "My Folder": true },
    });
    const root = getByText("Loose Note").closest("[data-note-id]");
    const nested = getByText("Nested Note").closest("[data-note-id]");
    const folder = getByText("My Folder").closest('[role="treeitem"]');
    // The pill is inset ROW_INSET from the panel, so the text lands on the
    // sidebar's spine (SPINE plus its own inset; root, flush with the folder
    // glyphs) and one indent in for a folder's note; a note row's padding is
    // exactly the folder row's at its depth.
    const spine = SPINE + SIDEBAR_TREE_INSET;
    expect(root.style.paddingLeft).toBe(`${spine - ROW_INSET}px`);
    expect(root.style.paddingLeft).toBe(folder.style.paddingLeft);
    expect(nested.style.paddingLeft).toBe(`${spine + TREE_INDENT - ROW_INSET}px`);
    // The step is less than a glyph, so a deep tree keeps its names' room,
    // and the folder's guide stands a whole step before its children: on the
    // folder's left side, never under its middle.
    expect(TREE_INDENT).toBeLessThan(SPINE_ICON);
    // The phone's taller rows step further, but still short of a name's
    // offset from its glyph: a child never lines up under its parent's name,
    // so the guides stay.
    expect(PHONE_TREE_INDENT).toBeGreaterThan(TREE_INDENT);
    expect(PHONE_TREE_INDENT).toBeLessThan(TEXT_COL - SPINE);
    expect(TREE_GUIDE_X).toBeLessThan(SPINE_ICON / 2);
  });

  it("draws a folder's guide behind the rows, so a lit row covers it", () => {
    const noteData = buildNoteData([{ id: "n1", title: "Nested Note" }]);
    const folderTree = [{ name: "My Folder", _path: "My Folder", children: [], notes: ["n1"] }];
    const { getByText } = renderSidebar({
      noteData,
      folderTree,
      expanded: { "My Folder": true },
    });
    const group = getByText("Nested Note").closest("[data-note-id]").parentElement;
    const guide = group.querySelector("[data-indent-guide]");
    // Under the folder's left side, on a whole pixel.
    expect(guide.style.left).toBe(`${SPINE + SIDEBAR_TREE_INSET + TREE_GUIDE_X}px`);
    expect(Number.isInteger(TREE_GUIDE_X)).toBe(true);
    // Under the rows, in the group's own stacking context (without one the
    // guide would go behind the panel).
    expect(guide.style.zIndex).toBe("-1");
    expect(group.style.isolation).toBe("isolate");
  });
});

describe("Sidebar vault menu and files", () => {
  // ── The vault menu and files that are not notes ───────────────────────────
  // The list's name is the vault folder's; it opens the vault menu, which
  // switches vault, says what the tree shows besides notes, and finds another.

  const VAULTS = [
    { path: "/v/University", name: "University", current: true, exists: true, cloud: false },
    { path: "/v/Notes", name: "Notes", current: false, exists: true, cloud: false },
    { path: "/v/Old", name: "Old Journal", current: false, exists: false, cloud: false },
  ];
  const FILES = [
    { path: "reading-list.pdf", attachment: false },
    { path: "attachments/diagram-1.png", attachment: true },
  ];

  it("names the list after the open vault, and says Notes with no vault list (web)", () => {
    const desktop = renderSidebar({ vaults: VAULTS });
    expect(desktop.getByTestId("vault-label")).toHaveTextContent("University");
    cleanup();
    const web = renderSidebar();
    expect(web.queryByTestId("vault-label")).toBeNull();
    expect(web.getByText("Notes")).toBeInTheDocument();
  });

  it("opens the vault menu: the open vault checked, a missing one disabled, another switches", () => {
    const onSwitchVault = vi.fn();
    const { getByTestId, getByRole, queryByRole } = renderSidebar({
      vaults: VAULTS,
      onSwitchVault,
    });
    fireEvent.click(getByTestId("vault-label"));
    expect(getByRole("menu", { name: "Storage location" })).toBeInTheDocument();
    const current = getByRole("menuitemradio", { name: "University" });
    expect(current).toHaveAttribute("aria-checked", "true");
    const missing = getByRole("menuitemradio", { name: /Old Journal/ });
    expect(missing).toHaveAttribute("aria-disabled", "true");
    expect(missing).toHaveTextContent("Not found");
    fireEvent.click(missing);
    expect(onSwitchVault).not.toHaveBeenCalled();
    fireEvent.click(getByRole("menuitemradio", { name: "Notes" }));
    expect(onSwitchVault).toHaveBeenCalledWith("/v/Notes");
    expect(queryByRole("menu", { name: "Storage location" })).toBeNull();
  });

  it("only switches: adding and revealing a location are Settings', through Manage", () => {
    const onManageVaults = vi.fn();
    const view = renderSidebar({ vaults: VAULTS, onManageVaults });
    fireEvent.click(view.getByTestId("vault-label"));
    const menu = view.getByRole("menu", { name: "Storage location" });
    expect(menu).not.toHaveTextContent("Open folder");
    expect(menu).not.toHaveTextContent("Show in Finder");
    fireEvent.click(view.getByRole("menuitem", { name: "Manage storage locations…" }));
    expect(onManageVaults).toHaveBeenCalled();
    expect(view.queryByRole("menu", { name: "Storage location" })).toBeNull();
  });

  it("shows other files by default, opens one on click, and hides them from the vault menu", () => {
    const onOpenFile = vi.fn();
    const view = renderSidebar({ vaults: VAULTS, otherFiles: FILES, onOpenFile });
    const row = view.getByRole("treeitem", { name: "reading-list.pdf" });
    fireEvent.click(row);
    expect(onOpenFile).toHaveBeenCalledWith("reading-list.pdf");
    // The attachment store is hidden until asked for.
    expect(view.queryByTestId("attachments-row")).toBeNull();
    fireEvent.click(view.getByTestId("vault-label"));
    const toggle = view.getByRole("menuitemcheckbox", { name: "Show other files" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    fireEvent.click(toggle);
    expect(view.queryByRole("treeitem", { name: "reading-list.pdf" })).toBeNull();
    // Remembered for this vault.
    expect(JSON.parse(localStorage.getItem("boojy-vault-view"))["/v/University"]).toEqual({
      otherFiles: false,
      attachments: false,
    });
  });

  it("shows the attachment store as its own row when asked, its files inside", () => {
    const toggle = vi.fn();
    const view = renderSidebar({
      vaults: VAULTS,
      otherFiles: FILES,
      toggle,
      expanded: { attachments: true },
    });
    fireEvent.click(view.getByTestId("vault-label"));
    fireEvent.click(view.getByRole("menuitemcheckbox", { name: "Show attachments" }));
    const store = view.getByTestId("attachments-row");
    expect(store).toHaveAttribute("aria-expanded", "true");
    expect(view.getByRole("treeitem", { name: "diagram-1.png" })).toBeInTheDocument();
    fireEvent.click(store);
    expect(toggle).toHaveBeenCalledWith("attachments");
  });

  it("opens a file's own menu on right-click", () => {
    const setCtxMenu = vi.fn();
    const view = renderSidebar({ vaults: VAULTS, otherFiles: FILES, setCtxMenu });
    fireEvent.contextMenu(view.getByRole("treeitem", { name: "reading-list.pdf" }));
    expect(setCtxMenu).toHaveBeenCalledWith(
      expect.objectContaining({ type: "file", id: "reading-list.pdf" }),
    );
  });
});

// The phone draws under Android's gesture bar, so Home's last row was left
// behind it, out of reach: the list keeps the bar's height clear at its end.
describe("Sidebar on the phone", () => {
  /** Home as the phone draws it. */
  const onPhone = async (run) => {
    vi.resetModules();
    vi.doMock("../../src/utils/platform", async (actual) => ({
      ...(await actual()),
      isPhone: true,
    }));
    try {
      const { default: PhoneSidebar } = await import("../../src/components/Sidebar.jsx");
      await run(PhoneSidebar);
    } finally {
      vi.doUnmock("../../src/utils/platform");
      vi.resetModules();
    }
  };

  // The list runs to the foot of the screen, with New note standing over its
  // corner: the button clears the gesture bar, and the list keeps room at its
  // end for the bar, the button and a little air, so its last row scrolls clear.
  it("has no foot but New note, which the list's last row scrolls clear of", () =>
    onPhone(async (PhoneSidebar) => {
      const { NAV_BAR_H } = await import("../../src/utils/uiScale");
      const { container, getByTestId, queryByTestId } = renderSidebar({
        Component: PhoneSidebar,
        recentlyDeleted: { open: false, onToggle: vi.fn() },
      });
      const button = getByTestId("home-new-note");
      expect(button.style.position).toBe("absolute");
      expect(button.style.bottom).toContain(NAV_BAR_H);
      expect(button.style.width).toBe("72px");
      expect(button.parentElement.style.height).toBe("0px");
      expect(queryByTestId("recently-deleted-row")).not.toBeInTheDocument();
      const scroller = container.querySelector(".sidebar-scroll");
      // The button's lift, its side and the air over it.
      expect(scroller.getAttribute("style")).toContain(`calc(${24 + 72 + 12}px + ${NAV_BAR_H})`);
    }));

  // The desktop's row at the sidebar's foot is a row of Home's menu here.
  it("opens Recently Deleted from Home's menu, above Settings", () =>
    onPhone(async (PhoneSidebar) => {
      const onToggle = vi.fn();
      const view = renderSidebar({
        Component: PhoneSidebar,
        recentlyDeleted: { open: false, onToggle },
      });
      fireEvent.click(view.getByTestId("home-more"));
      const rows = view.getAllByRole("menuitem").map((el) => el.textContent);
      expect(rows.slice(-2)).toEqual(["Recently Deleted", "Settings"]);
      fireEvent.click(view.getByTestId("home-recently-deleted"));
      expect(onToggle).toHaveBeenCalledOnce();
      expect(view.queryByRole("menu")).not.toBeInTheDocument();
    }));

  // One menu on Home, under the ···: the N is the brand, and leads nowhere.
  it("has one top row: the N, the Search field and the ···, whose menu holds New folder, Sort and Settings", () =>
    onPhone(async (PhoneSidebar) => {
      const onOpenSearch = vi.fn();
      const createFolder = vi.fn();
      const view = renderSidebar({ Component: PhoneSidebar, onOpenSearch, createFolder });
      expect(view.queryByTestId("sidebar-settings")).not.toBeInTheDocument();
      // The N leads nowhere: a tap takes the list back to its top.
      const list = view.container.querySelector(".sidebar-scroll");
      list.scrollTop = 300;
      fireEvent.click(view.getByTestId("home-mark"));
      await waitFor(() => expect(list.scrollTop).toBe(0));
      expect(settingsState.setSettingsOpen).not.toHaveBeenCalled();
      fireEvent.click(view.getByTestId("home-search"));
      expect(onOpenSearch).toHaveBeenCalledTimes(1);
      // The list has no row of its own: its name, New folder and Sort are the menu's.
      expect(view.queryByLabelText("New folder")).not.toBeInTheDocument();
      expect(view.queryByLabelText("Sort")).not.toBeInTheDocument();
      const more = view.getByTestId("home-more");
      expect(more.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(more);
      expect(more.getAttribute("aria-expanded")).toBe("true");
      expect(view.getAllByRole("menuitemradio").map((el) => el.textContent)).toEqual([
        "Most recent",
        "Alphabetical",
      ]);
      fireEvent.click(view.getByTestId("home-new-folder"));
      expect(createFolder).toHaveBeenCalledWith(null);
      expect(view.queryByRole("menu")).not.toBeInTheDocument();
      fireEvent.click(more);
      fireEvent.click(view.getByTestId("home-open-settings"));
      expect(settingsState.setSettingsOpen).toHaveBeenCalledWith(true);
    }));

  // A new phone's Home was a blank page: nothing said the app had loaded.
  it("says there are no notes yet while the list is empty, and only then", () =>
    onPhone(async (PhoneSidebar) => {
      const empty = renderSidebar({ Component: PhoneSidebar });
      expect(empty.getByText("No notes yet")).toBeInTheDocument();
      empty.unmount();
      const one = renderSidebar({
        Component: PhoneSidebar,
        noteData: { a: { id: "a", title: "First", folder: null, content: { blocks: [] } } },
        sortedRootNotes: ["a"],
      });
      expect(one.queryByText("No notes yet")).not.toBeInTheDocument();
      one.unmount();
      // Not while the notes are still being read: it stood for a moment over a location that had some.
      const reading = renderSidebar({ Component: PhoneSidebar, loaded: false });
      expect(reading.queryByText("No notes yet")).not.toBeInTheDocument();
    }));

  it("shows the notes edited last as cards, newest first, each a way to its note", () =>
    onPhone(async (PhoneSidebar) => {
      const handleNoteClick = vi.fn();
      const noteData = {
        a: { id: "a", title: "Old", folder: null, lastModified: 100, content: { blocks: [] } },
        b: {
          id: "b",
          title: "Shopping",
          folder: "Lists/Home",
          lastModified: 300,
          content: { blocks: [{ id: "1", type: "bullet", text: "**eggs**" }] },
        },
        c: { id: "c", title: "Draft", _draft: true, lastModified: 900, content: { blocks: [] } },
      };
      const view = renderSidebar({
        Component: PhoneSidebar,
        noteData,
        editedAt: { a: 200 },
        handleNoteClick,
      });
      const cards = view.getAllByTestId("recent-card");
      expect(cards.map((c) => c.firstChild.textContent)).toEqual(["Shopping", "Old"]);
      expect(cards[0].textContent).toContain("eggs");
      // The folder it is in, without the path to it.
      expect(cards[0].lastChild.textContent).toMatch(/^Home · /);
      fireEvent.click(cards[1]);
      expect(handleNoteClick).toHaveBeenCalledWith("a", expect.anything());
      // The list's name heads Home, above the scroller; the cards scroll with the list
      // and carry no heading of their own.
      const scroller = view.container.querySelector(".sidebar-scroll");
      expect(scroller.contains(view.getByTestId("recent-cards"))).toBe(true);
      expect(scroller.querySelector(".sidebar-section-header")).toBeNull();
      expect(view.queryByText("Recent")).not.toBeInTheDocument();
    }));

  // Sort orders the list and never filters it: the cards are what was edited last, either way.
  it("keeps the same cards whichever way the list is sorted", () =>
    onPhone(async (PhoneSidebar) => {
      const noteData = {
        z: { id: "z", title: "Zebra", folder: null, lastModified: 300, content: { blocks: [] } },
        a: { id: "a", title: "Apple", folder: null, lastModified: 100, content: { blocks: [] } },
      };
      for (const sortMode of ["recent", "alpha"]) {
        const view = renderSidebar({ Component: PhoneSidebar, noteData, sortMode });
        expect(view.getAllByTestId("recent-card").map((c) => c.firstChild.textContent)).toEqual([
          "Zebra",
          "Apple",
        ]);
        view.unmount();
      }
    }));

  it("shows no Recent section with no notes", () =>
    onPhone(async (PhoneSidebar) => {
      const view = renderSidebar({ Component: PhoneSidebar });
      expect(view.queryByTestId("recent-cards")).not.toBeInTheDocument();
    }));

  it("makes a note from the teal button at the foot, the only New note on Home", () =>
    onPhone(async (PhoneSidebar) => {
      const createNote = vi.fn();
      const view = renderSidebar({ Component: PhoneSidebar, createNote });
      const buttons = view.getAllByRole("button", { name: "New note" });
      expect(buttons).toHaveLength(1);
      expect(buttons[0].dataset.testid).toBe("home-new-note");
      fireEvent.click(buttons[0]);
      expect(createNote).toHaveBeenCalledWith(null);
    }));

  // The menu's first words are where the notes are: the location's own name,
  // else the Dropbox folder it syncs with, else the phone.
  it("names the open storage location in the menu: its own name, the Dropbox folder, or the phone", () =>
    onPhone(async (PhoneSidebar) => {
      const bound = (folder) => ({
        status: {
          state: folder === null ? "off" : "synced",
          folder,
          lastSynced: null,
          problems: [],
        },
        syncNow: vi.fn(),
      });
      /** The menu's first words, with or without Dropbox. */
      const named = (overrides) => {
        const view = renderSidebar({ Component: PhoneSidebar, ...overrides });
        fireEvent.click(view.getByTestId("home-more"));
        const words = (view.queryByTestId("home-sync") ?? view.getByTestId("home-location"))
          .textContent;
        expect(view.queryByText("Notes")).not.toBeInTheDocument();
        view.unmount();
        return words;
      };
      expect(named({ sync: bound("Work") })).toBe("WorkSynced");
      // A storage location's own name comes before the Dropbox folder it syncs with.
      expect(
        named({
          sync: bound("Work"),
          locations: [
            { id: "main", name: "Private", named: true, open: true, dropbox: null, phone: null },
            { id: "l1", name: "Other", named: true, open: false, dropbox: "Team", phone: null },
          ],
        }),
      ).toBe("PrivateSynced");
      // One with no name of its own follows sync as it is now, not as the list was read.
      expect(
        named({
          sync: bound("Work"),
          locations: [
            { id: "main", name: "Phone", named: false, open: true, dropbox: null, phone: null },
          ],
        }),
      ).toBe("WorkSynced");
      // The app folder itself, which the binding writes "".
      expect(named({ sync: bound("") })).toBe("Boojy NotesSynced");
      expect(named({ sync: bound(null) })).toBe("PhoneOn this phone only");
    }));

  // Switching is rare, and a wrong tap would move the whole list: Settings' alone.
  it("offers no other storage location on Home, and marks the ··· only while sync needs the person", () =>
    onPhone(async (PhoneSidebar) => {
      const status = (state, problems = []) => ({
        state,
        folder: "Work",
        lastSynced: null,
        problems,
        progress: null,
      });
      const locations = [
        { id: "main", name: "Work", named: true, open: true, dropbox: "Work", phone: null },
        {
          id: "l1",
          name: "Private",
          named: true,
          open: false,
          dropbox: null,
          phone: "Documents/P",
        },
      ];
      const syncNow = vi.fn();
      const view = renderSidebar({
        Component: PhoneSidebar,
        sync: { status: status("synced"), syncNow, signInAgain: vi.fn() },
        locations,
      });
      expect(view.getByTestId("home-more").getAttribute("aria-label")).toBe("More");
      expect(view.queryByTestId("home-sync-dot")).not.toBeInTheDocument();
      fireEvent.click(view.getByTestId("home-more"));
      expect(view.queryByText("Private")).not.toBeInTheDocument();
      expect(view.queryByText("Manage storage locations…")).not.toBeInTheDocument();
      // The location's row syncs now, and the menu stays for its answer.
      fireEvent.click(view.getByTestId("home-sync"));
      expect(syncNow).toHaveBeenCalledOnce();
      expect(view.getByRole("menu")).toBeInTheDocument();
      view.unmount();

      const signInAgain = vi.fn();
      const trouble = renderSidebar({
        Component: PhoneSidebar,
        sync: {
          status: status("problem", [{ kind: "signed-out" }]),
          syncNow: vi.fn(),
          signInAgain,
        },
        locations,
      });
      expect(trouble.getByTestId("home-more").getAttribute("aria-label")).toBe(
        "More. Sync needs attention",
      );
      expect(trouble.getByTestId("home-sync-dot")).toBeInTheDocument();
      fireEvent.click(trouble.getByTestId("home-more"));
      expect(trouble.getByTestId("home-sync").textContent).toBe("WorkSign in again");
      fireEvent.click(trouble.getByTestId("home-sync"));
      expect(signInAgain).toHaveBeenCalledOnce();
    }));

  // The desktop says nothing of sync: it has none of its own.
  it("shows no sync state on the desktop, whatever it is handed", () => {
    const sync = {
      status: { state: "problem", lastSynced: null, problems: [{ kind: "signed-out" }] },
      syncNow: vi.fn(),
      signInAgain: vi.fn(),
    };
    const view = renderSidebar({ sync });
    expect(view.queryByTestId("home-more")).not.toBeInTheDocument();
    expect(view.queryByTestId("home-sync-dot")).not.toBeInTheDocument();
    expect(view.getByText("Notes")).toBeInTheDocument();
  });
});
