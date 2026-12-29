import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { fromBase64, toBase64 } from "./base64";

/**
 * The phone's files, as the vault and the sync engine need them: paths
 * relative to the app's private storage, `/`-separated. An interface so the
 * vault's tests can run on a folder on the Mac instead.
 *
 * Only a file confirmed absent counts as missing. Any other failure (a read
 * error, a permission) is thrown: taken as "empty", a folder that could not
 * be listed made every note in it look deleted, and sync deleted them from
 * Dropbox.
 */
export interface FileOps {
  /** The entries of a directory; empty when it does not exist. */
  list(dir: string): Promise<{ name: string; kind: "file" | "dir"; mtime: number; size: number }[]>;
  read(path: string): Promise<Uint8Array | null>;
  /** Whole or not at all, parent directories made; see `recover`. */
  write(path: string, bytes: Uint8Array): Promise<void>;
  /** Parent directories of `to` made. Fails if `to` exists. */
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  /** Fails when the directory holds anything. */
  rmdir(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  mtime(path: string): Promise<number | null>;
  /** Finishes or undoes any `write` a crash cut short, under `dir`. Run before anything reads. */
  recover(dir: string): Promise<void>;
  /**
   * A `write` to `path` that failed is not to be finished at the next start:
   * its note was saved under another path, or deleted. Only a store that
   * keeps failed writes has it (`folderFiles.ts`).
   */
  forgetSave?(path: string): Promise<void>;
  /**
   * Everything under `dir` in one call, paths relative to it, dot entries
   * left out. Only a store where a call per folder is slow has it (a picked
   * folder: `folderFiles.ts`); without it the vault lists folder by folder.
   */
  walk?(
    dir: string,
  ): Promise<{ path: string; name: string; kind: "file" | "dir"; mtime: number; size: number }[]>;
  /**
   * Every file of `paths`, read many at a time and handed to `take` with its
   * place in `paths`: once each, in any order, null for one that is missing.
   * `take` is waited for before more is read, so a caller that keeps no bytes
   * never has the whole vault in memory. A read that fails throws.
   */
  readEach?(
    paths: string[],
    take: (bytes: Uint8Array | null, at: number) => void | Promise<void>,
  ): Promise<void>;
  /**
   * A large file's text, read by the page itself where it can be: megabytes
   * through the bridge are encoded and decoded on the way. Null when missing.
   * Only the app's private storage has it.
   */
  readText?(path: string): Promise<string | null>;
}

/** The app's private storage: what the picked folder's journal needs of it besides. */
export interface PrivateFiles extends FileOps {
  /** The first `length` bytes, or all there are; null when missing. */
  head(path: string, length: number): Promise<Uint8Array | null>;
  /** `path` from the top of the storage, as the app's own Android code finds it. */
  place(path: string): string;
}

/** The plugin's code for a file that does not exist (FilesystemErrors.doesNotExist). */
const DOES_NOT_EXIST = "OS-PLUG-FILE-0008";
const isMissing = (error: unknown) => (error as { code?: string })?.code === DOES_NOT_EXIST;

/**
 * The most bytes one call to Android carries. It handles a call as text in the
 * app's own memory, 256 MB on a Pixel, and copies that text several times: a
 * 32 MiB file in one call asked for a 75 MB string and there was no room.
 */
const PART_BYTES = 1024 * 1024;
/** A file under this is read in one call; a larger one the page reads itself. */
const SMALL_BYTES = 256 * 1024;
/** How often a file read by the page may come out at the wrong length before that is an error. */
const READ_TRIES = 3;

const parentOf = (path: string) => path.split("/").slice(0, -1).join("/");
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

/** The two files a `write` leaves beside its target while it runs. */
const tempOf = (path: string) => join(parentOf(path), `.~${path.split("/").pop()}.tmp`);
const backupOf = (path: string) => join(parentOf(path), `.~${path.split("/").pop()}.bak`);
const TEMP_RE = /^\.~(.+)\.tmp$/;
const BACKUP_RE = /^\.~(.+)\.bak$/;

/**
 * The app's private storage on the phone (Android's files directory).
 *
 * The plugin's rename never replaces a file in one step: it deletes the
 * destination and then moves the source, copying if the move fails, so a
 * crash or a failure in between leaves no file at all. A write therefore
 * never renames over a file. The new bytes go to `.~name.tmp`, the old file
 * moves aside to `.~name.bak`, the new one moves in, and the backup goes. At
 * every instant the note is whole in one of the three, and `recover` puts the
 * newest whole one back at startup.
 *
 * The temp is written a part at a time, so two writes of one file take
 * turns: their parts would mix in it.
 */
export function capacitorFiles(): PrivateFiles {
  const directory = Directory.Data;

  const stat = async (path: string) => {
    try {
      return await Filesystem.stat({ path, directory });
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  };

  const mkdir = async (path: string) => {
    if (!path || (await stat(path))) return;
    await Filesystem.mkdir({ path, directory, recursive: true });
  };

  const move = (from: string, to: string) =>
    Filesystem.rename({ from, to, directory, toDirectory: directory });

  /** The page's own request for a file: Android streams it, whatever its size. */
  const served = async (path: string) => {
    const [top, ...rest] = path.split("/");
    return fetch((await fileAddress(top))(rest.join("/")));
  };

  /** A large file, whole: an answer cut short ends as a finished one does, so its length is checked. */
  const readLarge = async (path: string) => {
    for (let tries = 0; tries < READ_TRIES; tries++) {
      const answer = await served(path);
      const bytes = answer.ok ? new Uint8Array(await answer.arrayBuffer()) : null;
      const now = await stat(path);
      if (!now) return null;
      if (bytes?.length === Number(now.size)) return bytes;
    }
    throw new Error(`${path} could not be read whole`);
  };

  /** The new bytes beside their file, whole or not there at all. */
  const writeTemp = async (temp: string, bytes: Uint8Array) => {
    try {
      const data = toBase64(bytes.subarray(0, PART_BYTES));
      await Filesystem.writeFile({ path: temp, data, directory });
      if (bytes.length <= PART_BYTES) return;
      for (let at = PART_BYTES; at < bytes.length; at += PART_BYTES) {
        const part = toBase64(bytes.subarray(at, at + PART_BYTES));
        await Filesystem.appendFile({ path: temp, data: part, directory });
      }
      const size = Number((await stat(temp))?.size);
      if (size !== bytes.length) throw new Error(`${temp} was not written whole`);
    } catch (error) {
      await Filesystem.deleteFile({ path: temp, directory }).catch(() => {});
      throw error;
    }
  };

  const writeWhole = async (path: string, bytes: Uint8Array) => {
    const temp = tempOf(path);
    const backup = backupOf(path);
    const [left] = await Promise.all([stat(backup), mkdir(parentOf(path))]);
    // A backup promises that the temp beside it is whole: an earlier write's
    // is settled before this one's temp is begun.
    if (left) {
      await settle(ops, path, { temp: !!(await stat(temp)), target: !!(await stat(path)) });
    }
    await writeTemp(temp, bytes);
    const existed = !!(await stat(path));
    if (existed) await move(path, backup);
    try {
      await move(temp, path);
    } catch (error) {
      // The old file goes back over anything half-copied; the new bytes
      // stay in the temp.
      if (existed) {
        if (await stat(path)) await Filesystem.deleteFile({ path, directory });
        await move(backup, path);
      }
      throw error;
    }
    if (existed) await Filesystem.deleteFile({ path: backup, directory });
  };
  /** The last write asked for of each file being written. */
  const writing = new Map<string, Promise<void>>();

  const ops: PrivateFiles = {
    // A list or a read asks once: the plugin's own "does not exist" is the
    // missing answer, so no stat goes first (each call is a round trip to
    // Android, and the vault's start made ~150 of them).
    async list(dir) {
      let files: Awaited<ReturnType<typeof Filesystem.readdir>>["files"];
      try {
        ({ files } = await Filesystem.readdir({ path: dir, directory }));
      } catch (error) {
        if (isMissing(error)) return [];
        throw error;
      }
      return files.map((f) => ({
        name: f.name,
        kind: f.type === "directory" ? "dir" : "file",
        mtime: Number(f.mtime) || 0,
        size: Number(f.size) || 0,
      }));
    },

    async head(path, length) {
      let data: Awaited<ReturnType<typeof Filesystem.readFile>>["data"];
      try {
        ({ data } = await Filesystem.readFile({ path, directory, length }));
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
      return typeof data === "string"
        ? fromBase64(data)
        : new Uint8Array(await (data as Blob).arrayBuffer());
    },

    place: (path) => path,

    async read(path) {
      const start = await ops.head(path, SMALL_BYTES);
      return !start || start.length < SMALL_BYTES ? start : readLarge(path);
    },

    async readText(path) {
      if (!Capacitor.isNativePlatform()) {
        const bytes = await ops.read(path);
        return bytes && new TextDecoder().decode(bytes);
      }
      const answer = await served(path);
      if (answer.status === 404) return null;
      if (!answer.ok) throw new Error(`${path} could not be read (${answer.status})`);
      return answer.text();
    },

    async write(path, bytes) {
      const before = writing.get(path);
      const mine = before
        ? before.catch(() => {}).then(() => writeWhole(path, bytes))
        : writeWhole(path, bytes);
      writing.set(path, mine);
      try {
        await mine;
      } finally {
        if (writing.get(path) === mine) writing.delete(path);
      }
    },

    async rename(from, to) {
      if (await stat(to)) throw new Error(`${to} already exists`);
      await mkdir(parentOf(to));
      await move(from, to);
    },

    async remove(path) {
      await Filesystem.deleteFile({ path, directory });
    },

    mkdir,

    async rmdir(path) {
      await Filesystem.rmdir({ path, directory, recursive: false });
    },

    async exists(path) {
      return (await stat(path)) !== null;
    },

    async mtime(path) {
      const s = await stat(path);
      return s ? Number(s.mtime) || 0 : null;
    },

    recover: (dir) => recoverWrites(ops, dir),
  };
  return ops;
}

/**
 * Settles the write of `target` that left its backup there: with its temp
 * too, the new version goes in; without, the old one goes back if it is needed.
 */
async function settle(files: FileOps, target: string, there: { temp: boolean; target: boolean }) {
  if (there.temp) {
    if (there.target) await files.remove(target);
    await files.rename(tempOf(target), target);
  } else if (!there.target) return files.rename(backupOf(target), target);
  await files.remove(backupOf(target));
}

/**
 * Puts back what a `write` cut short left. A backup exists only once its
 * temp was written whole, so a backup with its temp beside it is a write
 * that never finished moving: the temp is the newest version and takes the
 * target's place, over anything half-copied there. A backup alone is the old
 * version: it goes back if the target is missing, and is a finished write's
 * leftover if not. A temp beside its target with no backup never began
 * moving and may be partial, so it goes; a temp with neither (a new file) is
 * left, hidden, rather than guessed at.
 */
export async function recoverWrites(files: FileOps, dir: string): Promise<void> {
  const entries = await files.list(dir);
  const names = new Set(entries.map((e) => e.name));
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.kind === "dir") {
      await recoverWrites(files, path);
      continue;
    }
    const backup = BACKUP_RE.exec(entry.name);
    if (backup) {
      const name = backup[1];
      const target = join(dir, name);
      const temp = `.~${name}.tmp`;
      await settle(files, target, { temp: names.has(temp), target: names.has(name) });
      names.delete(temp);
      names.add(name);
      names.delete(entry.name);
      continue;
    }
    const temp = TEMP_RE.exec(entry.name);
    if (temp && names.has(entry.name) && names.has(temp[1]) && !names.has(`.~${temp[1]}.bak`)) {
      await files.remove(path);
      names.delete(entry.name);
    }
  }
}

/**
 * The address the page loads a file under `dir` of the app's storage from,
 * given its path there: Capacitor's own server, so a picture is read by the
 * WebView, never through the bridge. The path is encoded segment by segment.
 */
export async function fileAddress(dir: string) {
  const { uri } = await Filesystem.getUri({ path: dir, directory: Directory.Data });
  const base = Capacitor.convertFileSrc(uri).replace(/\/+$/, "");
  return (rel: string) => `${base}/${rel.split("/").map(encodeURIComponent).join("/")}`;
}
