import fs from "node:fs";
import path from "node:path";
import * as history from "./history.js";
import { trace } from "./trace.js";

/**
 * Notes the app knew whose files are not there when a storage location is
 * first read: deleted, renamed or moved while the app was closed (or open on
 * another location). The app holds each one's path and the last text it saw
 * (`history.keepSeen`).
 *
 * A file that turns up with that text, or at that path, is the note, and keeps
 * its id (`claim`). One still missing once no new file has come for
 * `QUIET_MS` was deleted, and goes to Recently Deleted, unless:
 * - none of the known notes is there: an unmounted folder, or one a sync
 *   client has yet to fill;
 * - a new note has its name or most of its lines: it was moved and edited;
 * - a new note's text can't be read (offloaded): it may be this one.
 * Unsure is never listed. What stays undecided is kept, and asked again at the
 * next start.
 */

/** A sync client filling a folder leaves shorter gaps than this between files. */
export const QUIET_MS = 10_000;

interface Away {
  /** As the index holds it. */
  path: string;
  hash: string | null;
  /** In Recently Deleted already. */
  listed: boolean;
}

/** The first read under way: which ids it knew, and where the index is now. */
interface Read {
  notesDir: string;
  known: Set<string>;
  index: () => Record<string, string>;
}

const away = new Map<string, Away>();
/** Notes met since that were not known: any may be a missing one under another name. */
const arrived = new Set<string>();
let read: Read | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

const wait = () => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(settle, QUIET_MS);
  timer.unref?.();
};

/** Only a file confirmed absent is gone: not one in a folder that can't be read, or in iCloud alone. */
function isGone(filePath: string): boolean {
  try {
    fs.lstatSync(filePath);
    return false;
  } catch (error) {
    if (!["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return false;
  }
  return !fs.existsSync(path.join(path.dirname(filePath), `.${path.basename(filePath)}.icloud`));
}

/** Another location is to be read: nothing of this one is decided any more. */
export function reset(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  read = null;
  away.clear();
  arrived.clear();
}

/** Notes still undecided (id → path), whose last text must be kept. */
export const undecided = (): Record<string, string> =>
  Object.fromEntries([...away].filter(([, a]) => !a.listed).map(([id, a]) => [id, a.path]));

/** Before a first read's walk: every note known, from the index and from what was last seen. */
export function begin(notesDir: string, index: () => Record<string, string>): void {
  reset();
  const known = { ...history.seenPaths(), ...index() };
  read = { notesDir, known: new Set(Object.keys(known)), index };
  for (const [id, rel] of Object.entries(known)) {
    if (history.isDeleted(id)) continue;
    // Not in the index: undecided last time, wherever its file is now.
    if (!(id in index()) || isGone(path.join(notesDir, rel)))
      away.set(id, { path: rel, hash: history.lastHash(id), listed: false });
  }
}

/** A note a rebuild found gone, in Recently Deleted already: known again by its text. */
export function deleted(id: string, rel: string): void {
  away.set(id, { path: rel, hash: history.lastHash(id), listed: true });
}

/**
 * The missing note an unknown file at `rel` is: the one with its text (of
 * several, the one with its name), or the one last at that very path. Once
 * listed as deleted, only its text makes it the same note, and it leaves
 * Recently Deleted.
 */
export function claim(rel: string, hash: string | null): string | null {
  const same = [...away].filter(
    ([id, a]) => hash !== null && a.hash === hash && (!a.listed || history.isDeleted(id)),
  );
  const [id, found] =
    [...away].find(([, a]) => !a.listed && a.path === rel) ??
    same.find(([, a]) => path.basename(a.path) === path.basename(rel)) ??
    same[0] ??
    [];
  if (!id || !found) return null;
  away.delete(id);
  if (found.listed) history.noteRestored(id);
  if (timer) wait();
  return id;
}

/** A file no known note claimed, under its new id. */
export function met(id: string): void {
  if (!read) return;
  arrived.add(id);
  if (timer) wait();
}

/** After the walk: what is still missing waits for the folder to be quiet. */
export function settleSoon(): void {
  if (Object.keys(undecided()).length) wait();
}

const lines = (text: string) => new Set(text.split(/\r?\n/).filter((l) => l.trim()));

/** Whether `b` is likely `a`, edited: at least half their lines are the same. */
function alike(a: string, b: string): boolean {
  const [x, y] = [lines(a), lines(b)];
  const shared = [...x].filter((l) => y.has(l)).length;
  return shared * 2 >= Math.max(x.size, y.size, 1);
}

function settle(): void {
  timer = null;
  if (!read) return;
  const { notesDir, known, index } = read;
  const held = index();
  if (!fs.existsSync(notesDir) || ![...known].some((id) => id in held)) return;
  const fresh = [...arrived].filter((id) => id in held);
  const texts = fresh.map((id) => history.textNow(id));
  if (texts.includes(null)) return;
  const names = new Set(fresh.map((id) => path.basename(held[id])));
  for (const id of Object.keys(undecided())) {
    const note = away.get(id) as Away;
    if (!isGone(path.join(notesDir, note.path))) continue;
    const text = history.lastText(id);
    const moved =
      names.has(path.basename(note.path)) ||
      (text !== null && texts.some((t) => alike(text, t as string)));
    if (moved) {
      away.delete(id);
      continue;
    }
    note.listed = true;
    trace("M", "deleted while closed", note.path);
    history.noteDeleted(id, note.path.split(path.sep).join("/"));
  }
}
