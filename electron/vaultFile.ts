import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "./atomicWrite.js";

/**
 * The app's own small files in the vault (`.boojy/pinned.json`,
 * `.boojy/folders.json`), by vault-relative path: what every device agrees on.
 */
const fileOf = (notesDir: string, rel: string) => path.join(notesDir, ...rel.split("/"));

export const vaultFileExists = (notesDir: string, rel: string) =>
  fs.existsSync(fileOf(notesDir, rel));

/** The file's text; null when there is none to read. */
export function readVaultFile(notesDir: string, rel: string): string | null {
  try {
    return fs.readFileSync(fileOf(notesDir, rel), "utf-8");
  } catch {
    return null;
  }
}

/** Throws when it cannot be written. */
export function writeVaultFile(notesDir: string, rel: string, text: string) {
  const file = fileOf(notesDir, rel);
  // Not recursive: a vault that has gone missing is never made again.
  if (!fs.existsSync(path.dirname(file))) fs.mkdirSync(path.dirname(file));
  writeFileAtomic(file, text);
}
