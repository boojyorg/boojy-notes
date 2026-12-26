import fs from "node:fs";
import path from "node:path";
import { ipcMain, type BrowserWindow } from "electron";
import { applyEol, blocksToMarkdown, detectEol, markdownToBlocks } from "../src/utils/markdown.js";
import { ChangedWhileWriting, renameWithRetry, writeFileAtomic } from "./atomicWrite.js";
import {
  ensureUniqueFilePath,
  hashOf,
  MAX_NOTE_BYTES,
  noteText,
  realBasename,
  sanitizeFilename,
  versionsTaken,
} from "./noteFileManager.js";
import { trace } from "./trace.js";
import { fileIdentity, isSameEntry } from "./vaultFs.js";

/**
 * A note whose file is in none of the storage locations, opened from Finder
 * (openRequests.ts): edited in place, as Typora or iA Writer would. It never
 * touches a location's index, history or Recently Deleted; the app holds it
 * for the session only, by its real path.
 *
 * The rules a location's note keeps, kept here on their own:
 * - a save never lands over a version the window has not taken (`stale`, as
 *   `write-note`), and a conflict copy is written beside the file;
 * - a rename moves the file within its own folder, named as a note is;
 * - the file's folder is watched alone, not recursively, for the file only:
 *   an editor's replace-style save, a rename in that folder (followed by the
 *   inode) and a delete all reach the window. An event that finds the version
 *   the window holds is its own save's echo.
 */

/**
 * `gone`: reported gone, and not said again until the file is written or read
 * once more. `movedFrom`: the names a rename outside the app took it from,
 * until a save carries the name it has now (`followRename`).
 */
type Entry = {
  path: string;
  /** The version the window holds: a read is not the window taking it. */
  hash: string | null;
  /** `fileIdentity`: exact, never the plain stat's rounded numbers. */
  identity: string | null;
  gone?: boolean;
  movedFrom?: Set<string>;
};

/** A note the renderer takes: `outside` is the folder its file is in. */
export type OutsideNote = {
  id: string;
  title: string;
  folder: null;
  outside: string;
  content: { title: string; blocks: unknown[]; eol?: string };
  lastModified: number;
  /** What the window answers with once it has taken this text. */
  _version?: string;
};

const SETTLE_MS = 300;
const entries = new Map<string, Entry>();
const watches = new Map<string, { watcher: fs.FSWatcher; timer: NodeJS.Timeout | null }>();
let window: () => BrowserWindow | null = () => null;

const realPath = (p: string) => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return null;
  }
};

const idFor = (real: string) => [...entries].find(([, e]) => e.path === real)?.[0] ?? null;

function record(id: string, filePath: string, hash: string, identity = fileIdentity(filePath)) {
  entries.set(id, {
    path: filePath,
    hash,
    identity,
    movedFrom: entries.get(id)?.movedFrom,
  });
}

/**
 * The entry's file renamed in its own folder, found by its inode, and the
 * entry and the window told; false when it is not in the folder. A save the
 * window sends before it has taken the new name carries the old one: that is
 * no rename back (`movedFrom`), as for a location's note.
 */
function followRename(id: string, e: Entry): boolean {
  const dir = path.dirname(e.path);
  // A folder that has gone with it holds nothing to follow.
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {}
  const moved = names
    .map((name) => path.join(dir, name))
    .find((p) => {
      try {
        return e.identity !== null && fs.statSync(p).isFile() && fileIdentity(p) === e.identity;
      } catch {
        return false;
      }
    });
  if (!moved) return false;
  trace("M", "outside note renamed", e.path, "→", moved);
  e.movedFrom = new Set([...(e.movedFrom ?? []), path.basename(e.path, ".md")]);
  e.path = moved;
  e.gone = false;
  const title = path.basename(moved, path.extname(moved));
  window()?.webContents.send("file-moved", { id, title, folder: null });
  return true;
}

