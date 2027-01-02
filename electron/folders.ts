import { ipcMain } from "electron";
import fs from "node:fs";
import path from "node:path";
import {
  getIdIndex,
  parseNoteFile,
  realBasename,
  sanitizeFilename,
  saveIndex,
  walkNoteFiles,
} from "./noteFileManager.js";
import {
  changeFolderStylesFile,
  folderStylesFollow,
  onFolderStylesChanged,
  readFolderStyles,
} from "./folderStyles.js";
import {
  FOLDER_COLOURS,
  FOLDER_ICONS,
  type FolderStyleChoice,
  type FolderStyleList,
} from "../src/utils/folderStyles.js";
import { isDeletableOsCruft, isSameEntry, isSkippedName } from "./vaultFs.js";

/**
 * Folders are directories.
 *
 * A folder in the sidebar is a real directory in the vault, the way Finder and
 * Obsidian treat it: every subdirectory shows (empty or not), New folder makes
 * the directory at once, and rename or move is one directory rename that
 * carries every file with it, notes and otherwise. Each operation answers with
 * the vault-relative path the disk actually holds, the same shape as
 * `write-note` answering with the basename a note got; nothing in the UI
 * second-guesses filename rules.
 *
 * Paths cross IPC as vault-relative POSIX paths (`Uni/Semester 1`), whatever
 * the OS separator, because the renderer joins and splits them on `/`.
 */

/** Who is told what the app does to a directory. */
export interface FolderWatcherGuard {
  /** Suppress watcher events under a directory we are about to rename or remove. */
  suppressTree: (dirPath: string) => void;
  /** A directory was renamed or moved, by its vault-relative paths: sync follows the notes in it. */
  folderMoved?: (from: string, to: string) => void;
}

const NO_GUARD: FolderWatcherGuard = { suppressTree: () => {} };

export const toPosix = (rel: string): string => rel.split(path.sep).join("/");

/** A file in the vault that is not a note: a PDF, an image, anything else. */
export interface OtherFile {
  /** Vault-relative POSIX path. */
  path: string;
  /** Inside the attachment store, where the app keeps what notes embed. */
  attachment: boolean;
}

/** Enough for any real vault; a folder pointed at a whole drive stops here. */
const OTHER_FILES_CAP = 5000;

/**
 * Every file under the vault that is not a note, for the sidebar's Show other
 * files and Show attachments. Hidden entries and OS cruft are skipped, as the
 * note walk skips them; a note (`.md` outside the attachment store) is the
 * note walk's. Sorted by path.
 */
export function readOtherFiles(notesDir: string): OtherFile[] {
  const out: OtherFile[] = [];
  if (!fs.existsSync(notesDir)) return out;
  const walk = (dir: string, rel: string, attachment: boolean) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= OTHER_FILES_CAP) return;
      if (entry.name.startsWith(".") || isDeletableOsCruft(entry.name)) continue;
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name), childRel, attachment || entry.name === "attachments");
      } else if (entry.isFile() && (attachment || !entry.name.endsWith(".md"))) {
        out.push({ path: childRel, attachment });
      }
    }
  };
  walk(notesDir, "", false);
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * Every directory under the vault that can hold notes, as sorted
 * vault-relative POSIX paths. Dot-directories and `attachments` are skipped
 * at any depth, matching the note walk.
 */
export function readAllFolders(notesDir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(notesDir)) return out;
  const walk = (dir: string, rel: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || isSkippedName(entry.name)) continue;
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      out.push(childRel);
      walk(path.join(dir, entry.name), childRel);
    }
  };
  walk(notesDir, "");
  return out.sort();
}

/**
 * The absolute path of a vault-relative folder, or null when the path is
 * malformed or would escape the vault. The vault root itself is not a folder.
 */
export function resolveVaultDir(notesDir: string, rel: string): string | null {
  if (typeof rel !== "string" || rel === "") return null;
  const parts = rel.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  const root = path.resolve(notesDir);
  const abs = path.resolve(root, ...parts);
  if (abs === root || !abs.startsWith(root + path.sep)) return null;
  return abs;
}

function isDirectory(abs: string): boolean {
  try {
    return fs.statSync(abs).isDirectory();
  } catch {
    return false;
  }
}

/** The first free `name`, `name-2`, `name-3`, … ; `ownPath` counts as free. */
function ensureUniqueDirPath(dirPath: string, ownPath: string | null = null): string {
  if (dirPath === ownPath || !fs.existsSync(dirPath)) return dirPath;
  for (let i = 2; ; i++) {
    const candidate = `${dirPath}-${i}`;
    if (candidate === ownPath || !fs.existsSync(candidate)) return candidate;
  }
}

/** The name the volume records for a directory entry (case, normalisation). */
function realRelPath(notesDir: string, abs: string): string {
  return toPosix(path.relative(notesDir, path.join(path.dirname(abs), realBasename(abs))));
}

