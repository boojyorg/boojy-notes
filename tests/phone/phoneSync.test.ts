/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PassResult } from "../../src/sync/engine";
import { memoryFiles } from "./memoryFiles";

type Listener = (event: never) => void;
const listeners = new Map<string, Set<Listener>>();
const fire = (event: string, payload?: unknown) => {
  for (const listener of [...(listeners.get(event) ?? [])]) listener(payload as never);
};

vi.mock("@capacitor/app", () => ({
  App: {
    addListener: vi.fn(async (event: string, listener: Listener) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)?.add(listener);
      return { remove: async () => listeners.get(event)?.delete(listener) };
    }),
  },
}));
const browserOpen = vi.fn(async (_: { url: string }) => {});
vi.mock("@capacitor/browser", () => ({
  Browser: { open: (o: { url: string }) => browserOpen(o), close: async () => {} },
}));

const remotes: { root: string; token: () => Promise<string> }[] = [];
/** The folders in Apps/Boojy Notes, as Dropbox lists them. */
let appFolders: string[] = [];
let dropboxReachable = true;
/** How often Dropbox was asked whose account it is. */
let accountAsks = 0;
/** Whether a folder in Dropbox holds files, asked by its root. */
let inDropbox: (root: string) => Promise<boolean> = async () => false;
/** The email account A gives; null while Dropbox hasn't verified it. */
let alexEmail: string | null = "alex@example.com";
/** Dropbox's long-poll; by default it never answers. */
const hang = () => new Promise<never>(() => {});
let longpoll: () => Promise<unknown> = hang;
const exchangeCode = vi.fn();
vi.mock("../../src/sync/dropboxClient", async (actual) => ({
  ...(await actual<typeof import("../../src/sync/dropboxClient")>()),
  createDropboxRemote: (opts: { root: string; token: () => Promise<string> }) => {
    remotes.push(opts);
    return {
      longpoll: () => longpoll(),
      account: async () => {
        accountAsks++;
        if (!dropboxReachable) throw new TypeError("Failed to fetch");
        return (await opts.token()) === "access-for-theirs"
          ? { id: "dbid:B", email: "sam@example.com" }
          : { id: "dbid:A", email: alexEmail };
      },
      // Account A's files are found only by A's sign-ins.
      holdsAnyOf: async () => (await opts.token()) !== "access-for-theirs",
      folders: async () => appFolders,
      holdsFiles: () => inDropbox(opts.root),
    };
  },
  refreshingToken:
    ({ refreshToken }: { refreshToken: string }) =>
    async () =>
      `access-for-${refreshToken}`,
  exchangeCode: (...args: unknown[]) => exchangeCode(...args),
  // Web Crypto answers outside the fake clock.
  createPkce: async () => ({ verifier: "v", challenge: "c" }),
}));

const passes = vi.fn<() => Promise<PassResult>>();
const tokensUsed: string[] = [];
/** The answer each pass was handed for Dropbox holding none of the synced files. */
const answersGiven: unknown[] = [];
/** The same for the phone holding none of the synced notes. */
const missingAnswers: unknown[] = [];
/** Whether each pass was handed the account check to wait on, still under way. */
const checksHanded: boolean[] = [];
vi.mock("../../src/sync/engine", () => ({
  // As the engine does: nothing is kept or done until the account check has passed.
  syncPass: async ({
    allDeleted,
    allMissing,
    allowed,
  }: {
    allDeleted?: unknown;
    allMissing?: unknown;
    allowed?: Promise<void>;
  }) => {
    checksHanded.push(!!allowed);
    await allowed;
    tokensUsed.push(await remotes[0].token()); // the worker's, made first
    answersGiven.push(allDeleted);
    missingAnswers.push(allMissing);
    return passes();
  },
}));

import { App } from "@capacitor/app";
import { DropboxHttpError } from "../../src/sync/dropboxClient";
import { CursorResetError } from "../../src/sync/types";
import { FAILING_AFTER } from "../../src/sync/syncStatus";
import { createPhoneSync } from "../../src/phone/phoneSync";
import {
  forgetLastSynced,
  LOOK_MS,
  readBinding,
  readConnection,
  readSecrets,
} from "../../src/sync/syncWorker";
import type { ConnectPlan, ConnectQuestions, TakenFolder } from "../../src/sync/syncFolder";

const done = (again = false): PassResult => ({ again, attention: [], log: [] });
const encode = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const decode = (b: Uint8Array | null) => (b ? JSON.parse(new TextDecoder().decode(b)) : null);

