import type { NoteData } from "../types/notes";
import { sharedFolder } from "./pathTree";
import { parentFolder, withinFolder } from "./vaultPath";
import type { TreeRow } from "./treeNav";

/** Selected rows, or what a menu, a drag or the Move to… picker acts on: note ids and folder paths. */
export interface RowItems {
  notes?: string[];
  folders?: string[];
}

/**
 * The selected rows, in the tree's order: those of `keys` that are showing. A
 * folder and a note in it are two rows, each lit and counted; what an action
 * on them touches is `topLevel`.
 */
export const selectedRows = (rows: TreeRow[], keys: ReadonlySet<string>): string[] =>
  rows
    .filter((row) => keys.has(row.key) && (row.kind === "note" || row.kind === "folder"))
    .map((row) => row.key);

/**
 * What an action on `items` touches: less what lies inside a selected folder,
 * which goes where its folder goes, so nothing is moved or deleted twice.
 */
export function topLevel(
  { notes = [], folders = [] }: RowItems,
  noteData: NoteData,
): Required<RowItems> {
  const covered = (path: string | null | undefined) =>
    !!path && folders.some((folder) => withinFolder(path, folder));
  return {
    notes: notes.filter((id) => noteData[id] && !covered(noteData[id].folder)),
    folders: folders.filter((path) => !covered(parentFolder(path))),
  };
}

/** Row keys (`n:<id>`, `f:<path>`) as the notes and folders they name. */
export function rowItems(keys: Iterable<string>): Required<RowItems> {
  const all = [...keys];
  const named = (prefix: string) =>
    all.filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
  return { notes: named("n:"), folders: named("f:") };
}

/** `3 notes`, `2 folders`, or `4 items` for both. A folder is one, whatever it holds. */
export function itemCount({ notes = [], folders = [] }: RowItems): string {
  const n = notes.length + folders.length;
  const noun = folders.length === 0 ? "note" : notes.length === 0 ? "folder" : "item";
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** The folder all that would move is in, null for the root; undefined when apart. */
export function sharedParent(items: RowItems, noteData: NoteData) {
  const { notes, folders } = topLevel(items, noteData);
  return sharedFolder([
    ...folders.map(parentFolder),
    ...notes.map((id) => noteData[id].folder ?? null),
  ]);
}
