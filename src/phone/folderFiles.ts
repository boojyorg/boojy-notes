import { registerPlugin } from "@capacitor/core";
import { fromBase64 } from "./base64";
import type { FileOps, PrivateFiles } from "./files";
import { headOf, type Intent, intentIn, JOURNAL, setEntryAside } from "./journal";

/** A file or folder in the picked folder, as Android lists it. */
export interface FolderEntry {
  /** Android's name for it inside the picked tree: opaque, and new after a rename. */
  id: string;
  name: string;
  dir: boolean;
  mtime: number;
  size: number;
}

/** A folder the user picked: its tree address and the id of its top. */
export interface PickedFolder {
  tree: string;
  root: string;
}

/** One answer's share of a file: all of it, or what fitted. */
export interface FilePart {
  /** Its bytes from where they were asked for, base64; empty when there was no room left. */
  data: string;
  /** Nothing follows these bytes. */
  end: boolean;
  /** Which file, at what size and modified time, the bytes are of: parts join only while it holds. */
  stamp: string;
}

/** The app's native plugin (android/…/FolderAccessPlugin.java): one Android call each. */
export interface FolderAccessPlugin {
  ensureDefault(o: { name: string }): Promise<{ made: boolean; initial: string }>;
  pick(o: {
    initial?: string;
  }): Promise<{ picked: boolean; tree?: string; root?: string; refused?: string }>;
  persisted(): Promise<{ trees: PickedFolder[] }>;
  release(o: { tree: string }): Promise<void>;
  list(o: { tree: string; id: string }): Promise<{ entries: FolderEntry[] }>;
  walk(o: { tree: string; id: string }): Promise<{ entries: (FolderEntry & { path: string })[] }>;
  /** Bytes of each file `from` an offset, `limit` in all; null for a file that is gone. */
  readMany(o: {
    tree: string;
    files: { id: string; from: number }[];
    limit: number;
  }): Promise<{ parts: (FilePart | null)[] }>;
  /** A new empty file, or a folder. */
  create(o: {
    tree: string;
    parent: string;
    name: string;
    dir?: boolean;
  }): Promise<{ id: string; name: string }>;
  /** A file's bytes replaced by those of `from`, in the app's private storage, after its first `skip`. */
  write(o: { tree: string; id: string; from: string; skip: number }): Promise<{ size: number }>;
  rename(o: { tree: string; id: string; name: string }): Promise<{ id: string; name: string }>;
  move(o: {
    tree: string;
    id: string;
    from: string;
    to: string;
  }): Promise<{ id: string; name: string }>;
  remove(o: { tree: string; id: string }): Promise<void>;
}

export const FolderAccess = registerPlugin<FolderAccessPlugin>("FolderAccess");

/**
 * The most file bytes one answer carries. Android builds an answer as text in
 * the app's own memory, 256 MB on a Pixel, and needs some ten times the bytes
 * to do it: a vault's 58 MB in one answer killed the app.
 */
const ANSWER_BYTES = 2 * 1024 * 1024;
/** How often a file read in parts may change under the reading before that is an error. */
const RESTARTS = 3;

/** The plugin's code for a file or folder that is not there. */
const isMissing = (error: unknown) => (error as { code?: string })?.code === "MISSING";

const joined = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

/** A file being read: its place among those asked for, and the parts it has so far. */
interface Reading {
  at: number;
  id: string;
  size: number;
  got: Uint8Array[];
  from: number;
  stamp: string;
  restarts: number;
}

const parentOf = (path: string) => path.split("/").slice(0, -1).join("/");
const nameOf = (path: string) => path.split("/").pop() as string;
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const hidden = (path: string) => path.split("/").some((part) => part.startsWith("."));

/** A name that is taken: nothing was written, so there is nothing for a restart to finish. */
class Taken extends Error {
  constructor(path: string) {
    super(`${path} already exists`);
  }
}

/**
 * The picked folder itself is not there (renamed, moved or removed by another
 * app). Never answered as an empty folder: every note would look deleted,
 * to the editor and to sync.
 */
export class FolderLost extends Error {
  name = "FolderLost";
  constructor() {
    super("The notes folder can't be reached");
  }
}

/** More than a first line can be: Android's longest path is 4096 bytes. */
const HEAD_BYTES = 64 * 1024;