/** The note `filePath` holds, as `id`; null if it is gone or not text the app can edit. */
function readNote(id: string, filePath: string): OutsideNote | "unreadable" | null {
  let bytes: Buffer;
  try {
    if (fs.statSync(filePath).size > MAX_NOTE_BYTES) return "unreadable";
    bytes = fs.readFileSync(filePath);
  } catch {
    return null;
  }
  const raw = noteText(bytes);
  if (raw === null) return "unreadable";
  const version = hashOf(raw);
  record(id, filePath, entries.get(id)?.hash ?? version);
  const title = path.basename(filePath, path.extname(filePath));
  const content: OutsideNote["content"] = { title, blocks: markdownToBlocks(raw) };
  if (detectEol(raw) === "\r\n") content.eol = "\r\n";
  return {
    id,
    title,
    folder: null,
    outside: path.dirname(filePath),
    content,
    lastModified: Math.round(fs.statSync(filePath).mtimeMs),
    _version: version,
  };
}

/** Whether `dir` holds a file the app has open: the only folders it writes in. */
const isOpenFolder = (dir: string) =>
  [...entries.values()].some((e) => path.dirname(e.path) === dir);

/** A picture beside an open outside note: its real path, only inside such a folder. */
export function outsideAttachment(filePath: string): string | null {
  const real = realPath(filePath);
  if (!real) return null;
  for (const e of entries.values()) {
    const root = path.dirname(e.path);
    if (real.startsWith(root + path.sep)) return real;
  }
  return null;
}

function watchFolder(dir: string) {
  if (watches.has(dir)) return;
  let watcher: fs.FSWatcher;
  try {
    watcher = fs.watch(dir, { persistent: false }, (eventType, name) => {
      trace("M", "outside folder event", eventType, String(name ?? ""), dir);
      const w = watches.get(dir);
      if (!w) return;
      if (w.timer) clearTimeout(w.timer);
      w.timer = setTimeout(() => {
        w.timer = null;
        checkFolder(dir);
      }, SETTLE_MS);
    });
  } catch (error) {
    trace("M", "outside folder not watched", dir, String(error));
    console.warn("outside note: folder not watched", dir, String(error));
    return;
  }
  watcher.on("error", (error) => {
    trace("M", "outside folder watch failed", dir, String(error));
    watches.delete(dir);
  });
  trace("M", "outside folder watched", dir);
  watches.set(dir, { watcher, timer: null });
}

/** Each open file in `dir`, after its events have settled. */
function checkFolder(dir: string) {
  const win = window();
  for (const [id, e] of entries) {
    if (path.dirname(e.path) !== dir) continue;
    if (fs.existsSync(e.path)) {
      let raw: string | null;
      try {
        raw = noteText(fs.readFileSync(e.path));
      } catch {
        continue;
      }
      if (raw !== null && hashOf(raw) === e.hash) continue;
      const note = readNote(id, e.path);
      if (note && note !== "unreadable") {
        trace("M", "outside note changed", e.path);
        win?.webContents.send("file-changed", note);
      }
      continue;
    }
    if (followRename(id, e) || e.gone) continue;
    e.gone = true;
    trace("M", "outside note gone", e.path);
    win?.webContents.send("outside-note-gone", { id, title: path.basename(e.path, ".md") });
  }
}

/**
 * Every open outside note looked at again, as the folder watch would: the
 * window coming back to the front asks, so an edit made in another app is
 * there when the user returns, even where a folder cannot be watched.
 */
export function checkOutsideNotes() {
  for (const dir of new Set([...entries.values()].map((e) => path.dirname(e.path)))) {
    checkFolder(dir);
  }
}

/**
 * A window loading afresh holds none of the notes the last one opened from
 * outside: they are forgotten here as well, as a restart forgets them, so
 * opening one again reads it anew rather than naming a note it never had.
 */
export function resetOutsideNotes() {
  for (const w of watches.values()) {
    if (w.timer) clearTimeout(w.timer);
    w.watcher.close();
  }
  watches.clear();
  entries.clear();
}

