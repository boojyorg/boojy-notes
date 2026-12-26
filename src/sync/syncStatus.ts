import { DropboxHttpError } from "./dropboxClient";
import type { Attention, PassResult } from "./engine";
import { RemoteFolderMissingError } from "./types";

/**
 * What the phone shows about sync: off (no Dropbox connected), or one of four
 * states, and the problems that need a person. The runner's passes report here (`started`, `finished`,
 * `failed`) and saves report `changed`; the state is worked out from those,
 * never kept on its own, so it cannot drift from what happened.
 *
 * - **Synced** promises that everything has settled: no save waiting for its
 *   pass, no pass running or asking for another, no retry due, nothing held
 *   back. Before the first pass settles it is syncing, never assumed synced.
 * - **Offline**: Dropbox can't be reached (or is too busy to answer). Normal on
 *   a phone, so never a problem; it ends when a pass gets through.
 * - **A problem** stays until its own cause is gone. A file held back is
 *   reported by every pass that meets it, so a pass without it clears it. One
 *   that stops passes (signed out, no folder in Dropbox, a full Dropbox or
 *   phone, failing) clears only when a pass settles: then nothing is left unsent, so it no longer
 *   stands in the way.
 */

export type SyncState = "off" | "syncing" | "synced" | "offline" | "problem";

export type SyncProblem =
  | Attention
  | { kind: "signed-out" }
  /** Another account signed in: syncing it would read every note as deleted there. */
  | { kind: "other-account" }
  /** The folder the notes sync with ("" is Apps/Boojy Notes itself) is not in Dropbox. */
  | { kind: "folder-missing"; folder: string }
  | { kind: "dropbox-full" }
  | { kind: "phone-full" }
  /** `message` is the error's own, for the log and support; never shown. */
  | { kind: "failing"; message: string };

export interface SyncStatus {
  state: SyncState;
  /** The Dropbox folder the notes sync with; null while none is connected. */
  folder: string | null;
  /**
   * The email of the account the notes sync with, for people to read; null
   * until Dropbox has said it, once the account is known to be the right one.
   */
  account: string | null;
  /** When a pass last settled with nothing held back (ms), this time the app is open or an earlier one; null if none did. */
  lastSynced: number | null;
  problems: SyncProblem[];
  /** How far the pass under way is through the files that differ; null when none do. */
  progress: { done: number; total: number } | null;
}

/** What a failed pass means, and when to try again (null: not until asked). */
export type FailureMeaning =
  | { offline: true; retryAfterMs: number | null }
  | { problem: SyncProblem }
  | { other: string };

/** A pass stopped before it reached Dropbox's files, for a reason a person must act on. */
export class SyncProblemError extends Error {
  constructor(readonly problem: SyncProblem) {
    super(problem.kind);
  }
}

/** Passes that fail for no reason we know, in a row, before it is a problem. */
export const FAILING_AFTER = 3;

const message = (error: unknown) => (error as Error)?.message ?? String(error);

export function failureMeaning(error: unknown, folder = ""): FailureMeaning {
  if (error instanceof SyncProblemError) return { problem: error.problem };
  if (error instanceof RemoteFolderMissingError) {
    return { problem: { kind: "folder-missing", folder } };
  }
  if (error instanceof DropboxHttpError) {
    if (error.status === 401 || error.summary.includes("invalid_grant")) {
      return { problem: { kind: "signed-out" } };
    }
    if (error.summary.includes("insufficient_space")) return { problem: { kind: "dropbox-full" } };
    if (error.status === 429 || error.status >= 500) {
      return {
        offline: true,
        retryAfterMs: error.retryAfter === null ? null : error.retryAfter * 1000,
      };
    }
    return { other: message(error) };
  }
  // fetch's own failure: no network, or Dropbox out of reach.
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)) {
    return { offline: true, retryAfterMs: null };
  }
  if (/ENOSPC|no space left|not enough space|disk full/i.test(message(error))) {
    return { problem: { kind: "phone-full" } };
  }
  return { other: message(error) };
}

