import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { identityOf } from "./vaultFs.js";

/**
 * With `replacing` (a note's save), the text the caller found at `filePath`,
 * or null for none, is looked for again the moment before each try at the
 * rename: writing the temp file takes milliseconds, and a rename that has to
 * wait for a sync client on Windows up to 0.6 s, long enough for another app
 * to save or rename the file. What it changed is left alone and this is
 * thrown. No system call compares and renames in one step, so a change
 * between that look and the rename, microseconds later, is still written over.
 * `unchanged` asks the caller the same question at the same moment, for one
 * that knows its file by something other than its text (sync).
 */
export class ChangedWhileWriting extends Error {
  constructor(filePath: string) {
    super(`The file changed while it was being written: ${filePath}`);
  }
}

/** The file's text, or null when there is none to read. */
function textAt(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Crash-safe write: write to a temp file, fsync it, then rename over the
 * target. Rename is atomic on the same volume, so a crash mid-write leaves the
 * previous file intact instead of a truncated one. The fsync before the rename
 * matters for power loss: without it the rename can hit the journal while the
 * data is still only in the page cache, leaving the target pointing at zeroed
 * blocks. The temp file is `.~<name>.tmp` (`tempPathFor`): the dot keeps it
 * invisible to the tree watcher and the vault walk, and `.~` is a prefix
 * Dropbox never syncs, so a vault in a sync folder does not upload a file
 * that exists for a few milliseconds per save to every other device.
 *
 * Used for notes, the ID index, and the app's own `config.json` and
 * `settings.json`: a torn config would send the next launch to the default
 * vault, which to the user reads as every note gone.
 *
 * The file's permission bits are the user's, not the app's: a `chmod 600`
 * private note, or a vault shared read-only with a group, must come out of a
 * save as it went in. The rename would otherwise land a fresh 0644 file over
 * it, so the temp file
 * takes the bits of `modeFrom`, the file this write replaces (`filePath`
 * itself unless the caller is renaming a note away from its old file). A
 * write with nothing to replace makes a file the way any new file is made,
 * from the process umask alone: a temp file a crash left under the same name
 * is removed first rather than reopened, or its mode would be the new file's.
 * Only the nine permission bits are kept; setuid, setgid and sticky mean
 * nothing on a text file.
 *
 * On macOS the rest of what Finder shows is kept too: the temp file starts as
 * `cp -p` of the file it replaces (Finder tags and other extended attributes,
 * ACLs, the created date), then takes the new text. Node has no xattr API,
 * and `cp` costs ~2 ms a save. A symlinked note is written through to its
 * target, so the link survives the save (the rename would replace it with a
 * plain file).
 *
 * Answers with the identity of the file it made, taken while that is still
 * open under its temp name: once it is at `filePath`, another app can have
 * moved or replaced it, and the path would answer nothing, or another file.
 */
export const tempPathFor = (filePath: string): string =>
  path.join(path.dirname(filePath), `.~${path.basename(filePath)}.tmp`);

export function writeFileAtomic(
  filePath: string,
  data: string | Uint8Array,
  {
    modeFrom = filePath,
    replacing,
    unchanged = () => true,
    mtime,
  }: {
    modeFrom?: string;
    replacing?: string | null;
    unchanged?: () => boolean;
    /** When the contents were last edited (ms), if that is not now. */
    mtime?: number;
  } = {},
): string {
  const sameTarget = modeFrom === filePath;
  filePath = throughSymlink(filePath);
  if (sameTarget) modeFrom = filePath;
  const tmpPath = tempPathFor(filePath);
  const mode = existingMode(modeFrom);
  fs.rmSync(tmpPath, { force: true });
  const fd = openCarrying(modeFrom, tmpPath, mode !== null);
  let identity: string;
  let written = false;
  try {
    if (mode !== null) fs.fchmodSync(fd, mode);
    // One write may land less than asked without failing (a disk filling
    // up): write the rest until all of it is down, or the next one throws.
    const bytes = typeof data === "string" ? Buffer.from(data, "utf-8") : data;
    for (let done = 0; done < bytes.length; ) {
      const n = fs.writeSync(fd, bytes, done, bytes.length - done, null);
      if (n <= 0) throw new Error(`write stalled at ${done} of ${bytes.length} bytes`);
      done += n;
    }
    if (mtime !== undefined) fs.futimesSync(fd, new Date(), new Date(mtime));
    fs.fsyncSync(fd);
    identity = identityOf(fs.fstatSync(fd, { bigint: true }));
    written = true;
  } finally {
    fs.closeSync(fd);
    // A write that failed reached nothing: its temp file goes with it.
    if (!written) fs.rmSync(tmpPath, { force: true });
  }
  try {
    renameWithRetry(tmpPath, filePath, process.platform, () => {
      if (!unchanged() || (replacing !== undefined && textAt(filePath) !== replacing))
        throw new ChangedWhileWriting(filePath);
    });
  } catch (error) {
    // Nothing reached the note; the temp file must not outlive the attempt.
    fs.rmSync(tmpPath, { force: true });
    throw error;
  }
  // Persist the directory entry too, so the rename itself survives power loss.
  // Best-effort: Windows cannot fsync a directory handle opened this way.
  try {
    const dirFd = fs.openSync(path.dirname(filePath), "r");
    try {
      fs.fsyncSync(dirFd);
    } finally {
      fs.closeSync(dirFd);
    }
  } catch {
    /* directory fsync unsupported on this platform */
  }
  return identity;
}

const RETRY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
const RETRY_DELAYS_MS = [10, 20, 40, 80, 160, 320];

/**
 * `fs.renameSync`, tried again for a moment on Windows: antivirus, the
 * search indexer and a sync client (OneDrive, Dropbox) open a file just
 * written and hold it, and a rename over it fails with EPERM or EBUSY until
 * they let go. Elsewhere those codes are real and fail at once. The wait
 * blocks, as the write does; about 0.6 s at most, then the error stands.
 */
export function renameWithRetry(
  from: string,
  to: string,
  platform = process.platform,
  beforeEach?: () => void,
): void {
  for (let attempt = 0; ; attempt++) {
    try {
      beforeEach?.();
      fs.renameSync(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (platform !== "win32" || !RETRY_CODES.has(code) || attempt >= RETRY_DELAYS_MS.length)
        throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RETRY_DELAYS_MS[attempt]);
    }
  }
}

/** The file a symlink at `p` points to (a link to a link, to the last); `p` otherwise. */
function throughSymlink(p: string): string {
  try {
    return fs.lstatSync(p).isSymbolicLink() ? fs.realpathSync(p) : p;
  } catch {
    return p;
  }
}

/**
 * The temp file, open for the new text: on macOS a `cp -p` of the file it
 * replaces, emptied, so its attributes and created date come along; anywhere
 * else, or when the copy fails, a new file.
 */
function openCarrying(source: string, tmpPath: string, sourceExists: boolean): number {
  if (process.platform === "darwin" && sourceExists) {
    try {
      execFileSync("/bin/cp", ["-p", source, tmpPath], { stdio: "ignore" });
      const fd = fs.openSync(tmpPath, "r+");
      fs.ftruncateSync(fd, 0);
      return fd;
    } catch {
      fs.rmSync(tmpPath, { force: true });
    }
  }
  return fs.openSync(tmpPath, "w");
}

/** The permission bits of the regular file at `p`, or null when there is none to keep. */
function existingMode(p: string): number | null {
  try {
    const st = fs.statSync(p);
    return st.isFile() ? st.mode & 0o777 : null;
  } catch {
    return null;
  }
}
