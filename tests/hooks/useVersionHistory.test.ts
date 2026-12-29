/** @vitest-environment jsdom */
/**
 * What Version History does: opening flushes and loads; choosing shows a
 * version; a restore keeps the note first and Undo puts it back; a delete has
 * Undo; the switch asks what to keep; another note is Now again.
 */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  history: {
    list: vi.fn(),
    read: vi.fn(),
    mark: vi.fn(),
    name: vi.fn(),
    remove: vi.fn(),
    undelete: vi.fn(),
    setOff: vi.fn(),
    clock24h: vi.fn(),
  },
}));
vi.mock("../../src/services/apiProvider", () => ({ getAPI: () => api }));

import { useVersionHistory, versionLabel } from "../../src/hooks/useVersionHistory";

const versions = [
  { id: "v2", at: 2, kind: "point", hash: "b", name: "Submitted" },
  { id: "v1", at: 1, kind: "auto", hash: "a" },
];

function setup(overrides = {}) {
  const noteDataRef = {
    current: { n1: { title: "Essay", content: { blocks: [{ id: "b", type: "p", text: "Now" }] } } },
  } as never;
  const deps = {
    activeNote: "n1" as string | null,
    noteDataRef,
    activeNoteRef: { current: "n1" as string | null },
    saveNote: vi.fn().mockResolvedValue(true),
    commitNoteData: vi.fn(),
    syncGeneration: { current: 0 },
    pauseSourceView: vi.fn(),
    showToast: vi.fn().mockReturnValue(1),
    requestConfirm: vi.fn(),
    ...overrides,
  };
  const hook = renderHook((props) => useVersionHistory(props), { initialProps: deps });
  return { ...hook, deps };
}

beforeEach(() => {
  for (const fn of Object.values(api.history)) fn.mockReset();
  api.history.list.mockResolvedValue({ versions, off: false });
  api.history.read.mockResolvedValue("Then\n");
  api.history.mark.mockResolvedValue({ ok: true });
  api.history.clock24h.mockResolvedValue(true);
});
afterEach(cleanup);

