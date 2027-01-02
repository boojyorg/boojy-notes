import { contentHash } from "../sync/contentHash";
import type { Note, NoteData } from "../types/notes";
import { attachmentRef, pickAttachment } from "../utils/attachmentPath";
import { applyEol, blocksToMarkdown, detectEol, markdownToBlocks } from "../utils/markdown";
import {
  changeFolderStyles,
  FOLDER_STYLES_FILE,
  type FolderStyleChange,
  type FolderStyleChoice,
  type FolderStyleList,
  parseFolderStyles,
  serializeFolderStyles,
} from "../utils/folderStyles";
import { VAULT_FILES } from "../sync/vaultFiles";
import { changePins, PINS_FILE, type PinChange, parsePins, serializePins } from "../utils/pinned";
import { conflictCopyTitle } from "../utils/conflictCopy";
import { genNoteId } from "../utils/storage";
import { createEditTimes } from "./editTimes";
import type { FileOps } from "./files";
import { strayWork } from "./journal";
import { inAttachments, isNote } from "./listedNotes";
import type { SyncStore } from "../sync/syncWorker";
import type { LocalMove } from "../sync/types";
import { type KeptNote, type PutBack, type UnsavedNote, unsavedNotes } from "./unsaved";

/**
 * The phone's vault: ordinary `.md` files in the app's private storage,
 * edited by the app and synced by the engine. It answers the calls the
 * desktop's main process answers for the editor (read all notes, write one,
 * trash one, folders), and it is also the engine's LocalStore, so a file the
 * engine changes reaches the editor as the desktop watcher's events would:
 * changed, moved or deleted on disk, taken by the same code.
 *
 * A deleted note leaves the vault for `deleted/<when>/<where it was>`, its
 * bytes untouched, and is Recently Deleted for 30 days: the desktop's list,
 * view, Restore and delete-for-good calls, answered here. `state/deleted.json`
 * keeps each one's id, so it comes back as the same note. Every step is
 * ordered so a crash between two leaves a state the next read puts right:
 * the bin's entry is written before its file moves in and dropped after it
 * moves out (an entry without its file is dropped, a file without an entry is
 * adopted under a new id, kept from then on). A restore is also noted for
 * sync (`state/restored.json`, `restored`): a pass that binned the note
 * and died before recording it would otherwise delete it again.
 *
 * Every operation runs one at a time. A save the editor asked for before the
 * engine changed that note's file is refused as stale (the editor then keeps
 * both versions), and the engine is refused a change to a note whose save is
 * waiting (its next pass sees both sides changed and keeps both).
 */

export const VAULT = "vault";
const UNREADABLE = Symbol("unreadable");
const STATE = "state";
const TRASH = "deleted";
const DAY = 24 * 60 * 60 * 1000;
const DELETED_KEEP_MS = 30 * DAY;
/** A kept hash is believed only for a file last modified this long before the hashes were saved. */
const HASH_SETTLED_MS = 2000;
/** A file's hash, the stamp (size and modified time) it holds for, and when that stamp was listed. */
type KeptHash = { stamp: string; hash: string; at: number };
/** A note's text as last read, the stamp it holds for, and when that stamp was listed. */
type KeptText = { stamp: string; text: string; at: number };
/**
 * Past this many characters of notes, their text is not kept between starts:
 * the file is written whole, through the bridge, and a start reads as it did.
 */
const KEPT_TEXT_MAX = 6_000_000;

type PhoneNote = Note & { id: string; _filePath?: string };
type Listener<T> = (payload: T) => void;

/** A note in the bin: its file under `deleted/` (`<when>/<where it was>`), and when it went. */
interface BinEntry {
  path: string;
  at: number;
}

/** Recently Deleted's row, as the desktop's `list-deleted-notes` answers it. */
export interface DeletedNoteRow {
  id: string;
  name: string;
  /** The folder it was in, vault-relative; "" at the root. */
  folder: string;
  at: number;
}

export interface PhoneVaultAPI {
  getNotesDir(): Promise<string>;
  readAllNotes(): Promise<NoteData>;
  writeNote(note: Note): Promise<{ title: string } | { stale: true; note: PhoneNote | null }>;
  /**
   * The notes whose saves failed, all of them, as the window now holds them:
   * kept in the app's private storage for the next start (`unsaved.ts`). An
   * empty list says everything has been saved since.
   */
  keepUnsaved(notes: UnsavedNote[]): Promise<void>;
  trashNote(id: string): Promise<{ trashed?: true; missing?: true }>;
  readFolders(): Promise<string[]>;
  readOtherFiles(): Promise<never[]>;
  /** The vault path of the file an embed names, as the desktop finds it (`attachmentPath.ts`). */
  locateAttachment(
    src: string,
    noteFolder: string | null,
    markdown?: boolean,
  ): Promise<string | null>;
  createFolder(rel: string): Promise<{ path: string }>;
  renameFolder(from: string, to: string): Promise<{ path: string }>;
  deleteFolder(rel: string): Promise<{ removed: boolean }>;
  duplicateFolder(rel: string): Promise<never>;
  /** Recently Deleted: the notes deleted in the last 30 days, newest first (older ones go). */
  listDeletedNotes(): Promise<DeletedNoteRow[]>;
  readDeletedNote(id: string): Promise<string | null>;
  /** Back where it was, the folder made again, `-2` if the name is taken, the same id. */
  restoreDeletedNote(id: string): Promise<PhoneNote | null>;
  purgeDeletedNote(id: string): Promise<boolean>;
  onDeletedNotesChanged(cb: Listener<void>): () => void;
  /** The pinned notes this phone knows, by id, in order (`.boojy/pinned.json`). */
  readPins(): Promise<string[]>;
  togglePin(id: string): Promise<string[]>;
  placePin(id: string, beforeId: string | null): Promise<string[]>;
  onPinsChanged(cb: Listener<void>): () => void;
  /** Folders' icons and colours, by path (`.boojy/folders.json`). */
  readFolderStyles(): Promise<FolderStyleList>;
  styleFolder(path: string, choice: FolderStyleChoice): Promise<FolderStyleList>;
  onFolderStylesChanged(cb: Listener<void>): () => void;
  onFileChanged(cb: Listener<PhoneNote>): () => void;
  onFileMoved(cb: Listener<PhoneNote>): () => void;
  /** Notes found to have been last edited earlier than was thought, by id; their text is as it was. */
  onEditTimes(cb: Listener<Record<string, number>>): () => void;
  onFileDeleted(cb: Listener<void>): () => void;
  onFoldersChanged(cb: Listener<void>): () => void;
  onAttachmentsChanged(cb: Listener<void>): () => void;
}

// ─── Names (the desktop's rules, electron/noteFileManager.js) ───

const MAX_NAME_BYTES = 200;
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)$/i;
const encoder = new TextEncoder();

function capBytes(name: string) {
  if (encoder.encode(name).length <= MAX_NAME_BYTES) return name;
  let out = "";
  for (const ch of name) {
    if (encoder.encode(out + ch).length > MAX_NAME_BYTES) break;
    out += ch;
  }
  return out;
}

export function sanitizeFilename(name: string) {
  let safe = capBytes(name.replace(/[<>:"/\\|?*#^[\]\x00-\x1f]/g, "_")).trim() || "Untitled";
  if (safe.startsWith(".")) safe = `_${safe.slice(1)}`;
  const dot = safe.indexOf(".");
  const stem = (dot === -1 ? safe : safe.slice(0, dot)).trimEnd();
  if (WINDOWS_DEVICE.test(stem)) safe = `${stem}_${dot === -1 ? "" : safe.slice(dot)}`;
  return safe;
}

/**
 * A folder's name, as the desktop's (`electron/folders.ts`): a filename's
 * rules, no trailing dots or spaces (Windows drops them from a folder), and
 * never `attachments`, the desktop's attachment store, which hides its notes.
 */
export function sanitizeFolderName(name: string) {
  const trailing = /[. ]+$/;
  const safe = sanitizeFilename(name.replace(trailing, "")).replace(trailing, "") || "Untitled";
  return safe === "attachments" ? `_${safe}` : safe;
}

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join("/");
const parentOf = (rel: string) => rel.split("/").slice(0, -1).join("/") || null;
const baseName = (rel: string) => (rel.split("/").pop() ?? "").replace(/\.md$/, "");
const hidden = (name: string) => name.startsWith(".");
/** How long the editor's notice of new or gone attachments waits for the rest of a run. */
const ATTACHMENT_NOTICE_MS = 100;
/** The first segment of a bin path is when it went; the rest is where it was. */
const splitBinPath = (path: string) => {
  const at = path.indexOf("/");
  return { stamp: path.slice(0, at), rel: path.slice(at + 1) };
};
const stampOf = (at: number) => new Date(at).toISOString().replace(/[:.]/g, "-");
const STAMP_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/;
const timeOfStamp = (stamp: string) => {
  const m = STAMP_RE.exec(stamp);
  return m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) : null;
};
const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/**
 * The phone's file calls in flight at once. Each is a round trip to Android;
 * overlapped they took a quarter of the time one after another did (17 notes:
 * 209 ms, 58 ms), and a bound keeps a large vault from asking thousands at once.
 */
const IN_FLIGHT = 8;

/** `fn` over `items`, at most `limit` running at a time; results in `items`' order. */
async function mapLimited<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  limit = IN_FLIGHT,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * What sync knew goes from a location's own files (the record, restores
 * waiting for it); the notes stay. With no record the next pass merges, and
 * deletes nothing: for a disconnect, and for a notes folder chosen again.
 */
export async function forgetSync(files: FileOps) {
  for (const name of ["sync-record.json", "restored.json", "moved.json"]) {
    if (await files.exists(join(STATE, name))) await files.remove(join(STATE, name));
  }
}

/** One operation at a time, in the order asked. */
function createLock() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const run = tail.then(work, work);
    tail = run.catch(() => {});
    return run;
  };
}

