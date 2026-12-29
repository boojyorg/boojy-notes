import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Where Dropbox's own app keeps its folder on this computer, and whether the
 * folder Boojy's phone app syncs is in it, so setup can offer it by name.
 * Dropbox writes the answer to `info.json`
 * (https://help.dropbox.com/installs/locate-dropbox-folder), which follows a
 * moved or renamed folder where a guess at `~/Dropbox` would not.
 *
 * It only looks: nothing is opened, made or saved, and no folder is listed.
 * Asynchronous, as a Dropbox folder can be on a drive that is slow to answer.
 */

export type DropboxFolder = {
  /** The Dropbox folder, as Dropbox names it: where a manual choice can start. */
  root: string;
  /**
   * Its `Apps/Boojy Notes`, or null when there is none to be seen. `Apps` can
   * be translated by Dropbox, so null is "choose it yourself", not "no notes".
   */
  notesDir: string | null;
};

type Machine = { platform: string; env: Record<string, string | undefined>; home: string };

const thisMachine = (): Machine => ({
  platform: process.platform,
  env: process.env,
  home: os.homedir(),
});

/**
 * Whether `p` names one place whatever the current folder and drive.
 * `path.win32.isAbsolute` also takes `\Dropbox`, which is on whichever drive
 * is current, so Windows needs a drive letter or a network share.
 */
const isFullPath = (p: unknown, platform: string): p is string =>
  typeof p === "string" &&
  !p.includes("\0") &&
  (platform === "win32"
    ? /^([a-z]:[\\/]|[\\/]{2}[^\\/.?][^\\/]*[\\/][^\\/])/i.test(p)
    : path.posix.isAbsolute(p));

/** The places Dropbox may have written `info.json` on this kind of computer. */
export function dropboxInfoFiles({ platform, env, home }: Machine = thisMachine()): string[] {
  if (platform !== "win32") return [path.posix.join(home, ".dropbox", "info.json")];
  return [env.APPDATA, env.LOCALAPPDATA]
    .filter((dir) => isFullPath(dir, platform))
    .map((dir) => path.win32.join(dir, "Dropbox", "info.json"));
}

/** The Dropbox folders an `info.json` names. Anything it should not hold is passed over. */
export function dropboxRoots(text: string, platform: string = process.platform): string[] {
  let info: unknown;
  try {
    info = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return [];
  }
  const accounts = info as Record<string, { path?: unknown } | null> | null;
  const { normalize } = platform === "win32" ? path.win32 : path.posix;
  return [accounts?.personal?.path, accounts?.business?.path]
    .filter((p) => isFullPath(p, platform))
    .map((p) => normalize(p));
}

/** A real folder, not a link to one: Dropbox does not sync what a link points at. */
const isRealFolder = async (dir: string) =>
  (await fs.promises.lstat(dir).catch(() => null))?.isDirectory() ?? false;

async function notesDirIn(root: string): Promise<string | null> {
  const apps = path.join(root, "Apps");
  const notes = path.join(apps, "Boojy Notes");
  return (await isRealFolder(apps)) && (await isRealFolder(notes)) ? notes : null;
}

/** What the given `info.json` files lead to; see `detectDropboxFolders`. */
export async function dropboxFoldersFrom(infoFiles: string[]): Promise<DropboxFolder[]> {
  const found = new Map<string, DropboxFolder>();
  for (const file of infoFiles) {
    const text = await fs.promises.readFile(file, "utf-8").catch(() => "");
    for (const root of dropboxRoots(text)) {
      const stat = await fs.promises.stat(root).catch(() => null);
      if (!stat?.isDirectory()) continue;
      // One folder under two spellings (a link, another case) is offered once.
      const real = await fs.promises.realpath(root).catch(() => root);
      if (!found.has(real)) found.set(real, { root, notesDir: await notesDirIn(root) });
    }
  }
  return [...found.values()];
}

/**
 * Every Dropbox folder on this computer, personal before business. Empty when
 * there is no Dropbox to be found. More than one can hold notes: which is the
 * user's to choose, never the first by default.
 */
export const detectDropboxFolders = () => dropboxFoldersFrom(dropboxInfoFiles());
