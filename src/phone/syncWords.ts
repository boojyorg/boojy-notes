import type { MenuItem } from "../components/Menu";
import type { HeldAnswer } from "../sync/engine";
import { describeProblem, failureMeaning, SyncProblemError } from "../sync/syncStatus";
import { clock, versionTime } from "../utils/versionTime";
import type { LocationRow } from "./locations";
import type { PhoneSync } from "./useSyncStatus";

/** `09:42` (or `9:42 AM`, by the phone's language) today, `16 Oct` before. */
export function syncedAt(ms: number, now = new Date()) {
  const at = new Date(ms);
  return at.toDateString() === now.toDateString()
    ? clock(ms)
    : at.toLocaleDateString([], { day: "numeric", month: "short" });
}

/** "34 of 180" while a pass works through more than one file: a first sync takes minutes. */
export function syncCount({ state, progress }: PhoneSync["status"]) {
  return state === "syncing" && progress && progress.total > 1
    ? `${progress.done} of ${progress.total}`
    : null;
}

/**
 * How a location's sync stands, under its name in Settings: when it last
 * synced, and in that place, for the open one, what matters more now
 * (trouble in full, no network, a sync under way). `live` is the open one's alone.
 */
export function rowStatus(
  { dropbox, lastSynced }: LocationRow,
  live?: PhoneSync["status"],
): { lines: string[]; warn: boolean } {
  if (dropbox === null) return { lines: [SYNC_OFF_LINE], warn: false };
  if (live?.state === "problem") {
    return { lines: live.problems.map((p) => describeProblem(p).text), warn: true };
  }
  // Home's own words for these two.
  if (live?.state === "offline" || live?.state === "syncing") {
    return { lines: [syncLine(live)], warn: false };
  }
  const last = lastSynced === null ? [] : [`Last synced: ${versionTime(lastSynced, Date.now())}`];
  return { lines: last, warn: false };
}

/** The one thing to do about sync's state while Dropbox is connected; none while it is not. */
export function syncAction(sync: PhoneSync): MenuItem | null {
  const { state, problems } = sync.status;
  if (state === "off") return null;
  const signIn = problems.some((p) => describeProblem(p).action === "sign-in");
  return {
    label: signIn ? "Sign in again" : state === "problem" ? "Try again" : "Sync now",
    testId: signIn ? "sync-sign-in" : "sync-now",
    action: () => (signIn ? sync.signInAgain() : sync.syncNow()),
  };
}

/**
 * The two answers to one side having lost the synced files, or most, while that is
 * so (`all-deleted`, `all-missing`): they stand in the place of Try again,
 * which would only ask once more.
 */
export function heldActions(
  sync: PhoneSync,
  /** Asks before the removal, saying where from and how much; resolves true to go on. */
  confirmRemove: (
    from: "phone" | "dropbox",
    held: { count: number; notes: number },
  ) => Promise<boolean>,
): MenuItem[] {
  for (const problem of sync.status.problems) {
    if (problem.kind !== "all-deleted" && problem.kind !== "all-missing") continue;
    // The set on show: what is confirmed is that one, whatever a pass finds meanwhile.
    const { kind, set } = problem;
    const here = kind === "all-deleted";
    const answer = (say: HeldAnswer) =>
      sync.answerHeld(here ? { allDeleted: say } : { allMissing: say });
    return [
      {
        label: here ? "Put back in Dropbox" : "Bring back to this phone",
        testId: "sync-keep",
        action: () => answer("keep"),
      },
      {
        label: here ? "Remove from this phone" : "Delete from Dropbox",
        testId: "sync-remove",
        danger: true,
        action: async () => {
          if (await confirmRemove(here ? "phone" : "dropbox", problem)) answer({ remove: set });
        },
      },
    ];
  }
  return [];
}

/**
 * What a sign-in that failed says, a first (`connect to`) or a later one
 * (`sign in to`): what is known, in plain words. The error's own are logged.
 */
export function signInFailed(error: unknown, doing: "connect to" | "sign in to"): string {
  if (error instanceof SyncProblemError) return describeProblem(error.problem).text;
  const meaning = failureMeaning(error);
  if ("offline" in meaning) {
    return `Couldn't ${doing} Dropbox: it can't be reached at the moment. Check your internet connection, then try again.`;
  }
  if ("problem" in meaning && meaning.problem.kind === "phone-full") {
    return `Couldn't ${doing} Dropbox: this phone is out of storage. Free up space, then try again.`;
  }
  return `Couldn't ${doing} Dropbox. Please try again.`;
}

/** Where the notes are, said where nothing syncs them. */
export const SYNC_OFF_LINE = "On this phone only";

/**
 * A problem no retry or sign-in mends (a file Dropbox won't take): the fix is
 * the person's, and Settings says which file and what to do.
 */
export const syncNeedsSettings = ({ state, problems }: PhoneSync["status"]) =>
  state === "problem" && problems.every((p) => describeProblem(p).action === undefined);

/**
 * Sync's state in a few words, under the location's name in Home's menu: the
 * state, or what the row's tap will do about it. Short enough for the menu's
 * fixed width (HomeMenu), so it never has to be cut.
 */
export function syncLine(status: PhoneSync["status"]): string {
  const { state, problems, lastSynced } = status;
  if (state === "off") return SYNC_OFF_LINE;
  if (state === "problem") {
    if (problems.some((p) => describeProblem(p).action === "sign-in")) return "Sign in again";
    return syncNeedsSettings(status) ? "See Settings to fix" : "Couldn't sync";
  }
  if (state === "offline") return "Can't reach Dropbox";
  if (state === "syncing") {
    const count = syncCount(status);
    return count ? `Syncing… ${count}` : "Syncing…";
  }
  return lastSynced === null ? "Synced" : `Synced ${syncedAt(lastSynced)}`;
}
