import { PINS_FILE, serializePins } from "../utils/pinned";
import {
  CursorResetError,
  keyOf,
  type LocalStore,
  type ListPage,
  type Remote,
  type RemoteEntry,
  type RemoteFile,
  RemoteFolderMissingError,
  RemoteNotFoundError,
} from "./types";

/** A file as both sides held it at its last successful sync. */
export interface Synced {
  path: string;
  id: string;
  rev: string;
  hash: string;
}

/**
 * A clash being resolved. Written before any file is touched, so a restart
 * knows what was under way; `step` counts the steps already done:
 * 0 nothing yet, 1 the phone's version renamed to `copyPath`, 2 Dropbox's
 * version downloaded to `path`. Step 3 uploads the copy and ends the plan.
 */
export interface ClashPlan {
  path: string;
  copyPath: string;
  step: 0 | 1 | 2;
}

/**
 * A rename on the phone that changes only capitals. Dropbox won't move a
 * file to its own name in other capitals, so it goes by way of a hidden name
 * (`tempPath`); written before the first move, so a restart finishes it
 * rather than taking the hidden name for a rename of its own.
 */
export interface CaseMove {
  id: string;
  to: string;
}

export interface SyncRecord {
  version: 1;
  /** Where Dropbox's change feed continues from; null before the first full listing. */
  cursor: string | null;
  /**
   * Dropbox's files as of `cursor`, by key (`byKey`). Saved with the cursor,
   * never apart from it.
   */
  remote: Record<string, RemoteFile>;
  remoteFolders: Record<string, string>;
  /** `remote` says when each file was edited. Absent from records written before it did. */
  timed?: true;
  synced: Record<string, Synced>;
  /** Folders present on both sides at some sync. */
  syncedFolders: Record<string, string>;
  plan: ClashPlan | null;
  /** Absent from records written before it existed. */
  caseMove?: CaseMove | null;
  /**
   * The keys of the files waiting on the phone for an answer: Dropbox was
   * found to hold none of the synced files (the engine's `heldForAnswer`).
   * Absent while nothing waits.
   */
  held?: string[];
  /** The same of files waiting in Dropbox: the phone was found to hold none of the synced notes. */
  heldThere?: string[];
  /**
   * The app's own files (`VAULT_FILES`) as both sides held them when each last
   * synced, and that text's hash: what a change on both sides is merged
   * against (the engine's `mergeVaultFile`). None before then, or if unreadable.
   */
  bases?: Record<string, { hash: string; text: string }>;
  /** The pins' own, in records written before the folders' icons; read once, into `bases`. */
  pins?: { hash: string; pinned: string[] };
}

const empty = (): SyncRecord => ({
  version: 1,
  cursor: null,
  remote: {},
  remoteFolders: {},
  synced: {},
  syncedFolders: {},
  plan: null,
});

export async function loadRecord(local: LocalStore): Promise<SyncRecord> {
  const text = await local.loadRecord();
  if (!text) return empty();
  const parsed = JSON.parse(text) as SyncRecord;
  if (parsed.version !== 1) throw new Error(`Unknown sync record version ${parsed.version}`);
  if (parsed.pins) {
    const { hash, pinned } = parsed.pins;
    parsed.bases = { [PINS_FILE]: { hash, text: serializePins(pinned) }, ...parsed.bases };
    delete parsed.pins;
  }
  return rekeyed(parsed);
}

/**
 * A record's keys as `keyOf` makes them now: those written before it joined an
 * accent's two spellings. The pictures of Dropbox are keyed anew by each look.
 */
function rekeyed(record: SyncRecord): SyncRecord {
  const { synced, syncedFolders } = record;
  record.synced = Object.fromEntries(Object.values(synced).map((s) => [keyOf(s.path), s]));
  record.syncedFolders = Object.fromEntries(
    Object.values(syncedFolders).map((path) => [keyOf(path), path]),
  );
  if (record.held) record.held = record.held.map(keyOf);
  if (record.heldThere) record.heldThere = record.heldThere.map(keyOf);
  return record;
}