/**
 * The phone's files in a folder the user picked (`Documents/Boojy Notes`),
 * as the vault needs them: `/`-separated paths relative to the folder.
 *
 * Android names a file there by an id, not a path, so each folder's listing
 * is kept (name → id) and every call made here keeps it in step. The folder
 * tells names apart by spelling but holds only one per spelling-without-case,
 * so a name is found exactly, else ignoring case, as the disk itself would.
 * A folder inside it that is missing lists as empty; the picked folder itself
 * missing is `FolderLost`.
 *
 * **A save is journalled.** The folder has no rename-over-a-file, and a
 * write in place can be cut short. So the new bytes go to `private` first
 * (whole or not at all there), then over the file, then the private copy
 * goes; `recover` writes again whatever a crash left in the journal. Nothing
 * temporary is ever put in the folder, where other apps would see and sync it.
 * Android copies from the journal to the folder itself, now and at a start:
 * a file's bytes leave the page once, however large, and never come back.
 *
 * **A save that failed keeps its entry** (the file may be cut short) only
 * until something newer is true of its path: saved again, removed, or taken
 * by another file. Finished at the next start, an entry older than that
 * would undo it. Meanwhile what the folder holds is not the file (`cut`): it
 * reads as the journal has it, and each `walk` tries to make it whole. Sync
 * would else send the half, or delete everywhere a file the app itself broke.
 * A file about to be renamed is made whole first, so its
 * entry never stays behind under the old name. What the folder cannot know
 * (the note was saved under another path) the vault says: `forgetSave`.
 *
 * **An entry is finished only in its own folder**: it names a path, and
 * another folder's file of that name is not this app's to write over. One
 * from a lost or another folder is set aside (`journal.ts`).
 *
 * Android never refuses a name that is taken: it makes `b (1).md`. A create
 * or rename that got another name is undone and thrown.
 */
