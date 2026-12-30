/**
 * @vitest-environment jsdom
 */
import { useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useHistory } from "../../src/hooks/useHistory.js";
import { makeNoteData, paragraph, checkbox } from "../mocks/blocks.js";
import { buildPastedBlocks } from "../../src/utils/pasteBlocks";

const NOTE_ID = "note-1";

// The hook is rendered the way NoteDataProvider renders it: over a real
// useState, so the `noteData` it receives is always the state its setter
// produced. (A fixed prop would be re-synced into the ref on every render the
// hook's own state changes cause, wiping notes that only the setter knew.)
// `setNoteData` is a spy over the real setter for call-count assertions.
function setup(initialBlocks = [paragraph("hello")]) {
  let noteData = makeNoteData(NOTE_ID, initialBlocks);
  const setNoteData = vi.fn();
  const syncGeneration = { current: 0 };
  const activeNoteRef = { current: NOTE_ID };

  const { result } = renderHook(() => {
    const [nd, setNd] = useState(noteData);
    noteData = nd;
    const set = (updaterOrValue) => {
      setNoteData(updaterOrValue);
      noteData = typeof updaterOrValue === "function" ? updaterOrValue(noteData) : updaterOrValue;
      setNd(noteData);
    };
    return useHistory(nd, set, syncGeneration, activeNoteRef);
  });

  return {
    result,
    getNoteData: () => noteData,
    setNoteData,
    syncGeneration,
    activeNoteRef,
  };
}

// Helper: flush the queueMicrotask an entry is made in
async function flushMicrotasks() {
  await new Promise((r) => setTimeout(r, 0));
}

