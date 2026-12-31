import type { MenuItem } from "../components/Menu";
import { THIS_DEVICE } from "../constants/setupCopy";
import type { HeldAnswer, HeldAnswers } from "../sync/engine";
import {
  describeProblem as describe,
  failureMeaning,
  heldFiles,
  some,
  type SyncProblem,
  SyncProblemError,
  them,
} from "../sync/syncStatus";
import { syncFolderPath } from "../sync/syncFolder";
import type { VaultEntry } from "../types/global";
import { versionOf } from "./conflictCopy";
import { clock, versionTime } from "./versionTime";
import { isListed } from "../phone/listedNotes";
import { isPhone } from "./platform";
import type { Sync } from "../hooks/useSyncStatus";

const Device = THIS_DEVICE[0].toUpperCase() + THIS_DEVICE.slice(1);
/** A problem in this device's words (`syncStatus.ts`). */
export const describeProblem = (problem: SyncProblem) => describe(problem, THIS_DEVICE);

/** What a location's row says its sync by: its Dropbox folder (null with none), and when it last synced. */
interface Connection {
  dropbox: string | null;
  lastSynced: number | null;
}

/** The Dropbox a location syncs with: the open one's as it is now, another's as last known. */
export const connectionOf = (v: Pick<VaultEntry, "current" | "sync">, sync?: Sync | null) => {
  if (!v.current || !sync) return v.sync ?? null;
  const { folder, account, lastSynced } = sync.status;
  return folder === null ? null : { dropbox: folder, account, lastSynced };
};

/** `09:42` (or `9:42 AM`, by the phone's language) today, `16 Oct` before. */
export function syncedAt(ms: number, now = new Date()) {
  const at = new Date(ms);
  return at.toDateString() === now.toDateString()
    ? clock(ms)
    : at.toLocaleDateString([], { day: "numeric", month: "short" });
}

/** "34 of 180" while a pass works through more than one file: a first sync takes minutes. */
export function syncCount({ state, progress }: Sync["status"]) {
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
  { dropbox, lastSynced }: Connection,
  live?: Sync["status"],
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
function whatNow({ problems, trying, unreachable }: Sync["status"]): string[] {
  if (trying) return [TRYING];
  const signIn = wantsSignIn(problems);
  const retry = !problems.some(isQuestion) && problems.some((p) => describeProblem(p).action);
  return [
    ...(unreachable ? [UNREACHABLE] : []),
    ...(signIn || retry ? [`${signIn ? SIGN_IN : TRY} is in the ··· menu.`] : []),
  ];
}

/** The one thing to do about sync's state while Dropbox is connected; none while it is not. */
export function syncAction(sync: Sync): MenuItem | null {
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
  sync: Sync,
  /** Asks before the removal, saying where from and how much; resolves true to go on. */
  confirmRemove: (
    from: "here" | "dropbox",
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
        label: here ? "Put back in Dropbox" : `Bring back to ${THIS_DEVICE}`,
        testId: "sync-keep",
        action: () => answer("keep"),
      },
      {
        label: here ? `Remove from ${THIS_DEVICE}` : "Delete from Dropbox",
        testId: "sync-remove",
        danger: true,
        action: async () => {
          if (await confirmRemove(here ? "here" : "dropbox", problem)) answer({ remove: set });
        },
      },
    ];
  }
  return [];
}

/** How much of what leaves this device can come back. */
const heldRestore = ({ count, notes }: { count: number; notes: number }) =>
  count === notes
    ? `You can restore ${them(count)} from Recently Deleted for 30 days.`
    : `Notes can be restored from Recently Deleted for 30 days; pictures and other files ${isPhone ? "can't" : "go to the system Trash"}.`;

/** The question before files go from one side, for the app's confirm dialog. */
export interface HeldPrompt {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
}

/** What letting go of files the other side no longer has asks first. */
export function removeHeldPrompt(
  from: "here" | "dropbox",
  held: { count: number; notes: number },
): HeldPrompt {
  const { count } = held;
  if (from === "dropbox") {
    return {
      title: `Delete ${heldFiles(held)} from Dropbox?`,
      message: `${Device} no longer has ${them(count)}. ${count === 1 ? "It" : "They"} will also go from your ${isPhone ? "computer" : "phone"} and any other device that syncs with this folder.`,
      confirmLabel: "Delete",
      danger: true,
    };
  }
  return {
    title: `Remove ${heldFiles(held)} from ${THIS_DEVICE}?`,
    message: `Dropbox no longer has ${them(count)}. ${heldRestore(held)}`,
    confirmLabel: "Remove",
    danger: true,
  };
}

/**
 * What a sign-in that failed says, a first (`connect to`) or a later one
 * (`sign in to`): what is known, in plain words. The error's own are logged.
 */