export const saveRecord = (local: LocalStore, record: SyncRecord) =>
  local.saveRecord(JSON.stringify(record));

/** What a look at Dropbox changes of the record. */
type Found = Pick<SyncRecord, "cursor" | "remote" | "remoteFolders" | "timed">;

/** Dropbox's own key: it takes capitals for one name, but an accent's two spellings for two. */
const theirKey = (path: string) => path.toLowerCase();

/**
 * Dropbox's files by the engine's key. Of two whose names differ only in how
 * an accent is spelled, one has the key and the other a key no path makes, so
 * neither is lost sight of or taken for the other (`Pass.leaveThere`).
 */
function byKey(files: Record<string, RemoteFile>) {
  const keyed: Record<string, RemoteFile> = {};
  for (const [theirs, file] of Object.entries(files)) {
    const key = keyOf(file.path);
    // The same file told under both spellings is one, as last told.
    const twin = key in keyed && keyed[key].id !== file.id;
    keyed[twin ? `${key}\0${theirs}` : key] = file;
  }
  return keyed;
}

/** One listing entry applied to a picture of Dropbox, by its own keys. */
function apply(
  files: Record<string, RemoteFile>,
  folders: Record<string, string>,
  entry: RemoteEntry,
) {
  const key = theirKey(entry.path);
  if (entry.kind === "file") {
    files[key] = entry;
    return;
  }
  if (entry.kind === "folder") {
    folders[key] = entry.path;
    return;
  }
  // A deleted folder is reported once, for everything under it.
  const under = `${key}/`;
  for (const k of Object.keys(files)) if (k === key || k.startsWith(under)) delete files[k];
  for (const k of Object.keys(folders)) if (k === key || k.startsWith(under)) delete folders[k];
}

/**
 * Brings the record's picture of Dropbox up to date: the change feed from
 * the saved cursor, or a full listing when there is none or Dropbox has
 * expired it. Every page is read before anything is returned, so a partial
 * listing can never make a file look deleted; a failure throws and the
 * record is left as it was.
 *
 * Before the first listing the vault's folder may not be in Dropbox yet, so
 * it is made. Once synced, a missing folder is a failure of its own
 * (RemoteFolderMissingError), never a vault emptied: every note would
 * otherwise look deleted. A record from before files' edit times were kept is
 * listed in full once too: the feed would never tell those of a file at rest.
 */
export async function discover(remote: Remote, record: SyncRecord): Promise<Found> {
  const { cursor } = record;
  if (cursor && record.timed) {
    try {
      return await readAll(remote, () => remote.listContinue(cursor), record);
    } catch (error) {
      if (error instanceof RemoteNotFoundError) throw new RemoteFolderMissingError(error.message);
      if (!(error instanceof CursorResetError)) throw error;
    }
  }
  const listAll = async (): Promise<Found> => ({
    ...(await readAll(remote, () => remote.list(), empty())),
    timed: true,
  });
  try {
    return await listAll();
  } catch (error) {
    if (!(error instanceof RemoteNotFoundError)) throw error;
    if (cursor) throw new RemoteFolderMissingError(error.message);
  }
  await remote.createFolder("");
  return listAll();
}

/** Every page from `first` on, applied to a copy of `from`'s picture. */
async function readAll(
  remote: Remote,
  first: () => Promise<ListPage>,
  from: SyncRecord,
): Promise<Found> {
  const files = Object.fromEntries(Object.values(from.remote).map((f) => [theirKey(f.path), f]));
  const folders = Object.fromEntries(
    Object.values(from.remoteFolders).map((path) => [theirKey(path), path]),
  );
  let page = await first();
  for (;;) {
    for (const entry of page.entries) apply(files, folders, entry);
    if (!page.hasMore) break;
    page = await remote.listContinue(page.cursor);
  }
  return {
    cursor: page.cursor,
    remote: byKey(files),
    remoteFolders: Object.fromEntries(Object.values(folders).map((path) => [keyOf(path), path])),
  };
}