export function folderFiles(
  { tree, root }: PickedFolder,
  journal: PrivateFiles,
  access: FolderAccessPlugin = FolderAccess,
): FileOps {
  const dirs = new Map<string, Map<string, FolderEntry>>();
  let serial = 0;
  const journalName = () => `${JOURNAL}/${Date.now().toString(36)}-${(serial++).toString(36)}`;
  /**
   * The saves still in the journal, oldest first, by path as the folder tells
   * names apart (without case). Several only after saves that failed: a
   * start finishes them in order, so the newest is what the file ends with.
   */
  const unfinished = new Map<string, string[]>();
  /**
   * The files a failed save left cut short, by path: `changed` was there
   * before it, `new` was not, and does not exist until it is whole.
   */
  const cut = new Map<string, { path: string; was: "changed" | "new" }>();
  const cutAt = (path: string) => cut.get(path.toLowerCase())?.was;
  const under = (path: string) => {
    const at = path.toLowerCase();
    return [...unfinished].filter(([key]) => key === at || key.startsWith(`${at}/`));
  };

  /** Drops the journal's saves at and under `path`: what they held is no longer wanted. */
  const dropSaves = async (path: string) => {
    for (const [key, names] of under(path)) {
      cut.delete(key);
      while (names.length) {
        try {
          await journal.remove(names[0]);
        } catch (error) {
          // Already gone is done; anything else is a save that cannot be called finished.
          if (await journal.exists(names[0])) throw error;
        }
        names.shift();
      }
      unfinished.delete(key);
    }
  };

  /** What a journal file says is under way, and where its bytes begin; null when it is gone. */
  const readHead = async (name: string): Promise<{ intent: Intent; skip: number } | null> => {
    const head = await journal.head(name, HEAD_BYTES);
    return head && intentIn(name, head);
  };

  /** Writes the newest save left at and under `path` over its file, so the file is whole. */
  const finishSaves = async (path: string) => {
    for (const [key, names] of under(path)) {
      const name = names[names.length - 1];
      const kept = await readHead(name);
      if (kept?.intent.op === "write") await put(kept.intent.path, name, kept.skip);
      else if (cut.has(key)) throw new Error(`${key} is cut short and its save is gone`);
    }
    await dropSaves(path);
  };

  /** The bytes of the newest save left for `path`. */
  const savedBytes = async (path: string) => {
    const name = unfinished.get(path.toLowerCase())?.at(-1);
    const raw = name && (await journal.read(name));
    if (!raw) throw new Error(`${path} is cut short and its save is gone`);
    return raw.subarray(raw.indexOf(10) + 1);
  };

  /** Tries again to make whole the files a failed save cut short; one that can't be stays `cut`. */
  const mend = async () => {
    for (const { path, was } of [...cut.values()]) {
      if (was === "new") continue;
      dirs.delete(parentOf(path));
      await finishSaves(path).catch((error) => console.warn("[folder] not mended:", error));
    }
  };

  const find = (map: Map<string, FolderEntry>, name: string) => {
    const exact = map.get(name);
    if (exact) return exact;
    const lower = name.toLowerCase();
    for (const e of map.values()) if (e.name.toLowerCase() === lower) return e;
    return null;
  };

  const dirId = async (dir: string): Promise<string | null> => {
    if (!dir) return root;
    const e = await entry(dir);
    return e?.dir ? e.id : null;
  };

  /** A folder's entries by name; empty when it is not there. */
  const listing = async (dir: string, fresh = false) => {
    const kept = dirs.get(dir);
    if (kept && !fresh) return kept;
    const map = new Map<string, FolderEntry>();
    const id = await dirId(dir);
    if (id !== null) {
      try {
        for (const e of (await access.list({ tree, id })).entries) map.set(e.name, e);
      } catch (error) {
        if (!isMissing(error)) throw error;
        if (!dir) throw new FolderLost();
      }
    }
    dirs.set(dir, map);
    return map;
  };

  async function entry(path: string): Promise<FolderEntry | null> {
    return find(await listing(parentOf(path)), nameOf(path));
  }

  /** Forgets what was listed at and under `path`. */
  const forget = (path: string) => {
    if (!path) return dirs.clear();
    for (const key of [...dirs.keys()]) {
      if (key === path || key.startsWith(`${path}/`)) dirs.delete(key);
    }
  };

  const mkdir = async (path: string): Promise<void> => {
    if (!path || (await entry(path))) return;
    await mkdir(parentOf(path));
    const parent = (await dirId(parentOf(path))) as string;
    const made = await access.create({ tree, parent, name: nameOf(path), dir: true });
    if (made.name !== nameOf(path)) {
      await access.remove({ tree, id: made.id });
      dirs.delete(parentOf(path));
      throw new Taken(path);
    }
    (await listing(parentOf(path))).set(made.name, { ...made, dir: true, mtime: 0, size: 0 });
  };

  const removeEntry = async (path: string) => {
    const e = await entry(path);
    // Its failed save lost it already: that save is all there is to remove.
    if (!e && cutAt(path) === "changed") return dropSaves(path);
    if (!e) throw new Error(`${path} does not exist`);
    await access.remove({ tree, id: e.id });
    (await listing(parentOf(path))).delete(e.name);
    forget(path);
    await dropSaves(path);
  };

  /** A new name in the same folder; `e` is the entry at `path`. */
  const renameIn = async (path: string, e: FolderEntry, name: string) => {
    const map = await listing(parentOf(path));
    const made = await access.rename({ tree, id: e.id, name });
    map.delete(e.name);
    forget(path);
    if (made.name !== name) {
      // Android made room beside a name that was taken: put it back as it was.
      const back = await access.rename({ tree, id: made.id, name: e.name });
      map.set(back.name, { ...e, id: back.id, name: back.name });
      throw new Taken(join(parentOf(path), name));
    }
    map.set(name, { ...e, id: made.id, name });
  };

  /**
   * The journal file `name`'s bytes, from `skip` on, at `path`: in place or as
   * a new file, not whole-or-nothing. Answers how many there were.
   */
  const put = async (path: string, name: string, skip: number) => {
    const from = journal.place(name);
    const key = path.toLowerCase();
    const existing = await entry(path);
    if (existing) {
      try {
        ({ size: existing.size } = await access.write({ tree, id: existing.id, from, skip }));
      } catch (error) {
        if (!cut.has(key)) cut.set(key, { path, was: "changed" });
        throw error;
      }
      cut.delete(key);
      return existing.size;
    }
    await mkdir(parentOf(path));
    const parent = (await dirId(parentOf(path))) as string;
    const made = await access.create({ tree, parent, name: nameOf(path) });
    if (made.name !== nameOf(path)) {
      await access.remove({ tree, id: made.id });
      dirs.delete(parentOf(path));
      throw new Taken(path);
    }
    // Listed before it holds anything: if it is cut short and cannot be taken
    // away, the next save goes over it and does not find its own name taken.
    const map = await listing(parentOf(path));
    const file = { ...made, dir: false, mtime: Date.now(), size: 0 };
    map.set(made.name, file);
    try {
      ({ size: file.size } = await access.write({ tree, id: made.id, from, skip }));
    } catch (error) {
      // Half a new file is not one: left there, sync would send it.
      await access.remove({ tree, id: made.id }).then(
        () => map.delete(made.name),
        () => {
          if (!cut.has(key)) cut.set(key, { path, was: "new" });
        },
      );
      throw error;
    }
    cut.delete(key);
    return file.size;
  };

  const shown = (e: FolderEntry) => ({
    name: e.name,
    kind: e.dir ? ("dir" as const) : ("file" as const),
    mtime: e.mtime,
    size: e.size,
  });

  const renamed = async (from: string, to: string) => {
    const e = await entry(from);
    if (!e) throw new Error(`${from} does not exist`);
    const there = await entry(to);
    if (there && there.id !== e.id) throw new Error(`${to} already exists`);
    if (parentOf(from) !== parentOf(to)) {
      await mkdir(parentOf(to));
      const moved = await access.move({
        tree,
        id: e.id,
        from: (await dirId(parentOf(from))) as string,
        to: (await dirId(parentOf(to))) as string,
      });
      (await listing(parentOf(from))).delete(e.name);
      forget(from);
      const landed = { ...e, id: moved.id, name: moved.name };
      (await listing(parentOf(to))).set(moved.name, landed);
      if (moved.name !== nameOf(to))
        await renameIn(join(parentOf(to), moved.name), landed, nameOf(to));
      return;
    }
    if (e.name === nameOf(to)) return;
    if (e.name.toLowerCase() !== nameOf(to).toLowerCase()) return renameIn(from, e, nameOf(to));
    // Only the capitals change. The folder takes the new spelling for the
    // name already there and would make `Name (1)`, so it goes by way of a
    // hidden name, journalled: a crash between the two is finished at start.
    const temp = join(parentOf(from), `.~${nameOf(to)}.case`);
    const name = journalName();
    // As the folder lists it now: a start that must ask for the folder again knows the file by it.
    const now = find(await listing(parentOf(from), true), e.name);
    if (!now) throw new Error(`${from} does not exist`);
    const { size, mtime } = now;
    await journal.write(name, headOf({ op: "case", temp, to, tree, size, mtime }));
    await renameIn(from, now, nameOf(temp));
    await renameIn(temp, (await entry(temp)) as FolderEntry, nameOf(to));
    await journal.remove(name);
  };

  /**
   * The listed sizes decide how many files are asked for at once; they can be
   * unknown (0) or out of date, so it is the plugin that keeps an answer to
   * the limit, and a file that did not fit is asked for from where it stopped.
   */
  const readEach: NonNullable<FileOps["readEach"]> = async (paths, take) => {
    const found = await Promise.all(paths.map(entry));
    let left: Reading[] = [];
    for (const [at, e] of found.entries()) {
      const was = cutAt(paths[at]);
      if (was) await take(was === "new" ? null : await savedBytes(paths[at]), at);
      else if (!e || e.dir) await take(null, at);
      else left.push({ at, id: e.id, size: e.size, got: [], from: 0, stamp: "", restarts: 0 });
    }
    while (left.length) {
      let listed = 0;
      const over = left.findIndex((file, i) => {
        listed += Math.max(0, file.size - file.from);
        return i > 0 && listed > ANSWER_BYTES;
      });
      const asked = over < 0 ? left : left.slice(0, over);
      const { parts } = await access.readMany({
        tree,
        files: asked.map(({ id, from }) => ({ id, from })),
        limit: ANSWER_BYTES,
      });
      const unfinished: Reading[] = [];
      let moved = false;
      for (const [i, file] of asked.entries()) {
        const part = parts[i];
        // Only the plugin's own null says a file is gone; no answer is a failure.
        if (part === undefined) throw new Error(`${paths[file.at]} was not answered`);
        if (part === null) {
          // Gone since it was listed: the listing is stale, so it is asked again.
          dirs.delete(parentOf(paths[file.at]));
          await take(null, file.at);
          moved = true;
          continue;
        }
        if (!part.data && !part.end) {
          unfinished.push(file); // The answer was full before its turn.
          continue;
        }
        moved = true;
        if (file.from > 0 && part.stamp !== file.stamp) {
          // Another app wrote it between two parts: joined, they would be neither version.
          if (file.restarts === RESTARTS)
            throw new Error(`${paths[file.at]} kept changing as it was read`);
          unfinished.push({ ...file, got: [], from: 0, restarts: file.restarts + 1 });
          continue;
        }
        const bytes = fromBase64(part.data);
        const got = [...file.got, bytes];
        if (part.end) await take(got.length === 1 ? bytes : joined(got), file.at);
        else unfinished.push({ ...file, got, from: file.from + bytes.length, stamp: part.stamp });
      }
      if (!moved) throw new Error(`${paths[asked[0].at]} could not be read`);
      left = over < 0 ? unfinished : [...unfinished, ...left.slice(over)];
    }
  };

  const ops: FileOps = {
    async list(dir) {
      const entries = [...(await listing(dir, true)).values()];
      return entries.filter((e) => cutAt(join(dir, e.name)) !== "new").map(shown);
    },

    async walk(dir) {
      await mend();
      const id = await dirId(dir);
      if (id === null) return [];
      let entries: (FolderEntry & { path: string })[];
      try {
        ({ entries } = await access.walk({ tree, id }));
      } catch (error) {
        if (!isMissing(error)) throw error;
        if (!dir) throw new FolderLost();
        return [];
      }
      // The walk is every listing under `dir` at once: kept, so the reads
      // and saves that follow ask Android for no folder again.
      forget(dir);
      dirs.set(dir, new Map());
      for (const e of entries) {
        const at = join(dir, e.path);
        const { path: _path, ...kept } = e;
        const parent = dirs.get(parentOf(at));
        parent?.set(e.name, kept);
        if (e.dir && !e.name.startsWith(".") && parent) dirs.set(at, new Map());
      }
      const there = new Set(entries.map((e) => join(dir, e.path).toLowerCase()));
      for (const { path, was } of cut.values()) {
        // Not a deletion: the app's own failed save lost it, and has its text.
        if (was === "changed" && (!dir || path.toLowerCase().startsWith(`${dir.toLowerCase()}/`)))
          if (!there.has(path.toLowerCase())) throw new Error(`${path} was lost as it was saved`);
      }
      return entries
        .filter((e) => !hidden(e.path) && cutAt(join(dir, e.path)) !== "new")
        .map((e) => ({ path: e.path, ...shown(e) }));
    },

    async read(path) {
      let read: Uint8Array | null = null;
      await readEach([path], (bytes) => {
        read = bytes;
      });
      return read;
    },

    readEach,

    async write(path, bytes) {
      const name = journalName();
      const head = headOf({ op: "write", path, tree });
      await journal.write(name, joined([head, bytes]));
      const key = path.toLowerCase();
      unfinished.set(key, [...(unfinished.get(key) ?? []), name]);
      try {
        const size = await put(path, name, head.length);
        if (size !== bytes.length) throw new Error(`${path} was not written whole`);
      } catch (error) {
        // Refused, not cut short: written again at the next start, it would
        // go over the file that holds the name.
        if (error instanceof Taken) await dropSaves(path);
        throw error;
      }
      await dropSaves(path);
    },

    async rename(from, to) {
      // A file a failed save may have cut short is whole before it moves.
      await finishSaves(from);
      await renamed(from, to);
      // A save left for the name it took is not this file's.
      await dropSaves(to);
    },

    async forgetSave(path) {
      const was = cutAt(path);
      if (!was) return dropSaves(path);
      // The save goes, but leaves no half a file behind it: one it changed is
      // made whole, one it made is taken away. Failing that both stay, the
      // half unseen and its save there to finish it.
      const done = was === "changed" ? finishSaves(path) : removeEntry(path);
      await done.catch((error) => console.warn("[folder] left cut short:", error));
    },

    remove: removeEntry,
    mkdir,

    async rmdir(path) {
      // Android removes a folder with everything in it.
      if ((await listing(path, true)).size > 0) throw new Error(`${path} is not empty`);
      await removeEntry(path);
    },

    async exists(path) {
      const was = cutAt(path);
      return !path || was === "changed" || (!was && (await entry(path)) !== null);
    },

    async mtime(path) {
      return find(await listing(parentOf(path), true), nameOf(path))?.mtime ?? null;
    },

    /** Finishes what the journal says a crash cut short, oldest first. `dir` is not looked at. */
    async recover() {
      await journal.recover(JOURNAL);
      const left = (await journal.list(JOURNAL)).filter((e) => e.kind === "file");
      for (const { name } of left.sort((a, b) => a.name.localeCompare(b.name))) {
        const at = join(JOURNAL, name);
        // A temp with no file: a save that died before its journal was whole. It never began.
        const kept = name.startsWith(".") ? null : await readHead(at);
        // Another folder's: its paths mean nothing here (`strayWork` has what becomes of it).
        if (kept?.intent.tree !== undefined && kept.intent.tree !== tree) {
          await setEntryAside(journal, name);
          continue;
        }
        if (kept?.intent.op === "write") await put(kept.intent.path, at, kept.skip);
        else if (kept) {
          const { temp: from, to } = kept.intent as Extract<Intent, { op: "case" }>;
          const temp = await entry(from);
          if (temp) await renameIn(from, temp, nameOf(to));
        }
        await journal.remove(at);
      }
    },
  };
  return ops;
}

