import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "./atomicWrite.js";
import {
  changePins,
  type PinChange,
  parsePins,
  PINS_FILE,
  serializePins,
} from "../src/utils/pinned.js";

/**
 * The vault's pinned notes on disk (`.boojy/pinned.json`, `src/utils/pinned.ts`).
 *
 * **Every change is read, applied and written here**, to the file as it is at
 * that moment: the window sends what the user did, never a list, so a list
 * it read a while ago cannot overwrite one another device has since
 * delivered. The file comes with the first pin (a folder merely opened is
 * never written into) and then stays, empty after the last unpin: an empty
 * list says "unpinned", which a missing file would not.
 */
const fileOf = (notesDir: string) => path.join(notesDir, ...PINS_FILE.split("/"));

let changed: () => void = () => {};
/** Called whenever the pins the window should show may have changed. */
export function onPinsChanged(listener: () => void) {
  changed = listener;
}
export const pinsChanged = () => changed();

/** An index path as the file writes it. */
export const pinPath = (relPath: string) => relPath.split(path.sep).join("/");

function readText(notesDir: string): string | null {
  try {
    return fs.readFileSync(fileOf(notesDir), "utf-8");
  } catch {
    return null;
  }
}

export const readPins = (notesDir: string): string[] => parsePins(readText(notesDir));

/**
 * Apply one change. Nothing is written when the list comes out as it went in,
 * so a sync client sees no new file for a change that changed nothing.
 * Throws when the file cannot be written.
 */
export function changePinFile(notesDir: string, change: PinChange): string[] {
  const text = readText(notesDir);
  const before = parsePins(text);
  const after = changePins(before, change);
  if (after.length === before.length && after.every((p, i) => p === before[i])) return before;
  const file = fileOf(notesDir);
  // Not recursive: a vault that has gone missing is never made again.
  if (text === null && !fs.existsSync(path.dirname(file))) fs.mkdirSync(path.dirname(file));
  writeFileAtomic(file, serializePins(after));
  changed();
  return after;
}

/** A change the app makes on the user's behalf must never fail what caused it. */
function quietly(notesDir: string, change: PinChange) {
  try {
    changePinFile(notesDir, change);
  } catch (error) {
    console.error("The pinned notes could not be updated", error);
  }
}

/**
 * The note index has just changed (`saveIndex`): a note the app renamed or
 * moved, by any route, keeps its pin. `before` is the index as it was last
 * saved, as JSON. A note the index has only now met may be one a pin was
 * waiting for, so the window is told to look again either way.
 */
export function pinsFollowIndex(
  notesDir: string,
  before: string | null,
  index: Record<string, string>,
) {
  if (!fs.existsSync(fileOf(notesDir))) return;
  let was: Record<string, string> = {};
  try {
    was = before ? JSON.parse(before) : {};
  } catch {
    /* no earlier index to compare with */
  }
  const moved = Object.entries(index)
    .filter(([id, rel]) => was[id] && was[id] !== rel)
    .map(([id, rel]): [string, string] => [pinPath(was[id]), pinPath(rel)]);
  if (moved.length) quietly(notesDir, { moved });
  changed();
}

/** A note the user deleted in the app is no longer pinned; restored, it is not pinned again. */
export function forgetPin(notesDir: string, relPath: string) {
  if (fs.existsSync(fileOf(notesDir))) quietly(notesDir, { removed: [pinPath(relPath)] });
}