// A commit that actually changes the note. `(prev) => prev` used to be enough
// to make an undo entry; a commit that leaves the open note as it was is not
// one any more, so the tests that want an entry edit something.
let editSeq = 0;
const edit = (prev) => ({
  ...prev,
  [NOTE_ID]: {
    ...prev[NOTE_ID],
    content: {
      ...prev[NOTE_ID].content,
      blocks: [{ ...prev[NOTE_ID].content.blocks[0], text: `hello ${++editSeq}` }],
    },
  },
});

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useHistory", () => {
  // ─── commitNoteData ───────────────────────────────────────────────

  describe("commitNoteData", () => {
    // Regression: the quit/blur net used to record the *active* note on every
    // commit. Discarding the launch draft on the way into a note, or renaming
    // another row, stamped a note that never became dirty, and the quit flush
    // rewrote it untouched — bumping its mtime and its "Most recent" position.
    it("records only the notes the commit changed in the quit/blur net", () => {
      const { result } = setup();
      const other = { id: "note-2", title: "Other", content: { title: "Other", blocks: [] } };
      act(() => {
        result.current.commitNoteData((prev) => ({ ...prev, "note-2": other }));
      });
      expect([...result.current.unflushedNotes.current]).toEqual(["note-2"]);

      // A commit that changes nothing (same map back) stamps nothing.
      result.current.unflushedNotes.current.clear();
      act(() => {
        result.current.commitNoteData((prev) => prev);
      });
      expect(result.current.unflushedNotes.current.size).toBe(0);

      // Drafts never reach disk, so they never enter the net.
      act(() => {
        result.current.commitNoteData((prev) => ({
          ...prev,
          draft: { id: "draft", title: "", content: { blocks: [] }, _draft: true },
        }));
      });
      expect(result.current.unflushedNotes.current.size).toBe(0);
    });

    it("pushes to undo stack", async () => {
      const { result } = setup();

      act(() => {
        result.current.commitNoteData((prev) => ({
          ...prev,
          [NOTE_ID]: { ...prev[NOTE_ID], title: "Changed" },
        }));
      });

      await act(() => flushMicrotasks());

      expect(result.current.canUndo).toBe(true);
    });

    it("clears redo stack on new commit", async () => {
      const { result } = setup();

      // Build an undo entry then undo to get a redo entry
      act(() => {
        result.current.commitNoteData((prev) => ({
          ...prev,
          [NOTE_ID]: { ...prev[NOTE_ID], title: "V2" },
        }));
      });
      await act(() => flushMicrotasks());

      act(() => result.current.undo());
      expect(result.current.canRedo).toBe(true);

      // New commit should clear redo
      act(() => {
        result.current.commitNoteData((prev) => ({
          ...prev,
          [NOTE_ID]: { ...prev[NOTE_ID], title: "V3" },
        }));
      });
      await act(() => flushMicrotasks());

      expect(result.current.canRedo).toBe(false);
    });

    it("cancels pending text flush timer", async () => {
      const { result, setNoteData } = setup();

      // Start a text change which schedules a flush
      act(() => {
        result.current.commitTextChange((prev) => ({
          ...prev,
          [NOTE_ID]: {
            ...prev[NOTE_ID],
            content: { blocks: [{ id: "b1", type: "p", text: "typing" }] },
          },
        }));
      });

      // Before the 300ms flush fires, commit structural change
      act(() => {
        result.current.commitNoteData((prev) => ({
          ...prev,
          [NOTE_ID]: { ...prev[NOTE_ID], title: "Structural" },
        }));
      });

      // Advance past flush timer — the text flush should NOT fire again
      const callsBefore = setNoteData.mock.calls.length;
      act(() => vi.advanceTimersByTime(500));
      // commitNoteData calls setNoteData directly; no additional flush should happen via startTransition
      // The flush timer was cancelled so no extra call
      expect(setNoteData.mock.calls.length).toBe(callsBefore);
    });

    it("resets textOnlyEdit flags", async () => {
      const { result } = setup();

      // Set textOnlyEdit via commitTextChange
      act(() => {
        result.current.commitTextChange(edit);
      });
      await act(() => flushMicrotasks());
      expect(result.current.textOnlyEdit.current).toBe(true);

      // commitNoteData should clear it
      act(() => {
        result.current.commitNoteData(edit);
      });
      expect(result.current.textOnlyEdit.current).toBe(false);
      expect(result.current.textOnlyEditForSidebar.current).toBe(false);
    });
  });

  // ─── commitTextChange ─────────────────────────────────────────────

  // ─── adoptNoteData ────────────────────────────────────────────────

  describe("adoptNoteData", () => {
    // A write can land a note under a basename other than the title written
    // (a namesake forced a suffix, a colon became an underscore). Adopting that
    // name is a change of record, not an edit: it publishes like a structural
    // commit but leaves no history entry, so Cmd+Z after the rename undoes the
    // rename rather than restoring the requested name for the file to reject
    // again.
    it("publishes the change without a history entry", async () => {
      const { result, getNoteData } = setup();
      act(() => {
        result.current.adoptNoteData((prev) => ({
          ...prev,
          [NOTE_ID]: { ...prev[NOTE_ID], title: "Meeting notes-2" },
        }));
      });
      await flushMicrotasks();

      expect(getNoteData()[NOTE_ID].title).toBe("Meeting notes-2");
      expect(result.current.noteDataRef.current[NOTE_ID].title).toBe("Meeting notes-2");
      expect(result.current.canUndo).toBe(false);
      // It reaches disk like any change: the note is in the quit/blur net.
      expect(result.current.unflushedNotes.current.has(NOTE_ID)).toBe(true);
    });

    it("carries pending text with it rather than losing it to the cancelled commit", () => {
      const { result, getNoteData } = setup();
      act(() => {
        result.current.commitTextChange((prev) => ({
          ...prev,
          [NOTE_ID]: {
            ...prev[NOTE_ID],
            content: { ...prev[NOTE_ID].content, blocks: [paragraph("typed")] },
          },
        }));
      });
      act(() => {
        result.current.adoptNoteData((prev) => ({
          ...prev,
          [NOTE_ID]: { ...prev[NOTE_ID], title: "Adopted" },
        }));
      });

      const note = getNoteData()[NOTE_ID];
      expect(note.title).toBe("Adopted");
      expect(note.content.blocks[0].text).toBe("typed");
    });
  });

  describe("commitTextChange", () => {
    it("pushes history on the first call", async () => {
      const { result } = setup();

      act(() => {
        result.current.commitTextChange(edit);
      });
      await act(() => flushMicrotasks());

      expect(result.current.canUndo).toBe(true);
    });

    it("debounces history pushes within 500ms", async () => {
      const { result } = setup();

      act(() => result.current.commitTextChange(edit));
      await act(() => flushMicrotasks());

      // Second call within 500ms should NOT push again
      act(() => result.current.commitTextChange((prev) => prev));
      await act(() => flushMicrotasks());

      // Undo once — should leave stack empty if only one push happened
      act(() => result.current.undo());
      expect(result.current.canUndo).toBe(false);
    });

    it("a structural commit closes the typing group: the text typed after it is its own entry", async () => {
      const { result } = setup();

      act(() => result.current.commitTextChange(edit));
      await act(() => flushMicrotasks());
      // Enter, a paste, a checkbox: inside the 500ms window.
      act(() => result.current.commitNoteData(edit));
      await act(() => flushMicrotasks());
      act(() => result.current.commitTextChange(edit));
      await act(() => flushMicrotasks());

      // Three entries: the first burst, the structural edit, the second burst.
      act(() => result.current.undo());
      expect(result.current.canUndo).toBe(true);
      act(() => result.current.undo());
      expect(result.current.canUndo).toBe(true);
      act(() => result.current.undo());
      expect(result.current.canUndo).toBe(false);
    });

    it("pushes new history after 500ms debounce expires", async () => {
      const { result } = setup();

      act(() => result.current.commitTextChange(edit));
      await act(() => flushMicrotasks());

      // Advance past debounce window
      act(() => vi.advanceTimersByTime(600));

      act(() => result.current.commitTextChange(edit));
      await act(() => flushMicrotasks());

      // Two undo entries should exist
      act(() => result.current.undo());
      expect(result.current.canUndo).toBe(true);
      act(() => result.current.undo());
      expect(result.current.canUndo).toBe(false);
    });

    it("sets textOnlyEdit and textOnlyEditForSidebar", () => {
      const { result } = setup();

      act(() => result.current.commitTextChange((prev) => prev));

      expect(result.current.textOnlyEdit.current).toBe(true);
      expect(result.current.textOnlyEditForSidebar.current).toBe(true);
    });

    it("accumulates every edited note in unflushedNotes", () => {
      const { result, activeNoteRef } = setup();

      act(() => result.current.commitTextChange((prev) => prev));
      // Another note edited within the same debounce window must not replace
      // the first note in the pending quit/blur flush.
      activeNoteRef.current = "note-2";
      act(() => result.current.commitTextChange((prev) => prev));

      expect([...result.current.unflushedNotes.current]).toEqual([NOTE_ID, "note-2"]);
    });

    it("records structural edits in unflushedNotes too", () => {
      const { result } = setup();

      act(() =>
        result.current.commitNoteData((prev) => ({
          ...prev,
          [NOTE_ID]: { ...prev[NOTE_ID], title: "Renamed" },
        })),
      );

      expect(result.current.unflushedNotes.current.has(NOTE_ID)).toBe(true);
    });

    it("ends a draft in the ref at the keystroke that first gives it text, so a switch or a quit inside the commit window sees a note", () => {
      // Regression (review 2026-09-07, §2.6): the draft was promoted by an
      // effect on React state, 300 ms after the keystroke; the switch's
      // discard and the quit flush read the ref before then and saw a draft.
      const { result, activeNoteRef } = setup();
      const draft = {
        id: "d1",
        title: "",
        folder: null,
        content: { title: "", blocks: [{ id: "b1", type: "p", text: "" }] },
        _draft: true,
      };
      act(() => result.current.commitNoteData((prev) => ({ ...prev, d1: draft })));
      activeNoteRef.current = "d1";

      const typed = (text) => (prev) => ({
        ...prev,
        d1: {
          ...prev.d1,
          content: { ...prev.d1.content, blocks: [{ id: "b1", type: "p", text }] },
        },
      });
      // Whitespace alone is not text: the draft stays a draft.
      act(() => result.current.commitTextChange(typed("  ")));
      expect(result.current.noteDataRef.current.d1._draft).toBe(true);

      act(() => result.current.commitTextChange(typed("Kept")));
      expect(result.current.noteDataRef.current.d1._draft).toBeUndefined();
      expect(result.current.noteDataRef.current.d1.content.blocks[0].text).toBe("Kept");
      expect(result.current.unflushedNotes.current.has("d1")).toBe(true);
    });

    it("undo keeps a note a note: the snapshot of the empty draft does not make it a draft again", async () => {
      const { result, activeNoteRef } = setup();
      const draft = {
        id: "d1",
        title: "",
        folder: null,
        content: { title: "", blocks: [{ id: "b1", type: "p", text: "" }] },
        _draft: true,
      };
      act(() => result.current.commitNoteData((prev) => ({ ...prev, d1: draft })));
      activeNoteRef.current = "d1";
      act(() =>
        result.current.commitTextChange((prev) => ({
          ...prev,
          d1: {
            ...prev.d1,
            content: { ...prev.d1.content, blocks: [{ id: "b1", type: "p", text: "Kept" }] },
          },
        })),
      );
      await flushMicrotasks();
      act(() => result.current.undo());
      expect(result.current.noteDataRef.current.d1.content.blocks[0].text).toBe("");
      expect(result.current.noteDataRef.current.d1._draft).toBeUndefined();
    });

    it("a character typed into a table cell or a callout title ends a draft too", () => {
      const { result, activeNoteRef } = setup();
      const draft = {
        id: "d1",
        title: "",
        folder: null,
        content: {
          title: "",
          blocks: [
            { id: "t", type: "table", rows: [["", ""]], alignments: [], text: "" },
            { id: "c", type: "callout", calloutType: "note", title: "", text: "" },
          ],
        },
        _draft: true,
      };
      act(() => result.current.commitNoteData((prev) => ({ ...prev, d1: draft })));
      activeNoteRef.current = "d1";
      const typeInto = (patch) =>
        act(() =>
          result.current.commitTextChange((prev) => {
            const blocks = prev.d1.content.blocks.map((b) => (b.id === patch.id ? patch : b));
            return { ...prev, d1: { ...prev.d1, content: { ...prev.d1.content, blocks } } };
          }),
        );
      typeInto({ id: "c", type: "callout", calloutType: "note", title: "T", text: "" });
      expect(result.current.noteDataRef.current.d1._draft).toBeUndefined();

      act(() => result.current.commitNoteData((prev) => ({ ...prev, d1: draft })));
      typeInto({ id: "t", type: "table", rows: [["x", ""]], alignments: [], text: "" });
      expect(result.current.noteDataRef.current.d1._draft).toBeUndefined();
    });

    it("a title alone ends a draft too", () => {
      const { result, activeNoteRef } = setup();
      const draft = {
        id: "d1",
        title: "",
        folder: null,
        content: { title: "", blocks: [{ id: "b1", type: "p", text: "" }] },
        _draft: true,
      };
      act(() => result.current.commitNoteData((prev) => ({ ...prev, d1: draft })));
      activeNoteRef.current = "d1";
      act(() =>
        result.current.commitTextChange((prev) => ({
          ...prev,
          d1: { ...prev.d1, title: "Named", content: { ...prev.d1.content, title: "Named" } },
        })),
      );
      expect(result.current.noteDataRef.current.d1._draft).toBeUndefined();
    });

    it("updates noteDataRef immediately", () => {
      const { result } = setup();

      act(() => {
        result.current.commitTextChange((prev) => ({
          ...prev,
          [NOTE_ID]: {
            ...prev[NOTE_ID],
            content: { blocks: [{ id: "b1", type: "p", text: "updated" }] },
          },
        }));
      });

      expect(result.current.noteDataRef.current[NOTE_ID].content.blocks[0].text).toBe("updated");
    });
  });

  // ─── undo / redo ──────────────────────────────────────────────────

  describe("undo", () => {
    // Regression: Cmd+Z inside the 300ms text-commit window used to be
    // overwritten when that commit fired, and the "text-only edit" flag it had
    // raised told the editor to skip painting the restored text.
    it("cancels a pending text commit so it cannot overwrite the restored snapshot", async () => {
      const { result, getNoteData, syncGeneration } = setup([paragraph("hello")]);

      act(() => {
        result.current.commitTextChange((prev) => ({
          ...prev,
          [NOTE_ID]: {
            ...prev[NOTE_ID],
            content: {
              ...prev[NOTE_ID].content,
              blocks: [{ ...prev[NOTE_ID].content.blocks[0], text: "hello fast" }],
            },
          },
        }));
      });
      await act(() => flushMicrotasks());
      expect(result.current.hasPendingFlush.current).toBe(true);

      act(() => result.current.undo());

      expect(getNoteData()[NOTE_ID].content.blocks[0].text).toBe("hello");
      expect(result.current.noteDataRef.current[NOTE_ID].content.blocks[0].text).toBe("hello");
      expect(result.current.hasPendingFlush.current).toBe(false);
      expect(result.current.textOnlyEditForEditor.current).toBe(false);
      expect(syncGeneration.current).toBe(1);

      // The commit that was pending must not fire and put "hello fast" back.
      act(() => vi.advanceTimersByTime(400));
      expect(getNoteData()[NOTE_ID].content.blocks[0].text).toBe("hello");
    });

    it("restores previous state", async () => {
      const { result, setNoteData } = setup();

      act(() => {
        result.current.commitNoteData((prev) => ({
          ...prev,
          [NOTE_ID]: { ...prev[NOTE_ID], title: "V2" },
        }));
      });
      await act(() => flushMicrotasks());

      act(() => result.current.undo());

      // setNoteData should be called with the restored snapshot
      const lastCall = setNoteData.mock.calls[setNoteData.mock.calls.length - 1][0];
      // lastCall is either a function updater or an object
      expect(typeof lastCall === "function" || typeof lastCall === "object").toBe(true);
    });

    it("one undo restores the note after a multi-line paste", async () => {
      const original = [checkbox("Task", true)];
      const { result, getNoteData } = setup(original);
      let n = 0;

      act(() => {
        result.current.commitNoteData((prev) => {
          const note = prev[NOTE_ID];
          const { blocks } = buildPastedBlocks(
            note.content.blocks[0],
            [
              { type: "p", text: "one" },
              { type: "p", text: "two" },
            ],
            "",
            "Task",
            () => `new-${++n}`,
          );
          return { ...prev, [NOTE_ID]: { ...note, content: { ...note.content, blocks } } };
        });
      });
      await act(() => flushMicrotasks());
      expect(getNoteData()[NOTE_ID].content.blocks).toHaveLength(2);

      act(() => result.current.undo());

      expect(getNoteData()[NOTE_ID].content.blocks).toEqual(original);
    });

    it("does nothing when undo stack is empty", () => {
      const { result, setNoteData } = setup();
      const callCount = setNoteData.mock.calls.length;

      act(() => result.current.undo());

      expect(setNoteData.mock.calls.length).toBe(callCount);
      expect(result.current.canUndo).toBe(false);
    });

    it("moves entry from undo to redo stack", async () => {
      const { result } = setup();

      act(() => {
        result.current.commitNoteData((prev) => ({
          ...prev,
          [NOTE_ID]: { ...prev[NOTE_ID], title: "V2" },
        }));
      });
      await act(() => flushMicrotasks());

      act(() => result.current.undo());

      expect(result.current.canUndo).toBe(false);
      expect(result.current.canRedo).toBe(true);
    });

    it("increments syncGeneration", async () => {
      const { result, syncGeneration } = setup();

      act(() => {
        result.current.commitNoteData(edit);
      });
      await act(() => flushMicrotasks());

      const before = syncGeneration.current;
      act(() => result.current.undo());
      expect(syncGeneration.current).toBe(before + 1);
    });
  });

  describe("redo", () => {
    it("restores undone state", async () => {
      const { result, setNoteData } = setup();

      act(() => {
        result.current.commitNoteData((prev) => ({
          ...prev,
          [NOTE_ID]: { ...prev[NOTE_ID], title: "V2" },
        }));
      });
      await act(() => flushMicrotasks());

      act(() => result.current.undo());
      const countAfterUndo = setNoteData.mock.calls.length;

      act(() => result.current.redo());
      expect(setNoteData.mock.calls.length).toBeGreaterThan(countAfterUndo);
    });

    it("does nothing when redo stack is empty", () => {
      const { result, setNoteData } = setup();
      const callCount = setNoteData.mock.calls.length;

      act(() => result.current.redo());

      expect(setNoteData.mock.calls.length).toBe(callCount);
    });

    it("moves entry from redo to undo stack", async () => {
      const { result } = setup();

      act(() => {
        result.current.commitNoteData(edit);
      });
      await act(() => flushMicrotasks());

      act(() => result.current.undo());
      expect(result.current.canRedo).toBe(true);

      act(() => result.current.redo());
      expect(result.current.canUndo).toBe(true);
      expect(result.current.canRedo).toBe(false);
    });

    it("increments syncGeneration", async () => {
      const { result, syncGeneration } = setup();

      act(() => {
        result.current.commitNoteData(edit);
      });
      await act(() => flushMicrotasks());
      act(() => result.current.undo());

      const before = syncGeneration.current;
      act(() => result.current.redo());
      expect(syncGeneration.current).toBe(before + 1);
    });
  });

  // ─── canUndo / canRedo state ──────────────────────────────────────

  describe("canUndo / canRedo", () => {
    it("starts with both false", () => {
      const { result } = setup();
      expect(result.current.canUndo).toBe(false);
      expect(result.current.canRedo).toBe(false);
    });

    it("canUndo becomes true after commit and false after all undone", async () => {
      const { result } = setup();

      act(() => result.current.commitNoteData(edit));
      await act(() => flushMicrotasks());
      expect(result.current.canUndo).toBe(true);

      act(() => result.current.undo());
      expect(result.current.canUndo).toBe(false);
    });

    it("canRedo becomes false after a new commit", async () => {
      const { result } = setup();

      act(() => result.current.commitNoteData(edit));
      await act(() => flushMicrotasks());
      act(() => result.current.undo());
      expect(result.current.canRedo).toBe(true);

      act(() => result.current.commitNoteData(edit));
      await act(() => flushMicrotasks());
      expect(result.current.canRedo).toBe(false);
    });
  });

  // ─── Stack limit ──────────────────────────────────────────────────

  describe("stack limit", () => {
    it("limits undo stack to 50 entries", async () => {
      const { result } = setup();

      for (let i = 0; i < 55; i++) {
        act(() => result.current.commitNoteData(edit));
        await act(() => flushMicrotasks());
      }

      // Undo all — should be able to undo at most 50 times
      let undoCount = 0;
      while (result.current.canUndo) {
        act(() => result.current.undo());
        undoCount++;
        if (undoCount > 60) break; // safety
      }
      expect(undoCount).toBeLessThanOrEqual(50);
    });
  });

  // ─── textOnlyEdit flags ───────────────────────────────────────────

  describe("textOnlyEdit flags", () => {
    it("textOnlyEdit is false initially", () => {
      const { result } = setup();
      expect(result.current.textOnlyEdit.current).toBe(false);
    });

    it("textOnlyEditForSidebar is false initially", () => {
      const { result } = setup();
      expect(result.current.textOnlyEditForSidebar.current).toBe(false);
    });

    it("commitTextChange sets both flags to true", () => {
      const { result } = setup();

      act(() => result.current.commitTextChange((prev) => prev));

      expect(result.current.textOnlyEdit.current).toBe(true);
      expect(result.current.textOnlyEditForSidebar.current).toBe(true);
    });

    it("commitNoteData resets both flags to false", () => {
      const { result } = setup();

      act(() => result.current.commitTextChange((prev) => prev));
      act(() => result.current.commitNoteData((prev) => prev));

      expect(result.current.textOnlyEdit.current).toBe(false);
      expect(result.current.textOnlyEditForSidebar.current).toBe(false);
    });
  });

  // ─── noteDataRef ──────────────────────────────────────────────────

  describe("noteDataRef", () => {
    it("reflects initial noteData", () => {
      const { result } = setup([paragraph("initial")]);
      expect(result.current.noteDataRef.current[NOTE_ID].content.blocks[0].text).toBe("initial");
    });

    it("stays in sync after commitNoteData", () => {
      const { result } = setup();

      act(() => {
        result.current.commitNoteData((prev) => ({
          ...prev,
          [NOTE_ID]: { ...prev[NOTE_ID], title: "Updated" },
        }));
      });

      expect(result.current.noteDataRef.current[NOTE_ID].title).toBe("Updated");
    });
  });

  // ─── pushHistory ──────────────────────────────────────────────────

  // History is made by the commits alone; there is no bare push to call.
  describe("what makes an entry", () => {
    it("records a commit that changed the open note", async () => {
      const { result } = setup();

      act(() => result.current.commitNoteData(edit));
      await act(() => flushMicrotasks());
      expect(result.current.canUndo).toBe(true);
    });

    // Discarding the launch draft on the way into a note, or making or
    // deleting another note, leaves the open note as it was: an entry that
    // restored it to itself lit Undo on a note nobody had edited.
    it("records nothing when the commit left the open note as it was", async () => {
      const { result } = setup();

      act(() =>
        result.current.commitNoteData((prev) => ({
          ...prev,
          "note-2": { id: "note-2", title: "Other", content: { blocks: [] } },
        })),
      );
      await act(() => flushMicrotasks());
      expect(result.current.canUndo).toBe(false);
    });

    it("records nothing when there is no active note", async () => {
      const { result, activeNoteRef } = setup();
      activeNoteRef.current = null;

      act(() => result.current.commitNoteData(edit));
      await act(() => flushMicrotasks());

      expect(result.current.canUndo).toBe(false);
    });
  });
});

