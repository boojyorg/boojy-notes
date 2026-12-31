import { DropboxHttpError } from "./dropboxClient";
import type { Attention, PassResult } from "./engine";
import { RemoteFolderMissingError, RemoteFullError } from "./types";

/**
 * What the phone shows about sync: off (no Dropbox connected), or one of five
 * states, and the problems that need a person. The runner's passes report here (`started`, `finished`,
 * `failed`) and saves report `changed`; the state is worked out from those,
 * never kept on its own, so it cannot drift from what happened.
 *
 * - **Synced** promises that everything has settled: no save waiting for its
 *   pass, no pass running or asking for another, no retry due, nothing held
 *   back. Before the first pass settles it is waiting, never assumed synced.
 * - **Waiting** and **syncing** are told apart by whether a pass is running: a
 *   save not yet sent, or a retry some seconds off, is no sync at work.
 * - **Offline**: Dropbox can't be reached (or is too busy to answer). Normal on
 *   a phone, so never a problem; it ends when a pass gets through.
 * - **A problem** stays until its own cause is gone. A file held back is
 *   reported by every pass that meets it, so a pass without it clears it. One
 *   that stops passes (signed out, no folder in Dropbox, a full Dropbox or
 *   phone, failing) clears only when a pass settles: then nothing is left unsent, so it no longer
 *   stands in the way.
 *
 * What the person asks for by hand (`asked`) is answered at once: `trying`
 * until the pass it asked for ends, and a question they answered gone from the
 * problems. The question is back if that pass ended without taking the answer.
 */

export type SyncState = "off" | "waiting" | "syncing" | "synced" | "offline" | "problem";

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
   * until Dropbox has said it, once the account is known to be the right one,
   * and false when it has said that none is verified.
   */
  account: string | false | null;
  /** When a pass last settled with nothing held back or left unsent (ms), this time the app is open or an earlier one; null if none did. */
  lastSynced: number | null;
  problems: SyncProblem[];
  /** How far the pass under way is through the files that differ; null when none do. */
  progress: { done: number; total: number } | null;
  /** A pass the person asked for is to come or under way. */
  trying: boolean;
  /** Dropbox could not be reached at the last try, also while a problem stands. */
  unreachable: boolean;
  /** The files kept in two versions since the app opened: `path`, and the phone's as `copyPath`. */
  kept: { path: string; copyPath: string }[];
}

