import { contentHash } from "../sync/contentHash";
import type { FileOps } from "./files";

/**
 * When each note's words were last edited, for the files whose modified time
 * can't say: Android stamps a file with the moment it lands and offers no way
 * to set another, so a download, or a copy between the app's storage and a
 * picked folder, would read as an edit made just then.
 *
 * A file with no entry was last written by an edit, and its modified time is
 * the answer. An entry holds for the bytes it was made for (`hash`) wherever
 * the file goes, so a crash at any point, or another app's edit, leaves at
 * worst an entry nothing believes. The stamp (size and modified time) spares
 * a start the hashing: it is noted once the hash has been checked at it, and
 * only a stamp the vault trusts (its `settled`: other bytes can't still come to
 * wear it), so a file just landed is checked again until it has one.
 */
interface EditTime {
  at: number;
  hash: string;
  stamp?: string;
}

const FILE = "state/edited.json";
/** Dropbox keeps whole seconds: a time earlier by less is the same one. */
const SECOND = 1000;

export type EditTimes = ReturnType<typeof createEditTimes>;

export function createEditTimes(disk: FileOps) {
  const entries = new Map<string, EditTime>();
  let unsaved = false;
  let saving: Promise<void> = Promise.resolve();
  let loading: Promise<void> | null = null;

  const read = async () => {
    try {
      const bytes = disk.readText ? null : await disk.read(FILE);
      const raw = disk.readText
        ? await disk.readText(FILE)
        : bytes && new TextDecoder().decode(bytes);
      const kept = JSON.parse(raw || "{}") as Record<string, EditTime>;
      for (const [path, known] of Object.entries(kept)) {
        if (typeof known?.at === "number" && typeof known.hash === "string")
          entries.set(path, known);
      }
    } catch {
      // Unreadable: modified times stand in until sync says better.
    }
  };

  const keep = (path: string, entry: EditTime) => {
    entries.set(path, entry);
    unsaved = true;
  };

  const forget = (path: string) => {
    if (entries.delete(path)) unsaved = true;
  };

  return {
    /** Before anything else is asked; read once. */
    load() {
      loading ??= read();
      return loading;
    },

    keep,
    forget,
    has: (path: string) => entries.has(path),

    /**
     * When the file at `path`, holding `bytes` and modified at `mtime`, was
     * last edited. `stamp` is given only when it can be trusted.
     */
    async of(
      path: string,
      mtime: number,
      bytes: () => Uint8Array | null | Promise<Uint8Array | null>,
      stamp?: string,
    ): Promise<number> {
      const known = entries.get(path);
      if (!known) return mtime;
      if (stamp && known.stamp === stamp) return known.at;
      const held = await bytes();
      if (!held || (await contentHash(held)) !== known.hash) {
        forget(path);
        return mtime;
      }
      if (stamp) keep(path, { ...known, stamp });
      return known.at;
    },

    /** A rename: what is known of `from`, and of anything under it, is now `to`'s. */
    move(from: string, to: string) {
      for (const [path, entry] of [...entries]) {
        if (path !== from && !path.startsWith(`${from}/`)) continue;
        entries.delete(path);
        keep(to + path.slice(from.length), entry);
      }
    },

    /**
     * Dropbox holds these same bytes, edited at `at`. The same words were
     * edited no later than the earliest time known for them: any later one is
     * when a copy landed. Answers whether that changed what is known. The
     * stamp says when the file was modified and is not kept: `hash` may be
     * from before it settled, so the next read checks it once.
     */
    adopt(path: string, hash: string, at: number, stamp?: string): boolean {
      const known = entries.get(path);
      if (known?.hash !== hash && !stamp) return false; // Written since it was listed.
      const mtime = Number(stamp?.split(":")[1]) || Number.POSITIVE_INFINITY;
      if (at > (known?.hash === hash ? known.at : mtime) - SECOND) return false;
      keep(path, { at, hash });
      return true;
    },

    /** Forgets the files under `dir` that are not among `paths`. */
    prune(dir: string, paths: Set<string>) {
      for (const path of [...entries.keys()])
        if (path.startsWith(`${dir}/`) && !paths.has(path)) forget(path);
    },

    /** Writes what changed, once however often it was asked for meanwhile; not waited for. */
    save() {
      if (!unsaved) return;
      saving = saving.then(async () => {
        if (!unsaved) return;
        unsaved = false;
        try {
          const text = JSON.stringify(Object.fromEntries(entries));
          await disk.write(FILE, new TextEncoder().encode(text));
        } catch {
          unsaved = true; // Tried again with the next change.
        }
      });
    },

    /** Every save asked for so far has ended. */
    saved: () => saving,
  };
}