/**
 * A folder's name is a filename (same sanitiser, so a leading dot is `_`)
 * with one more rule: the walk skips a directory named exactly `attachments`
 * as the attachment store, so a folder asked for under that name would hide
 * every note put in it. It gets the same `_` the other unusable names get.
 * A folder has no extension after its name, so its trailing dots and spaces
 * go too: Windows drops them from a directory name, and the folder on disk
 * would not be the one the app was answered with.
 */
function sanitizeFolderName(name: string): string {
  const trailing = /[. ]+$/;
  const safe = sanitizeFilename(name.replace(trailing, "")).replace(trailing, "") || "Untitled";
  return safe === "attachments" ? `_${safe}` : safe;
}

/**
 * Split a requested path into an existing parent (absolute) and its last
 * segment as asked for. The parent is a name the disk holds, so it is only
 * checked to be inside the vault; the caller decides whether the last segment
 * is a name the app makes (sanitised) or one the disk already holds (kept).
 */
function splitTarget(notesDir: string, rel: string): { parentAbs: string; name: string } {
  if (typeof rel !== "string") throw new Error("Folder path must be a string");
  const parts = rel.split("/");
  const name = parts.pop() ?? "";
  const parentRel = parts.join("/");
  const parentAbs = parentRel ? resolveVaultDir(notesDir, parentRel) : path.resolve(notesDir);
  if (!parentAbs || !isDirectory(parentAbs)) throw new Error("The parent folder does not exist");
  return { parentAbs, name };
}

/**
 * Create a directory. The last segment is sanitised and de-duplicated the way
 * a note's filename is; the parent must already exist. Answers with the
 * vault-relative path the directory got.
 */
export function createFolder(notesDir: string, requestedRel: string): { path: string } {
  const { parentAbs, name } = splitTarget(notesDir, requestedRel);
  const finalAbs = ensureUniqueDirPath(path.join(parentAbs, sanitizeFolderName(name)));
  fs.mkdirSync(finalAbs);
  const rel = realRelPath(notesDir, finalAbs);
  // A new folder is plain, whatever a folder once here was given.
  folderStylesFollow(notesDir, { removed: rel });
  return { path: rel };
}

/**
 * Rename or move a directory as one operation, so every file in it travels
 * together, notes and otherwise. `newRel` is the full requested path: a new
 * name in the same parent renames, a new parent moves. A folder can never be
 * moved into itself. A new name is the app's to sanitise; a move keeps the
 * name the disk holds, however the sanitiser would spell it (a Finder-made
 * `Work: Client` dragged into Archive is still `Work: Client`). The note index
 * is rewritten for every note under the old path so IDs survive the move.
 * Answers with the path the disk holds.
 */
export function renameFolder(
  notesDir: string,
  oldRel: string,
  newRel: string,
  guard: FolderWatcherGuard = NO_GUARD,
): { path: string } {
  const oldAbs = resolveVaultDir(notesDir, oldRel);
  if (!oldAbs || !isDirectory(oldAbs)) throw new Error("The folder does not exist");
  const { parentAbs, name } = splitTarget(notesDir, newRel);
  const targetAbs = path.join(
    parentAbs,
    name === path.basename(oldAbs) ? name : sanitizeFolderName(name),
  );
  if (targetAbs === oldAbs) return { path: realRelPath(notesDir, oldAbs) };
  if (targetAbs.startsWith(oldAbs + path.sep))
    throw new Error("A folder cannot be moved into itself");

  // A case-only rename on a case-insensitive volume: the target "exists"
  // because it is the same entry, and rename is the way to change its casing.
  const sameEntry = fs.existsSync(targetAbs) && isSameEntry(oldAbs, targetAbs);
  const finalAbs = sameEntry ? targetAbs : ensureUniqueDirPath(targetAbs);

  guard.suppressTree(oldAbs);
  guard.suppressTree(finalAbs);
  fs.renameSync(oldAbs, finalAbs);

  const idIndex: Record<string, string> = getIdIndex();
  const oldPrefix = path.relative(notesDir, oldAbs) + path.sep;
  const newPrefix = path.relative(notesDir, finalAbs) + path.sep;
  for (const [id, rel] of Object.entries(idIndex)) {
    if (rel.startsWith(oldPrefix)) idIndex[id] = newPrefix + rel.slice(oldPrefix.length);
  }
  saveIndex(notesDir);

  const rel = realRelPath(notesDir, finalAbs);
  guard.folderMoved?.(toPosix(path.relative(notesDir, oldAbs)), rel);
  folderStylesFollow(notesDir, { moved: [oldRel, rel] });
  return { path: rel };
}

/** What a folder copy answers with: the path the disk holds, every folder
 * under it, and the notes it now holds, read from disk with ids of their own. */
export interface FolderCopy {
  path: string;
  folders: string[];
  notes: Record<string, unknown>[];
}

