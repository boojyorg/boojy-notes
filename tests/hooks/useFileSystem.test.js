/**
 * @vitest-environment jsdom
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({
  isElectron: true,
  isWeb: false,
  isNative: true,
  isPhone: false,
}));
vi.mock("../../src/utils/platform", () => platform);

const readAllNotes = vi.fn();
const trashNote = vi.fn();
const writeNote = vi.fn();
/** The phone's store for notes whose saves fail; absent on the desktop. */
const phone = vi.hoisted(() => ({ keepUnsaved: undefined }));
// On the desktop getAPI() is window.electronAPI: its event subscriptions come
// from there (each test sets them), the calls under test from these spies.
vi.mock("../../src/services/apiProvider", () => ({
  getAPI: () => ({
    ...window.electronAPI,
    getNotesDir: vi.fn(async () => "/notes"),
    readAllNotes,
    trashNote,
    writeNote,
    ...(phone.keepUnsaved && { keepUnsaved: phone.keepUnsaved }),
  }),
}));

import { persistedEquals, useFileSystem } from "../../src/hooks/useFileSystem";
import { conflictCopyTitle } from "../../src/utils/conflictCopy";

// Unmount every hook a test rendered before the next test runs. Vitest has no
// globals here, so Testing Library never unmounts on its own, and a hook left
// mounted keeps its write debounce and retry timers: a test that marks notes
// dirty on real timers and never flushes had its write land inside a later
// test, after that test's mock reset and under that test's mock
// implementation (seen on CI 2026-09-15: three stray writes in front of the
// refused-save test's own). The hook clears both timers on unmount.
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/**
 * The useHistory actions and refs useFileSystem is wired to in BoojyNotes,
 * over the test's `setNoteData` spy: the whole-vault replacement reaches the
 * spy with the map, so a test can read what disk data was taken.
 */
function makeLinks(setNoteData, overrides = {}) {
  return {
    unflushedNotes: { current: new Set() },
    latestNoteDataRef: { current: {} },
    activeNoteRef: { current: null },
    replaceNoteData: (next) => setNoteData(next),
    applyExternalNote: vi.fn(),
    adoptNoteData: vi.fn(),
    remapNoteFolders: vi.fn(() => false),
    ...overrides,
  };
}

