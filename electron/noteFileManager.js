import { app, ipcMain, dialog, shell, clipboard, ClipboardItem, nativeImage } from "electron";
import { trace } from "./trace.js";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { ChangedWhileWriting, renameWithRetry, writeFileAtomic } from "./atomicWrite.js";
import { recoverLeftoverTemps } from "./leftoverTemps.js";
import {
  changePinFile,
  onPinsChanged,
  pinPath,
  pinsChanged,
  pinsFollowIndex,
  readPins,
} from "./pinned.js";
import * as away from "./awayNotes.js";
import * as history from "./history.js";
import { autoNameOf, keepAutoName, loadAutoNames } from "./autoNames.js";
import { attachmentRef } from "../src/utils/attachmentPath.js";
import { freeAutoName, isAutoNamed } from "../src/utils/autoName.js";
import { attachmentAdded, locateAttachment, nameTaken } from "./attachmentIndex.js";
import { isOffloaded, offloadedAmong, readDownloading } from "./offloaded.js";
import { fileIdentity, isSameEntry, isSkippedName, vaultKey } from "./vaultFs.js";
import { applyEol, blocksToMarkdown, detectEol, markdownToBlocks } from "../src/utils/markdown.js";

// ─── Filename helpers ───

/**
 * The one place a name the app creates is made safe for the vault. Invalid
 * characters become `_`: those a file system refuses, and `#`, `^`, `[`, `]`,
 * which a link's own syntax is made of (`[[C# notes]]` is the note `C` at a
 * heading), so a name the app makes can always be linked. The edges are trimmed, a blank name is `Untitled`,
 * and a leading dot becomes `_`: the vault walk, the folder walk and the
 * watcher all skip dot-entries, so `.env.md` or a `.archive/` directory was
 * written fine and then vanished at the next restart, notes and all. The
 * same rule covers `.` and `..`, so no name can be a traversal component.
 * A Windows device name (`CON`, `nul.txt`) gets a `_` after it on every
 * system: a vault moves between machines, and Windows can hold no file or
 * folder by that name, whatever follows its first dot.
 */