// ─── applyExternalNote ───────────────────────────────────────────────────
// The one path for a note as the disk now holds it. Regression (2026-09-06):
// an outside change applied through the raw setter while a text commit was
// pending for another note; the ref had skipped syncing, the pending commit
// then republished the stale copy, and the outside edit was written over.
describe("a commit that spells its own gaps", () => {
  it("keeps the gaps it set when it reorders, as Move footnotes to bottom does", () => {
    const p1 = paragraph("One.");
    const fn1 = { id: "fn1", type: "footnote", label: "1", text: "Ay.", tightAbove: true };
    const p2 = paragraph("Two.");
    const fn2 = { id: "fn2", type: "footnote", label: "2", text: "Bee." };
    const { result, getNoteData } = setup([p1, fn1, p2, fn2]);
    const moved = [p1, p2, fn2, fn1];
    const commit = (opts) =>
      act(() =>
        result.current.commitNoteData(
          (prev) => ({
            ...prev,
            [NOTE_ID]: { ...prev[NOTE_ID], content: { ...prev[NOTE_ID].content, blocks: moved } },
          }),
          opts,
        ),
      );
    commit({ ownGaps: true });
    const blocks = getNoteData()[NOTE_ID].content.blocks;
    expect(blocks.map((b) => [b.id, !!b.tightAbove])).toEqual([
      [p1.id, false],
      [p2.id, false],
      ["fn2", false],
      ["fn1", true],
    ]);
  });
});

