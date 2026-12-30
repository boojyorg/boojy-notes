import { describe, expect, it } from "vitest";
import { DropboxHttpError } from "../../src/sync/dropboxClient";
import type { PassResult } from "../../src/sync/engine";
import {
  createSyncStatus,
  describeProblem,
  FAILING_AFTER,
  failureMeaning,
  problemsKey,
  SyncProblemError,
} from "../../src/sync/syncStatus";
import {
  RemoteFolderMissingError,
  RemoteFullError,
  RemoteNotFoundError,
} from "../../src/sync/types";

const done = (over: Partial<PassResult> = {}): PassResult => ({
  again: false,
  attention: [],
  log: [],
  ...over,
});
const offline = () => new TypeError("Failed to fetch");

/** Syncing with a connected folder, from the start. */
function connected() {
  const sync = createSyncStatus({ now: () => 1000 });
  sync.connected("Personal");
  return sync;
}

function settled() {
  const sync = connected();
  sync.started();
  sync.finished(done());
  return sync;
}

describe("sync's state", () => {
  it("is off until a folder is connected", () => {
    const sync = createSyncStatus();
    sync.changed();
    expect(sync.status()).toEqual({
      state: "off",
      folder: null,
      account: null,
      lastSynced: null,
      problems: [],
      progress: null,
      trying: false,
      unreachable: false,
      kept: [],
    });
  });

  it("waits until a first pass settles, never assumed synced", () => {
    const sync = connected();
    expect(sync.status()).toEqual({
      state: "waiting",
      folder: "Personal",
      account: null,
      lastSynced: null,
      problems: [],
      progress: null,
      trying: false,
      unreachable: false,
      kept: [],
    });
    sync.started();
    sync.finished(done());
    expect(sync.status()).toEqual({
      state: "synced",
      folder: "Personal",
      account: null,
      lastSynced: 1000,
      problems: [],
      progress: null,
      trying: false,
      unreachable: false,
      kept: [],
    });
  });

  it("forgets everything on disconnect, and starts afresh on the next connect", () => {
    const sync = settled();
    sync.failed(new DropboxHttpError(400, '{"error": "invalid_grant"}', null));
    sync.refused({ kind: "other-account" });
    sync.disconnected();
    expect(sync.status()).toEqual({
      state: "off",
      folder: null,
      account: null,
      lastSynced: null,
      problems: [],
      progress: null,
      trying: false,
      unreachable: false,
      kept: [],
    });
    sync.connected("Work");
    expect(sync.status()).toEqual({
      state: "waiting",
      folder: "Work",
      account: null,
      lastSynced: null,
      problems: [],
      progress: null,
      trying: false,
      unreachable: false,
      kept: [],
    });
  });

  // Offline at a start, the last sync is an earlier start's: true, but no promise about now.
  it("starts from the account and last sync it is given, still not synced", () => {
    const sync = createSyncStatus({ now: () => 9000 });
    sync.connected("Personal", { account: "alex@example.com", lastSynced: 1000 });
    sync.started();
    sync.failed(offline());
    expect(sync.status()).toMatchObject({
      state: "offline",
      account: "alex@example.com",
      lastSynced: 1000,
    });
    sync.connected("Work");
    expect(sync.status()).toMatchObject({ account: null, lastSynced: null });
  });

  it("says a refusal once when the stop is for the same cause", () => {
    const sync = connected();
    sync.failed(new SyncProblemError({ kind: "other-account" }));
    sync.refused({ kind: "other-account" });
    expect(sync.status().problems).toEqual([{ kind: "other-account" }]);
  });

  it("is not synced while a save waits for its pass", () => {
    const sync = settled();
    sync.changed();
    expect(sync.status().state).toBe("waiting");
  });

  it("keeps a save made during a pass unsent until a pass after it", () => {
    const sync = settled();
    sync.started();
    sync.changed(); // typed while the pass ran
    expect(sync.status().state).toBe("syncing");
    sync.finished(done());
    expect(sync.status().state).toBe("waiting");
    sync.started();
    sync.finished(done());
    expect(sync.status().state).toBe("synced");
  });

  it("is not synced when the last pass asked for another", () => {
    const sync = settled();
    sync.started();
    sync.finished(done({ again: true }));
    expect(sync.status().state).toBe("waiting");
    expect(sync.status().lastSynced).toBe(1000);
  });

  it("says how far a pass is, until the pass ends either way", () => {
    const status = createSyncStatus();
    status.connected("Personal");
    status.started();
    expect(status.status().progress).toBeNull();
    status.progress(3, 40);
    expect(status.status()).toMatchObject({ state: "syncing", progress: { done: 3, total: 40 } });
    status.finished({ again: false, attention: [], log: [] });
    expect(status.status().progress).toBeNull();
    status.started();
    status.progress(1, 2);
    status.failed(new Error("no"));
    expect(status.status().progress).toBeNull();
  });

  it("is offline when Dropbox can't be reached, until a pass gets through", () => {
    const sync = settled();
    sync.started();
    sync.failed(offline());
    expect(sync.status().state).toBe("offline");
    sync.started(); // a retry
    expect(sync.status().state).toBe("offline");
    sync.failed(offline());
    sync.started();
    sync.finished(done());
    expect(sync.status().state).toBe("synced");
  });

  it("shows a held-back file until a pass no longer meets it", () => {
    const sync = settled();
    const big = { kind: "too-large" as const, path: "Big.pdf" };
    sync.started();
    sync.finished(done({ attention: [big] }));
    expect(sync.status()).toMatchObject({ state: "problem", problems: [big] });
    // An unrelated pass that meets it again keeps it.
    sync.started();
    sync.finished(done({ attention: [big] }));
    expect(sync.status().problems).toEqual([big]);
    // A pass that fails keeps what the last one found.
    sync.started();
    sync.failed(offline());
    expect(sync.status()).toMatchObject({ state: "problem", problems: [big] });
    sync.started();
    sync.finished(done());
    expect(sync.status().state).toBe("synced");
  });

  it("never counts a pass that held a file back as the last sync", () => {
    let at = 1000;
    const sync = createSyncStatus({ now: () => at });
    sync.connected("Personal");
    sync.finished(done());
    at = 2000;
    sync.finished(done({ attention: [{ kind: "unavailable", path: "B.md" }] }));
    // The file is no longer held, but work is left when the network goes.
    sync.finished(done({ again: true }));
    sync.failed(offline());
    expect(sync.status()).toMatchObject({ state: "offline", lastSynced: 1000 });
    at = 3000;
    sync.finished(done());
    expect(sync.status()).toMatchObject({ state: "synced", lastSynced: 3000 });
  });

  // Sent up to when? Not past an edit still on the phone alone.
  it("never moves the last sync past a save the pass did not send", () => {
    let at = 1000;
    const sync = createSyncStatus({ now: () => at });
    sync.connected("Personal");
    sync.started();
    sync.finished(done());
    at = 2000;
    sync.started();
    sync.changed();
    sync.finished(done());
    expect(sync.status()).toMatchObject({ state: "waiting", lastSynced: 1000 });
    at = 3000;
    sync.started();
    sync.finished(done());
    expect(sync.status()).toMatchObject({ state: "synced", lastSynced: 3000 });
  });

  it("keeps a stopping problem until a pass settles", () => {
    const sync = settled();
    sync.started();
    sync.failed(new RemoteFullError("path/insufficient_space/.."));
    expect(sync.status().problems).toEqual([{ kind: "dropbox-full" }]);
    sync.started();
    sync.finished(done({ again: true }));
    expect(sync.status().problems).toEqual([{ kind: "dropbox-full" }]);
    sync.started();
    sync.finished(done());
    expect(sync.status()).toMatchObject({ state: "synced", problems: [] });
  });

  it("keeps a refused sign-in through settled passes, until the right sign-in", () => {
    // The kept sign-in syncs on: a settled pass says nothing about the refusal.
    const sync = settled();
    sync.refused({ kind: "other-account" });
    sync.started();
    sync.finished(done());
    expect(sync.status()).toMatchObject({
      state: "problem",
      problems: [{ kind: "other-account" }],
    });
    sync.accepted();
    expect(sync.status()).toMatchObject({ state: "synced", problems: [] });
  });

  it(`calls unknown failures a problem only after ${FAILING_AFTER} passes in a row`, () => {
    const sync = settled();
    for (let i = 1; i < FAILING_AFTER; i++) {
      sync.started();
      sync.failed(new Error("odd"));
      expect(sync.status().problems).toEqual([]);
    }
    sync.started();
    sync.failed(new Error("odd"));
    expect(sync.status().problems).toEqual([{ kind: "failing", message: "odd" }]);
  });

  it("says at once that the folder is missing, and which, until a pass settles", () => {
    const sync = settled();
    sync.started();
    sync.failed(new RemoteFolderMissingError("path/not_found/.."));
    expect(sync.status()).toMatchObject({
      state: "problem",
      problems: [{ kind: "folder-missing", folder: "Personal" }],
    });
    sync.started();
    sync.finished(done());
    expect(sync.status()).toMatchObject({ state: "synced", problems: [] });
  });

  it("starts the count again after a pass gets through", () => {
    const sync = settled();
    for (let i = 1; i < FAILING_AFTER; i++) sync.failed(new Error("odd"));
    sync.finished(done({ again: true }));
    sync.failed(new Error("odd"));
    expect(sync.status().problems).toEqual([]);
  });

  // A retry fifteen seconds off was "Syncing…" all that time.
  it("is waiting, not syncing, between a failed pass and its retry", () => {
    const sync = settled();
    sync.started();
    sync.failed(new Error("odd"));
    expect(sync.status().state).toBe("waiting");
  });

  describe("asked by hand", () => {
    const question = { kind: "all-deleted", count: 88, notes: 88, set: "s" } as const;
    const asking = () => {
      const sync = settled();
      sync.started();
      sync.finished(done({ attention: [question] }));
      return sync;
    };

    it("is trying from the press until that try ends, whatever stands meanwhile", () => {
      const sync = settled();
      sync.started();
      sync.failed(new RemoteFullError("path/insufficient_space/"));
      sync.asked();
      expect(sync.status()).toMatchObject({ state: "problem", trying: true });
      sync.started();
      sync.failed(new RemoteFullError("path/insufficient_space/"));
      expect(sync.status()).toMatchObject({ state: "problem", trying: false });
    });

    it("offline, says it is trying, then that Dropbox still can't be reached", () => {
      const sync = settled();
      sync.failed(offline());
      sync.asked();
      sync.started();
      expect(sync.status()).toMatchObject({ state: "syncing", trying: true });
      sync.failed(offline());
      expect(sync.status()).toMatchObject({ state: "offline", trying: false });
    });

    it("is still trying after a pass that was under way before the press", () => {
      const sync = settled();
      sync.started();
      sync.asked();
      sync.finished(done());
      expect(sync.status().trying).toBe(true);
      sync.started();
      sync.finished(done());
      expect(sync.status().trying).toBe(false);
    });

    it("takes a question away at its answer, and counts the files it moves", () => {
      const sync = asking();
      sync.asked(["all-deleted"]);
      expect(sync.status()).toMatchObject({ state: "waiting", problems: [] });
      sync.started();
      sync.questions([]);
      sync.progress(3, 88);
      expect(sync.status()).toMatchObject({
        state: "syncing",
        problems: [],
        progress: { done: 3, total: 88 },
      });
      // Taken, so a try cut off part-way leaves no question behind.
      sync.failed(offline());
      expect(sync.status()).toMatchObject({ state: "offline", problems: [] });
    });

    it("asks again when the answer never got through, saying why", () => {
      const sync = asking();
      sync.asked(["all-deleted"]);
      sync.started();
      sync.failed(offline());
      expect(sync.status()).toMatchObject({
        state: "problem",
        problems: [question],
        unreachable: true,
      });
    });

    it("asks again at once when what waits has changed since", () => {
      const sync = asking();
      sync.asked(["all-deleted"]);
      sync.started();
      const more = { ...question, count: 89, notes: 89, set: "t" };
      sync.questions([more]);
      expect(sync.status().problems).toEqual([more]);
    });

    it("leaves the other question and a held-back file standing", () => {
      const sync = settled();
      const big = { kind: "too-large", path: "Trip.mov" } as const;
      sync.finished(done({ attention: [question, big] }));
      sync.asked(["all-missing"]);
      expect(sync.status().problems).toEqual([question, big]);
      sync.asked(["all-deleted"]);
      expect(sync.status().problems).toEqual([big]);
    });
  });

  it("keeps each pair of versions it was told of, once, until disconnected", () => {
    const sync = settled();
    sync.kept("A.md", "A (Pixel 8a version).md");
    sync.kept("A.md", "A (Pixel 8a version).md");
    expect(sync.status().kept).toEqual([{ path: "A.md", copyPath: "A (Pixel 8a version).md" }]);
    sync.disconnected();
    expect(sync.status().kept).toEqual([]);
  });

  it("tells each listener of every change", () => {
    const sync = connected();
    const seen: string[] = [];
    const stop = sync.subscribe((s) => seen.push(s.state));
    sync.started();
    sync.finished(done());
    stop();
    sync.changed();
    expect(seen).toEqual(["syncing", "synced"]);
  });
});

