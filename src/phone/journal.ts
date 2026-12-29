import { conflictCopyTitle } from "../utils/conflictCopy";
import type { FileOps, PrivateFiles } from "./files";
import { MOVES } from "./routedFiles";
import type { PutBack } from "./unsaved";

/** Where a picked folder's saves and renames under way are kept, in the app's private storage. */
export const JOURNAL = "journal";
/** Where they wait once their folder is not known to be the one open: `stray/<group>/<entry>`. */
const STRAY = "stray";

/**
 * What a journal file says is under way: its first line; a save's bytes follow
 * it. `tree` is the folder it was for (entries from before it was noted have
 * none). `size` and `mtime` are the renamed file's own, to know it again by.
 */
export type Intent = { tree?: string } & (
  | { op: "write"; path: string }
  | { op: "case"; temp: string; to: string; size?: number; mtime?: number }
);
export const headOf = (intent: Intent) => new TextEncoder().encode(`${JSON.stringify(intent)}\n`);

/** The entry that begins with `head`, and where a save's bytes begin in it. */
export const intentIn = (name: string, head: Uint8Array): { intent: Intent; skip: number } => {
  const end = head.indexOf(10);
  // Nothing says where its bytes begin, so nothing is written from it.
  if (end < 0) throw new Error(`${name} has no whole first line`);
  return { intent: JSON.parse(new TextDecoder().decode(head.subarray(0, end))), skip: end + 1 };
};

/**
 * The open folder is lost: whatever is chosen next may be another, or one made
 * again at the same address, so nothing begun in it is to be finished blindly.
 * One rename, before the person is asked: killed anywhere after it, no start
 * takes the entries for the new folder's. Then the notes of moves to and from
 * the bin go: the file stays on both sides, where finishing one would remove a
 * file that may only look like the one that moved.
 */
export async function setJournalAside(priv: FileOps) {
  if ((await priv.list(JOURNAL)).length > 0)
    await priv.rename(JOURNAL, `${STRAY}/${Date.now().toString(36)}`);
  for (const { name, kind } of await priv.list(MOVES))
    if (kind === "file") await priv.remove(`${MOVES}/${name}`);
}

/** One entry that names another folder than the one open, set aside by itself. */
export const setEntryAside = (priv: PrivateFiles, name: string) =>
  priv.rename(`${JOURNAL}/${name}`, `${STRAY}/entries/${name}`);

const parentOf = (path: string) => path.split("/").slice(0, -1).join("/");
const nameOf = (path: string) => path.split("/").pop() as string;
const same = (a: Uint8Array | null, b: Uint8Array) =>
  a?.length === b.length && a.every((byte, i) => byte === b[i]);

/**
 * Hands the entries set aside to the folder now open, never over what it
 * holds: a save goes to its own path if nothing is there, else beside the file
 * as a conflicted copy, byte for byte. A file that holds the save's first half,
 * or nothing, is no exception: at the lost folder's own address too it may be
 * someone's short note, and nothing tells the two apart. An entry goes only
 * once its bytes are in the folder, and a copy already made is found again, so
 * a start cut short is simply run again.
 *
 * `vault` is where the folder is mounted, `freeName` a path not taken in a folder of it.
 */
