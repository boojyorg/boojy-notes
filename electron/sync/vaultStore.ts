import fs from "node:fs";
import path from "node:path";
import { contentHash } from "../../src/sync/contentHash";
import { isIgnored } from "../../src/sync/engine";
import { readBinding, type SyncFiles, type SyncStore } from "../../src/sync/syncWorker";
import { LocalFileBlockedError, type LocalMove, RemoteTooLargeError } from "../../src/sync/types";
import { VAULT_FILES } from "../../src/sync/vaultFiles";
import { ChangedWhileWriting, renameWithRetry, writeFileAtomic } from "../atomicWrite.js";
import { isDeletableOsCruft, isSameEntry } from "../vaultFs.js";

/**
 * The open storage location as the sync engine sees it (`LocalStore`).
 *
 * **What sync writes, moves or removes here is an outside edit**, as if
 * another app had made it: nothing is claimed from the watcher, which then
 * tells the window as it does for any app's change. So a note being typed in
 * keeps both versions, the caret stays, and a deleted note goes to Recently
 * Deleted, by the paths that already do that (the files rule).
 *
 * Each change looks at the file again in the same step as it makes it: a save
 * in between (saves are synchronous) is never written over.
 */

const RECORD = "state/sync-record.json";
const HASHES = "state/hashes.json";
const RESTORED = "state/restored.json";
const MOVED = "state/moved.json";

/** A file changed this recently may change again within the same clock tick: its hash is not kept. */
const SETTLED_MS = 2000;

/** The file system's word that this one file can't be touched now, whatever may happen to others. */
const BLOCKED = new Set([
  ...["EACCES", "EPERM", "EBUSY", "EISDIR", "ENOTDIR", "ELOOP", "ETXTBSY", "ENAMETOOLONG"],
  // A file kept only online, out of reach of the service that keeps it.
  ...["EIO", "UNKNOWN", "ETIMEDOUT", "EDEADLK"],
]);

/** Node reads no file of 2 GiB or more whole. Dropbox takes far less in one upload. */
const MAX_READ = 2n ** 31n - 1n;

/** The longest name, less what `tempPathFor` adds while a file is written. */
const MAX_NAME = 255 - ".~.tmp".length;

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException)?.code ?? "";

const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)$/i;