describe("useFileSystem — initial load", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.electronAPI = {
      onFileChanged: vi.fn(() => () => {}),
      onFileDeleted: vi.fn(() => () => {}),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderFS({ noteData = {}, syncGeneration = { current: 0 }, links: extra } = {}) {
    const setNoteData = vi.fn();
    const setCustomFolders = vi.fn();
    const onError = vi.fn();
    const links = makeLinks(setNoteData, extra);
    const result = renderHook(
      ({ data }) => useFileSystem(data, setCustomFolders, syncGeneration, onError, links),
      { initialProps: { data: noteData } },
    );
    return { ...result, setNoteData, setCustomFolders, syncGeneration, onError, links };
  }

  it("bumps syncGeneration when disk notes arrive, so restored notes re-sync their DOM", async () => {
    // The restored session shows its last-open note before this async load
    // lands; without the bump, the title-sync layout effects (keyed on
    // [activeNote, syncGeneration.current]) never re-run and the title
    // renders blank until the user switches notes.
    readAllNotes.mockResolvedValue({
      n1: { id: "n1", title: "Hello", content: { title: "Hello", blocks: [] } },
    });
    const { setNoteData, syncGeneration } = renderFS();

    await waitFor(() => expect(setNoteData).toHaveBeenCalled());

    expect(setNoteData).toHaveBeenCalledWith({
      n1: { id: "n1", title: "Hello", content: { title: "Hello", blocks: [] } },
    });
    expect(syncGeneration.current).toBe(1);
  });

  it("flushAll writes every unflushed note as the keystroke ref holds it, and a failed write keeps it pending", async () => {
    // Two notes edited inside one debounce window: neither reached state, so
    // neither is dirty there; only the ref and the unflushed set know them.
    const note = (id, text) => ({
      id,
      title: id,
      content: { title: id, blocks: [{ id: "b", type: "p", text }] },
    });
    readAllNotes.mockResolvedValue({});
    const latestNoteDataRef = { current: { a: note("a", "typed a"), b: note("b", "typed b") } };
    const unflushedNotes = { current: new Set(["a", "b"]) };
    const { result } = renderFS({
      noteData: { a: note("a", "saved"), b: note("b", "saved") },
      links: { latestNoteDataRef, unflushedNotes },
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    writeNote.mockImplementation(async (n) => {
      if (n.id === "b") throw new Error("disk full");
      return {};
    });
    await act(async () => result.current.flushAll());

    expect(writeNote).toHaveBeenCalledWith(latestNoteDataRef.current.a);
    expect(writeNote).toHaveBeenCalledWith(latestNoteDataRef.current.b);
    expect([...unflushedNotes.current]).toEqual(["b"]);
  });

  it("does not bump syncGeneration when the disk is empty", async () => {
    readAllNotes.mockResolvedValue({});
    const { result, syncGeneration } = renderFS();

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(syncGeneration.current).toBe(0);
  });

  it("routes a removed persisted note through the system Trash API", async () => {
    const note = {
      id: "n1",
      title: "A note",
      content: { title: "A note", blocks: [] },
    };
    readAllNotes.mockResolvedValue({});
    trashNote.mockResolvedValue({ trashed: true });
    const { result, rerender } = renderFS({ noteData: { n1: note } });

    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => rerender({ data: {} }));
    await act(async () => result.current.flushToDisk());

    expect(trashNote).toHaveBeenCalledExactlyOnceWith("n1");
  });

  it("treats deleting a never-persisted note as a silent no-op, not a Trash failure", async () => {
    const note = { id: "n1", title: "Ephemeral", content: { title: "Ephemeral", blocks: [] } };
    readAllNotes.mockResolvedValue({});
    trashNote.mockResolvedValue({ trashed: false, missing: true });
    const { result, rerender, onError } = renderFS({ noteData: { n1: note } });

    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => rerender({ data: {} }));
    await act(async () => result.current.flushToDisk());

    expect(trashNote).toHaveBeenCalledExactlyOnceWith("n1");
    expect(onError).not.toHaveBeenCalled();
  });

  it("still surfaces a real Trash failure", async () => {
    const note = { id: "n1", title: "A note", content: { title: "A note", blocks: [] } };
    readAllNotes.mockResolvedValue({});
    trashNote.mockResolvedValue({ trashed: false });
    const { result, rerender, onError } = renderFS({ noteData: { n1: note } });

    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => rerender({ data: {} }));
    await act(async () => result.current.flushToDisk());

    expect(onError).toHaveBeenCalledWith(
      "Failed to move note to the system Trash — the file was left on disk",
    );
  });

  it("rebuilds from disk after an outside delete through replaceNoteData: unsaved edits survive from the keystroke ref and are written, a clean deleted note goes", async () => {
    // The rebuild replaces state with disk content. What exists only here
    // must survive it: a note whose write is scheduled (dirty), and one whose
    // keystrokes are still inside the text commit (unflushed, ahead of
    // state), taken from the keystroke ref. Before this, the raw setter was
    // used, and a text commit pending at that moment republished the stale
    // ref: the deleted note came back, and every rebuilt object was marked
    // dirty and rewritten.
    const saved = { id: "n1", title: "Saved", content: { title: "Saved", blocks: [] } };
    const gone = { id: "n3", title: "Gone", content: { title: "Gone", blocks: [] } };
    const edited = { id: "n2", title: "Edited", content: { title: "Edited", blocks: [] } };
    const typed = { ...edited, title: "Edited, typed" };
    readAllNotes.mockResolvedValue({ n1: saved, n3: gone });
    writeNote.mockResolvedValue({});
    let fileDeletedHandler;
    window.electronAPI.onFileDeleted = vi.fn((handler) => {
      fileDeletedHandler = handler;
      return () => {};
    });
    const latestNoteDataRef = { current: { n1: saved, n2: edited, n3: gone } };
    const unflushedNotes = { current: new Set() };
    const { result, rerender, setNoteData } = renderFS({
      noteData: { n1: saved, n3: gone },
      links: { latestNoteDataRef, unflushedNotes },
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => rerender({ data: { n1: saved, n3: gone } }));
    // Editing n2 marks it dirty; its debounced write has not fired yet.
    vi.useFakeTimers();
    await act(async () => rerender({ data: { n1: saved, n2: edited, n3: gone } }));
    // Then a keystroke: the ref is ahead of state and the commit is pending.
    latestNoteDataRef.current = { n1: saved, n2: typed, n3: gone };
    unflushedNotes.current.add("n2");

    setNoteData.mockClear();
    // The disk after the outside delete, as the re-read finds it.
    readAllNotes.mockResolvedValue({ n1: saved });
    await act(async () => {
      fileDeletedHandler({ filePath: "/notes/Gone.md" });
    });
    await act(async () => vi.advanceTimersByTimeAsync(0));

    expect(setNoteData).toHaveBeenCalledTimes(1);
    const rebuilt = setNoteData.mock.calls[0][0];
    expect(rebuilt).toEqual({ n1: saved, n2: typed });
    expect(rebuilt.n2).toBe(typed);
    expect(rebuilt.n1).toBe(saved);

    // The kept note is written, with the typed text; nothing from disk is.
    await act(async () => rerender({ data: rebuilt }));
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(writeNote).toHaveBeenCalledExactlyOnceWith(typed);
  });

  it("keeps a failed write dirty and retries it automatically", async () => {
    const saved = { id: "n1", title: "Saved", content: { title: "Saved", blocks: [] } };
    const edited = { id: "n1", title: "Edited", content: { title: "Edited", blocks: [] } };
    readAllNotes.mockResolvedValue({ n1: saved });
    writeNote.mockRejectedValueOnce(new Error("disk unavailable")).mockResolvedValueOnce({});
    const { result, rerender, onError } = renderFS({ noteData: { n1: saved } });

    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => rerender({ data: { n1: saved } }));

    vi.useFakeTimers();
    await act(async () => rerender({ data: { n1: edited } }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(writeNote).toHaveBeenCalledExactlyOnceWith(edited);
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      "Failed to save note to disk — Boojy Notes will keep retrying",
      "error",
      { key: "save" },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(writeNote).toHaveBeenCalledTimes(2);
    expect(writeNote).toHaveBeenLastCalledWith(edited);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(writeNote).toHaveBeenCalledTimes(2);
    // The retry went through, so the notice that saving had failed is no longer
    // true: it is replaced, under its own key, by a receipt that fades. Without
    // that the user would be left with a persistent warning about a save that
    // has since landed.
    expect(onError).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenLastCalledWith("Saved — your edits reached the disk", "done", {
      key: "save",
    });
  });

  describe("a save that fails, before a history action or a restart", () => {
    const note = (id, text) => ({
      id,
      title: id,
      content: { title: id, blocks: [{ id: "b", type: "p", text }] },
    });
    /** Two notes with typing not yet in state; `failing` names those whose saves fail. */
    const typing = async (failing) => {
      readAllNotes.mockResolvedValue({});
      const latestNoteDataRef = { current: { a: note("a", "typed a"), b: note("b", "typed b") } };
      const unflushedNotes = { current: new Set(["a", "b"]) };
      const shown = renderFS({
        noteData: { a: note("a", "saved"), b: note("b", "saved") },
        links: { latestNoteDataRef, unflushedNotes },
      });
      await waitFor(() => expect(shown.result.current.loading).toBe(false));
      writeNote.mockImplementation(async (n) => {
        if (failing.has(n.id)) throw new Error("folder gone");
        return {};
      });
      const type = (id, text) => {
        latestNoteDataRef.current = { ...latestNoteDataRef.current, [id]: note(id, text) };
        unflushedNotes.current.add(id);
      };
      return { ...shown, latestNoteDataRef, type };
    };
    const run = async (fn) => {
      let answer;
      await act(async () => {
        answer = await fn();
      });
      return answer;
    };
    beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
    afterEach(() => {
      phone.keepUnsaved = undefined;
      writeNote.mockReset();
      vi.restoreAllMocks();
    });

    it("answers for one note: another's failure is not its own", async () => {
      const failing = new Set(["b"]);
      const { result } = await typing(failing);
      expect(await run(() => result.current.saveNote("a"))).toBe(true);
      expect(await run(() => result.current.saveNote("b"))).toBe(false);
      failing.clear();
      expect(await run(() => result.current.saveNote("b"))).toBe(true);
    });

    it("says no when the edits went to a conflict copy, not the note's file", async () => {
      const { result } = await typing(new Set());
      writeNote.mockImplementation(async (n) =>
        n.id === "a" ? { stale: true, note: note("a", "theirs") } : { title: n.title },
      );
      expect(await run(() => result.current.saveNote("a"))).toBe(false);
    });

    it("hands the phone what is failing, as last typed, and clears it once saved", async () => {
      phone.keepUnsaved = vi.fn(async () => {});
      const failing = new Set(["b"]);
      const { result, latestNoteDataRef, type } = await typing(failing);
      await run(() => result.current.flushAll());
      const kept = () => phone.keepUnsaved.mock.lastCall[0];
      expect(kept()).toEqual([{ note: latestNoteDataRef.current.b, clash: false }]);
      // A retry of the same text keeps nothing twice.
      await run(() => result.current.flushAll());
      expect(phone.keepUnsaved).toHaveBeenCalledOnce();
      type("b", "typed more");
      await run(() => result.current.flushAll());
      expect(kept()[0].note).toBe(latestNoteDataRef.current.b);
      failing.clear();
      await run(() => result.current.flushAll());
      expect(kept()).toEqual([]);
    });

    it("lets the app start again once every edit is saved or kept", async () => {
      phone.keepUnsaved = vi.fn(async () => {});
      const { result } = await typing(new Set(["a", "b"]));
      expect(await run(() => result.current.settleForRestart())).toBe(true);
      expect(phone.keepUnsaved.mock.lastCall[0]).toHaveLength(2);
    });

    it("includes what was typed while the rest was being kept", async () => {
      let once = true;
      const { result, latestNoteDataRef, type } = await typing(new Set(["a", "b"]));
      phone.keepUnsaved = vi.fn(async () => {
        if (once) type("a", "typed at the last moment");
        once = false;
      });
      expect(await run(() => result.current.settleForRestart())).toBe(true);
      const kept = phone.keepUnsaved.mock.lastCall[0].map(({ note: n }) => n);
      expect(kept).toContain(latestNoteDataRef.current.a);
    });

    it("holds the restart when an edit is neither saved nor kept", async () => {
      phone.keepUnsaved = vi.fn(async () => {
        throw new Error("storage full");
      });
      const { result } = await typing(new Set(["b"]));
      expect(await run(() => result.current.settleForRestart())).toBe(false);
    });
  });

  it("does not send an unsaved draft to the system Trash", async () => {
    const draft = {
      id: "draft-1",
      title: "",
      content: { title: "", blocks: [] },
      _draft: true,
    };
    readAllNotes.mockResolvedValue({});
    const { result, rerender } = renderFS({ noteData: { "draft-1": draft } });

    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => rerender({ data: {} }));
    await act(async () => result.current.flushToDisk());

    expect(trashNote).not.toHaveBeenCalled();
  });
});