describe("applyExternalNote", () => {
  const OTHER = "note-2";
  const outside = (text) => ({
    id: OTHER,
    title: "Other",
    content: { title: "Other", blocks: [paragraph(text)] },
  });

  it("puts the disk version in the ref at once, so a pending text commit for another note republishes it", () => {
    vi.useFakeTimers();
    const { result, getNoteData } = setup();
    act(() => {
      result.current.commitNoteData((prev) => ({ ...prev, [OTHER]: outside("old") }));
    });
    // Typing in the active note: the commit is pending, the ref is ahead of state.
    act(() => {
      result.current.commitTextChange((prev) => ({
        ...prev,
        [NOTE_ID]: { ...prev[NOTE_ID], content: { blocks: [paragraph("typed")] } },
      }));
    });
    expect(result.current.hasPendingFlush.current).toBe(true);

    act(() => {
      result.current.applyExternalNote(outside("changed outside"));
    });
    expect(result.current.noteDataRef.current[OTHER].content.blocks[0].text).toBe(
      "changed outside",
    );
    expect(getNoteData()[OTHER].content.blocks[0].text).toBe("changed outside");
    // The pending commit for the active note is untouched, and when it fires
    // it carries the outside version, not the stale one.
    expect(result.current.hasPendingFlush.current).toBe(true);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(getNoteData()[OTHER].content.blocks[0].text).toBe("changed outside");
    expect(getNoteData()[NOTE_ID].content.blocks[0].text).toBe("typed");
    expect(result.current.unflushedNotes.current.has(OTHER)).toBe(false);
    vi.useRealTimers();
  });

  it("supersedes pending text for the note itself and drops its undo entries, leaving other notes' history alone", async () => {
    vi.useFakeTimers();
    const { result, getNoteData, activeNoteRef } = setup();
    // An undo entry that belongs to the other note.
    act(() => {
      result.current.commitNoteData((prev) => ({ ...prev, [OTHER]: outside("old") }));
    });
    activeNoteRef.current = OTHER;
    act(() => {
      result.current.commitNoteData((prev) => ({
        ...prev,
        [OTHER]: { ...prev[OTHER], title: "Other, renamed" },
      }));
    });
    await act(async () => {});
    activeNoteRef.current = NOTE_ID;
    // Typing in the active note: pending commit, and an entry of its own.
    act(() => {
      result.current.commitTextChange((prev) => ({
        ...prev,
        [NOTE_ID]: { ...prev[NOTE_ID], content: { blocks: [paragraph("typed")] } },
      }));
    });
    await act(async () => {});
    expect(result.current.canUndo).toBe(true);

    const disk = { ...getNoteData()[NOTE_ID], content: { blocks: [paragraph("from disk")] } };
    act(() => {
      result.current.applyExternalNote(disk);
    });
    // The pending commit is cancelled: it would have put the typed text back.
    expect(result.current.hasPendingFlush.current).toBe(false);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(getNoteData()[NOTE_ID].content.blocks[0].text).toBe("from disk");
    // The replaced note has no history left, and undo touches no other note.
    expect(result.current.canUndo).toBe(false);
    act(() => {
      result.current.undo();
    });
    expect(getNoteData()[NOTE_ID].content.blocks[0].text).toBe("from disk");
    expect(getNoteData()[OTHER].title).toBe("Other, renamed");
    // The other note's own entry is untouched and still its to undo.
    activeNoteRef.current = OTHER;
    act(() => result.current.onActiveNoteChanged());
    expect(result.current.canUndo).toBe(true);
    act(() => {
      result.current.undo();
    });
    expect(getNoteData()[OTHER].title).toBe("Other");
    vi.useRealTimers();
  });
});