describe("what a failure means", () => {
  it("reads a stop before Dropbox's files as its own problem", () => {
    expect(failureMeaning(new SyncProblemError({ kind: "other-account" }))).toEqual({
      problem: { kind: "other-account" },
    });
  });

  it("reads a dead sign-in as signed out", () => {
    expect(failureMeaning(new DropboxHttpError(400, '{"error": "invalid_grant"}', null))).toEqual({
      problem: { kind: "signed-out" },
    });
    expect(failureMeaning(new DropboxHttpError(401, "invalid_access_token/", null))).toEqual({
      problem: { kind: "signed-out" },
    });
  });

  it("reads Dropbox too busy as offline, with its wait", () => {
    expect(failureMeaning(new DropboxHttpError(429, "too_many_requests/", 30))).toEqual({
      offline: true,
      retryAfterMs: 30_000,
    });
    expect(failureMeaning(new DropboxHttpError(503, "", null))).toEqual({
      offline: true,
      retryAfterMs: null,
    });
  });

  it("reads no network as offline, and other type errors as failures", () => {
    expect(failureMeaning(offline())).toEqual({ offline: true, retryAfterMs: null });
    expect(failureMeaning(new TypeError("x is undefined"))).toEqual({ other: "x is undefined" });
  });

  it("takes no other missing thing for the folder", () => {
    expect(failureMeaning(new RemoteNotFoundError("from_lookup/not_found/"))).toEqual({
      other: "from_lookup/not_found/",
    });
  });

  it("reads a full phone", () => {
    expect(failureMeaning(new Error("ENOSPC: no space left on device"))).toEqual({
      problem: { kind: "phone-full" },
    });
  });
});

