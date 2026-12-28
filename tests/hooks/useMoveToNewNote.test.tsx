/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Block, Note, NoteData } from "../../src/types/notes";
import { blocksToMarkdown, markdownToBlocks } from "../../src/utils/markdown";
import { fileText } from "../../src/utils/moveToNote";

type Api = Record<string, unknown> | null;
let api: Api = null;
vi.mock("../../src/services/apiProvider", () => ({ getAPI: () => api }));

import { useHistory } from "../../src/hooks/useHistory.js";
import { useMoveToNewNote } from "../../src/hooks/useMoveToNewNote";

const SRC = "Intro.\n\n## Plan\n\nOne.\n\nEnd.\n";
const MOVED = "Intro.\n\n[[Plan]]\n\nEnd.\n";

/** A disk of notes by id, behaving as the main process does for what this hook asks of it. */
function disk() {
  const files = new Map<
    string,
    { title: string; text: string; file: string; folder?: string | null }
  >();
  const folders = ["Work", "Life"];
  let inode = 0;
  const calls: string[] = [];
  const names = (folder: string | null) =>
    new Set([...files.values()].filter((f) => (f.folder ?? null) === folder).map((f) => f.title));
  return {
    files,
    folders,
    readFolders: vi.fn(async () => folders),
    calls,
    writeNote: vi.fn(async (note: Note & { id: string }) => {
      calls.push(`write ${note.id === "src" ? "source" : "new"}`);
      const own = files.get(note.id);
      let title = note.title;
      if (own?.title !== title)
        for (let i = 2; names(note.folder ?? null).has(title); i++) title = `${note.title}-${i}`;
      const file = `1:${++inode}`;
      files.set(note.id, { title, text: fileText(note), file, folder: note.folder });
      return { filePath: `/${title}.md`, title, file, ...(own ? null : { created: true }) };
    }),
    trashUntouchedNote: vi.fn(
      async (n: {
        id: string;
        file: string;
        text: string;
        source: { id: string; text: string };
      }) => {
        calls.push("take back");
        const f = files.get(n.id);
        const ok =
          f?.file === n.file && f.text === n.text && files.get(n.source.id)?.text === n.source.text;
        if (ok) files.delete(n.id);
        return { trashed: ok };
      },
    ),
  };
}

function setup({ md = SRC, others = {} as NoteData, web = false } = {}) {
  const d = disk();
  api = web ? {} : d;
  d.files.set("src", { title: "Source", text: md, file: "1:0" });
  const start: NoteData = {
    src: {
      id: "src",
      title: "Source",
      folder: null,
      content: { title: "Source", blocks: markdownToBlocks(md) as Block[] },
    },
    ...others,
  };
  const activeNoteRef = { current: "src" as string | null };
  const showToast = vi.fn(() => 1);
  const flush = { ok: true, during: null as null | (() => void) };
  const view = renderHook(() => {
    const [data, setData] = useState<NoteData>(start);
    const gen = useRef(0);
    const h = useHistory(data, setData, gen, activeNoteRef);
    const moved = useMoveToNewNote({
      noteDataRef: h.noteDataRef,
      activeNoteRef,
      unflushedNotes: h.unflushedNotes,
      syncGeneration: gen,
      otherFiles: [],
      flushAll: async () => {
        flush.during?.();
        if (!flush.ok) return false;
        if (web) return true;
        for (const id of [...h.unflushedNotes.current] as string[]) {
          const note = h.noteDataRef.current[id];
          if (note) await d.writeNote(note);
          h.unflushedNotes.current.delete(id);
        }
        return true;
      },
      commitNoteData: h.commitNoteData,
      adoptNoteData: h.adoptNoteData,
      takeNoteFromDisk: h.applyExternalNote,
      forgetTrashed: (id) =>
        h.adoptNoteData((prev: NoteData) => {
          const { [id]: _, ...rest } = prev;
          return rest;
        }),
      undo: h.undo,
      redo: h.redo,
      nextRedoBeside: h.nextRedoBeside,
      onMoved: vi.fn(),
      showToast,
    });
    return { h, moved };
  });
  const data = () => view.result.current.h.noteDataRef.current as NoteData;
  const text = (id = "src") => blocksToMarkdown(data()[id].content.blocks);
  const newIds = () => Object.keys(data()).filter((id) => id !== "src" && !(id in others));
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 5))));
  return {
    d,
    flush,
    activeNoteRef,
    showToast,
    data,
    text,
    newIds,
    settle,
    ids: (from: number, to: number) =>
      data()
        .src.content.blocks.slice(from, to + 1)
        .map((b) => b.id),
    move: async (ids: string[], title: string, folder?: string | null) => {
      let why: string | null = "";
      await act(async () => {
        why = await view.result.current.moved.move(ids, title, folder);
      });
      await settle();
      return why;
    },
    offer: (ids: string[]) => view.result.current.moved.offer(ids),
    undo: () => act(() => view.result.current.moved.undo()),
    redo: () => act(() => view.result.current.moved.redo()),
    edit: (id: string, change: (n: Note) => Note) =>
      act(async () => {
        view.result.current.h.commitNoteData((prev: NoteData) => ({
          ...prev,
          [id]: change(prev[id]),
        }));
      }),
  };
}