describe("useVersionHistory", () => {
  it("names a version by its name, else by what made it", () => {
    expect(versionLabel({ kind: "point" })).toBe("Save point");
    expect(versionLabel({ kind: "auto" })).toBe("Autosave");
    expect(versionLabel({ kind: "auto", reason: "Before restore" })).toBe("Before restore");
    expect(versionLabel({ kind: "auto", name: "Mine" })).toBe("Mine");
  });

  it("opens after writing pending edits, with the note's versions and the Mac's clock", async () => {
    const { result, deps } = setup();
    await act(() => result.current.open());
    expect(deps.saveNote).toHaveBeenCalledWith("n1");
    expect(result.current.state).toMatchObject({ noteId: "n1", listOpen: true, versions });
    expect(result.current.hour12).toBe(false);
  });

  it("shows a chosen version, and hides the Markdown view while it looks back", async () => {
    const { result, deps } = setup();
    await act(() => result.current.open());
    expect(deps.pauseSourceView).toHaveBeenCalledWith("n1");
    await act(() => result.current.select("v1"));
    expect(result.current.state.past?.id).toBe("v1");
    act(() => result.current.close());
    expect(deps.pauseSourceView).toHaveBeenLastCalledWith(null);
    expect(result.current.state.noteId).toBeNull();
  });

  it("restores after keeping the note, and Undo puts the note back", async () => {
    const { result, deps } = setup();
    await act(() => result.current.open());
    await act(() => result.current.restore("v1"));
    expect(api.history.mark).toHaveBeenCalledWith("n1", "Before restore");
    expect(deps.commitNoteData).toHaveBeenCalledTimes(1);
    const [message, , options] = deps.showToast.mock.calls[0];
    expect(message).toBe("Restored Autosave");
    options.action.run();
    expect(deps.commitNoteData).toHaveBeenCalledTimes(2);
    const undo = deps.commitNoteData.mock.calls[1][0];
    const back = undo((deps.noteDataRef as { current: Record<string, unknown> }).current);
    expect(back.n1.content.blocks[0].text).toBe("Now");
  });

  it("doesn't open over edits its list would leave out", async () => {
    const { result, deps } = setup({ saveNote: vi.fn().mockResolvedValue(false) });
    await act(() => result.current.open());
    expect(result.current.state.listOpen).toBe(false);
    expect(api.history.list).not.toHaveBeenCalled();
    expect(deps.pauseSourceView).not.toHaveBeenCalled();
    expect(deps.showToast.mock.calls[0][0]).toMatch(/Version History not opened/);
  });

  // The list once opened over whichever note was on screen by then, and a restore went to the first.
  it("doesn't open over another note opened while its versions were read", async () => {
    const { result, deps, rerender } = setup();
    let answer = (_: unknown) => {};
    api.history.list.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    let opening: Promise<void> = Promise.resolve();
    act(() => {
      opening = result.current.open();
    });
    deps.activeNoteRef.current = "n2";
    rerender({ ...deps, activeNote: "n2" });
    await act(async () => {
      answer({ versions, off: false });
      await opening;
    });
    expect(result.current.state.noteId).toBeNull();
  });

  describe("a restore that can't keep the note first", () => {
    const refused = async (arrange: (deps: ReturnType<typeof setup>["deps"]) => void) => {
      const { result, deps } = setup();
      await act(() => result.current.open());
      arrange(deps);
      await act(() => result.current.restore("v1"));
      expect(deps.commitNoteData).not.toHaveBeenCalled();
      return deps.showToast.mock.calls.map(([said]: [string]) => said);
    };

    it("changes nothing when the note's save fails", async () => {
      expect(await refused((deps) => deps.saveNote.mockResolvedValue(false))).toEqual([
        expect.stringMatching(/^Not restored: your latest edits/),
      ]);
      expect(api.history.mark).not.toHaveBeenCalled();
    });

    it("changes nothing when the safety save fails, is unknown or throws", async () => {
      for (const reason of ["failed", "unknown"]) {
        const said = await refused(() => api.history.mark.mockResolvedValue({ ok: false, reason }));
        expect(said).toEqual([expect.stringMatching(/^Not restored: a copy/)]);
      }
      const said = await refused(() => api.history.mark.mockRejectedValue(new Error("gone")));
      expect(said).toEqual([expect.stringMatching(/^Not restored: a copy/)]);
    });

    it("changes nothing when the version can't be read", async () => {
      expect(await refused(() => api.history.read.mockResolvedValue(null))).toEqual([
        expect.stringMatching(/^Not restored: that version/),
      ]);
    });

    it("drops it silently when another note opened meanwhile", async () => {
      const said = await refused((deps) =>
        api.history.mark.mockImplementation(async () => {
          deps.activeNoteRef.current = "n2";
          return { ok: true };
        }),
      );
      expect(said).toEqual([]);
    });

    it("gives up when the note keeps changing under the safety save", async () => {
      const said = await refused((deps) =>
        api.history.mark.mockImplementation(async () => {
          (deps.noteDataRef as { current: unknown }).current = {
            n1: { title: "Essay", content: { blocks: [] } },
          };
          return { ok: true };
        }),
      );
      expect(said).toEqual([expect.stringMatching(/kept changing/)]);
    });
  });

  it("keeps an edit that landed under the first safety save before it restores", async () => {
    const { result, deps } = setup();
    await act(() => result.current.open());
    api.history.mark.mockImplementationOnce(async () => {
      (deps.noteDataRef as { current: unknown }).current = {
        n1: { title: "Essay", content: { blocks: [{ id: "b", type: "p", text: "Later" }] } },
      };
      return { ok: true };
    });
    await act(() => result.current.restore("v1"));
    expect(deps.saveNote).toHaveBeenCalledTimes(3);
    expect(api.history.mark).toHaveBeenCalledTimes(2);
    expect(deps.commitNoteData).toHaveBeenCalledOnce();
  });

  it("restores with history off for the note, Undo being the way back", async () => {
    const { result, deps } = setup();
    await act(() => result.current.open());
    api.history.mark.mockResolvedValue({ ok: false, reason: "off" });
    await act(() => result.current.restore("v1"));
    expect(deps.commitNoteData).toHaveBeenCalledOnce();
  });

  it("deletes a version with Undo, and names one", async () => {
    const { result, deps } = setup();
    await act(() => result.current.open());
    await act(() => result.current.remove("v2"));
    expect(api.history.remove).toHaveBeenCalledWith("n1", "v2");
    const [message, , options] = deps.showToast.mock.calls[0];
    expect(message).toBe("Submitted deleted");
    await act(() => options.action.run());
    expect(api.history.undelete).toHaveBeenCalledWith("n1", versions[0]);
    await act(() => result.current.rename("v1", "Draft"));
    expect(api.history.name).toHaveBeenCalledWith("n1", "v1", "Draft");
  });

  it("asks before turning history off: Keep Them keeps, Delete Them deletes, cancel does nothing", async () => {
    const { result, deps } = setup();
    await act(() => result.current.open());
    deps.requestConfirm.mockResolvedValueOnce("alt");
    await act(() => result.current.setOff(true));
    expect(api.history.setOff).toHaveBeenLastCalledWith("n1", true, true);
    deps.requestConfirm.mockResolvedValueOnce(true);
    await act(() => result.current.setOff(true));
    expect(api.history.setOff).toHaveBeenLastCalledWith("n1", true, false);
    deps.requestConfirm.mockResolvedValueOnce(false);
    api.history.setOff.mockClear();
    await act(() => result.current.setOff(true));
    expect(api.history.setOff).not.toHaveBeenCalled();
    await act(() => result.current.setOff(false));
    expect(api.history.setOff).toHaveBeenCalledWith("n1", false);
  });

  it("is Now again when another note opens, and the question hides the list", async () => {
    const { result, rerender, deps } = setup();
    await act(() => result.current.open());
    act(() => result.current.setAsk(true));
    expect(result.current.state).toMatchObject({ ask: true, listOpen: false });
    rerender({ ...deps, activeNote: "n2" });
    expect(result.current.state.noteId).toBeNull();
  });
});