export function signInFailed(error: unknown, doing: "connect to" | "sign in to"): string {
  // The Dropbox app's own folder, which only a computer has (electron/sync/desktopSync.ts).
  if ((error as Error)?.name === "InsideDropboxError") {
    return "The Dropbox app already syncs this folder, so there is nothing to set up here.";
  }
  if (error instanceof SyncProblemError) return describeProblem(error.problem).text;
  const meaning = failureMeaning(error);
  if ("offline" in meaning) {
    return `Couldn't ${doing} Dropbox: it can't be reached at the moment. Check your internet connection, then try again.`;
  }
  if ("problem" in meaning && meaning.problem.kind === "phone-full") {
    return `Couldn't ${doing} Dropbox: ${THIS_DEVICE} is out of storage. Free up space, then try again.`;
  }
  return `Couldn't ${doing} Dropbox. Please try again.`;
}

/** Said at the press of an answer, in the place of the warning it answers. */
export function answerTaken({ allDeleted, allMissing }: HeldAnswers): string {
  if (allDeleted) {
    return allDeleted === "keep"
      ? "Putting them back in Dropbox…"
      : `Removing them from ${THIS_DEVICE}…`;
  }
  return allMissing === "keep"
    ? `Bringing them back to ${THIS_DEVICE}…`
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
export function keptBoth(kept: Sync["status"]["kept"]): {
  text: string;
  search?: { label: string; words: string };
} {
  // A file that clashed twice is one file.
  const paths = [...new Set(kept.map(({ path }) => path))];
  const notes = paths.filter(isListed);
  const others = paths.filter((path) => !isListed(path));
  const one = notes.length === 1 ? wordsOf(nameOf(notes[0])) : "";
  // The words in the copies' names, where no one title finds them all.
  const words = one || versionOf();
  const what =
    kept.length === 1 || (one && !others.length)
      ? `“${nameOf(paths[0])}”`
      : notes.length
        ? heldFiles({ count: paths.length, notes: notes.length })
        : some(others.length, "file");
  const twice = kept.length > paths.length;
  const said = `Kept ${twice ? "every version" : "both versions"} of ${what}`;
  if (others.length) {
    return {
      text: isPhone
        ? `${said}. The app doesn't list the files in ${foldersOf(others)}; once synced, they are in Dropbox.`
        : `${said}. Look for the files in ${foldersOf(others)}.`,
      search: notes.length ? { label: one ? "Show note" : "Show note copies", words } : undefined,
    };
  }
  const label = !one ? "Show copies" : twice ? "Show all" : "Show both";
  return { text: said, search: { label, words } };
}

/**
 * All that is known of a location, name and value, for its details. What
 * isn't known is said to be, or left out: never guessed.
 */
export function locationFacts(
  name: string,
  /** Where its notes are on this device. */
  here: string,
  synced: (Connection & { account: Sync["status"]["account"] }) | null,
  now = Date.now(),
): [string, string][] {
  const facts: [string, string][] = [["Name", name]];
  const on: [string, string] = [`On ${THIS_DEVICE}`, here];
  if (!synced || synced.dropbox === null) return [...facts, on];
  const { dropbox, account, lastSynced } = synced;
  const email = account === false ? "Email not verified yet" : (account ?? "Not known yet");
  facts.push(["Dropbox account", email], ["Dropbox folder", syncFolderPath(dropbox)], on);
  if (lastSynced !== null) facts.push(["Last synced", versionTime(lastSynced, now)]);
  return facts;
}

/**
 * How sync stands, to send to whoever helps: this app and what went wrong by
 * kind and number. Never a note's name or words, a folder's, or whose account
 * it is; an error's own message can hold a path, so it is left out too.
 */
export function syncReport(
  { state, problems, lastSynced, progress, trying, unreachable, kept }: Sync["status"],
  app: { version: string; system: string },
): string {
  const count = (p: SyncProblem) => ("count" in p ? ` (${heldFiles(p)})` : "");
  const kinds = problems.map((p) => p.kind + count(p));
  const times = [...new Set(kinds)].map((kind) => {
    const n = kinds.filter((k) => k === kind).length;
    return n > 1 ? `${kind} ×${n}` : kind;
  });
  return [
    `Boojy Notes ${app.version}, ${app.system}`,
    `Sync: ${state}${trying ? ", trying again" : ""}${unreachable ? ", Dropbox out of reach" : ""}`,
    `Problems: ${times.join(", ") || "none"}`,
    `Last synced: ${lastSynced === null ? "never" : new Date(lastSynced).toISOString()}`,
    ...(progress ? [`Progress: ${progress.done} of ${progress.total}`] : []),
    `Kept in two versions: ${kept.length}`,
    `Copied: ${new Date().toISOString()}`,
  ].join("\n");
}

/** Where the notes are, said where nothing syncs them. */
export const SYNC_OFF_LINE = `On ${THIS_DEVICE} only`;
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
export const syncNeedsSettings = ({ state, problems }: Sync["status"]) =>
  state === "problem" &&
  problems.every((p) => p.kind === "folder-missing" || describeProblem(p).action === undefined);

/**
 * Sync's state in a few words, under the location's name in Home's menu: the
 * state, or what the row's tap will do about it. Short enough for the menu's
 * fixed width (HomeMenu), so it never has to be cut.
 */
export function syncLine(status: Sync["status"]): string {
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