const say = (t: string) => (n: Note) =>
  ({ ...n, content: { ...n.content, blocks: markdownToBlocks(t) as Block[] } }) as Note;

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  api = null;
});

describe("moving", () => {
  it("offers the heading, writes the new note, and only then changes the source", async () => {
    const s = setup();
    const ids = s.ids(1, 2);
    expect(s.offer(ids)).toEqual({ title: "Plan" });
    const seen: string[] = [];
    s.d.writeNote.mockImplementationOnce(async (note) => {
      seen.push(s.text());
      s.d.files.set(note.id, { title: note.title, text: fileText(note), file: "1:9" });
      return { filePath: "", title: note.title, file: "1:9", created: true };
    });
    expect(await s.move(ids, "Plan")).toBeNull();
    expect(seen).toEqual([SRC]);
    expect(s.text()).toBe(MOVED);
    expect(s.text(s.newIds()[0])).toBe("One.");
  });

  it("links to the name the file got, and keeps the heading that name no longer says", async () => {
    const s = setup();
    // A file the app has not listed yet holds the name.
    s.d.files.set("stray", { title: "Plan", text: "x", file: "1:8" });
    expect(await s.move(s.ids(1, 2), "Plan")).toBeNull();
    expect(s.text()).toBe("Intro.\n\n[[Plan-2]]\n\nEnd.\n");
    const id = s.newIds()[0];
    expect(s.text(id)).toBe("## Plan\n\nOne.");
    expect(s.d.files.get(id)?.text).toBe("## Plan\n\nOne.");
    // The file written twice is still the one an undo may take back.
    s.undo();
    await s.settle();
    expect(s.newIds()).toEqual([]);
  });

  it("changes nothing when the note can't be saved first", async () => {
    const s = setup();
    s.flush.ok = false;
    expect(await s.move(s.ids(1, 2), "Plan")).toMatch(/couldn’t be saved first/);
    expect(s.text()).toBe(SRC);
    expect(s.d.writeNote).not.toHaveBeenCalled();
  });

  it("changes nothing when the new note can't be written", async () => {
    const s = setup();
    s.d.writeNote.mockRejectedValueOnce(new Error("disk full"));
    expect(await s.move(s.ids(1, 2), "Plan")).toMatch(/new note couldn’t be saved/);
    expect(s.text()).toBe(SRC);
    expect(s.newIds()).toEqual([]);
  });

  it.each([
    ["the source changes", (s: ReturnType<typeof setup>) => s.edit("src", say("Other.\n"))],
    [
      "another note is opened",
      async (s: ReturnType<typeof setup>) => void (s.activeNoteRef.current = "b"),
    ],
  ])("takes the new file back when %s while it is written", async (_what, change) => {
    const s = setup();
    s.d.writeNote.mockImplementationOnce(async (note) => {
      s.d.files.set(note.id, { title: note.title, text: fileText(note), file: "1:9" });
      await change(s);
      const now = s.data().src;
      s.d.files.set("src", { title: "Source", text: fileText(now), file: "1:7" });
      return { filePath: "", title: note.title, file: "1:9", created: true };
    });
    expect(await s.move(s.ids(1, 2), "Plan")).toMatch(/nothing was moved|Select them again/);
    expect(s.text()).not.toContain("[[Plan]]");
    expect([...s.d.files.keys()]).toEqual(["src"]);
  });

  it("shows a new file it can't prove untouched, rather than hide it", async () => {
    const s = setup();
    s.d.writeNote.mockImplementationOnce(async (note) => {
      s.d.files.set(note.id, { title: note.title, text: "edited elsewhere", file: "1:9" });
      s.activeNoteRef.current = "other";
      return { filePath: "", title: note.title, file: "1:9", created: true };
    });
    expect(await s.move(s.ids(1, 2), "Plan")).toMatch(/“Plan” was kept/);
    expect(s.text()).toBe(SRC);
    expect(s.newIds()).toHaveLength(1);
  });
});