/** A pass that waits until the test lets it end, with what it should answer. */
function gate() {
  const waiting: ((answer: () => PassResult) => void)[] = [];
  passes.mockImplementation(
    () =>
      new Promise<PassResult>((resolve, reject) =>
        waiting.push((answer) => {
          try {
            resolve(answer());
          } catch (error) {
            reject(error);
          }
        }),
      ),
  );
  return {
    async end(answer: () => PassResult = () => done()) {
      while (!waiting.length) await vi.advanceTimersByTimeAsync(0);
      waiting.shift()?.(answer);
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

/** A record that has synced one note, whose Dropbox id is account A's. */
const SYNCED_ONE = JSON.stringify({
  version: 1,
  cursor: "C1",
  remote: {},
  remoteFolders: {},
  synced: { "a.md": { path: "A.md", id: "id:1", rev: "r1", hash: "h" } },
  syncedFolders: {},
  plan: null,
});

const RECORD = "state/sync-record.json";
const SECRETS = "state/dropbox.json";
const BINDING = "state/binding.json";
const ABOUT = "state/dropbox-about.json";
const BOUND_TO_A = { folder: "Personal", accountId: "dbid:A" };

/** Whether the phone holds files. */
let onPhone: () => Promise<boolean> = async () => false;

/** The vault's store, as far as sync uses it: the record, kept in the phone's files. */
const storeOn = (files: ReturnType<typeof memoryFiles>) =>
  ({
    loadRecord: async () => {
      const bytes = await files.read(RECORD);
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    forgetSync: async () => {
      if (await files.exists(RECORD)) await files.remove(RECORD);
    },
    holdsFiles: () => onPhone(),
  }) as never;

/** What the phone holds: each left out when null; a string is written as it is (damaged). */
async function holding(
  files: ReturnType<typeof memoryFiles>,
  {
    secrets = { refreshToken: "old", accountId: "dbid:A" },
    record = SYNCED_ONE,
    binding = BOUND_TO_A,
  }: { secrets?: object | string | null; record?: string | null; binding?: object | null } = {},
) {
  const raw = (v: object | string) =>
    typeof v === "string" ? new TextEncoder().encode(v) : encode(v);
  if (secrets) await files.write(SECRETS, raw(secrets));
  if (record) await files.write(RECORD, new TextEncoder().encode(record));
  if (binding) await files.write(BINDING, encode(binding));
}

async function started(
  secrets: object | string | null = { refreshToken: "old", accountId: "dbid:A" },
  record: string | null = SYNCED_ONE,
  binding: object | null = BOUND_TO_A,
  files = memoryFiles(),
) {
  await holding(files, { secrets, record, binding });
  const sync = createPhoneSync(files, storeOn(files));
  await sync.start();
  return { files, sync };
}

/** Dropbox sends the browser back to the app with a code for this sign-in. */
function dropboxAnswers(files: ReturnType<typeof memoryFiles>) {
  browserOpen.mockImplementation(async () => {
    const { state } = decode(await files.read("state/sign-in.json"));
    setTimeout(() => fire("appUrlOpen", { url: `boojynotes://oauth?code=c&state=${state}` }), 0);
  });
}

const windowListeners: [string, EventListenerOrEventListenerObject][] = [];
const addWindowListener = window.addEventListener.bind(window);
window.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject) => {
  windowListeners.push([type, listener]);
  addWindowListener(type, listener);
}) as typeof window.addEventListener;

beforeEach(() => {
  vi.useFakeTimers();
  listeners.clear();
  remotes.length = 0;
  appFolders = [];
  dropboxReachable = true;
  inDropbox = async () => false;
  onPhone = async () => false;
  alexEmail = "alex@example.com";
  longpoll = hang;
  tokensUsed.length = 0;
  answersGiven.length = 0;
  checksHanded.length = 0;
  passes.mockReset();
  browserOpen.mockReset();
  exchangeCode.mockReset();
  vi.mocked(App.addListener).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  // An earlier test's worker must not answer a later test's `online`.
  for (const [type, listener] of windowListeners.splice(0)) {
    window.removeEventListener(type, listener);
  }
});

describe("the phone's sync worker", () => {
  it("keeps a save made during a pass unsynced until the pass after it", async () => {
    const passGate = gate();
    const { sync } = await started();
    sync.localChanged();
    await passGate.end();
    expect(sync.status.status().state).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1500); // the save's own pass
    await passGate.end();
    expect(sync.status.status().state).toBe("synced");
    expect(passes).toHaveBeenCalledTimes(2);
  });

  // The answer is for one question: a later pass that finds the vault emptied again asks again.
  it("hands the answer about an emptied Dropbox to the next pass, and to that pass alone", async () => {
    passes.mockResolvedValue(done());
    const { sync } = await started();
    await vi.advanceTimersByTimeAsync(0);
    sync.answerHeld({ allDeleted: "keep" });
    await vi.advanceTimersByTimeAsync(0);
    sync.syncNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(answersGiven).toEqual([undefined, "keep", undefined]);
  });

  // Left armed through a failure it would act days later, unasked, on whatever waited then.
  it("drops the answer with a pass that failed: the question is asked again", async () => {
    passes.mockResolvedValueOnce(done());
    const { sync } = await started();
    await vi.advanceTimersByTimeAsync(0);
    passes.mockRejectedValueOnce(new Error("no network"));
    sync.answerHeld({ allDeleted: { remove: "shown" } });
    await vi.advanceTimersByTimeAsync(0);
    passes.mockResolvedValue(done());
    sync.syncNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(answersGiven).toEqual([undefined, { remove: "shown" }, undefined]);
  });

  it("hands the answer about an emptied phone over as its own, and drops it with a failed pass", async () => {
    passes.mockResolvedValueOnce(done());
    const { sync } = await started();
    await vi.advanceTimersByTimeAsync(0);
    passes.mockRejectedValueOnce(new Error("no network"));
    missingAnswers.length = answersGiven.length = 0;
    sync.answerHeld({ allMissing: { remove: "shown" } });
    await vi.advanceTimersByTimeAsync(0);
    passes.mockResolvedValue(done());
    sync.syncNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(missingAnswers).toEqual([{ remove: "shown" }, undefined]);
    expect(answersGiven).toEqual([undefined, undefined]);
  });

  it("shows an answer as taken at the press, and the question again when it didn't get through", async () => {
    const question = { kind: "all-deleted", count: 9, notes: 9, set: "shown" } as const;
    passes.mockResolvedValue({ ...done(), attention: [question] });
    const { sync } = await started();
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.status.status().problems).toEqual([question]);
    passes.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    sync.answerHeld({ allDeleted: "keep" });
    expect(sync.status.status()).toMatchObject({ state: "syncing", problems: [], trying: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.status.status()).toMatchObject({
      state: "problem",
      problems: [question],
      unreachable: true,
      trying: false,
    });
  });

  // The runner drops what waited on a pass that failed: armed, it would act on a later retry.
  it("drops an answer given during a pass that then failed", async () => {
    const passGate = gate();
    const { sync } = await started();
    sync.answerHeld({ allDeleted: { remove: "shown" } });
    await passGate.end(() => {
      throw new Error("odd");
    });
    expect(sync.status.status().trying).toBe(false);
    await vi.advanceTimersByTimeAsync(15_000);
    await passGate.end();
    expect(answersGiven).toEqual([undefined, undefined]);
  });

  it("asks for a pass at once when Dropbox expires the long-poll's cursor", async () => {
    // The pass lists afresh and saves a new cursor; without it, edits made on
    // the Mac went unnoticed until the next save or return to the app.
    passes.mockResolvedValue(done());
    longpoll = async () => {
      longpoll = hang;
      throw new CursorResetError("reset/");
    };
    await started();
    // The long-poll waits for the first pass to find the sign-in's account the binding's.
    await vi.advanceTimersByTimeAsync(5_100);
    expect(passes).toHaveBeenCalledTimes(2);
  });

  it("comes back to work left when the runner stops repeating", async () => {
    passes.mockResolvedValue(done(true));
    const { sync } = await started();
    await vi.advanceTimersByTimeAsync(0);
    expect(passes).toHaveBeenCalledTimes(4); // one, then three repeats
    expect(sync.status.status().state).toBe("waiting");
    passes.mockResolvedValue(done());
    await vi.advanceTimersByTimeAsync(15_000);
    expect(passes).toHaveBeenCalledTimes(5);
    expect(sync.status.status().state).toBe("synced");
  });

  it("counts a failed pass once, however many requests waited on it", async () => {
    const passGate = gate();
    const { sync } = await started();
    sync.localChanged();
    await vi.advanceTimersByTimeAsync(1500);
    fire("appStateChange", { isActive: true });
    await passGate.end(() => {
      throw new Error("odd");
    });
    expect(passes).toHaveBeenCalledTimes(1);
    expect(sync.status.status().problems).toEqual([]);
    for (let i = 1; i < FAILING_AFTER; i++) {
      await vi.advanceTimersByTimeAsync(15_000);
      await passGate.end(() => {
        throw new Error("odd");
      });
    }
    expect(passes).toHaveBeenCalledTimes(FAILING_AFTER);
    expect(sync.status.status().problems).toEqual([{ kind: "failing", message: "odd" }]);
  });

  it("waits as long as Dropbox asks before trying again", async () => {
    passes.mockRejectedValueOnce(new DropboxHttpError(429, "too_many_requests/", 30));
    passes.mockResolvedValue(done());
    const { sync } = await started();
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.status.status().state).toBe("offline");
    await vi.advanceTimersByTimeAsync(15_000);
    expect(passes).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(passes).toHaveBeenCalledTimes(2);
    expect(sync.status.status().state).toBe("synced");
  });

  // A pass that cannot move the saved cursor (signed out, the phone full,
  // Dropbox's wait) left the long-poll answering at once, over and over.
  it("pauses the long-poll while passes cannot move the cursor", async () => {
    passes.mockRejectedValue(new Error("the phone is full"));
    let polls = 0;
    longpoll = async () => {
      polls++;
      if (polls >= 50) return hang(); // the old loop's spin, stopped for the test
      return { changes: true, backoff: null };
    };
    await started();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(polls).toBeLessThan(5);
  });

  it("holds saves, returns and reconnects to Dropbox's wait; a tap is the person's", async () => {
    passes.mockRejectedValueOnce(new DropboxHttpError(429, "too_many_requests/", 30));
    passes.mockResolvedValue(done());
    const { sync } = await started();
    await vi.advanceTimersByTimeAsync(0);
    sync.localChanged();
    await vi.advanceTimersByTimeAsync(1500);
    fire("appStateChange", { isActive: true });
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(passes).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(passes).toHaveBeenCalledTimes(2);

    passes.mockRejectedValueOnce(new DropboxHttpError(429, "too_many_requests/", 30));
    sync.syncNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(passes).toHaveBeenCalledTimes(3);
    sync.syncNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(passes).toHaveBeenCalledTimes(4);
  });

  it("hands the pass the account check to wait on, so both ask Dropbox together", async () => {
    passes.mockResolvedValue(done());
    await started();
    await vi.advanceTimersByTimeAsync(0);
    expect(checksHanded).toEqual([true]);
    expect(passes).toHaveBeenCalledOnce();
  });

  it("settles a binding with no account before its pass starts: the binding is written first", async () => {
    passes.mockResolvedValue(done());
    const { files } = await started(undefined, undefined, { folder: "Personal" });
    await vi.advanceTimersByTimeAsync(0);
    expect(checksHanded).toEqual([false]);
    expect(await readBinding(files)).toEqual(BOUND_TO_A);
  });

  it("starts no pass's work for another account's sign-in, and says whose it is", async () => {
    passes.mockResolvedValue(done());
    const { sync } = await started({ refreshToken: "theirs", accountId: "dbid:A" });
    await vi.advanceTimersByTimeAsync(0);
    expect(checksHanded).toEqual([true]);
    expect(passes).not.toHaveBeenCalled();
    expect(sync.status.status().problems).toEqual([{ kind: "other-account" }]);
  });

  it("learns a binding's account before its first pass, once Dropbox can be reached", async () => {
    dropboxReachable = false;
    passes.mockResolvedValue(done());
    const { files, sync } = await started(undefined, undefined, { folder: "Personal" });
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.status.status().state).toBe("offline");
    expect(passes).not.toHaveBeenCalled();
    expect(await readBinding(files)).toEqual({ folder: "Personal" });
    dropboxReachable = true;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await readBinding(files)).toEqual(BOUND_TO_A);
    expect(passes).toHaveBeenCalledOnce();
  });
});

