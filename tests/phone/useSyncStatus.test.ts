/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DropboxHttpError } from "../../src/sync/dropboxClient";
import { SyncProblemError, type SyncStatus } from "../../src/sync/syncStatus";

let api: Record<string, unknown> = {};
vi.mock("../../src/services/apiProvider", () => ({ getAPI: () => api }));

import { openSettingsToConnect } from "../../src/phone/reopenSettings";
import type { ConnectQuestions } from "../../src/phone/syncFolder";
import { SYNCING_SHOWS_AFTER_MS, useSyncStatus } from "../../src/phone/useSyncStatus";

const status = (state: SyncStatus["state"], problems: SyncStatus["problems"] = []): SyncStatus => ({
  state,
  folder: state === "off" ? null : "Personal",
  account: null,
  lastSynced: 1000,
  problems,
  progress: null,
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

vi.mock("../../src/phone/PhoneSettings", () => ({ default: () => null }));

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
    expect(text).toMatch(/sign-in has expired/);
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
      chosen = ask.folder(["Personal"]);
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
      const plan = { account: "alex@example.com", folder: "" };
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

describe("a first run that chose Dropbox", () => {
  it("begins the connect once, and not again when it was left", async () => {
    const { sync } = fakeSync(status("off"));
    const left = Object.assign(new Error("left"), { name: "SignInCancelled" });
    sync.connect.mockRejectedValue(left);
    api = { sync };
    const showToast = vi.fn();
    await openSettingsToConnect();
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
});
