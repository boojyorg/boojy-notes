import type { Note, NoteData } from "../types/notes";

/**
 * The name the app gives a note made without one (desktop): `New note`, then
 * `New note 2`, `New note 3`…, the first one free in the note's own folder.
 *
 * `autoName` on the note says the name is still the app's: the page's name field
 * asks for one with a faint `New note`, never the number, and the first letter
 * typed there replaces it. It holds the name itself, so any other title (a rename
 * here or in Finder, a conflicted copy) ends it without being told to.
 */
export const AUTO_NAME = "New note";

export const isAutoNamed = (note: Pick<Note, "title" | "autoName"> | null | undefined): boolean =>
  !!note?.autoName && note.autoName === note.title;

/** The first of the app's names that is not `taken`. */
export function freeAutoName(taken: (name: string) => boolean): string {
  let name = AUTO_NAME;
  for (let i = 2; taken(name); i++) name = `${AUTO_NAME} ${i}`;
  return name;
}

/**
 * The same, as far as the window knows its notes; the write has the last word
 * (`write-note`). A draft has no file, so it holds no name. Case is ignored, as
 * most disks ignore it.
 */
export function autoNameIn(data: NoteData, folder: string | null, ownId?: string): string {
  const taken = new Set<string>();
  for (const [id, note] of Object.entries(data))
    if (id !== ownId && !note._draft && !note.outside && (note.folder ?? null) === folder)
      taken.add((note.title ?? "").toLowerCase());
  return freeAutoName((name) => taken.has(name.toLowerCase()));
}