describe("what a problem says", () => {
  it("names both files that differ only in capitals", () => {
    const { text, action } = describeProblem({ kind: "case", paths: ["Note.md", "note.md"] });
    expect(text).toContain("“Note.md” and “note.md”");
    expect(action).toBeUndefined();
  });

  it("names a file too big and says what to change", () => {
    const { text, action } = describeProblem({ kind: "too-large", path: "Films/Trip.mov" });
    expect(text).toContain("“Films/Trip.mov” is over 150 MB");
    expect(text).toContain("Make it smaller or move it out of the folder");
    expect(action).toBeUndefined();
  });

  it("names a file Dropbox refused and asks for a new name", () => {
    const { text, action } = describeProblem({ kind: "refused", path: "Work/a:b.md" });
    expect(text).toBe("“Work/a:b.md” has a name Dropbox won't take. Rename it.");
    expect(action).toBeUndefined();
  });

  it("names a file Dropbox won't hand over, claiming nothing of the rest", () => {
    const { text, action } = describeProblem({ kind: "unavailable", path: "Work/Plan.md" });
    expect(text).toBe(
      "Dropbox won't let this phone download “Work/Plan.md”, so it may be missing or out of date here. Check it on dropbox.com.",
    );
    expect(action).toBeUndefined();
  });

  it("names the missing folder, how to mend it, and a retry for after", () => {
    const { text, action } = describeProblem({ kind: "folder-missing", folder: "Personal" });
    expect(text).toBe(
      "Dropbox can't find “Personal”, the folder these notes sync with. It may have been renamed, moved or deleted. Put it back or give it its old name on dropbox.com, then try again.",
    );
    expect(action).toBe("retry");
    // The app's own folder, bound as "".
    expect(describeProblem({ kind: "folder-missing", folder: "" }).text).toContain("“Boojy Notes”");
  });

  it("keeps an unknown failure's own words out, and promises nothing", () => {
    const { text, action } = describeProblem({
      kind: "failing",
      message: "Dropbox 409: path/x/..",
    });
    expect(text).toBe(
      "Sync keeps failing, so changes may not be reaching your other devices. Try again, or close and reopen Boojy Notes.",
    );
    expect(action).toBe("retry");
  });

  it("offers sign-in for a dead sign-in and another account", () => {
    const emptied = describeProblem({ kind: "all-deleted", count: 36, notes: 36, set: "shown" });
    expect(emptied.text).toContain("36 notes");
    expect(emptied.text).toContain("still here");
    expect(emptied.action).toBeUndefined();
    const missing = describeProblem({ kind: "all-missing", count: 36, notes: 36, set: "shown" });
    expect(missing.text).toContain("36 notes");
    expect(missing.text).toContain("still in Dropbox");
    expect(missing.action).toBeUndefined();
    // One file is "it", on either side.
    expect(describeProblem({ kind: "all-missing", count: 1, notes: 1, set: "s" }).text).toBe(
      "This phone no longer has 1 note it synced with Dropbox. It is still in Dropbox. Bring it back or delete it from this location's ··· menu in Settings.",
    );
    expect(describeProblem({ kind: "all-deleted", count: 1, notes: 1, set: "s" }).text).toBe(
      "Dropbox no longer has 1 note it synced with this phone. It is still here. Put it back or remove it from this location's ··· menu in Settings.",
    );
    // Pictures waiting with the notes are not counted as notes.
    const mixed = { kind: "all-deleted", count: 90, notes: 88, set: "s" } as const;
    expect(describeProblem(mixed).text).toContain("88 notes and 2 other files");
    expect(describeProblem({ ...mixed, notes: 0 }).text).toContain("90 files");
    expect(describeProblem({ kind: "signed-out" }).action).toBe("sign-in");
    expect(describeProblem({ kind: "other-account" }).action).toBe("sign-in");
    expect(describeProblem({ kind: "dropbox-full" }).action).toBe("retry");
  });

  it("keys a set of problems by what they are", () => {
    expect(problemsKey([])).toBe("");
    expect(problemsKey([{ kind: "signed-out" }])).toBe(problemsKey([{ kind: "signed-out" }]));
    expect(problemsKey([{ kind: "signed-out" }])).not.toBe(problemsKey([{ kind: "phone-full" }]));
  });
});
