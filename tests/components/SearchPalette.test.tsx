/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";

vi.mock("../../src/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: {
      TEXT: { primary: "#111", secondary: "#555", muted: "#888" },
      BG: { elevated: "#fff", surface: "#f2f2f2", hover: "#e8e8e8", divider: "#ddd" },
      ACCENT: { primary: "#2A737D", onAccent: "#fff", text: "#2A737D" },
      modalShadow: "0 8px 24px rgba(0,0,0,0.2)",
    },
  }),
}));
vi.mock("../../src/context/LayoutContext", () => ({
  useLayout: () => ({ accentColor: "#2A737D" }),
}));
vi.mock("../../src/context/NoteDataContext", () => ({
  useNoteData: () => ({ noteData: state.noteData }),
}));
vi.mock("../../src/context/SidebarContext", () => ({
  useSidebar: () => state.sidebar,
}));

import SearchPalette from "../../src/components/SearchPalette";
import { buildSearchIndex, searchNotes, type SearchResult } from "../../src/utils/search";
import { extractAllTags } from "../../src/utils/tags";
import type { NoteData } from "../../src/types/notes";

const bodyHit: SearchResult = {
  noteId: "n2",
  title: "Week 3 lecture",
  folder: "Uni/COMP336",
  score: 1,
  matchIn: "body",
  titleRanges: [],
  snippet: { text: "…compare with the boojy sidebar…", ranges: [[18, 23]] },
  matchBlockId: "b7",
  lastModified: 0,
};
const titleHit: SearchResult = {
  noteId: "n1",
  title: "Boojy Notes Ideas",
  folder: null,
  score: 4,
  matchIn: "title",
  titleRanges: [[0, 5]],
  snippet: null,
  matchBlockId: null,
  lastModified: 0,
};

const noteData: NoteData = {
  n1: {
    title: "Boojy Notes Ideas",
    folder: null,
    content: { title: "", blocks: [{ id: "b1", type: "p", text: "#work #home" }] },
  },
  n2: {
    title: "Week 3 lecture",
    folder: "Uni/COMP336",
    content: { title: "", blocks: [{ id: "b7", type: "p", text: "#work" }] },
  },
  n3: { title: "Plan", folder: null, content: { title: "", blocks: [] } },
  n4: { title: "Shopping", folder: "Home", content: { title: "", blocks: [] } },
} as never;

const state: { noteData: NoteData; sidebar: Record<string, unknown> } = {
  noteData,
  sidebar: {},
};

