import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "./atomicWrite.js";

/**
 * Which notes still carry the name the app gave them (`src/utils/autoName.ts`),
 * by note id, beside the vault's ID index in the app's own data: nothing in the
 * vault or the Markdown says so, and nothing syncs it. The name is kept with the
 * id, and counts only while the file still has it. Losing this file, or failing
 * to save it, only makes those names read as the user's.
 */
let file: string | null = null;
let names: Record<string, string> = {};

const nameAt = (relPath: string | undefined) => relPath && path.basename(relPath, ".md");

/** The names kept in `from`, less the notes `index` no longer has under them. */
export function loadAutoNames(from: string, index: Record<string, string>) {
  file = from;
  names = {};
  try {
    const kept = JSON.parse(fs.readFileSync(from, "utf-8")) as Record<string, string>;
    for (const [id, name] of Object.entries(kept)) if (nameAt(index[id]) === name) names[id] = name;
  } catch {
    // None yet.
  }
}

/** Written: under the app's name, or (null) one the user gave. */
export function keepAutoName(id: string, name: string | null) {
  if ((names[id] ?? null) === name) return;
  if (name === null) delete names[id];
  else names[id] = name;
  if (!file) return;
  try {
    writeFileAtomic(file, JSON.stringify(names, null, 2));
  } catch (error) {
    console.warn("Which notes are unnamed could not be saved", String(error));
  }
}

/** What a note read from disk carries: `autoName` while its file has that name. */
export const autoNameOf = (id: string, title: string): { autoName?: string } =>
  names[id] === title ? { autoName: title } : {};
