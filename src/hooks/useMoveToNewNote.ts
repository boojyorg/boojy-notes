import { type MutableRefObject, useCallback, useRef } from "react";
import { getAPI } from "../services/apiProvider";
import type { OtherFile, UntouchedNote } from "../types/global";
import type { Block, Note, NoteData } from "../types/notes";
import {
  fileText,
  LINK_LOST,
  type MovePlan,
  planMove,
  runOf,
  suggestedTitle,
  whyNotMovable,
} from "../utils/moveToNote";
import { filesStay, type LocateFile } from "../utils/moveToNoteFiles";
import { genBlockId, genNoteId } from "../utils/storage";
import { persistedEquals } from "./useFileSystem";
import type { ToastKind, ToastOptions } from "./useToast";

/** What a move did beyond the source's text: carried by its undo entry (`beside`, useHistory). */
interface MadeNote {
  /** The blocks that moved, as the source held them. */
  moved: Block[];
  linkId: string;
  link: string;
  /** The note as written, and which file that made (null on the web, which has none). */
  note: Note & { id: string };
  file: string | null;
  /** The folder chosen for it; absent when it went beside the source, wherever that is now. */
  folder?: string | null;
}

interface Written {
  filePath: string;
  title: string;
  stale?: undefined;
  file?: string | null;
}
interface FileAPI {
  writeNote: (note: Note) => Promise<Written | { stale: true; note: Note }>;
  trashUntouchedNote: (note: UntouchedNote) => Promise<{ trashed: boolean; missing?: boolean }>;
  readFolders?: () => Promise<string[]>;
  locateAttachment?: LocateFile;
}
/** Null where notes have no files (the web build). */
const fileAPI = (): FileAPI | null => {
  const api = getAPI() as Partial<FileAPI> | undefined;
  return api?.writeNote && api.trashUntouchedNote ? (api as FileAPI) : null;
};

interface Options {
  noteDataRef: MutableRefObject<NoteData>;
  activeNoteRef: MutableRefObject<string | null>;
  unflushedNotes: MutableRefObject<Set<string>>;
  syncGeneration: MutableRefObject<number>;
  otherFiles: OtherFile[];
  flushAll: () => Promise<boolean | undefined>;
  commitNoteData: (updater: (prev: NoteData) => NoteData, opts?: { beside?: MadeNote }) => void;
  adoptNoteData: (updater: (prev: NoteData) => NoteData) => void;
  takeNoteFromDisk: (note: Note) => void;
  forgetTrashed: (id: string) => void;
  undo: () => MadeNote | undefined;
  redo: (opts?: { rewrite?: (snapshot: Note) => Note; beside?: MadeNote }) => MadeNote | undefined;
  nextRedoBeside: () => MadeNote | undefined;
  /** The move is in the note: where the caret goes, and the new row. */
  onMoved: (made: MadeNote) => void;
  showToast: (message: string, kind?: ToastKind, options?: ToastOptions) => number;
}

/** How many times the note may change under a save before the job gives up. */
const TRIES = 3;
const KEY = "move-to-new-note";
const NOT_SAVED = "This note couldn’t be saved first, so nothing was moved.";
const CHANGED = "The note changed while the new one was being saved, so nothing was moved.";
const NO_FOLDER = "That folder isn’t there any more. Choose another.";
const NOT_MADE = "The new note couldn’t be saved, so nothing was moved.";

const blocksOf = (data: NoteData, id: string) => data[id]?.content?.blocks;