/**
 * The folder this install was given and can still reach. Android keeps a
 * grant across restarts and updates and drops it on uninstall; a folder
 * moved, renamed or removed since keeps its grant and answers as missing.
 * `keep` is the folder just chosen: every other grant is given back, so a
 * second choice never leaves two to pick between. `spare` are the folders
 * other storage locations hold: never found, and never given back.
 */
export async function reachableFolder(
  access: FolderAccessPlugin = FolderAccess,
  keep?: PickedFolder,
  spare: string[] = [],
): Promise<PickedFolder | null> {
  let found: PickedFolder | null = null;
  for (const folder of (await access.persisted()).trees) {
    if (spare.includes(folder.tree)) continue;
    if (keep ? folder.tree === keep.tree : !found && (await reaches(access, folder)))
      found = folder;
    else if (keep) await access.release({ tree: folder.tree });
  }
  return found;
}

/** A granted tree's place on the phone (`primary:Documents/Notes`), read from its address. */
const placeOf = (tree: string) => {
  const at = tree.indexOf("/tree/");
  return at < 0 ? tree : decodeURIComponent(tree.slice(at + 6));
};

/** Whether two granted folders are one, or one is inside the other: no two locations may share files. */
export function treesOverlap(a: string, b: string) {
  const [x, y] = [placeOf(a), placeOf(b)];
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

/** `folder` if Android still grants it and it is where it was; null when lost. */
export async function folderReached(
  folder: PickedFolder,
  access: FolderAccessPlugin = FolderAccess,
): Promise<PickedFolder | null> {
  const granted = (await access.persisted()).trees.some((t) => t.tree === folder.tree);
  return granted && (await reaches(access, folder)) ? folder : null;
}

async function reaches(access: FolderAccessPlugin, { tree, root }: PickedFolder) {
  try {
    await access.list({ tree, id: root });
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/** The folder as a person reads it: `Documents/Boojy Notes`, without the volume Android puts first. */
export const folderLabel = ({ root }: PickedFolder) => root.slice(root.indexOf(":") + 1) || root;

/**
 * The address the page loads a file in the folder from: Capacitor serves a
 * `content:` address itself, and on the phone's own storage a file's id is
 * the folder's id and its path, so no call to Android is needed per picture.
 */
export function folderAddress({ tree, root }: PickedFolder, convert: (uri: string) => string) {
  const base = convert(`${tree}/document/${encodeURIComponent(root)}`);
  return (rel: string) => `${base}${encodeURIComponent(`/${rel}`)}`;
}