/** One side having lost the synced files, which waits for an answer. */
type Question = "all-deleted" | "all-missing";
const isQuestion = (problem: SyncProblem) =>
  problem.kind === "all-deleted" || problem.kind === "all-missing";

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
  if (error instanceof RemoteFullError) return { problem: { kind: "dropbox-full" } };
  if (error instanceof DropboxHttpError) {
    if (error.status === 401 || error.summary.includes("invalid_grant")) {
      return { problem: { kind: "signed-out" } };
    }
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
  let account: string | false | null = null;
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
  let kept: SyncStatus["kept"] = [];
  /** What was asked for by hand: the questions it answers, and whether its pass has begun. */
  let ask: { answers: Question[]; begun: boolean } | null = null;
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
        trying: false,
        unreachable: false,
        kept: [],
      };
    }
    // A refusal and a stop for the same cause are said once.
    const refused = refusal && refusal.kind !== stopped?.kind ? [refusal] : [];
    const answered = (problem: SyncProblem) =>
      isQuestion(problem) && !!ask?.answers.includes(problem.kind as Question);
    const waiting = held.filter((problem) => !answered(problem));
    const problems = [...refused, ...(stopped ? [stopped] : []), ...waiting];
    const state: SyncState = problems.length
      ? "problem"
      : offline && !ask
        ? "offline"
        : running
          ? "syncing"
          : pending || ask || !settled
            ? "waiting"
            : "synced";
    return {
      state,
      folder,
      account,
      lastSynced,
      problems,
      progress,
      trying: ask !== null,
      unreachable: offline,
      kept,
    };
  };
  /** Back to the start: nothing synced, sent, held or refused. */
  const reset = () => {
    pending = running = settled = offline = false;
    account = lastSynced = stopped = refusal = progress = null;
    held = [];
    kept = [];
    ask = null;
    failures = 0;
  };
  /** The pass asked for by hand has ended; one under way before the press has not been it. */
  const askEnds = () => {
    if (ask?.begun) ask = null;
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
    connected(
      name: string,
      known: { account?: SyncStatus["account"]; lastSynced?: number | null } = {},
    ) {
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
    identified(email: string | false) {
      account = email;
      emit();
    },
    /** A save on the phone: unsent until a pass starts after it. */
    changed() {
      pending = true;
      emit();
    },
    /** The person asked for a pass, with the questions they answered, if any. */
    asked(answers: Question[] = []) {
      ask = { answers, begun: false };
      emit();
    },
    /** The questions that still wait, once the pass under way has taken what was answered. */
    questions(waiting: Attention[]) {
      held = [...waiting, ...held.filter((problem) => !isQuestion(problem))];
      if (ask?.begun) ask.answers = [];
      emit();
    },
    /** Two versions of a file are kept; said once for each pair. */
    kept(path: string, copyPath: string) {
      if (kept.some((pair) => pair.copyPath === copyPath)) return;
      kept = [...kept, { path, copyPath }];
      emit();
    },
    started() {
      running = true;
      if (ask) ask.begun = true;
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
      askEnds();
      progress = null;
      offline = false;
      failures = 0;
      held = result.attention;
      settled = !result.again;
      if (settled) {
        stopped = null;
        // A save made while the pass ran is not in it: the time waits for its own.
        if (!held.length && !pending) lastSynced = now();
      }
      emit();
    },
    failed(error: unknown): FailureMeaning {
      running = false;
      // A pass that fails takes what waited on it along (`createSyncRunner`).
      ask = null;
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

/** `1 note`, `3 notes`. */
export const some = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;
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
export function describeProblem(
  problem: SyncProblem,
  /** The device, as a sentence names it: `this phone`, `this Mac`. */
  device = "this phone",
): {
  text: string;
  action?: "sign-in" | "retry";
} {
  const Device = device[0].toUpperCase() + device.slice(1);
  switch (problem.kind) {
    case "signed-out":
      return {
        // The sign-in expired, or the app was disconnected on dropbox.com: the same to Dropbox.
        text: "Boojy Notes is signed out of Dropbox, so nothing syncs. Sign in again to keep syncing.",
        action: "sign-in",
      };
    case "other-account":
      return {
        text: "That's a different Dropbox account. Sign in with the one these notes came from.",
        action: "sign-in",
      };
    case "folder-missing":
      return {
        text: `Dropbox can't find “${problem.folder || "Boojy Notes"}”, the folder these notes sync with. It may have been renamed, moved or deleted. Put it back or give it its old name on dropbox.com, then try again.`,
        action: "retry",
      };
    case "dropbox-full":
      return {
        text: `Your Dropbox is full, so changes on ${device} can't be sent. Free up space in Dropbox, then try again.`,
        action: "retry",
      };
    case "phone-full":
      return {
        text: `${Device} is out of storage, so changes from Dropbox can't be saved. Free up space, then try again.`,
        action: "retry",
      };
    case "failing":
      return {
        text: "Sync keeps failing, so changes may not be reaching your other devices. Try again, or close and reopen Boojy Notes.",
        action: "retry",
      };
    case "case":
      if (new Set(problem.paths.map((p) => p.normalize("NFC"))).size === 1) {
        return {
          text: `Two files are named “${problem.paths[0]}”, with the accents stored differently, so they can't both sync. Rename one on dropbox.com.`,
        };
      }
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
        text: `Dropbox won't let ${device} download “${problem.path}”, so it may be missing or out of date here. Check it on dropbox.com.`,
      };
    case "blocked":
      return {
        text: `Boojy Notes can't open or change “${problem.path}”. Another app may be using it, or its permissions may not allow it.`,
      };
    case "unholdable":
      return {
        text: `“${problem.path}” has a name ${device} can't use, so it is only in Dropbox. Rename it on another device or on dropbox.com.`,
      };
    case "all-deleted":
      // No action here: the choice is two, one of them a removal, and the location's menu holds both.
      return {
        text: `Dropbox no longer has ${heldFiles(problem)} it synced with ${device}. ${problem.count === 1 ? "It is still here. Put it" : "They are still here. Put them"} back or remove ${them(problem.count)} from this location's ··· menu in Settings.`,
      };
    case "all-missing":
      return {
        text: `${Device} no longer has ${heldFiles(problem)} it synced with Dropbox. ${problem.count === 1 ? "It is still in Dropbox. Bring it" : "They are still in Dropbox. Bring them"} back or delete ${them(problem.count)} from this location's ··· menu in Settings.`,
      };
  }
}

/** One string per set of problems: a new set is news, the same set again is not. */
export const problemsKey = (problems: SyncProblem[]) =>
  problems.map((p) => JSON.stringify(p)).join("|");