export function createSyncStatus({ now = Date.now } = {}) {
  let folder: string | null = null;
  let account: string | null = null;
  let pending = false;
  let running = false;
  let settled = false;
  let offline = false;
  let lastSynced: number | null = null;
  let held: Attention[] = [];
  let stopped: SyncProblem | null = null;
  /** A sign-in refused: passes go on with the kept one, so no pass ends it. */
  let refusal: SyncProblem | null = null;
  let failures = 0;
  let progress: SyncStatus["progress"] = null;
  const listeners = new Set<(status: SyncStatus) => void>();

  const status = (): SyncStatus => {
    if (folder === null) {
      return {
        state: "off",
        folder,
        account: null,
        lastSynced: null,
        problems: [],
        progress: null,
      };
    }
    // A refusal and a stop for the same cause are said once.
    const refused = refusal && refusal.kind !== stopped?.kind ? [refusal] : [];
    const problems = [...refused, ...(stopped ? [stopped] : []), ...held];
    const state: SyncState = problems.length
      ? "problem"
      : offline
        ? "offline"
        : running || pending || !settled
          ? "syncing"
          : "synced";
    return { state, folder, account, lastSynced, problems, progress };
  };
  /** Back to the start: nothing synced, sent, held or refused. */
  const reset = () => {
    pending = running = settled = offline = false;
    account = lastSynced = stopped = refusal = progress = null;
    held = [];
    failures = 0;
  };
  const emit = () => {
    const current = status();
    for (const listener of listeners) listener(current);
  };

  return {
    status,
    subscribe(listener: (status: SyncStatus) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /**
     * Syncing with `name` from now, from the start (the app opening, or a
     * connect); `known` is what earlier syncing left. A last sync shown is
     * never "synced": the state still waits for this start's first pass.
     */
    connected(name: string, known: { account?: string | null; lastSynced?: number | null } = {}) {
      reset();
      folder = name;
      account = known.account ?? null;
      lastSynced = known.lastSynced ?? null;
      emit();
    },
    /** No Dropbox any more: the notes are the phone's only. */
    disconnected() {
      reset();
      folder = null;
      emit();
    },
    /** Dropbox has said whose account it is, and it is the right one. */
    identified(email: string | null) {
      account = email;
      emit();
    },
    /** A save on the phone: unsent until a pass starts after it. */
    changed() {
      pending = true;
      emit();
    },
    started() {
      running = true;
      pending = false;
      progress = null;
      emit();
    },
    /** The pass under way has dealt with `done` of the `total` files that differ. */
    progress(done: number, total: number) {
      progress = { done, total };
      emit();
    },
    finished(result: PassResult) {
      running = false;
      progress = null;
      offline = false;
      failures = 0;
      held = result.attention;
      settled = !result.again;
      if (settled) {
        stopped = null;
        if (!held.length) lastSynced = now();
      }
      emit();
    },
    failed(error: unknown): FailureMeaning {
      running = false;
      progress = null;
      settled = false;
      const meaning = failureMeaning(error, folder ?? "");
      if ("offline" in meaning) offline = true;
      else if ("problem" in meaning) {
        offline = false;
        stopped = meaning.problem;
      } else {
        offline = false;
        failures++;
        if (failures >= FAILING_AFTER) stopped = { kind: "failing", message: meaning.other };
      }
      emit();
      return meaning;
    },
    /** A sign-in that can't be used (a different account) is a problem until the right one. */
    refused(problem: SyncProblem) {
      refusal = problem;
      emit();
    },
    /** The right sign-in, taken: a refusal before it is over. */
    accepted() {
      refusal = null;
      emit();
    },
  };
}

const some = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;
/** What waits for an answer: "88 notes", "88 notes and 1 other file", "2 files"; and the word for it after. */
export const heldFiles = ({ count, notes }: { count: number; notes: number }) =>
  !notes
    ? some(count, "file")
    : some(notes, "note") + (count > notes ? ` and ${some(count - notes, "other file")}` : "");
export const them = (count: number) => (count === 1 ? "it" : "them");

/**
 * What a problem says, and what the person can do about it here. It claims
 * only what the failure proves: never that the notes are safe, or that the
 * rest goes on.
 */
export function describeProblem(problem: SyncProblem): {
  text: string;
  action?: "sign-in" | "retry";
} {
  switch (problem.kind) {
    case "signed-out":
      return {
        text: "Dropbox sign-in has expired. Sign in again to keep syncing.",
        action: "sign-in",
      };
    case "other-account":
      return {
        text: "That's a different Dropbox account. Sign in with the one these notes came from.",
        action: "sign-in",
      };
    case "folder-missing":
      // No action: until the folder is back, trying again only fails again.
      return {
        text: `Dropbox can't find “${problem.folder || "Boojy Notes"}”, the folder these notes sync with. It may have been renamed, moved or deleted. Put it back or give it its old name on dropbox.com, then try again.`,
      };
    case "dropbox-full":
      return {
        text: "Your Dropbox is full, so changes can't be sent. Free up space in Dropbox.",
        action: "retry",
      };
    case "phone-full":
      return {
        text: "This phone is out of storage, so changes from Dropbox can't be saved. Free up space.",
        action: "retry",
      };
    case "failing":
      return {
        text: "Sync keeps failing, so changes may not be reaching your other devices. Try again, or close and reopen Boojy Notes.",
        action: "retry",
      };
    case "case":
      return {
        text: `${problem.paths.map((p) => `“${p}”`).join(" and ")} differ only in capitals, so Dropbox can't keep both. Rename one.`,
      };
    case "too-large":
      return {
        text: `“${problem.path}” is over 150 MB, and Dropbox won't take files that big. Make it smaller or move it out of the folder.`,
      };
    case "refused":
      return { text: `“${problem.path}” has a name Dropbox won't take. Rename it.` };
    case "unavailable":
      return {
        text: `Dropbox won't let this phone download “${problem.path}”, so it may be missing or out of date here. Check it on dropbox.com.`,
      };
    case "all-deleted":
      // No action here: the choice is two, one of them a removal, and Settings holds both.
      return {
        text: `Dropbox no longer has ${heldFiles(problem)} it synced with this phone. ${problem.count === 1 ? "It is still here. Put it" : "They are still here. Put them"} back or remove ${them(problem.count)} in Settings.`,
      };
    case "all-missing":
      return {
        text: `This phone no longer has ${heldFiles(problem)} it synced with Dropbox. ${problem.count === 1 ? "It is still in Dropbox. Bring it" : "They are still in Dropbox. Bring them"} back or delete ${them(problem.count)} in Settings.`,
      };
  }
}

/** One string per set of problems: a new set is news, the same set again is not. */
export const problemsKey = (problems: SyncProblem[]) =>
  problems.map((p) => JSON.stringify(p)).join("|");