export function createPhoneVault(
  disk: FileOps,
  {
    onLocalChange = () => {},
    now = () => Date.now(),
    /** Where the notes are (a picked folder's address): text kept for one place is not another's. */
    place = "",
  } = {},
) {
  const lock = createLock();
  const abs = (rel: string) => join(VAULT, rel);

  // The content hashes sync asked for (`hash`), each kept while its file's
  // stamp (size and modified time, as the latest walk listed it) holds, so a
  // pass reads only what changed: reading every file each pass held up
  // Android's UI thread, which draws the page. Every write, rename and removal
  // the app makes forgets what it touched, so a rewrite within one modified
  // time at the same size is never taken for the old bytes; forgotten
  // whether the call succeeds or not, as a failed write may still have landed.
  // Nothing else writes the app's private storage; a picked folder is other
  // apps' too, and `checkOutside` looks for what they changed.
  const stamps = new Map<string, string>();
  const hashes = new Map<string, KeptHash>();
  /** When the latest walk began: the stamps a hash or an edit time is checked at are that walk's. */
  let walkedAt = 0;
  /** A note file's stamp when its text was last read and found to be what `seen` holds. */
  const sighted = new Map<string, string>();
  /** Forgets `path`; `folder` also what was under it (a rename may move a folder). */
  const forget = (path: string, folder = false) => {
    if (!path.startsWith(`${VAULT}/`)) return;
    stamps.delete(path);
    hashes.delete(path);
    sighted.delete(path);
    if (!folder) return;
    for (const map of [stamps, hashes, sighted])
      for (const key of [...map.keys()]) if (key.startsWith(`${path}/`)) map.delete(key);
  };
  // When each note was last edited, where its file's modified time can't say
  // (`editTimes.ts`). Every write the app makes is an edit unless its maker
  // says otherwise after it; a rename, and the way into and out of the bin,
  // carries the time along.
  const times = createEditTimes(disk);
  const timed = (path: string) => path.startsWith(`${VAULT}/`) || path.startsWith(`${TRASH}/`);
  const files: FileOps = {
    ...disk,
    async write(path, bytes) {
      try {
        await disk.write(path, bytes);
      } finally {
        forget(path);
        if (timed(path)) {
          await times.load();
          times.forget(path);
          times.save();
        }
      }
      attachmentMoved(null, path);
    },
    async rename(from, to) {
      const edited = await editedBeforeBin(from, to);
      try {
        await disk.rename(from, to);
      } finally {
        forget(from, true);
        forget(to, true);
      }
      if (timed(from)) {
        times.move(from, to);
        if (edited) times.keep(to, edited);
        times.save();
      }
      attachmentMoved(from, to);
    },
    async remove(path) {
      try {
        await disk.remove(path);
      } finally {
        forget(path);
      }
      if (timed(path)) {
        await times.load();
        times.forget(path);
        times.save();
      }
      attachmentMoved(path, null);
    },
  };

  /**
   * The edit time of a note going into or out of the bin, when only its
   * modified time holds it: with a picked folder that is a copy between two
   * stores, stamped afresh. Null when there is nothing to carry; never a
   * reason for the move to fail.
   */
  const editedBeforeBin = async (from: string, to: string) => {
    if (!timed(from)) return null;
    await times.load();
    const crosses = from.startsWith(`${VAULT}/`) !== to.startsWith(`${VAULT}/`);
    if (!crosses || !isNote(from) || times.has(from)) return null;
    try {
      const [at, bytes] = await Promise.all([disk.mtime(from), disk.read(from)]);
      return at && bytes ? { at, hash: await contentHash(bytes) } : null;
    } catch {
      return null;
    }
  };

  /** note id → its file, vault-relative. Kept across launches, so ids are stable. */
  let index: Record<string, string> | null = null;
  /** The text the editor last read or wrote, per note: a save over anything else is stale. */
  const seen = new Map<string, string>();
  /** Ordering stamps: when the engine last changed a note, and when each save was asked for. */
  let clock = 0;
  const changedAt = new Map<string, number>();
  /** When the engine last renamed a note, and the name it had before. */
  const movedAt = new Map<string, { at: number; title: string; folder: string | null }>();
  /**
   * Where a note's last save failed. A picked folder keeps that save to
   * finish at the next start; once the note is saved at another path, or
   * deleted, finishing it would make a note nobody has.
   */
  const failedAt = new Map<string, string>();
  const forgetFailedSave = async (id: string, savedAt?: string) => {
    const rel = failedAt.get(id);
    if (rel === undefined) return;
    if (rel !== savedAt) await files.forgetSave?.(abs(rel));
    failedAt.delete(id);
  };
  /**
   * The hashes of what a note's failed saves held: a picked folder may finish
   * one at the next start, and that text is then this note's, not a clash.
   */
  const triedText = new Map<string, Set<string>>();
  const unsaved = unsavedNotes(files, `${now().toString(36)}-${genNoteId()}`);
  /** Saves asked for and not yet done, per note. */
  const waiting = new Map<string, number>();

  const listeners = {
    changed: new Set<Listener<PhoneNote>>(),
    moved: new Set<Listener<PhoneNote>>(),
    editTimes: new Set<Listener<Record<string, number>>>(),
    deleted: new Set<Listener<void>>(),
    folders: new Set<Listener<void>>(),
    bin: new Set<Listener<void>>(),
    attachments: new Set<Listener<void>>(),
    pins: new Set<Listener<void>>(),
    folderStyles: new Set<Listener<void>>(),
  };
  const emit = <T>(set: Set<Listener<T>>, payload: T) => {
    for (const cb of set) cb(payload);
  };
  const subscribe =
    <T>(set: Set<Listener<T>>) =>
    (cb: Listener<T>) => {
      set.add(cb);
      return () => set.delete(cb);
    };

  /** The index as `ids.json` holds it, last read or written; null before it exists. */
  let savedIndex: string | null = null;
  const loadIndex = async () => {
    if (index) return index;
    const bytes = await files.read(join(STATE, "ids.json"));
    index = bytes ? JSON.parse(new TextDecoder().decode(bytes)) : {};
    if (bytes) savedIndex = JSON.stringify(index);
    return index as Record<string, string>;
  };
  const saveIndex = async () => {
    const was: Record<string, string> = savedIndex ? JSON.parse(savedIndex) : {};
    const text = JSON.stringify(index);
    await files.write(join(STATE, "ids.json"), encoder.encode(text));
    savedIndex = text;
    // A note renamed or moved, by the person or by a sync pass, keeps its pin;
    // one the index has only now met may be one a pin was waiting for.
    const moved = Object.entries(index ?? {})
      .filter(([id, rel]) => was[id] && was[id] !== rel)
      .map(([id, rel]): [string, string] => [was[id], rel]);
    if (moved.length) await pinsFollow({ moved });
    emit(listeners.pins, undefined);
  };

  // ─── Pinned notes: `.boojy/pinned.json`, the desktop's file by the desktop's rules ───

  const vaultFileText = async (rel: string) => {
    const bytes = await files.read(abs(rel));
    return bytes ? new TextDecoder().decode(bytes) : null;
  };
  /**
   * One change to the list as the file holds it now. Nothing is written when
   * the list comes out as it went in, and only a pin makes the file.
   */
  const changePinFile = async (change: PinChange) => {
    const text = await vaultFileText(PINS_FILE);
    if (text === null && !("toggle" in change || "placed" in change)) return;
    const before = parsePins(text);
    const after = changePins(before, change);
    if (after.length === before.length && after.every((p, i) => p === before[i])) return;
    await files.write(abs(PINS_FILE), encoder.encode(serializePins(after)));
    emit(listeners.pins, undefined);
    onLocalChange();
  };
  /** A change made on the person's behalf must never fail what caused it. */
  const pinsFollow = (change: PinChange) =>
    changePinFile(change).catch((error) =>
      console.error("The pinned notes could not be updated", error),
    );
  /** The pinned notes this phone knows, by id, in order. */
  const pinnedIds = async () => {
    await loadIndex();
    return parsePins(await vaultFileText(PINS_FILE)).flatMap((rel) => idAt(rel) ?? []);
  };
  const pinChange = (change: (rel: string) => PinChange, id: string) =>
    lock(async () => {
      const rel = (await loadIndex())[id];
      if (rel) await changePinFile(change(rel));
      return pinnedIds();
    });

  // ─── Folders' icons and colours: `.boojy/folders.json`, by the same rules ───

  const changeFolderStylesFile = async (change: FolderStyleChange) => {
    const text = await vaultFileText(FOLDER_STYLES_FILE);
    if (text === null && !("path" in change)) return;
    const before = parseFolderStyles(text);
    const next = serializeFolderStyles(changeFolderStyles(before, change));
    if (next === serializeFolderStyles(before)) return;
    await files.write(abs(FOLDER_STYLES_FILE), encoder.encode(next));
    emit(listeners.folderStyles, undefined);
    onLocalChange();
  };
  const folderStylesFollow = (change: FolderStyleChange) =>
    changeFolderStylesFile(change).catch((error) =>
      console.error("The folders' icons could not be updated", error),
    );
  const folderStyleList = async (): Promise<FolderStyleList> => [
    ...parseFolderStyles(await vaultFileText(FOLDER_STYLES_FILE)),
  ];

  const idAt = (rel: string) => {
    const key = rel.toLowerCase();
    for (const [id, p] of Object.entries(index ?? {})) if (p.toLowerCase() === key) return id;
    return null;
  };

  /**
   * What a caller already read of a file: its bytes, and the modified time the
   * same walk listed. Only `readAllNotes` has both; every other caller reads afresh.
   */
  type Known = { bytes: Uint8Array | null; mtime: number; text?: string };

  /** The file's text; null when it is gone, UNREADABLE when it is not UTF-8. */
  const readText = async (
    rel: string,
    known?: Known,
  ): Promise<string | null | typeof UNREADABLE> => {
    if (known?.text !== undefined) return known.text;
    const bytes = known ? known.bytes : await files.read(abs(rel));
    if (!bytes) return null;
    try {
      return strictUtf8.decode(bytes);
    } catch {
      return UNREADABLE;
    }
  };

  /**
   * A note as its file holds it; null only when the file is gone. A file the
   * editor cannot hold as text is listed as unreadable, as on the desktop:
   * no blocks, never written, only moved.
   */
  const parse = async (rel: string, known?: Known): Promise<PhoneNote | null> => {
    const raw = await readText(rel, known);
    // When its words were last edited: the file's modified time, unless that is when a copy landed.
    const lastModified = async (bytes: () => Uint8Array | null | Promise<Uint8Array | null>) => {
      await times.load();
      const mtime = known ? known.mtime : ((await files.mtime(abs(rel))) ?? Date.now());
      const stamp = stamps.get(abs(rel));
      const trusted = stamp && settled({ stamp, at: walkedAt }) ? stamp : undefined;
      const at = await times.of(abs(rel), mtime, bytes, trusted);
      times.save();
      return at;
    };
    if (raw === null) return null;
    if (raw === UNREADABLE) {
      const idx = await loadIndex();
      const id = idAt(rel) ?? genNoteId();
      idx[id] = rel;
      seen.delete(id);
      const title = baseName(rel);
      return {
        id,
        title,
        folder: parentOf(rel),
        content: { title, blocks: [] },
        lastModified: await lastModified(() => known?.bytes ?? files.read(abs(rel))),
        unreadable: "encoding",
      };
    }
    const idx = await loadIndex();
    const id = idAt(rel) ?? genNoteId();
    idx[id] = rel;
    seen.set(id, raw);
    const title = baseName(rel);
    const content: Note["content"] = { title, blocks: markdownToBlocks(raw) };
    if (detectEol(raw) === "\r\n") content.eol = "\r\n";
    return {
      id,
      title,
      folder: parentOf(rel),
      content,
      lastModified: await lastModified(() => known?.bytes ?? encoder.encode(raw)),
    };
  };

  /**
   * Every file and folder under the vault, vault-relative and sorted; dot
   * entries skipped. Each depth's folders are listed together, a few at a time.
   */
  const walk = async () => {
    const began = now();
    const found = {
      files: [] as string[],
      folders: [] as string[],
      mtimes: new Map<string, number>(),
    };
    const file = (path: string, entry: { size: number; mtime: number }) => {
      found.files.push(path);
      found.mtimes.set(path, entry.mtime);
      stamps.set(abs(path), `${entry.size}:${entry.mtime}`);
    };
    // A store that lists the whole vault in one call (a picked folder).
    const all = await files.walk?.(VAULT);
    for (const entry of all ?? []) {
      if (entry.path.split("/").some(hidden)) continue;
      if (entry.kind === "dir") found.folders.push(entry.path);
      else file(entry.path, entry);
    }
    let depth = all ? [] : [""];
    while (depth.length) {
      const listed = await mapLimited(depth, (rel) => files.list(abs(rel)));
      const deeper: string[] = [];
      depth.forEach((rel, i) => {
        for (const entry of listed[i]) {
          if (hidden(entry.name)) continue;
          const path = join(rel, entry.name);
          if (entry.kind === "dir") {
            found.folders.push(path);
            deeper.push(path);
          } else {
            file(path, entry);
          }
        }
      });
      depth = deeper;
    }
    found.files.sort();
    found.folders.sort();
    keepAttachments(found.files);
    // Only now: a walk that failed must not make the last one's stamps look older than they are.
    walkedAt = began;
    return found;
  };

  /** A file the editor lists as a note: `.md`, outside the attachment store. */
  const listedNote = (rel: string) => isNote(rel) && !inAttachments(parentOf(rel) ?? "");
  /** Many files' bytes, read together where the store can. */
  const readFiles = async (rels: string[]) => {
    if (!files.readEach) return mapLimited(rels, (rel) => files.read(abs(rel)));
    const read = new Array<Uint8Array | null>(rels.length);
    await files.readEach(rels.map(abs), (bytes, i) => {
      read[i] = bytes;
    });
    return read;
  };
  /** The file at `rel` holds the text `seen` has, at the stamp the latest walk listed. */
  const sight = (rel: string) => {
    const stamp = stamps.get(abs(rel));
    if (stamp) sighted.set(abs(rel), stamp);
  };
  /** The notes have been read once: before that there is nothing to compare a file with. */
  let loaded = false;
  /** The folders as the editor last had them listed. */
  let folderList = "";

  // The files that are not notes, as the latest walk listed them (it runs on
  // every load and sync pass): what an embed is looked up in, so the phone
  // finds a picture where the desktop does without a walk of its own. A
  // change tells the editor to ask again.
  let attachmentFiles = new Set<string>();
  const attachmentsByName = new Map<string, string[]>();
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const keepAttachments = (paths: string[], later = false) => {
    const next = new Set(paths.filter((rel) => !isNote(rel)));
    const same =
      next.size === attachmentFiles.size && [...next].every((p) => attachmentFiles.has(p));
    if (same) return;
    attachmentFiles = next;
    attachmentsByName.clear();
    for (const rel of next) {
      const name = rel.slice(rel.lastIndexOf("/") + 1).toLowerCase();
      attachmentsByName.set(name, [...(attachmentsByName.get(name) ?? []), rel]);
    }
    clearTimeout(noticeTimer);
    if (!later) return emit(listeners.attachments, undefined);
    // A pass downloads one file after another: one notice for the run.
    noticeTimer = setTimeout(() => emit(listeners.attachments, undefined), ATTACHMENT_NOTICE_MS);
  };
  /**
   * A write, rename or removal under the vault, kept in the list at once: a
   * picture a sync pass downloads is found without waiting for the next walk.
   * `from` and `to` are absolute; null when a file arrives or goes.
   */
  const attachmentMoved = (from: string | null, to: string | null) => {
    const inVault = (p: string | null) =>
      p?.startsWith(`${VAULT}/`) && !p.split("/").some(hidden) ? p.slice(VAULT.length + 1) : null;
    const was = inVault(from);
    const now = inVault(to);
    let moved = false;
    const next = [...attachmentFiles].flatMap((p) => {
      if (was === null || (p !== was && !p.startsWith(`${was}/`))) return [p];
      moved = true;
      return now === null ? [] : [now + p.slice(was.length)];
    });
    if (!moved && now !== null) next.push(now);
    keepAttachments(next, true);
  };

  /**
   * The first of `name`, `name-2`, … free in `dir`, ignoring case: Android
   * holds `Shopping.md` and `shopping.md` apart, but Dropbox and a Mac take
   * them for one file, and the engine would sync neither. `own` is the entry
   * being renamed, which never collides with itself.
   */
  const freeName = async (dir: string | null, name: string, ext: string, own?: string) => {
    const taken = new Set((await files.list(abs(dir ?? ""))).map((e) => e.name.toLowerCase()));
    taken.delete(own?.toLowerCase() ?? "");
    if (!taken.has(`${name}${ext}`.toLowerCase())) return join(dir, `${name}${ext}`);
    for (let i = 2; ; i++) {
      if (!taken.has(`${name}-${i}${ext}`.toLowerCase())) return join(dir, `${name}-${i}${ext}`);
    }
  };

  /** Where a note goes: its folder, a name from its title, `-2`… when taken by another file. */
  const targetFor = async (note: Note, ownRel: string | null) => {
    const own = ownRel ? baseName(ownRel) : null;
    const name = note.title === own ? own : sanitizeFilename(note.title || "Untitled");
    const ownHere = ownRel && parentOf(ownRel) === (note.folder ?? null) ? `${own}.md` : undefined;
    return freeName(note.folder ?? null, name, ".md", ownHere);
  };

  // ─── Recently Deleted ───

  /** note id → its place in the bin. */
  let bin: Record<string, BinEntry> | null = null;
  /** Whether the entries were there to read: without them no moment counts as settled. */
  let binKept = false;
  const loadBin = async () => {
    if (bin) return bin;
    const bytes = await files.read(join(STATE, "deleted.json"));
    binKept = bytes !== null;
    bin = bytes ? JSON.parse(new TextDecoder().decode(bytes)) : {};
    return bin as Record<string, BinEntry>;
  };
  const saveBin = () =>
    files.write(join(STATE, "deleted.json"), encoder.encode(JSON.stringify(bin)));

  /** Paths put back from the bin, kept until a sync pass has recorded them (LocalStore's `restored`). */
  const readRestored = async (): Promise<string[]> => {
    const bytes = await files.read(join(STATE, "restored.json"));
    return bytes ? JSON.parse(new TextDecoder().decode(bytes)) : [];
  };
  const writeRestored = (paths: string[]) =>
    files.write(join(STATE, "restored.json"), encoder.encode(JSON.stringify(paths)));

  /** The notes and folders renamed in the app, kept until a sync pass has recorded them (LocalStore's `moved`). */
  const readMoved = async (): Promise<LocalMove[]> => {
    const bytes = await files.read(join(STATE, "moved.json"));
    return bytes ? JSON.parse(new TextDecoder().decode(bytes)) : [];
  };
  const writeMoved = (moves: LocalMove[]) =>
    files.write(join(STATE, "moved.json"), encoder.encode(JSON.stringify(moves)));
  /**
   * Sync is told of a rename, a note's or a folder's, or a note typed in
   * straight after would read as one deleted and another made. With no sync
   * there is no one to tell. Never a reason for the rename to fail.
   */
  const tellMoved = async (move: LocalMove) => {
    try {
      if (!(await files.exists(join(STATE, "sync-record.json")))) return;
      await writeMoved([...(await readMoved()), move]);
    } catch (error) {
      console.error("[sync] rename not kept:", error);
    }
  };

  /** Out of the vault into the bin; a note with an id is recorded first, so it comes back as itself. */
  const moveToDeleted = async (rel: string, id: string | null) => {
    const at = now();
    const path = join(stampOf(at), rel);
    if (id) {
      (await loadBin())[id] = { path, at };
      await saveBin();
    }
    await files.rename(abs(rel), join(TRASH, path));
    // A deleted note is unpinned; put back later, it is not pinned again.
    if (isNote(rel)) await pinsFollow({ removed: [rel] });
    emit(listeners.bin, undefined);
  };

  /** Removes the folders above a bin file that hold nothing any more, up to the bin itself. */
  const dropEmptyParents = async (path: string) => {
    for (let dir = parentOf(path); dir && dir !== TRASH; dir = parentOf(dir)) {
      if ((await files.list(dir)).length > 0) return;
      await files.rmdir(dir);
    }
  };

  const removeTree = async (dir: string) => {
    for (const entry of await files.list(dir)) {
      const path = join(dir, entry.name);
      if (entry.kind === "dir") await removeTree(path);
      else await files.remove(path);
    }
    await files.rmdir(dir);
  };

  /** When the bin was last tidied (ms): a moment before it has been read. 0: never. */
  const readTidied = async (): Promise<number> => {
    try {
      const bytes = await files.read(join(STATE, "bin-tidied.json"));
      const at = bytes ? JSON.parse(new TextDecoder().decode(bytes)).at : 0;
      return typeof at === "number" ? at : 0;
    } catch {
      return 0;
    }
  };

  const writeTidied = (at: number) =>
    files.write(join(STATE, "bin-tidied.json"), encoder.encode(JSON.stringify({ at })));

  /**
   * The bin as it should be: whatever went over 30 days ago goes for good
   * (every file of that moment, notes or not), an entry whose file is gone is
   * dropped, and a note there with no entry is adopted.
   *
   * Home asks at every start, so only a moment made since the last tidy is
   * read: one before it was settled then, and nothing but the app changes the
   * bin after (a restore or a removal for good keeps the entries itself).
   * Reading every folder each time held the vault for seconds at a start,
   * and sync's first pass behind it.
   */
  const tidyBin = async () => {
    const entries = await loadBin();
    const started = now();
    // A mark from a clock that has since gone back would hide what was binned
    // after it; entries that were not there to read settle nothing.
    const marked = binKept ? await readTidied() : 0;
    const since = marked > started ? 0 : marked;
    let changed = false;
    const notesIn: string[] = [];
    const present = new Set<string>();
    const read = new Set<string>();
    for (const moment of await files.list(TRASH)) {
      if (moment.kind !== "dir") continue;
      const at = timeOfStamp(moment.name);
      if (at !== null && now() - at > DELETED_KEEP_MS) {
        await removeTree(join(TRASH, moment.name));
        changed = true;
        continue;
      }
      present.add(moment.name);
      if (at !== null && at < since) continue;
      read.add(moment.name);
      const visit = async (rel: string) => {
        for (const entry of await files.list(join(TRASH, rel))) {
          if (hidden(entry.name)) continue;
          const path = join(rel, entry.name);
          if (entry.kind === "dir") await visit(path);
          else if (isNote(path)) notesIn.push(path);
        }
      };
      await visit(moment.name);
    }
    const found = new Set(notesIn);
    for (const [id, entry] of Object.entries(entries)) {
      const { stamp } = splitBinPath(entry.path);
      // Its moment gone, or read just now without it.
      if (!present.has(stamp) || (read.has(stamp) && !found.has(entry.path))) {
        delete entries[id];
        changed = true;
      }
    }
    const known = new Set(Object.values(entries).map((e) => e.path));
    for (const path of notesIn) {
      if (known.has(path)) continue;
      entries[genNoteId()] = { path, at: timeOfStamp(splitBinPath(path).stamp) ?? now() };
      changed = true;
    }
    if (changed) await saveBin();
    // After the entries, so a tidy that dies before this one reads again.
    if (read.size || marked !== since) await writeTidied(started);
    return entries;
  };

  /**
   * A restore or a removal for good takes a file out of a settled moment and
   * its entry after: killed in between, the entry would outlive its file with
   * no tidy to find it. The mark is lifted while `act` runs, so a start after
   * such a death reads the whole bin once.
   */
  const unsettled = async <T>(act: () => Promise<T>): Promise<T> => {
    const since = await readTidied();
    if (since) await writeTidied(0);
    const result = await act();
    if (since) await writeTidied(since);
    return result;
  };

  const bodyOf = (note: Note) =>
    applyEol(blocksToMarkdown(note.content?.blocks || []), note.content?.eol);

  /**
   * Typing an earlier start could not save goes into its note, if the file
   * still holds what was typed over. Any other text there is someone else's:
   * the typing becomes a conflicted copy, as it would in the window. A note
   * whose file is gone is written again, as pending edits always are.
   */
  const putBack = async ({ note, over, clash }: KeptNote, done: PutBack) => {
    const idx = await loadIndex();
    const id = note.id as string;
    const body = bodyOf(note);
    const ours = async (raw: string) =>
      raw === body || over.includes(await contentHash(encoder.encode(raw)));
    // A new note whose first save was cut short has a file and no id yet.
    if (!idx[id]) {
      const first = join(note.folder, `${sanitizeFilename(note.title || "Untitled")}.md`);
      const raw = idAt(first) ? null : await readText(first);
      if (typeof raw === "string" && (await ours(raw))) idx[id] = first;
    }
    const rel = idx[id];
    const onDisk = rel ? await readText(rel) : null;
    const inPlace = rel && baseName(rel) === note.title && parentOf(rel) === (note.folder ?? null);
    if (onDisk === body && (inPlace || clash)) return;
    if (onDisk !== null && (clash || onDisk === UNREADABLE || !(await ours(onDisk)))) {
      const title = conflictCopyTitle(note.title);
      const copy = { ...note, id: genNoteId(), title, content: { ...note.content, title } };
      const written = await api.writeNote(copy);
      done.copies.push("title" in written ? written.title : title);
      return;
    }
    if (onDisk !== null) seen.set(id, onDisk as string);
    const written = await api.writeNote(note);
    if ("stale" in written) throw new Error(`${note.title} changed as it was put back`);
    done.back.push(written.title);
  };

  // ─── What the editor calls ───

  const api: PhoneVaultAPI = {
    getNotesDir: async () => "Phone",

    readAllNotes: () =>
      lock(async () => {
        const idx = await loadIndex();
        const notes: NoteData = {};
        const listedAt = now();
        // What an earlier start kept of the notes' text, on the first read alone.
        const [kept, { files: paths, folders, mtimes }] = await Promise.all([
          loaded ? new Map<string, KeptText>() : loadTexts(),
          walk(),
          times.load(),
        ]);
        times.prune(VAULT, new Set(paths.map(abs)));
        const notePaths = paths.filter(listedNote);
        const keptAt = (rel: string) => {
          const known = kept.get(abs(rel));
          return known && known.stamp === stamps.get(abs(rel)) ? known : null;
        };
        // Every file is read before any is taken in: a failed read publishes
        // nothing. Only a file that changed since its text was kept is read.
        const changed = notePaths.filter((rel) => !keptAt(rel));
        const read = new Map((await readFiles(changed)).map((bytes, i) => [changed[i], bytes]));
        const texts: Record<string, KeptText> = {};
        // Notes the editor holds whose files another app has changed since.
        const elsewhere: PhoneNote[] = [];
        for (const rel of notePaths) {
          const known = keptAt(rel);
          const heldId = idAt(rel);
          const held = heldId ? seen.get(heldId) : undefined;
          const mtime = mtimes.get(rel) ?? 0;
          const note = await parse(
            rel,
            known
              ? { bytes: null, mtime, text: known.text }
              : { bytes: read.get(rel) ?? null, mtime },
          );
          if (note) notes[note.id] = note;
          if (note && held !== undefined && held !== seen.get(note.id)) elsewhere.push(note);
          sight(rel);
          const stamp = stamps.get(abs(rel));
          const text = note && !note.unreadable ? seen.get(note.id) : undefined;
          if (!stamp || text === undefined) continue;
          // As it was kept, while the file is as it was: nothing is written for a read that found nothing new.
          const before = known ?? textsNow[abs(rel)];
          const next =
            before?.stamp === stamp && before.text === text
              ? before
              : { stamp, text, at: listedAt };
          // Never text of a file too fresh to be believed: the next start reads it, and keeps it then.
          if (settled(next)) texts[abs(rel)] = next;
        }
        textsBelieved ||= kept.size > 0;
        keepTexts(texts);
        folderList = folders.join("\n");
        loaded = true;
        for (const [id, rel] of Object.entries(idx)) {
          if (!notes[id] || notes[id].folder !== parentOf(rel)) {
            if (!(await files.exists(abs(rel)))) delete idx[id];
          }
        }
        // Written only when the file holds something else: never twice the
        // same (four round trips), and a write that failed is tried again.
        if (JSON.stringify(idx) !== savedIndex) await saveIndex();
        // Said as any outside change is, before the answer: an edit waiting to
        // be saved is kept beside it, and a save already asked for is refused.
        for (const note of elsewhere) {
          changedAt.set(note.id, ++clock);
          emit(listeners.changed, note);
        }
        return notes;
      }),

    writeNote(note) {
      const id = note.id as string;
      const askedAt = ++clock;
      waiting.set(id, (waiting.get(id) ?? 0) + 1);
      return lock(async () => {
        try {
          const idx = await loadIndex();
          const ownRel = idx[id] ?? null;
          const onDisk = ownRel ? await readText(ownRel) : null;
          // The engine changed the file after this save was asked for, or the
          // file holds text the editor has not seen: the save would put the
          // editor's version over it.
          // A file that is no longer text is never written over either.
          const stale =
            ownRel &&
            onDisk !== null &&
            ((changedAt.get(id) ?? 0) > askedAt ||
              (seen.has(id) && seen.get(id) !== onDisk) ||
              (onDisk === UNREADABLE && !note.unreadable));
          if (stale) return { stale: true as const, note: await parse(ownRel) };

          // Renamed by the engine after this save was asked for, and the save
          // still carries the old name: the new name stands (the editor is
          // taking it from the moved event), the text is the save's.
          const moved = movedAt.get(id);
          const target =
            ownRel &&
            moved &&
            moved.at > askedAt &&
            note.title === moved.title &&
            (note.folder ?? null) === moved.folder
              ? ownRel
              : await targetFor(note, ownRel);
          const renaming = !!ownRel && onDisk !== null && target !== ownRel;
          if (renaming) {
            await files.rename(abs(ownRel), abs(target));
            idx[id] = target;
            await saveIndex();
            await tellMoved({ from: ownRel, to: target });
          }
          // An unreadable note holds no text of its own: it is only ever moved.
          if (note.unreadable) {
            if (renaming) onLocalChange();
            return { title: baseName(target) };
          }
          const body = bodyOf(note);
          // A rename with unchanged text is the rename alone (PR #350's rule).
          if (!(renaming && onDisk === body)) {
            try {
              await files.write(abs(target), encoder.encode(body));
            } catch (error) {
              failedAt.set(id, target);
              const tried = triedText.get(id) ?? new Set();
              triedText.set(id, tried.add(await contentHash(encoder.encode(body))));
              // A picked folder may read as this save already (it finishes it
              // later): the editor's own text, so its next save is no clash.
              if ((await readText(target).catch(() => null)) === body) seen.set(id, body);
              throw error;
            }
          }
          await forgetFailedSave(id, target);
          triedText.delete(id);
          idx[id] = target;
          seen.set(id, body);
          await saveIndex();
          onLocalChange();
          return { title: baseName(target) };
        } finally {
          const left = (waiting.get(id) ?? 1) - 1;
          if (left > 0) waiting.set(id, left);
          else waiting.delete(id);
        }
      });
    },

    keepUnsaved(notes) {
      const askedAt = ++clock;
      return lock(async () => {
        const kept = notes.map(async ({ note, clash }) => {
          const id = note.id as string;
          const text = seen.get(id);
          const over = [...(triedText.get(id) ?? [])];
          if (text !== undefined) over.push(await contentHash(encoder.encode(text)));
          // Changed in the folder since the window handed it over: `seen` is that text.
          return { note, clash: clash || (changedAt.get(id) ?? 0) > askedAt, over };
        });
        await unsaved.keep(await Promise.all(kept));
      });
    },

    trashNote: (id) =>
      lock(async () => {
        const idx = await loadIndex();
        const rel = idx[id];
        if (!rel || !(await files.exists(abs(rel)))) {
          await forgetFailedSave(id);
          return { missing: true as const };
        }
        await moveToDeleted(rel, id);
        await forgetFailedSave(id);
        delete idx[id];
        seen.delete(id);
        await saveIndex();
        onLocalChange();
        return { trashed: true as const };
      }),

    readFolders: () =>
      lock(async () => (await walk()).folders.filter((f) => !inAttachments(f)).sort()),
    readOtherFiles: async () => [],

    locateAttachment: async (src, noteFolder, markdown = false) => {
      const ref = attachmentRef(src, markdown);
      if (!ref) return null;
      return pickAttachment(
        ref,
        noteFolder,
        (rel) => attachmentFiles.has(rel),
        (name) => attachmentsByName.get(name) ?? [],
      );
    },

    createFolder: (rel) =>
      lock(async () => {
        const name = sanitizeFolderName(rel.split("/").pop() ?? "");
        const path = await freeName(parentOf(rel), name, "");
        await files.mkdir(abs(path));
        // A new folder is plain, whatever a folder once here was given.
        await folderStylesFollow({ removed: path });
        onLocalChange();
        return { path };
      }),

    renameFolder: (from, to) =>
      lock(async () => {
        if (to === from || to.startsWith(`${from}/`)) {
          if (to === from) return { path: from };
          throw new Error("A folder cannot be moved into itself");
        }
        // A new name is the app's to make safe; a move keeps the name the disk holds.
        const own = from.split("/").pop() ?? "";
        const asked = to.split("/").pop() ?? "";
        const name = asked === own ? own : sanitizeFolderName(asked);
        const sameParent = parentOf(from) === parentOf(to);
        // Its own name never counts as taken: a change of capitals alone is a rename.
        const path = await freeName(parentOf(to), name, "", sameParent ? own : undefined);
        if (path === from) return { path };
        await files.rename(abs(from), abs(path));
        const idx = await loadIndex();
        for (const [id, rel] of Object.entries(idx)) {
          if (rel.startsWith(`${from}/`)) idx[id] = path + rel.slice(from.length);
        }
        await saveIndex();
        await tellMoved({ from, to: path });
        await folderStylesFollow({ moved: [from, path] });
        onLocalChange();
        return { path };
      }),

    deleteFolder: (rel) =>
      lock(async () => {
        const removeIfEmpty = async (dir: string): Promise<boolean> => {
          for (const entry of await files.list(abs(dir))) {
            if (entry.kind === "file") return false;
            if (!(await removeIfEmpty(join(dir, entry.name)))) return false;
          }
          await files.rmdir(abs(dir));
          return true;
        };
        const removed = await removeIfEmpty(rel);
        if (removed) {
          await folderStylesFollow({ removed: rel });
          onLocalChange();
        }
        return { removed };
      }),

    duplicateFolder: async () => {
      throw new Error("Duplicating a folder is not on the phone yet");
    },

    listDeletedNotes: () =>
      lock(async () =>
        Object.entries(await tidyBin())
          .map(([id, { path, at }]) => {
            const { rel } = splitBinPath(path);
            return { id, name: baseName(rel), folder: parentOf(rel) ?? "", at };
          })
          .sort((a, b) => b.at - a.at),
      ),

    readDeletedNote: (id) =>
      lock(async () => {
        const entry = (await loadBin())[id];
        if (!entry) return null;
        const bytes = await files.read(join(TRASH, entry.path));
        if (!bytes) return null;
        try {
          return strictUtf8.decode(bytes);
        } catch {
          return null;
        }
      }),

    restoreDeletedNote: (id) =>
      lock(async () => {
        const entries = await loadBin();
        const entry = entries[id];
        if (!entry) return null;
        const from = join(TRASH, entry.path);
        if (!(await files.exists(from))) {
          delete entries[id];
          await saveBin();
          emit(listeners.bin, undefined);
          return null;
        }
        const { rel } = splitBinPath(entry.path);
        const folder = parentOf(rel);
        const newFolder = !!folder && !(await files.exists(abs(folder)));
        const target = await freeName(folder, baseName(rel), ".md");
        // The id at its new place, and the restore noted for sync, first: a
        // crash before the file moves leaves an index entry for a missing
        // file, which the next read drops, and a note sync finds nothing for.
        const idx = await loadIndex();
        idx[id] = target;
        await saveIndex();
        await writeRestored([...(await readRestored()), target]);
        // Moved, not rewritten: the bytes are the ones that were deleted.
        await unsettled(async () => {
          await files.rename(from, abs(target));
          delete entries[id];
          await saveBin();
        });
        await dropEmptyParents(from);
        const restored = await parse(target);
        await saveIndex();
        onLocalChange();
        emit(listeners.bin, undefined);
        if (newFolder) emit(listeners.folders, undefined);
        return restored;
      }),

    purgeDeletedNote: (id) =>
      lock(async () => {
        const entries = await loadBin();
        const entry = entries[id];
        if (!entry) return false;
        const path = join(TRASH, entry.path);
        await unsettled(async () => {
          if (await files.exists(path)) await files.remove(path);
          delete entries[id];
          await saveBin();
        });
        await dropEmptyParents(path);
        emit(listeners.bin, undefined);
        return true;
      }),

    onFileChanged: subscribe(listeners.changed),
    onFileMoved: subscribe(listeners.moved),
    onEditTimes: subscribe(listeners.editTimes),
    onFileDeleted: subscribe(listeners.deleted),
    onFoldersChanged: subscribe(listeners.folders),
    onAttachmentsChanged: subscribe(listeners.attachments),
    onDeletedNotesChanged: subscribe(listeners.bin),

    readPins: () => lock(pinnedIds),
    togglePin: (id: string) => pinChange((rel) => ({ toggle: rel }), id),
    placePin: (id: string, beforeId: string | null) =>
      pinChange((rel) => ({ placed: rel, before: (beforeId && index?.[beforeId]) || null }), id),
    onPinsChanged: subscribe(listeners.pins),

    readFolderStyles: () => lock(folderStyleList),
    styleFolder: (path: string, choice: FolderStyleChoice) =>
      lock(async () => {
        if (await files.exists(abs(path))) await changeFolderStylesFile({ path, choice });
        return folderStyleList();
      }),
    onFolderStylesChanged: subscribe(listeners.folderStyles),
  };

  // ─── What the sync engine calls ───

  const hashAt = async (rel: string) => {
    const bytes = await files.read(abs(rel));
    return bytes ? contentHash(bytes) : null;
  };
  /** A save is waiting for the note at `rel`: the engine must not change it underneath. */
  const saveWaiting = (rel: string) => {
    const id = idAt(rel);
    return id !== null && (waiting.get(id) ?? 0) > 0;
  };

  /**
   * The hashes of the files whose stamp moved since they were last read, many
   * to a read: where a call per file is slow (a picked folder), a pass that
   * asked for each in turn held every save back for seconds. Only the hash of
   * a file is kept, never its bytes: the first pass reads the whole vault.
   */
  const hashChanged = async (rels: string[]) => {
    if (!files.readEach) return;
    const stale = rels.filter((rel) => {
      const stamp = stamps.get(abs(rel));
      return stamp && hashes.get(abs(rel))?.stamp !== stamp;
    });
    if (!stale.length) return;
    await files.readEach(stale.map(abs), async (bytes, i) => {
      const path = abs(stale[i]);
      const stamp = stamps.get(path);
      if (!bytes || !stamp) return;
      hashes.set(path, { stamp, hash: await contentHash(bytes), at: walkedAt });
      hashesUnsaved = true;
    });
  };

  // The hashes are kept between starts too (`state/hashes.json`), or the first
  // pass of every start read the whole vault before it could bring one note
  // down. A kept hash is believed only for the stamp it was taken at, and only
  // if that file was last modified well before the walk that listed the stamp
  // (each hash keeps its own walk's time): a file written since has a later
  // time, so it can never wear the old stamp, whatever the app forgot to
  // forget before it died. A store that tells no modified time gives nothing
  // to go by, and its files are read at every start as before.
  let hashesLoaded = false;
  let hashesUnsaved = false;
  const settled = (known: { stamp: string; at: number }) => {
    const modified = Number(known.stamp.split(":")[1]);
    return modified > 0 && modified < known.at - HASH_SETTLED_MS;
  };
  const loadHashes = async () => {
    if (hashesLoaded) return;
    hashesLoaded = true;
    try {
      const bytes = await files.read(join(STATE, "hashes.json"));
      if (!bytes) return;
      const kept = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, KeptHash>;
      for (const [path, known] of Object.entries(kept)) {
        if (hashes.has(path) || typeof known?.hash !== "string" || typeof known.stamp !== "string")
          continue;
        if (typeof known.at === "number" && settled(known)) hashes.set(path, known);
      }
    } catch {
      // Unreadable: the files are read again, as before there was one.
    }
  };
  /** Keeps the hashes that still hold for a listed file, when any was taken or dropped. */
  const saveHashes = async () => {
    if (!hashesUnsaved) return;
    const kept: Record<string, KeptHash> = {};
    for (const [path, known] of hashes) if (stamps.get(path) === known.stamp) kept[path] = known;
    try {
      await files.write(join(STATE, "hashes.json"), encoder.encode(JSON.stringify(kept)));
      hashesUnsaved = false;
    } catch {
      // Not kept this time: the next start reads the files, and sync is unharmed.
    }
  };

  // The notes' text is kept between starts too (`state/notes.json`), or every
  // start read every note in full before Home could list one. Kept text is
  // believed as a kept hash is: for the stamp it was read at, and only if the
  // file was last modified well before that read's listing. It is only ever a
  // way round a read: a save still reads the file first (`writeNote`).
  /** What the file of kept text holds of each note (`mark`), as last read or written: nothing is written twice. */
  let textsOnFile = new Map<string, string>();
  /** The file holds something that is not this place's kept text (another folder's, or damage): it goes. */
  let textsFileOdd = false;
  /** The text as the latest read kept it, and what of it is still to be written. */
  let textsNow: Record<string, KeptText> = {};
  let textsUnsaved = false;
  /** A start took text from the file: nothing compared those notes with their files yet. */
  let textsBelieved = false;
  let textsSaved: Promise<void> = Promise.resolve();
  const TEXTS = join(STATE, "notes.json");
  /** A listing's time is part of it: text kept again at a later one is believed sooner. */
  const mark = (known: KeptText) => `${known.stamp}@${known.at}`;
  const loadTexts = async () => {
    const kept = new Map<string, KeptText>();
    let raw: string | null = null;
    try {
      const bytes = files.readText ? null : await files.read(TEXTS);
      raw = files.readText ? await files.readText(TEXTS) : bytes && new TextDecoder().decode(bytes);
      if (!raw) return kept;
      const file = JSON.parse(raw) as { place?: string; notes?: Record<string, KeptText> };
      if (file.place !== place) throw new Error("another place's");
      for (const [path, known] of Object.entries(file.notes ?? {})) {
        if (typeof known?.text !== "string" || typeof known.stamp !== "string") continue;
        if (typeof known.at !== "number") continue;
        textsOnFile.set(path, mark(known));
        if (settled(known)) kept.set(path, known);
      }
    } catch {
      // Unreadable, or not this place's: the notes are read from their files,
      // as before there was one, and the file is replaced.
      textsFileOdd = raw !== null;
      textsOnFile = new Map();
      kept.clear();
    }
    return kept;
  };
  /**
   * Writes the kept text as it now stands, once however often it was asked
   * for meanwhile. Not waited for: a start does not wait to have it kept.
   */
  const saveTexts = () => {
    textsUnsaved = true;
    textsSaved = textsSaved.then(async () => {
      if (!textsUnsaved) return;
      textsUnsaved = false;
      const texts = textsNow;
      const paths = Object.keys(texts);
      const size = paths.reduce((sum, path) => sum + texts[path].text.length, 0);
      try {
        if (!paths.length || size > KEPT_TEXT_MAX) {
          if (await files.exists(TEXTS)) await files.remove(TEXTS);
          textsOnFile = new Map();
        } else {
          await files.write(TEXTS, encoder.encode(JSON.stringify({ place, notes: texts })));
          textsOnFile = new Map(paths.map((path) => [path, mark(texts[path])]));
        }
        textsFileOdd = false;
      } catch {
        // Not kept this time: the next start reads the files.
      }
    });
  };
  /** Keeps the notes' text as this read found it, when the file holds anything else. */
  const keepTexts = (texts: Record<string, KeptText>) => {
    textsNow = texts;
    const paths = Object.keys(texts);
    const same =
      !textsFileOdd &&
      paths.length === textsOnFile.size &&
      paths.every((path) => textsOnFile.get(path) === mark(texts[path]));
    if (!same) saveTexts();
  };
  /** A file was found to hold other text than was kept for it, at whatever stamp: that text goes. */
  const forgetText = (rel: string) => {
    if (!(abs(rel) in textsNow)) return;
    const { [abs(rel)]: _gone, ...rest } = textsNow;
    textsNow = rest;
    saveTexts();
  };

  const store: SyncStore = {
    list: () =>
      lock(async () => {
        await loadHashes();
        const found = await walk();
        await hashChanged(found.files);
        await saveHashes();
        // The hidden files that sync, asked for by name: the walk and every
        // other listing go on leaving dot files out.
        for (const rel of VAULT_FILES.keys())
          if (await files.exists(abs(rel))) found.files.push(rel);
        return found;
      }),
    read: (rel) => lock(() => files.read(abs(rel))),

    hash: (rel) =>
      lock(async () => {
        const path = abs(rel);
        const stamp = stamps.get(path);
        const known = hashes.get(path);
        if (stamp && known?.stamp === stamp) return known.hash;
        const hash = await hashAt(rel);
        if (hash && stamp) {
          hashes.set(path, { stamp, hash, at: walkedAt });
          // Where each file is asked for in turn (the app's own storage), kept by the next listing.
          hashesUnsaved = true;
        }
        return hash;
      }),

    editedAt: (rel, bytes) =>
      lock(async () => {
        await times.load();
        const mtime = await files.mtime(abs(rel));
        return mtime && times.of(abs(rel), mtime, () => bytes);
      }),

    adoptTimes: (same) =>
      lock(async () => {
        await times.load();
        const ids = new Map(
          Object.entries(await loadIndex()).map(([id, rel]) => [rel.toLowerCase(), id]),
        );
        const changed: Record<string, number> = {};
        for (const { path, hash, at } of same) {
          if (!isNote(path) || !times.adopt(abs(path), hash, at, stamps.get(abs(path)))) continue;
          const id = ids.get(path.toLowerCase());
          if (id) changed[id] = at;
        }
        times.save();
        if (Object.keys(changed).length) emit(listeners.editTimes, changed);
      }),

    writeIfUnchanged: (rel, bytes, expected, editedAt) =>
      lock(async () => {
        await loadIndex();
        if ((await hashAt(rel)) !== expected || saveWaiting(rel)) return false;
        const newFolder = parentOf(rel) && !(await files.exists(abs(parentOf(rel) as string)));
        await files.write(abs(rel), bytes);
        if (isNote(rel)) {
          if (editedAt) {
            times.keep(abs(rel), { at: editedAt, hash: await contentHash(bytes) });
            times.save();
          }
          const note = await parse(rel);
          await saveIndex();
          if (note) {
            changedAt.set(note.id, ++clock);
            emit(listeners.changed, note);
          }
        }
        if (newFolder) emit(listeners.folders, undefined);
        if (rel === PINS_FILE) emit(listeners.pins, undefined);
        if (rel === FOLDER_STYLES_FILE) emit(listeners.folderStyles, undefined);
        return true;
      }),

    removeIfUnchanged: (rel, expected) =>
      lock(async () => {
        await loadIndex();
        if ((await hashAt(rel)) !== expected || saveWaiting(rel)) return false;
        const id = idAt(rel);
        await moveToDeleted(rel, isNote(rel) ? id : null);
        if (id) {
          delete (index as Record<string, string>)[id];
          seen.delete(id);
          changedAt.set(id, ++clock);
          await saveIndex();
        }
        if (isNote(rel)) emit(listeners.deleted, undefined);
        return true;
      }),

    rename: (from, to) =>
      lock(async () => {
        const idx = await loadIndex();
        if (await files.exists(abs(to))) throw new Error(`${to} already exists`);
        await files.rename(abs(from), abs(to));
        const id = idAt(from);
        if (id) {
          idx[id] = to;
          movedAt.set(id, { at: ++clock, title: baseName(from), folder: parentOf(from) });
          const note = isNote(to) ? await parse(to) : null;
          await saveIndex();
          if (note) emit(listeners.moved, note);
        }
        emit(listeners.folders, undefined);
      }),

    exists: (rel) => lock(() => files.exists(abs(rel))),

    makeFolder: (rel) =>
      lock(async () => {
        await files.mkdir(abs(rel));
        emit(listeners.folders, undefined);
      }),

    removeFolderIfEmpty: (rel) =>
      lock(async () => {
        if ((await files.list(abs(rel))).length > 0) return;
        await files.rmdir(abs(rel));
        emit(listeners.folders, undefined);
      }),

    restored: () => lock(readRestored),

    forgetRestored: (taken) =>
      lock(async () => {
        const paths = await readRestored();
        const left = paths.filter((p) => !taken.includes(p));
        if (left.length !== paths.length) await writeRestored(left);
      }),

    moved: () => lock(readMoved),

    forgetMoved: (count) => lock(async () => writeMoved((await readMoved()).slice(count))),

    loadRecord: async () => {
      const bytes = await files.read(join(STATE, "sync-record.json"));
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    saveRecord: (text) => files.write(join(STATE, "sync-record.json"), encoder.encode(text)),

    forgetSync: () => lock(() => forgetSync(files)),

    holdsFiles: () => lock(async () => (await walk()).files.length > 0),
  };

  // ─── What other apps change (a picked folder) ───

  /** How many notes the thorough look reads at a time; a save waits for one batch at most. */
  const LOOK_BATCH = 100;

  /** Whether the file's text is what the editor last read or wrote for `id`. */
  const sameAsSeen = (id: string, raw: string | typeof UNREADABLE) =>
    raw === UNREADABLE ? !seen.has(id) : seen.get(id) === raw;

  /** A known note's file holds other text: the editor takes it as it takes a synced change. */
  const takeChanged = async (rel: string, known: Known) => {
    // The kept copy too, at once: the stamp may be the one its old hash holds for.
    await loadHashes();
    hashes.delete(abs(rel));
    hashesUnsaved = true;
    await saveHashes();
    forgetText(rel);
    // Its modified time is the edit's; an entry may still wear the stamp of the text before.
    await times.load();
    times.forget(abs(rel));
    const note = await parse(rel, known);
    if (!note) return;
    changedAt.set(note.id, ++clock);
    sight(rel);
    emit(listeners.changed, note);
  };

  /**
   * One look at the notes named: each whose text is not what the editor has
   * is taken. A note whose save is waiting is left for that save, which is
   * refused as stale, so the editor keeps both. Answers whether any changed.
   */
  const look = async (rels: string[], mtimes: Map<string, number>) => {
    const idx = await loadIndex();
    const ids = new Map(Object.entries(idx).map(([id, rel]) => [rel.toLowerCase(), id]));
    const mine = rels.filter((rel) => {
      const id = ids.get(rel.toLowerCase());
      return id && !waiting.has(id);
    });
    const read = await readFiles(mine);
    let changed = false;
    for (const [i, rel] of mine.entries()) {
      const known = { bytes: read[i], mtime: mtimes.get(rel) ?? 0 };
      const raw = await readText(rel, known);
      if (raw === null) continue; // Gone since the walk: the next look's news.
      if (sameAsSeen(ids.get(rel.toLowerCase()) as string, raw)) sight(rel);
      else {
        await takeChanged(rel, known);
        changed = true;
      }
    }
    return changed;
  };

  /**
   * Finds what another app changed in the vault since the notes were last
   * read, and tells the editor as the engine's changes are told: a note
   * edited or new (`changed`), renamed or moved (`moved`), gone (`deleted`),
   * and folders. Android has no watcher for a picked folder, so the phone's
   * start calls this when the app comes back to the front and now and then
   * while it stays there.
   *
   * The quick look is one walk and reads only the notes whose size or
   * modified time moved, and files it has no note for. A file with no note
   * holding exactly the text of one note that is gone is that note under its
   * new name (the folder gives a file no identity that outlives a rename);
   * with two alike, nothing is guessed. `thorough` then reads every other
   * note, a batch at a time so a save never waits long: a sync tool can leave
   * new text at the old size and time. Files that are not notes are judged by
   * the walk alone.
   */
  const checkOutside = async ({ thorough = false } = {}) => {
    const rest = await lock(async () => {
      if (!loaded) return null;
      const idx = await loadIndex();
      const found = await walk();
      const notePaths = found.files.filter(listedNote);
      const here = new Set(notePaths.map((rel) => rel.toLowerCase()));
      const ids = new Map(Object.entries(idx).map(([id, rel]) => [rel.toLowerCase(), id]));
      const gone = Object.keys(idx).filter((id) => !here.has(idx[id].toLowerCase()));
      const fresh = notePaths.filter((rel) => !ids.has(rel.toLowerCase()));
      const touched = notePaths.filter(
        (rel) => ids.has(rel.toLowerCase()) && sighted.get(abs(rel)) !== stamps.get(abs(rel)),
      );
      let changed = await look(touched, found.mtimes);

      // The files with no note: one of the notes that went, or new.
      const read = await readFiles(fresh);
      const texts = await Promise.all(
        fresh.map((rel, i) => readText(rel, { bytes: read[i], mtime: 0 })),
      );
      const left = new Set(gone);
      for (const [i, rel] of fresh.entries()) {
        const raw = texts[i];
        if (raw === null) continue;
        const known = { bytes: read[i], mtime: found.mtimes.get(rel) ?? 0 };
        const was =
          raw !== UNREADABLE && texts.filter((t) => t === raw).length === 1
            ? gone.filter((id) => seen.get(id) === raw)
            : [];
        changed = true;
        if (was.length === 1) {
          const [id] = was;
          const from = idx[id];
          left.delete(id);
          idx[id] = rel;
          times.move(abs(from), abs(rel));
          movedAt.set(id, { at: ++clock, title: baseName(from), folder: parentOf(from) });
          const note = await parse(rel, known);
          sight(rel);
          if (note) emit(listeners.moved, note);
          continue;
        }
        const note = await parse(rel, known);
        sight(rel);
        if (note) emit(listeners.changed, note);
      }
      for (const id of left) {
        delete idx[id];
        seen.delete(id);
        changedAt.set(id, ++clock);
        changed = true;
      }
      if (JSON.stringify(idx) !== savedIndex) await saveIndex();
      if (left.size > 0) emit(listeners.deleted, undefined);

      const folders = found.folders.join("\n");
      if (folders !== folderList) {
        folderList = folders;
        emit(listeners.folders, undefined);
        changed = true;
      }
      if (changed) onLocalChange();
      const looked = new Set([...touched, ...fresh]);
      return { rels: notePaths.filter((rel) => !looked.has(rel)), mtimes: found.mtimes };
    });
    if (!thorough || !rest) return;
    for (let i = 0; i < rest.rels.length; i += LOOK_BATCH) {
      const batch = rest.rels.slice(i, i + LOOK_BATCH);
      // A file the app wrote since the walk is the next quick look's.
      const still = (rel: string) => sighted.get(abs(rel)) === stamps.get(abs(rel));
      const changed = await lock(() => look(batch.filter(still), rest.mtimes));
      if (changed) onLocalChange();
    }
  };

  /**
   * Runs `work` after every operation already asked for, holding back any
   * asked for meanwhile: for a step nothing may follow (the start of a move
   * to a folder, ended by a reload). Refused while a save is still waiting.
   */
  const atRest = <T>(work: () => Promise<T>) =>
    lock(async () => {
      if (waiting.size) throw new Error("A note is still being saved. Try again in a moment.");
      await times.saved();
      return work();
    });

  /** A start's first act, before any note is read: see `putBack` and `strayWork`. */
  const putBackUnsaved = async (): Promise<PutBack> => {
    const done: PutBack = { back: [], copies: [], left: 0 };
    const stray = strayWork(files, { vault: VAULT, freeName });
    await stray.handBack(done);
    /** The texts the typing put back has taken the place of, each at its note's path. */
    const replaced = new Set<string>();
    const textAt = (path: string, hash: string) => `${path.toLowerCase()}\n${hash}`;
    const left = await unsaved.takeBack(async (kept) => {
      await putBack(kept, done);
      const { note, over } = kept;
      const path = join(note.folder, `${sanitizeFilename(note.title || "Untitled")}.md`);
      const body = await contentHash(encoder.encode(bodyOf(note)));
      for (const hash of [...over, body]) replaced.add(textAt(path, hash));
    });
    const strays = await stray.handBack(done, async (path, bytes) =>
      replaced.has(textAt(path, await contentHash(bytes))),
    );
    return { ...done, back: [...new Set(done.back)], left: left + strays };
  };

  return {
    api,
    store,
    putBackUnsaved,
    checkOutside,
    atRest,
    /** What is kept between starts (the notes' text, their edit times) is written. */
    textsKept: () => Promise.all([textsSaved, times.saved()]),
    /** The start's notes came, in part, from kept text: a thorough look is owed. */
    textsBelieved: () => textsBelieved,
  };
}