// ─── One owner: history is the editor's, and never conjures or moves a note ───
describe("history ownership", () => {
  const OTHER = "note-2";
  const other = {
    id: OTHER,
    title: "Other",
    content: { title: "Other", blocks: [paragraph("o")] },
  };

  it("undo restores the title and blocks but keeps the live folder, so undoing typing after a move never moves the file back", async () => {
    const { result, getNoteData } = setup();
    act(() => {
      result.current.commitNoteData((prev) => ({
        ...prev,
        [NOTE_ID]: {
          ...prev[NOTE_ID],
          content: { ...prev[NOTE_ID].content, blocks: [paragraph("hello typed")] },
        },
      }));
    });
    await act(() => flushMicrotasks());
    // A drag into a folder: a change of record, no entry of its own.
    act(() => {
      result.current.adoptNoteData((prev) => ({
        ...prev,
        [NOTE_ID]: { ...prev[NOTE_ID], folder: "Work" },
      }));
    });
    expect(getNoteData()[NOTE_ID].folder).toBe("Work");

    act(() => result.current.undo());
    expect(getNoteData()[NOTE_ID].content.blocks[0].text).toBe("hello");
    expect(getNoteData()[NOTE_ID].folder).toBe("Work");
    expect(result.current.noteDataRef.current[NOTE_ID].folder).toBe("Work");

    act(() => result.current.redo());
    expect(getNoteData()[NOTE_ID].content.blocks[0].text).toBe("hello typed");
    expect(getNoteData()[NOTE_ID].folder).toBe("Work");
  });

  it("undo after a folder rename keeps the renamed folder without any snapshot rewriting", async () => {
    const { result, getNoteData } = setup();
    act(() => {
      result.current.adoptNoteData((prev) => ({
        ...prev,
        [NOTE_ID]: { ...prev[NOTE_ID], folder: "Old" },
      }));
    });
    act(() => {
      result.current.commitNoteData((prev) => ({
        ...prev,
        [NOTE_ID]: { ...prev[NOTE_ID], title: "Renamed" },
      }));
    });
    await act(() => flushMicrotasks());
    let changed;
    act(() => {
      changed = result.current.remapNoteFolders((f) => (f === "Old" ? "New" : f));
    });
    expect(changed).toBe(true);
    expect(getNoteData()[NOTE_ID].folder).toBe("New");

    act(() => result.current.undo());
    expect(getNoteData()[NOTE_ID].title).not.toBe("Renamed");
    expect(getNoteData()[NOTE_ID].folder).toBe("New");
  });

  it("undo never brings a deleted note back: its entries are discarded, and the open note's own are unaffected", async () => {
    const { result, getNoteData, activeNoteRef } = setup();
    // The other note is made, edited and deleted while it is the open one, as
    // deleteNote does: two entries whose snapshots hold it.
    activeNoteRef.current = OTHER;
    act(() => {
      result.current.commitNoteData((prev) => ({ ...prev, [OTHER]: other }));
    });
    await act(() => flushMicrotasks());
    act(() => {
      result.current.commitNoteData((prev) => ({
        ...prev,
        [OTHER]: { ...prev[OTHER], title: "Other, edited" },
      }));
    });
    await act(() => flushMicrotasks());
    act(() => {
      result.current.commitNoteData((prev) => {
        const next = { ...prev };
        delete next[OTHER];
        return next;
      });
    });
    await act(() => flushMicrotasks());
    // Then an edit to the first note, so its entry is the newest.
    activeNoteRef.current = NOTE_ID;
    act(() => {
      result.current.commitNoteData((prev) => ({
        ...prev,
        [NOTE_ID]: { ...prev[NOTE_ID], title: "First, edited" },
      }));
    });
    await act(() => flushMicrotasks());

    act(() => result.current.undo());
    expect(getNoteData()[NOTE_ID].title).not.toBe("First, edited");
    expect(getNoteData()[OTHER]).toBeUndefined();
    // The remaining entries all belong to the deleted note (before this, the
    // first of them put it back in state and the next flush wrote it to a
    // fresh file). They are unreachable from any note and are dropped, so the
    // open note is simply out of history.
    act(() => result.current.undo());
    expect(getNoteData()[OTHER]).toBeUndefined();
    expect(result.current.noteDataRef.current[OTHER]).toBeUndefined();
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.redo());
    expect(getNoteData()[NOTE_ID].title).toBe("First, edited");
  });

  it("replaceNoteData takes the whole vault: pending text is superseded, and history and the quit net keep only notes that still exist", async () => {
    vi.useFakeTimers();
    const { result, getNoteData } = setup();
    act(() => {
      result.current.commitNoteData((prev) => ({ ...prev, [OTHER]: other }));
    });
    await act(async () => {});
    // Typing in the active note: the commit is pending.
    act(() => {
      result.current.commitTextChange((prev) => ({
        ...prev,
        [NOTE_ID]: { ...prev[NOTE_ID], content: { blocks: [paragraph("typed")] } },
      }));
    });
    await act(async () => {});
    expect(result.current.hasPendingFlush.current).toBe(true);
    expect(result.current.canUndo).toBe(true);
    expect(result.current.unflushedNotes.current.has(NOTE_ID)).toBe(true);

    // A vault switch: a different vault, where only the other note's id exists.
    const disk = { [OTHER]: { ...other, title: "Other, on disk" } };
    act(() => {
      result.current.replaceNoteData(disk);
    });
    expect(getNoteData()).toBe(disk);
    expect(result.current.noteDataRef.current).toBe(disk);
    expect(result.current.hasPendingFlush.current).toBe(false);
    expect(result.current.textOnlyEditForEditor.current).toBe(false);
    expect(result.current.unflushedNotes.current.has(NOTE_ID)).toBe(false);
    // The pending commit does not fire and put the old vault's note back.
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(getNoteData()).toBe(disk);
    // Undo cannot write the old vault's note into this one.
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.undo());
    expect(getNoteData()).toBe(disk);
    vi.useRealTimers();
  });
});

