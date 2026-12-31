/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DropboxHttpError } from "../../src/sync/dropboxClient";
import { SyncProblemError, type SyncStatus } from "../../src/sync/syncStatus";

let api: Record<string, unknown> = {};
vi.mock("../../src/services/apiProvider", () => ({ getAPI: () => api }));

import { startWithConnect } from "../../src/phone/startConnect";
import type { ConnectQuestions } from "../../src/sync/syncFolder";
import { SYNCING_SHOWS_AFTER_MS, useSyncStatus } from "../../src/hooks/useSyncStatus";
import { versionOf } from "../../src/utils/conflictCopy";

vi.mock("../../src/utils/platform", async (original) => ({
  ...(await original<typeof import("../../src/utils/platform")>()),
  isPhone: true,
}));

const status = (state: SyncStatus["state"], problems: SyncStatus["problems"] = []): SyncStatus => ({
  state,
  folder: state === "off" ? null : "Personal",
  account: null,
  lastSynced: 1000,
  problems,
  progress: null,
  trying: false,
  unreachable: false,
  kept: [],
});

/** The phone's sync, whose state the test sets. */
function fakeSync(first: SyncStatus) {
  let current = first;
  const listeners = new Set<(s: SyncStatus) => void>();
  const sync = {
    status: () => current,
    subscribe: (listener: (s: SyncStatus) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    syncNow: vi.fn(),
    answerHeld: vi.fn(),
    signInAgain: vi.fn(async () => {}),
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
  };
  const set = (next: SyncStatus) =>
    act(() => {
      current = next;
      for (const listener of listeners) listener(next);
    });
  return { sync, set };
}

vi.mock("../../src/phone/FirstConnect", () => ({ default: () => null }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  api = {};
});

describe("sync's state on Home", () => {
  it("is nothing where nothing syncs", () => {
    const { result } = renderHook(() => useSyncStatus({ showToast: vi.fn() }));
    expect(result.current).toBeNull();
  });

  it("shows syncing at once before the first pass settles", () => {
    api = { sync: fakeSync(status("syncing")).sync };
    const { result } = renderHook(() => useSyncStatus({ showToast: vi.fn() }));
    expect(result.current?.status.state).toBe("syncing");
  });

  it("never shows a quick pass as syncing", () => {
    const { sync, set } = fakeSync(status("synced"));
    api = { sync };
    const { result } = renderHook(() => useSyncStatus({ showToast: vi.fn() }));
    set(status("syncing"));
    act(() => vi.advanceTimersByTime(SYNCING_SHOWS_AFTER_MS - 100));
    expect(result.current?.status.state).toBe("synced");
    set(status("synced"));
    act(() => vi.advanceTimersByTime(SYNCING_SHOWS_AFTER_MS));
    expect(result.current?.status.state).toBe("synced");
  });

  // Offline, the first pass can fail between the first frame and the subscription.
  it("takes a change made before it was listening", () => {
    const { sync } = fakeSync(status("syncing"));
    const subscribe = sync.subscribe;
    sync.subscribe = (listener) => {
      sync.status = () => ({ ...status("offline"), account: "alex@example.com" });
      return subscribe(listener);
    };
    api = { sync };
    const { result } = renderHook(() => useSyncStatus({ showToast: vi.fn() }));
    expect(result.current?.status).toMatchObject({
      state: "offline",
      account: "alex@example.com",
    });
  });

  // Each file's progress is a new status: a timer restarted by each never ran out.
  it("shows a long pass as syncing while its progress keeps arriving", () => {
    const { sync, set } = fakeSync(status("synced"));
    api = { sync };
    const { result } = renderHook(() => useSyncStatus({ showToast: vi.fn() }));
    for (let done = 0; done < 4; done++) {
      set({ ...status("syncing"), progress: { done, total: 20 } });
      act(() => vi.advanceTimersByTime(SYNCING_SHOWS_AFTER_MS / 2));
    }
    expect(result.current?.status.state).toBe("syncing");
    expect(result.current?.status.progress).toEqual({ done: 3, total: 20 });
  });

  it("shows a slow pass as syncing", () => {
    const { sync, set } = fakeSync(status("synced"));
    api = { sync };
    const { result } = renderHook(() => useSyncStatus({ showToast: vi.fn() }));
    set(status("syncing"));
    act(() => vi.advanceTimersByTime(SYNCING_SHOWS_AFTER_MS));
    expect(result.current?.status.state).toBe("syncing");
  });

  it("tells of a new problem once, with what to do, and of its end", () => {
    const { sync, set } = fakeSync(status("synced"));
    api = { sync };
    const showToast = vi.fn();
    renderHook(() => useSyncStatus({ showToast }));
    set(status("offline"));
    expect(showToast).not.toHaveBeenCalled();

    const signedOut = status("problem", [{ kind: "signed-out" }]);
    set(signedOut);
    expect(showToast).toHaveBeenCalledTimes(1);
    const [text, kind, options] = showToast.mock.calls[0];
    expect(text).toMatch(/signed out of Dropbox/);
    expect(kind).toBe("warning");
    expect(options).toMatchObject({ key: "sync", action: { label: "Sign in again" } });
    options.action.run();
    expect(sync.signInAgain).toHaveBeenCalled();

    set({ ...signedOut, lastSynced: 2000 }); // the same problem, seen by another pass
    expect(showToast).toHaveBeenCalledTimes(1);

    set(status("synced"));
    expect(showToast).toHaveBeenCalledTimes(2);
    expect(showToast.mock.calls[1]).toEqual(["Synced again", "done", { key: "sync" }]);
  });

  // A pass may clear a file and still ask for another: nothing is known to be synced yet.
  it("says synced again only once it is", () => {
    const { sync, set } = fakeSync(status("synced"));
    api = { sync };
    const showToast = vi.fn();
    renderHook(() => useSyncStatus({ showToast }));
    set(status("problem", [{ kind: "refused", path: "a?.md" }]));
    set(status("syncing"));
    set(status("offline"));
    expect(showToast).toHaveBeenCalledTimes(1);
    set(status("synced"));
    expect(showToast).toHaveBeenLastCalledWith("Synced again", "done", { key: "sync" });
    expect(showToast).toHaveBeenCalledTimes(2);
  });

  it("names a held-back file and offers no button that can't help", () => {
    const { sync, set } = fakeSync(status("synced"));
    api = { sync };
    const showToast = vi.fn();
    renderHook(() => useSyncStatus({ showToast }));
    set(status("problem", [{ kind: "too-large", path: "Trip.mov" }]));
    const [text, , options] = showToast.mock.calls[0];
    expect(text).toContain("“Trip.mov” is over 150 MB");
    expect(options.action).toBeUndefined();
  });

  const QUESTION = { kind: "all-deleted", count: 88, notes: 88, set: "s" } as const;

  it("offers the way to Settings where the answer is given there", () => {
    const { sync, set } = fakeSync(status("synced"));
    api = { sync };
    const showToast = vi.fn();
    const openSettings = vi.fn();
    renderHook(() => useSyncStatus({ showToast, openSettings }));
    set(status("problem", [QUESTION]));
    const [text, , { action }] = showToast.mock.calls[0];
    expect(text).toMatch(/··· menu in Settings/);
    expect(action.label).toBe("Open Settings");
    action.run();
    expect(openSettings).toHaveBeenCalledOnce();
  });

  // "Put back in Dropbox" left its warning up until the last file was sent.
  it("answers a press at once: the warning gives way, and the wait is shown", () => {
    const { sync, set } = fakeSync(status("problem", [QUESTION]));
    api = { sync };
    const showToast = vi.fn();
    const { result } = renderHook(() => useSyncStatus({ showToast }));
    act(() => result.current?.answerHeld({ allDeleted: "keep" }));
    expect(showToast).toHaveBeenLastCalledWith("Putting them back in Dropbox…", "done", {
      key: "sync",
      icon: "info",
    });
    set({ ...status("syncing"), trying: true });
    expect(result.current?.status.state).toBe("syncing");
    set({ ...status("syncing"), progress: { done: 1, total: 88 } });
    expect(result.current?.status.progress).toEqual({ done: 1, total: 88 });
    expect(showToast).toHaveBeenCalledTimes(2);
    set(status("synced"));
    expect(showToast).toHaveBeenLastCalledWith("Synced again", "done", { key: "sync" });
  });

  it("asks again when the answer didn't get through, saying Dropbox can't be reached", () => {
    const { sync, set } = fakeSync(status("problem", [QUESTION]));
    api = { sync };
    const showToast = vi.fn();
    const { result } = renderHook(() => useSyncStatus({ showToast }));
    act(() => result.current?.answerHeld({ allDeleted: "keep" }));
    set({ ...status("syncing"), trying: true });
    set({ ...status("problem", [QUESTION]), unreachable: true });
    expect(showToast).toHaveBeenCalledTimes(3);
    expect(showToast.mock.calls[2][0]).toMatch(
      /^Can't reach Dropbox at the moment\. Dropbox no longer has 88 notes/,
    );
  });

  // The button that asked took the warning away: a retry that failed left nothing.
  it("says a problem again when a retry asked for meets it, and only then", () => {
    const FULL = status("problem", [{ kind: "dropbox-full" }]);
    const { sync, set } = fakeSync(FULL);
    api = { sync };
    const showToast = vi.fn();
    renderHook(() => useSyncStatus({ showToast }));
    act(() => showToast.mock.calls[0][2].action.run());
    expect(sync.syncNow).toHaveBeenCalledOnce();
    set({ ...FULL, trying: true });
    expect(showToast).toHaveBeenCalledTimes(1);
    set({ ...FULL });
    expect(showToast).toHaveBeenCalledTimes(2);
    set({ ...FULL }); // the next retry is the app's own
    expect(showToast).toHaveBeenCalledTimes(2);
  });

  it("shows a try asked for by hand at once, and a mere wait only once it lasts", () => {
    const { sync, set } = fakeSync(status("synced"));
    api = { sync };
    const { result } = renderHook(() => useSyncStatus({ showToast: vi.fn() }));
    const shown = () => result.current?.status.state;
    set(status("waiting"));
    expect(shown()).toBe("synced");
    act(() => vi.advanceTimersByTime(SYNCING_SHOWS_AFTER_MS));
    expect(shown()).toBe("waiting");
    set(status("syncing")); // a quick pass after it: the arrows never blink
    expect(shown()).toBe("waiting");
    set(status("synced"));
    expect(shown()).toBe("synced");
    set({ ...status("syncing"), trying: true });
    expect(shown()).toBe("syncing");
  });

  describe("two versions kept", () => {
    const COPY = `(${versionOf()})`;
    const pair = (path: string, copy = COPY) => ({
      path,
      copyPath: path.replace(/(\.\w+)$/, ` ${copy}$1`),
    });
    /** What is said once sync has kept these, a pass at a time. */
    const toldOf = (...passes: ReturnType<typeof pair>[][]) => {
      const { sync, set } = fakeSync(status("synced"));
      api = { sync };
      const showToast = vi.fn();
      const findNotes = vi.fn();
      renderHook(() => useSyncStatus({ showToast, findNotes }));
      const kept: ReturnType<typeof pair>[] = [];
      for (const more of passes) {
        kept.push(...more);
        set({ ...status("synced"), kept: [...kept] });
      }
      const [text, kind, { key, action }] = showToast.mock.lastCall ?? [];
      const found = () => {
        action.run();
        return findNotes.mock.lastCall?.[0];
      };
      return { text, kind, key, action, found, times: showToast.mock.calls.length };
    };

    it("says so of a note in a few words, and finds both", () => {
      const said = toldOf([pair("Ideas/Trips/Plan.md")], []);
      expect(said.text).toBe("Kept both versions of “Plan”");
      expect(said.kind).toBe("notice");
      // Its own: sync's next news must not take it away unread.
      expect(said.key).not.toBe("sync");
      expect(said.action.label).toBe("Show both");
      expect(said.found()).toBe("Plan");
      expect(said.times).toBe(1);
    });

    it("says several notes as notes, over one pass or more, and finds the copies", () => {
      for (const said of [
        toldOf([pair("Ideas/Plan.md"), pair("Trip.md")]),
        toldOf([pair("Ideas/Plan.md")], [pair("Trip.md")]),
      ]) {
        expect(said.text).toBe("Kept both versions of 2 notes");
        expect(said.action.label).toBe("Show copies");
        expect(said.found()).toBe(versionOf());
      }
    });

    // Search on the phone knows notes alone: "Show both" of a photo found nothing.
    it("offers no search for a file that is not a note, and says where it is", () => {
      const said = toldOf([pair("Ideas/attachments/Boat.png")]);
      expect(said.text).toBe(
        "Kept both versions of “Boat.png”. The app doesn't list the files in “Ideas/attachments”; once synced, they are in Dropbox.",
      );
      expect(said.action).toBeUndefined();
      // Nor a Markdown file among the attachments, which is no note in the app.
      expect(toldOf([pair("attachments/Read me.md")]).action).toBeUndefined();
    });

    it("names the folders of several files, each once, and no more than three", () => {
      const said = toldOf([pair("a/1.png"), pair("a/2.png"), pair("3.pdf")]);
      expect(said.text).toBe(
        "Kept both versions of 3 files. The app doesn't list the files in “a” and the top folder; once synced, they are in Dropbox.",
      );
      expect(said.action).toBeUndefined();
      const many = toldOf(["a", "b", "c", "d", "e"].map((dir) => pair(`${dir}/1.png`)));
      expect(many.text).toMatch(/the files in “a”, “b”, “c” and 2 other folders;/);
    });

    it("tells notes from files when both were kept, and shows the notes alone", () => {
      for (const said of [
        toldOf([pair("Plan.md"), pair("attachments/Boat.png")]),
        toldOf([pair("attachments/Boat.png")], [pair("Plan.md")]),
        toldOf([pair("Plan.md")], [pair("attachments/Boat.png")]),
      ]) {
        expect(said.text).toBe(
          "Kept both versions of 1 note and 1 other file. The app doesn't list the files in “attachments”; once synced, they are in Dropbox.",
        );
        expect(said.action.label).toBe("Show note");
        expect(said.found()).toBe("Plan");
      }
      const more = toldOf([pair("Plan.md"), pair("Trip.md"), pair("Boat.png")]);
      expect(more.action.label).toBe("Show note copies");
      expect(more.found()).toBe(versionOf());
    });

    it("counts a note that clashed twice as one", () => {
      const said = toldOf([pair("Plan.md")], [pair("Plan.md", `${COPY}-2`)]);
      expect(said.text).toBe("Kept every version of “Plan”");
      expect(said.action.label).toBe("Show all");
      expect(said.found()).toBe("Plan");
    });

    it("searches a name that would read as a tag or a phrase by its words", () => {
      expect(toldOf([pair('#1 "Best".md')]).found()).toBe("1 Best");
    });
  });

  it("tells nothing of disconnecting from a problem, and a connect starts the telling afresh", () => {
    const { sync, set } = fakeSync(status("problem", [{ kind: "signed-out" }]));
    api = { sync };
    const showToast = vi.fn();
    renderHook(() => useSyncStatus({ showToast }));
    expect(showToast).toHaveBeenCalledTimes(1);
    set(status("off"));
    expect(showToast).toHaveBeenCalledTimes(1);
    set(status("syncing"));
    set(status("synced"));
    expect(showToast).toHaveBeenCalledTimes(1);
  });
});

describe("connecting and disconnecting from Home", () => {
  it("holds a connect's question about the folder until it is answered, once", async () => {
    const { sync } = fakeSync(status("off"));
    api = { sync };
    let chosen: Promise<string | null> | undefined;
    sync.connect.mockImplementationOnce(async (ask: ConnectQuestions) => {
      chosen = ask.folder(["Personal"], [], null);
      await chosen;
    });
    const { result } = renderHook(() => useSyncStatus({ showToast: vi.fn() }));
    expect(result.current?.choosing).toBeNull();
    let connecting: Promise<void> | undefined;
    act(() => {
      connecting = result.current?.connect();
    });
    expect(result.current?.choosing?.folders).toEqual(["Personal"]);
    await act(async () => {
      result.current?.choosing?.answer("Personal");
      await connecting;
    });
    expect(await chosen).toBe("Personal");
    expect(result.current?.choosing).toBeNull();
  });

  it.each(["connect", "other-account", null] as const)(
    "holds a connect's last word until it is answered, once: %s",
    async (word) => {
      const { sync } = fakeSync(status("off"));
      api = { sync };
      const plan = {
        account: "alex@example.com",
        folder: "",
        contents: Promise.resolve({ here: false, dropbox: false }),
      };
      let said: unknown;
      sync.connect.mockImplementationOnce(async (ask: ConnectQuestions) => {
        said = await ask.confirm(plan);
      });
      const { result } = renderHook(() => useSyncStatus({ showToast: vi.fn() }));
      let connecting: Promise<void> | undefined;
      act(() => {
        connecting = result.current?.connect();
      });
      expect(result.current?.confirming?.plan).toEqual(plan);
      await act(async () => {
        result.current?.confirming?.answer(word);
        await connecting;
      });
      expect(said).toBe(word);
      expect(result.current?.confirming).toBeNull();
    },
  );

  it("says nothing when the sign-in page is closed, and why when the connect fails", async () => {
    const { sync } = fakeSync(status("off"));
    api = { sync };
    const showToast = vi.fn();
    const { result } = renderHook(() => useSyncStatus({ showToast }));
    sync.connect.mockRejectedValueOnce(
      Object.assign(new Error("the page was closed"), { name: "SignInCancelled" }),
    );
    await act(() => result.current?.connect());
    expect(showToast).not.toHaveBeenCalled();
    sync.connect.mockRejectedValueOnce(new DropboxHttpError(400, '{"error":"x"}', null));
    await act(() => result.current?.connect());
    expect(showToast).toHaveBeenCalledWith(
      "Couldn't connect to Dropbox. Please try again.",
      "warning",
      { key: "sync" },
    );
  });

  it("takes a failed connect's warning away as the next one begins", async () => {
    const { sync } = fakeSync(status("off"));
    api = { sync };
    const showToast = vi.fn(() => 7);
    const dismissToast = vi.fn();
    const { result } = renderHook(() => useSyncStatus({ showToast, dismissToast }));
    sync.connect.mockRejectedValueOnce(new DropboxHttpError(400, '{"error":"x"}', null));
    await act(() => result.current?.connect());
    expect(dismissToast).not.toHaveBeenCalled();
    sync.connect.mockRejectedValueOnce(
      Object.assign(new Error("the page was closed"), { name: "SignInCancelled" }),
    );
    await act(() => result.current?.connect());
    expect(dismissToast.mock.calls).toEqual([[7]]);
    expect(showToast).toHaveBeenCalledOnce();
  });

  // The button that asks for a new sign-in takes its warning away: without a word, it looks mended.
  it.each([
    ["no network", new TypeError("Failed to fetch"), /can't be reached.*internet connection/],
    [
      "a code Dropbox won't take",
      new DropboxHttpError(400, '{"error":"invalid_grant"}', null),
      /^Couldn't sign in to Dropbox\. Please try again\.$/,
    ],
    ["a full phone", new Error("ENOSPC: no space left"), /out of storage/],
    [
      "another account",
      new SyncProblemError({ kind: "other-account" }),
      /different Dropbox account/,
    ],
  ])("says so when signing in again fails: %s", async (_, error, words) => {
    const { sync } = fakeSync(status("problem", [{ kind: "signed-out" }]));
    api = { sync };
    const showToast = vi.fn();
    const { result } = renderHook(() => useSyncStatus({ showToast }));
    showToast.mockClear();
    for (let tries = 1; tries <= 2; tries++) {
      sync.signInAgain.mockRejectedValueOnce(error);
      await act(() => result.current?.signInAgain());
      expect(showToast).toHaveBeenCalledTimes(tries);
    }
    const [text, kind, options] = showToast.mock.calls[1];
    expect(text).toMatch(words);
    expect(text).not.toMatch(/invalid_grant|fetch|ENOSPC|safe/);
    expect(kind).toBe("warning");
    expect(options).toMatchObject({ key: "sync", action: { label: "Sign in again" } });
    options.action.run();
    expect(sync.signInAgain).toHaveBeenCalledTimes(3);
  });

  it("says nothing when signing in again is cancelled", async () => {
    const { sync } = fakeSync(status("problem", [{ kind: "signed-out" }]));
    api = { sync };
    const showToast = vi.fn();
    const { result } = renderHook(() => useSyncStatus({ showToast }));
    showToast.mockClear();
    sync.signInAgain.mockRejectedValueOnce(
      Object.assign(new Error("the page was closed"), { name: "SignInCancelled" }),
    );
    await act(() => result.current?.signInAgain());
    expect(showToast).not.toHaveBeenCalled();
  });

  it("says the notes stay on the phone after a disconnect", async () => {
    const { sync } = fakeSync(status("synced"));
    api = { sync };
    const showToast = vi.fn();
    const { result } = renderHook(() => useSyncStatus({ showToast }));
    await act(() => result.current?.disconnect());
    expect(sync.disconnect).toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(
      "Dropbox disconnected. Your notes stay on this phone.",
      "done",
      { key: "sync" },
    );
  });
});

describe("a new connection", () => {
  /** Connected, with sync at `first` as the connect ends. */
  async function connected(first: SyncStatus) {
    const { sync, set } = fakeSync(status("off"));
    api = { sync };
    const showToast = vi.fn();
    const { result } = renderHook(() => useSyncStatus({ showToast }));
    sync.connect.mockImplementationOnce(async () => set(first));
    await act(() => result.current?.connect());
    const said = () => showToast.mock.calls.map(([text, kind]) => [text, kind]);
    return { set, said };
  }
  const UNDER_WAY = ["Connected to Dropbox. The first sync is under way.", "done"];
  const SYNCED = ["Connected to Dropbox and synced", "done"];
  const FULL = status("problem", [{ kind: "dropbox-full" }]);

  it("is told apart from its first sync, each once", async () => {
    const { set, said } = await connected(status("syncing"));
    expect(said()).toEqual([UNDER_WAY]);
    set({ ...status("syncing"), progress: { done: 1, total: 9 } });
    expect(said()).toEqual([UNDER_WAY]);
    set(status("synced"));
    expect(said()).toEqual([UNDER_WAY, SYNCED]);
    set(status("syncing")); // a later save's pass
    set(status("synced"));
    expect(said()).toEqual([UNDER_WAY, SYNCED]);
  });

  it("says synced once when the first sync was already done", async () => {
    const { said } = await connected(status("synced"));
    expect(said()).toEqual([SYNCED]);
  });

  it("says once that Dropbox can't be reached, through every retry", async () => {
    const { set, said } = await connected(status("syncing"));
    for (let i = 0; i < 3; i++) {
      set(status("offline"));
      set(status("syncing"));
    }
    expect(said()).toEqual([UNDER_WAY, [expect.stringMatching(/can't be reached now/), "done"]]);
    set(status("synced"));
    expect(said().at(-1)).toEqual(SYNCED);
  });

  it("leaves trouble's warning standing, and is synced, not synced again, when it ends", async () => {
    const { set, said } = await connected(FULL);
    expect(said()).toEqual([[expect.stringMatching(/Dropbox is full/), "warning"]]);
    set(status("synced"));
    expect(said().slice(1)).toEqual([SYNCED]);
    set(FULL);
    set(status("synced"));
    expect(said().at(-1)).toEqual(["Synced again", "done"]);
  });
});

describe("a first run that chose Dropbox", () => {
  it("begins the connect once, and not again when it was left", async () => {
    const { sync } = fakeSync(status("off"));
    const left = Object.assign(new Error("left"), { name: "SignInCancelled" });
    sync.connect.mockRejectedValue(left);
    api = { sync };
    const showToast = vi.fn();
    await startWithConnect();
    const { rerender, unmount } = renderHook(() => useSyncStatus({ showToast }), {
      reactStrictMode: true,
    });
    await act(async () => {});
    rerender();
    unmount();
    renderHook(() => useSyncStatus({ showToast }));
    await act(async () => {});
    expect(sync.connect).toHaveBeenCalledOnce();
    expect(showToast).not.toHaveBeenCalled();
  });

  /** Begun, up to the question; what the page is told at each render. */
  const asked = async (connect: (ask: ConnectQuestions, leave?: AbortSignal) => Promise<void>) => {
    const { sync } = fakeSync(status("off"));
    sync.connect.mockImplementation(connect as never);
    api = { sync };
    const showToast = vi.fn();
    await startWithConnect();
    const seen: boolean[] = [];
    const { result } = renderHook(() => {
      const now = useSyncStatus({ showToast });
      seen.push(!!now?.joining);
      return now;
    });
    await act(async () => {});
    return { result, sync, showToast, seen };
  };
  const plan = { account: null, folder: "", contents: new Promise<never>(() => {}) };

  it("has its page up from the first render, through another account, until Connect", async () => {
    const { result, seen } = await asked(async (ask) => {
      while ((await ask.confirm(plan)) === "other-account");
      await new Promise(() => {}); // still binding
    });
    expect(seen[0]).toBe(true);
    await act(async () => result.current?.confirming?.answer("other-account"));
    expect(result.current?.joining).toBe(true);
    await act(async () => result.current?.confirming?.answer("connect"));
    expect(result.current?.joining).toBe(false);
    expect(new Set(seen.slice(0, -1))).toEqual(new Set([true]));
  });

  it("is left at once while it waits, and says nothing", async () => {
    const { result, showToast } = await asked(
      (_, leave) =>
        new Promise((_ok, reject) =>
          leave?.addEventListener("abort", () =>
            reject(Object.assign(new Error("left"), { name: "SignInCancelled" })),
          ),
        ),
    );
    expect(result.current?.joining).toBe(true);
    await act(async () => result.current?.leaveConnect());
    expect(result.current?.joining).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
  });

  it("goes when it fails, and only its button begins another", async () => {
    const { result, sync, showToast } = await asked(async () => {
      throw new Error("no");
    });
    expect(result.current?.joining).toBe(false);
    expect(sync.connect).toHaveBeenCalledOnce();
    const [, , { action }] = showToast.mock.calls[0];
    expect(action.label).toBe("Try again");
    sync.connect.mockImplementation(() => new Promise(() => {}));
    await act(async () => void action.run());
    expect(result.current?.joining).toBe(true);
  });

  // The location stays, on this phone only: Tyr's call. Connected, Home stands as it is.
  it("tells of a location added for Dropbox that was left or failed, once, never of one connected", async () => {
    const cancel = Object.assign(new Error("left"), { name: "SignInCancelled" });
    const cases: [string, (ask: ConnectQuestions) => Promise<void>, string | null, number][] = [
      [
        "left at the question",
        async (ask) => {
          if ((await ask.confirm(plan)) === null) throw cancel;
        },
        null,
        1,
      ],
      ["connected", async (ask) => void (await ask.confirm(plan)), "connect", 0],
      [
        "failed after the yes",
        async (ask) => {
          await ask.confirm(plan);
          throw new Error("no");
        },
        "connect",
        1,
      ],
    ];
    for (const [name, connect, answer, times] of cases) {
      const { sync } = fakeSync(status("off"));
      sync.connect.mockImplementation(connect as never);
      api = { sync };
      await startWithConnect("added");
      const onConnectLeft = vi.fn();
      const showToast = vi.fn();
      const { result, unmount } = renderHook(() => useSyncStatus({ showToast, onConnectLeft }));
      await act(async () => {});
      expect(result.current?.joining, name).toBe(true);
      await act(async () => result.current?.confirming?.answer(answer as never));
      expect(result.current?.joining, name).toBe(false);
      expect(onConnectLeft, name).toHaveBeenCalledTimes(times);
      unmount();
    }
  });

  it("goes back to the list when an added location's wait for Dropbox is left", async () => {
    const { sync } = fakeSync(status("off"));
    sync.connect.mockImplementation(() => new Promise(() => {}));
    api = { sync };
    await startWithConnect("added");
    const onConnectLeft = vi.fn();
    const { result } = renderHook(() => useSyncStatus({ showToast: vi.fn(), onConnectLeft }));
    await act(async () => {});
    await act(async () => result.current?.leaveConnect());
    expect(result.current?.joining).toBe(false);
    expect(onConnectLeft).toHaveBeenCalledOnce();
  });

  it("a connect from Settings has that page up too", async () => {
    const { sync } = fakeSync(status("off"));
    sync.connect.mockImplementation(() => new Promise(() => {}));
    api = { sync };
    const { result } = renderHook(() => useSyncStatus({ showToast: vi.fn() }));
    await act(async () => void result.current?.connect());
    expect(sync.connect).toHaveBeenCalledOnce();
    expect(result.current?.joining).toBe(true);
    await act(async () => result.current?.leaveConnect());
    expect(result.current?.joining).toBe(false);
  });
});