export function strayWork(
  files: FileOps,
  {
    vault,
    freeName,
  }: {
    vault: string;
    freeName: (dir: string | null, name: string, ext: string) => Promise<string>;
  },
) {
  const inVault = (rel: string) => (rel ? `${vault}/${rel}` : vault);
  const open = async (at: string) => {
    const raw = await files.read(at);
    if (!raw) throw new Error(`${at} could not be read`);
    const { intent, skip } = intentIn(at, raw);
    return { intent, bytes: raw.subarray(skip) };
  };

  /** `Lists/Milk.md` as the folder it is in, `Milk` and `.md`. */
  const partsOf = (path: string) => {
    const dot = nameOf(path).lastIndexOf(".");
    const at = dot > 0 ? dot : nameOf(path).length;
    return { dir: parentOf(path), stem: nameOf(path).slice(0, at), ext: nameOf(path).slice(at) };
  };
  const freeCopy = (path: string) => {
    const { dir, stem, ext } = partsOf(path);
    return freeName(dir || null, conflictCopyTitle(stem), ext);
  };

  /** The conflicted copy of `path` that holds `bytes`: one made already, or a new one. */
  const copyOf = async (path: string, bytes: Uint8Array) => {
    const { dir, stem } = partsOf(path);
    const begins = conflictCopyTitle(stem).slice(0, -"YYYY-MM-DD)".length);
    for (const e of await files.list(inVault(dir))) {
      if (e.kind !== "file" || !e.name.startsWith(begins)) continue;
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (same(await files.read(inVault(rel)), bytes)) return rel;
    }
    const rel = await freeCopy(path);
    await files.write(inVault(rel), bytes);
    return rel;
  };

  /** Finishes a change of capitals, but only of the very file it was about. */
  const finishCase = async ({ temp, to, size, mtime }: Extract<Intent, { op: "case" }>) => {
    const there = (await files.list(inVault(parentOf(temp)))).find((e) => e.name === nameOf(temp));
    // With no modified time (0: Android gave none) its size alone proves nothing.
    if (!there || !mtime || there.size !== size || there.mtime !== mtime) return;
    const free = (await files.exists(inVault(to))) ? await freeCopy(to) : to;
    await files.rename(inVault(temp), inVault(free));
  };

  /** Every entry's place, oldest first; several saves of one file together. */
  const entries = async () => {
    await files.recover(STRAY);
    const all: { name: string; at: string }[] = [];
    for (const group of await files.list(STRAY)) {
      for (const { name } of await files.list(`${STRAY}/${group.name}`))
        all.push({ name, at: `${STRAY}/${group.name}/${name}` });
    }
    const groups = new Map<string, string[]>();
    let damaged = 0;
    for (const { name, at } of all.sort((a, b) => a.name.localeCompare(b.name))) {
      // A temp with no file: a save that died before its journal was whole. It never began.
      if (name.startsWith(".")) {
        await files.remove(at);
        continue;
      }
      try {
        const { intent } = await open(at);
        const key =
          intent.op === "write" ? `${intent.tree ?? ""}\n${intent.path.toLowerCase()}` : at;
        groups.set(key, [...(groups.get(key) ?? []), at]);
      } catch (error) {
        console.error("[journal] left as it is:", error);
        damaged++;
      }
    }
    return { groups: [...groups.values()], damaged };
  };

  return {
    /**
     * One pass over them; answers how many are left. Without `superseded`,
     * only what needs no copy: typing kept from the same window goes in after
     * it, over the save it followed. Then `superseded` says which saves that
     * typing has replaced, and the rest become copies.
     */
    async handBack(
      done: PutBack,
      superseded?: (path: string, bytes: Uint8Array) => Promise<boolean>,
    ): Promise<number> {
      const { groups, damaged } = await entries();
      let left = damaged;
      const say = (to: string[], path: string) => {
        if (path.toLowerCase().endsWith(".md") && !path.startsWith("."))
          to.push(nameOf(path).slice(0, -3));
      };
      for (const saves of groups) {
        const at = saves.pop() as string;
        try {
          const { intent, bytes } = await open(at);
          // Older saves of the same file first: the newest is never outlived by one.
          for (const older of saves) await files.remove(older);
          if (intent.op === "case") await finishCase(intent);
          else {
            const { path } = intent;
            const held = await files.read(inVault(path));
            if (!held) {
              await files.write(inVault(path), bytes);
              say(done.back, path);
            } else if (!same(held, bytes)) {
              if (!superseded) {
                left++;
                continue;
              }
              if (!(await superseded(path, bytes))) say(done.copies, await copyOf(path, bytes));
            }
          }
          await files.remove(at);
        } catch (error) {
          console.error("[journal] a save set aside could not be put back:", error);
          left++;
        }
      }
      for (const { name } of left ? [] : await files.list(STRAY))
        await files.rmdir(`${STRAY}/${name}`).catch(() => {});
      return left;
    },
  };
}