describe("undo", () => {
  it("puts the blocks back at once, saves them, then takes the note back", async () => {
    const s = setup();
    await s.move(s.ids(1, 2), "Plan");
    s.d.calls.length = 0;
    s.undo();
    expect(s.text()).toBe(SRC);
    await s.settle();
    expect(s.d.calls).toEqual(["write source", "take back"]);
    expect(s.newIds()).toEqual([]);
    expect([...s.d.files.keys()]).toEqual(["src"]);
    expect(s.showToast).not.toHaveBeenCalled();
  });

  it.each([
    [
      "edited in the app",
      async (s: ReturnType<typeof setup>, id: string) => s.edit(id, say("Mine.\n")),
    ],
    [
      "renamed in the app",
      async (s: ReturnType<typeof setup>, id: string) =>
        s.edit(id, (n) => ({ ...n, title: "Else" })),
    ],
    [
      "edited outside",
      async (s: ReturnType<typeof setup>, id: string) => void (s.d.files.get(id)!.text = "outside"),
    ],
    [
      "replaced outside by the same bytes",
      async (s: ReturnType<typeof setup>, id: string) => void (s.d.files.get(id)!.file = "1:99"),
    ],
  ])("keeps a note %s, and says so", async (_what, change) => {
    const s = setup();
    await s.move(s.ids(1, 2), "Plan");
    const id = s.newIds()[0];
    await change(s, id);
    s.undo();
    await s.settle();
    expect(s.text()).toBe(SRC);
    expect(s.newIds()).toEqual([id]);
    expect(s.d.files.has(id)).toBe(true);
    expect(s.showToast).toHaveBeenCalledWith(
      expect.stringMatching(/“Plan” was kept/),
      "notice",
      expect.anything(),
    );
  });

  it("keeps the note while the source can't be saved", async () => {
    const s = setup();
    await s.move(s.ids(1, 2), "Plan");
    s.flush.ok = false;
    s.undo();
    await s.settle();
    expect(s.text()).toBe(SRC);
    expect(s.newIds()).toHaveLength(1);
    expect(s.d.trashUntouchedNote).not.toHaveBeenCalled();
  });

  it("has nothing to take back once the note is gone", async () => {
    const s = setup();
    await s.move(s.ids(1, 2), "Plan");
    const id = s.newIds()[0];
    await act(async () => {
      delete (s.data() as Record<string, unknown>)[id];
    });
    s.undo();
    await s.settle();
    expect(s.text()).toBe(SRC);
    expect(s.showToast).not.toHaveBeenCalled();
  });
});

it("an undo that waited past a switch to another note is dropped, never spent there", async () => {
  const s = setup({
    others: {
      b: { id: "b", title: "B", content: { title: "B", blocks: markdownToBlocks("B.") } },
    } as NoteData,
  });
  await s.move(s.ids(1, 2), "Plan");
  s.activeNoteRef.current = "b";
  await s.edit("b", say("B, edited."));
  s.activeNoteRef.current = "src";
  s.undo();
  s.undo();
  s.activeNoteRef.current = "b";
  await s.settle();
  expect(s.text("b")).toBe("B, edited.");
});

describe("redo", () => {
  it("writes the note again under its own id, then the link; and undoes again", async () => {
    const s = setup();
    await s.move(s.ids(1, 2), "Plan");
    const id = s.newIds()[0];
    for (let i = 0; i < 2; i++) {
      s.undo();
      await s.settle();
      expect(s.newIds()).toEqual([]);
      s.redo();
      await s.settle();
      expect(s.text()).toBe(MOVED);
      expect(s.newIds()).toEqual([id]);
      expect(s.d.files.get(id)?.text).toBe("One.");
    }
  });

  it("never writes over a kept note: another is made, and every later state links to it", async () => {
    const s = setup();
    await s.move(s.ids(1, 2), "Plan");
    const id = s.newIds()[0];
    await s.edit("src", (n) => ({
      ...n,
      content: {
        ...n.content,
        blocks: n.content.blocks.map((b) =>
          b.text === "End." ? { ...b, text: "End!" } : b,
        ) as Block[],
      },
    }));
    await s.edit(id, say("Mine.\n"));
    s.undo();
    s.undo();
    await s.settle();
    s.redo();
    await s.settle();
    expect(s.text()).toBe("Intro.\n\n[[Plan-2]]\n\nEnd.\n");
    expect(s.d.files.get(id)?.text ?? s.text(id)).toContain("Mine.");
    s.redo();
    await s.settle();
    expect(s.text()).toBe("Intro.\n\n[[Plan-2]]\n\nEnd!\n");
  });

  it("leaves the text undone when the note can't be written", async () => {
    const s = setup();
    await s.move(s.ids(1, 2), "Plan");
    s.undo();
    await s.settle();
    s.d.writeNote.mockRejectedValueOnce(new Error("disk full"));
    s.redo();
    await s.settle();
    expect(s.text()).toBe(SRC);
    expect(s.newIds()).toEqual([]);
    expect(s.showToast).toHaveBeenCalledWith(
      expect.stringMatching(/^Not redone/),
      "warning",
      expect.anything(),
    );
    // And can be pressed again.
    s.redo();
    await s.settle();
    expect(s.text()).toBe(MOVED);
  });

  it("an undo pressed while a redo waits comes after it", async () => {
    const s = setup();
    await s.move(s.ids(1, 2), "Plan");
    s.undo();
    s.redo();
    s.undo();
    await s.settle();
    await s.settle();
    expect(s.text()).toBe(SRC);
    expect(s.newIds()).toEqual([]);
    expect([...s.d.files.keys()]).toEqual(["src"]);
  });

  it("undo and redo pressed at once happen in turn", async () => {
    const s = setup();
    await s.move(s.ids(1, 2), "Plan");
    s.undo();
    s.redo();
    s.undo();
    s.redo();
    await s.settle();
    await s.settle();
    expect(s.text()).toBe(MOVED);
    expect(s.newIds()).toHaveLength(1);
    expect(s.d.files.size).toBe(2);
  });
});