describe("signing in again", () => {
  async function signedOut(...args: Parameters<typeof started>) {
    passes.mockRejectedValueOnce(new DropboxHttpError(400, '{"error": "invalid_grant"}', null));
    const env = await started(...args);
    await vi.advanceTimersByTimeAsync(0);
    expect(env.sync.status.status().problems).toEqual([{ kind: "signed-out" }]);
    return env;
  }

  it("doesn't retry a dead sign-in on a timer", async () => {
    await signedOut();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(passes).toHaveBeenCalledTimes(1);
  });

  it("swaps the token in the one worker, never starting a second", async () => {
    const { files, sync } = await signedOut();
    passes.mockResolvedValue(done());
    exchangeCode.mockResolvedValue({ refreshToken: "new", accountId: "dbid:A" });
    dropboxAnswers(files);
    const appStateListeners = () =>
      vi.mocked(App.addListener).mock.calls.filter(([event]) => event === "appStateChange").length;
    expect(appStateListeners()).toBe(1);
    const attempt = sync.signInAgain();
    await vi.advanceTimersByTimeAsync(0);
    await attempt;
    await vi.advanceTimersByTimeAsync(0);
    expect(appStateListeners()).toBe(1);
    expect(windowListeners.filter(([type]) => type === "online")).toHaveLength(1);
    expect(tokensUsed).toEqual(["access-for-old", "access-for-new"]);
    expect(sync.status.status()).toMatchObject({ state: "synced", problems: [] });
    expect(decode(await files.read("state/dropbox.json"))).toEqual({
      refreshToken: "new",
      accountId: "dbid:A",
    });
    // The sign-in's own listeners are gone.
    expect(listeners.get("appUrlOpen")?.size ?? 0).toBe(0);
    expect(listeners.get("resume")?.size ?? 0).toBe(0);
  });

  it("refuses another Dropbox account, keeping the sign-in it had", async () => {
    const { files, sync } = await signedOut();
    exchangeCode.mockResolvedValue({ refreshToken: "theirs", accountId: "dbid:B" });
    dropboxAnswers(files);
    const attempt = expect(sync.signInAgain()).rejects.toMatchObject({
      problem: { kind: "other-account" },
    });
    await vi.advanceTimersByTimeAsync(0);
    await attempt;
    // The kept sign-in is still the dead one: both are said.
    expect(sync.status.status().problems).toEqual([
      { kind: "other-account" },
      { kind: "signed-out" },
    ]);
    expect(decode(await files.read("state/dropbox.json")).refreshToken).toBe("old");
    expect(passes).toHaveBeenCalledTimes(1);
    // The kept sign-in syncs a save; the warning stays…
    passes.mockResolvedValue(done());
    sync.localChanged();
    await vi.advanceTimersByTimeAsync(1500);
    expect(passes).toHaveBeenCalledTimes(2);
    expect(sync.status.status().problems).toEqual([{ kind: "other-account" }]);
    // …until the right account signs in.
    exchangeCode.mockResolvedValue({ refreshToken: "new", accountId: "dbid:A" });
    const again = sync.signInAgain();
    await vi.advanceTimersByTimeAsync(0);
    await again;
    expect(sync.status.status().problems).toEqual([]);
  });

  it("reads a damaged sign-in as signed out, reaching nothing, and takes only the binding's account", async () => {
    const { files, sync } = await started('{"refreshTo');
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.status.status()).toMatchObject({
      state: "problem",
      problems: [{ kind: "signed-out" }],
    });
    expect(passes).not.toHaveBeenCalled();
    expect(await readSecrets(files)).toBeNull();

    dropboxAnswers(files);
    exchangeCode.mockResolvedValue({ refreshToken: "theirs", accountId: "dbid:B" });
    const other = expect(sync.signInAgain()).rejects.toThrow("other-account");
    await vi.advanceTimersByTimeAsync(0);
    await other;
    expect(await readSecrets(files)).toBeNull();
    expect(passes).not.toHaveBeenCalled();

    passes.mockResolvedValue(done());
    exchangeCode.mockResolvedValue({ refreshToken: "new", accountId: "dbid:A" });
    const own = sync.signInAgain();
    await vi.advanceTimersByTimeAsync(0);
    await own;
    expect(await readSecrets(files)).toEqual({ refreshToken: "new", accountId: "dbid:A" });
    expect(sync.status.status()).toMatchObject({ state: "synced", problems: [] });
  });

  describe("a binding made before accounts were bound", () => {
    async function signInAs(refreshToken: string, accountId: string, record = SYNCED_ONE) {
      // Signed out before its account was learnt: the binding still has none.
      const env = await started(null, record, { folder: "Personal" });
      passes.mockResolvedValue(done());
      exchangeCode.mockResolvedValue({ refreshToken, accountId });
      dropboxAnswers(env.files);
      const attempt = env.sync.signInAgain().catch((error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(0);
      return { ...env, refusal: await attempt };
    }

    it("refuses an account that holds none of the notes it synced", async () => {
      const { files, sync, refusal } = await signInAs("theirs", "dbid:B");
      expect(refusal).toBe("other-account");
      expect(sync.status.status().problems).toEqual([
        { kind: "other-account" },
        { kind: "signed-out" },
      ]);
      expect(await readSecrets(files)).toBeNull();
      expect(passes).not.toHaveBeenCalled();
    });

    it("takes the account that holds them, and binds it", async () => {
      const { files } = await signInAs("new", "dbid:A");
      expect(await readSecrets(files)).toEqual({ refreshToken: "new", accountId: "dbid:A" });
      expect(await readBinding(files)).toEqual(BOUND_TO_A);
      expect(passes).toHaveBeenCalledOnce();
    });

    it("takes any account while nothing has synced, and binds it", async () => {
      const { files } = await signInAs("theirs", "dbid:B", null as never);
      expect(await readSecrets(files)).toEqual({ refreshToken: "theirs", accountId: "dbid:B" });
      expect(await readBinding(files)).toEqual({ folder: "Personal", accountId: "dbid:B" });
    });
  });

  it("treats coming back without an answer as cancelled, changing nothing", async () => {
    const { files, sync } = await signedOut();
    const attempt = sync.signInAgain();
    const failed = expect(attempt).rejects.toMatchObject({ name: "SignInCancelled" });
    await vi.advanceTimersByTimeAsync(0);
    fire("resume");
    await vi.advanceTimersByTimeAsync(2000);
    await failed;
    expect(await files.read("state/sign-in.json")).toBeNull();
    expect(decode(await files.read("state/dropbox.json")).refreshToken).toBe("old");
    expect(sync.status.status().problems).toEqual([{ kind: "signed-out" }]);
    expect(listeners.get("appUrlOpen")?.size ?? 0).toBe(0);
  });

  it("treats Dropbox's own Cancel button as cancelled too", async () => {
    const { files, sync } = await signedOut();
    browserOpen.mockImplementation(async () => {
      const { state } = decode(await files.read("state/sign-in.json"));
      const refused = "error=access_denied&error_description=The+user+chose+not+to";
      setTimeout(() => fire("appUrlOpen", { url: `boojynotes://oauth?${refused}&state=${state}` }));
    });
    const failed = expect(sync.signInAgain()).rejects.toMatchObject({ name: "SignInCancelled" });
    await vi.advanceTimersByTimeAsync(0);
    await failed;
    expect(await files.read("state/sign-in.json")).toBeNull();
    expect(decode(await files.read("state/dropbox.json")).refreshToken).toBe("old");
  });

  it("waits a moment after coming back, for Dropbox's answer to arrive", async () => {
    const { files, sync } = await signedOut();
    passes.mockResolvedValue(done());
    exchangeCode.mockResolvedValue({ refreshToken: "new", accountId: "dbid:A" });
    browserOpen.mockImplementation(async () => {
      const { state } = decode(await files.read("state/sign-in.json"));
      setTimeout(() => fire("resume"), 0);
      setTimeout(
        () => fire("appUrlOpen", { url: `boojynotes://oauth?code=c&state=${state}` }),
        500,
      );
    });
    const attempt = sync.signInAgain();
    await vi.advanceTimersByTimeAsync(3000);
    await attempt;
    expect(decode(await files.read("state/dropbox.json")).refreshToken).toBe("new");
  });
});

describe("with no Dropbox connected", () => {
  it("is off and reaches nothing, whatever happens on the phone", async () => {
    let polls = 0;
    longpoll = async () => {
      polls++;
      return hang();
    };
    // A sign-in and record left behind count for nothing without a binding.
    const { sync } = await started(undefined, undefined, null);
    sync.localChanged();
    fire("appStateChange", { isActive: true });
    window.dispatchEvent(new Event("online"));
    sync.syncNow();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(sync.status.status()).toEqual({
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
    expect(remotes).toHaveLength(0);
    expect(passes).not.toHaveBeenCalled();
    expect(polls).toBe(0);
  });
});

describe("connecting", () => {
  async function connect(
    files = memoryFiles(),
    fresh = { refreshToken: "new", accountId: "dbid:A" },
    choose: (folders: string[]) => Promise<string | null> = async () => "Personal",
    taken: TakenFolder[] = [],
    confirm: ConnectQuestions["confirm"] = async () => "connect",
  ) {
    const sync = createPhoneSync(files, storeOn(files), { taken: async () => taken });
    await sync.start();
    passes.mockResolvedValue(done());
    exchangeCode.mockResolvedValue(fresh);
    dropboxAnswers(files);
    const attempt = sync.connect({ folder: choose, confirm });
    attempt.catch(() => {}); // asserted by the test, after it settles
    await vi.advanceTimersByTimeAsync(0);
    return { files, sync, attempt };
  }

  it("left from the app while it waits, cancels at once, keeps nothing and hears no late answer", async () => {
    const files = memoryFiles();
    const sync = createPhoneSync(files, storeOn(files));
    await sync.start();
    const confirm = vi.fn(async () => "connect" as const);
    const leave = new AbortController();
    const attempt = sync.connect({ folder: async () => "", confirm }, leave.signal);
    const failed = expect(attempt).rejects.toMatchObject({ name: "SignInCancelled" });
    await vi.advanceTimersByTimeAsync(0);
    expect(listeners.get("appUrlOpen")?.size).toBe(1);
    leave.abort();
    await failed;
    await vi.advanceTimersByTimeAsync(0);
    expect(listeners.get("appUrlOpen")?.size ?? 0).toBe(0);
    expect(await files.read("state/sign-in.json")).toBeNull();
    expect(await readBinding(files)).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
  });

  // Someone new has nothing to choose between: their notes are the app folder itself.
  it("binds the app folder itself, asking nothing, while Dropbox holds no folder there", async () => {
    const choose = vi.fn(async () => "Never");
    const { files, sync, attempt } = await connect(memoryFiles(), undefined, choose);
    await attempt;
    expect(choose).not.toHaveBeenCalled();
    expect(await readBinding(files)).toEqual({ folder: "", accountId: "dbid:A" });
    expect(remotes.at(-1)?.root).toBe("");
    expect(sync.status.status()).toMatchObject({ state: "synced", folder: "" });
    // The next start syncs the same place.
    remotes.length = 0;
    await createPhoneSync(files, storeOn(files)).start();
    expect(remotes.map((r) => r.root)).toEqual([""]);
  });

  it("asks which folder when Dropbox holds some, and binds the one chosen", async () => {
    appFolders = ["Personal", "Work"];
    const choose = vi.fn(async () => "Work");
    const { files, attempt } = await connect(memoryFiles(), undefined, choose);
    await attempt;
    expect(choose).toHaveBeenCalledWith(["Personal", "Work"], [], "alex@example.com");
    expect(await readBinding(files)).toEqual({ folder: "Work", accountId: "dbid:A" });
    expect(remotes.at(-1)?.root).toBe("/Work");
  });

  // Another app's settings and the pictures' store are no one's notes.
  it("offers no hidden folder and no attachments, and asks nothing when there are only those", async () => {
    appFolders = [".obsidian", "attachments", "Personal"];
    const choose = vi.fn(async () => "Personal");
    await (await connect(memoryFiles(), undefined, choose)).attempt;
    expect(choose).toHaveBeenCalledWith(["Personal"], [], "alex@example.com");
    appFolders = [".obsidian", "attachments"];
    choose.mockClear();
    const only = await connect(memoryFiles(), undefined, choose);
    await only.attempt;
    expect(choose).not.toHaveBeenCalled();
    expect((await readBinding(only.files))?.folder).toBe("");
  });

  it("takes the app folder itself when that is the choice", async () => {
    appFolders = ["Personal"];
    const { files, attempt } = await connect(memoryFiles(), undefined, async () => "");
    await attempt;
    expect(await readBinding(files)).toEqual({ folder: "", accountId: "dbid:A" });
  });

  // The first pass makes a folder Dropbox doesn't hold yet (syncRecord's discover).
  it("binds a new name, and an existing folder under the spelling Dropbox holds", async () => {
    appFolders = ["Personal"];
    const made = await connect(memoryFiles(), undefined, async () => "  Recipes ");
    await made.attempt;
    expect((await readBinding(made.files))?.folder).toBe("Recipes");
    const same = await connect(memoryFiles(), undefined, async () => "personal");
    await same.attempt;
    expect((await readBinding(same.files))?.folder).toBe("Personal");
  });

  it("refuses a name that is no single folder, connecting nothing", async () => {
    appFolders = ["Personal"];
    for (const name of ["a/b", "a\\b", "..", "   ", ".obsidian", "Attachments"]) {
      const { files, sync, attempt } = await connect(memoryFiles(), undefined, async () => name);
      await expect(attempt).rejects.toThrow(/folder name/);
      expect(await readBinding(files)).toBeNull();
      expect(await readSecrets(files)).toBeNull();
      expect(sync.status.status().state).toBe("off");
    }
  });

  // Two locations over one Dropbox folder would each read the other's notes as its own.
  describe("with another storage location on the phone syncing with Dropbox", () => {
    const TEAM = [{ folder: "Team", accountId: "dbid:A" }];
    // The other's folder may not be in Dropbox yet (its first pass makes it).
    it("asks even when Dropbox holds no folder: the app folder itself is not free to take", async () => {
      const choose = vi.fn(async () => "Journal");
      const { files, attempt } = await connect(memoryFiles(), undefined, choose, TEAM);
      await attempt;
      expect(choose).toHaveBeenCalledWith([], ["Team"], "alex@example.com");
      expect((await readBinding(files))?.folder).toBe("Journal");
    });

    it("leaves a folder of the same name in another account's Dropbox free", async () => {
      const elsewhere = [{ folder: "Team", accountId: "dbid:B" }];
      const choose = vi.fn(async () => "Team");
      appFolders = ["Team"];
      const { files, attempt } = await connect(memoryFiles(), undefined, choose, elsewhere);
      await attempt;
      expect(choose).toHaveBeenCalledWith(["Team"], [], "alex@example.com");
      expect((await readBinding(files))?.folder).toBe("Team");
    });

    it("takes one whose account isn't known for this one's", async () => {
      appFolders = ["Team"];
      const { attempt } = await connect(memoryFiles(), undefined, async () => "Team", [
        { folder: "Team" },
      ]);
      await expect(attempt).rejects.toThrow(/Another storage location/);
    });

    it("has no folder free while the other one syncs with the app folder itself", async () => {
      const { files, attempt } = await connect(memoryFiles(), undefined, async () => "Journal", [
        { folder: "", accountId: "dbid:A" },
      ]);
      await expect(attempt).rejects.toThrow(/Another storage location/);
      expect(await readBinding(files)).toBeNull();
    });

    it("refuses the folder the other one syncs with, and the app folder around it", async () => {
      appFolders = ["Team", "Mine"];
      for (const choice of ["team", ""]) {
        const { files, sync, attempt } = await connect(
          memoryFiles(),
          undefined,
          async () => choice,
          TEAM,
        );
        await expect(attempt).rejects.toThrow(/Another storage location/);
        expect(await readBinding(files)).toBeNull();
        expect(await readSecrets(files)).toBeNull();
        expect(sync.status.status().state).toBe("off");
      }
      const free = await connect(memoryFiles(), undefined, async () => "Mine", TEAM);
      await free.attempt;
      expect((await readBinding(free.files))?.folder).toBe("Mine");
    });
  });

  it("connects nothing when the choice is cancelled: no sign-in kept, no pass", async () => {
    appFolders = ["Personal"];
    const { files, sync, attempt } = await connect(memoryFiles(), undefined, async () => null);
    await expect(attempt).rejects.toMatchObject({ name: "SignInCancelled" });
    expect(await readBinding(files)).toBeNull();
    expect(await readSecrets(files)).toBeNull();
    expect(passes).not.toHaveBeenCalled();
    expect(sync.status.status().state).toBe("off");
  });

  // The browser may be signed in to someone else's Dropbox: the person sees whose before anything moves.
  describe("asks for a last word, showing the account and the folder", () => {
    const kept = async (files: ReturnType<typeof memoryFiles>) =>
      Promise.all(
        [RECORD, BINDING, ABOUT, SECRETS].map(async (path) => decode(await files.read(path))),
      );

    it("always, even when the app folder itself was the only one there", async () => {
      const files = memoryFiles();
      await holding(files, { secrets: null, binding: null });
      const before = await kept(files);
      let answer = (_: "connect") => {};
      const confirm = vi.fn((_: ConnectPlan) => new Promise<"connect">((done) => (answer = done)));
      const { sync, attempt } = await connect(files, undefined, undefined, [], confirm);
      expect(confirm.mock.calls).toEqual([
        [{ account: "alex@example.com", folder: "", contents: expect.any(Promise) }],
      ]);
      // Waiting, however long: nothing kept, forgotten or synced, and no change goes up.
      sync.localChanged();
      fire("appStateChange", { isActive: true });
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(await kept(files)).toEqual(before);
      expect(passes).not.toHaveBeenCalled();
      expect(sync.status.status().state).toBe("off");
      answer("connect");
      await attempt;
      await vi.advanceTimersByTimeAsync(0);
      expect(passes).toHaveBeenCalledOnce();
      expect(sync.status.status()).toMatchObject({ state: "synced", account: "alex@example.com" });
    });

    describe("with what the two folders hold", () => {
      const planned = async () => {
        appFolders = ["Personal", "Work"];
        let plan: ConnectPlan | undefined;
        const files = memoryFiles();
        const { attempt } = await connect(files, undefined, undefined, [], async (given) => {
          plan = given;
          await given.contents;
          return null;
        });
        return { plan: plan as ConnectPlan, files, attempt };
      };

      it("looks in the folder chosen, keeping nothing", async () => {
        const asked: string[] = [];
        inDropbox = async (root) => {
          asked.push(root);
          return true;
        };
        const { plan, files, attempt } = await planned();
        await expect(attempt).rejects.toMatchObject({ name: "SignInCancelled" });
        expect(await plan.contents).toEqual({ here: false, dropbox: true });
        expect(asked).toEqual(["/Personal"]);
        expect(await kept(files)).toEqual([null, null, null, null]);
      });

      it("knows nothing of a side that fails, which stops no connect", async () => {
        onPhone = async () => true;
        inDropbox = async () => {
          throw new TypeError("Failed to fetch");
        };
        const { plan } = await planned();
        expect(await plan.contents).toEqual({ here: true, dropbox: null });
      });

      it("gives up on a side that never answers", async () => {
        inDropbox = () => new Promise(() => {});
        const { plan } = await planned();
        await vi.advanceTimersByTimeAsync(LOOK_MS);
        expect(await plan.contents).toEqual({ here: false, dropbox: null });
      });
    });

    it("names the folder chosen, as Dropbox spells it", async () => {
      appFolders = ["Personal"];
      const confirm = vi.fn(async (_: ConnectPlan) => "connect" as const);
      const { attempt } = await connect(
        memoryFiles(),
        undefined,
        async () => "personal",
        [],
        confirm,
      );
      await attempt;
      expect(confirm.mock.calls[0][0].folder).toBe("Personal");
    });

    it("changes nothing when it is cancelled, and a restart is still unconnected", async () => {
      const files = memoryFiles();
      await holding(files, { secrets: null, binding: null });
      const before = await kept(files);
      const { sync, attempt } = await connect(files, undefined, undefined, [], async () => null);
      await expect(attempt).rejects.toMatchObject({ name: "SignInCancelled" });
      expect(await kept(files)).toEqual(before);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(passes).not.toHaveBeenCalled();
      expect(sync.status.status().state).toBe("off");
      const again = createPhoneSync(files, storeOn(files));
      await again.start();
      expect(again.status.status().state).toBe("off");
    });

    it("signs in again for another account, asking Dropbox who, and keeps only the one agreed to", async () => {
      const files = memoryFiles();
      const confirm = vi
        .fn(async (_: ConnectPlan) => "connect" as "connect" | "other-account")
        .mockImplementationOnce(async () => {
          exchangeCode.mockResolvedValue({ refreshToken: "new", accountId: "dbid:A" });
          return "other-account";
        });
      const theirs = { refreshToken: "theirs", accountId: "dbid:B" };
      const { attempt } = await connect(files, theirs, undefined, [], confirm);
      await vi.advanceTimersByTimeAsync(10); // Dropbox's second answer
      await attempt;
      expect(confirm.mock.calls.map(([plan]) => plan.account)).toEqual([
        "sam@example.com",
        "alex@example.com",
      ]);
      const forced = browserOpen.mock.calls.map(([{ url }]) =>
        new URL(url).searchParams.get("force_reauthentication"),
      );
      expect(forced).toEqual([null, "true"]);
      expect(await readConnection(files)).toMatchObject({
        accountId: "dbid:A",
        email: "alex@example.com",
      });
      expect(await readSecrets(files)).toMatchObject({ refreshToken: "new" });
    });

    it("leaves nothing connected when the second sign-in is closed", async () => {
      const files = memoryFiles();
      const { attempt } = await connect(files, undefined, undefined, [], async () => {
        browserOpen.mockImplementation(async () => {
          setTimeout(() => fire("resume"), 0);
        });
        return "other-account";
      });
      await vi.advanceTimersByTimeAsync(5000);
      await expect(attempt).rejects.toMatchObject({ name: "SignInCancelled" });
      expect(await kept(files)).toEqual([null, null, null, null]);
    });

    // Without the account there is nothing to show, and so nothing to agree to.
    it("connects nothing when Dropbox can't say whose account it is, or says two things", async () => {
      dropboxReachable = false;
      const confirm = vi.fn(async () => "connect" as const);
      const offline = await connect(memoryFiles(), undefined, undefined, [], confirm);
      await expect(offline.attempt).rejects.toThrow(/fetch/);
      dropboxReachable = true;
      const mixed = { refreshToken: "theirs", accountId: "dbid:A" };
      const other = await connect(memoryFiles(), mixed, undefined, [], confirm);
      await expect(other.attempt).rejects.toThrow(/which account/);
      expect(confirm).not.toHaveBeenCalled();
      expect(await kept(other.files)).toEqual([null, null, null, null]);
    });
  });

  it("binds the folder to the account signed in, and syncs from no record so both sides merge", async () => {
    appFolders = ["Personal"];
    const files = memoryFiles();
    // A record left by a binding that didn't last.
    await holding(files, { secrets: null, binding: null });
    const { sync, attempt } = await connect(files);
    await attempt;
    expect(await readBinding(files)).toEqual(BOUND_TO_A);
    expect(await readSecrets(files)).toEqual({ refreshToken: "new", accountId: "dbid:A" });
    expect(await files.read(RECORD)).toBeNull();
    expect(passes).toHaveBeenCalledOnce();
    expect(sync.status.status()).toMatchObject({ state: "synced", folder: "Personal" });
  });

  it("leaves the notes unconnected when cut short before the binding is written", async () => {
    const files = memoryFiles({ failOn: (op, path) => op === "write" && path === BINDING });
    const { attempt } = await connect(files);
    await expect(attempt).rejects.toThrow(/killed/);
    expect(passes).not.toHaveBeenCalled();
    // The next start: the sign-in left behind reaches nothing.
    remotes.length = 0;
    const again = createPhoneSync(files, storeOn(files));
    await again.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(again.status.status().state).toBe("off");
    expect(remotes).toHaveLength(0);
    expect(passes).not.toHaveBeenCalled();
  });

  it("changes nothing when the page is closed", async () => {
    const files = memoryFiles();
    const sync = createPhoneSync(files, storeOn(files));
    await sync.start();
    const attempt = sync.connect({ folder: async () => "", confirm: async () => "connect" });
    const failed = expect(attempt).rejects.toMatchObject({ name: "SignInCancelled" });
    await vi.advanceTimersByTimeAsync(0);
    fire("resume");
    await vi.advanceTimersByTimeAsync(2000);
    await failed;
    expect(await readBinding(files)).toBeNull();
    expect(sync.status.status().state).toBe("off");
  });
});

describe("disconnecting", () => {
  it("keeps every note and forgets the record, then the binding, then the sign-in", async () => {
    passes.mockResolvedValue(done());
    const files = memoryFiles();
    await files.write("vault/A.md", new TextEncoder().encode("alpha"));
    const removed: string[] = [];
    const remove = files.remove;
    files.remove = async (path) => {
      removed.push(path);
      return remove(path);
    };
    const { sync } = await started(undefined, undefined, undefined, files);
    await vi.advanceTimersByTimeAsync(0);
    await sync.disconnect();
    expect(removed).toEqual([RECORD, BINDING, ABOUT, SECRETS]);
    expect(new TextDecoder().decode((await files.read("vault/A.md")) as Uint8Array)).toBe("alpha");
    expect(sync.status.status()).toEqual({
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
    // Nothing goes up after it.
    sync.localChanged();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(passes).toHaveBeenCalledOnce();
  });

  it("waits out a pass under way before forgetting what it knew", async () => {
    const passGate = gate();
    const { files, sync } = await started();
    let finished = false;
    const leaving = sync.disconnect().then(() => {
      finished = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(finished).toBe(false);
    expect(await files.read(RECORD)).not.toBeNull();
    await passGate.end();
    await leaving;
    expect(await files.read(RECORD)).toBeNull();
  });

  it("cut short after the record, stays connected from no record: the next pass merges", async () => {
    passes.mockResolvedValue(done());
    const files = memoryFiles({ failOn: (op, path) => op === "remove" && path === BINDING });
    const { sync } = await started(undefined, undefined, undefined, files);
    await vi.advanceTimersByTimeAsync(0);
    await expect(sync.disconnect()).rejects.toThrow(/killed/);
    await vi.advanceTimersByTimeAsync(0);
    expect(await files.read(RECORD)).toBeNull();
    expect(sync.status.status()).toMatchObject({ state: "synced", folder: "Personal" });
    expect(passes).toHaveBeenCalledTimes(2);
    // Asked again, it finishes.
    await sync.disconnect();
    expect(await readBinding(files)).toBeNull();
    expect(sync.status.status().state).toBe("off");
  });

  it("cut short after the binding, starts unconnected, the sign-in left reaching nothing", async () => {
    passes.mockResolvedValue(done());
    const files = memoryFiles({ failOn: (op, path) => op === "remove" && path === SECRETS });
    const { sync } = await started(undefined, undefined, undefined, files);
    await vi.advanceTimersByTimeAsync(0);
    await sync.disconnect();
    expect(sync.status.status().state).toBe("off");
    remotes.length = 0;
    const again = createPhoneSync(files, storeOn(files));
    await again.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(again.status.status().state).toBe("off");
    expect(remotes).toHaveLength(0);
    expect(passes).toHaveBeenCalledOnce();
  });
});

describe("the binding's account, before any file call", () => {
  it("stops a sign-in from another account, reaching no file and never retrying", async () => {
    let polls = 0;
    longpoll = async () => {
      polls++;
      return hang();
    };
    // Credentials left behind that claim A but are B's.
    const { sync } = await started({ refreshToken: "theirs", accountId: "dbid:A" });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(sync.status.status().problems).toEqual([{ kind: "other-account" }]);
    expect(passes).not.toHaveBeenCalled();
    expect(polls).toBe(0);
  });

  it("checks once per sign-in, not once per pass", async () => {
    passes.mockResolvedValue(done());
    const { sync } = await started();
    await vi.advanceTimersByTimeAsync(0);
    const lookups = remotes.length;
    sync.syncNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(passes).toHaveBeenCalledTimes(2);
    expect(remotes).toHaveLength(lookups);
  });
});

describe("what is kept to show about the account", () => {
  const ABOUT_A = {
    folder: "Personal",
    accountId: "dbid:A",
    email: "alex@example.com",
    lastSynced: 1000,
  };
  const withAbout = async (about: object | null) => {
    const files = memoryFiles();
    if (about) await files.write(ABOUT, encode(about));
    return files;
  };
  const settle = () => vi.advanceTimersByTimeAsync(0);

  // Every install from before this: bound already, with no email kept.
  it("learns the email of a connection made before, once the account has passed", async () => {
    passes.mockResolvedValue(done());
    for (const binding of [BOUND_TO_A, { folder: "Personal" }]) {
      const { files, sync } = await started(undefined, undefined, binding);
      await settle();
      expect(sync.status.status()).toMatchObject({ state: "synced", account: "alex@example.com" });
      expect(await readConnection(files)).toEqual({ ...ABOUT_A, lastSynced: Date.now() });
      expect(await readBinding(files)).toEqual(BOUND_TO_A);
    }
  });

  it("never lets another account's email replace the right one's", async () => {
    const files = await withAbout(ABOUT_A);
    const { sync } = await started({ refreshToken: "theirs" }, undefined, undefined, files);
    await settle();
    expect(sync.status.status()).toMatchObject({
      problems: [{ kind: "other-account" }],
      account: "alex@example.com",
      lastSynced: 1000,
    });
    // Nor does one refused at Sign in again.
    exchangeCode.mockResolvedValue({ refreshToken: "theirs", accountId: "dbid:B" });
    dropboxAnswers(files);
    const refused = expect(sync.signInAgain()).rejects.toThrow("other-account");
    await settle();
    await refused;
    expect(await readConnection(files)).toEqual(ABOUT_A);
    expect(await readBinding(files)).toEqual(BOUND_TO_A);
  });

  it("asks a binding with no account kept for nothing it can't prove", async () => {
    const { files, sync } = await started({ refreshToken: "theirs" }, undefined, {
      folder: "Personal",
    });
    await settle();
    expect(sync.status.status()).toMatchObject({
      problems: [{ kind: "other-account" }],
      account: null,
    });
    expect(await files.read(ABOUT)).toBeNull();
  });

  it("shows the account and the last sync offline, from a start that reached nothing", async () => {
    dropboxReachable = false;
    passes.mockRejectedValue(new TypeError("Failed to fetch"));
    const files = await withAbout(ABOUT_A);
    const { sync } = await started(undefined, undefined, undefined, files);
    await settle();
    expect(sync.status.status()).toMatchObject({
      state: "offline",
      account: "alex@example.com",
      lastSynced: 1000,
    });
    expect(await readConnection(files)).toEqual(ABOUT_A);
  });

  it("follows an email changed at Dropbox, and drops one no longer verified", async () => {
    passes.mockResolvedValue(done());
    for (const email of ["alex.new@example.com", null]) {
      alexEmail = email;
      const files = await withAbout(ABOUT_A);
      const { sync } = await started(undefined, undefined, undefined, files);
      await settle();
      // None verified is an answer of its own, never "not known".
      expect(sync.status.status().account).toBe(email ?? false);
      expect((await readConnection(files))?.email).toBe(email ?? false);
    }
  });

  it("asks at each sync for an email not verified yet, until there is one", async () => {
    passes.mockResolvedValue(done());
    alexEmail = null;
    const { files, sync } = await started();
    await settle();
    expect(sync.status.status()).toMatchObject({ state: "synced", account: false });

    // Out of reach for that one question: the sync is not failed by it.
    dropboxReachable = false;
    sync.syncNow();
    await settle();
    expect(sync.status.status()).toMatchObject({ state: "synced", account: false });
    dropboxReachable = true;

    alexEmail = "alex@example.com"; // verified, with the app still open
    sync.syncNow();
    await settle();
    expect(sync.status.status()).toMatchObject({ state: "synced", account: "alex@example.com" });
    expect(await readConnection(files)).toEqual({ ...ABOUT_A, lastSynced: Date.now() });

    const asked = accountAsks;
    sync.syncNow();
    await settle();
    expect(accountAsks).toBe(asked);
  });

  it("drops an email that answers after a disconnect", async () => {
    passes.mockResolvedValue(done());
    alexEmail = null;
    const { files, sync } = await started();
    await settle();
    alexEmail = "alex@example.com";
    sync.syncNow();
    await sync.disconnect();
    await settle();
    expect(sync.status.status()).toMatchObject({ state: "off", account: null });
    expect(await files.read(ABOUT)).toBeNull();
  });

  it("moves the last sync only for a pass that settled with nothing held back", async () => {
    const files = await withAbout(ABOUT_A);
    passes.mockResolvedValue({
      ...done(),
      attention: [{ kind: "too-large", path: "Trip.mov" }],
    } as PassResult);
    const { sync } = await started(undefined, undefined, undefined, files);
    await settle();
    passes.mockRejectedValue(new Error("odd"));
    sync.syncNow();
    await settle();
    expect(sync.status.status().lastSynced).toBe(1000);
    expect((await readConnection(files))?.lastSynced).toBe(1000);
    passes.mockResolvedValue(done());
    sync.syncNow();
    await settle();
    expect((await readConnection(files))?.lastSynced).toBe(Date.now());
  });

  it("keeps the last sync where it was while a save made during the pass is unsent", async () => {
    const files = await withAbout(ABOUT_A);
    const passGate = gate();
    const { sync } = await started(undefined, undefined, undefined, files);
    sync.localChanged();
    await passGate.end();
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.status.status().lastSynced).toBe(1000);
    expect((await readConnection(files))?.lastSynced).toBe(1000);
    // Its own pass that fails moves nothing either.
    await vi.advanceTimersByTimeAsync(1500);
    await passGate.end(() => {
      throw new TypeError("Failed to fetch");
    });
    expect((await readConnection(files))?.lastSynced).toBe(1000);
    await vi.advanceTimersByTimeAsync(15_000);
    await passGate.end();
    await vi.advanceTimersByTimeAsync(0);
    expect((await readConnection(files))?.lastSynced).toBe(Date.now());
  });

  it("goes with a disconnect, one cut short too, and none comes back from a pass that ended with it", async () => {
    const passGate = gate();
    const first = await started();
    const leaving = first.sync.disconnect();
    await passGate.end();
    await leaving;
    expect(await first.files.read(ABOUT)).toBeNull();

    // Cut short before it: the next start, unconnected, clears it.
    const left = await withAbout(ABOUT_A);
    await createPhoneSync(left, storeOn(left)).start();
    await settle();
    expect(await left.read(ABOUT)).toBeNull();
  });

  it("fails no sync when it can't be written", async () => {
    passes.mockResolvedValue(done());
    const files = memoryFiles({ failOn: (op, path) => op === "write" && path === ABOUT });
    const { sync } = await started(undefined, undefined, undefined, files);
    await settle();
    expect(sync.status.status()).toMatchObject({ state: "synced", account: "alex@example.com" });
  });

  // The folder chosen again may be empty: those notes have not synced.
  it("forgets the time alone when the notes folder was lost", async () => {
    const files = await withAbout(ABOUT_A);
    await files.write(BINDING, encode(BOUND_TO_A));
    await forgetLastSynced(files);
    expect(await readConnection(files)).toEqual({ ...ABOUT_A, lastSynced: null });
  });
});