/** Whether this system can have a file or folder at `rel` by exactly that name. */
export function canHold(rel: string, platform: string = process.platform): boolean {
  return rel.split("/").every((name) => {
    if (platform !== "win32") return Buffer.byteLength(name, "utf8") <= MAX_NAME;
    return (
      name.length <= MAX_NAME &&
      !/[<>:"\\|?*\x00-\x1f]/.test(name) &&
      !/[. ]$/.test(name) &&
      !WINDOWS_DEVICE.test(name.split(".")[0].trimEnd())
    );
  });
}

/** Null when there is nothing at `file`. A link whose own file is out of reach is not nothing. */
const statOf = (file: string) => {
  try {
    return fs.statSync(file, { bigint: true });
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw error;
    if (isLink(file)) throw new LocalFileBlockedError(`link to nothing: ${path.basename(file)}`);
    return null;
  }
};
const isLink = (file: string) => {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
};
/** Which file, how long, and when changed: the same stamp is the same contents. */
const stampOf = (st: fs.BigIntStats) => `${st.ino}:${st.size}:${st.mtimeNs}`;
const stampAt = (file: string) => {
  const st = statOf(file);
  return st && stampOf(st);
};

export function createVaultStore({
  notesDir,
  state,
  trash,
  onVaultFile = () => {},
}: {
  notesDir: string;
  /** This location's own private folder, outside the vault. */
  state: SyncFiles;
  /** To the system's Trash. */
  trash: (file: string) => Promise<void>;
  /** One of the app's own files (`VAULT_FILES`) was written: the watcher reports no hidden file. */
  onVaultFile?: (rel: string) => void;
}) {
  const at = (rel: string) => path.join(notesDir, ...rel.split("/"));

  /** Never made here: a vault gone missing must not come back empty and read as emptied. */
  const present = () => {
    if (!fs.statSync(notesDir).isDirectory()) throw new Error("The notes folder is not a folder");
  };

  /** `work`, its failure told apart: about this one file, or about more. */
  async function onFile<T>(rel: string, work: () => T | Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (BLOCKED.has(codeOf(error))) throw new LocalFileBlockedError(`${codeOf(error)}: ${rel}`);
      throw error;
    }
  }

  /** Each file's hash and the stamp it was read at, so a file at rest is read once. */
  let kept: Map<string, { stamp: string; hash: string }> | null = null;
  let unsaved = false;
  const hashes = async () => {
    if (kept) return kept;
    let read: Record<string, { stamp: string; hash: string }> = {};
    try {
      const bytes = await state.read(HASHES);
      if (bytes) read = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      // Damaged: every file is read again.
    }
    kept ??= new Map(Object.entries(read));
    return kept;
  };
  const keep = async (rel: string, entry: { stamp: string; hash: string } | null) => {
    const map = await hashes();
    if (entry) map.set(rel, entry);
    else if (!map.delete(rel)) return;
    unsaved = true;
  };

  /**
   * The file's hash and the stamp it holds for, or null when it is gone. One a
   * sync service keeps only online (`offloaded.ts`) is downloaded by this
   * read, as it has to be sent; from then on its kept hash answers, also once
   * it is taken off this computer again.
   */
  async function look(rel: string): Promise<{ stamp: string; hash: string } | null> {
    const file = at(rel);
    const st = statOf(file);
    if (!st) {
      await keep(rel, null);
      return null;
    }
    if (st.size >= MAX_READ) throw new RemoteTooLargeError(rel);
    const stamp = stampOf(st);
    const known = (await hashes()).get(rel);
    if (known?.stamp === stamp) return known;
    let bytes: Uint8Array;
    try {
      bytes = await fs.promises.readFile(file);
    } catch (error) {
      if (codeOf(error) === "ENOENT") return null;
      throw error;
    }
    const entry = { stamp, hash: await contentHash(bytes) };
    const settled = Date.now() - Number(st.mtimeMs) > SETTLED_MS && stampAt(file) === stamp;
    await keep(rel, settled ? entry : null);
    return entry;
  }

  async function walk() {
    present();
    const files: string[] = [];
    const folders: string[] = [];
    const closed: string[] = [];
    const into = async (dir: string) => {
      // A folder that can't be listed fails the pass: its notes are not gone.
      for (const entry of await fs.promises.readdir(at(dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${entry.name}` : entry.name;
        if (isIgnored(rel)) continue;
        if (entry.isDirectory()) {
          folders.push(rel);
          await into(rel);
        } else if (entry.isFile() || (entry.isSymbolicLink() && linksToFile(at(rel)))) {
          files.push(rel);
        } else if (entry.isSymbolicLink()) {
          closed.push(rel);
        }
      }
    };
    await into("");
    return { files, folders, closed };
  }
  // A linked folder is not followed: it can lead anywhere, itself included.
  const linksToFile = (file: string) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };

  const readList = async (): Promise<string[]> => {
    try {
      const bytes = await state.read(RESTORED);
      const list = bytes ? JSON.parse(new TextDecoder().decode(bytes)) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };
  const writeJson = (file: string, value: unknown) =>
    state.write(file, new TextEncoder().encode(JSON.stringify(value)));
  // A → B → C must reach the pass in that order, even if the first binding
  // read is slow. A failed write must not block the next rename.
  let moving: Promise<unknown> = Promise.resolve();
  function inMoveOrder<T>(work: () => Promise<T>) {
    const result = moving.then(work);
    moving = result.catch(() => {});
    return result;
  }
  let moves: LocalMove[] | null = null;
  const loadMoves = async () => {
    if (moves) return moves;
    let read: unknown = [];
    try {
      const bytes = await state.read(MOVED);
      if (bytes) read = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      // Damaged: a rename is then told by its contents alone.
    }
    moves = Array.isArray(read) ? read : [];
    return moves;
  };
  const removeState = async (file: string) => {
    if (await state.exists(file)) await state.remove(file);
  };

  const store: SyncStore = {
    async list() {
      const found = await walk();
      for (const rel of VAULT_FILES.keys()) if (fs.existsSync(at(rel))) found.files.push(rel);
      const map = await hashes();
      const here = new Set(found.files);
      for (const rel of [...map.keys()]) {
        if (here.has(rel)) continue;
        map.delete(rel);
        unsaved = true;
      }
      return found;
    },

    hash: (rel) => onFile(rel, async () => (await look(rel))?.hash ?? null),

    read: (rel) =>
      onFile(rel, async () => {
        try {
          return new Uint8Array(await fs.promises.readFile(at(rel)));
        } catch (error) {
          if (codeOf(error) === "ENOENT") return null;
          throw error;
        }
      }),

    writeIfUnchanged: (rel, bytes, expected, editedAt) =>
      onFile(rel, async () => {
        const file = at(rel);
        const before = await look(rel);
        if ((before?.hash ?? null) !== expected) return false;
        const hash = await contentHash(bytes);
        present();
        fs.mkdirSync(path.dirname(file), { recursive: true });
        try {
          writeFileAtomic(file, bytes, {
            unchanged: () => stampAt(file) === (before?.stamp ?? null),
            mtime: editedAt,
          });
        } catch (error) {
          if (error instanceof ChangedWhileWriting) return false;
          throw error;
        }
        const stamp = stampAt(file);
        await keep(rel, stamp ? { stamp, hash } : null);
        if (VAULT_FILES.has(rel)) onVaultFile(rel);
        return true;
      }),

    // The file's own time is the edit's: a download is given the one Dropbox says.
    editedAt: async (rel) => {
      const st = statOf(at(rel));
      return st && Number(st.mtimeMs);
    },

    removeIfUnchanged: (rel, expected) =>
      onFile(rel, async () => {
        const before = await look(rel);
        if (!before || before.hash !== expected || stampAt(at(rel)) !== before.stamp) return false;
        try {
          await trash(at(rel));
        } catch (error) {
          // The Trash's failures have no code: it is this file's as long as it is there.
          if (stampAt(at(rel))) throw new LocalFileBlockedError(`not binned: ${rel}: ${error}`);
        }
        await keep(rel, null);
        return true;
      }),

    rename: (from, to) =>
      onFile(from, async () => {
        const [source, target] = [at(from), at(to)];
        // Another spelling of the same name (its capitals) is the file itself.
        if (fs.existsSync(target) && !isSameEntry(source, target))
          throw new Error(`${to} already exists`);
        present();
        fs.mkdirSync(path.dirname(target), { recursive: true });
        renameWithRetry(source, target);
        const known = (await hashes()).get(from);
        await keep(from, null);
        if (known) await keep(to, known);
      }),

    exists: async (rel) => fs.existsSync(at(rel)),

    canHold: (rel) => canHold(rel),

    async makeFolder(rel) {
      present();
      fs.mkdirSync(at(rel), { recursive: true });
    },

    async removeFolderIfEmpty(rel) {
      const dir = at(rel);
      const names = fs.existsSync(dir) ? fs.readdirSync(dir) : null;
      if (!names?.every(isDeletableOsCruft)) return;
      for (const name of names) fs.rmSync(path.join(dir, name), { force: true });
      fs.rmdirSync(dir);
    },

    restored: readList,
    async forgetRestored(taken) {
      const list = await readList();
      const left = list.filter((rel) => !taken.includes(rel));
      if (left.length !== list.length) await writeJson(RESTORED, left);
    },

    moved: () => inMoveOrder(async () => [...(await loadMoves())]),
    forgetMoved: (count) =>
      inMoveOrder(async () => {
        const list = await loadMoves();
        list.splice(0, count);
        await writeJson(MOVED, list);
      }),

    async loadRecord() {
      const bytes = await state.read(RECORD);
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    async saveRecord(text) {
      await state.write(RECORD, new TextEncoder().encode(text));
      if (!unsaved || !kept) return;
      unsaved = false;
      await writeJson(HASHES, Object.fromEntries(kept));
    },

    async forgetSync() {
      await removeState(RECORD);
      await removeState(RESTORED);
      await inMoveOrder(async () => {
        await removeState(MOVED);
        moves = null;
      });
    },
    // A first run's folder is only named until its connect is agreed to.
    holdsFiles: async () => fs.existsSync(notesDir) && (await walk()).files.length > 0,
  };

  return {
    store,
    /** A note was put back from Recently Deleted, to `rel`: the next pass is told. */
    async noteRestored(rel: string) {
      await writeJson(RESTORED, [...new Set([...(await readList()), rel])]);
    },
    /** The app renamed or moved a note, or a folder: the next pass is told, whatever is typed in it by then. */
    noteMoved: (move: LocalMove) =>
      inMoveOrder(async () => {
        if (!(await readBinding(state))) return;
        const list = await loadMoves();
        list.push(move);
        await writeJson(MOVED, list);
      }),
    /** Whether `file` is as this store last left it: its event brings sync no news. */
    knows(file: string) {
      const rel = path.relative(notesDir, file).split(path.sep).join("/");
      try {
        const stamp = stampAt(file);
        return !!stamp && kept?.get(rel)?.stamp === stamp;
      } catch {
        return false;
      }
    },
  };
}
