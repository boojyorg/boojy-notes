import type { NoteData } from "../types/notes";
import { sharedFolder } from "./pathTree";
import { parentFolder } from "./vaultPath";
import type { TreeRow } from "./treeNav";

/** What a menu, a drag or the Move to… picker acts on: note ids and folder paths. */
export interface RowItems {
  notes?: string[];
  folders?: string[];
}

/**
 * The selected rows, in the tree's order: those of `keys` that are showing,
 * less what lies inside a selected folder, which goes where its folder goes.
 * So what is lit is what is counted, and nothing is acted on twice or unseen.
 */
export function selectedRows(rows: TreeRow[], keys: ReadonlySet<string>): string[] {
  const out: string[] = [];
  let cover = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    if (row.level > cover) continue;
    cover = Number.POSITIVE_INFINITY;
    if (!keys.has(row.key) || (row.kind !== "note" && row.kind !== "folder")) continue;
    out.push(row.key);
    if (row.kind === "folder") cover = row.level;
  }
  return out;
}

/** Row keys (`n:<id>`, `f:<path>`) as the notes and folders they name. */
export function rowItems(keys: Iterable<string>): Required<RowItems> {
  const all = [...keys];
  const named = (prefix: string) =>
    all.filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
  return { notes: named("n:"), folders: named("f:") };
}

/** `3 notes`, or `3 items` once a folder is among them. */
export function itemCount({ notes = [], folders = [] }: RowItems): string {
  const n = notes.length + folders.length;
  return `${n} ${folders.length > 0 ? "item" : "note"}${n === 1 ? "" : "s"}`;
}

/** The folder all of them are in, null for the root; undefined when they are apart. */
export const sharedParent = ({ notes = [], folders = [] }: RowItems, noteData: NoteData) =>
  sharedFolder([...folders.map(parentFolder), ...notes.map((id) => noteData[id]?.folder ?? null)]);