// ─── Undo and redo belong to the note you are looking at ──────────────
//
// The stacks have always been note-tagged, but `undo` took the newest entry
// of any note: an edit in A, a switch to B and Cmd+Z restored A behind the
// user's back, and `canUndo` described the app rather than the open note.
// With the buttons on screen that becomes a visible way to change a note you
// are not looking at (review 2026-09-12).
describe("history belongs to the open note", () => {
  const A = "note-a";
  const B = "note-b";

  const withText = (id, text) => (prev) => ({
    ...prev,
    [id]: {
      ...prev[id],
      content: {
        ...prev[id].content,
        blocks: [{ ...prev[id].content.blocks[0], text }],
      },
    },
  });
  const textOf = (nd, id) => nd[id].content.blocks[0].text;

  function setupPair() {
    let noteData = {
      [A]: { id: A, title: "A", content: { title: "A", blocks: [paragraph("a0")] } },
      [B]: { id: B, title: "B", content: { title: "B", blocks: [paragraph("b0")] } },
    };
    const syncGeneration = { current: 0 };
    const activeNoteRef = { current: A };

    const { result } = renderHook(() => {
      const [nd, setNd] = useState(noteData);
      noteData = nd;
      const set = (updaterOrValue) => {
        noteData = typeof updaterOrValue === "function" ? updaterOrValue(noteData) : updaterOrValue;
        setNd(noteData);
      };
      return useHistory(nd, set, syncGeneration, activeNoteRef);
    });

    // What BoojyNotes does when the active note changes: the ref first (it is
    // assigned during render), then the notification from an effect.
    const open = (id) => {
      activeNoteRef.current = id;
      act(() => result.current.onActiveNoteChanged());
    };
    const edit = async (id, text) => {
      act(() => result.current.commitNoteData(withText(id, text)));
      await act(() => flushMicrotasks());
    };

    return { result, getNoteData: () => noteData, activeNoteRef, open, edit };
  }

  it("does not undo another note's edit, and gives the edit back on return", async () => {
    const { result, getNoteData, open, edit } = setupPair();
    await edit(A, "a1");

    open(B);
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.undo());
    expect(textOf(getNoteData(), A)).toBe("a1");
    expect(textOf(getNoteData(), B)).toBe("b0");

    open(A);
    expect(result.current.canUndo).toBe(true);
    act(() => result.current.undo());
    expect(textOf(getNoteData(), A)).toBe("a0");
  });

  it("undoes two notes independently, newest entry of that note first", async () => {
    const { result, getNoteData, open, edit } = setupPair();
    await edit(A, "a1");
    open(B);
    await edit(B, "b1");
    await edit(B, "b2");

    act(() => result.current.undo());
    expect(textOf(getNoteData(), B)).toBe("b1");
    expect(textOf(getNoteData(), A)).toBe("a1");

    open(A);
    act(() => result.current.undo());
    expect(textOf(getNoteData(), A)).toBe("a0");
    expect(textOf(getNoteData(), B)).toBe("b1");
    expect(result.current.canUndo).toBe(false);
  });

  it("keeps a note's redo while another note is edited, and clears it on its own next edit", async () => {
    const { result, getNoteData, open, edit } = setupPair();
    await edit(A, "a1");
    act(() => result.current.undo());
    expect(result.current.canRedo).toBe(true);

    // An edit in B must not consume A's redo lineage.
    open(B);
    await edit(B, "b1");
    expect(result.current.canRedo).toBe(false);

    open(A);
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.redo());
    expect(textOf(getNoteData(), A)).toBe("a1");

    // A's own next edit does clear it.
    act(() => result.current.undo());
    expect(result.current.canRedo).toBe(true);
    await edit(A, "a2");
    expect(result.current.canRedo).toBe(false);
    open(B);
    expect(result.current.canUndo).toBe(true);
  });

  it("starts a second note's typing group at once, inside the first note's debounce", async () => {
    const { result, getNoteData, activeNoteRef } = setupPair();

    act(() => result.current.commitTextChange(withText(A, "a typed")));
    await act(() => flushMicrotasks());
    // The switch lands inside the 500ms group window; the ref moves first.
    activeNoteRef.current = B;
    act(() => result.current.commitTextChange(withText(B, "b typed")));
    await act(() => flushMicrotasks());
    act(() => vi.advanceTimersByTime(400));

    expect(textOf(getNoteData(), B)).toBe("b typed");
    act(() => result.current.undo());
    expect(textOf(getNoteData(), B)).toBe("b0");
    expect(textOf(getNoteData(), A)).toBe("a typed");

    activeNoteRef.current = A;
    act(() => result.current.onActiveNoteChanged());
    expect(result.current.canUndo).toBe(true);
    act(() => result.current.undo());
    expect(textOf(getNoteData(), A)).toBe("a0");
  });

  it("closes the typing group when the note is left, so the next burst is its own entry", async () => {
    const { result, getNoteData, open } = setupPair();

    act(() => result.current.commitTextChange(withText(A, "a1")));
    await act(() => flushMicrotasks());
    act(() => result.current.commitTextChange(withText(A, "a12")));
    await act(() => flushMicrotasks());

    // Away and back well inside the 500ms burst window.
    open(B);
    open(A);
    act(() => result.current.commitTextChange(withText(A, "a123")));
    await act(() => flushMicrotasks());
    act(() => vi.advanceTimersByTime(400));

    act(() => result.current.undo());
    expect(textOf(getNoteData(), A)).toBe("a12");
    act(() => result.current.undo());
    expect(textOf(getNoteData(), A)).toBe("a0");
  });

  it("disables both with no active note, and undo does nothing", async () => {
    const { result, getNoteData, open, edit } = setupPair();
    await edit(A, "a1");

    open(null);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
    act(() => result.current.undo());
    act(() => result.current.redo());
    expect(textOf(getNoteData(), A)).toBe("a1");
  });

  it("holds the restored text against the text commit the click interrupted", async () => {
    const { result, getNoteData, open } = setupPair();

    act(() => result.current.commitTextChange(withText(A, "a typed")));
    await act(() => flushMicrotasks());
    act(() => vi.advanceTimersByTime(600));
    act(() => result.current.commitTextChange(withText(A, "a typed more")));
    await act(() => flushMicrotasks());
    expect(result.current.hasPendingFlush.current).toBe(true);

    // The button is pressed while that commit is still pending.
    act(() => result.current.undo());
    expect(textOf(getNoteData(), A)).toBe("a typed");
    act(() => vi.advanceTimersByTime(600));
    expect(textOf(getNoteData(), A)).toBe("a typed");
    expect(result.current.noteDataRef.current[A].content.blocks[0].text).toBe("a typed");

    open(B);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });
});

