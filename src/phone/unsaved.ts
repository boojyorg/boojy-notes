import type { Note } from "../types/notes";
import type { FileOps } from "./files";

/** Where notes that could not be saved wait, in the app's private storage. */
const UNSAVED = "unsaved";

/** A note the window holds and its file does not, as the window hands it over. */
export interface UnsavedNote {
  note: Note;
  /** Its file is known to hold someone else's version: never to be written over. */
  clash: boolean;
}

/** One as it is kept: `over` are the hashes of the texts its file may hold and still be this note's own. */
export interface KeptNote extends UnsavedNote {
  over: string[];
}

/** What a start did with the typing an earlier one could not save, by note title. */
export interface PutBack {
  /** In its own note again. */
  back: string[];
  /** Beside its note, which had changed: the copies' titles. */
  copies: string[];
  /** How many are still waiting, for the next start to try. */
  left: number;
}

/** Whether any typing waits to be put back, for the screen that asks for a lost folder again. */
export const anyUnsaved = async (files: FileOps) =>
  (await files.list(UNSAVED)).some((e) => e.kind === "file");

/**
 * Notes whose saves failed, kept in the app's private storage while they
 * fail, so the app can start again (the picked folder lost, another storage
 * location opened) or be closed without the typing going. One file per note.
 *
 * What an earlier start left is told apart from this one's by `run`: a note
 * saved now must not clear older typing of it that is still to be put back.
 */
export function unsavedNotes(files: FileOps, run: string) {
  const mine = new Set<string>();
  const place = (id: string) => `${UNSAVED}/${run}-${id}.json`;
  return {
    /** Exactly these are unsaved now: each kept, and any kept before that is not among them dropped. */
    async keep(notes: KeptNote[]) {
      for (const kept of notes) {
        const id = kept.note.id as string;
        await files.write(place(id), new TextEncoder().encode(JSON.stringify(kept)));
        mine.add(id);
      }
      const still = new Set(notes.map(({ note }) => note.id));
      for (const id of [...mine]) {
        if (still.has(id)) continue;
        await files.remove(place(id));
        mine.delete(id);
      }
    },

    /** Hands `put` each note an earlier start left, oldest first; one it fails on stays. */
    async takeBack(put: (kept: KeptNote) => Promise<void>): Promise<number> {
      await files.recover(UNSAVED);
      const names = (await files.list(UNSAVED))
        .filter((e) => e.kind === "file" && !e.name.startsWith(".") && !e.name.startsWith(run))
        .map((e) => e.name)
        .sort();
      let left = 0;
      for (const name of names) {
        try {
          const raw = await files.read(`${UNSAVED}/${name}`);
          if (raw) await put(JSON.parse(new TextDecoder().decode(raw)));
          await files.remove(`${UNSAVED}/${name}`);
        } catch (error) {
          console.error("Unsaved typing could not be put back", error);
          left++;
        }
      }
      return left;
    },
  };
}