const RECENTS = ["n1", "n3", "n4"];
function setup(over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) {
  state.noteData = noteData;
  state.sidebar = {
    search: "",
    setSearch: vi.fn(),
    searchResults: { results: [], totalCount: 0 },
    flushSearch: vi.fn(() => ({ results: [], flushed: false })),
    tagFilter: null,
    setTagFilter: vi.fn(),
    tags: extractAllTags(noteData),
    ...over,
  };
  const onOpenResult = vi.fn();
  const onClose = vi.fn();
  const utils = render(
    <SearchPalette
      onOpenResult={onOpenResult}
      onClose={onClose}
      recentIds={RECENTS}
      currentNoteId="n1"
      {...props}
    />,
  );
  return { ...utils, onOpenResult, onClose };
}
const rows = (c: HTMLElement) => [...c.querySelectorAll("[data-search-index]")];
const current = (c: HTMLElement) => c.querySelector('[data-search-index][aria-selected="true"]');

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("SearchPalette", () => {
  it("opens on the recent notes, labelled, the open note left out, none highlighted", () => {
    const { container, getByRole, getByLabelText, getByText } = setup();
    expect(getByRole("dialog", { name: "Search" })).toBeInTheDocument();
    const field = getByLabelText("Search notes");
    expect(field).toHaveFocus();
    expect(getByText("Recent")).toBeInTheDocument();
    expect(rows(container).map((r) => r.textContent)).toEqual(["Plan", "ShoppingHome"]);
    expect(current(container)).toBeNull();
    expect(field).not.toHaveAttribute("aria-activedescendant");
  });

  it("Enter with no recent highlighted does nothing", () => {
    const { getByLabelText, onOpenResult, onClose } = setup();
    fireEvent.keyDown(getByLabelText("Search notes"), { key: "Enter" });
    expect(onOpenResult).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Down takes the first recent and Up the last; Enter opens it at the top", () => {
    const { container, getByLabelText, onOpenResult, onClose } = setup();
    const field = getByLabelText("Search notes");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(current(container)?.textContent).toBe("Plan");
    expect(field).toHaveAttribute("aria-activedescendant", "search-option-0");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(current(container)?.textContent).toContain("Shopping");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onOpenResult).toHaveBeenCalledWith("n4", null);
    expect(onClose).toHaveBeenCalledTimes(1);
    cleanup();

    const again = setup();
    fireEvent.keyDown(again.getByLabelText("Search notes"), { key: "ArrowUp" });
    expect(current(again.container)?.textContent).toContain("Shopping");
  });

  it("the pointer highlights a recent only when it moves", () => {
    const { container } = setup();
    const move = (movementX: number) => {
      const e = new MouseEvent("mousemove", { bubbles: true });
      Object.defineProperty(e, "movementX", { value: movementX });
      fireEvent(rows(container)[1], e);
    };
    // What Chromium sends when the list appears under a pointer at rest.
    move(0);
    expect(current(container)).toBeNull();
    move(1);
    expect(current(container)?.textContent).toContain("Shopping");
  });

  it("typing highlights the first result, and clearing the field leaves none", () => {
    const over = { search: "plan", searchResults: { results: [titleHit, bodyHit], totalCount: 2 } };
    const { container, rerender } = setup(over);
    expect(current(container)?.textContent).toBe("Boojy Notes Ideas");
    state.sidebar = { ...state.sidebar, search: "" };
    rerender(
      <SearchPalette
        onOpenResult={vi.fn()}
        onClose={vi.fn()}
        recentIds={RECENTS}
        currentNoteId="n1"
      />,
    );
    expect(rows(container)).toHaveLength(2);
    expect(current(container)).toBeNull();
  });

  it("says so when there are no recents yet (the open note alone is none)", () => {
    const { container, queryByText, getByText } = setup({}, { recentIds: ["n1"] });
    expect(rows(container)).toHaveLength(0);
    expect(queryByText("Recent")).not.toBeInTheDocument();
    expect(getByText("No recent notes yet")).toBeInTheDocument();
  });

  it("types into the shared search state", () => {
    const setSearch = vi.fn();
    const { getByLabelText } = setup({ setSearch });
    fireEvent.change(getByLabelText("Search notes"), { target: { value: "boo" } });
    expect(setSearch).toHaveBeenCalledWith("boo");
  });

  it("draws a title hit on one line and a body hit with one excerpt, folders on the right", () => {
    const { container, getByText, queryByText } = setup({
      search: "boojy",
      searchResults: { results: [titleHit, bodyHit], totalCount: 2 },
    });
    const list = rows(container);
    expect(list).toHaveLength(2);
    expect(list[0].textContent).toBe("Boojy Notes Ideas");
    expect(list[1].textContent).toContain("compare with the boojy sidebar");
    expect(getByText("Uni / COMP336")).toBeInTheDocument();
    expect(getByText("2 results")).toBeInTheDocument();
    expect(queryByText("Recent")).not.toBeInTheDocument();
  });

  it("Enter runs a pending query first and opens the first of the fresh results", () => {
    const flushSearch = vi.fn(() => ({ results: [bodyHit, titleHit], flushed: true }));
    const { getByLabelText, onOpenResult } = setup({
      search: "boojy",
      searchResults: { results: [titleHit], totalCount: 1 },
      flushSearch,
    });
    fireEvent.keyDown(getByLabelText("Search notes"), { key: "Enter" });
    expect(flushSearch).toHaveBeenCalledTimes(1);
    expect(onOpenResult).toHaveBeenCalledWith("n2", "b7", expect.any(Array));
  });

  it("Enter with nothing pending opens the highlighted row, with its matched block", () => {
    const flushSearch = vi.fn(() => ({ results: [titleHit, bodyHit], flushed: false }));
    const { getByLabelText, onOpenResult, onClose } = setup({
      search: "boojy",
      searchResults: { results: [titleHit, bodyHit], totalCount: 2 },
      flushSearch,
    });
    const field = getByLabelText("Search notes");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onOpenResult).toHaveBeenCalledWith("n2", "b7", expect.any(Array));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("highlights the row Enter opens, whatever folder each hit is in (review §4.3)", () => {
    const data = {
      root: {
        id: "root",
        title: "Notes",
        folder: null,
        content: { blocks: [{ id: "b1", type: "p", text: "The plan is simple." }] },
      },
      work: {
        id: "work",
        title: "Plan",
        folder: "Work",
        content: { blocks: [{ id: "b2", type: "p", text: "Plan body." }] },
      },
    } as never;
    const raw = searchNotes("plan", buildSearchIndex(data));
    expect(raw.results.map((r) => r.title)).toEqual(["Plan", "Notes"]);
    const searchResults = { results: raw.results, totalCount: raw.totalCount };
    for (const idx of [0, 1]) {
      const t = setup({
        search: "plan",
        searchResults,
        flushSearch: () => ({ results: raw.results, flushed: false }),
      });
      const field = t.getByLabelText("Search notes");
      for (let i = 0; i < idx; i++) fireEvent.keyDown(field, { key: "ArrowDown" });
      expect(current(t.container)).toBe(rows(t.container)[idx]);
      fireEvent.keyDown(field, { key: "Enter" });
      expect(t.onOpenResult).toHaveBeenCalledWith(
        raw.results[idx].noteId,
        raw.results[idx].matchBlockId,
        ["plan"],
      );
      cleanup();
    }
  });

  it("keeps the highlight when the same results land again as a new array", () => {
    const first = { results: [titleHit, bodyHit], totalCount: 2 };
    const t = setup({ search: "boojy", searchResults: first });
    fireEvent.keyDown(t.getByLabelText("Search notes"), { key: "ArrowDown" });
    expect(current(t.container)?.textContent).toContain("Week 3 lecture");
    state.sidebar = {
      ...state.sidebar,
      searchResults: { results: [{ ...titleHit }, { ...bodyHit }], totalCount: 2 },
    };
    t.rerender(
      <SearchPalette
        onOpenResult={t.onOpenResult}
        onClose={t.onClose}
        recentIds={[]}
        currentNoteId="n1"
      />,
    );
    expect(current(t.container)?.textContent).toContain("Week 3 lecture");
    state.sidebar = { ...state.sidebar, searchResults: { results: [bodyHit], totalCount: 1 } };
    t.rerender(
      <SearchPalette
        onOpenResult={t.onOpenResult}
        onClose={t.onClose}
        recentIds={[]}
        currentNoteId="n1"
      />,
    );
    expect(current(t.container)).toBe(rows(t.container)[0]);
  });

  it("opens a clicked row", () => {
    const { getByText, onOpenResult } = setup({
      search: "boojy",
      searchResults: { results: [titleHit, bodyHit], totalCount: 2 },
    });
    fireEvent.click(getByText("Week 3 lecture"));
    expect(onOpenResult).toHaveBeenCalledWith("n2", "b7", expect.any(Array));
  });

  it("closes on Escape in one press and on a click outside the panel", () => {
    const { getByLabelText, getByRole, onClose } = setup({ tagFilter: "work", search: "x" });
    fireEvent.keyDown(getByLabelText("Search notes"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(getByRole("presentation"));
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("closes on Escape from anywhere in the panel, and a press on its ground keeps focus", () => {
    const { getByRole, getByText, onClose } = setup({ search: "zzz" });
    // A press on text that is no control must not drop focus on the page.
    expect(fireEvent.mouseDown(getByText(/No notes match/))).toBe(false);
    fireEvent.keyDown(getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("says when nothing matches", () => {
    const { getByText } = setup({ search: "zzz" });
    expect(getByText(/No notes match “zzz”/)).toBeInTheDocument();
  });

  it("a # lists tags as rows, most used first, filtered by what follows", () => {
    const { container, getByText, queryByText } = setup({ search: "#" });
    expect(rows(container).map((r) => r.textContent)).toEqual(["#work2", "#home1"]);
    expect(queryByText(/No notes match/)).not.toBeInTheDocument();
    cleanup();
    const t = setup({ search: "#ho" });
    expect(rows(t.container).map((r) => r.textContent)).toEqual(["#home1"]);
    cleanup();
    const none = setup({ search: "#zz" });
    expect(none.getByText(/No tags match “#zz”/)).toBeInTheDocument();
    expect(getByText).toBeDefined();
  });

  it("Enter, Tab or a click on a tag row makes it the filter and empties the field", () => {
    for (const key of ["Enter", "Tab"]) {
      const setTagFilter = vi.fn();
      const setSearch = vi.fn();
      const t = setup({ search: "#ho", setTagFilter, setSearch });
      fireEvent.keyDown(t.getByLabelText("Search notes"), { key });
      expect(setTagFilter).toHaveBeenCalledWith("home", "");
      expect(setSearch).toHaveBeenCalledWith("");
      cleanup();
    }
    const setTagFilter = vi.fn();
    const t = setup({ search: "#", setTagFilter });
    fireEvent.click(t.getByText("#home"));
    expect(setTagFilter).toHaveBeenCalledWith("home", "");
  });

  it("with a filter, the chip is in the field, the placeholder counts the notes and results are listed", () => {
    const { getByTestId, getByLabelText, container } = setup({
      tagFilter: "work",
      searchResults: { results: [titleHit, bodyHit], totalCount: 2 },
    });
    expect(getByTestId("search-tag-chip").textContent).toContain("#work");
    expect(getByLabelText("Search notes")).toHaveAttribute("placeholder", "Search 2 notes");
    expect(rows(container)).toHaveLength(2);
  });

  it("the × removes the filter; Backspace on an empty field puts the tag back as text", () => {
    const setTagFilter = vi.fn();
    const setSearch = vi.fn();
    const t = setup({ tagFilter: "work", setTagFilter, setSearch });
    fireEvent.click(t.getByLabelText("Remove #work filter"));
    expect(setTagFilter).toHaveBeenCalledWith(null, "");
    fireEvent.keyDown(t.getByLabelText("Search notes"), { key: "Backspace" });
    expect(setTagFilter).toHaveBeenCalledWith(null, "#work");
    expect(setSearch).toHaveBeenCalledWith("#work");
  });

  it("says when nothing under a filter matches", () => {
    const a = setup({ tagFilter: "work", search: "zzz" });
    expect(a.getByText(/No notes tagged #work match “zzz”/)).toBeInTheDocument();
    cleanup();
    const b = setup({ tagFilter: "nobody" });
    expect(b.getByText(/No notes tagged #nobody/)).toBeInTheDocument();
  });

  const folders = ["Uni", "Uni/COMP336", "Home", "Projects/Boojy"];

  it("a folder whose name matches is a row, under a note named at least as well", () => {
    const { container } = setup({
      search: "boojy",
      searchResults: { results: [titleHit, bodyHit], totalCount: 2, query: "boojy" },
      folderList: folders,
    });
    expect(rows(container).map((r) => r.textContent)).toEqual([
      "Boojy Notes Ideas",
      "BoojyProjects",
      expect.stringContaining("Week 3 lecture"),
    ]);
    cleanup();
    const uni = setup({
      search: "uni",
      searchResults: { results: [bodyHit], totalCount: 1, query: "uni" },
      folderList: folders,
    });
    expect(rows(uni.container)[0].textContent).toBe("Uni");
  });

  it("Enter on a folder makes it the chip and empties the field; a fresh query is read whole", () => {
    const setFolderFilter = vi.fn();
    const setSearch = vi.fn();
    const flushSearch = vi.fn(() => ({ results: [bodyHit], query: "uni", flushed: true }));
    const t = setup({
      search: "uni",
      searchResults: { results: [], totalCount: 0, query: "un" },
      folderList: folders,
      flushSearch,
      setFolderFilter,
      setSearch,
    });
    fireEvent.keyDown(t.getByLabelText("Search notes"), { key: "Enter" });
    expect(setFolderFilter).toHaveBeenCalledWith("Uni", "");
    expect(setSearch).toHaveBeenCalledWith("");
    expect(t.onOpenResult).not.toHaveBeenCalled();
  });

  it("under a folder chip: no folder rows, paths read from inside it, the placeholder counts", () => {
    const { getByTestId, getByLabelText, container, queryByText } = setup({
      folderFilter: "Uni",
      folderList: folders,
      searchResults: { results: [bodyHit], totalCount: 1, query: "" },
    });
    expect(getByTestId("search-folder-chip").textContent).toBe("Uni");
    expect(getByLabelText("Search notes")).toHaveAttribute("placeholder", "Search 1 note");
    expect(rows(container)).toHaveLength(1);
    expect(queryByText("Uni / COMP336")).not.toBeInTheDocument();
    expect(rows(container)[0].textContent).toContain("COMP336");
  });

  it("Backspace on an empty field takes the last chip back to text: the tag, then the folder", () => {
    const setFolderFilter = vi.fn();
    const setTagFilter = vi.fn();
    const setSearch = vi.fn();
    const both = setup({
      folderFilter: "Uni/COMP336",
      tagFilter: "work",
      setFolderFilter,
      setTagFilter,
      setSearch,
    });
    fireEvent.keyDown(both.getByLabelText("Search notes"), { key: "Backspace" });
    expect(setTagFilter).toHaveBeenCalledWith(null, "#work");
    expect(setFolderFilter).not.toHaveBeenCalled();
    cleanup();
    const one = setup({ folderFilter: "Uni/COMP336", setFolderFilter, setSearch });
    fireEvent.keyDown(one.getByLabelText("Search notes"), { key: "Backspace" });
    expect(setFolderFilter).toHaveBeenCalledWith(null, "COMP336");
    expect(setSearch).toHaveBeenCalledWith("COMP336");
    fireEvent.click(one.getByLabelText("Remove COMP336 folder filter"));
    expect(setFolderFilter).toHaveBeenCalledWith(null, "");
  });

  it("names the folder and the tag when nothing in them matches", () => {
    const t = setup({ folderFilter: "Uni", tagFilter: "work", search: "zzz" });
    expect(t.getByText(/No notes in Uni tagged #work match “zzz”/)).toBeInTheDocument();
  });

  it("when nothing matches, one row creates the note, in the chip's folder", () => {
    const onCreateNote = vi.fn();
    const t = setup({ search: "exam notes", folderFilter: "Uni" }, { onCreateNote });
    expect(rows(t.container).map((r) => r.textContent)).toEqual(["Create “exam notes”Uni"]);
    fireEvent.keyDown(t.getByLabelText("Search notes"), { key: "Enter" });
    expect(onCreateNote).toHaveBeenCalledWith("Uni", "exam notes");
    expect(t.onClose).toHaveBeenCalled();
    cleanup();
    // Not under a tag chip: the new note would not carry the tag.
    const tagged = setup({ search: "exam", tagFilter: "work" }, { onCreateNote });
    expect(rows(tagged.container)).toHaveLength(0);
    expect(tagged.getByText(/No notes tagged #work match “exam”/)).toBeInTheDocument();
  });

  it("offers Create, or says nothing matches, only once the results answer the text typed", () => {
    const onCreateNote = vi.fn();
    // Results for an earlier keystroke (or none yet) are not an answer to "Tes".
    for (const applied of ["", "Te"]) {
      const t = setup(
        { search: "Tes", searchResults: { results: [], totalCount: 0, query: applied } },
        { onCreateNote },
      );
      expect(rows(t.container)).toHaveLength(0);
      expect(t.queryByText(/No notes match/)).not.toBeInTheDocument();
      cleanup();
    }
    const settled = setup(
      { search: "Tes", searchResults: { results: [], totalCount: 0, query: "Tes" } },
      { onCreateNote },
    );
    expect(rows(settled.container).map((r) => r.textContent)).toEqual(["Create “Tes”"]);
  });

  it("the × on a chip keeps searching the text in the field", () => {
    const setFolderFilter = vi.fn();
    const setTagFilter = vi.fn();
    const f = setup({ search: "exam", folderFilter: "Uni", setFolderFilter });
    fireEvent.click(f.getByLabelText("Remove Uni folder filter"));
    expect(setFolderFilter).toHaveBeenCalledWith(null, "exam");
    cleanup();
    const t = setup({ search: "exam", tagFilter: "work", setTagFilter });
    fireEvent.click(t.getByLabelText("Remove #work filter"));
    expect(setTagFilter).toHaveBeenCalledWith(null, "exam");
  });

  const files = [
    { path: "Uni/Report.pdf", attachment: false },
    { path: "attachments/report shot.png", attachment: true },
  ];

  it("a file is a row by its name, extension muted; Enter opens it in its own app", () => {
    const onOpenFile = vi.fn();
    const t = setup(
      { search: "report", searchResults: { results: [], totalCount: 0, query: "report" } },
      { otherFiles: files, onOpenFile },
    );
    expect(rows(t.container).map((r) => r.textContent)).toEqual(["Report.pdfUni"]);
    expect(t.getByText("1 result")).toBeInTheDocument();
    fireEvent.keyDown(t.getByLabelText("Search notes"), { key: "Enter" });
    expect(onOpenFile).toHaveBeenCalledWith("Uni/Report.pdf");
    expect(t.onClose).toHaveBeenCalled();
    cleanup();
    // A tag chip leaves no files: a file carries no tags.
    const tagged = setup(
      {
        search: "report",
        tagFilter: "work",
        searchResults: { results: [], totalCount: 0, query: "report" },
      },
      { otherFiles: files, onOpenFile },
    );
    expect(rows(tagged.container)).toHaveLength(0);
  });

  it("opening a note hands over the words searched, to tint in it", () => {
    const { getByLabelText, onOpenResult } = setup({
      search: 'boojy "side bar"',
      searchResults: { results: [bodyHit], totalCount: 1, query: 'boojy "side bar"' },
    });
    fireEvent.keyDown(getByLabelText("Search notes"), { key: "Enter" });
    expect(onOpenResult).toHaveBeenCalledWith("n2", "b7", ["boojy", "side bar"]);
  });

  it("follows the file list when files change outside the app, the query unchanged", () => {
    const onOpenFile = vi.fn();
    // A stable folder list, as the app passes: a fresh default would recompute
    // the rows on every render and hide the stale memo.
    const sidebar = {
      search: "pdf",
      searchResults: { results: [], totalCount: 0, query: "pdf" },
      folderList: [],
    };
    const t = setup(sidebar, {
      otherFiles: [{ path: "Report.pdf", attachment: false }],
      onOpenFile,
    });
    expect(rows(t.container).map((r) => r.textContent)).toEqual(["Report.pdf"]);
    t.rerender(
      <SearchPalette
        onOpenResult={t.onOpenResult}
        onClose={t.onClose}
        recentIds={RECENTS}
        currentNoteId="n1"
        otherFiles={[{ path: "Updated.pdf", attachment: false }]}
        onOpenFile={onOpenFile}
      />,
    );
    expect(rows(t.container).map((r) => r.textContent)).toEqual(["Updated.pdf"]);
  });
});