describe("what an entry did beside the text", () => {
  it("goes with the entry from one stack to the other, and only with it", async () => {
    const { result, getNoteData } = setup([paragraph("hello")]);
    const made = { link: "[[A]]" };
    act(() => result.current.commitNoteData(edit));
    await act(flushMicrotasks);
    act(() => result.current.commitNoteData(edit, { beside: made }));
    await act(flushMicrotasks);
    let answers;
    act(() => {
      answers = [result.current.undo(), result.current.nextRedoBeside(), result.current.undo()];
    });
    expect(answers).toEqual([made, made, undefined]);
    const again = { link: "[[B]]" };
    act(() => {
      answers = [
        result.current.redo(),
        result.current.redo({
          beside: again,
          rewrite: (n) => ({
            ...n,
            content: {
              ...n.content,
              blocks: n.content.blocks.map((b) => ({ ...b, text: "rewritten" })),
            },
          }),
        }),
        result.current.undo(),
      ];
    });
    expect(answers).toEqual([undefined, made, again]);
    act(() => void result.current.redo());
    expect(getNoteData()[NOTE_ID].content.blocks[0].text).toBe("rewritten");
  });
});

describe("useHistory: a draft under the app's own name", () => {
  const draft = {
    id: NOTE_ID,
    title: "New note",
    autoName: "New note",
    folder: null,
    _draft: true,
    content: { title: "New note", blocks: [paragraph("")] },
  };
  const change = (over) => (prev) => ({ ...prev, [NOTE_ID]: { ...prev[NOTE_ID], ...over } });

  it("has nothing to save until something is typed", () => {
    const { result } = setup();
    act(() => result.current.replaceNoteData({ [NOTE_ID]: draft }));
    act(() => result.current.commitTextChange(change({})));
    expect(result.current.noteDataRef.current[NOTE_ID]._draft).toBe(true);
    act(() => result.current.commitTextChange(change({ autoName: undefined })));
    expect(result.current.noteDataRef.current[NOTE_ID]._draft).toBeUndefined();
  });

  it("keeps the name when the body is what is typed", () => {
    const { result } = setup();
    act(() => result.current.replaceNoteData({ [NOTE_ID]: draft }));
    act(() =>
      result.current.commitTextChange(
        change({ content: { title: "New note", blocks: [paragraph("Hello")] } }),
      ),
    );
    const now = result.current.noteDataRef.current[NOTE_ID];
    expect(now._draft).toBeUndefined();
    expect(now.autoName).toBe("New note");
  });
});
