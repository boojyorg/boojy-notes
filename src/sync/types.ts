/**
 * The two sides the sync engine joins, as interfaces. The engine never reaches
 * for a file system or the network itself: the phone (or the dev script)
 * hands it a LocalStore and a Remote, and the tests hand it fakes of both.
 *
 * Paths are relative to the vault root, `/`-separated, as the user sees them.
 * Dropbox compares paths without regard to case, so the engine keys every
 * file by `keyOf(path)`.
 */

/** A file as Dropbox holds it. `hash` is Dropbox's `content_hash`. */
export interface RemoteFile {
  kind: "file";
  path: string;
  id: string;
  rev: string;
  hash: string;
  /** When its contents were last edited (ms), as whoever put it there said; absent when not known. */
  modified?: number;
}

export interface RemoteFolder {
  kind: "folder";
  path: string;
}

/** A path that no longer exists. For a folder it stands for everything under it. */
export interface RemoteDeleted {
  kind: "deleted";
  path: string;
}

export type RemoteEntry = RemoteFile | RemoteFolder | RemoteDeleted;

/** One page of a listing. `hasMore` means the listing is not finished yet. */
export interface ListPage {
  entries: RemoteEntry[];
  cursor: string;
  hasMore: boolean;
}

/** `add` never replaces a file; `update` replaces only the revision named. */
export type WriteMode = { kind: "add" } | { kind: "update"; rev: string };

export interface Remote {
  /** A full listing of the vault, from its first page. */
  list(): Promise<ListPage>;
  /** The next page, or what changed since `cursor`. Throws CursorResetError. */
  listContinue(cursor: string): Promise<ListPage>;
  /** Throws RemoteNotFoundError, RemoteUnavailableError. */
  download(path: string): Promise<{ file: RemoteFile; bytes: Uint8Array }>;
  /** Throws RemoteConflictError when the mode's condition fails, RemoteTooLargeError, RemoteFullError. */
  upload(
    path: string,
    bytes: Uint8Array,
    mode: WriteMode,
    /** When the contents were edited (ms), for the other devices. */
    modified?: number,
  ): Promise<RemoteFile>;
  /**
   * Moves the file whose Dropbox id is `id` (wherever it now is) to `to`: by
   * id, never by its old path, which the Mac may have given to a new file
   * since. Throws RemoteNotFoundError, or RemoteConflictError when `to` exists.
   */
  move(id: string, to: string): Promise<RemoteFile>;
  /** Deletes only if the file is still at `rev`, else RemoteConflictError. */
  remove(path: string, rev: string): Promise<void>;
  /** Succeeds when the folder already exists. */
  createFolder(path: string): Promise<void>;
}

/** The condition on an upload, move or delete did not hold: someone else got there first. */
export class RemoteConflictError extends Error {
  name = "RemoteConflictError";
}

export class RemoteNotFoundError extends Error {
  name = "RemoteNotFoundError";
}

/** The folder the notes have synced with is not in Dropbox any more: renamed, moved or deleted. */
export class RemoteFolderMissingError extends RemoteNotFoundError {
  name = "RemoteFolderMissingError";
}

/** The account's storage is used up: Dropbox takes no upload, but still hands over, moves and deletes. */
export class RemoteFullError extends Error {
  name = "RemoteFullError";
}

/** Dropbox won't take a file this big in one upload (150 MB). */
export class RemoteTooLargeError extends Error {
  name = "RemoteTooLargeError";
}

/** Dropbox won't take this path at all (a name it disallows, a path too long). */
export class RemoteRefusedError extends Error {
  name = "RemoteRefusedError";
}

/**
 * Dropbox has this file but won't hand over its contents: restricted, locked,
 * or a kind with none to download (a Google Doc). It is about the one file.
 */
export class RemoteUnavailableError extends Error {
  name = "RemoteUnavailableError";
}

/** The cursor is too old to continue from; list again from the start. */
export class CursorResetError extends Error {
  name = "CursorResetError";
}

/**
 * This one file on the device can't be read, written or moved now: another
 * app holds it, or its permissions don't allow it. It is there: never an
 * answer of "missing", which would delete it in Dropbox.
 */
export class LocalFileBlockedError extends Error {
  name = "LocalFileBlockedError";
}

/** A note, or a folder with everything in it, that the app renamed or moved, by its vault-relative paths. */
export interface LocalMove {
  from: string;
  to: string;
}

/** The device's copy of the vault, plus a place to keep the sync record. */
export interface LocalStore {
  /**
   * Every file and folder in the vault (the record itself is not one of them).
   * `closed` are those there but not followed (a linked folder, a link whose
   * file is out of reach): they and all under them are left alone on both sides.
   */
  list(): Promise<{ files: string[]; folders: string[]; closed?: string[] }>;
  read(path: string): Promise<Uint8Array | null>;
  /**
   * The content hash of `path` as `list` last found it, or null when it is
   * gone: a store that can tell a file is unchanged answers without reading
   * it. Without it, the engine reads every file each pass. Throws
   * LocalFileBlockedError for a file that is there and can't be read.
   */
  hash?(path: string): Promise<string | null>;
  /**
   * Writes `bytes` whole (temporary file, then rename) only if `path` still
   * holds bytes with content hash `expected`, or is absent when `expected` is
   * null. Returns false, writing nothing, when the file changed meanwhile.
   * Creates missing parent folders. `editedAt` is when these bytes were
   * edited, which is not when they land here.
   */
  writeIfUnchanged(
    path: string,
    bytes: Uint8Array,
    expected: string | null,
    editedAt?: number,
  ): Promise<boolean>;
  /** When the file at `path`, holding `bytes`, was last edited (ms); null when not known. */
  editedAt?(path: string, bytes: Uint8Array): Promise<number | null>;
  /** Files Dropbox holds with the same contents (`hash`), and when it says they were edited. */
  adoptTimes?(same: { path: string; hash: string; at: number }[]): Promise<void>;
  /** Removes `path` only if it still holds bytes with content hash `expected`. */
  removeIfUnchanged(path: string, expected: string): Promise<boolean>;
  /** Fails if `to` exists. */
  rename(from: string, to: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  /**
   * Whether this device can have a file or folder of this name at all
   * (Windows has no `What next?.md`). Without it, any name will do.
   */
  canHold?(path: string): boolean;
  makeFolder(path: string): Promise<void>;
  removeFolderIfEmpty(path: string): Promise<void>;
  loadRecord(): Promise<string | null>;
  /** Replaces the record whole, so a crash leaves the previous one. */
  saveRecord(text: string): Promise<void>;
  /** The paths put back from Recently Deleted and not yet forgotten. */
  restored(): Promise<string[]>;
  /** Forgets these restored paths, once the record that took them is saved. */
  forgetRestored(paths: string[]): Promise<void>;
  /** The notes and folders the app itself renamed or moved, oldest first, and not yet forgotten. */
  moved(): Promise<LocalMove[]>;
  /** Forgets the first `count` of them, once the record that took them is saved. */
  forgetMoved(count: number): Promise<void>;
}

/**
 * Dropbox's comparison key for a path. An accented letter has two spellings
 * in Unicode, one character or a letter and its accent; a Mac app may write
 * either, and they name one file. A key's own key is itself: some letters
 * (`Ϊ́`, `W̊`) join their accent only in lower case, so it is joined after too.
 */
export const keyOf = (path: string) => path.normalize("NFC").toLowerCase().normalize("NFC");