/** `title`, or the first free `title-2`, as `write-note` would name it in `folder`. */
function freeTitle(data: NoteData, title: string, folder: string | null): string {
  const taken = new Set(
    Object.values(data)
      .filter((n) => (n.folder ?? null) === folder)
      .map((n) => (n.title ?? "").toLowerCase()),
  );
  let name = title;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${title}-${i}`;
  return name;
}

/**
 * Move to new note: the selected blocks become a note of their own, beside this
 * one or in a folder chosen for it, and a link to it takes their place. At every instant the text is in at
 * least one file:
 *
 * - **Forward**: the new note is written and on disk under its final name
 *   before the source changes. Anything that goes wrong before then leaves the
 *   source as it was, and takes the new file back if it can prove it untouched.
 * - **Undo** restores the source at once, as any undo does, writes it, and only
 *   then takes the new note back, if its file is the one written here with the
 *   bytes written here (`trash-untouched-note`, to the Trash and Recently
 *   Deleted). One edited, renamed, moved or replaced since stays, and is said to.
 * - **Redo** writes the note first, as forward does, then steps. A kept note is
 *   never written over: the redo makes another, and the link follows its name.
 *
 * The jobs run one at a time, and an undo or redo pressed during one waits.
 */
export function useMoveToNewNote(options: Options) {
  const o = useRef(options);
  o.current = options;
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const running = useRef(0);

  /** Runs `job` now if nothing else is running (an undo shows at once), else after it. */
  const inTurn = useCallback(<T>(job: () => Promise<T>): Promise<T> => {
    const started = running.current++ === 0 ? job() : queue.current.then(job);
    const done = started.finally(() => {
      running.current--;
    });
    queue.current = done.catch((err) => console.error("useMoveToNewNote: failed", err));
    return done;
  }, []);

  /** Writes everything; the note as its file now holds it, or null when that can't be said. */
  const saved = useCallback(async (noteId: string): Promise<Note | null> => {
    const { noteDataRef, flushAll } = o.current;
    for (let i = 0; i < TRIES; i++) {
      const note = noteDataRef.current[noteId];
      if (!note) return null;
      if ((await flushAll()) === false) return null;
      if (noteDataRef.current[noteId] === note) return note;
    }
    return null;
  }, []);

  /** The new note's file to the Trash, if it is untouched and `source` holds the text. */
  const takeBack = useCallback(async (note: Note, file: string | null, source: Note) => {
    const api = fileAPI();
    if (!api || !file || !source.id || !note.id) return false;
    const { trashed } = await api
      .trashUntouchedNote({
        id: note.id,
        file,
        text: fileText(note),
        source: { id: source.id, text: fileText(source) },
      })
      .catch(() => ({ trashed: false }));
    return trashed;
  }, []);

  /**
   * Writes the new note and hands the settled plan to `apply`, in the same
   * turn as the last look at the source. `apply` refuses with false.
   */
  const make = useCallback(
    async (
      noteId: string,
      ids: string[],
      asked: string,
      newId: string,
      to: string | null | undefined,
      apply: (plan: MovePlan, made: MadeNote) => boolean,
    ): Promise<string | null> => {
      const { noteDataRef, activeNoteRef } = o.current;
      const linkId = genBlockId();
      const source = await saved(noteId);
      if (!source) return NOT_SAVED;
      const from = source.folder ?? null;
      const folder = to === undefined ? from : to;
      const plan = (title: string) =>
        planMove({
          noteData: noteDataRef.current,
          noteId,
          ids,
          newId,
          title,
          folder,
          linkId,
          otherFiles: o.current.otherFiles,
        });
      const expected = freeTitle(noteDataRef.current, asked, folder);
      const first = plan(expected);
      if ("why" in first) return first.why;

      const api = fileAPI();
      if (api && folder !== from) {
        // Asked of the disk: the writer would make a folder that has gone again.
        const folders = await api.readFolders?.().catch(() => null);
        if (folders === null) return NOT_MADE;
        if (folder !== null && folders && !folders.includes(folder)) return NO_FOLDER;
        const at = runOf(source.content.blocks, ids);
        const leaving = at ? source.content.blocks.slice(at.from, at.to + 1) : [];
        const stay = await filesStay(
          leaving,
          from,
          folder,
          noteDataRef.current,
          api.locateAttachment,
        ).catch(() => false);
        if (!stay) return LINK_LOST;
      }
      let title = expected;
      let file: string | null = null;
      // The name asked for is what goes to the writer: numbering is its own.
      const draft: Note = {
        ...first.note,
        title: asked,
        content: { ...first.note.content, title: asked },
      };
      if (api) {
        const written = await api.writeNote(draft).catch((err) => {
          console.error("useMoveToNewNote: write failed", err);
          return null;
        });
        if (!written || written.stale) return NOT_MADE;
        title = written.title;
        file = written.file ?? null;
      }
      const wrote: Note = { ...draft, title, content: { ...draft.content, title } };
      const abandon = async (why: string) => {
        const now = noteDataRef.current[noteId];
        if (!api || (now && (await takeBack(wrote, file, now)))) return why;
        // It can't be proved ours to remove any more: shown, never hidden.
        if (!noteDataRef.current[newId]) o.current.takeNoteFromDisk(wrote);
        return `${why} “${title}” was kept.`;
      };

      // The heading stands or goes by the name the file got.
      const final = plan(title);
      if ("why" in final) return abandon(final.why);
      if (fileText(final.note) !== fileText(wrote)) {
        if (api) {
          const again = await api
            .writeNote({ ...final.note, title, content: { ...final.note.content, title } })
            .catch(() => null);
          if (!again || again.stale || again.title !== title) return abandon(NOT_MADE);
          file = again.file ?? null;
        }
        wrote.content = final.note.content;
      }
      const { link } = final;
      if (
        activeNoteRef.current !== noteId ||
        noteDataRef.current[newId] ||
        blocksOf(noteDataRef.current, noteId) !== source.content.blocks
      ) {
        return abandon(CHANGED);
      }
      const run = runOf(source.content.blocks, ids);
      if (!run) return abandon(CHANGED);
      const made: MadeNote = {
        moved: source.content.blocks.slice(run.from, run.to + 1),
        linkId,
        link,
        note: { ...wrote, id: newId, lastModified: Date.now() },
        file,
        ...(folder === from ? null : { folder }),
      };
      if (!apply(final, made)) return abandon(CHANGED);
      return null;
    },
    [saved, takeBack],
  );

  /** The new note joins the app's notes: from its file, or, on the web, as a change of record. */
  const adopt = useCallback((note: MadeNote["note"]) => {
    if (fileAPI()) o.current.takeNoteFromDisk(note);
    else o.current.adoptNoteData((prev) => ({ ...prev, [note.id]: note }));
  }, []);

  /** What the popover opens with: a name, or why these blocks stay. */
  const offer = useCallback((ids: string[]): { title: string } | { why: string } => {
    const { noteDataRef, activeNoteRef } = o.current;
    const blocks = blocksOf(noteDataRef.current, activeNoteRef.current ?? "");
    const run = runOf(blocks, ids);
    if (!blocks || !run) return { why: "These blocks changed. Select them again." };
    const why = whyNotMovable(blocks, run.from, run.to);
    return why ? { why } : { title: suggestedTitle(blocks.slice(run.from, run.to + 1)) };
  }, []);

  /** Moves the blocks to a note in `folder` (the source's unless given); resolves with why not, or null once it is done. */
  const move = useCallback(
    (ids: string[], title: string, folder?: string | null): Promise<string | null> =>
      inTurn(async () => {
        const noteId = o.current.activeNoteRef.current;
        if (!noteId) return CHANGED;
        return make(noteId, ids, title.trim(), genNoteId(), folder, (plan, made) => {
          adopt(made.note);
          o.current.syncGeneration.current++;
          o.current.commitNoteData(
            (prev) => ({
              ...prev,
              [noteId]: {
                ...prev[noteId],
                content: { ...prev[noteId].content, blocks: plan.blocks },
              },
            }),
            { beside: made },
          );
          o.current.onMoved(made);
          return true;
        });
      }).catch(() => NOT_MADE),
    [inTurn, make, adopt],
  );

  /** The undo is on screen; the note it made goes, if it can be proved untouched. */
  const unmake = useCallback(
    async (noteId: string, made: MadeNote): Promise<void> => {
      const { noteDataRef, showToast } = o.current;
      const { note } = made;
      const kept = (why: string) =>
        showToast(`“${note.title}” was kept: ${why}`, "notice", { key: KEY });
      // Deleted meanwhile, by hand or outside: nothing left to take back.
      if (!noteDataRef.current[note.id]) return;
      // The restore is in no safety net until React has rendered it.
      o.current.unflushedNotes.current.add(noteId);
      const source = await saved(noteId);
      const back = new Map(source?.content?.blocks.map((b) => [b.id, JSON.stringify(b)]));
      if (!source || !made.moved.every((b) => back.get(b.id) === JSON.stringify(b))) {
        kept("this note couldn’t be confirmed as saved first.");
        return;
      }
      const now = noteDataRef.current[note.id];
      if (!now) return;
      if (o.current.activeNoteRef.current === note.id) {
        kept("it is open.");
        return;
      }
      if (!persistedEquals(now, note)) {
        kept("it has changed since it was made.");
        return;
      }
      if (!fileAPI()) {
        o.current.adoptNoteData(({ [note.id]: _, ...rest }) => rest);
        return;
      }
      if (await takeBack(note, made.file, source)) o.current.forgetTrashed(note.id);
      else kept("its file has changed since it was made.");
    },
    [saved, takeBack],
  );

  const remake = useCallback(
    async (noteId: string, made: MadeNote): Promise<void> => {
      const { noteDataRef, activeNoteRef, showToast } = o.current;
      const stillNext = () =>
        activeNoteRef.current === noteId && o.current.nextRedoBeside() === made;
      if (!stillNext()) return;
      // Its own id, so its history is its own again; a note kept has that id.
      const id = noteDataRef.current[made.note.id] ? genNoteId() : made.note.id;
      const why = await make(
        noteId,
        made.moved.map((b) => b.id),
        made.note.title,
        id,
        made.folder,
        (_plan, again) => {
          if (!stillNext()) return false;
          adopt(again.note);
          // The states still to come hold the link as it was first written.
          const rewrite = (snapshot: Note): Note => ({
            ...snapshot,
            content: {
              ...snapshot.content,
              blocks: snapshot.content.blocks.map((b) =>
                b.id === made.linkId && b.text
                  ? ({ ...b, text: b.text.replace(made.link, () => again.link) } as Block)
                  : b,
              ),
            },
          });
          o.current.redo({ rewrite, beside: { ...again, linkId: made.linkId } });
          return true;
        },
      );
      if (why) showToast(`Not redone. ${why}`, "warning", { key: KEY });
    },
    [make, adopt],
  );

  /** ⌘Z or ⇧⌘Z for the note it was pressed in: one that waited past a switch is dropped. */
  const step = useCallback(
    (take: (noteId: string | null) => Promise<void>) => {
      const noteId = o.current.activeNoteRef.current;
      inTurn(async () => {
        if (o.current.activeNoteRef.current === noteId) await take(noteId);
      }).catch(() => {});
    },
    [inTurn],
  );

  const undo = useCallback(
    () =>
      step(async (noteId) => {
        const made = o.current.undo();
        if (noteId && made) await unmake(noteId, made);
      }),
    [step, unmake],
  );

  const redo = useCallback(
    () =>
      step(async (noteId) => {
        const made = o.current.nextRedoBeside();
        if (noteId && made) await remake(noteId, made);
        else o.current.redo();
      }),
    [step, remake],
  );

  return { offer, move, undo, redo };
}