describe("to a chosen folder", () => {
  it("goes there, is numbered there, and undoes and redoes there", async () => {
    const s = setup();
    s.d.files.set("root", { title: "Plan", text: "x", file: "1:8" });
    expect(await s.move(s.ids(1, 2), "Plan", "Life")).toBeNull();
    const id = s.newIds()[0];
    expect(s.data()[id].folder).toBe("Life");
    expect(s.d.files.get(id)).toMatchObject({ title: "Plan", folder: "Life", text: "One." });
    expect(s.text()).toBe(MOVED);
    s.undo();
    await s.settle();
    expect(s.newIds()).toEqual([]);
    expect(s.text()).toBe(SRC);
    s.redo();
    await s.settle();
    expect(s.d.files.get(id)).toMatchObject({ title: "Plan", folder: "Life" });
    expect(s.text()).toBe(MOVED);
  });

  it("a folder gone by then is never made again: nothing moves, nor is redone", async () => {
    const s = setup();
    expect(await s.move(s.ids(1, 2), "Plan", "Gone")).toMatch(/isn’t there any more/);
    expect(s.d.calls).toEqual([]);
    expect(s.text()).toBe(SRC);

    expect(await s.move(s.ids(1, 2), "Plan", "Life")).toBeNull();
    s.undo();
    await s.settle();
    s.d.folders.pop();
    s.redo();
    await s.settle();
    expect(s.text()).toBe(SRC);
    expect(s.newIds()).toEqual([]);
    expect(s.showToast).toHaveBeenCalledWith(
      expect.stringMatching(/^Not redone\. That folder/),
      "warning",
      expect.anything(),
    );
    // Back again, the redo still waits.
    s.d.folders.push("Life");
    s.redo();
    await s.settle();
    expect(s.text()).toBe(MOVED);
  });

  it("a folder list that can't be read moves nothing", async () => {
    const s = setup();
    s.d.readFolders.mockRejectedValueOnce(new Error("no"));
    expect(await s.move(s.ids(1, 2), "Plan", "Life")).toMatch(/nothing was moved/);
    expect(s.d.calls).toEqual([]);
  });

  it("a picture that would be another file from there stays", async () => {
    const s = setup({ md: "Intro.\n\n![[a.png]]\n\nEnd.\n" });
    (s.d as Record<string, unknown>).locateAttachment = async (
      _src: string,
      from: string | null,
    ) => (from ? `${from}/a.png` : "a.png");
    expect(await s.move(s.ids(1, 1), "Shot", "Life")).toMatch(/link or picture/);
    expect(s.d.calls).toEqual([]);
    expect(await s.move(s.ids(1, 1), "Shot", null)).toBeNull();
  });

  it("a redo of a move beside the source follows the source", async () => {
    const s = setup();
    await s.move(s.ids(1, 2), "Plan");
    s.undo();
    await s.settle();
    s.data().src.folder = "Work";
    s.redo();
    await s.settle();
    expect(s.newIds().map((id) => s.data()[id].folder)).toEqual(["Work"]);
  });
});

it("the web build, which has no files, does the same in memory", async () => {
  const s = setup({
    web: true,
    others: {
      b: { id: "b", title: "Plan", folder: "Work", content: { title: "Plan", blocks: [] } },
    },
  });
  expect(await s.move(s.ids(1, 2), "Plan")).toBeNull();
  expect(s.text()).toBe(MOVED);
  expect(s.newIds()).toHaveLength(1);
  s.undo();
  await s.settle();
  expect(s.newIds()).toEqual([]);
  expect(s.text()).toBe(SRC);
  s.redo();
  await s.settle();
  expect(s.text()).toBe(MOVED);
});