/** Open `filePath`: the note, the id the app already has it under, or why not. */
export function openOutsideNote(filePath: string) {
  const real = realPath(filePath);
  if (!real) return { error: "missing" as const };
  const known = idFor(real);
  if (known) return { id: known };
  const id = `outside-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const note = readNote(id, real);
  if (note === null) return { error: "missing" as const };
  if (note === "unreadable") {
    entries.delete(id);
    return { error: "unreadable" as const };
  }
  watchFolder(path.dirname(real));
  return { note };
}

/**
 * Write the note: its own file, renamed in its folder when its title changed,
 * or (an id the app has not opened) a new file in an open note's folder, as a
 * conflict copy is.
 */
export function writeOutsideNote(
  note: OutsideNote,
  attempt = 1,
): { filePath: string; title: string } | { stale: true; note: OutsideNote | null } {
  const entry = entries.get(note.id);
  const dir = entry ? path.dirname(entry.path) : note.outside;
  if (!entry && !(typeof dir === "string" && isOpenFolder(dir)))
    throw new Error("Not a folder of an open outside note");
  // Its file renamed outside the app before the watch had settled: the save
  // follows it there, never making the old name again.
  if (entry && !fs.existsSync(entry.path)) followRename(note.id, entry);
  const existing = entry?.path ?? null;

  let onDisk: string | null = null;
  if (existing && entry?.hash && fs.existsSync(existing)) {
    try {
      onDisk = noteText(fs.readFileSync(existing));
    } catch {}
    if (onDisk === null || hashOf(onDisk) !== entry.hash) {
      trace("M", "write-outside-note refused: file changed on disk", existing);
      const fresh = readNote(note.id, existing);
      return { stale: true, note: fresh === "unreadable" ? null : fresh };
    }
  }

  const ownName = existing ? path.basename(existing, ".md") : null;
  // A save carrying the name the file was renamed from is written under the
  // name it has; one carrying the name it has means the window took it.
  const asked = entry?.movedFrom?.has(note.title) ? ownName : note.title;
  if (entry && note.title === ownName) entry.movedFrom = undefined;
  const name = asked === ownName ? ownName : sanitizeFilename(asked || "Untitled");
  const target = path.join(dir, `${name}.md`);
  const finalPath =
    existing && (existing === target || (fs.existsSync(target) && isSameEntry(existing, target)))
      ? target
      : ensureUniqueFilePath(target, existing);
  const body = applyEol(blocksToMarkdown(note.content?.blocks ?? []), note.content?.eol);

  const renaming = !!existing && existing !== finalPath && fs.existsSync(existing);
  let made = renaming && existing ? fileIdentity(existing) : null;
  if (renaming && existing) renameWithRetry(existing, finalPath);
  let same = false;
  if (renaming) {
    try {
      same = noteText(fs.readFileSync(finalPath)) === body;
    } catch {}
  }
  if (!same) {
    try {
      made = writeFileAtomic(finalPath, body, { replacing: onDisk });
    } catch (error) {
      if (!(error instanceof ChangedWhileWriting) || attempt >= 5) throw error;
      // Renamed already, the entry must name the file it is now.
      if (entry && renaming) entry.path = finalPath;
      return writeOutsideNote(note, attempt + 1);
    }
  }
  const real = path.join(path.dirname(finalPath), realBasename(finalPath));
  record(note.id, real, hashOf(body), made);
  trace("M", "write-outside-note", real, `${body.length}b`);
  return { filePath: real, title: path.basename(real, ".md") };
}

export function registerOutsideNoteIPC(getMainWindow: () => BrowserWindow | null) {
  window = getMainWindow;
  ipcMain.handle("open-outside-note", (_event, filePath: unknown) =>
    typeof filePath === "string" ? openOutsideNote(filePath) : { error: "missing" },
  );
  ipcMain.handle("write-outside-note", (_event, note: OutsideNote) => writeOutsideNote(note));
  // The window says which versions of its notes it has taken, a location's or outside.
  ipcMain.handle("versions-taken", (_event, versions: unknown) => {
    if (!Array.isArray(versions)) return;
    versionsTaken(versions);
    for (const [id, hash] of versions) {
      const entry = entries.get(id);
      if (entry) entry.hash = hash;
    }
  });
  ipcMain.handle("check-outside-notes", () => checkOutsideNotes());
  // The window let a gone note go: nothing of it is looked for again.
  ipcMain.handle("forget-outside-note", (_event, id: unknown) => {
    if (typeof id === "string") entries.delete(id);
  });
}