describe("useFileSystem — quit-flush safety set", () => {
  const saved = { id: "n1", title: "Saved", content: { title: "Saved", blocks: [] } };
  const edited = { id: "n1", title: "Edited", content: { title: "Edited", blocks: [] } };

  beforeEach(() => {
    vi.clearAllMocks();
    window.electronAPI = {
      onFileChanged: vi.fn(() => () => {}),
      onFileDeleted: vi.fn(() => () => {}),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderEdited() {
    readAllNotes.mockResolvedValue({ n1: saved });
    const unflushedNotes = { current: new Set(["n1"]) };
    const latestNoteDataRef = { current: { n1: edited } };
    const onError = vi.fn();
    // Stable setters: the initial-load effect keys on them, and a fresh mock
    // per render would re-run it and swallow the edit as an external update.
    const setNoteData = vi.fn();
    const setCustomFolders = vi.fn();
    const syncGeneration = { current: 0 };
    const quitSafety = makeLinks(setNoteData, { unflushedNotes, latestNoteDataRef });
    const hook = renderHook(
      ({ data }) => useFileSystem(data, setCustomFolders, syncGeneration, onError, quitSafety),
      { initialProps: { data: { n1: saved } } },
    );
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    await act(async () => hook.rerender({ data: { n1: saved } }));
    vi.useFakeTimers();
    await act(async () => hook.rerender({ data: { n1: edited } }));
    return { ...hook, unflushedNotes, latestNoteDataRef, onError };
  }

  const runDebounce = () => act(async () => vi.advanceTimersByTimeAsync(500));

  it("removes a note from the set once the object written is still the newest", async () => {
    writeNote.mockResolvedValue({});
    const { unflushedNotes } = await renderEdited();

    await runDebounce();

    expect(writeNote).toHaveBeenCalledExactlyOnceWith(edited);
    expect(unflushedNotes.current.has("n1")).toBe(false);
  });

  it("keeps a note in the set when the editor moved on during the write", async () => {
    const { unflushedNotes, latestNoteDataRef } = await renderEdited();
    writeNote.mockImplementation(async () => {
      // A keystroke lands while the write is in flight: the authoritative ref
      // holds a newer object than the one being persisted.
      latestNoteDataRef.current = { n1: { ...edited, title: "Edited more" } };
      return {};
    });

    await runDebounce();

    expect(writeNote).toHaveBeenCalledTimes(1);
    expect(unflushedNotes.current.has("n1")).toBe(true);
  });

  it("keeps a failed write in the set and still retries it", async () => {
    writeNote.mockRejectedValueOnce(new Error("disk unavailable")).mockResolvedValueOnce({});
    const { unflushedNotes } = await renderEdited();

    await runDebounce();
    expect(writeNote).toHaveBeenCalledTimes(1);
    expect(unflushedNotes.current.has("n1")).toBe(true);

    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(writeNote).toHaveBeenCalledTimes(2);
    expect(unflushedNotes.current.has("n1")).toBe(false);
  });

  it("a quit/blur flush cancels the pending debounced write instead of duplicating it", async () => {
    writeNote.mockResolvedValue({});
    const { result, latestNoteDataRef } = await renderEdited();

    // Quit arrives before the 500ms debounce: flush now, from the ref.
    await act(async () => result.current.flushToDisk(latestNoteDataRef.current, ["n1"]));
    expect(writeNote).toHaveBeenCalledExactlyOnceWith(edited);

    await runDebounce();
    expect(writeNote).toHaveBeenCalledTimes(1);
  });
});

describe("useFileSystem — a note edited again while its own write is in flight", () => {
  // The flush cleared a note's dirty mark after its write returned, whatever
  // had happened in between. An edit that landed in state during the write
  // re-marked the note and scheduled the next flush, which then found nothing
  // to write: the newer text stayed on screen and the older on disk until quit
  // or blur. The mark may only be cleared by a write of the version the note
  // holds now.
  const saved = { id: "r1", title: "Race", content: { title: "Race", blocks: [] } };
  const edited = { id: "r1", title: "Race edited", content: { title: "Race edited", blocks: [] } };
  const editedMore = {
    id: "r1",
    title: "Race edited more",
    content: { title: "Race edited more", blocks: [] },
  };
  // Earlier tests in this file leave hooks mounted whose real-timer writes can
  // land here; only this describe's notes are counted.
  const writes = () => writeNote.mock.calls.map((c) => c[0]).filter((n) => /^Race/.test(n.title));

  let mounted = null;
  beforeEach(() => {
    vi.clearAllMocks();
    window.electronAPI = {
      onFileChanged: vi.fn(() => () => {}),
      onFileDeleted: vi.fn(() => () => {}),
    };
  });

  afterEach(() => {
    mounted?.unmount();
    mounted = null;
    vi.useRealTimers();
  });

  async function renderEdited(initial, first) {
    readAllNotes.mockResolvedValue(initial);
    const unflushedNotes = { current: new Set(Object.keys(first)) };
    const latestNoteDataRef = { current: first };
    const setNoteData = vi.fn();
    const setCustomFolders = vi.fn();
    const syncGeneration = { current: 0 };
    const onError = vi.fn();
    const links = makeLinks(setNoteData, { unflushedNotes, latestNoteDataRef });
    const hook = renderHook(
      ({ data }) => useFileSystem(data, setCustomFolders, syncGeneration, onError, links),
      { initialProps: { data: initial } },
    );
    mounted = hook;
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    await act(async () => hook.rerender({ data: { ...initial } }));
    vi.useFakeTimers();
    await act(async () => hook.rerender({ data: first }));
    // The first write is held open until the test releases it.
    let release;
    writeNote.mockImplementation((n) =>
      n === edited && !release
        ? new Promise((r) => {
            release = r;
          })
        : Promise.resolve({}),
    );
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(writes()).toEqual([edited]);
    return { ...hook, latestNoteDataRef, release: () => release({}) };
  }

  it("persists the newer text with the debounced flush that the edit scheduled", async () => {
    const { rerender, latestNoteDataRef, release } = await renderEdited(
      { r1: saved },
      { r1: edited },
    );

    // The text commit lands in state while the write is still in flight.
    latestNoteDataRef.current = { r1: editedMore };
    await act(async () => rerender({ data: { r1: editedMore } }));
    await act(async () => release());
    await act(async () => vi.advanceTimersByTimeAsync(500));

    expect(writes()).toEqual([edited, editedMore]);
    // Nothing left for the retry.
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(writes()).toEqual([edited, editedMore]);
  });

  it("writes a note later in the same flush from the state it has when its turn comes", async () => {
    const two = { id: "r2", title: "Race two", content: { title: "Race two", blocks: [] } };
    const twoEdited = {
      id: "r2",
      title: "Race two edited",
      content: { title: "Race two edited", blocks: [] },
    };
    const twoMore = {
      id: "r2",
      title: "Race two more",
      content: { title: "Race two more", blocks: [] },
    };
    const { rerender, latestNoteDataRef, release } = await renderEdited(
      { r1: saved, r2: two },
      { r1: edited, r2: twoEdited },
    );

    // r2 changes while r1 is being written; the loop must not write the
    // snapshot it started from and then clear r2's mark.
    latestNoteDataRef.current = { r1: edited, r2: twoMore };
    await act(async () => rerender({ data: { r1: edited, r2: twoMore } }));
    await act(async () => release());
    await act(async () => vi.advanceTimersByTimeAsync(500));
    await act(async () => vi.advanceTimersByTimeAsync(5000));

    expect(writes()).toEqual([edited, twoMore]);
  });

  it("still clears the mark when the version written is the one the note holds", async () => {
    const { release } = await renderEdited({ r1: saved }, { r1: edited });
    await act(async () => release());
    await act(async () => vi.advanceTimersByTimeAsync(5500));
    expect(writes()).toEqual([edited]);
  });
});

describe("useFileSystem — edited-note reporting for recency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.electronAPI = {
      onFileChanged: vi.fn(() => () => {}),
      onFileDeleted: vi.fn(() => () => {}),
    };
  });

  it("reports notes that became dirty here, but not drafts or the disk load", async () => {
    const saved = { id: "n1", title: "Saved", content: { title: "Saved", blocks: [] } };
    readAllNotes.mockResolvedValue({ n1: saved });
    writeNote.mockResolvedValue({});
    const onNotesEdited = vi.fn();
    const setNoteData = vi.fn();
    const setCustomFolders = vi.fn();
    const syncGeneration = { current: 0 };
    const links = makeLinks(setNoteData, { onNotesEdited });
    const { result, rerender } = renderHook(
      ({ data }) => useFileSystem(data, setCustomFolders, syncGeneration, vi.fn(), links),
      { initialProps: { data: {} } },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    // The disk load and its first render are not edits.
    await act(async () => rerender({ data: { n1: saved } }));
    expect(onNotesEdited).not.toHaveBeenCalled();

    // A brand-new note and an edited one are; a draft is not.
    const fresh = { id: "n2", title: "New", content: { title: "New", blocks: [] } };
    const draft = { id: "d1", title: "", content: { title: "", blocks: [] }, _draft: true };
    const edited = { ...saved, title: "Saved, edited" };
    await act(async () => rerender({ data: { n1: edited, n2: fresh, d1: draft } }));
    expect(onNotesEdited).toHaveBeenCalledExactlyOnceWith(["n1", "n2"]);
  });
});

