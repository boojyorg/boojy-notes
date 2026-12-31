import {
  changeFolderStyles,
  FOLDER_STYLES_FILE,
  type FolderStyleChange,
  type FolderStyles,
  parseFolderStyles,
  serializeFolderStyles,
} from "../src/utils/folderStyles.js";
import { readVaultFile, vaultFileExists, writeVaultFile } from "./vaultFile.js";

/**
 * Folders' icons and colours on disk (`.boojy/folders.json`,
 * `src/utils/folderStyles.ts`), by the pins' rules (`pinned.ts`): every change
 * is applied here to the file as it is at that moment, and the file comes with
 * the first choice.
 */
let changed: () => void = () => {};
/** Called whenever the styles the window should show have changed. */
export function onFolderStylesChanged(listener: () => void) {
  changed = listener;
}

export const folderStylesChanged = () => changed();

export const readFolderStyles = (notesDir: string): FolderStyles =>
  parseFolderStyles(readVaultFile(notesDir, FOLDER_STYLES_FILE));

/** Writes nothing for a change that changes nothing. Throws when the file cannot be written. */
export function changeFolderStylesFile(notesDir: string, change: FolderStyleChange): FolderStyles {
  const before = readFolderStyles(notesDir);
  const after = changeFolderStyles(before, change);
  const text = serializeFolderStyles(after);
  if (text === serializeFolderStyles(before)) return before;
  writeVaultFile(notesDir, FOLDER_STYLES_FILE, text);
  changed();
  return after;
}

/** The app moved, copied, made or removed a folder: that must never fail over its icon. */
export function folderStylesFollow(notesDir: string, change: FolderStyleChange) {
  if (!vaultFileExists(notesDir, FOLDER_STYLES_FILE)) return;
  try {
    changeFolderStylesFile(notesDir, change);
  } catch (error) {
    console.error("The folders' icons could not be updated", error);
  }
}
