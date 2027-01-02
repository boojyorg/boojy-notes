/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

let api: Record<string, unknown> = {};
vi.mock("../../src/services/apiProvider", () => ({ getAPI: () => api }));

import { usePhoneStorage } from "../../src/phone/usePhoneStorage";

afterEach(() => {
  cleanup();
  api = {};
});

describe("where the phone keeps its notes, for Settings", () => {
  const hook = (over: Record<string, unknown>, settleForRestart = vi.fn(async () => true)) => {
    api = over;
    const showToast = vi.fn();
    const { result } = renderHook(() => usePhoneStorage({ showToast, settleForRestart }));
    return { result, showToast, settleForRestart };
  };

  // It rode on sync's state once: with none, a folder read as "inside the app".
  it("names the folder whether or not anything syncs, and offers no move from one", () => {
    const { result } = hook({ notesFolder: "Documents/Boojy Notes" });
    expect(result.current.notesFolder).toBe("Documents/Boojy Notes");
    expect(result.current.moveToFolder).toBeUndefined();
  });

  it("is inside the app with no folder", () => {
    expect(hook({ moveToFolder: vi.fn() }).result.current.notesFolder).toBeNull();
  });

  it("hands over the editor's flush, to run once a folder is taken", async () => {
    const move = vi.fn(async (saved: () => Promise<unknown>) => {
      await saved();
      return "moving";
    });
    const { result, showToast, settleForRestart } = hook({ moveToFolder: move });
    await act(async () => result.current.moveToFolder?.());
    expect(settleForRestart).toHaveBeenCalledOnce();
    expect(showToast).not.toHaveBeenCalled();
  });

  describe("the storage locations", () => {
    const ROWS = [
      { id: "main", name: "Phone", named: false, open: true, dropbox: null, phone: null },
      { id: "work", name: "Work", named: true, open: false, dropbox: "Team", phone: null },
    ];
    const withLocations = (over: Record<string, unknown> = {}) => {
      const locations = {
        list: vi.fn(async () => ROWS),
        open: vi.fn(async (_id: string, saved: () => Promise<unknown>) => {
          await saved();
        }),
        add: vi.fn(async () => ({ added: "new" })),
        ...over,
      };
      return { locations, ...hook({ locations }) };
    };

    it("are listed once, and none where the app has none (a browser)", async () => {
      expect(hook({}).result.current.locations).toEqual([]);
      const { result } = withLocations();
      await act(async () => {});
      expect(result.current.locations).toEqual(ROWS);
    });

    // Read after the first frame, Home's heading said "Phone" and Settings had no list for a moment.
    it("starts with the list the app's start read", () => {
      const { result } = withLocations({ listed: ROWS });
      expect(result.current.locations).toEqual(ROWS);
    });

    it("writes the editor's waiting edits before another is opened", async () => {
      const { result, locations, settleForRestart } = withLocations();
      await act(async () => {
        expect(await result.current.openLocation("work")).toBe(true);
      });
      expect(locations.open).toHaveBeenCalledWith("work", expect.any(Function), undefined);
      expect(settleForRestart).toHaveBeenCalledOnce();
    });

    // Settings' press fades out first: started again mid-press, the row stood grey until the new page.
    it("hands on what the restart itself is to wait for", async () => {
      const faded = Promise.resolve();
      const { result, locations } = withLocations();
      await act(async () => {
        await result.current.openLocation("work", faded);
      });
      expect(locations.open).toHaveBeenCalledWith("work", expect.any(Function), faded);
    });

    // Opening it is Settings' next step, not this one's: nothing starts again here.
    it("adds a folder as one and answers with its id, reads the list again, and says why a folder was not taken", async () => {
      for (const [answer, said] of [
        [{ added: "new" }, null],
        ["cancelled", null],
        [
          { inUse: "inside", location: "Phone", folder: "Documents/Notes" },
          /inside Documents\/Notes.*“Phone”/,
        ],
        ["refused", /on this phone/],
      ] as const) {
        const { result, locations, showToast, settleForRestart } = withLocations({
          add: vi.fn(async () => answer),
        });
        await act(async () => {});
        await act(async () => {
          const id = await result.current.addLocation();
          expect(id).toBe(typeof answer === "object" && "added" in answer ? "new" : null);
        });
        expect(locations.list).toHaveBeenCalledTimes(2);
        expect(settleForRestart).not.toHaveBeenCalled();
        if (said) expect(showToast.mock.calls[0][0]).toMatch(said);
        else expect(showToast).not.toHaveBeenCalled();
        cleanup();
      }
    });

    // Neither starts the app again: the list is read afresh, so Home and Settings follow.
    it("renames or removes one, then reads the list again", async () => {
      const rename = vi.fn(async () => {});
      const remove = vi.fn(async () => {
        throw new Error("The open storage location can't be removed");
      });
      const { result, locations, showToast } = withLocations({ rename, remove });
      await act(async () => {});
      expect(locations.list).toHaveBeenCalledTimes(1);
      await act(async () => {
        expect(await result.current.renameLocation("work", "Journal")).toBe(true);
      });
      expect(rename).toHaveBeenCalledWith("work", "Journal");
      expect(locations.list).toHaveBeenCalledTimes(2);
      await act(async () => {
        expect(await result.current.removeLocation("main")).toBe(false);
      });
      expect(showToast).toHaveBeenCalledWith(
        "Couldn't remove it: The open storage location can't be removed",
        "warning",
        { key: "storage-location" },
      );
      expect(locations.list).toHaveBeenCalledTimes(3);
    });

    it("says why when it can't, and stays where it is", async () => {
      const { result, showToast } = withLocations({
        open: vi.fn(async () => {
          throw new Error("A note is still being saved. Try again in a moment.");
        }),
      });
      await act(async () => {
        expect(await result.current.openLocation("work")).toBe(false);
      });
      expect(showToast).toHaveBeenCalledWith(
        "Couldn't switch: A note is still being saved. Try again in a moment.",
        "warning",
        { key: "storage-location" },
      );
    });
  });

  it("says why a folder was not taken, and nothing when the picker was left", async () => {
    for (const [answer, said] of [
      ["not-empty", /Choose an empty folder/],
      ["refused", /on this phone/],
      [
        { inUse: "inside", location: "Phone", folder: "Documents/Notes" },
        /inside Documents\/Notes.*“Phone”/,
      ],
      ["cancelled", null],
    ] as const) {
      const { result, showToast, settleForRestart } = hook({
        moveToFolder: vi.fn(async () => answer),
      });
      await act(async () => result.current.moveToFolder?.());
      if (said)
        expect(showToast).toHaveBeenCalledWith(
          expect.stringMatching(said),
          "notice",
          expect.anything(),
        );
      else expect(showToast).not.toHaveBeenCalled();
      expect(settleForRestart).not.toHaveBeenCalled();
      cleanup();
    }
  });

  // Each starts the app again, which would drop typing that is nowhere else.
  it("neither moves nor switches while the latest edits are neither saved nor kept", async () => {
    const restarted = vi.fn();
    const begin = async (saved: () => Promise<unknown>) => {
      await saved();
      restarted();
    };
    const unsaved = vi.fn(async () => false);
    const { result, showToast } = hook(
      {
        moveToFolder: begin,
        locations: { list: async () => [], open: (_: string, saved: never) => begin(saved) },
      },
      unsaved,
    );
    await act(async () => result.current.moveToFolder?.());
    await act(async () => {
      expect(await result.current.openLocation("work")).toBe(false);
    });
    expect(restarted).not.toHaveBeenCalled();
    expect(showToast.mock.calls.map(([said]) => said)).toEqual([
      expect.stringMatching(/Couldn't move your notes: your latest edits couldn't be saved/),
      expect.stringMatching(/Couldn't switch: your latest edits couldn't be saved/),
    ]);
  });

  it("settles the typing before a lost folder starts the app again, and says when it can't", async () => {
    let lost: () => Promise<boolean> = async () => true;
    const settle = vi.fn(async () => true);
    const { showToast } = hook({ onFolderLost: (cb: typeof lost) => (lost = cb) }, settle);
    expect(await lost()).toBe(true);
    expect(showToast).not.toHaveBeenCalled();
    settle.mockResolvedValue(false);
    expect(await lost()).toBe(false);
    expect(showToast.mock.calls[0]).toEqual([
      expect.stringMatching(/still on screen/),
      "error",
      expect.anything(),
    ]);
  });

  it("says where the last start's unsaved typing went", () => {
    const said = (done: { back?: string[]; copies?: string[]; left?: number } | null) => {
      const { showToast } = hook({
        takePutBack: () => done && { back: [], copies: [], left: 0, ...done },
      });
      cleanup();
      return showToast.mock.calls.map(([words, kind]) => [kind, words]);
    };
    expect(said(null)).toEqual([]);
    expect(said({})).toEqual([]);
    expect(said({ back: ["Shopping"] })).toEqual([
      ["notice", "Your unsaved edits were put back in “Shopping”."],
    ]);
    expect(said({ back: ["A", "B"], copies: ["C (Phone version)"] })).toEqual([
      [
        "notice",
        "Your unsaved edits were put back in 2 notes. A note had changed, so your unsaved edits are in “C (Phone version)”.",
      ],
    ]);
    expect(said({ copies: ["C", "D"], left: 1 })[0]).toEqual([
      "warning",
      expect.stringMatching(/2 notes had changed.*named “other version”.*couldn't be put back/),
    ]);
  });

  it("says a move that could not start", async () => {
    const { result, showToast } = hook({
      moveToFolder: vi.fn(async () => {
        throw new Error("A note is still being saved. Try again in a moment.");
      }),
    });
    await act(async () => result.current.moveToFolder?.());
    expect(showToast).toHaveBeenCalledWith(
      expect.stringMatching(/Couldn't move your notes: A note is still being saved/),
      "warning",
      expect.anything(),
    );
  });
});