describe("useFileSystem — the title follows the filename the write produced", () => {
  const saved = {
    id: "n1",
    title: "Meeting notes",
    content: { title: "Meeting notes", blocks: [] },
  };
  const moved = { ...saved, folder: "Work" };

  beforeEach(() => {
    vi.clearAllMocks();
    window.electronAPI = {
      onFileChanged: vi.fn(() => () => {}),
      onFileDeleted: vi.fn(() => () => {}),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderMoved(extra) {
    readAllNotes.mockResolvedValue({ n1: saved });
    // Stable setters, as in the quit-flush tests: the initial-load effect keys on them.
    const setNoteData = vi.fn();
    const setCustomFolders = vi.fn();
    const syncGeneration = { current: 0 };
    const links = makeLinks(setNoteData, extra);
    const hook = renderHook(
      ({ data }) => useFileSystem(data, setCustomFolders, syncGeneration, vi.fn(), links),
      { initialProps: { data: { n1: saved } } },
    );
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    await act(async () => hook.rerender({ data: { n1: saved } }));
    vi.useFakeTimers();
    await act(async () => hook.rerender({ data: { n1: moved } }));
    await act(async () => vi.advanceTimersByTimeAsync(500));
    return hook;
  }

  it("reports a basename that differs from the title written, with the note written", async () => {
    writeNote.mockResolvedValue({
      filePath: "/notes/Work/Meeting notes-2.md",
      title: "Meeting notes-2",
    });
    const onTitleResolved = vi.fn();

    await renderMoved({ onTitleResolved });

    // `toHaveBeenCalledWith`, not exactly-once: a retry timer from an earlier
    // test in this file can still fire a write for its own note here.
    expect(writeNote).toHaveBeenCalledWith(moved);
    expect(onTitleResolved).toHaveBeenCalledExactlyOnceWith("n1", moved, "Meeting notes-2");
  });

  it("stays quiet when the file got the title asked for, or the API predates the answer", async () => {
    const onTitleResolved = vi.fn();
    writeNote.mockResolvedValue({
      filePath: "/notes/Work/Meeting notes.md",
      title: "Meeting notes",
    });
    await renderMoved({ onTitleResolved });
    expect(onTitleResolved).not.toHaveBeenCalled();

    vi.useRealTimers();
    writeNote.mockResolvedValue(undefined);
    await renderMoved({ onTitleResolved });
    expect(onTitleResolved).not.toHaveBeenCalled();
  });
});

// ─── Outside edits are never silently overwritten ────────────────────────────
// Policy (2026-09-06): a change made outside the app to a note that is not
// being edited wins at once; so does one to the open note when nothing is
// pending; one to the open note while edits are pending keeps both versions.
describe("persistedEquals: two versions are the same when they write the same file", () => {
  const note = (blocks, extra = {}) => ({
    id: "n1",
    title: "T",
    folder: null,
    content: { title: "T", blocks },
    ...extra,
  });

  it("ignores block ids and compares the Markdown the writer would produce", () => {
    const a = note([{ id: "a", type: "p", text: "hello" }]);
    const b = note([{ id: "b", type: "p", text: "hello" }]);
    expect(persistedEquals(a, b)).toBe(true);
  });

  it("sees an outside re-indent, marker change or numbering change (the old field list did not)", () => {
    const base = [{ id: "a", type: "bullet", text: "one" }];
    expect(persistedEquals(note(base), note([{ ...base[0], indent: 1 }]))).toBe(false);
    expect(persistedEquals(note(base), note([{ ...base[0], marker: "*" }]))).toBe(false);
    expect(
      persistedEquals(
        note([{ id: "a", type: "numbered", text: "one", num: 1 }]),
        note([{ id: "a", type: "numbered", text: "one", num: 7 }]),
      ),
    ).toBe(false);
  });

  it("sees a change of name, folder or line-ending style", () => {
    const a = note([]);
    expect(persistedEquals(a, { ...a, title: "U", content: { ...a.content, title: "U" } })).toBe(
      false,
    );
    expect(persistedEquals(a, { ...a, folder: "Work" })).toBe(false);
    expect(persistedEquals(a, { ...a, content: { ...a.content, eol: "\r\n" } })).toBe(false);
    expect(persistedEquals(a, { ...a, folder: undefined })).toBe(true);
  });

  it("names the conflict copy after the note and the day", () => {
    expect(conflictCopyTitle("Alpha", new Date("2026-09-06T15:00:00Z"))).toBe(
      "Alpha (conflicted copy 2026-09-06)",
    );
    expect(conflictCopyTitle("", new Date("2026-09-06T15:00:00Z"))).toBe(
      "Untitled (conflicted copy 2026-09-06)",
    );
    // The local day, as the phone's sync names its copy: just after midnight
    // in summer time, UTC is still yesterday.
    expect(conflictCopyTitle("Alpha", new Date(2026, 9, 24, 0, 30))).toBe(
      "Alpha (conflicted copy 2026-10-24)",
    );
  });
});

describe("useFileSystem — outside edits", () => {
  const p = (text) => ({ id: `b-${text.length}-${Math.random()}`, type: "p", text });
  const alpha = {
    id: "n1",
    title: "Alpha",
    folder: null,
    content: { title: "Alpha", blocks: [p("Alpha body.")] },
  };
  const beta = {
    id: "n2",
    title: "Beta",
    folder: null,
    content: { title: "Beta", blocks: [p("Beta body.")] },
  };
  const betaOutside = {
    ...beta,
    content: { title: "Beta", blocks: [p("Beta body.\nAdded outside.")] },
    lastModified: 5,
    _filePath: "/notes/Beta.md",
  };
  const alphaOutside = {
    ...alpha,
    content: { title: "Alpha", blocks: [p("Alpha body.\nTheirs.")] },
    lastModified: 5,
    _filePath: "/notes/Alpha.md",
  };
  const alphaMine = { ...alpha, content: { title: "Alpha", blocks: [p("Alpha body. mine")] } };

  let fileChanged;
  beforeEach(() => {
    vi.clearAllMocks();
    window.electronAPI = {
      onFileChanged: vi.fn((handler) => {
        fileChanged = handler;
        return () => {};
      }),
      onFileDeleted: vi.fn(() => () => {}),
    };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderWith({
    active = "n1",
    unflushed = [],
    latest = { n1: alpha, n2: beta },
  } = {}) {
    readAllNotes.mockResolvedValue({ n1: alpha, n2: beta });
    const setNoteData = vi.fn();
    const setCustomFolders = vi.fn();
    const onError = vi.fn();
    const syncGeneration = { current: 0 };
    const links = makeLinks(setNoteData, {
      unflushedNotes: { current: new Set(unflushed) },
      latestNoteDataRef: { current: latest },
      activeNoteRef: { current: active },
      onExternalConflict: vi.fn(),
      onNotesEdited: vi.fn(),
    });
    const hook = renderHook(
      ({ data }) => useFileSystem(data, setCustomFolders, syncGeneration, onError, links),
      { initialProps: { data: { n1: alpha, n2: beta } } },
    );
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    await act(async () => hook.rerender({ data: { n1: alpha, n2: beta } }));
    // The disk load itself set state and bumped the generation; measure from here.
    setNoteData.mockClear();
    const generationBefore = syncGeneration.current;
    return { ...hook, links, setNoteData, onError, syncGeneration, generationBefore };
  }

  // Until the window says it holds a version, `write-note` refuses a save over
  // it: said too early, or for a text it did not take, an outside edit is lost.
  describe("says which versions it has taken", () => {
    const withVersion = (n) => ({ ...n, _version: "v-disk" });
    let versionsTaken;
    beforeEach(() => {
      versionsTaken = vi.fn();
      window.electronAPI.versionsTaken = versionsTaken;
    });

    it("a clean note's new text, once it is in note state, kept without the version", async () => {
      const { links } = await renderWith();
      links.applyExternalNote.mockImplementation(() =>
        expect(versionsTaken).not.toHaveBeenCalled(),
      );
      await act(async () => fileChanged(withVersion(betaOutside)));
      expect(links.applyExternalNote.mock.calls[0][0]).not.toHaveProperty("_version");
      expect(versionsTaken).toHaveBeenCalledExactlyOnceWith([["n2", "v-disk"]]);
    });

    it("a text it already holds", async () => {
      const { links } = await renderWith();
      await act(async () => fileChanged(withVersion(alpha)));
      expect(links.applyExternalNote).not.toHaveBeenCalled();
      expect(versionsTaken).toHaveBeenCalledExactlyOnceWith([["n1", "v-disk"]]);
    });

    it("with edits of its own, only when they are safe in the conflicted copy", async () => {
      let written;
      writeNote.mockImplementation(() => new Promise((resolve) => (written = resolve)));
      await renderWith({ unflushed: ["n1"], latest: { n1: alphaMine, n2: beta } });
      await act(async () => fileChanged(withVersion(alphaOutside)));
      expect(writeNote).toHaveBeenCalledTimes(1);
      expect(versionsTaken).not.toHaveBeenCalled();
      const title = writeNote.mock.calls[0][0].title;
      await act(async () => written({ filePath: `/notes/${title}.md`, title }));
      expect(versionsTaken).toHaveBeenCalledExactlyOnceWith([["n1", "v-disk"]]);
    });

    it("never, for a note the re-read after a delete keeps over the disk's text", async () => {
      let fileDeleted;
      window.electronAPI.onFileDeleted = vi.fn((handler) => {
        fileDeleted = handler;
        return () => {};
      });
      await renderWith({ unflushed: ["n1"], latest: { n1: alphaMine, n2: beta } });
      readAllNotes.mockResolvedValue({
        n1: withVersion(alphaOutside),
        n2: withVersion(betaOutside),
      });
      versionsTaken.mockClear();
      await act(async () => fileDeleted({ filePath: "/notes/Gone.md" }));
      expect(versionsTaken).toHaveBeenCalledExactlyOnceWith([["n2", "v-disk"]]);
    });
  });

  it("takes an outside change to another note through the one external path, without repainting the editor", async () => {
    const { links, setNoteData, syncGeneration, generationBefore } = await renderWith();
    await act(async () => fileChanged(betaOutside));
    const { _filePath, ...outside } = betaOutside;
    // The edited paragraph keeps the id it had here, so it is repainted in
    // place rather than remounted.
    const expected = {
      ...outside,
      content: {
        ...outside.content,
        blocks: [{ ...outside.content.blocks[0], id: beta.content.blocks[0].id }],
      },
    };
    expect(links.applyExternalNote).toHaveBeenCalledExactlyOnceWith(expected);
    expect(setNoteData).not.toHaveBeenCalled();
    // Not the open note: a repaint would paint state, which lags the keystrokes
    // still inside the text-commit debounce, over the live DOM.
    expect(syncGeneration.current).toBe(generationBefore);
    expect(links.onExternalConflict).not.toHaveBeenCalled();
  });

  it("takes an outside change to the open note when nothing is pending, and repaints", async () => {
    const { links, syncGeneration, generationBefore } = await renderWith();
    await act(async () => fileChanged(alphaOutside));
    expect(links.applyExternalNote).toHaveBeenCalledTimes(1);
    expect(links.applyExternalNote.mock.calls[0][0].content.blocks[0].text).toBe(
      "Alpha body.\nTheirs.",
    );
    expect(syncGeneration.current).toBe(generationBefore + 1);
    expect(links.onExternalConflict).not.toHaveBeenCalled();
  });

  it("ignores a change that writes the same file, whatever its block ids", async () => {
    const { links } = await renderWith();
    const sameBytes = {
      ...beta,
      content: { title: "Beta", blocks: [p("Beta body.")] },
      _filePath: "x",
    };
    await act(async () => fileChanged(sameBytes));
    expect(links.applyExternalNote).not.toHaveBeenCalled();
  });

  it("a keystroke that shares a render with an outside change to another note is still marked dirty, and the outside note is not", async () => {
    writeNote.mockResolvedValue({});
    const { rerender, links } = await renderWith();
    vi.useFakeTimers();
    await act(async () => fileChanged(betaOutside));
    const { _filePath, ...betaApplied } = betaOutside;
    // The render that carries both: the outside note (from applyExternalNote)
    // and the text commit of the note being typed in.
    await act(async () => rerender({ data: { n1: alphaMine, n2: betaApplied } }));
    expect(links.onNotesEdited).toHaveBeenCalledExactlyOnceWith(["n1"]);
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(writeNote).toHaveBeenCalledExactlyOnceWith(alphaMine);
  });

  it("keeps both versions when the open note has pending edits: the copy is written first, then adopted, then the editor moves to it", async () => {
    writeNote.mockResolvedValue({
      filePath: "/notes/Alpha (conflicted copy 2026-09-06)-2.md",
      title: "Alpha (conflicted copy 2026-09-06)-2",
    });
    const { links, syncGeneration, onError, generationBefore } = await renderWith({
      unflushed: ["n1"],
      latest: { n1: alphaMine, n2: beta },
    });
    await act(async () => fileChanged(alphaOutside));
    await waitFor(() => expect(links.onExternalConflict).toHaveBeenCalled());

    // Written through the ordinary write path, with the local version, under a new id.
    expect(writeNote).toHaveBeenCalledTimes(1);
    const written = writeNote.mock.calls[0][0];
    expect(written.id).not.toBe("n1");
    expect(written.title).toMatch(/^Alpha \(conflicted copy \d{4}-\d{2}-\d{2}\)$/);
    expect(written.content.title).toBe(written.title);
    expect(written.content.blocks).toEqual(alphaMine.content.blocks);

    // Only then: the disk version replaces the note, the copy is adopted under
    // the name the file actually got, and the editor is told to continue in it.
    const { _filePath, ...expectedExternal } = alphaOutside;
    expect(links.applyExternalNote).toHaveBeenCalledExactlyOnceWith(expectedExternal);
    const copy = links.adoptNoteData.mock.calls[0][0]({})[written.id];
    expect(copy.title).toBe("Alpha (conflicted copy 2026-09-06)-2");
    expect(copy.content.blocks).toEqual(alphaMine.content.blocks);
    expect(links.onExternalConflict).toHaveBeenCalledExactlyOnceWith({
      noteId: "n1",
      title: "Alpha",
      copyId: written.id,
      copyTitle: "Alpha (conflicted copy 2026-09-06)-2",
      active: true,
    });
    expect(syncGeneration.current).toBe(generationBefore + 1);
    expect(onError).not.toHaveBeenCalled();
  });

  it("keeps both versions for a note with pending edits that is not on screen, without moving the editor or repainting it", async () => {
    // Regression (2026-09-15): the conflict rule was gated on the open note, so a
    // note typed in and switched away from inside the save window took the disk
    // version and its pending keystrokes were discarded, with no copy.
    writeNote.mockResolvedValue({
      filePath: "/notes/Alpha (conflicted copy 2026-09-06).md",
      title: "Alpha (conflicted copy 2026-09-06)",
    });
    const { links, syncGeneration, generationBefore } = await renderWith({
      active: "n2",
      unflushed: ["n1"],
      latest: { n1: alphaMine, n2: beta },
    });
    await act(async () => fileChanged(alphaOutside));
    await waitFor(() => expect(links.onExternalConflict).toHaveBeenCalled());

    // (Hooks left mounted by earlier tests may write their own notes here, so
    // the copy is found by its title rather than by call count.)
    const copyId = links.onExternalConflict.mock.calls[0][0].copyId;
    const written = writeNote.mock.calls.map((c) => c[0]).find((n) => n.id === copyId);
    expect(written.title).toMatch(/^Alpha \(conflicted copy \d{4}-\d{2}-\d{2}\)$/);
    expect(written.content.blocks).toEqual(alphaMine.content.blocks);
    const { _filePath, ...expectedExternal } = alphaOutside;
    expect(links.applyExternalNote).toHaveBeenCalledExactlyOnceWith(expectedExternal);
    expect(links.onExternalConflict).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ noteId: "n1", copyId, active: false }),
    );
    // Beta is on screen and untouched: no repaint.
    expect(syncGeneration.current).toBe(generationBefore);
  });

  it("a save refused because the file changed under it is taken as the outside change: the disk version keeps the name, the local one goes to a copy", async () => {
    // Regression (2026-09-15, the last-writer race): `write-note` now compares
    // the file with the bytes last seen and refuses a stale write, handing back
    // the disk version. The flush routes it through the same conflict path a
    // watcher-reported change takes.
    writeNote.mockImplementation(async (note) => {
      if (/conflicted copy/.test(note.title))
        return { filePath: `/notes/${note.title}.md`, title: note.title };
      return { stale: true, note: alphaOutside };
    });
    const { rerender, links, onError } = await renderWith({
      unflushed: ["n1"],
      latest: { n1: alphaMine, n2: beta },
    });
    vi.useFakeTimers();
    await act(async () => rerender({ data: { n1: alphaMine, n2: beta } }));
    await act(async () => vi.advanceTimersByTimeAsync(500));

    // One refused attempt under the note's own name, then the copy.
    expect(writeNote.mock.calls.map((c) => c[0].title)).toEqual([
      "Alpha",
      expect.stringMatching(/^Alpha \(conflicted copy \d{4}-\d{2}-\d{2}\)$/),
    ]);
    const { _filePath, ...expectedExternal } = alphaOutside;
    expect(links.applyExternalNote).toHaveBeenCalledExactlyOnceWith(expectedExternal);
    expect(links.onExternalConflict).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ noteId: "n1", active: true }),
    );
    // Not a failure, and nothing left to retry: no third write follows.
    expect(onError).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    expect(writeNote).toHaveBeenCalledTimes(2);
  });

  it("replaces nothing when the copy cannot be written: the work stays in memory, the disk keeps the outside bytes, and the failure is shown", async () => {
    // Only the copy's write fails; hooks left mounted by earlier tests may
    // still retry their own notes here, so the rejection must not be a "once".
    writeNote.mockImplementation(async (note) => {
      if (/conflicted copy/.test(note.title)) throw new Error("disk unavailable");
      return {};
    });
    const { rerender, links, onError } = await renderWith({
      unflushed: ["n1"],
      latest: { n1: alphaMine, n2: beta },
    });
    vi.useFakeTimers();
    // The local edit has reached state, so its debounced write is scheduled.
    await act(async () => rerender({ data: { n1: alphaMine, n2: beta } }));
    await act(async () => fileChanged(alphaOutside));
    await act(async () => vi.advanceTimersByTimeAsync(0));

    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("could not be saved as a copy"),
      "error",
      { key: "save" },
    );
    expect(links.applyExternalNote).not.toHaveBeenCalled();
    expect(links.adoptNoteData).not.toHaveBeenCalled();
    expect(links.onExternalConflict).not.toHaveBeenCalled();

    // The scheduled write of the local version does not go over the outside
    // edit; the retry tries the copy again instead.
    await act(async () => vi.advanceTimersByTimeAsync(5500));
    expect(
      writeNote.mock.calls.filter((c) => /conflicted copy/.test(c[0].title)).length,
    ).toBeGreaterThanOrEqual(2);
    expect(writeNote).not.toHaveBeenCalledWith(alphaMine);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("after a failed copy write, the blur/quit flush retries the copy and never writes the local version under the note's own name", async () => {
    // Regression (2026-09-06): the quit/blur net still held the note, so the
    // next blur or quit wrote the local version over the outside edit.
    let copyWrites = 0;
    let copyFails = true;
    writeNote.mockImplementation(async (note) => {
      if (/conflicted copy/.test(note.title)) {
        copyWrites++;
        if (copyFails) throw new Error("disk unavailable");
        return { filePath: `/notes/${note.title}.md`, title: note.title };
      }
      return {};
    });
    const { result, links, onError } = await renderWith({
      unflushed: ["n1"],
      latest: { n1: alphaMine, n2: beta },
    });
    await act(async () => fileChanged(alphaOutside));
    await waitFor(() => expect(copyWrites).toBe(1));
    expect(onError).toHaveBeenCalledTimes(1);

    // Blur / quit: the net still names n1 and hands over the latest data.
    // (Hooks left mounted by earlier tests may write their own notes here, so
    // only this flush's writes are inspected.)
    let before = writeNote.mock.calls.length;
    await act(async () => result.current.flushToDisk({ n1: alphaMine, n2: beta }, ["n1"]));
    expect(copyWrites).toBe(2);
    const flushed = () => writeNote.mock.calls.slice(before).map((c) => c[0]);
    expect(flushed().every((n) => /conflicted copy/.test(n.title))).toBe(true);
    expect(flushed()).not.toContain(alphaMine);
    expect(links.applyExternalNote).not.toHaveBeenCalled();
    // The failure is reported once, not on every retry.
    expect(onError).toHaveBeenCalledTimes(1);

    // Once the copy can be written, the conflict resolves the ordinary way.
    copyFails = false;
    before = writeNote.mock.calls.length;
    await act(async () => result.current.flushToDisk({ n1: alphaMine, n2: beta }, ["n1"]));
    expect(copyWrites).toBe(3);
    const { _filePath, ...expectedExternal } = alphaOutside;
    expect(links.applyExternalNote).toHaveBeenCalledExactlyOnceWith(expectedExternal);
    expect(links.onExternalConflict).toHaveBeenCalledTimes(1);
    expect(flushed().every((n) => /conflicted copy/.test(n.title))).toBe(true);
  });
});