/**
 * Copy a directory beside itself as `Name (copy)`, everything in it included:
 * notes, nested folders, attachments and any other file, the way Finder
 * duplicates a folder. The name is de-duplicated like a new folder's
 * (`Name (copy)-2`). The copied notes are read at once and answered with
 * fresh ids, so the renderer takes them as the disk holds them rather than
 * waiting for the watcher; the new tree is claimed so the copy's own `add`
 * events are not delivered as outside changes (a copy large enough to outlast
 * the claim delivers notes the renderer already holds, which it ignores).
 */
export function duplicateFolder(
  notesDir: string,
  rel: string,
  guard: FolderWatcherGuard = NO_GUARD,
): FolderCopy {
  const srcAbs = resolveVaultDir(notesDir, rel);
  if (!srcAbs || !isDirectory(srcAbs)) throw new Error("The folder does not exist");
  const targetAbs = ensureUniqueDirPath(`${srcAbs} (copy)`);
  guard.suppressTree(targetAbs);
  fs.cpSync(srcAbs, targetAbs, { recursive: true });

  const notes: Record<string, unknown>[] = [];
  walkNoteFiles(targetAbs, (filePath: string) => {
    const note = parseNoteFile(filePath, notesDir);
    if (!note) return;
    const { _filePath, _version, ...rest } = note as typeof note & { _version?: string };
    notes.push(rest);
  });
  saveIndex(notesDir);

  const newRel = realRelPath(notesDir, targetAbs);
  folderStylesFollow(notesDir, { copied: [rel, newRel] });
  const folders = readAllFolders(notesDir).filter(
    (f) => f === newRel || f.startsWith(`${newRel}/`),
  );
  return { path: newRel, folders, notes };
}

/** True when a directory holds nothing but OS cruft and directories that are themselves empty. */
function isEffectivelyEmpty(abs: string): boolean {
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!isEffectivelyEmpty(path.join(abs, entry.name))) return false;
    } else if (!isDeletableOsCruft(entry.name)) {
      return false;
    }
  }
  return true;
}

/**
 * Remove a directory only if nothing is left in it (OS cruft such as
 * `.DS_Store` does not count). The notes it held have already gone to the
 * Trash by the time this runs; a file that is not a note keeps the folder on
 * disk, and the answer says so. A directory that is already gone counts as
 * removed.
 */
export function deleteFolderIfEmpty(
  notesDir: string,
  rel: string,
  guard: FolderWatcherGuard = NO_GUARD,
): { removed: boolean } {
  const abs = resolveVaultDir(notesDir, rel);
  if (!abs) throw new Error("The folder path is not inside the vault");
  if (isDirectory(abs)) {
    if (!isEffectivelyEmpty(abs)) return { removed: false };
    guard.suppressTree(abs);
    fs.rmSync(abs, { recursive: true, force: true });
  }
  folderStylesFollow(notesDir, { removed: rel });
  return { removed: true };
}

/**
 * The icon or colour picked for a folder, kept in the vault: only for a folder
 * that is there, and only what the picker offers.
 */
export function styleFolder(notesDir: string, rel: string, choice: FolderStyleChoice) {
  const abs = resolveVaultDir(notesDir, rel);
  const icon = FOLDER_ICONS.find(({ id }) => id === choice?.icon);
  const colour = FOLDER_COLOURS.find(({ id }) => id === choice?.colour);
  if (!abs || !isDirectory(abs) || (!icon && !colour)) return readFolderStyles(notesDir);
  return changeFolderStylesFile(notesDir, {
    path: rel,
    choice: { ...(icon && { icon: icon.id }), ...(colour && { colour: colour.id }) },
  });
}

export function registerFolderIPC(
  getNotesDir: () => string,
  guard: FolderWatcherGuard,
  tellWindow: (channel: string) => void,
) {
  onFolderStylesChanged(() => tellWindow("folder-styles-changed"));
  ipcMain.handle("read-folder-styles", (): FolderStyleList => [...readFolderStyles(getNotesDir())]);
  ipcMain.handle(
    "style-folder",
    (_event, rel: string, choice: FolderStyleChoice): FolderStyleList => [
      ...styleFolder(getNotesDir(), rel, choice),
    ],
  );
  ipcMain.handle("read-folders", () => readAllFolders(getNotesDir()));
  ipcMain.handle("read-other-files", () => readOtherFiles(getNotesDir()));
  ipcMain.handle("create-folder", (_event, rel: string) => createFolder(getNotesDir(), rel));
  ipcMain.handle("rename-folder", (_event, oldRel: string, newRel: string) =>
    renameFolder(getNotesDir(), oldRel, newRel, guard),
  );
  ipcMain.handle("delete-folder", (_event, rel: string) =>
    deleteFolderIfEmpty(getNotesDir(), rel, guard),
  );
  ipcMain.handle("duplicate-folder", (_event, rel: string) =>
    duplicateFolder(getNotesDir(), rel, guard),
  );
}
