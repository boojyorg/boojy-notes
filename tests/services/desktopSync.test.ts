/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import { createDesktopSyncAPI } from "../../src/services/desktopSync";
import { createSyncStatus, SyncProblemError, type SyncStatus } from "../../src/sync/syncStatus";
import type { SyncOutcome, SyncQuestion } from "../../src/types/global";

const OFF = createSyncStatus().status();
const SYNCED: SyncStatus = { ...OFF, state: "synced", folder: "" };

/** The main process's end: its events are the test's to send, its answers the test's to give. */
function bridge() {
  const on = <T>() => {
    const heard = new Set<(value: T) => void>();
    return {
      send: (value: T) => {
        for (const listener of [...heard]) listener(value);
      },
      subscribe: (listener: (value: T) => void) => {
        heard.add(listener);
        return () => void heard.delete(listener);
      },
      heard,
    };
  };
  const status = on<SyncStatus>();
  const question = on<SyncQuestion>();
  const contents = on<{
    id: number;
    contents: { here: boolean | null; dropbox: boolean | null };
  }>();
  const first = Promise.withResolvers<SyncStatus>();
  const connected = Promise.withResolvers<SyncOutcome>();
  const answer = vi.fn(async (_id: number, _answer: string | null) => {});
  const leaveConnect = vi.fn(async () => connected.resolve(cancelled));
  const api = createDesktopSyncAPI({
    status: () => first.promise,
    onStatus: status.subscribe,
    onQuestion: question.subscribe,
    onContents: contents.subscribe,
    connect: () => connected.promise,
    answer,
    leaveConnect,
    openPage: vi.fn(async () => {}),
    disconnect: vi.fn(async () => ({ ok: true as const })),
    signInAgain: vi.fn(async () => problem),
    syncNow: vi.fn(async () => {}),
    answerHeld: vi.fn(async () => {}),
  });
  return { api, status, question, contents, first, connected, answer, leaveConnect };
}
const cancelled: SyncOutcome = { ok: false, reason: "SignInCancelled", message: "cancelled" };
const problem: SyncOutcome = {
  ok: false,
  reason: "Error",
  message: "other-account",
  problem: { kind: "other-account" },
};
const tick = () => new Promise((resolve) => setTimeout(resolve));

describe("the window's half of the desktop's sync", () => {
  it("is off until the main process answers, and never goes back to an older answer", async () => {
    const { api, status, first } = bridge();
    expect(api.status()).toEqual(OFF);
    const heard = vi.fn();
    api.subscribe(heard);
    status.send(SYNCED);
    first.resolve(OFF);
    await tick();
    expect(heard).toHaveBeenCalledExactlyOnceWith(SYNCED);
    expect(api.status()).toBe(SYNCED);
  });

  it("asks a connect's questions, answers each by its number, and stops listening after", async () => {
    const { api, question, contents, connected, answer } = bridge();
    const folder = vi.fn(async () => "Work");
    let found: unknown;
    const done = api.connect({
      folder,
      async confirm(plan) {
        found = await plan.contents;
        expect(plan).toMatchObject({ account: "a@example.com", folder: "Work" });
        return "connect";
      },
    });
    question.send({
      id: 1,
      kind: "folder",
      folders: ["Work"],
      taken: ["Team"],
      account: "a@example.com",
    });
    question.send({ id: 2, kind: "confirm", account: "a@example.com", folder: "Work" });
    contents.send({ id: 2, contents: { here: true, dropbox: null } });
    await tick();
    expect(folder).toHaveBeenCalledWith(["Work"], ["Team"], "a@example.com");
    expect(answer.mock.calls).toEqual([
      [1, "Work"],
      [2, "connect"],
    ]);
    expect(found).toEqual({ here: true, dropbox: null });
    connected.resolve({ ok: true });
    await done;
    expect(question.heard.size + contents.heard.size).toBe(0);
  });

  it("left, says so to the main process and asks nothing more", async () => {
    const { api, question, leaveConnect } = bridge();
    const folder = vi.fn(async () => "");
    const leave = new AbortController();
    const done = api.connect({ folder, confirm: async () => null }, leave.signal);
    leave.abort();
    question.send({ id: 1, kind: "folder", folders: [], taken: [], account: null });
    await expect(done).rejects.toMatchObject({ name: "SignInCancelled" });
    expect(leaveConnect).toHaveBeenCalledOnce();
    expect(folder).not.toHaveBeenCalled();
  });

  it("gives a failure back as the error it was, by which its words are chosen", async () => {
    await expect(bridge().api.signInAgain()).rejects.toBeInstanceOf(SyncProblemError);
    const ask = { folder: async () => null, confirm: async () => null };
    const offline = bridge();
    offline.connected.resolve({ ok: false, reason: "TypeError", message: "Failed to fetch: x" });
    await expect(offline.api.connect(ask)).rejects.toBeInstanceOf(TypeError);
    const inside = bridge();
    inside.connected.resolve({ ok: false, reason: "InsideDropboxError", message: "…" });
    await expect(inside.api.connect(ask)).rejects.toMatchObject({ name: "InsideDropboxError" });
  });
});