// A note renamed or moved outside the app is the same note under a new name
// or folder. The main process followed its inode and re-pointed the index
// (relocateNote); the renderer adopts the name and folder as a change of
// record and leaves the text alone, so pending edits go out at the new path.
// Before this (review 2026-09-07, §2.9) the rename arrived as a delete, the
// rebuild kept the note because edits were pending, and the flush recreated
// the old file, or the old folder, beside the renamed one.
describe("useFileSystem — a note renamed or moved outside", () => {
  const p = (text) => ({ id: `b-${text.length}`, type: "p", text });
  const alpha = {
    id: "n1",
    title: "Alpha",
    folder: null,
    content: { title: "Alpha", blocks: [p("Alpha body.")] },
  };
  const alphaTyped = { ...alpha, content: { title: "Alpha", blocks: [p("Alpha body. two")] } };
  const movedOnDisk = {
    ...alpha,
    title: "Renamed",
    folder: "New",
    content: { title: "Renamed", blocks: [p("Alpha body.")] },
    lastModified: 5,
    _filePath: "/notes/New/Renamed.md",
  };

  let fileMoved;
  beforeEach(() => {
    vi.clearAllMocks();
    window.electronAPI = {
      onFileChanged: vi.fn(() => () => {}),
      onFileDeleted: vi.fn(() => () => {}),
      onFileMoved: vi.fn((handler) => {
        fileMoved = handler;
        return () => {};
      }),
    };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderWith({ latest = { n1: alpha }, unflushed = [] } = {}) {
    readAllNotes.mockResolvedValue({ n1: alpha });
    writeNote.mockResolvedValue({});
    const setNoteData = vi.fn();
    const setCustomFolders = vi.fn();
    const syncGeneration = { current: 0 };
    const links = makeLinks(setNoteData, {
      unflushedNotes: { current: new Set(unflushed) },
      latestNoteDataRef: { current: latest },
      activeNoteRef: { current: "n1" },
      onNotesEdited: vi.fn(),
      // adoptNoteData applies the updater to the keystroke ref, as useHistory does.
      adoptNoteData: vi.fn((updater) => {
        links.latestNoteDataRef.current = updater(links.latestNoteDataRef.current);
      }),
    });
    const hook = renderHook(
      ({ data }) => useFileSystem(data, setCustomFolders, syncGeneration, vi.fn(), links),
      { initialProps: { data: { n1: alpha } } },
    );
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    await act(async () => hook.rerender({ data: { n1: alpha } }));
    setNoteData.mockClear();
    return { ...hook, links, setNoteData, setCustomFolders };
  }

  it("pending edits follow the note to its new name and folder: the text is kept, the mark is kept, one write lands there", async () => {
    const { rerender, links } = await renderWith({ latest: { n1: alphaTyped }, unflushed: ["n1"] });
    vi.useFakeTimers();
    // The keystroke is inside the text commit (unflushed, ahead of state)
    // when the file is renamed in Finder.
    await act(async () => fileMoved(movedOnDisk));

    expect(links.adoptNoteData).toHaveBeenCalledTimes(1);
    const adopted = links.latestNoteDataRef.current.n1;
    expect(adopted.title).toBe("Renamed");
    expect(adopted.folder).toBe("New");
    expect(adopted.content.title).toBe("Renamed");
    expect(adopted.content.blocks).toBe(alphaTyped.content.blocks);
    expect(links.applyExternalNote).not.toHaveBeenCalled();

    // The commit publishes the adopted object; the scan marks it dirty and
    // the flush writes it once, under the name the disk holds.
    await act(async () => rerender({ data: { n1: adopted } }));
    expect(links.onNotesEdited).toHaveBeenCalledExactlyOnceWith(["n1"]);
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(writeNote).toHaveBeenCalledExactlyOnceWith(adopted);
  });

  it("a note with nothing pending takes the new name and is not rewritten or stamped", async () => {
    const { rerender, links, setCustomFolders } = await renderWith();
    vi.useFakeTimers();
    await act(async () => fileMoved(movedOnDisk));

    const adopted = links.latestNoteDataRef.current.n1;
    expect(adopted.title).toBe("Renamed");
    expect(adopted.folder).toBe("New");
    // The new folder joins the sidebar's list at once.
    expect(setCustomFolders).toHaveBeenCalled();

    await act(async () => rerender({ data: { n1: adopted } }));
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(writeNote).not.toHaveBeenCalled();
    expect(links.onNotesEdited).not.toHaveBeenCalled();
  });

  it("a note the renderer does not hold is taken as the disk holds it", async () => {
    const { links } = await renderWith();
    const stranger = { ...movedOnDisk, id: "n9" };
    await act(async () => fileMoved(stranger));
    const { _filePath, ...expected } = stranger;
    expect(links.applyExternalNote).toHaveBeenCalledExactlyOnceWith(expected);
    expect(links.adoptNoteData).not.toHaveBeenCalled();
  });
});

describe("useFileSystem — a blur or quit while the conflict copy is being written", () => {
  const p = (text) => ({ id: `b-${text.length}-${Math.random()}`, type: "p", text });
  const alpha = {
    id: "n1",
    title: "Alpha",
    folder: null,
    content: { title: "Alpha", blocks: [p("Alpha body.")] },
  };
  const alphaOutside = {
    ...alpha,
    content: { title: "Alpha", blocks: [p("Alpha body.\nTheirs.")] },
    lastModified: 5,
    _filePath: "/notes/Alpha.md",
  };
  const alphaMine = { ...alpha, content: { title: "Alpha", blocks: [p("Alpha body. mine")] } };

  let fileChanged;
  beforeEach(() => {
    vi.clearAllMocks();
    window.electronAPI = {
      onFileChanged: vi.fn((handler) => {
        fileChanged = handler;
        return () => {};
      }),
      onFileDeleted: vi.fn(() => () => {}),
    };
  });

  it("waits for the copy and never writes the local version under the note's own name, nor a second copy", async () => {
    // Regression (review 2026-09-07, §2.9): the note was remembered as
    // conflicted only once the copy's write had *failed*, and its dirty mark
    // was dropped when the write began while the quit/blur net still named
    // it. A blur or quit inside the copy's write therefore re-marked it and
    // wrote the local version over the outside edit.
    let finishCopy;
    const copyWrite = new Promise((resolve) => {
      finishCopy = () =>
        resolve({
          filePath: "/notes/Alpha (conflicted copy).md",
          title: "Alpha (conflicted copy)",
        });
    });
    writeNote.mockImplementation((note) =>
      /conflicted copy/.test(note.title) ? copyWrite : Promise.resolve({}),
    );
    readAllNotes.mockResolvedValue({ n1: alpha });
    const setNoteData = vi.fn();
    const onError = vi.fn();
    const links = makeLinks(setNoteData, {
      unflushedNotes: { current: new Set(["n1"]) },
      latestNoteDataRef: { current: { n1: alphaMine } },
      activeNoteRef: { current: "n1" },
      onExternalConflict: vi.fn(),
    });
    const hook = renderHook(
      ({ data }) => useFileSystem(data, vi.fn(), { current: 0 }, onError, links),
      { initialProps: { data: { n1: alpha } } },
    );
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    await act(async () => hook.rerender({ data: { n1: alpha } }));

    await act(async () => fileChanged(alphaOutside));
    expect(writeNote).toHaveBeenCalledTimes(1);

    // Blur / quit while the copy's write is in flight. The copy is released
    // whatever the assertions find, so a failure cannot leave the hook's flush
    // pending into the next test.
    const flushed = hook.result.current.flushToDisk({ n1: alphaMine }, ["n1"]);
    try {
      await act(async () => {
        await Promise.resolve();
      });
      expect(writeNote).toHaveBeenCalledTimes(1);
      expect(writeNote).not.toHaveBeenCalledWith(alphaMine);
    } finally {
      finishCopy();
    }
    await act(async () => {
      await flushed;
    });
    expect(writeNote).toHaveBeenCalledTimes(1);
    const { _filePath, ...expectedExternal } = alphaOutside;
    expect(links.applyExternalNote).toHaveBeenCalledExactlyOnceWith(expectedExternal);
    expect(links.adoptNoteData).toHaveBeenCalledTimes(1);
    expect(links.onExternalConflict).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe("useFileSystem — changing the vault", () => {
  const saved = { id: "n1", title: "Saved", content: { title: "Saved", blocks: [] } };
  const typed = { ...saved, title: "Saved, typed" };
  const theirs = { id: "m1", title: "Theirs", content: { title: "Theirs", blocks: [] } };

  beforeEach(() => {
    vi.clearAllMocks();
    window.electronAPI = {
      onFileChanged: vi.fn(() => () => {}),
      onFileDeleted: vi.fn(() => () => {}),
    };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function mount({ latest = { n1: saved }, unflushed = [] } = {}) {
    readAllNotes.mockResolvedValue({ n1: saved });
    const order = [];
    writeNote.mockImplementation(async (n) => {
      order.push(`write ${n.title}`);
      return {};
    });
    window.electronAPI.chooseNotesDir = vi.fn(async () => {
      order.push("choose");
      return "/new";
    });
    window.electronAPI.readAllNotes = vi.fn(async () => ({ m1: theirs }));
    const setNoteData = vi.fn();
    const setCustomFolders = vi.fn();
    const syncGeneration = { current: 0 };
    const onError = vi.fn();
    const links = makeLinks(setNoteData, {
      latestNoteDataRef: { current: latest },
      unflushedNotes: { current: new Set(unflushed) },
    });
    links.replaceNoteData = vi.fn((next) => {
      order.push(`replace ${Object.keys(next).join(",") || "(empty)"}`);
      setNoteData(next);
    });
    const hook = renderHook(
      ({ data }) => useFileSystem(data, setCustomFolders, syncGeneration, onError, links),
      { initialProps: { data: { n1: saved } } },
    );
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    await act(async () => hook.rerender({ data: { n1: saved } }));
    order.length = 0;
    links.replaceNoteData.mockClear();
    return { ...hook, order, links, onError };
  }

  it("writes the old vault's unsaved edits before the picker opens, empties state before anything else can run, then takes the new vault", async () => {
    const { result, order, rerender, onError } = await mount({
      latest: { n1: typed },
      unflushed: ["n1"],
    });
    await act(async () => result.current.changeNotesDir());

    expect(order).toEqual(["write Saved, typed", "choose", "replace (empty)", "replace m1"]);
    expect(result.current.notesDir).toBe("/new");
    expect(onError).not.toHaveBeenCalled();

    // The text commit that was pending publishes the version already
    // written; that is not a change, so nothing is written into the new vault.
    vi.useFakeTimers();
    writeNote.mockClear();
    await act(async () => rerender({ data: { m1: theirs } }));
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(writeNote).not.toHaveBeenCalled();
  });

  it("a cancelled picker changes nothing", async () => {
    const { result, order, links } = await mount();
    window.electronAPI.chooseNotesDir = vi.fn(async () => null);
    await act(async () => result.current.changeNotesDir());
    expect(order).toEqual([]);
    expect(links.replaceNoteData).not.toHaveBeenCalled();
    expect(result.current.notesDir).toBe("/notes");
  });
});

describe("useFileSystem — a written version is accounted for", () => {
  const saved = { id: "n1", title: "Saved", content: { title: "Saved", blocks: [] } };
  const typed = { ...saved, title: "Saved, typed" };

  beforeEach(() => {
    vi.clearAllMocks();
    window.electronAPI = {
      onFileChanged: vi.fn(() => () => {}),
      onFileDeleted: vi.fn(() => () => {}),
    };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a blur/quit flush of the keystroke ref's version is not written again when the text commit publishes that same object", async () => {
    readAllNotes.mockResolvedValue({ n1: saved });
    writeNote.mockResolvedValue({});
    const setNoteData = vi.fn();
    const setCustomFolders = vi.fn();
    const syncGeneration = { current: 0 };
    const latestNoteDataRef = { current: { n1: typed } };
    const unflushedNotes = { current: new Set(["n1"]) };
    const links = makeLinks(setNoteData, { latestNoteDataRef, unflushedNotes });
    const { result, rerender } = renderHook(
      ({ data }) => useFileSystem(data, setCustomFolders, syncGeneration, vi.fn(), links),
      { initialProps: { data: { n1: saved } } },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => rerender({ data: { n1: saved } }));

    // Blur: the ref is ahead of state and is written.
    await act(async () => result.current.flushToDisk(latestNoteDataRef.current, ["n1"]));
    expect(writeNote).toHaveBeenCalledExactlyOnceWith(typed);

    // The commit publishes the object just written: no second write.
    vi.useFakeTimers();
    await act(async () => rerender({ data: { n1: typed } }));
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(writeNote).toHaveBeenCalledTimes(1);

    // A later keystroke is a new object and is written.
    const more = { ...typed, title: "Saved, typed more" };
    latestNoteDataRef.current = { n1: more };
    await act(async () => rerender({ data: { n1: more } }));
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(writeNote).toHaveBeenCalledTimes(2);
    expect(writeNote).toHaveBeenLastCalledWith(more);
  });
});

describe("useFileSystem — recent notes on the phone", () => {
  const block = [{ id: "b", type: "p", text: "words" }];
  const note = (id, over = {}) => ({
    id,
    title: id,
    folder: null,
    lastModified: 500,
    content: { title: id, blocks: block },
    ...over,
  });

  async function phone(noteData) {
    platform.isPhone = true;
    let told;
    window.electronAPI = {
      onFileChanged: vi.fn(() => () => {}),
      onFileDeleted: vi.fn(() => () => {}),
      onEditTimes: vi.fn((handler) => {
        told = handler;
        return () => {};
      }),
    };
    readAllNotes.mockResolvedValue(noteData);
    const links = makeLinks(vi.fn(), {
      onNotesEdited: vi.fn(),
      latestNoteDataRef: { current: noteData },
    });
    const hook = renderHook(
      ({ data }) => useFileSystem(data, vi.fn(), { current: 0 }, vi.fn(), links),
      { initialProps: { data: noteData } },
    );
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    // The load's own render, as the disk's data reaching state would be.
    hook.rerender({ data: { ...noteData } });
    return { ...hook, links, told: (times) => act(() => told(times)) };
  }
  afterEach(() => {
    platform.isPhone = false;
  });

  it("a move or a new name alone is no edit; new words and a new note are", async () => {
    const start = { n1: note("n1"), n2: note("n2") };
    const { rerender, links } = await phone(start);
    const moved = { ...start, n1: note("n1", { folder: "Work" }) };
    rerender({ data: moved });
    const renamed = {
      ...moved,
      n2: { ...note("n2"), title: "New", content: { title: "New", blocks: block } },
    };
    rerender({ data: renamed });
    expect(links.onNotesEdited).not.toHaveBeenCalled();
    const edited = {
      ...renamed,
      n1: note("n1", { content: { title: "n1", blocks: [{ ...block[0], text: "new" }] } }),
      n3: note("n3"),
    };
    rerender({ data: edited });
    expect(links.onNotesEdited).toHaveBeenCalledExactlyOnceWith(["n1", "n3"]);
  });

  it("takes an earlier edit time as a change of record, and writes nothing for it", async () => {
    const start = { n1: note("n1"), n2: note("n2") };
    const { rerender, links, told, result } = await phone(start);
    // Typing not yet in state: its time is about to be now.
    links.unflushedNotes.current.add("n2");
    told({ n1: 100, n2: 100, gone: 100 });
    const next = links.adoptNoteData.mock.calls[0][0](start);
    expect(next.n1.lastModified).toBe(100);
    expect(next.n2).toBe(start.n2);
    expect(Object.keys(next)).toEqual(["n1", "n2"]);
    writeNote.mockClear();
    rerender({ data: next });
    await act(() => result.current.flushToDisk());
    expect(links.onNotesEdited).not.toHaveBeenCalled();
    expect(writeNote).not.toHaveBeenCalled();
  });
});