function sanitizeFilename(name) {
  let sanitized = capBytes(name.replace(/[<>:"/\\|?*#^[\]\x00-\x1f]/g, "_")).trim() || "Untitled";
  if (sanitized.startsWith(".")) sanitized = `_${sanitized.slice(1)}`;
  const dot = sanitized.indexOf(".");
  const stem = (dot === -1 ? sanitized : sanitized.slice(0, dot)).trimEnd();
  if (WINDOWS_DEVICE.test(stem)) sanitized = `${stem}_${dot === -1 ? "" : sanitized.slice(dot)}`;
  return sanitized;
}

const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)$/i;

/**
 * An attachment's file name: its name made safe as any name the app makes,
 * and its extension cut to what a file name can hold, lowercased and short.
 * A pasted `photo.P?NG` failed to save on Windows.
 */
function attachmentName(fileName) {
  const { name, ext } = path.parse(fileName.trim());
  const safeExt = ext
    .slice(1)
    .toLowerCase()
    .replace(/[<>:"/\\|?*\x00-\x1f\s.]/g, "")
    .slice(0, 16);
  return sanitizeFilename(name) + (safeExt ? `.${safeExt}` : "");
}

/**
 * The longest name the app makes, in UTF-8 bytes. A file name is at most 255
 * bytes on macOS, Windows and Linux alike; this leaves room for `.md`, a
 * collision suffix and a kept version's ` (<device> version)`.
 * A longer title (a paragraph pasted into the name) takes the name cut here,
 * and the field adopts it, as it adopts any answer the write gives.
 */
const MAX_NAME_BYTES = 200;

/** `name` cut to MAX_NAME_BYTES of UTF-8, never inside a character. */
function capBytes(name) {
  if (Buffer.byteLength(name, "utf8") <= MAX_NAME_BYTES) return name;
  let out = "";
  let bytes = 0;
  for (const ch of name) {
    const size = Buffer.byteLength(ch, "utf8");
    if (bytes + size > MAX_NAME_BYTES) break;
    out += ch;
    bytes += size;
  }
  return out;
}

/**
 * Where a note's file goes: the directory its `folder` names and a basename
 * from its title. A name the app makes is sanitised; a name the disk already
 * holds is kept as read. The folder is always a name the disk holds (the
 * renderer only ever has one from the folder walk or from a folder operation's
 * answer), so it is checked to lie inside the vault and never rewritten: a
 * Finder-made `Work: Client` is the directory the note goes in, not a
 * sanitised twin beside it. The title is the note's own file's basename when
 * it still reads so (`existingRelPath`, the index entry): `Why?.md` stays
 * `Why?.md` on every save. Any other title is one the user typed, and is
 * sanitised.
 */
function noteToFilePath(note, notesDir, existingRelPath = null) {
  const dir = note.folder ? insideVault(notesDir, note.folder) : path.resolve(notesDir);
  if (!dir) throw new Error(`The folder is not inside the vault: ${note.folder}`);
  const ownName = existingRelPath ? path.basename(existingRelPath, ".md") : null;
  const name = note.title === ownName ? ownName : sanitizeFilename(note.title || "Untitled");
  return path.join(dir, `${name}.md`);
}

/**
 * The path a file may be written to without clobbering anything: `filePath`
 * itself if nothing is there, else the first free `name-2`, `name-3`, …
 *
 * `ownPath` is the file this write already owns (a note's current path). It
 * counts as free: a note that resolved to `Meeting notes-2.md` last time, and
 * whose requested name is still taken by its namesake, lands on `-2` again
 * rather than being treated as a collision with itself and bounced to `-3`
 * (and back to `-2` on the save after, forever). Every other file on disk is
 * a collision, whether or not the ID index knows it — an unindexed file, or a
 * case-variant on a case-insensitive volume, must never be overwritten.
 *
 * @param {string} filePath
 * @param {string | null} [ownPath]
 */
function ensureUniqueFilePath(filePath, ownPath = null) {
  if (filePath === ownPath || !fs.existsSync(filePath)) return filePath;
  const dir = path.dirname(filePath);
  const ext = path.extname(filePath);
  const base = path.basename(filePath, ext);
  for (let i = 2; ; i++) {
    const candidate = path.join(dir, `${base}-${i}${ext}`);
    if (candidate === ownPath || !fs.existsSync(candidate)) return candidate;
  }
}

/**
 * The name the directory entry actually carries, which on a case-insensitive
 * or normalising volume can differ from the name that was asked for. Falls
 * back to the requested basename if the volume can't answer. A symlinked
 * note is named by its link, never by the file the link points to.
 *
 * Only another spelling of the name asked for is believed. The system opens
 * the file to answer, and Windows can name one deleted while it is open
 * `$Extend\$Deleted\<hex>`, which would become the note's title.
 */
function realBasename(filePath) {
  try {
    if (fs.lstatSync(filePath).isSymbolicLink()) return path.basename(filePath);
    const asked = path.basename(filePath);
    const real = path.basename(fs.realpathSync.native(filePath));
    return spelling(real) === spelling(asked) ? real : asked;
  } catch {
    return path.basename(filePath);
  }
}

/** A name with its case and the way its accents are written left out (`ß` is `SS`). */
const spelling = (name) => name.normalize("NFC").toUpperCase().normalize("NFC");

/**
 * The absolute path `candidate` names if it lies in the vault (the root
 * itself included), else null. Every IPC handler that takes a path from the
 * renderer goes through this: a note's file block can name any path, and the
 * handlers hand paths to `shell`, the clipboard and `stat`, and the `boojy-att`
 * protocol (`main.js`) serves attachments through it. Lexical; a symlink
 * inside the vault is the user's own.
 */
function insideVault(notesDir, candidate) {
  if (typeof candidate !== "string" || candidate === "") return null;
  const root = path.resolve(notesDir);
  const abs = path.resolve(root, candidate);
  return abs === root || abs.startsWith(root + path.sep) ? abs : null;
}

/**
 * The file an attachment name stands for, found as Obsidian finds it
 * (`locateAttachment`): a file inside the vault or null. The renderer passes
 * the vault path an embed resolved to, which is taken literally; every
 * handler asks here, so Copy, Open and Show in Finder reach the file the note
 * shows (the `boojy-att` protocol draws it).
 */
function vaultAttachment(notesDir, name) {
  if (typeof name !== "string") return null;
  // A found path is taken as it is: read again as an address, `diagram#one.svg`
  // would lose its `#one.svg` as a subpath.
  const literal = insideVault(notesDir, name);
  if (literal && fs.statSync(literal, { throwIfNoEntry: false })?.isFile()) return literal;
  const rel = locateAttachment(notesDir, name);
  return rel ? insideVault(notesDir, rel) : null;
}

/**
 * Where a file added in the app goes: `attachments/` under a name no file in
 * the vault has, ignoring case. A picture is found by its name anywhere,
 * shortest path first (`pickAttachment`), so a paste named as an older file
 * elsewhere would show that one instead; Obsidian avoids it the same way.
 */
function newAttachmentPath(notesDir, fileName) {
  const attDir = path.join(notesDir, "attachments");
  fs.mkdirSync(attDir, { recursive: true });
  const name = attachmentName(fileName);
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  for (let i = 1; ; i++) {
    const candidate = i === 1 ? name : `${base}-${i}${ext}`;
    const abs = path.join(attDir, candidate);
    if (!fs.existsSync(abs) && !nameTaken(notesDir, candidate)) return abs;
  }
}

/**
 * A vault that is not there is not recreated. The default vault is made by
 * `getNotesDir` the first time it is asked for; a vault the user chose that
 * is missing (an unmounted volume, a folder moved in Finder) must not come
 * back as an empty directory on the boot disk with new notes quietly going
 * into it. A write refuses instead, and the renderer's save toast says so.
 */
function assertVaultPresent(notesDir) {
  if (!fs.existsSync(notesDir)) throw new Error(`The notes folder is missing: ${notesDir}`);
}

/**
 * Where a note's file goes on this write: its own name, a name the volume
 * considers the same as its file's (a case-only or Unicode-normalisation
 * change, renamed onto), or a free one. Pure decision; no writes.
 */
function resolveWritePath(targetPath, existingPath) {
  if (existingPath === targetPath) return { finalPath: targetPath };
  if (existingPath && fs.existsSync(targetPath) && isSameEntry(existingPath, targetPath))
    return { finalPath: targetPath };
  return { finalPath: ensureUniqueFilePath(targetPath, existingPath) };
}

/**
 * Where a note's save or move lands. A name the user gave takes the one clash
 * rule (`-2`); one the app gave (`autoName`) is a number of its own, so a taken
 * one becomes the first free `New note 2`, `New note 3`, … in that folder.
 */
function writePathFor(note, notesDir, existingRelPath, existingPath) {
  const target = noteToFilePath(note, notesDir, existingRelPath);
  const { finalPath } = resolveWritePath(target, existingPath);
  if (finalPath === target || !isAutoNamed(note)) return finalPath;
  const at = (name) => path.join(path.dirname(target), `${name}.md`);
  return at(freeAutoName((name) => at(name) !== existingPath && fs.existsSync(at(name))));
}

// ─── Note ID index ───
// Lives in Electron userData (one file per vault, keyed by vault path), NOT in
// the vault itself: opening a third-party folder must never write into it.
// Cost of the location: moving a vault to another machine regenerates IDs.

let _idIndex = {}; // noteId → relative path
let _savedIndexJson = null; // serialized state already on disk — skip no-op saves
let _indexDirOverride = null; // tests inject a temp dir (no `app` in vitest)
// Where the last file or image was picked from. Since Electron 43 a dialog with
// no path opens in Downloads every time rather than where the user last was.
let _lastPickDir;

function setIndexDir(dir) {
  _indexDirOverride = dir;
  _savedIndexJson = null;
}

function indexDir() {
  return _indexDirOverride || path.join(app.getPath("userData"), "note-indexes");
}

function indexPath(notesDir) {
  return path.join(indexDir(), `${vaultKey(notesDir)}.json`);
}

function loadIndex(notesDir) {
  _savedIndexJson = null;
  try {
    const raw = fs.readFileSync(indexPath(notesDir), "utf-8");
    _idIndex = JSON.parse(raw);
    _savedIndexJson = raw;
  } catch {
    _idIndex = {}; // no index yet: a fresh vault
  }
  loadAutoNames(indexPath(notesDir).replace(/\.json$/, ".auto-names.json"), _idIndex);
  return _idIndex;
}

/**
 * Write the ID index if it changed. Never throws: it is called from file
 * events and every note operation, and a failed save (a full disk, another
 * copy of the app saving the same index at that instant) must not become an
 * uncaught exception. The index in memory stays the truth and the next save
 * writes it again. Returns whether the index on disk now matches it.
 */
function saveIndex(notesDir) {
  const json = JSON.stringify(_idIndex, null, 2);
  if (json === _savedIndexJson) return true;
  try {
    fs.mkdirSync(indexDir(), { recursive: true });
    writeFileAtomic(indexPath(notesDir), json);
  } catch (error) {
    console.error("The note index could not be saved; the next change saves it again", error);
    return false;
  }
  const before = _savedIndexJson;
  _savedIndexJson = json;
  // Every rename and move ends here, whatever made it: the pins follow.
  pinsFollowIndex(notesDir, before, _idIndex);
  return true;
}

/** Returns the current ID index (mutable reference). */
function getIdIndex() {
  return _idIndex;
}

// ─── A note's file across an outside rename ───
// The index maps an id to a path, and a rename made outside the app (Finder,
// `mv`, Obsidian) leaves that path empty; read as a delete, a note with
// pending edits would be written afresh under the old name beside the renamed
// one. The disk's own identity for a file is its inode:
// a rename or move within the volume keeps it, and nothing else in the vault
// has it. It is recorded here for every note the app reads or writes, in
// memory only: pending edits never outlive the session, so nothing needs to
// survive one. `relocateNote` consults it when an indexed path is reported gone.
//
// Beside it, `hash` is the version of the text the *window* holds: the one it
// was first given, wrote, or said it has taken (`versionsTaken`). A read here
// is not that. Counted as seen, a read of an outside edit let a save of the
// older text, already on its way or kept through the re-read after a delete,
// go over the edit with nothing said.
const _identity = new Map(); // id → { key: fileIdentity, hash }
const hashOf = (text) => crypto.createHash("sha1").update(text).digest("hex");

/** Whether the file holds exactly `text`; `known` is its text when already read. Unreadable is no. */
function holds(filePath, known, text) {
  try {
    return (known ?? fs.readFileSync(filePath, "utf-8")) === text;
  } catch {
    return false;
  }
}

/**
 * The app put `raw` in the note's file: the window holds it. `key` is that
 * file's identity as known before it took its name, never the path's answer
 * after: another app can rename or replace it the moment it lands.
 */
function recordWrite(id, key, raw) {
  if (key) _identity.set(id, { key, hash: hashOf(raw) });
  else _identity.delete(id);
}

/** The note's file was read: which file it is, and its version only if the window has none yet. */
function recordRead(id, filePath, hash) {
  const key = fileIdentity(filePath);
  if (key) _identity.set(id, { key, hash: _identity.get(id)?.hash ?? hash });
  else _identity.delete(id);
}

/** The window has taken these versions (`_version`) of its notes: a save may go over them now. */
function versionsTaken(versions) {
  for (const [id, hash] of versions) {
    const identity = _identity.get(id);
    if (identity) _identity.set(id, { ...identity, hash });
  }
}

/**
 * Every note file under the vault, skipping what the vault walk skips. A
 * directory that cannot be listed is passed over: one folder the user cannot
 * open must not leave the whole vault unloaded.
 */
function walkNoteFiles(dir, visit) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    console.warn("Folder could not be listed", dir, String(error));
    return;
  }
  for (const entry of entries) {
    if (isSkippedName(entry.name)) continue;
    if (entry.isDirectory()) walkNoteFiles(path.join(dir, entry.name), visit);
    else if (entry.name.endsWith(".md")) visit(path.join(dir, entry.name));
  }
}

/**
 * Where the note indexed at `filePath`, now reported gone, has moved to: the
 * file elsewhere in the vault that holds its inode. Null when the path is not
 * an indexed note's, the file is still there, or nothing in the vault holds
 * the inode (a real delete, or a move done as copy and delete, which the
 * caller treats as the delete it looks like). On a match the index follows,
 * and the note is parsed at its new path. `sameBytes` says whether the file
 * still holds exactly the version the window holds, so the watcher
 * can take the `add` the rename produces for the nothing-new it is. Another
 * note indexed at the new path (`mv -f` over it) has lost its file to this
 * one; its entry is dropped and its id returned as `displaced`.
 */
function relocateNote(filePath, notesDir) {
  const relPath = path.relative(notesDir, filePath);
  let id = null;
  for (const [noteId, p] of Object.entries(_idIndex)) {
    if (p === relPath) {
      id = noteId;
      break;
    }
  }
  const identity = id ? _identity.get(id) : undefined;
  if (!identity || fs.existsSync(filePath)) return null;

  let newPath = null;
  walkNoteFiles(notesDir, (candidate) => {
    if (newPath) return;
    if (fileIdentity(candidate) === identity.key) newPath = candidate;
  });
  if (!newPath) return null;

  const newRelPath = path.relative(notesDir, newPath);
  // A file another note already holds by the same identity is that note's, not
  // this one moved: two names for one file (a hard link). Taken for a move, the
  // deleted note's text went over the other's. `mv -f` over a note is still a
  // move: the note it displaced held a file that is gone.
  for (const [other, p] of Object.entries(_idIndex)) {
    if (p === newRelPath && other !== id && _identity.get(other)?.key === identity.key) {
      return null;
    }
  }
  _outsideMoves.set(id, [...(_outsideMoves.get(id) ?? []), nameOf(relPath)]);
  let displaced = null;
  for (const [other, p] of Object.entries(_idIndex)) {
    if (p === newRelPath && other !== id) {
      displaced = other;
      delete _idIndex[other];
      _identity.delete(other);
    }
  }
  // An offloaded file is not read (that would download it): its text is
  // whatever the app already holds, and the watcher leaves its add alone.
  const offloaded = isOffloaded(newPath);
  let raw = null;
  if (!offloaded) {
    try {
      raw = fs.readFileSync(newPath, "utf-8");
    } catch {
      return null;
    }
  }
  const sameBytes = offloaded || hashOf(raw) === identity.hash;
  _idIndex[id] = newRelPath;
  const note = parseNoteFile(newPath, notesDir, offloaded);
  if (!note) return null;
  saveIndex(notesDir);
  return { note, raw, sameBytes, displaced };
}

/** The title and folder a vault-relative path gives a note. */
function nameOf(relPath) {
  const dir = path.dirname(relPath);
  return {
    title: path.basename(relPath, ".md"),
    folder: dir === "." ? null : dir.split(path.sep).join("/"),
  };
}

// A note moved or renamed outside the app, by the names it had before, until
// the window says it has taken up the new one (`outside-move-taken`): a save
// it sent before then carries an old name (`write-note`).
const _outsideMoves = new Map(); // noteId → [{ title, folder }]

// ─── Parse a single note file ───

/** The id the index holds for a vault-relative path, or null. */
function indexedIdAt(relPath) {
  for (const [noteId, p] of Object.entries(_idIndex)) if (p === relPath) return noteId;
  return null;
}

/**
 * The id for the file at `relPath`: the index's, that of a note missing since
 * the app last ran whose file this is (its versions follow it), or a new one.
 * `raw` is its text, null when it can't be read.
 */
function noteIdAt(relPath, raw = null) {
  const id =
    indexedIdAt(relPath) ?? away.claim(relPath, raw === null ? null : history.hashText(raw));
  if (id) return id;
  const fresh = `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  away.met(fresh);
  return fresh;
}

/**
 * A note whose text is not on this Mac (`offloaded.ts`): listed by its name,
 * never read, marked `offloaded` so the renderer downloads it before showing
 * or saving it. Its history and identity bytes wait for that download.
 */
function offloadedNote(filePath, notesDir, stat) {
  const relPath = path.relative(notesDir, filePath);
  const relDir = path.relative(notesDir, path.dirname(filePath));
  const title = path.basename(filePath, ".md");
  const id = noteIdAt(relPath);
  _idIndex[id] = relPath;
  // Offloading keeps the version the window holds, so a save still compares
  // against it (it downloads the file to do so); a note never read has none.
  recordRead(id, filePath, null);
  return {
    id,
    title,
    ...autoNameOf(id, title),
    folder: relDir ? relDir.split(path.sep).join("/") : null,
    content: { title, blocks: [] },
    lastModified: Math.round(stat.mtimeMs),
    offloaded: true,
    _filePath: filePath,
  };
}

/**
 * The largest note the app opens as text. A note is read whole and
 * synchronously on the main process, and a bigger one would stall the window
 * for every note behind it; it is listed instead, as unreadable.
 */
const MAX_NOTE_BYTES = 10 * 1024 * 1024;
/** The largest file shown in the note's place; a bigger one opens in its own app. */
const MAX_VIEWED_FILE_BYTES = 500 * 1024 * 1024;

const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/**
 * A note file's text, or null when its bytes are not UTF-8 text the app can
 * edit: UTF-16 (its byte-order mark), a NUL byte (binary), or any sequence
 * that is not UTF-8 (Windows-1252, Latin-1). Decoded leniently, those bytes
 * become U+FFFD, and the first save would write that over the original. A
 * UTF-8 byte-order mark is kept as a character, so it round-trips.
 */
function noteText(bytes) {
  const utf16 =
    (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  if (utf16) return null;
  if (bytes.includes(0)) return null;
  try {
    return strictUtf8.decode(bytes);
  } catch {
    return null;
  }
}

// Notes whose file the app cannot edit as text: never written, only moved.
const _unreadable = new Set(); // noteId

/**
 * A note whose file is there but cannot be edited as text: `reason` says why
 * (`encoding`, `too-large`, `read`). Listed by its name, under the id the
 * index gives it, with no blocks, so nothing is hidden and nothing can be
 * typed into it; `write-note` only ever moves its file. Its identity hash is
 * of the bytes as the watcher reads them, so the app's own move of it is
 * known for the echo it is; a file never read has none.
 */
function unreadableNote(filePath, notesDir, stat, reason, bytes = null) {
  const relPath = path.relative(notesDir, filePath);
  const relDir = path.relative(notesDir, path.dirname(filePath));
  const title = path.basename(filePath, ".md");
  const id = noteIdAt(relPath);
  _idIndex[id] = relPath;
  const version = bytes ? hashOf(bytes.toString("utf-8")) : null;
  recordRead(id, filePath, version);
  _unreadable.add(id);
  trace("M", "unreadable note", relPath, reason);
  return {
    id,
    title,
    folder: relDir ? relDir.split(path.sep).join("/") : null,
    content: { title, blocks: [] },
    lastModified: Math.round(stat.mtimeMs),
    unreadable: reason,
    ...(version ? { _version: version } : null),
    _filePath: filePath,
  };
}

/**
 * The note a file holds, as the renderer takes it. Null only when the file is
 * gone; a file that is there but cannot be edited as text is still a note,
 * listed as unreadable (`unreadableNote`), never silently dropped.
 */
function parseNoteFile(filePath, notesDir, offloaded = false) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return null;
  }
  if (offloaded) return offloadedNote(filePath, notesDir, stat);
  if (stat.size > MAX_NOTE_BYTES) return unreadableNote(filePath, notesDir, stat, "too-large");
  let bytes;
  try {
    bytes = fs.readFileSync(filePath);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    console.warn("Note could not be read", filePath, String(error));
    return unreadableNote(filePath, notesDir, stat, "read");
  }
  const raw = noteText(bytes);
  if (raw === null) return unreadableNote(filePath, notesDir, stat, "encoding", bytes);
  try {
    const relPath = path.relative(notesDir, filePath);
    const relDir = path.relative(notesDir, path.dirname(filePath));
    // `/`-separated on every OS: the renderer joins and splits folder paths on it.
    const folder = relDir ? relDir.split(path.sep).join("/") : null;
    const title = path.basename(filePath, ".md");

    const id = noteIdAt(relPath, raw);

    // Update index
    _idIndex[id] = relPath;
    _unreadable.delete(id);
    const version = hashOf(raw);
    recordRead(id, filePath, version);
    // History is a copy, kept outside the vault: a userData that cannot be
    // written must not keep the note itself from being listed.
    try {
      history.observe(id, raw);
      keepSeenSoon();
    } catch (error) {
      console.warn("History could not record a note", relPath, String(error));
    }

    const blocks = markdownToBlocks(raw);

    // Remember a CRLF file's line-ending style so saves re-apply it
    // (write-note → applyEol). LF files carry no field.
    const eol = detectEol(raw);
    const content = { title, blocks };
    if (eol === "\r\n") content.eol = eol;

    return {
      id,
      title,
      ...autoNameOf(id, title),
      folder,
      content,
      // File mtime, which is what makes "Most recent" mean anything on a vault
      // whose notes all predate Boojy's own last-opened timestamps — and what
      // lets an edit made in another app count as recent activity. Declared in
      // types/notes.ts and read by search.js as a tiebreak since long before
      // anything populated it. One stat on a file already being read.
      lastModified: Math.round(stat.mtimeMs),
      // What the window answers with once it has taken this text (`versionsTaken`).
      _version: version,
      _filePath: filePath,
    };
  } catch (error) {
    console.warn("Note could not be parsed", filePath, String(error));
    return unreadableNote(filePath, notesDir, stat, "read");
  }
}

// ─── Read all notes from vault ───

// The vault the last full read was of: a read of it again is a rebuild.
let _readVault = null;
// Notes a rebuild found gone, by their path, for the unlink the watcher has
// still to report (`goneNoteAt`).
const _gone = new Map(); // relative path ("/"-separated) → noteId

/**
 * A rebuild of the vault after one note's delete can come before the watcher
 * has reported another's (deleted a moment later): the walk below drops the
 * other's index entry and the history store's hold on its text, and that
 * delete was then never kept in Recently Deleted. So each note whose file is
 * gone, and not moved elsewhere, is kept there first.
 */
function keepGoneNotes(notesDir) {
  for (const [id, relPath] of Object.entries(_idIndex)) {
    const filePath = path.join(notesDir, relPath);
    if (fs.existsSync(filePath) || relocateNote(filePath, notesDir)) continue;
    const rel = relPath.split(path.sep).join("/");
    history.noteDeleted(id, rel);
    away.deleted(id, relPath);
    _gone.set(rel, id);
  }
}

/** The note a rebuild found gone from `rel`, once, for the watcher's unlink. */
function goneNoteAt(rel) {
  const id = _gone.get(rel) ?? null;
  _gone.delete(rel);
  return id;
}

function readAllNotes(notesDir) {
  const notes = {};
  const first = _readVault !== notesDir;
  if (first && _readVault) keepSeen();
  if (!fs.existsSync(notesDir)) return notes;

  if (first) _gone.clear();
  else keepGoneNotes(notesDir);
  _readVault = notesDir;
  loadIndex(notesDir);
  _outsideMoves.clear();
  history.openVault(notesDir);
  if (first) away.begin(notesDir, () => _idIndex);
  // A save the app died in the middle of: its temp file, gone if superseded,
  // otherwise kept as a recovered note the walk below lists.
  recoverLeftoverTemps(notesDir);

  // Offloaded notes are found in one batch before anything is read.
  const filePaths = [];
  walkNoteFiles(notesDir, (filePath) => filePaths.push(filePath));
  const offloaded = offloadedAmong(filePaths);
  for (const filePath of filePaths) {
    const note = parseNoteFile(filePath, notesDir, offloaded.has(filePath));
    if (note) notes[note.id] = note;
  }

  // Clean stale index entries
  for (const [id, relPath] of Object.entries(_idIndex)) {
    if (!fs.existsSync(path.join(notesDir, relPath))) {
      delete _idIndex[id];
      _identity.delete(id);
    }
  }

  saveIndex(notesDir);
  if (first) away.settleSoon();
  return notes;
}

/** Every note's last text, kept for a delete made while the app is closed (history.ts). */
const keepSeen = (limit) => {
  try {
    return history.keepSeen(_idIndex, { undecided: away.undecided(), limit });
  } catch (error) {
    trace("M", "last texts not kept", String(error));
    return false;
  }
};

let _seenTimer = null;
/** The same a little after a read or a change, a few notes at a time: a first run writes them all. */
function keepSeenSoon(ms = 3000) {
  clearTimeout(_seenTimer);
  _seenTimer = setTimeout(() => {
    if (keepSeen(50)) keepSeenSoon(20);
  }, ms);
  _seenTimer.unref?.();
}

// ─── Register IPC handlers ───

/**
 * `watcher` tells the file watcher what this module does to the vault, so
 * the events those operations cause are recognised as the app's own:
 * `claimWrite(path, body)` after a write, `claimUnlink(path)` before an
 * unlink or rename-away the app makes (`releaseUnlinkClaim` when it fails).
 * `noteMoved(from, to)` tells sync of a rename it made.
 * `noteRestored` tells sync of a note put back from Recently Deleted.
 */
function registerNoteFileIPC(getMainWindow, getNotesDir, watcher, noteRestored = async () => {}) {
  ipcMain.handle("get-notes-dir", () => getNotesDir());

  ipcMain.handle("read-all-notes", () => {
    const notes = readAllNotes(getNotesDir());
    // The index now knows every note: pins read before it did are read again.
    pinsChanged();
    return notes;
  });

  // Pinned notes (pinned.ts). The file holds paths; the window deals in ids,
  // and only in those the index can name: a pin whose note is not here (yet)
  // stays in the file, unseen.
  onPinsChanged(() => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) win.webContents.send("pins-changed");
  });
  const pinnedIds = () => {
    const ids = new Map(Object.entries(_idIndex).map(([id, rel]) => [pinPath(rel), id]));
    return readPins(getNotesDir()).flatMap((rel) => ids.get(rel) ?? []);
  };
  ipcMain.handle("read-pins", () => pinnedIds());
  // Pinned where it stood: an Undo of a delete puts the pin back in its place.
  ipcMain.handle("place-pin", (_event, id, beforeId) => {
    const rel = typeof id === "string" ? _idIndex[id] : undefined;
    if (rel) {
      const notesDir = getNotesDir();
      assertVaultPresent(notesDir);
      const before = typeof beforeId === "string" ? _idIndex[beforeId] : undefined;
      changePinFile(notesDir, { placed: pinPath(rel), before: before ? pinPath(before) : null });
    }
    return pinnedIds();
  });
  ipcMain.handle("toggle-pin", (_event, id) => {
    const rel = typeof id === "string" ? _idIndex[id] : undefined;
    if (rel) {
      const notesDir = getNotesDir();
      assertVaultPresent(notesDir);
      changePinFile(notesDir, { toggle: pinPath(rel) });
    }
    return pinnedIds();
  });
  // A sidebar selection, pinned or unpinned in one write. It says which, so a
  // pin another device has just made is never undone by a toggle.
  ipcMain.handle("set-pins", (_event, ids, on) => {
    const rels = (Array.isArray(ids) ? ids : []).flatMap((id) =>
      typeof id === "string" && _idIndex[id] ? pinPath(_idIndex[id]) : [],
    );
    if (rels.length) {
      const notesDir = getNotesDir();
      assertVaultPresent(notesDir);
      changePinFile(notesDir, on ? { added: rels } : { removed: rels });
    }
    return pinnedIds();
  });
  // A note opened from outside the app (openRequests.ts), by its path in the
  // open storage location: its id, and the note itself when the index has
  // not met the file yet (made a moment ago, the watcher still settling). It
  // is read and indexed here as the watcher would; the watcher's own report
  // then finds the same note, unchanged.
  ipcMain.handle("note-at", (_event, rel) => {
    if (typeof rel !== "string") return null;
    const known = indexedIdAt(rel);
    if (known) return { id: known };
    const notesDir = getNotesDir();
    const filePath = insideVault(notesDir, rel);
    if (!filePath || !fs.existsSync(filePath)) return null;
    const note = parseNoteFile(filePath, notesDir);
    if (!note) return null;
    saveIndex(notesDir);
    const { _filePath, _version, ...found } = note;
    return { id: found.id, note: found };
  });

  // An offloaded note, downloaded: its text off the main thread, then parsed
  // as any note is. Null when its file is gone or the download failed.
  ipcMain.handle("download-note", async (_event, id) => {
    const notesDir = getNotesDir();
    const relPath = _idIndex[id];
    if (!relPath) return null;
    const filePath = path.join(notesDir, relPath);
    try {
      await readDownloading(filePath);
    } catch (error) {
      trace("M", "download-note failed", relPath, String(error));
      return null;
    }
    return parseNoteFile(filePath, notesDir);
  });

  // Writes the note and answers with the path and basename the file actually
  // got. A requested title may not survive the filesystem — a namesake
  // forces a `-2` suffix, characters a filename cannot hold become `_`, edges
  // are trimmed, a blank name becomes `Untitled` — and the renderer adopts the
  // returned `title` so what the user sees is what a restart will read. A
  // name the disk already holds is never rewritten (`noteToFilePath`). This
  // handler is the one place that knows the final name; nothing in the UI
  // second-guesses it.
  //
  // An offloaded note holds no text here, so only its name or folder can
  // have changed: its file is downloaded first (off the main thread) and its
  // own text is what it writes. Every other save is synchronous, so from the
  // write on no watcher event can arrive before the claim.
  ipcMain.handle("outside-move-taken", (_event, id) => {
    if (typeof id === "string") _outsideMoves.delete(id);
  });

  ipcMain.handle("write-note", (_event, note) => {
    const notesDir = getNotesDir();
    assertVaultPresent(notesDir);
    const relPath = _idIndex[note.id];
    const filePath = relPath ? path.join(notesDir, relPath) : null;
    if (!filePath || !(note.offloaded || isOffloaded(filePath))) return writeNote(note, null);
    return readDownloading(filePath).then((diskBody) => {
      if (!note.offloaded) return writeNote(note, diskBody);
      const n = parseNoteFile(filePath, notesDir);
      if (!n) throw new Error("The offloaded note could not be read");
      // The text about to be written is this one, not the window's.
      if (n._version) versionsTaken([[note.id, n._version]]);
      return writeNote({ ...note, content: { ...n.content, title: note.title } }, diskBody);
    });
  });

  // Where a note's file was before a rename the app made, until a write
  // answers with it (`renamedFrom`): the links that named it there follow
  // (utils/linkRewrite). Kept across a write that failed after its rename, or
  // the retry, which renames nothing, would answer without it and the links
  // would stay behind for good. The first place wins: a second rename before
  // any answer is still a rename away from where the links point.
  const renamedFromPending = new Map();
  function rememberRenamedFrom(id, fromPath, notesDir) {
    if (renamedFromPending.has(id)) return;
    const dir = path.relative(notesDir, path.dirname(fromPath));
    renamedFromPending.set(id, {
      title: path.basename(fromPath, ".md"),
      folder: dir ? dir.split(path.sep).join("/") : null,
    });
  }
  function takeRenamedFrom(id, result) {
    const from = renamedFromPending.get(id);
    if (from) {
      result.renamedFrom = from;
      renamedFromPending.delete(id);
    }
    return result;
  }

  /**
   * `diskBody`: the file's text when a download has just read it. `attempt`: a
   * file that changed while the save was being written has it start over, and
   * be judged by what is there now; one that never holds still fails the save.
   */
  function writeNote(written, diskBody, attempt = 1) {
    const notesDir = getNotesDir();
    assertVaultPresent(notesDir);
    let note = written;
    // The note's own file, if it has one (a title or folder change is a rename away from it).
    let existingRelPath = _idIndex[note.id];
    let existingPath = existingRelPath ? path.join(notesDir, existingRelPath) : null;

    // The file renamed or moved outside the app, and the watcher not told yet
    // (it waits for a file to settle): written at the old path, the save made
    // the file there again, the watcher then saw no move, and the moved file
    // read as a new note while typing went on into the old name. The save
    // follows the file by its inode, as the watcher would, tells the window,
    // and claims the unlink still to come.
    if (existingPath && !fs.existsSync(existingPath)) {
      const moved = relocateNote(existingPath, notesDir);
      if (moved) {
        watcher.claimUnlink(existingPath);
        trace("M", "write-note follows outside move", existingRelPath, "→", _idIndex[note.id]);
        const win = getMainWindow();
        win?.webContents.send("file-moved", moved.note);
        if (moved.displaced)
          win?.webContents.send("file-deleted", { filePath: moved.note._filePath });
        existingRelPath = _idIndex[note.id];
        existingPath = path.join(notesDir, existingRelPath);
      }
    }
    // A save sent before the window took up an outside move carries the name
    // the note had before it. That is not the user renaming the note back:
    // written as a rename, it moved the file back to the old name under the
    // other app's feet. It is written under the name the file has now. The
    // window's word that it has the new name ends this (messages from it
    // arrive in order), so a rename the user makes after is the rename it is.
    const before = _outsideMoves.get(note.id);
    if (before && existingRelPath) {
      const stale = before.some(
        (b) => b.title === note.title && b.folder === (note.folder ?? null),
      );
      if (stale) {
        const now = nameOf(existingRelPath);
        note = {
          ...note,
          title: now.title,
          folder: now.folder,
          content: { ...note.content, title: now.title },
        };
      }
    }

    // A save never lands over a version the window has not taken. The note's
    // file can change under it: an edit in another app inside the write
    // debounce, one the watcher has yet to report (it waits for the file to
    // settle for 300 ms), or one this process has read and the window has not
    // yet heard of or kept its own text over. Written over, the outside edit
    // would be lost, its event dropped as this save's echo. So the bytes on
    // disk are compared with the version the window holds, and a mismatch
    // refuses the write, moves nothing, and hands the renderer the disk
    // version as the outside change it is; the renderer keeps both, exactly as it does for a
    // change the watcher reports first, and says it has taken it
    // (`versionsTaken`). A note with no text in the window is only ever moved.
    const identity = _identity.get(note.id);
    let onDisk = null;
    if (existingPath && !note.unreadable && fs.existsSync(existingPath)) {
      onDisk = diskBody ?? fs.readFileSync(existingPath, "utf-8");
      if (identity?.hash && hashOf(onDisk) !== identity.hash) {
        trace("M", "write-note refused: file changed on disk", existingRelPath);
        return { stale: true, note: parseNoteFile(existingPath, notesDir) };
      }
    }

    if (note.unreadable || _unreadable.has(note.id))
      return moveUnreadable(note, existingPath, existingRelPath);

    const finalPath = writePathFor(note, notesDir, existingRelPath, existingPath);
    const traceStart = Date.now();
    trace(
      "M",
      "write-note start",
      path.relative(notesDir, finalPath),
      "blocks",
      note.content?.blocks?.length ?? 0,
    );

    // Ensure directory exists
    fs.mkdirSync(path.dirname(finalPath), { recursive: true });

    // A rename or a move renames the note's own file first, then writes the
    // new text into it: the operating system's rename is all or nothing, so
    // at every instant the note is one file, under one name, never two and
    // never none. Writing the new file and then unlinking the old one left a
    // duplicate if the app died in between, and a note with a new id (its
    // history cut loose) if it died before the index was saved. The index is
    // saved straight after the rename; a crash before even that still keeps
    // the id, since the file holds the text its history last kept (a note
    // renamed while the app was closed). A case-only rename goes the same way,
    // so the volume records the new casing. The watcher reports the move as an
    // unlink of the old name (claimed here) and an add of the new (the
    // write's own echo). The directory it leaves stays, however empty.
    const hadFile = !!existingPath && fs.existsSync(existingPath);
    const renaming = hadFile && existingPath !== finalPath;
    // Which file the note ends up as: this one renamed, or the one written.
    let made = renaming ? fileIdentity(existingPath) : null;
    if (renaming) {
      watcher.claimUnlink(existingPath);
      try {
        renameWithRetry(existingPath, finalPath);
      } catch (error) {
        watcher.releaseUnlinkClaim(existingPath);
        throw error;
      }
      _idIndex[note.id] = path.relative(
        notesDir,
        path.join(path.dirname(finalPath), realBasename(finalPath)),
      );
      saveIndex(notesDir);
      rememberRenamedFrom(note.id, existingPath, notesDir);
      watcher.noteMoved?.(existingPath, path.join(notesDir, _idIndex[note.id]));
    }

    // Serialize — just markdown body, no frontmatter; restore the file's
    // original line-ending style (content.eol is set by parseNoteFile)
    const bodyMd = applyEol(blocksToMarkdown(note.content?.blocks || []), note.content?.eol);

    // A rename that leaves the text as it was is the rename alone. Rewriting
    // the same bytes swaps a new file in under the new name, and a sync client
    // takes that for a new file and the old one deleted: in Dropbox the note
    // lost its id, its version history, and a phone saw no rename.
    if (!(renaming && holds(finalPath, diskBody, bodyMd))) {
      try {
        made = writeFileAtomic(finalPath, bodyMd, { replacing: onDisk });
      } catch (error) {
        if (!(error instanceof ChangedWhileWriting) || attempt >= 5) throw error;
        trace("M", "write-note starts over: the file changed meanwhile", finalPath);
        return writeNote(written, null, attempt + 1);
      }
    }
    // Claimed after the write: a claim describes bytes that are on disk. The
    // handler is synchronous, so no watcher event can arrive in between.
    watcher.claimWrite(finalPath, bodyMd);

    // Index and report the entry the volume actually holds. On disk the
    // basename is the note's title; `readAllNotes` reads it back as such.
    const realPath = path.join(path.dirname(finalPath), realBasename(finalPath));
    _idIndex[note.id] = path.relative(notesDir, realPath);
    // The atomic write made a new inode; the note's identity is that file now.
    // The file can be gone already, moved or deleted outside the app the
    // moment it landed. The write still happened, so it still answers as done:
    // thrown, the renderer kept the note dirty and its retry wrote the file
    // back. The watcher's unlink then finds the file elsewhere (a rename), or
    // nowhere, and is the delete it is.
    recordWrite(note.id, made, bodyMd);
    saveIndex(notesDir);
    history.recordWrite(note.id, bodyMd);
    keepSeenSoon();

    trace(
      "M",
      "write-note done",
      path.relative(notesDir, realPath),
      `${Date.now() - traceStart}ms`,
      `${bodyMd.length}b`,
    );
    const result = { filePath: realPath, title: path.basename(realPath, ".md") };
    keepAutoName(note.id, isAutoNamed(note) ? result.title : null);
    // The first write of a note: it has had no name before this one.
    if (!hadFile) result.created = true;
    // Which file it is, so a note can be taken back only while it is that one
    // (`trash-untouched-note`).
    result.file = made;
    takeRenamedFrom(note.id, result);
    // The downloaded text goes back with the answer, so the note stops being offloaded.
    if (note.offloaded) result.downloaded = { ...note, offloaded: undefined };
    return result;
  }

  /**
   * A note the app cannot edit as text keeps its file's bytes: a rename or a
   * move is the file renamed, whatever text the note handed in holds, and
   * nothing is ever written. The bytes are claimed as the watcher will read
   * them, so the move's own events are known for echoes.
   */
  function moveUnreadable(note, existingPath, existingRelPath) {
    const notesDir = getNotesDir();
    if (!existingPath || !fs.existsSync(existingPath))
      throw new Error("A note that cannot be read has no file to keep");
    const finalPath = writePathFor(note, notesDir, existingRelPath, existingPath);
    if (finalPath !== existingPath) {
      fs.mkdirSync(path.dirname(finalPath), { recursive: true });
      watcher.claimUnlink(existingPath);
      try {
        fs.renameSync(existingPath, finalPath);
      } catch (error) {
        watcher.releaseUnlinkClaim(existingPath);
        throw error;
      }
      rememberRenamedFrom(note.id, existingPath, notesDir);
      trace("M", "unreadable note moved", path.relative(notesDir, finalPath));
      try {
        watcher.claimWrite(finalPath, fs.readFileSync(finalPath, "utf-8"));
      } catch {
        // Unreadable even to claim: its add is the change it looks like.
      }
    }
    const realPath = path.join(path.dirname(finalPath), realBasename(finalPath));
    _idIndex[note.id] = path.relative(notesDir, realPath);
    saveIndex(notesDir);
    return takeRenamedFrom(note.id, {
      filePath: realPath,
      title: path.basename(realPath, ".md"),
    });
  }

  // Recently Deleted: the notes the app sent to the Trash in the last 30 days,
  // by the place they had; one put back where it was (its folder made again if
  // it went, a `-2` if the name is taken), keeping its id so its history is its
  // own again; one deleted for good.
  ipcMain.handle("list-deleted-notes", () =>
    history.listDeleted().map(({ id, path: rel, at }) => {
      const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
      return {
        id,
        name: rel.slice(rel.lastIndexOf("/") + 1).replace(/\.md$/, ""),
        folder: dir,
        at,
      };
    }),
  );

  ipcMain.handle("restore-deleted-note", async (_event, id) => {
    if (typeof id !== "string") return null;
    const found = history.deletedText(id);
    if (!found) return null;
    const notesDir = getNotesDir();
    assertVaultPresent(notesDir);
    const target = insideVault(notesDir, found.path);
    if (!target || !target.endsWith(".md")) return null;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const finalPath = ensureUniqueFilePath(target);
    // Before the file is there: a pass that finds it must know it is no leftover.
    await noteRestored(path.relative(notesDir, finalPath).split(path.sep).join("/"));
    // Free when it was asked for: a file that has come since is not written over.
    writeFileAtomic(finalPath, found.text, { replacing: null });
    watcher.claimWrite(finalPath, found.text);
    _idIndex[id] = path.relative(notesDir, finalPath);
    saveIndex(notesDir);
    const note = parseNoteFile(finalPath, notesDir);
    history.noteRestored(id);
    trace("M", "restored deleted note", path.relative(notesDir, finalPath));
    return note;
  });

  // Its last text, to look at before it comes back: read from the history
  // store, nothing written to the vault.
  ipcMain.handle("read-deleted-note", (_event, id) =>
    typeof id === "string" ? (history.deletedText(id)?.text ?? null) : null,
  );

  ipcMain.handle("purge-deleted-note", (_event, id) =>
    typeof id === "string" ? history.purgeDeleted(id) : false,
  );

  ipcMain.handle("save-image", (_event, { fileName, dataBase64 }) => {
    const notesDir = getNotesDir();
    assertVaultPresent(notesDir);
    const finalPath = newAttachmentPath(notesDir, fileName);
    fs.writeFileSync(finalPath, Buffer.from(dataBase64, "base64"));
    attachmentAdded(notesDir, finalPath);
    return path.basename(finalPath);
  });

  ipcMain.handle("save-attachment", (_event, { fileName, dataBase64 }) => {
    const notesDir = getNotesDir();
    assertVaultPresent(notesDir);
    const finalPath = newAttachmentPath(notesDir, fileName);
    fs.writeFileSync(finalPath, Buffer.from(dataBase64, "base64"));
    attachmentAdded(notesDir, finalPath);
    const size = fs.statSync(finalPath).size;
    return { filename: path.basename(finalPath), size };
  });

  ipcMain.handle("resolve-attachment", (_event, filename) =>
    vaultAttachment(getNotesDir(), filename),
  );

  // The vault path of the file an embed names, read from its note's folder.
  ipcMain.handle("locate-attachment", (_event, src, noteFolder, markdown) =>
    typeof src === "string"
      ? locateAttachment(
          getNotesDir(),
          src,
          typeof noteFolder === "string" ? noteFolder : null,
          markdown === true,
        )
      : null,
  );

  // The two `shell` handlers take absolute paths (a resolved attachment, a
  // note's file, the vault itself for Reveal in Finder) and open nothing
  // outside the vault.
  ipcMain.handle("open-path", async (_event, absolutePath) => {
    const abs = insideVault(getNotesDir(), absolutePath);
    if (abs && fs.existsSync(abs)) await shell.openPath(abs);
  });

  // A file shown in the note's place (a PDF): its bytes, for the renderer to
  // draw. Inside the vault only, and only a file; null for anything else, or
  // past the cap, so a stray path can never stream the disk into the window.
  ipcMain.handle("read-vault-file", async (_event, relPath) => {
    const abs = typeof relPath === "string" ? insideVault(getNotesDir(), relPath) : null;
    const stat = abs ? fs.statSync(abs, { throwIfNoEntry: false }) : null;
    if (!stat?.isFile() || stat.size > MAX_VIEWED_FILE_BYTES) return null;
    try {
      return await fs.promises.readFile(abs);
    } catch {
      return null;
    }
  });

  ipcMain.handle("show-item-in-folder", (_event, absolutePath) => {
    const abs = insideVault(getNotesDir(), absolutePath);
    if (abs && fs.existsSync(abs)) shell.showItemInFolder(abs);
  });

  // File → Show in Finder: the open note's file, found by its id in the index
  // (the renderer knows the note, not where the disk put it).
  ipcMain.handle("reveal-note", (_event, noteId) => {
    const rel = typeof noteId === "string" ? _idIndex[noteId] : undefined;
    const abs = rel ? insideVault(getNotesDir(), rel) : null;
    if (abs && fs.existsSync(abs)) shell.showItemInFolder(abs);
  });

  // A note links to an attachment that is not in the vault: the person picks
  // the file wherever it went, and it is copied in under the name the note
  // already links to, so the link resolves and the note changes no byte.
  // True once the file is there (already, or copied); false when cancelled.
  // Copied in under the name the lookup reads from the embed (`attachmentRef`):
  // `my%20picture.svg` decoded, a `#page=2` dropped, so the card finds it.
  ipcMain.handle("find-attachment", async (_event, src, markdown = false) => {
    const notesDir = getNotesDir();
    const filename = typeof src === "string" ? attachmentRef(src, markdown === true) : null;
    if (!filename) return false;
    const dest = insideVault(notesDir, path.join("attachments", filename));
    if (!dest) return false;
    if (fs.existsSync(dest)) return true;
    const result = await dialog.showOpenDialog(getMainWindow(), {
      properties: ["openFile"],
      defaultPath: _lastPickDir,
      message: `Find ${path.basename(filename)}`,
    });
    if (result.canceled || !result.filePaths[0]) return false;
    _lastPickDir = path.dirname(result.filePaths[0]);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(result.filePaths[0], dest, fs.constants.COPYFILE_EXCL);
    attachmentAdded(notesDir, dest);
    return true;
  });

  // One picker for /file and /image (pictures only), with one size limit:
  // the image picker had none, and read a picture of any size whole.
  const pickOne = async (filters) => {
    const result = await dialog.showOpenDialog(getMainWindow(), {
      properties: ["openFile"],
      filters,
      defaultPath: _lastPickDir,
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const filePath = result.filePaths[0];
    _lastPickDir = path.dirname(filePath);
    const size = fs.statSync(filePath).size;
    const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB
    if (size > MAX_FILE_SIZE) {
      dialog.showMessageBoxSync(getMainWindow(), {
        type: "warning",
        message: "File too large",
        detail: `The selected file is ${(size / 1024 / 1024).toFixed(0)} MB. Maximum allowed size is 100 MB.`,
      });
      return null;
    }
    const dataBase64 = fs.readFileSync(filePath).toString("base64");
    return { fileName: path.basename(filePath), dataBase64, size };
  };
  ipcMain.handle("pick-file", () => pickOne(undefined));
  ipcMain.handle("pick-image-file", () =>
    pickOne([{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"] }]),
  );

  ipcMain.handle("get-file-size", (_event, filename) => {
    const abs = vaultAttachment(getNotesDir(), filename);
    return abs ? (fs.statSync(abs, { throwIfNoEntry: false })?.size ?? null) : null;
  });

  ipcMain.handle("copy-image-to-clipboard", async (_event, filename) => {
    const absPath = vaultAttachment(getNotesDir(), filename);
    if (!absPath) return false;
    try {
      // Electron 44's clipboard is the W3C one: `writeImage` went, and an
      // image is written as a PNG blob, whatever the file's own format.
      const png = nativeImage.createFromPath(absPath).toPNG();
      await clipboard.write([
        new ClipboardItem({ "image/png": new Blob([png], { type: "image/png" }) }),
      ]);
      return true;
    } catch {
      return false;
    }
  });

  // Copy text: the note's Markdown as text, and as HTML for apps that take
  // formatting. Written here rather than by the page's copy event, so it works
  // from the menu bar too, which gives the page no gesture to copy with.
  ipcMain.handle("copy-text-to-clipboard", async (_event, { text, html } = {}) => {
    if (typeof text !== "string") return false;
    try {
      const item = { "text/plain": new Blob([text], { type: "text/plain" }) };
      if (typeof html === "string" && html)
        item["text/html"] = new Blob([html], { type: "text/html" });
      await clipboard.write([new ClipboardItem(item)]);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle("open-external", async (_event, url) => {
    if (typeof url === "string" && /^https?:\/\//i.test(url)) {
      await shell.openExternal(url);
    }
  });
}

export {
  insideVault,
  noteText,
  realBasename,
  vaultAttachment,
  sanitizeFilename,
  MAX_NAME_BYTES,
  MAX_NOTE_BYTES,
  ensureUniqueFilePath,
  hashOf,
  relocateNote,
  getIdIndex,
  goneNoteAt,
  setIndexDir,
  indexPath,
  loadIndex,
  saveIndex,
  parseNoteFile,
  versionsTaken,
  keepSeen,
  readAllNotes,
  walkNoteFiles,
  registerNoteFileIPC,
};
