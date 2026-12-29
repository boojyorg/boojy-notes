import type { MenuItem } from "../components/Menu";
import type { HeldAnswer, HeldAnswers } from "../sync/engine";
import {
  describeProblem,
  failureMeaning,
  heldFiles,
  some,
  type SyncProblem,
  SyncProblemError,
} from "../sync/syncStatus";
import { clock, versionTime } from "../utils/versionTime";
import { isListed } from "./listedNotes";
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
    const said = live.problems.map((p) => describeProblem(p).text);
    return { lines: [...said, ...whatNow(live)], warn: true };
  }
  if (live?.state === "offline") {
    return { lines: [`${syncLine(live)}. Changes will sync when it can be reached.`], warn: false };
  }
  // Home's own words for these two.
  if (live?.state === "waiting" || live?.state === "syncing") {
    return { lines: [syncLine(live)], warn: false };
  }
  const last = lastSynced === null ? [] : [`Last synced: ${versionTime(lastSynced, Date.now())}`];
  return { lines: last, warn: false };
}

const isQuestion = (p: SyncProblem) => p.kind === "all-deleted" || p.kind === "all-missing";
const wantsSignIn = (problems: SyncProblem[]) =>
  problems.some((p) => describeProblem(p).action === "sign-in");

/**
 * Under a problem's own words in Settings: that a try is on, or how the last
 * one ended and where the next is. A question's words name its place themselves.
 */
function whatNow({ problems, trying, unreachable }: PhoneSync["status"]): string[] {
  if (trying) return [TRYING];
  const signIn = wantsSignIn(problems);
  const retry = !problems.some(isQuestion) && problems.some((p) => describeProblem(p).action);
  return [
    ...(unreachable ? [UNREACHABLE] : []),
    ...(signIn || retry ? [`${signIn ? SIGN_IN : TRY} is in the ··· menu.`] : []),
  ];
}

/** The one thing to do about sync's state while Dropbox is connected; none while it is not. */
export function syncAction(sync: PhoneSync): MenuItem | null {
  const { state, problems } = sync.status;
  if (state === "off") return null;
  const signIn = wantsSignIn(problems);
  return {
    label: signIn ? SIGN_IN : state === "problem" ? TRY : "Sync now",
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

/** Said at the press of an answer, in the place of the warning it answers. */
export function answerTaken({ allDeleted, allMissing }: HeldAnswers): string {
  if (allDeleted) {
    return allDeleted === "keep"
      ? "Putting them back in Dropbox…"
      : "Removing them from this phone…";
  }
  return allMissing === "keep"
    ? "Bringing them back to this phone…"
    : "Deleting them from Dropbox…";
}

/** A note by its title, as Home lists it; any other file by its whole name. */
const nameOf = (path: string) => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return isListed(path) ? name.replace(/\.md$/i, "") : name;
};
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
/** Words for Search: a `#` would open its tags, a quote a phrase. */
const wordsOf = (name: string) => name.replace(/[#"]/g, " ").replace(/\s+/g, " ").trim();

/** The folders of these files, each once: `“a”, “b” and the top folder`, at most three by name. */
function foldersOf(paths: string[]): string {
  const names = [...new Set(paths.map(folderOf))].map((f) => (f ? `“${f}”` : "the top folder"));
  const more = names.length > 3 ? names.splice(3).length : 0;
  if (more) names.push(some(more, "other folder"));
  const last = names.pop();
  return names.length ? `${names.join(", ")} and ${last}` : `${last}`;
}

/**
 * That every version was kept, of all that sync has kept since the app opened
 * (the notice replaces its last, so it leaves none out unread), and the way to
 * them. Search finds notes alone: it is offered for those, and any other file
 * is told by its folder.
 */
export function keptBoth(kept: PhoneSync["status"]["kept"]): {
  text: string;
  search?: { label: string; words: string };
} {
  // A file that clashed twice is one file.
  const paths = [...new Set(kept.map(({ path }) => path))];
  const notes = paths.filter(isListed);
  const others = paths.filter((path) => !isListed(path));
  const one = notes.length === 1 ? wordsOf(nameOf(notes[0])) : "";
  const words = one || "conflicted copy";
  if (kept.length === 1) {
    const [{ path, copyPath }] = kept;
    const folder = folderOf(path);
    const said = `There were two versions of “${nameOf(path)}”${folder ? ` in “${folder}”` : ""}, so both were kept. This phone's is now “${nameOf(copyPath)}”.`;
    return others.length
      ? { text: `${said} The app doesn't list these; once synced, they are in Dropbox.` }
      : { text: said, search: { label: "Show both", words } };
  }
  const what = notes.length
    ? heldFiles({ count: paths.length, notes: notes.length })
    : some(others.length, "file");
  const said = `Every version was kept of ${what}. This phone's have “conflicted copy” in their names.`;
  if (!others.length) {
    return {
      text: said,
      search: { label: notes.length === 1 ? "Show all" : "Show copies", words },
    };
  }
  const [files, are] = others.length === 1 ? ["file", "it is"] : ["files", "they are"];
  return {
    text: `${said} The app doesn't list the ${files} in ${foldersOf(others)}; once synced, ${are} in Dropbox.`,
    search: notes.length
      ? { label: notes.length === 1 ? "Show note" : "Show note copies", words }
      : undefined,
  };
}

/** Where the notes are, said where nothing syncs them. */
export const SYNC_OFF_LINE = "On this phone only";
const SIGN_IN = "Sign in again";
const TRY = "Try again";
const TRYING = "Trying again…";
/** Beside a problem, which it does not explain. */
export const UNREACHABLE = "Can't reach Dropbox at the moment.";

/**
 * A problem no retry or sign-in mends alone (a file Dropbox won't take, a
 * folder to put back first): the fix is the person's, and Settings says which
 * and what to do.
 */
export const syncNeedsSettings = ({ state, problems }: PhoneSync["status"]) =>
  state === "problem" &&
  problems.every((p) => p.kind === "folder-missing" || describeProblem(p).action === undefined);

/**
 * Sync's state in a few words, under the location's name in Home's menu: the
 * state, or what the row's tap will do about it. Short enough for the menu's
 * fixed width (HomeMenu), so it never has to be cut.
 */
export function syncLine(status: PhoneSync["status"]): string {
  const { state, problems, lastSynced } = status;
  if (state === "off") return SYNC_OFF_LINE;
  if (state === "problem") {
    if (status.trying) return TRYING;
    if (wantsSignIn(problems)) return SIGN_IN;
    if (problems.some((p) => p.kind === "dropbox-full")) return "Dropbox is full";
    return syncNeedsSettings(status) ? "See Settings to fix" : "Couldn't sync";
  }
  if (state === "offline") return "Can't reach Dropbox";
  if (state === "waiting") return "Waiting to sync";
  if (state === "syncing") {
    const count = syncCount(status);
    return count ? `Syncing… ${count}` : "Syncing…";
  }
  return lastSynced === null ? "Synced" : `Synced ${syncedAt(lastSynced)}`;
}
